const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const vm = require('node:vm');

const source = readFileSync(join(__dirname, '../extension/account-ui.js'), 'utf8');
test('the compact panel exposes remaining usage before the conversation and has a dedicated settings button',()=>{
  const panel=readFileSync(join(__dirname,'../extension/companion.js'),'utf8').split('<section class="panel"')[1];
  const summary=panel.indexOf('class="planSummary" role="group" aria-label="남은 사용량"');
  assert.ok(summary>=0 && summary<panel.indexOf('class="chatWorkspace"'));
  assert.match(panel.split('</header>')[0], /class="icon settings"/);
});
test('the approval menu is available with settings closed and the stop control stays with the composer',()=>{
  const markup=readFileSync(join(__dirname,'../extension/companion.js'),'utf8').split('<section class="panel"')[1].split('</section>`;')[0];
  assert.doesNotMatch(markup,/class="moreOptions"|class="swatchToggle"|class="voiceSound"/);
  assert.match(markup,/class="accountControls"/);
  assert.match(markup,/<button class="approvalToggle"[^>]*aria-controls="yj-approval-menu"/);
  const composer=markup.split('<div class="composerArea">')[1];
  assert.match(composer,/class="status" role="status"/);
  assert.match(composer,/class="stopTask"[^>]*hidden/);
  assert.match(composer,/<textarea class="question" id="yj-question"/);
  const toolbar=composer.split('class="composerTools"')[1];
  assert.ok(toolbar);
  assert.match(toolbar,/class="attachFile"[^>]+aria-label="파일 첨부"/);
  assert.match(composer,/class="fileInput" type="file" multiple/);
  assert.match(toolbar,/class="approvalToggle"/);
  assert.match(toolbar,/class="voiceMic"/);
  assert.match(toolbar,/class="send" type="submit"/);
});
const settled = () => new Promise(resolve => setImmediate(resolve));
const snapshot = (state, modelRevision) => ({
  account:{state, usage:{used:0,unit:'tasks',limit:state==='pro' ? 75 : 10,resetsAt:'2099-12-01T00:00:00Z'},proAllowance:{unit:'tasks',limit:75}, defaultModel:state==='pro' ? '유료 모델' : '기본 모델', monthlyPriceKrw:9900},
  modelRevision, monthlyQuota:true, includedAI:true, info:{provider:'yogi'},
});

