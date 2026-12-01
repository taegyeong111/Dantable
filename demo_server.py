"""PC 브라우저에서 휴대폰 화면으로 보여 주는 로컬 시연 서버.

app.ipynb의 메뉴·DB 준비·회귀 학습·예측 코드를 재사용한다.
원본 노트북과 data/cafeteria_simple.db는 수정하지 않는다.
"""
import argparse
import contextlib
import io
import json
from datetime import datetime, timedelta
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
import sqlite3
import webbrowser
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parent


class Demo:
    def __init__(self, data_dir):
        self.data_dir = Path(data_dir).resolve()
        self.data_dir.mkdir(parents=True, exist_ok=True)
        book = json.loads((ROOT / "app.ipynb").read_text(encoding="utf-8"))
        self.ns = {"ROOT": ROOT, "WEB_DATA": self.data_dir}
        self.schema = "".join(book["cells"][6]["source"])
        # 입력 반복문(마지막 셀)은 실행하지 않고 필요한 준비 셀만 실행한다.
        with contextlib.redirect_stdout(io.StringIO()):
            for index in [2, 4, 6, 8, 10]:
                source = "".join(book["cells"][index]["source"])
                if index == 2:
                    if 'DATA = Path("data")' not in source:
                        raise ValueError("노트북의 데이터 경로를 확인해 주세요.")
                    source = source.replace('DATA = Path("data")', 'DATA = WEB_DATA')
                if index == 4:
                    source = source.replace('"단국대 식당 메뉴.txt"', 'ROOT / "단국대 식당 메뉴.txt"')
                if index == 8:
                    source = source.replace('DATA / "simulation_orders.csv"', 'ROOT / "data" / "simulation_orders.csv"')
                exec(compile(source, f"app.ipynb cell {index}", "exec"), self.ns)
        self.cart = {}
        self.verified = False

    @property
    def db(self):
        return self.ns["db"]

    def save_time(self, hour, minute):
        self.ns["current_time"] = self.ns["current_time"].replace(hour=hour, minute=minute)
        self.ns["state"]["now"] = self.ns["current_time"].isoformat()
        self.ns["state_file"].write_text(json.dumps(self.ns["state"], ensure_ascii=False, indent=2), encoding="utf-8")

    def snapshot(self):
        now = self.ns["current_time"]
        day, minute = str(now.date()), now.hour * 60 + now.minute
        menus, stores = self.ns["menus"], self.ns["stores"]
        Breakfast = self.ns["BreakfastMenu"]
        with self.db:
            for menu in menus.values():
                if not isinstance(menu, Breakfast):
                    self.db.execute("UPDATE menus SET remaining=?,stock_day=? WHERE menu_id=? AND stock_day<>?", (100 if menu.extra else 40, day, menu.id, day))
        breakfast = dict(self.ns["prepare_breakfast"]())
        status = "담당 매장 미정"
        available = 0
        if breakfast["store_id"]:
            if not breakfast["is_open"]:
                status = "오늘 미운영"
            elif minute < self.ns["BREAKFAST_START"]:
                status = "08:00 운영 예정"
            elif minute >= self.ns["BREAKFAST_END"]:
                status = "09:30 마감"
            elif breakfast["remaining"] <= 0:
                status = "수량 소진"
            else:
                status = "운영 중"
                available = breakfast["remaining"]
        breakfast.update(available=available, status=status, store_name=stores.get(breakfast["store_id"], "미정"))
        stock = {row["menu_id"]: row["remaining"] for row in self.db.execute("SELECT menu_id,remaining FROM menus")}
        menu_list = []
        for menu in menus.values():
            is_breakfast = isinstance(menu, Breakfast)
            if is_breakfast and menu.id != breakfast["menu_id"]:
                continue
            start, end = menu.hours()
            operating = start <= minute < end
            if is_breakfast and not breakfast["is_open"]:
                operating = False
            remaining = available if is_breakfast else stock[menu.id]
            if not operating:
                remaining = 0
            sale_status = "판매 중" if remaining > 0 else "품절" if operating else "운영 시간 외"
            menu_list.append(dict(id=menu.id, store=menu.store, name=menu.name, price=menu.price,
                                  extra=menu.extra, breakfast=is_breakfast, remaining=remaining,
                                  operating=operating, status=sale_status,
                                  hours=f"{start//60:02d}:{start%60:02d}–{end//60:02d}:{end%60:02d}"))
        groups = []
        for sid, name in stores.items():
            items = []
            store_cart = {}
            for mid, quantity in self.cart.items():
                if menus[mid].store == sid:
                    menu = next(m for m in menu_list if m["id"] == mid)
                    items.append(dict(menu, quantity=quantity))
                    store_cart[mid] = quantity
            if items:
                wait = round(self.ns["predict_wait"](sid, store_cart), 1)
                groups.append(dict(id=sid, name=name, items=items, total=sum(m["price"]*m["quantity"] for m in items),
                                   wait=wait, ready=(now+timedelta(minutes=wait)).strftime("%H:%M")))
        store_list = []
        for sid, name in stores.items():
            options = [m for m in menu_list if m["store"] == sid and not m["extra"] and m["remaining"] > 0]
            representative = options[0] if options else None
            wait = round(self.ns["predict_wait"](sid, {representative["id"]: 1}), 1) if representative else None
            main_menus = [m for m in menu_list if m["store"] == sid and not m["extra"]]
            future_starts = [menus[m["id"]].hours()[0] for m in main_menus
                             if menus[m["id"]].hours()[0] > minute]
            opens_at = None
            if representative:
                status = "open"
                level = "혼잡" if wait > 10 else "보통" if wait > 5 else "여유"
            elif any(m["operating"] for m in main_menus):
                status, level = "sold_out", "주메뉴 품절"
            elif future_starts:
                status, level = "before_open", "영업 전"
                start = min(future_starts)
                opens_at = f"{start//60:02d}:{start%60:02d}"
            else:
                status, level = "closed", "영업 종료"
            store_list.append(dict(id=sid, name=name, wait=wait, representative=representative,
                                   level=level, status=status, opens_at=opens_at))
        orders = []
        for row in self.db.execute("SELECT * FROM orders WHERE session_id=? ORDER BY order_id DESC", (self.ns["student_id"],)):
            order = dict(row)
            order["items"] = json.loads(order["items"])
            order["store_name"] = stores[order["store_id"]]
            order["expected"] = (datetime.fromisoformat(order["accepted_at"])+timedelta(minutes=order["predicted_minutes"])).strftime("%H:%M")
            orders.append(order)
        return dict(time=now.strftime("%H:%M"), verified=self.verified, stores=store_list, menus=menu_list,
                    breakfast=breakfast, cart=groups, cart_count=sum(self.cart.values()),
                    cart_total=sum(g["total"] for g in groups), orders=orders)

    def action(self, name, body):
        if name == "verify":
            if body.get("code") != self.ns["QR_DEMO_CODE"]:
                raise ValueError("인증번호를 확인해 주세요. 시연 코드는 123456입니다.")
            self.verified = True
        elif name == "cart":
            if not self.verified:
                raise ValueError("식당 QR 인증을 먼저 진행해 주세요.")
            state = self.snapshot()
            menu = next((m for m in state["menus"] if m["id"] == body.get("id")), None)
            quantity = body.get("quantity")
            if menu is None or type(quantity) is not int or quantity < 0:
                raise ValueError("메뉴와 수량을 확인해 주세요.")
            if quantity > menu["remaining"]:
                raise ValueError("운영 시간 또는 남은 수량을 확인해 주세요.")
            if quantity:
                self.cart[menu["id"]] = quantity
            else:
                self.cart.pop(menu["id"], None)
        elif name == "checkout":
            if not self.verified:
                raise ValueError("식당 QR 인증이 필요합니다.")
            state = self.snapshot()
            if not state["cart"]:
                raise ValueError("장바구니에 메뉴를 먼저 담아 주세요.")
            for group in state["cart"]:
                if not any(not m["extra"] for m in group["items"]):
                    raise ValueError(f"{group['name']}의 주메뉴를 하나 이상 담아 주세요.")
            now = self.ns["current_time"].isoformat()
            with self.db:
                for group in state["cart"]:
                    for menu in group["items"]:
                        quantity = menu["quantity"]
                        if quantity > menu["remaining"]:
                            raise ValueError("운영 시간 또는 재고가 변경되었습니다. 장바구니를 확인해 주세요.")
                        if menu["breakfast"]:
                            changed = self.db.execute("UPDATE breakfast_daily SET remaining=remaining-? WHERE day=? AND menu_id=? AND is_open=1 AND remaining>=?", (quantity, now[:10], menu["id"], quantity))
                        else:
                            changed = self.db.execute("UPDATE menus SET remaining=remaining-? WHERE menu_id=? AND remaining>=?", (quantity, menu["id"], quantity))
                        if changed.rowcount != 1:
                            raise ValueError("재고가 부족합니다.")
                    items = [dict(menu_id=m["id"], name=m["name"], price=m["price"], quantity=m["quantity"], extra=m["extra"]) for m in group["items"]]
                    self.db.execute("INSERT INTO orders(session_id,store_id,items,total,status,accepted_at,predicted_minutes) VALUES(?,?,?,?,?,?,?)",
                                    (self.ns["student_id"], group["id"], json.dumps(items, ensure_ascii=False), group["total"], "accepted", now, group["wait"]))
            self.cart.clear()
        elif name in ["ready", "pickup"]:
            oid = body.get("id")
            order = self.db.execute("SELECT * FROM orders WHERE order_id=? AND session_id=?", (oid, self.ns["student_id"])).fetchone()
            allowed = ["accepted", "cooking"] if name == "ready" else ["ready"]
            if order is None or order["status"] not in allowed:
                raise ValueError("처리 가능한 내 주문을 선택해 주세요.")
            with self.db:
                if name == "ready":
                    self.db.execute("UPDATE orders SET status='ready',ready_at=? WHERE order_id=?", (self.ns["current_time"].isoformat(), oid))
                else:
                    self.db.execute("UPDATE orders SET status='picked_up' WHERE order_id=?", (oid,))
        elif name == "time":
            clock = body.get("time")
            if clock not in ["08:00", "09:30", "12:00", "18:00"]:
                raise ValueError("시연 시각을 확인해 주세요.")
            if self.cart or self.db.execute("SELECT 1 FROM orders LIMIT 1").fetchone():
                raise ValueError("주문 시각이 섞이지 않도록 시연 초기화 후 시각을 변경해 주세요.")
            hour, minute = map(int, clock.split(":"))
            self.save_time(hour, minute)
        elif name == "reset":
            with self.db:
                for table in ["orders", "menus", "breakfast_daily"]:
                    self.db.execute(f"DELETE FROM {table}")
                self.db.execute("DELETE FROM sqlite_sequence WHERE name='orders'")
            self.cart.clear()
            self.verified = False
            self.save_time(12, 0)
            exec(self.schema, self.ns)
        else:
            raise ValueError("지원하지 않는 기능입니다.")
        return self.snapshot()


