"""웹 시연의 주문·재고·수령과 원본 데이터 분리를 검증한다."""
import hashlib
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
import contextlib
import io
from http.server import HTTPServer
from threading import Thread
from unittest.mock import patch
from demo_server import Demo, ROOT, is_demo_running, main, make_handler


class WebDemoTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.protected = {p: hashlib.sha256((ROOT / p).read_bytes()).hexdigest()
                         for p in ["app.ipynb", "data/cafeteria_simple.db", "data/demo_state.json", "data/simulation_orders.csv"]}
        cls.folder = TemporaryDirectory()
        cls.demo = Demo(Path(cls.folder.name))

    @classmethod
    def tearDownClass(cls):
        cls.demo.db.close()
        cls.folder.cleanup()
        for path, digest in cls.protected.items():
            assert hashlib.sha256((ROOT / path).read_bytes()).hexdigest() == digest, path

    def setUp(self):
        self.demo.action("reset", {})

    def verify(self):
        self.demo.action("verify", {"code": "123456"})

    def add(self, mid="s01_m01", quantity=1):
        return self.demo.action("cart", {"id": mid, "quantity": quantity})

    def test_authentication_before_cart(self):
        with self.assertRaises(ValueError): self.add()
        with self.assertRaises(ValueError): self.demo.action("verify", {"code": "1"})
        self.verify()
        self.assertEqual(self.add()["cart_count"], 1)

    def test_one_sold_out_menu_does_not_close_store(self):
        self.verify()
        self.add("s01_m01", 40)
        state = self.demo.action("checkout", {})
        sold_out = next(m for m in state["menus"] if m["id"] == "s01_m01")
        store = next(s for s in state["stores"] if s["id"] == "s01")
        self.assertEqual(sold_out["status"], "품절")
        self.assertEqual(store["status"], "open")
        self.assertNotEqual(store["representative"]["id"], "s01_m01")
        with self.assertRaises(ValueError):
            self.add("s01_m01")
        self.add("s01_m03")
        state = self.demo.action("checkout", {})
        self.assertEqual(len(state["orders"]), 2)
        self.assertEqual(state["orders"][0]["items"][0]["menu_id"], "s01_m03")

    def test_all_main_menus_sold_out_is_not_closed(self):
        with self.demo.db:
            self.demo.db.execute("UPDATE menus SET remaining=0 WHERE store_id='s01' AND is_extra=0")
        store = next(s for s in self.demo.snapshot()["stores"] if s["id"] == "s01")
        self.assertEqual(store["status"], "sold_out")
        self.assertEqual(store["level"], "주메뉴 품절")

    def test_before_open_and_closing_are_separate(self):
        state = self.demo.action("time", {"time": "08:00"})
        store = next(s for s in state["stores"] if s["id"] == "s01")
        self.assertEqual((store["status"], store["opens_at"]), ("before_open", "10:30"))
        state = self.demo.action("time", {"time": "18:00"})
        self.assertTrue(all(s["status"] == "closed" for s in state["stores"]))
        self.assertTrue(all(m["status"] == "운영 시간 외" for m in state["menus"]))

    def test_two_store_prediction_checkout_and_pickup(self):
        self.verify()
        self.add(quantity=2)
        state = self.add("s02_m01", 3)
        for group in state["cart"]:
            cart = {m["id"]: m["quantity"] for m in group["items"]}
            self.assertEqual(group["wait"], round(self.demo.ns["predict_wait"](group["id"], cart), 1))
        orders = self.demo.action("checkout", {})["orders"]
        self.assertEqual({o["store_id"]: o["total"] for o in orders}, {"s01": 13000, "s02": 22200})
        for order in orders:
            with self.assertRaises(ValueError): self.demo.action("pickup", {"id": order["order_id"]})
            self.demo.action("ready", {"id": order["order_id"]})
            self.demo.action("pickup", {"id": order["order_id"]})
        self.assertTrue(all(o["status"] == "picked_up" for o in self.demo.snapshot()["orders"]))
        self.assertEqual(self.demo.db.execute("SELECT remaining FROM menus WHERE menu_id='s02_m01'").fetchone()[0], 37)

    def test_failed_second_store_rolls_back_all(self):
        self.verify()
        self.add()
        self.add("s02_m01")
        self.demo.db.executescript("""CREATE TRIGGER fail_second BEFORE INSERT ON orders
            WHEN NEW.store_id='s02' BEGIN SELECT RAISE(ABORT, 'test failure'); END;""")
        try:
            with self.assertRaises(Exception): self.demo.action("checkout", {})
            self.assertEqual(self.demo.db.execute("SELECT COUNT(*) FROM orders").fetchone()[0], 0)
            self.assertEqual([r[0] for r in self.demo.db.execute("SELECT remaining FROM menus WHERE menu_id IN ('s01_m01','s02_m01')")], [40, 40])
            self.assertEqual(len(self.demo.cart), 2)
        finally:
            self.demo.db.execute("DROP TRIGGER fail_second")

    def test_extra_only_and_invalid_quantity(self):
        self.verify()
        for value in [-1, 1.5, True, 1000]:
            with self.assertRaises(ValueError): self.add(quantity=value)
        self.add("s01_m02")
        with self.assertRaises(ValueError): self.demo.action("checkout", {})
        self.add("s01_m02", 0)
        self.assertEqual(self.demo.snapshot()["cart_count"], 0)

    def test_breakfast_closes_with_stock_preserved(self):
        self.demo.action("time", {"time": "08:00"})
        self.assertEqual(self.demo.snapshot()["breakfast"]["available"], 120)
        self.verify()
        self.add("s07_breakfast")
        self.demo.action("checkout", {})
        self.assertEqual(self.demo.snapshot()["breakfast"]["available"], 119)
        self.demo.ns["current_time"] = self.demo.ns["current_time"].replace(hour=9, minute=30)
        self.assertEqual(self.demo.snapshot()["breakfast"]["available"], 0)
        self.assertEqual(self.demo.db.execute("SELECT remaining FROM breakfast_daily").fetchone()[0], 119)
        with self.assertRaises(ValueError): self.add("s07_breakfast")

    def test_time_change_guard_and_closing(self):
        self.verify()
        self.add()
        with self.assertRaises(ValueError): self.demo.action("time", {"time": "08:00"})
        self.demo.action("reset", {})
        state = self.demo.action("time", {"time": "18:00"})
        self.assertTrue(all(m["remaining"] == 0 for m in state["menus"]))

    def test_other_students_order_cannot_be_completed(self):
        with self.demo.db:
            row = self.demo.db.execute("INSERT INTO orders(session_id,store_id,status) VALUES('other','s01','accepted')")
        with self.assertRaises(ValueError): self.demo.action("ready", {"id": row.lastrowid})


class LauncherTests(unittest.TestCase):
    def test_second_launch_uses_existing_server_without_loading_demo(self):
        server = HTTPServer(("127.0.0.1", 0), make_handler(None))
        worker = Thread(target=server.serve_forever, daemon=True)
        worker.start()
        url = f"http://127.0.0.1:{server.server_port}"
        try:
            self.assertTrue(is_demo_running(url))
            output = io.StringIO()
            with patch("demo_server.Demo") as load_demo, patch("demo_server.webbrowser.open") as open_browser, contextlib.redirect_stdout(output):
                result = main(["--port", str(server.server_port), "--open"])
            self.assertEqual(result, 2)
            self.assertIn("이미 실행 중입니다", output.getvalue())
            load_demo.assert_not_called()
            open_browser.assert_called_once_with(url)
        finally:
            server.shutdown()
            server.server_close()
            worker.join()

    def test_unavailable_port_does_not_initialize_database(self):
        with patch("demo_server.is_demo_running", return_value=False), patch("demo_server.HTTPServer", side_effect=OSError), patch("demo_server.Demo") as load_demo, contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(main([]), 1)
        load_demo.assert_not_called()


if __name__ == "__main__":
    unittest.main()
