const test = require('node:test');
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const vm = require('node:vm');

const source = 'function total(values) {\n  return values.reduce((a, b) => a + b, 0);\n}\n';

// Exercise the same extension scripts for anonymous editable elements on every
// origin. The double implements only browser editing/focus contracts.
function session() {
  const edits = [];
  const doc = {visibilityState:'visible', activeElement:null};
  const location = new URL('https://' + randomUUID() + '.example/note');
  const selection = {rangeCount:0, removeAllRanges() { this.rangeCount = 0; },
    addRange(range) { this.rangeCount = 1; this.range = range; }, getRangeAt() { return this.range; }};
  doc.getSelection = () => selection;
  class Field {
    constructor(tag = 'textarea', name = 'Source code editor', value = '') {
      this.tag = tag;
      this.name = name;
      this.value = this.innerText = this.innerHTML = this.textContent = value;
      this.className = randomUUID();
      this.isConnected = true;
      this.isContentEditable = false;
      this.maxLength = -1;
      if (tag === 'textarea') this.setSelectionRange(value.length, value.length);
    }
    matches(list) { return list.split(',').includes(this.tag); }
    closest(list) {
      if (this.command && list.includes('[data-terminal]') || this.search && list.includes('[role=search]')) return this;
      return this.matches(list) ? this : null;
    }
    getAttribute(key) { return key === 'aria-label' ? this.name : null; }
    getRootNode() { return doc; }
    contains(node) { return node === this; }
    querySelector() { return null; }
    focus() { doc.activeElement = this; }
    setSelectionRange(start, end) { this.selectionStart = start; this.selectionEnd = end; }
  }
  doc.createRange = () => ({selectNodeContents(node) { this.commonAncestorContainer = node; }, collapse() {}});
  doc.execCommand = (command, _ui, value) => {
    assert.equal(command, 'insertText');
    edits.push(value);
    const el = doc.activeElement;
    if (el.tag === 'textarea') {
      const end = el.selectionStart + value.length;
      el.value = el.value.slice(0, el.selectionStart) + value + el.value.slice(el.selectionEnd);
      el.setSelectionRange(end, end);
    } else {
      el.innerText = el.innerHTML = el.textContent = value;
    }
    return true;
  };
  const ctx = vm.createContext({document:doc, location, Element:Field, window:{getSelection:()=>selection},
    TextUpdateEvent:class { constructor(type, init) { Object.assign(this, init, {type}); } },
    YogiElements:{visible:el=>el.isConnected && !el.hidden, label:el=>el.name, commandArea:'[role=log],[data-terminal]'}});
  for (const name of ['typing', 'code-task']) {
    vm.runInContext(readFileSync(join(__dirname, '../extension', name + '.js'), 'utf8'), ctx);
  }
  const typing = ctx.YogiTyping, api = ctx.YogiCodeTask;
  return {Field, doc, edits, api, typing, observe:el=>api.capture(typing.capture(el))};
}

test('only a current editable code surface receives literal source, independent of host and styling', async () => {
  for (let i = 0; i < 2; i++) {
    const {Field, doc, edits, api, observe} = session();
    const target = new Field(), other = new Field();
    other.focus();
    const draft = api.prepare(source, observe(target));
    assert.equal(draft.requiresConfirmation, false);
    assert.deepEqual(edits, []);
    await api.insert(draft);
    assert.equal(doc.activeElement, target);
    assert.equal(target.value, source);
    assert.equal(other.value, '');
    assert.deepEqual(edits, [source]);
    await assert.rejects(api.insert(draft));
    assert.equal(edits.length, 1);
  }
});

test('credentials, search, terminals, read-only fields and noneditors do not become code targets', () => {
  const {Field, observe} = session();
  for (const [tag, label, props] of [
    ['textarea','인증 코드 편집기',{}], ['textarea','댓글',{}], ['div','Source code editor',{}],
    ['textarea','Source code editor',{readOnly:true}], ['textarea','Code cell',{hidden:true}],
    ['textarea','Code editor',{command:true}], ['textarea','Source code editor',{search:true}],
  ]) assert.equal(observe(Object.assign(new Field(tag, label), props)), null, label);
});

test('an independent button inside an editor keeps its own target', () => {
  const {Field, typing} = session();
  const editor = new Field('div');
  editor.isContentEditable = true;
  const button = new Field('button', 'Open formatting');
  button.closest = selector => selector.includes('button') ? button : editor;
  assert.equal(typing.surface(button), null);
});

