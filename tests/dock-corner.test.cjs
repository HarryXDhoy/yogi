const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {test} = require('node:test');
const vm = require('node:vm');

const source = name => readFileSync(join(__dirname, '../extension', name + '.js'), 'utf8');
function fixture(saved) {
  const writes = [];
  let opened = 0;
  const local = {setAccessLevel:async()=>{}, get:async()=>saved};
  const chrome = {storage:{local}, runtime:{async sendMessage(message) {
    writes.push(message.corner);
    saved.logoCorner = message.corner;
    return {ok:true};
  }}};
  const context = vm.createContext({innerWidth:800, innerHeight:600, chrome,
    document:{createElement() {
      const listeners = new Map();
      return {dataset:{}, style:{setProperty(){}}, offsetWidth:44, offsetHeight:44,
        setAttribute(){}, setPointerCapture(){},
        getBoundingClientRect:()=>({left:700, top:500}),
        addEventListener:(type, fn)=>listeners.set(type, fn),
        fire(type, props={}) {
          listeners.get(type)({type, isTrusted:true, isPrimary:true, button:0, pointerId:1, ...props});
        }};
    }}});
  vm.runInContext(source('dock'), context);
  vm.runInContext(source('config'), context);
  const root = {host:{dataset:{}}, append(){}};
  const logo = context.YogiDock.button(root, ()=>{opened++});
  return {logo, root, writes, dock:context.YogiDock, config:context.YogiConfig, opened:()=>opened};
}

test('release snaps to each corner without opening the logo and the setting survives a new document', async ()=>{
  const storage = {};
  const {logo, root, writes, opened} = fixture(storage);
  assert.equal(root.host.dataset.yogiCorner, 'bottom-right');
  for (const [clientX, clientY, name] of [[20,20,'top-left'],[780,20,'top-right'],
    [20,580,'bottom-left'],[780,580,'bottom-right']]) {
    logo.fire('pointerdown', {clientX:720,clientY:520});
    logo.fire('pointermove', {clientX,clientY});
    assert.equal(logo.dataset.dragging, '');
    logo.fire('pointerup', {clientX,clientY});
    logo.fire('click', {detail:1});
    assert.equal(opened(), 0);
    assert.equal(root.host.dataset.yogiCorner, name);
    assert.equal(writes.at(-1), name);
    const next = fixture(storage);
    next.dock.place(next.root, (await next.config.read()).logoCorner);
    assert.equal(next.root.host.dataset.yogiCorner, name);
  }
});

test('a tap opens once, a cancelled drag leaves the corner intact and keyboard activation still works', ()=>{
  const {logo, root, writes, opened} = fixture({});
  logo.fire('pointerdown', {clientX:720,clientY:520});
  logo.fire('pointermove', {clientX:722,clientY:519});
  logo.fire('pointerup', {clientX:722,clientY:519});
  logo.fire('click', {detail:1});
  assert.equal(opened(), 1);
  logo.fire('pointerdown', {clientX:720,clientY:520});
  logo.fire('pointermove', {clientX:10,clientY:10});
  logo.fire('pointercancel');
  assert.equal(logo.dataset.dragging, undefined);
  assert.equal(root.host.dataset.yogiCorner, 'bottom-right');
  assert.deepEqual(writes, []);
  logo.fire('click', {detail:0});
  assert.equal(opened(), 2);
});

test('standby logo shows a visible status note when openFromLogo fails', async () => {
  const appended = [];
  // The first click fails before the worker answers. The second gets a refusal with a cause.
  let reply = () => { throw Error('Extension context invalidated.'); };
  function makeElement(tag) {
    const listeners = new Map();
    const el = {
      tagName: tag.toUpperCase(),
      dataset: {},
      style: { setProperty() {}, cssText: '' },
      offsetWidth: 44,
      offsetHeight: 44,
      hidden: false,
      disabled: false,
      textContent: '',
      title: '',
      children: [],
      setAttribute(k, v) { this['attr:' + k] = v; },
      setPointerCapture() {},
      getBoundingClientRect: () => ({ left: 700, top: 500 }),
      addEventListener: (type, fn) => listeners.set(type, fn),
      remove() { this.removed = true; },
      attachShadow() {
        const root = { host: el, children: [], append(...nodes) { this.children.push(...nodes); } };
        this.shadow = root;
        return root;
      },
      fire(type, props = {}) {
        return listeners.get(type)?.({ type, isTrusted: true, isPrimary: true, button: 0, pointerId: 1, ...props });
      },
    };
    return el;
  }
  const chrome = {
    runtime: {
      id: 'yogi',
      onMessage: { addListener() {}, removeListener() {} },
      async sendMessage() { return reply(); },
    },
  };
  const context = vm.createContext({
    innerWidth: 800,
    innerHeight: 600,
    chrome,
    AbortController,
    window: { addEventListener() {} },
    document: {
      querySelector: () => null,
      createElement: makeElement,
      documentElement: { append(node) { appended.push(node); } },
    },
  });
  vm.runInContext(source('dock'), context);
  context.YogiDock.offer('#8062E8', 'bottom-right');
  assert.equal(appended.length, 1);
  const shadow = appended[0].shadow;
  const logo = shadow.children.find((el) => el.className === 'yogi-logo');
  const note = shadow.children.find((el) => el.className === 'yogi-launch-note');
  assert.equal(note.hidden, true);
  assert.equal(note['attr:role'], 'status');
  assert.equal(logo['attr:aria-describedby'], note.id);
  logo.fire('click', { detail: 1 });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(note.hidden, false);
  assert.match(note.textContent, /도구 모음/);
  assert.equal(logo.title, note.textContent);
  reply = () => ({ ok: false, code: 'permission' });
  logo.fire('click', { detail: 1 });
  await new Promise((r) => setTimeout(r, 0));
  assert.match(note.textContent, /권한/);
  context.YogiDock.dismiss();
  assert.equal(appended[0].removed, true);
});
