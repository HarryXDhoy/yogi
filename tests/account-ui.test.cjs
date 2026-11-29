const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const vm = require('node:vm');

const source = readFileSync(join(__dirname, '../extension/account-ui.js'), 'utf8');
const settled = () => new Promise(resolve => setImmediate(resolve));
const snapshot = (state, modelRevision) => ({
  account:{state, trialEndsAt:'2026-12-13T00:00:00Z', defaultModel:'체험 모델'},
  modelRevision, info:{provider:'yogi'},
});

function controls(reply) {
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
  const binding = ctx.YogiAccountUI.bind(box, {settings:true,
    send:async action => { calls.push(action); return reply(action); },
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
  await ui.click('Google로 무료 시작');
  assert.match(ui.status.textContent, /무료 체험.*체험 모델/);
  assert.equal(ui.button('Google로 무료 시작').hidden, true);
  await ui.click('Pro로 업그레이드');
  assert.equal(ui.states.at(-1), 'trial');
  assert.equal(ui.note.hidden, false);
  assert.match(ui.note.textContent, /자동으로 확인/);
  assert.equal(ui.timers.size, 1);

  next = snapshot('pro', 2); // The server has now recorded the payment.
  ui.win.dispatchEvent(new Event('focus'));
  await settled();
  assert.equal(ui.states.at(-1), 'pro');
  assert.match(ui.status.textContent, /Pro 이용 중/);
  assert.equal(ui.button('Pro로 업그레이드').hidden, true);
  assert.equal(ui.note.hidden, true);
  assert.equal(ui.timers.size, 0);
  assert.deepEqual(ui.calls, ['accountStatus','accountSignIn','accountCheckout','accountStatus']);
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
  assert.equal(ui.button('Google로 무료 시작').hidden, false);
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
  assert.equal(ui.button('상태 다시 확인').hidden, true);
  assert.equal(ui.button('Pro로 업그레이드').hidden, false);
  assert.match(ui.status.textContent, /체험이 끝났어요/);
  assert.deepEqual(ui.calls, ['accountStatus','accountStatus']);
});