test('a populated cell preserves untouched text on both sides of its issued insertion point', async () => {
  const {Field, api, observe} = session();
  const el = new Field('textarea', '코드 셀', 'left right');
  el.setSelectionRange(4, 4);
  const draft = api.prepare(source, observe(el));
  assert.equal(draft.requiresConfirmation, true);
  await api.insert(draft);
  assert.equal(el.value, 'left' + source + ' right');
});

test('selection changes, renames, canceled runs, disconnected fields and changed content do not write', async () => {
  for (const change of [
    el=>el.setSelectionRange(1, 2), el=>el.setSelectionRange(0, 0), el=>{ el.name = 'Renamed code cell'; },
    el=>{ el.value += '!'; }, el=>{ el.isConnected = false; }, el=>{ el.readOnly = true; },
  ]) {
    const {Field, api, edits, observe} = session();
    const el = new Field('textarea', 'Source code', 'preserve');
    const draft = api.prepare(source, observe(el));
    change(el);
    await assert.rejects(api.insert(draft));
    assert.deepEqual(edits, []);
  }
  const {Field, api, edits, observe} = session();
  const el = new Field('textarea', 'Source code', 'existing');
  const mark = observe(el);
  await assert.rejects(api.insert(api.prepare(source, mark), source, () => false));
  for (const [a,b] of [[1,2],[0,0]]) {
    el.setSelectionRange(a,b);
    await assert.rejects(api.insert(api.prepare(source, mark)));
  }
  el.setSelectionRange(1,3);
  const selected = api.prepare(source, observe(el));
  el.setSelectionRange(3,3);
  await assert.rejects(api.insert(selected));
  assert.deepEqual(edits, []);
});

test('appending uses the issued native end position and verifies the entire original buffer', async () => {
  const {Field, api, observe} = session();
  for (const initial of ['one\ntwo', 'one\ntwo\n']) {
    const el = new Field('textarea', 'Code editor', initial);
    el.setSelectionRange(1, 2);
    const draft = api.prepare(source, observe(el), {append:true});
    await api.insert(draft);
    assert.equal(el.value, initial + (initial.endsWith('\n') ? '' : '\n') + source);
  }
});

test('a partial or modified write fails verification without retrying', async () => {
  const {Field, doc, api, observe} = session();
  const field = new Field('textarea', 'Code editor', 'must stay');
  let writes = 0;
  doc.execCommand = () => { writes++; field.value = source; return true; };
  await assert.rejects(api.insert(api.prepare(source, observe(field), {append:true})));
  assert.equal(writes, 1);
});

test('ordinary rich editors can accept text, but visible fragments never provide an end-of-document target', async () => {
  const {Field, api, edits, observe} = session();
  const field = new Field('div');
  field.isContentEditable = true;
  const choice = observe(field);
  assert.equal(choice.canAppend, false);
  assert.throws(() => api.prepare(source, choice, {append:true}));
  await api.insert(api.prepare(source, choice));
  assert.equal(field.innerText, source);
  await assert.rejects(api.insert(api.prepare('new', observe(field))));
  assert.deepEqual(edits, [source]);
});

test('a native EditContext verifies the exact result, and never claims a visible window is the whole file', async () => {
  const {Field, api, observe} = session();
  const field = new Field('div');
  const edits = [];
  field.editContext = {text:'xy',selectionStart:1,selectionEnd:1,dispatchEvent(event) {
    assert.equal(event.type, 'textupdate');
    assert.equal(event.updateRangeStart, 1);
    assert.equal(event.updateRangeEnd, 1);
    this.text = 'x' + event.text + 'y';
    edits.push(event.text);
  }};
  assert.throws(() => api.prepare(source, observe(field), {append:true}));
  await api.insert(api.prepare(source, observe(field)));
  assert.deepEqual(edits, [source]);
  assert.equal(field.editContext.text, 'x' + source + 'y');
  const later = api.prepare('more', observe(field));
  field.editContext = {...field.editContext};
  await assert.rejects(api.insert(later));
  field.editContext.dispatchEvent = () => { edits.push('rejected'); };
  await assert.rejects(api.insert(api.prepare('more', observe(field))));
  assert.deepEqual(edits, [source, 'rejected']);
});

test('invalid drafts, detached documents and hidden rich editors cannot cause a write', async () => {
  const {Field, api, observe, doc, edits} = session();
  const field = new Field('div');
  field.isContentEditable = true;
  const mark = observe(field);
  for (const text of ['', ' ', '\0', 'a'.repeat(6001)]) assert.throws(() => api.prepare(text, mark));
  doc.visibilityState = 'hidden';
  await assert.rejects(api.insert(api.prepare(source, mark), source, () => true));
  assert.deepEqual(edits, []);
});
