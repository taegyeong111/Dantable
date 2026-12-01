// 브라우저 없이 화면 로직과 실제 로컬 API의 연결을 검사한다.
// 사용: node tests/web_flow.mjs (시연 서버가 8765번에서 실행 중이어야 함)
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

const elements = new Map();
const events = {};
const element = () => ({innerHTML:'', textContent:'', scrollTop:0, value:'', isConnected:true,
  classList:{add(){},remove(){},toggle(){}}, focus(){}, querySelector(){return {focus(){}};}});
const get = id => {
  if (!elements.has(id)) elements.set(id,element());
  return elements.get(id);
};
const document = {getElementById:get, querySelector:()=>get('phone'), querySelectorAll:()=>[],
  addEventListener:(name,callback)=>{events[name]=callback;}, activeElement:element()};
const baseUrl = process.env.DEMO_URL || 'http://127.0.0.1:8765';
const context = vm.createContext({document, console, setTimeout, clearTimeout,
  fetch:(url,options)=>fetch(baseUrl+url,options), location:{reload(){}}});
const code = await readFile(new URL('../web_demo/app.js',import.meta.url),'utf8');
vm.runInContext(code,context);
// 초기 비동기 조회가 끝날 때까지 상태만 확인한다.
for (let i=0;i<100;i++) {
  if (vm.runInContext('!!state && !busy',context)) break;
  await new Promise(resolve=>setTimeout(resolve,50));
}
assert(vm.runInContext('!!state',context));
const click = dataset => events.click({target:{closest:()=>({dataset,disabled:false})}});
const state = () => vm.runInContext('JSON.parse(JSON.stringify(state))',context);
const screen = () => get('screen').innerHTML;
const dialog = () => get('modal-root').innerHTML;

try {
  await vm.runInContext("request('reset',{})",context);
  assert(screen().includes('오늘은 뭐 먹을까요?'));
  assert.equal((screen().match(/class="store-card"/g)||[]).length,10);
  await click({action:'filter',type:'중식'});
  assert.equal((screen().match(/class="store-card"/g)||[]).length,1);
  await click({action:'store',id:'s01'});
  await click({action:'add',id:'s01_m01'});
  assert(dialog().includes('식당 QR 인증'));
  get('qr-code').value='1';
  await click({action:'verify'});
  assert.equal(state().cart_count,0);
  assert(get('toast').textContent.includes('인증번호'));
  get('qr-code').value='123456';
  await click({action:'verify'});
  assert.equal(state().cart_count,1);
  assert.equal(dialog(),'');
  await click({action:'store',id:'s02'});
  await click({action:'add',id:'s02_m01'});
  await click({page:'cart'});
  assert(screen().includes('51장 국밥')&&screen().includes('가오슝'));
  await click({action:'quantity',id:'s01_m01',quantity:'2'});
  assert.equal(state().cart_count,3);
  await click({action:'checkout'});
  assert(dialog().includes('주문이 접수됐어요!'));
  assert.equal(state().orders.length,2);
  await click({action:'close'});
  for (const order of state().orders) {
    await click({action:'ready-dialog',id:String(order.order_id)});
    assert(dialog().includes('아직 대기할게요 (N)'));
    await click({action:'close'});
    assert.equal(state().orders.find(o=>o.order_id===order.order_id).status,'accepted');
    await click({action:'ready-dialog',id:String(order.order_id)});
    await click({action:'ready',id:String(order.order_id)});
    assert(dialog().includes('주문 준비가 완료됐어요!'));
    assert(dialog().includes(order.store_name));
    await click({action:'pickup',id:String(order.order_id)});
  }
  assert(state().orders.every(o=>o.status==='picked_up'));
  await click({action:'reset'});
  await click({time:'08:00'});
  await click({page:'breakfast'});
  assert(screen().includes('120<span>개 남음'));
  await click({action:'add',id:'s07_breakfast'});
  get('qr-code').value='123456';
  await click({action:'verify'});
  await click({page:'cart'});
  await click({action:'checkout'});
  assert.equal(state().breakfast.available,119);
  await click({action:'reset'});
  await click({time:'09:30'});
  await click({page:'breakfast'});
  assert(screen().includes('09:30 마감'));
  assert.equal(state().breakfast.available,0);
  await click({action:'reset'});
  await vm.runInContext("request('verify',{code:'123456'})",context);
  await vm.runInContext("request('cart',{id:'s01_m01',quantity:40})",context);
  await vm.runInContext("request('checkout',{})",context);
  await click({action:'store',id:'s01'});
  assert.equal(state().stores.find(s=>s.id==='s01').status,'open');
  assert.match(screen(), /data-id="s01_m01"[^>]*disabled[^>]*>품절<\/button>/);
  assert.match(screen(), /data-id="s01_m03"[^>]*>\+ 담기<\/button>/);
  await click({action:'add',id:'s01_m03'});
  assert.equal(state().cart_count,1);
  console.log('PASS: full frontend/API flow, plus sold-out first menu disabled while another menu remains orderable.');
} finally {
  await vm.runInContext("request('reset',{})",context);
}
