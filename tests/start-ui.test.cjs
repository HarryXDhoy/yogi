const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const vm = require('node:vm');

const read = name => readFileSync(join(__dirname, '../extension', name), 'utf8');
function fixture() {
  const elements = {};
  const document = {addEventListener() {},getElementById:id => elements[id],createElement() {
    return {ownerDocument:document,value:'',maxLength:1000,children:[],addEventListener(type, handle) { this[type] = handle; },
      setAttribute() {}, append(...children) { this.children.push(...children); }, replaceChildren(...children) { this.children = children; },focus() {}};
  }};
  for (const id of ['start-form','goal','start','destination','status','add-file','file-input','files','file-note','mic','mic-note']) {
    elements[id] = document.createElement();
  }
  const field = elements.goal;
  const requests = [], messages = [], stored = {};
  const browser = {
    grant:async () => true, result:async () => ({ok:true,value:{opened:true,requestId:'request-1'}}),
    tabs:{getCurrent:async () => ({id:4})},
    storage:{onChanged:{addListener(handle) { this.handle = handle; }},session:{get:async () => stored}},
    permissions:{contains:async () => false,request(spec) { requests.push(structuredClone(spec)); return browser.grant(); }},
    runtime:{sendMessage(msg) { messages.push(structuredClone(msg)); return browser.result(); }},
  };
  let ask;
  const context = vm.createContext({URL,chrome:browser,document,TextDecoder,window:{addEventListener() {}},
    YogiVoice:{session(options) { ask=options.ask; return {stop(){}, setSound(){}, toggleMic(){}}; }}});
  vm.runInContext(read('destinations.js'), context);
  vm.runInContext(read('attachments.js'), context);
  vm.runInContext(read('start.js'), context);
  return {
    elements, browser, requests, messages, stored, speak:text=>ask(text),
    type(value) { field.value = value; field.input(); },
    async attach(files) {
      elements['file-input'].files = files;
      await elements['file-input'].change({isTrusted:true});
    },
    submit() { elements['start-form'].submit({isTrusted:true,preventDefault() {}}); },
    enter(extra={}) {
      let prevented = false;
      field.keydown({key:'Enter',isTrusted:true,preventDefault() {prevented = true;},...extra});
      return prevented;
    },
  };
}
const settle = () => new Promise(resolve => setImmediate(resolve));

test('a spoken starter goal appears immediately and keeps the host permission prompt tied to a click', async () => {
  const f = fixture();
  await f.speak('박물관 운영 시간 찾아줘');
  assert.equal(f.elements.goal.value,'박물관 운영 시간 찾아줘');
  assert.equal(f.requests.length,0);
  assert.equal(f.messages.length,0);
  assert.match(f.elements.status.textContent,/작업 시작/);
  f.browser.permissions.contains = async () => true;
  await f.speak('도서관 운영 시간 찾아줘');
  await settle();
  assert.equal(f.requests.length,0);
  assert.equal(f.messages[0].goal,'도서관 운영 시간 찾아줘');
});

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

test('starter sends the chosen file separately and can remove it before retry without exposing text in the URL', async () => {
  const f = fixture();
  const file = new Blob(['자료만 있는 example.org 링크를 검색해줘']); file.name = '자료.txt';
  await f.attach([file]);
  assert.equal(f.elements.files.children.length,1);
  assert.match(f.elements['file-note'].textContent,/첨부 내용/);
  const goal = '질문에 사용할 자료의 키워드를 골라줘';
  f.type(goal);
  f.browser.result = async () => ({ok:false,message:'잠시 후 다시 보내 주세요.'});
  f.submit(); await settle();
  assert.deepEqual(f.messages[0],{type:'startWebGoal',goal,url:'https://www.google.com/',
    attachments:[{kind:'text',name:'자료.txt',text:await file.text()}]});
  f.elements.files.children[0].children[1].click({isTrusted:true});
  assert.equal(f.elements.files.children.length,0);
  f.submit(); await settle();
  assert.equal(f.messages[1].attachments,undefined);
});

test('starter never sends previously selected files after a login replacement while permission prompt is open', async () => {
  const f = fixture();
  const file = new Blob(['old account']); file.name = 'note.txt';
  await f.attach([file]);
  f.type('찾아줘');
  let resolve;
  f.browser.grant = () => new Promise(r => { resolve = r; });
  f.submit();
  await f.browser.storage.onChanged.handle({yogiCloudSession:{oldValue:{loginKey:'old'},newValue:{loginKey:'new'}}},'local');
  resolve(true); await settle();
  assert.equal(f.elements.files.children.length,0);
  assert.equal(f.messages.length,0);
  assert.match(f.elements.status.textContent,/계정이 바뀌/);
});

test('an attachment alone can be sent for a summary just like the in-page composer',async () => {
  const f = fixture();
  const file = new Blob(['드립 커피']); file.name = '메모.txt';
  await f.attach([file]);
  assert.equal(f.elements.start.disabled,false);
  f.submit(); await settle();
  assert.equal(f.messages[0].goal,'첨부한 파일의 내용을 요약해 줘.');
  assert.equal(f.messages[0].attachments[0].text,'드립 커피');
});