function controls(reply,{settings=true, language, withSummary=true}={}) {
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
  if (language) {
    for (const name of ['english.js','i18n.js'])
      vm.runInContext(readFileSync(join(__dirname,'../extension',name),'utf8'),ctx);
    ctx.YogiI18n.set(language);
  }
  vm.runInContext(source, ctx);
  const box = element(), summary=element(), calls = [], states = [];
  const binding = ctx.YogiAccountUI.bind(box, {settings,summary:withSummary ? summary : undefined,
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
  const [amount,meter,period]=summary.children;
  return {binding, button, click, status, summary, amount, meter, period, note, win, calls, states, timers};
}

test('Google login opens the monthly free tier; checkout leaves it locked until a focus refresh returns Pro', async () => {
  let next = snapshot('signed_out', 0);
  const ui = controls(action => {
    if (action === 'accountSignIn') next = snapshot('free', 1);
    return next;
  });
  await ui.binding.check();
  await ui.click('Google로 로그인');
  assert.match(ui.status.textContent, /요기 무료/);
  assert.doesNotMatch(ui.status.textContent, /기본 모델/);
  assert.match(ui.status.textContent,/월 9,900원/);
  assert.equal(ui.button('Google로 로그인').hidden, true);
  await ui.click('Pro로 업그레이드');
  assert.equal(ui.states.at(-1), 'free');
  assert.equal(ui.note.hidden, false);
  assert.match(ui.note.textContent, /자동으로 확인/);
  assert.equal(ui.timers.size, 1);

  next = snapshot('pro', 2); // The server has now recorded the payment.
  ui.win.dispatchEvent(new Event('focus'));
  await settled();
  assert.equal(ui.states.at(-1), 'pro');
  assert.equal(ui.status.textContent, '요기 Pro 이용 중');
  assert.equal(ui.button('Pro로 업그레이드').hidden, true);
  assert.equal(ui.note.hidden, true);
  assert.equal(ui.timers.size, 1);
  assert.deepEqual(ui.calls, ['accountStatus','accountSignIn','accountCheckout','accountStatus']);
});

test('store readiness and the monthly amount can change without interrupting the free plan or charging a stale quote',async()=>{
  let current = snapshot('free',1);
  const ui=controls((action,fields)=>{
    if(action==='accountCheckout') {
      assert.equal(fields.expectedPriceKrw,9900);
      assert.deepEqual({...fields.expectedAllowance},{unit:'tasks',limit:75});
      throw Object.assign(new Error('새 월 구독료를 확인해 주세요.'),{code:'price_changed'});
    }
    return current;
  },{settings:false});
  await ui.binding.check();
  current=snapshot('free',2); current.account.monthlyPriceKrw=7300; current.account.proAllowance={unit:'tasks',limit:80};
  await ui.click('Pro로 업그레이드');
  assert.match(ui.status.textContent,/월 7,300원.*80건/);
  assert.match(ui.note.textContent,/새 월 구독료/);
  assert.equal(ui.note.hidden,false);
  assert.deepEqual(ui.calls,['accountStatus','accountCheckout','accountStatus']);
  current=snapshot('free',3); delete current.account.monthlyPriceKrw; // Also covers a pre-offer server.
  await ui.binding.check();
  assert.match(ui.status.textContent,/요기 무료.*판매를 준비/);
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
    return snapshot('free', 1);
  });
  await ui.binding.check();
  assert.equal(ui.note.hidden, false);
  assert.equal(ui.note.textContent, '연결을 확인해 주세요.');
  offline = false;
  await ui.click('상태 다시 확인');
  assert.equal(ui.note.hidden, true);
  assert.equal(ui.button('상태 다시 확인').hidden, true);
  assert.equal(ui.button('Pro로 업그레이드').hidden, false);
  assert.match(ui.status.textContent, /요기 무료/);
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

test('authenticated service outage supports retry and logout; lapsed Pro can subscribe from the free tier', async () => {
  let view={...snapshot('unavailable',1),account:{state:'unavailable',issue:'setup'}};
  const ui=controls(()=>view);
  await ui.binding.check();
  assert.match(ui.status.textContent,/로그인했지만.*서버 설정/);
  assert.equal(ui.button('Google로 로그인').hidden,true);
  assert.equal(ui.button('로그아웃').hidden,false);
  assert.equal(ui.button('Pro로 업그레이드').hidden,true);
  view=snapshot('free',2);
  view.account.proEndsAt='2026-01-01T00:00:00Z';
  await ui.click('상태 다시 확인');
  assert.match(ui.status.textContent,/요기 무료/);
  assert.equal(ui.amount.textContent,'남은 사용량 100%');
  assert.equal(ui.button('Pro로 업그레이드').hidden,false);
  await ui.click('Pro로 업그레이드');
  assert.equal(ui.states.at(-1),'free');
  assert.match(ui.note.textContent,/결제 후/);
});

test('a panel left open through the end of its paid period rechecks the server and updates controls',async()=>{
  const ended=snapshot('free',3);
  ended.account.proEndsAt='2026-01-01T00:00:00Z';
  const ui=controls(()=>ended,{settings:false});
  const paid=snapshot('pro',2);
  paid.account.proEndsAt=ended.account.proEndsAt;
  ui.binding.apply(paid);
  assert.match(ui.status.textContent,/Pro 이용 중.*2026.*까지$/);
  assert.equal(ui.button('로그아웃').hidden,true);
  const [deadline]=ui.timers;
  assert.ok(deadline);
  deadline();await settled();
  assert.equal(ui.timers.size,1);
  assert.deepEqual(ui.states,['pro','free']);
  assert.doesNotMatch(ui.status.textContent,/유료 모델/);
  assert.equal(ui.button('Pro로 업그레이드').hidden,false);
});

test('a new account UI blocks model access and checkout until the previous worker is reloaded',async()=>{
  for (const state of ['free','trial','expired','pro']) {
    const view=snapshot(state,1);
    delete view.monthlyQuota;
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
  assert.match(ui.status.textContent,/Pro 이용 중.*잠시 후 다시 확인/);
  assert.equal(ui.button('Pro로 업그레이드').hidden,true);
  await ui.click('상태 다시 확인');
  assert.equal(ui.status.textContent,'요기 Pro 이용 중');
  assert.equal(ui.button('상태 다시 확인').hidden,true);
});

test('same-revision usage updates the balance and reset date for successive monthly allowances',()=>{
  const ui=controls(()=>{throw Error('unneeded refresh');});
  const row=snapshot('free',2);
  row.account.usage.used=9; ui.binding.apply(row);
  assert.equal(ui.amount.textContent,'남은 사용량 10%');
  assert.equal(ui.meter.value,10);
  assert.equal(ui.meter.max,100);
  row.account.usage.used=10; ui.binding.apply(row);
  assert.equal(ui.amount.textContent,'남은 사용량 0%');
  assert.match(ui.period.textContent,/이번 달 무료 사용량을 다 썼어요/);
  assert.match(ui.period.textContent,/2099.*부터 새 요청을 보낼 수 있어요/);
  assert.equal(ui.binding.limitMessage,ui.amount.textContent+' · '+ui.period.textContent);
  assert.equal(ui.button('Pro로 업그레이드').hidden,false);
  const next=snapshot('free',2);next.account.usage.resetsAt='2100-01-01T00:00:00Z';
  ui.binding.apply(next);
  assert.match(ui.period.textContent,/2100.*갱신/);
  ui.binding.apply({...next,usageRevision:4});
  ui.binding.apply({...row,usageRevision:3});
  assert.equal(ui.amount.textContent,'남은 사용량 100%');
  assert.equal(ui.binding.limitMessage,'');
});

test('the panel, settings and inline fallback use the localized share of the current allowance',()=>{
  for (const settings of [true,false]) {
    const ui=controls(()=>{}, {settings,language:'en'});
    const free=snapshot('free',1);
    free.account.usage.used=3;
    ui.binding.apply(free);
    assert.equal(ui.amount.textContent,'70% remaining');
    const paid=snapshot('pro',2);
    paid.account.usage={...paid.account.usage,unit:'krw',limit:1000,used:999};
    ui.binding.apply(paid);
    assert.equal(ui.amount.textContent,'Less than 1% remaining');
    paid.account.usage.used=1100;
    ui.binding.apply(paid);
    assert.equal(ui.amount.textContent,'0% remaining');
    assert.match(ui.binding.limitMessage,/used your Pro allowance/);
    assert.equal(ui.meter.value,0);
    paid.account.usage=null;
    ui.binding.apply(paid);
    assert.ok(ui.summary.hidden);
    assert.equal(ui.amount.textContent,'');
    assert.equal(ui.binding.limitMessage,'');
  }
  const ui=controls(()=>{}, {withSummary:false,language:'en'});
  const free=snapshot('free',1);
  free.account.usage.used=3;
  ui.binding.apply(free);
  assert.match(ui.status.textContent,/70% remaining/);
});

test('paid balances use percentages and checkout still quotes the original won amounts',async()=>{
  const free=snapshot('free',1);
  free.account.monthlyPriceKrw=4900;
  free.account.proAllowance={unit:'krw',limit:4500};
  const paid=snapshot('pro',2);
  paid.account.defaultModel='gpt-6.2-sol';
  paid.account.usage={unit:'krw',limit:4500,used:1125,resetsAt:'2099-12-01T00:00:00Z'};
  const ui=controls((action,fields)=>{
    if(action==='accountCheckout') {
      assert.equal(fields.expectedPriceKrw,4900);
      assert.deepEqual({...fields.expectedAllowance},{unit:'krw',limit:4500});
      return paid;
    }
    return free;
  });
  await ui.binding.check();
  assert.match(ui.status.textContent,/월 4,900원 \(부가세 포함\).*AI 예산 4,500원/);
  await ui.click('Pro로 업그레이드');
  assert.equal(ui.status.textContent,'요기 Pro 이용 중');
  assert.equal(ui.amount.textContent,'남은 사용량 75%');
  assert.match(ui.period.textContent,/이번 이용 기간.*2099/);
  assert.doesNotMatch(ui.period.textContent,/원/);
  assert.equal(ui.meter.value,75);
  assert.equal(ui.meter.max,100);
  paid.account.usage.used=4499; ui.binding.apply(paid);
  assert.equal(ui.amount.textContent,'남은 사용량 1% 미만');
  assert.ok(ui.meter.value>0 && ui.meter.value<1);
  assert.equal(ui.binding.limitMessage,'');
  paid.account.usage.used=4500; ui.binding.apply(paid);
  assert.equal(ui.amount.textContent,'남은 사용량 0%');
  assert.match(ui.period.textContent,/Pro 사용량을 다 썼어요/);
  assert.match(ui.period.textContent,/2099.*다음 구독 결제가 완료되면 새 사용량/);
  assert.equal(ui.binding.limitMessage,ui.amount.textContent+' · '+ui.period.textContent);
  assert.equal(ui.button('Pro로 업그레이드').hidden,true);
  ui.binding.apply(snapshot('signed_out',3));
  assert.equal(ui.summary.hidden,true);
  assert.equal(ui.amount.textContent,'');
  assert.equal(ui.period.textContent,'');
  assert.equal(ui.binding.limitMessage,'');
});

test('a refunded paid period shows zero available budget while preserving Pro status',()=>{
  const paid=snapshot('pro',3);
  paid.account.defaultModel='';
  paid.account.usage={unit:'krw',used:287,limit:0,resetsAt:'2099-12-01T00:00:00Z'};
  const ui=controls(()=>paid);
  ui.binding.apply(paid);
  assert.match(ui.status.textContent,/Pro 이용 중.*이번 이용 기간에 쓸 수 있는 AI 예산이 없어요/);
  assert.doesNotMatch(ui.status.textContent,/잠시 후 다시 확인/);
  assert.match(ui.period.textContent,/이번 회차에 쓸 수 있는 Pro 사용량이 없어요/);
  assert.doesNotMatch(ui.binding.limitMessage,/다 썼어요/);
  assert.equal(ui.amount.textContent,'남은 사용량 0%');
  assert.equal(ui.meter.value,0);
  assert.equal(ui.button('Pro로 업그레이드').hidden,true);
});

function exhausted(revision=1) {
  const row=snapshot('free',revision);
  row.account.usage.used=row.account.usage.limit;
  row.account.monthlyPriceKrw=4900;
  row.account.proAllowance={unit:'krw',limit:2200};
  return row;
}

test('a current verified free quota exposes its reset and the offered subscription terms',()=>{
  const {binding}=controls(()=>{});
  const row=exhausted();
  binding.apply(snapshot('free',1)); assert.equal(binding.freeExhaustion,null);
  binding.apply({...row,usageRevision:1});
  const model=binding.freeExhaustion;
  assert.equal(model.limit,10);
  assert.equal(model.resetsAt,row.account.usage.resetsAt);
  assert.equal(model.monthlyPriceKrw,4900);
  assert.deepEqual({...model.proAllowance},{unit:'krw',limit:2200});
  model.proAllowance.limit=9999;
  assert.equal(binding.freeExhaustion.proAllowance.limit,2200);
  binding.apply(snapshot('free',1)); // Delayed previous balance.
  assert.equal(binding.freeExhaustion.key,model.key);
  const missing=exhausted(1); delete missing.account.monthlyPriceKrw;
  binding.apply({...missing,usageRevision:2});
  assert.equal(binding.freeExhaustion.key,model.key);
  assert.equal(binding.freeExhaustion.monthlyPriceKrw,null);
  assert.equal(binding.freeExhaustion.proAllowance,null);
  for (const state of ['pro','unavailable','signed_out','setup']) {
    binding.apply({...row,modelRevision:2,account:{...row.account,state}});
    assert.equal(binding.freeExhaustion,null);
  }
  binding.apply({...row,modelRevision:3,monthlyQuota:false}); assert.equal(binding.freeExhaustion,null);
  const expired=exhausted(4); expired.account.usage.resetsAt='2000-01-01T00:00:00Z';
  binding.apply(expired); assert.equal(binding.freeExhaustion,null);
  const renewed=snapshot('free',4); renewed.account.usage.resetsAt='2100-01-01T00:00:00Z';
  binding.apply(renewed); assert.equal(binding.freeExhaustion,null);
});

test('the exhausted dialog opens one checkout for exactly the displayed offer and refreshes after payment',async()=>{
  const row=exhausted();
  let finishCheckout;
  const ui=controls((action,fields)=>{
    if (action==='accountStatus') return snapshot('pro',2);
    assert.equal(action,'accountCheckout');
    assert.equal(fields.expectedPriceKrw,4900);
    assert.equal(fields.expectedModelRevision,1);
    assert.equal(fields.expectedFreeResetAt,row.account.usage.resetsAt);
    assert.deepEqual({...fields.expectedAllowance},{unit:'krw',limit:2200});
    return new Promise(resolve=>{finishCheckout=resolve;});
  });
  ui.binding.apply(row);
  const model=ui.binding.freeExhaustion, first=ui.binding.checkoutExhausted(model);
  assert.equal((await ui.binding.checkoutExhausted(model)).ok,false);
  assert.deepEqual(ui.calls,['accountCheckout']);
  finishCheckout(row);
  assert.equal((await first).ok,true);
  assert.match(ui.note.textContent,/자동으로 확인/);
  ui.win.dispatchEvent(new Event('focus')); await settled();
  assert.equal(ui.binding.freeExhaustion,null);
  assert.equal(ui.states.at(-1),'pro');
});

test('an obsolete account, period, price or allowance cannot authorize a dialog checkout',async()=>{
  const ui=controls(()=>{throw Error('unexpected checkout');});
  for (const change of [
    row=>{row.modelRevision++;},
    row=>{row.account.usage.resetsAt='2100-01-01T00:00:00Z';},
    row=>{row.account.usage.used=0;},
    row=>{row.account.monthlyPriceKrw=9900;},
    row=>{row.account.proAllowance.limit=1;},
    row=>{row.account.proAllowance.unit='tasks';},
    row=>{row.account.proAllowance=null;},
    row=>{row.account.state='pro';},
  ]) {
    const first=exhausted(20+ui.states.length);
    ui.binding.apply(first);
    const displayed=ui.binding.freeExhaustion;
    const next=exhausted(first.modelRevision); change(next);
    ui.binding.apply(next);
    const reply=await ui.binding.checkoutExhausted(displayed);
    assert.equal(reply.ok,false); assert.ok(reply.message);
  }
  assert.deepEqual(ui.calls,[]);
});

test('a server quote change refreshes the dialog terms and returns an actionable error',async()=>{
  const next=exhausted(); next.account.monthlyPriceKrw=6200;
  const ui=controls(action=>{
    if (action==='accountStatus') return {...next,usageRevision:1};
    throw Object.assign(Error('구독 조건이 변경됐어요.'),{code:'price_changed'});
  });
  ui.binding.apply(exhausted());
  const result=await ui.binding.checkoutExhausted(ui.binding.freeExhaustion);
  assert.equal(result.ok,false);
  assert.equal(result.message,'구독 조건이 변경됐어요.');
  assert.equal(ui.binding.freeExhaustion.monthlyPriceKrw,6200);
  assert.deepEqual(ui.calls,['accountCheckout','accountStatus']);
});

test('an account switch discovered by checkout updates the prompt without waiting for a purchase',async()=>{
  const other={...exhausted(2),checkoutOpened:false};
  const ui=controls(()=>other);
  ui.binding.apply(exhausted(1));
  const old=ui.binding.freeExhaustion;
  const result=await ui.binding.checkoutExhausted(old);
  assert.equal(result.ok,false);
  assert.notEqual(ui.binding.freeExhaustion.key,old.key);
  assert.equal(ui.note.hidden,true);
  assert.deepEqual(ui.calls,['accountCheckout']);
});

test('both checkout surfaces submit the annual amount, one monthly budget and a bound account',async()=>{
  const row=exhausted(), budget={unit:'krw',limit:4500};
  row.account.annualOffer={priceKrw:53900,monthlyBudgetKrw:4500};
  row.account.proAllowance=budget;
  const checkout=[];
  const ui=controls((action,fields)=>{if(action==='accountCheckout') checkout.push(structuredClone(fields));return row;});
  ui.binding.apply(row);
  assert.match(ui.status.textContent,/매달 AI 예산 4,500원/);
  assert.ok(!ui.button('월간 구독 · 4,900원').hidden);
  await ui.click('연간 구독 · 53,900원');
  assert.deepEqual(checkout[0],{intervalMonths:12,expectedPriceKrw:53900,expectedAllowance:budget,expectedModelRevision:1});
  const displayed={...ui.binding.freeExhaustion,intervalMonths:12};
  await ui.binding.checkoutExhausted(displayed);
  assert.equal(checkout[1].expectedFreeResetAt,row.account.usage.resetsAt);
  assert.equal(checkout[1].intervalMonths,12);
  row.account.annualOffer={priceKrw:51900,monthlyBudgetKrw:4500};
  ui.binding.apply({...row,usageRevision:2});
  assert.equal((await ui.binding.checkoutExhausted(displayed)).ok,false);
  assert.equal(checkout.length,2);
});

test('annual subscribers see monthly budget renewal separately from expiration of the full year',()=>{
  const paid=snapshot('pro',2);paid.account.billingIntervalMonths=12;
  paid.account.proEndsAt='2100-01-01T00:00:00Z';
  paid.account.usage={used:4500,unit:'krw',limit:4500,resetsAt:'2099-11-01T00:00:00Z'};
  const ui=controls(()=>paid);ui.binding.apply(paid);
  assert.match(ui.status.textContent,/Pro 연간/);assert.equal(ui.amount.textContent,'남은 사용량 0%');
  assert.match(ui.period.textContent,/다음 달 AI 예산/);assert.doesNotMatch(ui.period.textContent,/결제/);
  paid.account.usage.resetsAt=paid.account.proEndsAt;
  ui.binding.apply({...paid,usageRevision:1});assert.match(ui.period.textContent,/다음 구독 결제/);
});
