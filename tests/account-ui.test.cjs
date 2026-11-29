const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const vm = require('node:vm');

const source = readFileSync(join(__dirname, '../extension/account-ui.js'), 'utf8');
const settled = () => new Promise(resolve => setImmediate(resolve));
const snapshot = (state, modelRevision) => ({
  account:{state, trialEndsAt:'2026-12-13T00:00:00Z', defaultModel:state==='pro' ? '유료 모델' : '체험 모델', monthlyPriceKrw:4900},
  modelRevision, includedAI:true, info:{provider:'yogi'},
});

function controls(reply,{settings=true}={}) {
  // The UI only needs these DOM operations. Expose the trusted-click handler so
  // tests can exercise the same action path without creating a browser or site.
  function element() {
    return {
      children:[], hidden:false,
      setAttribute() {},
      append(...items) { this.children.push(...items); },
      addEventListener(type, handler) { if (type === 'click') this.onClick = handler; },
    };
  }
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), {createElement:element, hidden:false});
  const timers = new Set();
  const ctx = vm.createContext({document:doc, window:win,
    setTimeout(callback) { timers.add(callback); return callback; },
    clearTimeout(callback) { timers.delete(callback); },
  });
  vm.runInContext(source, ctx);
  const box = element(), calls = [], states = [];
  const binding = ctx.YogiAccountUI.bind(box, {settings,
    send:async (action,fields) => { calls.push(action); return reply(action,fields); },
    onChange:view => states.push(view.account.state),
  });
  const [status, buttons, note] = box.children;
  function button(label) {
    const result = buttons.children.find(child => child.textContent === label);
    assert.ok(result, 'expected button ' + label);
    return result;
  }
  async function click(label) {
    const el = button(label);
    assert.equal(el.hidden, false, label + ' visible');
    assert.equal(el.disabled, false, label + ' enabled');
    el.onClick({isTrusted:true});
    await settled();
  }
  return {binding, button, click, status, note, win, calls, states, timers};
}

test('Google login starts trial; checkout leaves it locked until a focus refresh returns Pro', async () => {
  let next = snapshot('signed_out', 0);
  const ui = controls(action => {
    if (action === 'accountSignIn') next = snapshot('trial', 1);
    return next;
  });
  await ui.binding.check();
  await ui.click('Google로 로그인');
  assert.match(ui.status.textContent, /무료 체험.*체험 모델/);
  assert.match(ui.status.textContent,/월 4,900원/);
  assert.equal(ui.button('Google로 로그인').hidden, true);
  await ui.click('Pro로 업그레이드');
  assert.equal(ui.states.at(-1), 'trial');
  assert.equal(ui.note.hidden, false);
  assert.match(ui.note.textContent, /자동으로 확인/);
  assert.equal(ui.timers.size, 1);

  next = snapshot('pro', 2); // The server has now recorded the payment.
  ui.win.dispatchEvent(new Event('focus'));
  await settled();
  assert.equal(ui.states.at(-1), 'pro');
  assert.match(ui.status.textContent, /Pro 이용 중.*상위 AI 포함.*유료 모델/);
  assert.equal(ui.button('Pro로 업그레이드').hidden, true);
  assert.equal(ui.note.hidden, true);
  assert.equal(ui.timers.size, 0);
  assert.deepEqual(ui.calls, ['accountStatus','accountSignIn','accountCheckout','accountStatus']);
});

test('store readiness and the monthly amount can change without interrupting trial or charging a stale quote',async()=>{
  let current = snapshot('trial',1);
  const ui=controls((action,fields)=>{
    if(action==='accountCheckout') {
      assert.equal(fields.expectedPriceKrw,4900);
      throw Object.assign(new Error('새 월 구독료를 확인해 주세요.'),{code:'price_changed'});
    }
    return current;
  },{settings:false});
  await ui.binding.check();
  current=snapshot('trial',2); current.account.monthlyPriceKrw=7300;
  await ui.click('Pro로 업그레이드');
  assert.match(ui.status.textContent,/월 7,300원/);
  assert.match(ui.note.textContent,/새 월 구독료/);
  assert.equal(ui.note.hidden,false);
  assert.deepEqual(ui.calls,['accountStatus','accountCheckout','accountStatus']);
  current=snapshot('trial',3); delete current.account.monthlyPriceKrw; // Also covers a pre-offer server.
  await ui.binding.check();
  assert.match(ui.status.textContent,/무료 체험.*판매를 준비/);
  assert.equal(ui.button('Pro로 업그레이드').hidden,true);
  assert.equal(ui.button('상태 다시 확인').hidden,false);
});

