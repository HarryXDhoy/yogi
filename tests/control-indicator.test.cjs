const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = readFileSync(path.join(__dirname, '../extension/control-indicator.js'), 'utf8');

function indicatorFixture() {
  const parts = new Map();
  const pending = new Set();
  let stops = 0;
  const layer = {
    dataset: {},
    style: {setProperty(name,value) { this[name] = value; }},
    setAttribute() {},
    remove() { this.removed = true; },
    querySelector(selector) {
      if (!parts.has(selector)) parts.set(selector, {
        textContent: '',
        setAttribute(name,value) { this[name] = value; },
        addEventListener(name,handle) { this[name] = handle; },
      });
      return parts.get(selector);
    },
  };
  const root = {ownerDocument:{createElement:() => layer}, prepend(node) { this.firstChild = node; }};
  const ctx = vm.createContext({
    setTimeout(callback) { pending.add(callback); return callback; },
    clearTimeout(callback) { pending.delete(callback); },
  });
  vm.runInContext(source,ctx);
  const ui = ctx.YogiControlIndicator.create(root, () => { stops++; ui.hide(); });
  return {
    ui,layer,root,
    live:() => parts.get('.yj-control-live').textContent,
    expression:() => parts.get('.yj-control-mark')['data-yj-expression'],
    stop:trusted => parts.get('.yj-control-stop').click({isTrusted:trusted,stopPropagation() {}}),
    stops:() => stops,
    tick() { for (const callback of pending) { pending.delete(callback); callback(); } },
  };
}

test('the work indicator displays a compact status and stop control without a viewport effect', () => {
  const {layer} = indicatorFixture();
  const [css, markup] = layer.innerHTML.split('</style>');
  assert.match(css, /\[data-yj-control\]\s*\{[^}]*display:contents/);
  assert.doesNotMatch(layer.innerHTML, /yj-control-(edge|dots)|yj-dot-drift|yj-control-breathe/);
  assert.match(markup, /class="yj-control-pill"/);
  assert.match(markup, /aria-label="요기 작업 멈추기"/);
});

test('observing and recovering stay visible between actions; only active input asks the user to wait', () => {
  const {ui,layer,tick,live} = indicatorFixture();
  ui.phase('checking');
  assert.match(live(),/화면 확인/);
  ui.show('type');
  assert.match(live(),/내용을 입력.*사용하지 마세요/);
  ui.phase('recovery');
  tick();
  assert.equal(layer.dataset.state,'recovery');
  assert.match(live(),/다른 방법/);
  assert.doesNotMatch(live(),/사용하지 마세요/);
  assert.equal(layer.dataset.action,undefined);
  ui.phase('approval');
  assert.match(live(),/허용해 주세요/);
  ui.phase('loading');
  assert.match(live(),/페이지 이동/);
  ui.hide();
  assert.equal(live(),'');
  assert.equal(layer.dataset.state,'idle');
});

test('the companion keeps its identity while observing, acting, and waiting for a choice', () => {
  const {ui,layer,expression,live,tick} = indicatorFixture();
  ui.phase('checking');
  assert.equal(expression(),'reading');
  ui.show('click');
  assert.equal(expression(),'acting');
  ui.phase('choice');
  assert.equal(expression(),'waiting');
  assert.match(live(), /답변을 기다리고/);
  // A completion notification from the previous click must not dismiss the question.
  ui.done('click');
  tick();
  assert.equal(layer.dataset.state, 'choice');
  ui.phase('loading');
  assert.equal(expression(),'reading');
});

test('stale completion never hides a new task, and a single completed action clears itself', () => {
  const {ui,layer,tick} = indicatorFixture();
  ui.show('click');
  ui.done('click');
  ui.phase('checking');
  tick();
  assert.equal(layer.dataset.state,'checking');
  ui.done('click');
  assert.equal(layer.dataset.state,'checking');
  ui.show('select');
  ui.done('select');
  assert.equal(layer.dataset.state,'done');
  tick();
  assert.equal(layer.dataset.state,'idle');
  ui.done('tab');
  assert.equal(layer.dataset.state,'done');
  ui.destroy();
  tick();
  assert.equal(layer.removed,true);
  assert.equal(layer.dataset.state,'idle');
});

test('the stop control cancels live or pending work only for an actual user click', () => {
  const {ui,root,layer,stop,stops} = indicatorFixture();
  assert.equal(root.firstChild,layer);
  stop(true);
  assert.equal(stops(),0);
  for (const phase of ['checking','recovery','approval','loading']) {
    ui.phase(phase);
    stop(false);
    assert.equal(layer.dataset.state,phase);
    stop(true);
    assert.equal(layer.dataset.state,'idle');
  }
  assert.equal(stops(),4);
  ui.show('scroll');
  stop(true);
  assert.equal(stops(),5);
  ui.show('click');
  ui.done('click');
  stop(true);
  assert.equal(stops(),5);
});

test('every action Yogi can perform keeps its notice and stop button on screen', () => {
  // The runner, the pointer feature and typing tools name these actions.
  for (const action of ['scroll','click','type','select','key','tab','drag','move']) {
    const {ui,layer,live,stop,stops,tick} = indicatorFixture();
    ui.phase('checking');
    ui.show(action);
    assert.equal(layer.dataset.state,'active',action);
    assert.match(live(),/사용하지 마세요/,action);
    stop(true);
    assert.equal(stops(),1,action);
    ui.show(action);
    ui.done(action);
    assert.equal(layer.dataset.state,'done',action);
    tick();
  }
});
