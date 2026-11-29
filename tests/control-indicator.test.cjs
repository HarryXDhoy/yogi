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
    stop:trusted => parts.get('.yj-control-stop').click({isTrusted:trusted,stopPropagation() {}}),
    stops:() => stops,
    tick() { for (const callback of pending) { pending.delete(callback); callback(); } },
  };
}

test('the repeating dot texture moves by one grid tile only with motion enabled', () => {
  const {layer} = indicatorFixture();
  const css = layer.innerHTML.split('</style>')[0];
  assert.match(css, /\.yj-control-dots::before\s*\{[^}]*background-image:\s*radial-gradient\([^}]*background-size:\s*var\(--yj-dot-pitch\) var\(--yj-dot-pitch\)/);
  const motion = css.match(/@media\s*\(prefers-reduced-motion:\s*no-preference\)\s*\{\s*\.yj-control-dots::before\s*\{\s*animation:\s*([\w-]+)\s+[\d.]+s linear infinite/);
  assert.ok(motion, 'motion preference applies to the dots themselves');
  const keyframes = css.split('@keyframes ' + motion[1] + ' {')[1];
  assert.ok(keyframes);
  assert.match(keyframes, /^\s*from\s*\{\s*transform:translate\(0,0\);\s*\}\s*to\s*\{\s*transform:translate\(var\(--yj-dot-pitch\),var\(--yj-dot-pitch\)\)/);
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
