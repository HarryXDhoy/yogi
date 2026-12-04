const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const vm = require('node:vm');

const source = file => readFileSync(join(__dirname, '../extension', file), 'utf8');
function fixture(systemDark) {
  const media = new EventTarget();
  media.matches = systemDark;
  const root = {dataset:{},style:{setProperty(name,value) {this[name]=value;}},ownerDocument:{defaultView:{matchMedia(query) {
    assert.equal(query, '(prefers-color-scheme: dark)');
    return media;
  }}}};
  const ctx = vm.createContext({});
  vm.runInContext(source('theme.js'),ctx);
  return {root, ctx, scheme(dark) { media.matches = dark; media.dispatchEvent(new Event('change')); }};
}

test('system theme follows OS changes, an explicit choice persists, and closing detaches its listener', () => {
  const {root, ctx, scheme} = fixture(true);
  const theme = ctx.YogiTheme.bind(root);
  assert.deepEqual(root.dataset, {theme:'system',themeResolved:'dark'});
  const darkPaper = root.style['--yj-paper'];
  theme.set('light'); scheme(false); scheme(true);
  assert.notEqual(root.style['--yj-paper'], darkPaper);
  assert.equal(root.dataset.themeResolved,'light');
  theme.set('dark'); scheme(false);
  assert.equal(root.style['--yj-paper'], darkPaper);
  assert.equal(root.dataset.themeResolved,'dark');
  theme.set('bad-saved-value');
  assert.deepEqual(root.dataset, {theme:'system',themeResolved:'light'});
  scheme(true); assert.equal(root.dataset.themeResolved,'dark');
  theme.destroy(); scheme(false); assert.equal(root.dataset.themeResolved,'dark');
});

test('settings and permission pages share a persisted theme and reject late stale reads', async () => {
  for (const file of ['settings.html','start.html','voice-page.html','handoff-access.html']) {
    const html = source(file);
    assert.ok(html.indexOf('src="theme.js"') >= 0);
    assert.ok(html.indexOf('src="theme-page.js"') > html.indexOf('src="theme.js"'));
  }
  const {root, ctx} = fixture(false);
  let load, listen, onReady, onChange, stored = 'light';
  const note = {textContent:''}, picker = {disabled:true,addEventListener(_, fn) {onChange = fn;}};
  ctx.document = {
    documentElement:root, getElementById:id => id === 'theme' ? picker : note,
    addEventListener(event, fn) {assert.equal(event,'DOMContentLoaded'); onReady = fn;},
  };
  ctx.chrome = {storage:{
    local:{get:() => new Promise(resolve => {load = resolve;}), set:async ({theme}) => {
      stored = theme; listen({theme:{newValue:theme}}, 'local');
    }},
    onChanged:{addListener(fn) {listen = fn;}},
  }};
  vm.runInContext(source('theme-page.js'),ctx);
  const ready = onReady();
  listen({theme:{newValue:'dark'}}, 'local'); load({theme:'light'});
  await ready;
  assert.equal(root.dataset.themeResolved,'dark');
  assert.equal(picker.value,'dark');
  picker.value = 'system'; await onChange();
  assert.equal(stored,'system'); assert.equal(root.dataset.themeResolved,'light');
  ctx.chrome.storage.local.set = async () => {throw Error();};
  picker.value = 'dark'; await onChange();
  assert.equal(picker.value, 'system'); assert.equal(picker.disabled,false);
  assert.match(note.textContent,/다시 선택/);
});
