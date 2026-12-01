const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const source = readFileSync(join(__dirname,'../extension/quota-dialog.js'),'utf8');

function fixture(actions = {}) {
  const controls = new Map();
  const doc = {body:{},createElement(tag) { return element(tag); }};
  const root = {ownerDocument:doc,append(...nodes) { this.nodes=nodes; },activeElement:null};
  function element(tag) {
    const handlers = new Map();
    return {
      attributes:{},className:'',isConnected:true,open:false,hidden:false,disabled:false,textContent:'',
      setAttribute(k,v) { this.attributes[k]=v; },
      querySelector(selector) {
        if (!controls.has(selector)) controls.set(selector,element(selector));
        return controls.get(selector);
      },
      addEventListener(type,fn) { handlers.set(type,fn); },
      emit(type,props={}) {
        const event = {isTrusted:true,target:this,preventDefault() { this.prevented=true; },stopPropagation() {},...props};
        return handlers.get(type)?.(event);
      },
      showModal() { assert.equal(tag,'dialog'); assert.ok(!this.open); this.open=true; },
      close() { this.open=false; }, focus() { root.activeElement=this; },
      remove() { this.isConnected=false; }, getBoundingClientRect() { return {left:15,top:15,right:485,bottom:415}; },
    };
  }
  const ctx = vm.createContext({});
  vm.runInContext(source,ctx);
  const origin = element('input');
  origin.focus();
  const api = ctx.YogiQuotaDialog.mount(root,actions);
  return {api,root,dialog:root.nodes[1],origin,control:s=>controls.get(s)};
}
const model = {key:'user/2030-01-01',limit:10,resetsAt:'2030-01-01T09:30:00.000Z',
  monthlyPriceKrw:4900,proAllowance:{unit:'krw',limit:4500}};

test('displays the server quote, exact allowance and reset, then restores focus on dismissal',()=>{
  let dismissed=0;
  const f=fixture({onDismiss:()=>dismissed++,onUpgrade() {}});
  f.api.show(model);
  assert.equal(f.api.open,true);
  assert.equal(f.dialog.attributes['aria-labelledby'],'yj-quota-title');
  assert.equal(f.root.activeElement,f.control('#yj-quota-title'));
  assert.match(f.control('.yj-quota-reset').textContent,/에 무료 사용량이 100%로 채워져요/);
  assert.equal(f.control('.yj-quota-price strong').textContent,'4,900원');
  assert.equal(f.control('.yj-quota-allowance').textContent,'결제 회차마다 AI 이용 예산 4,500원');
  f.control('.yj-quota-wait').emit('click');
  assert.equal(dismissed,1); assert.equal(f.api.open,false); assert.equal(f.root.activeElement,f.origin);
});

test('the free reset is available while checkout is unavailable and quote changes render from live data',()=>{
  let clicks=0;
  const f=fixture({onUpgrade:()=>clicks++});
  const off={...model,monthlyPriceKrw:null,proAllowance:null};
  f.api.show(off);
  const card=f.control('.yj-quota-card'),buy=f.control('.yj-quota-upgrade');
  assert.ok(f.api.open && card.hidden && buy.disabled);
  buy.emit('click'); assert.equal(clicks,0);
  f.api.show({...model,monthlyPriceKrw:5200,proAllowance:{unit:'tasks',limit:75}});
  assert.equal(card.hidden,false);
  assert.match(f.control('.yj-quota-price strong').textContent,/5,200원/);
  assert.match(f.control('.yj-quota-allowance').textContent,/요청 75건/);
  buy.focus(); f.api.show(off);
  assert.equal(f.root.activeElement,f.control('.yj-quota-wait'));
  f.api.show({...model,resetsAt:'invalid'});
  assert.equal(f.api.open,false);
});

test('only one trusted click can buy the displayed offer; failure can be retried',async()=>{
  let calls=0, finish;
  const f=fixture({onUpgrade:(event,displayed)=>{
    assert.equal(event.isTrusted,true); assert.equal(displayed,model); calls++;
    return new Promise(resolve=>{finish=resolve;});
  }});
  f.api.show(model);
  const buy=f.control('.yj-quota-upgrade');
  await buy.emit('click',{isTrusted:false});
  const pending=buy.emit('click');
  f.api.show(model);
  await buy.emit('click');
  assert.equal(calls,1); assert.ok(buy.disabled);
  finish({ok:false,message:'구독료를 다시 확인해 주세요.'});
  await pending;
  assert.equal(buy.disabled,false);
  assert.equal(f.control('.yj-quota-note').textContent,'구독료를 다시 확인해 주세요.');
  const retry=buy.emit('click'); finish({ok:true}); await retry;
  assert.equal(calls,2); assert.equal(buy.disabled,true);
});