def make_handler(demo):
    class Handler(BaseHTTPRequestHandler):
        def send_json(self, value, status=200):
            content = json.dumps(value, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(content)))
            self.end_headers()
            self.wfile.write(content)

        def do_GET(self):
            if self.path == "/api/health":
                self.send_json({"app": "dankook-cafeteria-demo"})
                return
            if self.path == "/api/state":
                self.send_json(demo.snapshot())
                return
            files = {"/": ("index.html", "text/html"), "/app.js": ("app.js", "text/javascript"), "/style.css": ("style.css", "text/css")}
            if self.path not in files:
                self.send_error(404)
                return
            name, mime = files[self.path]
            content = (ROOT / "web_demo" / name).read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", mime + "; charset=utf-8")
            self.send_header("Content-Length", str(len(content)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(content)

        def do_POST(self):
            try:
                if self.headers.get("Origin") not in [None, f"http://{self.headers.get('Host')}"]:
                    raise ValueError("로컬 시연 화면에서 요청해 주세요.")
                length = int(self.headers.get("Content-Length", 0))
                if not 0 < length < 16384:
                    raise ValueError("요청을 확인해 주세요.")
                body = json.loads(self.rfile.read(length))
                if not isinstance(body, dict) or not self.path.startswith("/api/"):
                    raise ValueError("요청을 확인해 주세요.")
                self.send_json(demo.action(self.path[5:], body))
            except (ValueError, TypeError, sqlite3.Error) as error:
                self.send_json({"error": str(error)}, 400)

        def log_message(self, *args):
            pass
    return Handler


def is_demo_running(url):
    """같은 포트의 다른 프로그램과 우리 시연 서버를 구분한다."""
    try:
        with urlopen(url + "/api/health", timeout=1) as response:
            return json.load(response).get("app") == "dankook-cafeteria-demo"
    except (OSError, ValueError, AttributeError):
        return False


def main(argv=None):
    parser = argparse.ArgumentParser(description="단국대 식당 모바일 화면 시연")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--data-dir", type=Path, default=ROOT / "data" / "web_demo")
    parser.add_argument("--open", action="store_true")
    args = parser.parse_args(argv)
    url = f"http://127.0.0.1:{args.port}"
    if is_demo_running(url):
        print(f"이미 실행 중입니다. 기존 시연 화면을 이용해 주세요.\n{url}", flush=True)
        if args.open:
            webbrowser.open(url)
        return 2  # BAT에서 안내를 읽을 수 있도록 잠시 멈추는 전용 종료 코드
    try:
        # 먼저 포트를 확보하여 동시에 실행해도 모델과 DB를 중복 준비하지 않는다.
        server = HTTPServer(("127.0.0.1", args.port), make_handler(None))
    except OSError:
        print(f"{args.port}번 포트가 사용 중이거나 열 수 없습니다. 실행 중인 시연을 확인해 주세요.", flush=True)
        return 1
    demo = None
    try:
        print("매장별 예측모델을 준비하고 있습니다…", flush=True)
        demo = Demo(args.data_dir)
        server.RequestHandlerClass = make_handler(demo)
        print(f"웹 시연 준비 완료: {url}\n종료하려면 Ctrl+C를 누르세요.", flush=True)
        if args.open:
            webbrowser.open(url)
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
        if demo is not None:
            demo.db.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