test('a stale broadcast and an in-flight status from before logout cannot restore Pro', async () => {
  let resolveStatus;
  const status = new Promise(resolve => { resolveStatus = resolve; });
  const ui = controls(action => action === 'accountSignOut' ? snapshot('signed_out', 4) : status);
  ui.binding.apply(snapshot('pro', 3));
  const pending = ui.binding.check();
  await ui.click('로그아웃');
  resolveStatus(snapshot('pro', 5)); // Even a higher revision belongs to the previous invocation.
  await pending;
  ui.binding.apply(snapshot('pro', 2));
  assert.deepEqual(ui.states, ['pro','signed_out']);
  assert.equal(ui.button('Google로 로그인').hidden, false);
  assert.equal(ui.button('로그아웃').hidden, true);
  assert.equal(ui.button('Pro로 업그레이드').hidden, true);
  assert.equal(ui.note.hidden, true);
});

test('retrying a failed status refresh clears its error and restores access controls', async () => {
  let offline = true;
  const ui = controls(() => {
    if (offline) throw new Error('연결을 확인해 주세요.');
    return snapshot('expired', 1);
  });
  await ui.binding.check();
  assert.equal(ui.note.hidden, false);
  assert.equal(ui.note.textContent, '연결을 확인해 주세요.');
  offline = false;
  await ui.click('상태 다시 확인');
  assert.equal(ui.note.hidden, true);
  assert.equal(ui.button('상태 다시 확인').hidden, false);
  assert.equal(ui.button('Pro로 업그레이드').hidden, false);
  assert.match(ui.status.textContent, /체험이 끝났어요/);
  assert.deepEqual(ui.calls, ['accountStatus','accountStatus']);
});

test('unconfigured installs identify the source setup guide and offer no unusable login or checkout', async () => {
  const ui=controls(()=>snapshot('setup',1));
  await ui.binding.check();
  assert.match(ui.status.textContent,/로그인 설정이 없어요/);
  assert.match(ui.status.textContent,/docs\/service-setup\.md/);
  for (const label of ['Google로 로그인','로그아웃','Pro로 업그레이드','상태 다시 확인'])
    assert.equal(ui.button(label).hidden,true);
});

test('authenticated service outage supports retry and logout; confirmed expired Pro can renew', async () => {
  let view={...snapshot('unavailable',1),account:{state:'unavailable',issue:'setup'}};
  const ui=controls(()=>view);
  await ui.binding.check();
  assert.match(ui.status.textContent,/로그인했지만.*서버 설정/);
  assert.equal(ui.button('Google로 로그인').hidden,true);
  assert.equal(ui.button('로그아웃').hidden,false);
  assert.equal(ui.button('Pro로 업그레이드').hidden,true);
  view=snapshot('expired',2);
  view.account.proEndsAt='2026-01-01T00:00:00Z';
  await ui.click('상태 다시 확인');
  assert.match(ui.status.textContent,/Pro 이용 기간이 끝/);
  assert.equal(ui.button('Pro 구독 갱신').hidden,false);
  await ui.click('Pro 구독 갱신');
  assert.equal(ui.states.at(-1),'expired');
  assert.match(ui.note.textContent,/결제 후/);
});

test('a panel left open through the end of its paid period rechecks the server and updates controls',async()=>{
  const ended=snapshot('expired',3);
  ended.account.proEndsAt='2026-01-01T00:00:00Z';
  const ui=controls(()=>ended,{settings:false});
  const paid=snapshot('pro',2);
  paid.account.proEndsAt=ended.account.proEndsAt;
  ui.binding.apply(paid);
  assert.match(ui.status.textContent,/상위 AI 포함.*유료 모델/);
  assert.equal(ui.button('로그아웃').hidden,true);
  const [deadline]=ui.timers;
  assert.ok(deadline);
  deadline();await settled();
  assert.equal(ui.timers.size,0);
  assert.deepEqual(ui.states,['pro','expired']);
  assert.doesNotMatch(ui.status.textContent,/유료 모델/);
  assert.equal(ui.button('Pro 구독 갱신').hidden,false);
});

test('a new account UI blocks model access and checkout until the previous worker is reloaded',async()=>{
  for (const state of ['trial','expired','pro']) {
    const view=snapshot(state,1);
    delete view.includedAI;
    const ui=controls(()=>view);
    await ui.binding.check();
    assert.match(ui.status.textContent,/다시 로드/);
    assert.equal(ui.states.at(-1),'update_required');
    assert.equal(ui.button('Pro로 업그레이드').hidden,true);
  }
});

test('paid entitlement stays visible and refreshable when the included Pro model is unavailable',async()=>{
  const paid=snapshot('pro',1);
  paid.account.defaultModel='';
  const ui=controls(()=>snapshot('pro',2),{settings:false});
  ui.binding.apply(paid);
  assert.match(ui.status.textContent,/Pro 이용 중.*Pro AI를 준비/);
  assert.equal(ui.button('Pro로 업그레이드').hidden,true);
  await ui.click('상태 다시 확인');
  assert.match(ui.status.textContent,/상위 AI 포함.*유료 모델/);
  assert.equal(ui.button('상태 다시 확인').hidden,true);
});
