const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const vm = require('node:vm');

const read = name => readFileSync(join(__dirname, '../extension', name), 'utf8');
function fixture() {
  const elements = {};
  for (const id of ['start-form','goal','start','destination','status']) {
    elements[id] = {value:'',maxLength:1000,addEventListener(type, handle) { this[type] = handle; }};
  }
  const field = elements.goal;
  const requests = [], messages = [], stored = {};
  const browser = {
    grant:async () => true, result:async () => ({ok:true,value:{opened:true,requestId:'request-1'}}),
    tabs:{getCurrent:async () => ({id:4})},
    storage:{onChanged:{addListener(handle) { this.handle = handle; }},session:{get:async () => stored}},
    permissions:{request(spec) { requests.push(structuredClone(spec)); return browser.grant(); }},
    runtime:{sendMessage(msg) { messages.push(structuredClone(msg)); return browser.result(); }},
  };
  const context = vm.createContext({URL,chrome:browser,document:{getElementById:id => elements[id]}});
  vm.runInContext(read('destinations.js'), context);
  vm.runInContext(read('start.js'), context);
  return {
    elements, browser, requests, messages, stored,
    type(value) { field.value = value; field.input(); },
    submit() { elements['start-form'].submit({isTrusted:true,preventDefault() {}}); },
    enter(extra={}) {
      let prevented = false;
      field.keydown({key:'Enter',isTrusted:true,preventDefault() {prevented = true;},...extra});
      return prevented;
    },
  };
}
const settle = () => new Promise(resolve => setImmediate(resolve));

test('a goal without any link starts on the displayed search homepage from a user gesture', async () => {
  const f = fixture();
  assert.equal(f.elements.start.disabled,true);
  assert.equal(f.requests.length,0);
  f.type('다음 주 서울 날씨 찾아줘');
  assert.match(f.elements.destination.textContent,/www\.google\.com/);
  for (const modifier of [{shiftKey:true},{isComposing:true},{keyCode:229},{isTrusted:false}]) {
    assert.equal(f.enter(modifier),false);
  }
  assert.equal(f.messages.length,0);
  assert.ok(f.enter());
  assert.deepEqual(f.requests,[{origins:['https://www.google.com/*']}]);
  f.submit();
  await settle();
  assert.deepEqual(f.messages,[{type:'startWebGoal',goal:'다음 주 서울 날씨 찾아줘',url:'https://www.google.com/'}]);
  assert.equal(f.elements.start.disabled,true);
});

test('a denied grant or failed handoff preserves the request for retry, and access is host-scoped', async () => {
  const f = fixture();
  const goal = 'https://docs.python.org/3/ 에서 함수 문서 찾아줘';
  f.browser.grant = async () => false;
  f.type(goal);
  f.submit();
  assert.deepEqual(f.requests,[{origins:['https://docs.python.org/*']}]);
  await settle();
  assert.equal(f.messages.length,0);
  assert.equal(f.elements.goal.value,goal);
  assert.equal(f.elements.start.disabled,false);
  assert.match(f.elements.status.textContent,/허용/);
  f.browser.grant = async () => true;
  f.browser.result = async () => ({ok:false,message:'작업할 탭이 닫혔어요.'});
  f.submit();
  await settle();
  assert.equal(f.elements.status.textContent,'작업할 탭이 닫혔어요.');
  assert.equal(f.elements.goal.value,goal);
  assert.equal(f.elements.start.disabled,false);
  assert.equal(f.messages[0].url,'https://docs.python.org/3/');
});

test('a request to open a restricted URL never requests permissions or leaves the starter', () => {
  const f = fixture();
  f.type('chrome://settings 열어줘');
  assert.equal(f.elements.start.disabled,true);
  f.submit();
  assert.equal(f.requests.length,0);
  assert.equal(f.messages.length,0);
});

test('a destination failure re-enables retry for its own request even if delivered before acknowledgement', async () => {
  for (const early of [true, false]) {
    const f = fixture();
    const goal = '도서관 운영 시간을 찾아줘';
    const key = 'start-failure:4';
    const failure = {requestId:'request-1',message:'페이지를 읽을 수 없어요. 다른 사이트에서 다시 시작해 주세요.'};
    f.type(goal);
    if (early) f.stored[key] = failure;
    f.submit();
    await settle();
    if (!early) {
      assert.equal(f.elements.start.disabled,true);
      await f.browser.storage.onChanged.handle({[key]:{newValue:{...failure,requestId:'older'}}},'session');
      assert.equal(f.elements.start.disabled,true);
      await f.browser.storage.onChanged.handle({[key]:{newValue:failure}},'session');
    }
    assert.equal(f.elements.start.disabled,false);
    assert.equal(f.elements.status.textContent,failure.message);
    assert.equal(f.elements.goal.value,goal);
  }
});
