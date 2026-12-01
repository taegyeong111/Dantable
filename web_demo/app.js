'use strict';
// 화면만 담당한다. 주문·재고·회귀 예측은 로컬 Python 서버에서 처리한다.
let state, page = 'home', selectedStore = null, category = '전체', busy = false, pendingMenu = null;
const screen = document.getElementById('screen');
const modalRoot = document.getElementById('modal-root');
const money = value => Number(value).toLocaleString('ko-KR');
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const art = {
  s01: ['🍲', '#f5e9df', '한식'], s02: ['🍜', '#e7f0ed', '중식'],
  s03: ['🥘', '#fff0df', '한식'], s04: ['🍱', '#f3e7e6', '일식'],
  s05: ['🍚', '#e8edf8', '한식'], s06: ['🍤', '#f3ede2', '일식'],
  s07: ['🍙', '#e9f1e2', '한식'], s08: ['🥗', '#e5f1eb', '한식'],
  s09: ['🍜', '#e7eef4', '아시안'], s10: ['🍢', '#f8e8e2', '분식']
};
const paths = {
  home:'<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z"/>',
  bag:'<path d="M5 7h14l1 14H4L5 7Z"/><path d="M8 8V6a4 4 0 0 1 8 0v2"/>',
  orders:'<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2h6v2M9 10h6M9 14h6M9 18h3"/>',
  sun:'<circle cx="12" cy="12" r="4"/><path d="M12 1v2M12 21v2M1 12h2M21 12h2M4.2 4.2l1.5 1.5m12.6 12.6 1.5 1.5M4.2 19.8l1.5-1.5M18.3 5.7l1.5-1.5"/>',
  check:'<path d="m5 12 4 4L19 6"/>',
  qr:'<rect x="3" y="3" width="6" height="6" rx="1"/><rect x="15" y="3" width="6" height="6" rx="1"/><rect x="3" y="15" width="6" height="6" rx="1"/><path d="M15 15h3v3h3v3h-6v-3M12 3v3M3 12h3M12 12h3M21 12v3M12 21v-3"/>'
};
const icon = (name, size=20) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.bag}</svg>`;
const levelClass = store => store.status === 'sold_out' ? 'busy' : store.wait === null ? 'closed' : store.wait > 10 ? 'busy' : store.wait > 5 ? 'normal' : '';
const waitLabel = store => store.wait !== null ? `약 ${store.wait}분` : store.status === 'sold_out' ? '재고 소진' : store.status === 'before_open' ? `${store.opens_at} 오픈` : '오늘 마감';

function toast(message) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.classList.add('visible');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove('visible'), 3300);
}

async function request(action, body) {
  if (busy) throw new Error('잠시만 기다려 주세요.');
  busy = true;
  document.querySelector('.phone').classList.add('busy');
  try {
    const response = await fetch('/api/' + action, body === undefined ? {} : {
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || '다시 시도해 주세요.');
    state = data;
    render();
    return data;
  } catch (error) {
    toast(error.message === 'Failed to fetch' ? '서버에 연결할 수 없어요. Python 서버 실행을 확인해 주세요.' : error.message);
    throw error;
  } finally {
    busy = false;
    document.querySelector('.phone').classList.remove('busy');
  }
}

function go(next, sid=null) {
  page = next;
  if (sid) selectedStore = sid;
  closeModal();
  render();
  screen.scrollTop = 0;
}

function storeCard(store) {
  const [food, background, type] = art[store.id];
  return `<button class="store-card" data-action="store" data-id="${store.id}" aria-label="${esc(store.name)} 메뉴 보기">
    <div class="store-art" style="background:${background}"><span class="store-category">${type}</span><span class="food" aria-hidden="true">${food}</span></div>
    <div class="store-info"><h4>${esc(store.name)}</h4><p class="representative">${store.representative ? esc(store.representative.name) : store.status === 'sold_out' ? '식사 메뉴가 모두 품절됐어요' : '지금은 주문을 쉬고 있어요'}</p>
      <div class="store-bottom"><span class="wait">${esc(waitLabel(store))}</span><span class="availability ${levelClass(store)}">${store.level}</span></div>
    </div></button>`;
}

function homePage() {
  const breakfast = state.breakfast;
  const stores = state.stores.filter(store => category === '전체' || art[store.id][2] === category);
  return `<div class="page"><p class="welcome">반가워요, 단국인!</p><h2 class="page-title">오늘은 뭐 먹을까요?</h2>
    <section class="hero"><h3>기다림은 줄이고,<br>든든함은 더하고.</h3><p>주문하고, 준비되면 매장에서 픽업</p>
      <svg class="hero-art" viewBox="0 0 140 120" aria-hidden="true"><ellipse cx="74" cy="107" rx="48" ry="6" fill="#174ad6" opacity=".3"/><path d="M23 65h99c-4 31-20 39-49 39S28 96 23 65" fill="#edf4ff"/><ellipse cx="72" cy="65" rx="50" ry="14" fill="#fff"/><ellipse cx="72" cy="65" rx="40" ry="9" fill="#8faaf5"/><path d="M40 63q5-25 17-5 6-29 18-2 12-24 24 5" fill="#fff4d3"/><path d="m102 26-37 37m45-32L75 68" stroke="#f7d28e" stroke-width="4" stroke-linecap="round"/><path d="M48 22q-8 9 0 17m23-26q-8 9 0 17" stroke="#a8c2ff" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M48 81q11 14 35 12" stroke="#d9e5fe" stroke-width="3" fill="none" stroke-linecap="round"/></svg>
    </section>
    <button class="breakfast-strip" data-page="breakfast"><span class="sun-icon">${icon('sun',23)}</span><div><b>천 원으로 시작하는 든든한 아침</b><p>${breakfast.available ? `${esc(breakfast.store_name)} · ${breakfast.available}개 남았어요` : '매일 아침 08:00–09:30'}</p></div><span class="tiny-tag">${breakfast.available ? '운영 중' : '안내'}</span></button>
    <div class="section-heading"><h3>매장 둘러보기</h3><span>총 ${state.stores.length}개 매장</span></div>
    <div class="filters" aria-label="음식 종류">${['전체','한식','중식','일식','분식','아시안'].map(type => `<button class="chip ${category === type ? 'active' : ''}" data-action="filter" data-type="${type}">${type}</button>`).join('')}</div>
    <div class="store-grid">${stores.map(storeCard).join('')}</div>
    <p class="helper">예상시간은 대표 메뉴 1개 주문 기준이에요.<br>메뉴와 수량을 고르면 매장별로 다시 계산해 드려요.</p>
  </div>`;
}

function storePage() {
  const store = state.stores.find(s => s.id === selectedStore);
  const [food, background] = art[store.id];
  const options = state.menus.filter(m => m.store === store.id);
  const row = m => `<div class="menu-row"><div><h4 class="menu-name">${esc(m.name)}</h4><p>${esc(m.hours)} · ${m.remaining ? `${m.remaining}개 남음` : esc(m.status)}</p><span class="menu-price">${money(m.price)}원</span></div><button class="add-button" data-action="add" data-id="${m.id}" ${m.remaining ? '' : 'disabled'} aria-label="${esc(m.name)} 담기">${m.remaining ? '+ 담기' : m.status === '품절' ? '품절' : '주문 불가'}</button></div>`;
  return `<div class="page"><button class="small-back" data-page="home">매장 목록</button>
    <div class="store-heading"><div class="store-emblem" style="background:${background}" aria-hidden="true">${food}</div><div><h2 class="page-title">${esc(store.name)}</h2><div class="store-meta"><span class="availability ${levelClass(store)}">${store.level}</span><span>${store.wait === null ? '현재 주문 가능 메뉴 없음' : `예상 준비 약 ${store.wait}분`}</span></div></div></div>
    <div class="auth-banner ${state.verified ? 'verified' : ''}">${icon(state.verified ? 'check' : 'qr',17)} ${state.verified ? '식당 인증 완료 · 바로 담을 수 있어요' : '메뉴를 담을 때 식당 QR 인증을 진행해요'}</div>
    <h3 class="menu-section">식사 메뉴</h3>${options.filter(m => !m.extra).map(row).join('')}
    ${options.some(m => m.extra) ? `<h3 class="menu-section">추가 메뉴</h3>${options.filter(m => m.extra).map(row).join('')}` : ''}
  </div>`;
}

function empty(title, description, symbol='bag') {
  return `<div class="empty"><div class="empty-symbol">${icon(symbol,32)}</div><h3>${title}</h3><p>${description}</p><button class="primary" data-page="home">메뉴 둘러보기</button></div>`;
}

function cartPage() {
  return `<div class="page"><h2 class="page-title">장바구니</h2><p class="page-sub">다른 매장 메뉴도 한 번에 주문해요.</p>${!state.cart.length ? empty('장바구니에 든 게 없어요','메뉴를 먼저 담아 주세요.<br>든든한 한 끼가 기다리고 있어요.') :
    state.cart.map(group => `<section class="cart-group"><h3 class="cart-group-title">${icon('bag',16)} ${esc(group.name)}</h3>${group.items.map(m => `<div class="cart-item"><div class="cart-item-head"><span>${esc(m.name)}</span><button class="remove" data-action="quantity" data-id="${m.id}" data-quantity="0" aria-label="${esc(m.name)} 삭제">×</button></div><div class="cart-item-bottom"><span>${money(m.price*m.quantity)}원</span><div class="quantity"><button data-action="quantity" data-id="${m.id}" data-quantity="${m.quantity-1}" aria-label="${esc(m.name)} 수량 줄이기">−</button><span>${m.quantity}</span><button data-action="quantity" data-id="${m.id}" data-quantity="${m.quantity+1}" aria-label="${esc(m.name)} 수량 늘리기">+</button></div></div></div>`).join('')}<div class="group-prediction"><span>예상 준비 <strong>${group.wait}분</strong></span><span>${group.ready}경 픽업 예상</span></div></section>`).join('') +
    `<div class="payment-summary"><div class="summary-row"><span>주문 매장</span><span>${state.cart.length}곳</span></div><div class="summary-row"><span>메뉴 수량</span><span>${state.cart_count}개</span></div><div class="summary-row total"><span>총 주문 금액</span><strong>${money(state.cart_total)}원</strong></div></div><p class="helper">매장별로 주문번호와 예상 준비시간이 발급돼요.<br>실제 결제가 없는 시연 주문입니다.</p>`}</div>`;
}

const statusText = {accepted:'접수 완료', cooking:'조리 중', ready:'픽업 가능', picked_up:'수령 완료', cancelled:'취소'};
function ordersPage() {
  return `<div class="page"><h2 class="page-title">내 주문</h2><p class="page-sub">주문부터 픽업까지 여기서 확인해요.</p>${!state.orders.length ? empty('아직 주문한 메뉴가 없어요','메뉴를 고르고 주문을 먼저 해주세요.','orders') : state.orders.map(o => {
    const pending = ['accepted','cooking'].includes(o.status);
    const stage = pending ? 0 : o.status === 'ready' ? 1 : o.status === 'picked_up' ? 2 : -1;
    return `<section class="order-card"><div class="order-top"><span>주문번호 ${String(o.order_id).padStart(3,'0')}</span><span class="order-status ${o.status}">${statusText[o.status]}</span></div><h3>${esc(o.store_name)}</h3><div class="order-food">${o.items.map(m => `${esc(m.name)} × ${m.quantity}`).join('<br>')}</div>
      <div class="order-track">${['접수 완료','픽업 가능','수령 완료'].map((s,i) => `<span class="${i<=stage?'done':''}">${s}</span>`).join('')}</div>
      ${pending ? `<div class="order-time"><span>예상 준비 완료</span><strong>${o.expected}경 · 약 ${o.predicted_minutes}분</strong></div><button class="secondary" data-action="ready-dialog" data-id="${o.order_id}">준비 완료 시연</button>` : o.status === 'ready' ? `<div class="order-time"><span>수령 위치</span><strong>${esc(o.store_name)} 앞 수령대</strong></div><button class="primary" data-action="pickup" data-id="${o.order_id}">수령 완료하기</button>` : `<p class="picked-label">${o.status === 'picked_up' ? '맛있게 드세요!' : '취소된 주문입니다.'}</p>`}
    </section>`;
  }).join('')}<p class="helper">준비 완료 시연은 매장의 완료 신호를 대신해요.<br>예상시간만으로 자동 완료되지는 않아요.</p></div>`;
}

function breakfastPage() {
  const b = state.breakfast;
  return `<div class="page"><h2 class="page-title">천원의 아침밥</h2><p class="page-sub">부담은 가볍게, 아침은 든든하게.</p><section class="breakfast-hero"><div class="large-sun" aria-hidden="true">☀️</div><h3>오늘의 든든한 시작</h3><p>${esc(b.store_name)}에서 준비했어요</p><div class="count">${b.available}<span>개 남음</span></div><div class="stock-track"><span style="width:${Math.min(100,b.available / Math.max(1,b.prepared)*100)}%"></span></div><p>${b.available ? `${b.prepared}개 중 현재 주문 가능한 수량` : esc(b.status) + ' · 현재 주문할 수 없어요'}</p></section>
    <div class="breakfast-detail"><div class="detail-line"><span>오늘의 담당 매장</span><b>${esc(b.store_name)}</b></div><div class="detail-line"><span>운영 시간</span><b>08:00–09:30</b></div><div class="detail-line"><span>한 끼 가격</span><b>1,000원</b></div><div class="detail-line"><span>운영 상태</span><b>${esc(b.status)}</b></div><button class="primary" data-action="add" data-id="${b.menu_id || ''}" ${b.available ? '' : 'disabled'}>${b.available ? '아침밥 담기' : '지금은 주문할 수 없어요'}</button><p class="helper">수량 소진 시 일찍 마감될 수 있어요.<br>PC 왼쪽에서 시연 시각을 08:00으로 바꿔볼 수 있어요.</p></div></div>`;
}

function render() {
  if (!state) return;
  const scroll = screen.scrollTop;
  screen.innerHTML = page === 'store' ? storePage() : page === 'cart' ? cartPage() : page === 'orders' ? ordersPage() : page === 'breakfast' ? breakfastPage() : homePage();
  screen.scrollTop = scroll;
  document.getElementById('status-time').textContent = state.time;
  document.getElementById('desktop-time').textContent = state.time;
  document.querySelectorAll('[data-time]').forEach(button => button.classList.toggle('selected',button.dataset.time === state.time));
  const active = page === 'store' ? 'home' : page;
  document.getElementById('navigation').innerHTML = [['home','home','홈'],['cart','bag','장바구니'],['orders','orders','내 주문'],['breakfast','sun','아침밥']].map(([target,symbol,title]) => `<button data-page="${target}" class="${active === target ? 'active' : ''}" ${active===target?'aria-current="page"':''}><span class="nav-icon">${icon(symbol)}${target==='cart'&&state.cart_count ? `<span class="badge">${state.cart_count}</span>` : ''}</span>${title}</button>`).join('');
  document.getElementById('action-bar').innerHTML = page === 'cart' && state.cart.length ? `<div class="action-inner"><button class="primary" data-action="checkout">${money(state.cart_total)}원 주문하기</button></div>` : page === 'store' && state.cart_count ? `<div class="action-inner"><button class="primary" data-page="cart">장바구니 보기 · ${state.cart_count}개 <span>${money(state.cart_total)}원</span></button></div>` : '';
}

let restoreFocus;
function modal(content) {
  restoreFocus = document.activeElement;
  modalRoot.innerHTML = `<div class="modal-shade"><section class="modal-panel" role="dialog" aria-modal="true" aria-labelledby="dialog-title"><div class="modal-handle"></div>${content}</section></div>`;
  modalRoot.querySelector('input,button')?.focus();
}
function closeModal() {
  modalRoot.innerHTML = '';
  pendingMenu = null;
  if (restoreFocus?.isConnected) restoreFocus.focus();
}
function qrPicture() {
  let rects = '';
  for(let x=0;x<21;x++) for(let y=0;y<21;y++) {
    const inside = (x<7&&y<7)||(x>13&&y<7)||(x<7&&y>13);
    if (!inside && ((x*13+y*7+x*y)%11<5)) rects+=`<rect x="${x}" y="${y}" width="1" height="1"/>`;
  }
  return `<svg viewBox="-1 -1 23 23" fill="#223a6b" aria-hidden="true">${rects}${[[0,0],[14,0],[0,14]].map(([x,y])=>`<rect x="${x}" y="${y}" width="7" height="7"/><rect x="${x+1}" y="${y+1}" width="5" height="5" fill="white"/><rect x="${x+2}" y="${y+2}" width="3" height="3"/>`).join('')}</svg>`;
}
function verifyDialog(mid) {
  pendingMenu = mid;
  modal(`<h2 id="dialog-title">식당 QR 인증</h2><p class="description">식당에 도착하셨나요?<br>처음 주문할 때 한 번만 인증해 주세요.</p><div class="qr-box">${qrPicture()}</div><p class="qr-note">시연 인증번호 <strong>123456</strong></p><label class="code-label" for="qr-code">인증번호 6자리</label><input id="qr-code" class="code-input" inputmode="numeric" maxlength="6" placeholder="000000" autocomplete="off"><button class="primary" data-action="verify">인증하고 메뉴 담기</button><button class="secondary" data-action="close">나중에 할게요</button>`);
}
async function add(mid) {
  if (!state.verified) return verifyDialog(mid);
  const current = state.cart.flatMap(g=>g.items).find(m=>m.id===mid)?.quantity || 0;
  await request('cart',{id:mid,quantity:current+1});
  toast('장바구니에 담았어요. 다른 매장 메뉴도 더 담아보세요.');
}

document.addEventListener('click',async event => {
  const button = event.target.closest('button');
  if (!button || button.disabled || busy) return;
  try {
    if (button.dataset.page) return go(button.dataset.page);
    if (button.dataset.time) { await request('time',{time:button.dataset.time}); return toast(`시연 시각을 ${state.time}으로 바꿨어요.`); }
    const action = button.dataset.action;
    const id = button.dataset.id;
    if (action === 'store') go('store',id);
    if (action === 'filter') {category = button.dataset.type; render();}
    if (action === 'close') closeModal();
    if (action === 'add') await add(id);
    if (action === 'verify') {
      const mid = pendingMenu;
      await request('verify',{code:document.getElementById('qr-code').value.trim()});
      closeModal();
      await add(mid);
    }
    if (action === 'quantity') await request('cart',{id,quantity:Number(button.dataset.quantity)});
    if (action === 'checkout') {
      const previousIds = new Set(state.orders.map(order=>order.order_id));
      await request('checkout',{});
      const orders = state.orders.filter(o=>!previousIds.has(o.order_id));
      go('orders');
      modal(`<div class="success-check">${icon('check',29)}</div><h2 id="dialog-title">주문이 접수됐어요!</h2><p class="description">음식이 준비되면 매장에서 픽업해 주세요.</p><div class="receipt-box">${orders.map(o=>`<b>${esc(o.store_name)}</b> · ${o.order_id}번<br>예상 준비 완료 ${o.expected}경`).join('<br><br>')}</div><button class="primary" data-action="close">내 주문 확인하기</button>`);
    }
    if (action === 'ready-dialog') modal(`<div class="success-check">${icon('orders',29)}</div><h2 id="dialog-title">준비 완료를 시연할까요?</h2><p class="description">매장의 조리 완료 신호를 대신해<br>${id}번 주문을 픽업 가능으로 변경해요.</p><button class="primary" data-action="ready" data-id="${id}">준비 완료로 변경 (Y)</button><button class="secondary" data-action="close">아직 대기할게요 (N)</button>`);
    if (action === 'ready') {
      await request('ready',{id:Number(id)});
      const order = state.orders.find(o=>o.order_id===Number(id));
      modal(`<div class="success-check">${icon('check',29)}</div><h2 id="dialog-title">주문 준비가 완료됐어요!</h2><p class="description">${esc(order.store_name)} 앞 수령대에서<br>주문번호 <strong>${order.order_id}번</strong>으로 픽업해 주세요.</p><button class="primary" data-action="pickup" data-id="${id}">수령 완료하기</button><button class="secondary" data-action="close">나중에 수령할게요</button>`);
    }
    if (action === 'pickup') {
      await request('pickup',{id:Number(id)});
      closeModal();
      toast('수령 완료! 든든하고 맛있는 한 끼 되세요.');
    }
    if (action === 'reset') {
      await request('reset',{});
      category = '전체'; go('home');
      toast('새로운 시연을 시작해요.');
    }
    if (action === 'reload') location.reload();
  } catch { /* request에서 오류를 화면에 안내한다. */ }
});
document.getElementById('home-logo').onclick = () => state && go('home');
document.getElementById('reset').onclick = () => modal(`<h2 id="dialog-title">시연을 처음부터 시작할까요?</h2><p class="description">웹 시연의 주문과 장바구니를 비우고<br>점심 12:00 화면으로 돌아가요.</p><button class="primary" data-action="reset">새로운 시연 시작</button><button class="secondary" data-action="close">계속 둘러보기</button>`);
document.addEventListener('keydown',event=>{
  if (event.key === 'Escape') closeModal();
  if (event.key === 'Enter' && event.target.id === 'qr-code') modalRoot.querySelector('[data-action="verify"]')?.click();
  if (event.key === 'Tab' && modalRoot.firstChild) {
    const controls = [...modalRoot.querySelectorAll('button,input')];
    const first=controls[0], last=controls[controls.length-1];
    if(event.shiftKey && document.activeElement===first){event.preventDefault();last.focus();}
    else if(!event.shiftKey && document.activeElement===last){event.preventDefault();first.focus();}
  }
});
request('state').catch(()=>{
  screen.innerHTML='<div class="empty"><h3>화면을 불러오지 못했어요</h3><p>시연 서버가 실행 중인지 확인해 주세요.</p><button class="primary" data-action="reload">다시 연결하기</button></div>';
});