test('closing a pending purchase or changing accounts ignores a late response',async()=>{
  let finish;
  const f=fixture({onUpgrade:()=>new Promise(resolve=>{finish=resolve;})});
  f.api.show(model);
  const buy=f.control('.yj-quota-upgrade');
  const pending=buy.emit('click');
  f.api.hide(); f.api.show({...model,key:'other/2030-01-01'});
  finish({ok:false,message:'previous account message'}); await pending;
  assert.equal(f.control('.yj-quota-note').textContent,'');
  assert.equal(buy.disabled,false);
});

test('keyboard navigation stays inside the dialog and Esc closes only this notice',()=>{
  let dismissed=0;
  const f=fixture({onDismiss:()=>dismissed++});
  f.api.show(model);
  const wait=f.control('.yj-quota-wait'), close=f.control('.yj-quota-close');
  f.dialog.emit('keydown',{key:'Tab',shiftKey:true});
  assert.equal(f.root.activeElement,wait);
  f.dialog.emit('keydown',{key:'Tab'});
  assert.equal(f.root.activeElement,close);
  f.dialog.emit('keydown',{key:'Escape'});
  assert.equal(dismissed,1);assert.equal(f.api.open,false);
  f.dialog.emit('cancel');assert.equal(dismissed,1);
});

test('scrollbar clicks stay inside; the scrim dismisses; abort releases all modal resources',()=>{
  let dismissed=0; const controller=new AbortController();
  const f=fixture({onDismiss:()=>dismissed++,signal:controller.signal});
  f.api.show(model);
  f.dialog.emit('click',{clientX:480,clientY:200});
  assert.ok(f.api.open);
  f.dialog.emit('click',{clientX:12,clientY:200});
  assert.equal(dismissed,1);
  f.api.show(model);
  controller.abort();
  assert.equal(f.api.open,false); assert.equal(f.dialog.isConnected,false);
  assert.equal(f.root.nodes[0].isConnected,false);
  f.api.show(model);assert.equal(f.api.open,false);
});

test('the annual selector shows the full yearly payment, comparable savings and monthly replenish amount',async()=>{
  const calls=[];
  const f=fixture({onUpgrade:async(_e,displayed)=>{calls.push(displayed);return {ok:true};}});
  f.api.show(model);assert.ok(f.control('.yj-quota-periods').hidden);
  const sale={...model,annualOffer:{priceKrw:53900,monthlyBudgetKrw:4500}};
  f.api.show(sale);
  assert.ok(!f.control('.yj-quota-periods').hidden);
  f.control('.yj-quota-annual').emit('click',{isTrusted:false});
  assert.equal(f.control('.yj-quota-price strong').textContent,'4,900원');
  f.control('.yj-quota-annual').emit('click');
  assert.equal(f.control('.yj-quota-annual').attributes['aria-pressed'],'true');
  assert.equal(f.control('.yj-quota-price strong').textContent,'53,900원');
  assert.match(f.control('.yj-quota-terms').textContent,/1년에 한 번/);
  assert.match(f.control('.yj-quota-savings').textContent,/4,900원 절약/);
  assert.match(f.control('.yj-quota-allowance').textContent,/매달.*4,500원/);
  f.api.show({...sale,proAllowance:{unit:'krw',limit:999}});
  assert.ok(f.control('.yj-quota-savings').hidden,'no comparison across different monthly allowances');
  f.api.show(model);
  assert.ok(f.control('.yj-quota-upgrade').disabled,'withdrawn annual must not buy monthly');
  await f.control('.yj-quota-upgrade').emit('click');
  assert.deepEqual(calls,[]);
  f.control('.yj-quota-monthly').emit('click');
  assert.ok(!f.control('.yj-quota-upgrade').disabled);
  f.api.show(sale);f.control('.yj-quota-annual').emit('click');
  await f.control('.yj-quota-upgrade').emit('click');
  assert.equal(calls[0].intervalMonths,12);
  assert.equal(calls[0].annualOffer.priceKrw,53900);
});
