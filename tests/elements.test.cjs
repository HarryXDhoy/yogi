const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

test('public control names exclude hidden descendants of referenced labels', () => {
  const {api,el} = control({attrs:{'aria-labelledby':'caption'}});
  const label = {checkVisibility:()=>true,closest:()=>null,querySelector:()=>({}),
    textContent:'도움말 PRIVATE',childNodes:[{nodeType:3,nodeValue:'도움말'},
      {nodeType:1,matches:()=>true,childNodes:[{nodeType:3,nodeValue:'PRIVATE'}]}]};
  el.getRootNode=()=>({getElementById:()=>label});
  assert.equal(api.label(el),'도움말');
});

// Only the element metadata, ancestry, local IDs and hit-test used by the scanner
// are needed here. The fixture has no event handlers or browser process.
function control({ tag = 'button', text = '도움말 펼치기', attrs = {}, inForm = false, heading = false,
  region = false, panelId = 'info', occluded = false } = {}) {
  const attributes = { 'aria-controls': 'info', 'aria-expanded': 'false', ...attrs };
  const root = { getElementById: id => id === panelId ? panel : null };
  const panel = {
    id: panelId, isConnected: true,
    contains: () => false,
    getAttribute: key => ({ role:region ? 'region' : null, 'aria-labelledby':region ? 'toggle' : null })[key] ?? null,
  };
  const el = {
    id: attributes.id || '', tagName: tag.toUpperCase(), innerText: text, isConnected:true,
    type: attributes.type || (tag === 'button' ? 'submit' : ''), title: attributes.title || '',
    value: attributes.value || '', tabIndex: attributes.tabindex !== undefined ? Number(attributes.tabindex) : tag === 'button' ? 0 : -1,
    isContentEditable: false, form: inForm ? {} : null, labels: [],
    getRootNode: () => root, getAttribute: key => attributes[key] ?? null,
    hasAttribute: key => Object.hasOwn(attributes, key),
    contains: node => node === el, querySelector: () => null,
    getBoundingClientRect: () => ({ left:12, top:12, right:112, bottom:42 }),
    checkVisibility: () => true,
    matches(selector) { return selector.split(',').some(simple => {
      simple = simple.trim();
      if (!simple || simple.includes(' ') || simple.startsWith(':')) return false;
      const name = /^[a-z]+/.exec(simple)?.[0];
      return (!name || name === tag) && [...simple.matchAll(/\[([\w-]+)(?:=["']?([\w-]+)["']?)?\]/g)].every(
        ([,key,value]) => value === undefined ? this.hasAttribute(key) : this.getAttribute(key) === value);
    }); },
    closest(selector) {
      if (selector.includes('form') && inForm) return {};
      if (selector.includes('h1') && heading) return {};
      if (selector.includes('[aria-disabled=true]') && attributes['aria-disabled'] === 'true') return el;
      return null;
    },
  };
  const document = { elementFromPoint: () => occluded ? {shadowRoot:null} : el };
  const context = vm.createContext({ document, innerWidth:800, innerHeight:600 });
  vm.runInContext(readFileSync(path.join(__dirname, '../extension/elements.js'), 'utf8'), context);
  return { el, api:context.YogiElements };
}

test('content and input captions take precedence over fallback tooltips', () => {
  for (const [spec, expected] of [
    [{text:'사용법 열기', attrs:{title:'F1'}}, '사용법 열기'],
    [{text:'사용법 열기', attrs:{'aria-label':'  ', title:'F1'}}, '사용법 열기'],
    [{tag:'input', attrs:{type:'button', value:'시간표 펼치기', title:'F2'}}, '시간표 펼치기'],
    [{text:'  ', attrs:{title:'도움말 열기'}}, '도움말 열기'],
    [{text:'표시 문구', attrs:{'aria-label':'접근성 이름', title:'키보드 도움말'}}, '접근성 이름'],
  ]) {
    const {el,api} = control(spec);
    assert.equal(api.label(el), expected);
  }
});

test('recognizes native and keyboard-operable ARIA disclosures that control a local panel', () => {
  for (const spec of [
    {},
    {tag:'div', attrs:{role:'button',tabindex:'0'}},
    {attrs:{type:'button',id:'toggle'}, text:'운영 시간', heading:true, region:true},
  ]) {
    const {api,el} = control(spec);
    assert.equal(api.safeButton(el), true, JSON.stringify(spec));
  }
});

test('ambiguous, hidden and consequential actions stay manual', () => {
  for (const spec of [
    {inForm:true}, {tag:'button', attrs:{type:'submit'}}, {tag:'div', attrs:{role:'button'}},
    {tag:'a', attrs:{role:'button',tabindex:'0',href:'/pay'}},
    {attrs:{'aria-expanded':'mixed',type:'button'}}, {panelId:'other'}, {occluded:true},
    {attrs:{type:'button'}, text:'영업 시간'},
    {attrs:{type:'button','aria-label':'도움말 펼치기'}, text:'결제'},
    {attrs:{type:'button',title:'계정 삭제'}, text:'도움말 펼치기'},
    {attrs:{type:'button','aria-disabled':'true'}},
    {attrs:{type:'button',id:'toggle'}, text:'삭제', heading:true, region:true},
    {attrs:{type:'button',id:'toggle'}, text:'송금', heading:true, region:true},
    {attrs:{type:'button',id:'toggle'}, text:'Transfer funds', heading:true, region:true},
  ]) {
    const {api,el} = control(spec);
    assert.equal(api.safeButton(el), false, JSON.stringify(spec));
  }
});

test('a collapsed input can be pointed out only through its own visible label or unambiguous semantic owner', () => {
  const {el:field,api} = control({tag:'textarea'});
  field.checkVisibility = () => false;
  const visibleProxy = () => ({isConnected:true, matches:()=>false, closest:()=>null, contains:()=>true,
    getBoundingClientRect:field.getBoundingClientRect, checkVisibility:()=>true});
  const label = Object.assign(visibleProxy(), {control:field});
  field.labels = [label];
  assert.equal(api.anchor(field), label);
  label.control = {};
  assert.equal(api.anchor(field), null);
  label.control = field;
  field.labels.push(Object.assign(visibleProxy(), {control:field}));
  assert.equal(api.anchor(field), null);
  field.labels = [];
  const owner = Object.assign(visibleProxy(), {querySelectorAll:()=>[field]});
  field.parentElement = {closest:()=>owner};
  assert.equal(api.anchor(field), owner);
  owner.querySelectorAll = () => [field, {}];
  assert.equal(api.anchor(field), null);
  field.disabled = true;
  field.labels = [label];
  assert.equal(api.anchor(field), null);
});
