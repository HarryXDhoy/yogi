const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const vm = require('node:vm');

const read = name => readFileSync(join(__dirname, '../extension', name), 'utf8');
async function fixture({preferredHome='https://lookup.example/', popup=false, hash='', historyLength=2, openReply={ok:true,value:{inline:false,popupDocumentId:'popup-doc'}},
    permissionReply={ok:true,value:{requestId:'permission-1',hostname:'iana.org',origins:['https://iana.org/*'],goal:'도메인 찾아줘'}}} = {}) {
  const elements = {};
  const document = {documentElement:{dataset:{toolbar:''}},addEventListener() {},getElementById:id => elements[id],createElement() {
    return {ownerDocument:document,value:'',maxLength:1000,children:[],addEventListener(type, handle) { this[type] = handle; },
      setAttribute(key,value) { this[key]=value; }, append(...children) { this.children.push(...children); }, replaceChildren(...children) { this.children = children; },focus() {}};
  }};
  for (const id of ['starter','intro','close-popup','start-form','goal','start','destination','search-home','search-home-label','status','add-file','file-input','files','file-note','mic','mic-note',
    'composer','site-permission','permission-title','permission-goal','permission-intro','permission-status','permission-allow','permission-site','permission-cancel']) {
    elements[id] = document.createElement();
  }
  elements.starter.hidden = elements['site-permission'].hidden = elements['close-popup'].hidden = true;
  elements['permission-allow'].disabled = true;
  const field = elements.goal;
  const requests = [], messages = [], stored = {};
  const preferences = {searchHome:preferredHome};
  const browser = {
    grant:async () => true, result:async () => ({ok:true,value:{opened:true,requestId:'request-1'}}),
    tabs:{getCurrent:async () => popup ? undefined : {id:4}, query:async () => [{id:41,windowId:8}]},
    storage:{local:{get:async()=>({...preferences}),set:async data=>Object.assign(preferences,data)},onChanged:{addListener(handle) { this.handle = handle; }},session:{get:async () => stored}},
    permissions:{contains:async () => false,request(spec) { requests.push(structuredClone(spec)); return browser.grant(); }},
    runtime:{sendMessage(msg) { messages.push(structuredClone(msg)); if (msg.type==='toolbarOpen') return Promise.resolve(openReply);
      if (msg.type==='getStartPermission') return Promise.resolve(permissionReply);
      return browser.result(); }},
  };
  let ask, closed = 0, backs = 0, restoredURL;
  const context = vm.createContext({URL,chrome:browser,document,TextDecoder,window:{location:{hash,replace(url) {restoredURL=url;}},history:{length:historyLength,back() {backs++;}},close() {closed++;},addEventListener() {}},
    YogiVoice:{session(options) { ask=options.ask; return {stop(){}, setSound(){}, toggleMic(){}}; }}});
  vm.runInContext(read('destinations.js'), context);
  vm.runInContext(read('attachments.js'), context);
  vm.runInContext(read('start.js'), context);
  await settle();
  return {
    elements, browser, requests, messages, stored, preferences, document, closed:()=>closed, backs:()=>backs, restoredURL:()=>restoredURL, speak:text=>ask(text),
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
  const f = await fixture();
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

test('a spoken toolbar request goes straight to the tab-bound permission flow; files still need Submit', async () => {
  const goal = 'Open https://museum.example/ and find the opening hours.';
  const popup = await fixture({popup:true});
  await popup.speak(goal);
  await settle();
  assert.deepEqual(popup.messages.map(m => m.type), ['toolbarOpen','startWebGoal']);
  assert.deepEqual(popup.messages[1], {type:'startWebGoal',tabId:41,windowId:8,
    popupDocumentId:'popup-doc',goal,url:'https://museum.example/'});
  assert.equal(popup.requests.length, 0);
  assert.equal(popup.closed(), 1);

  const withFile = await fixture({popup:true});
  const file = new Blob(['A draft']); file.name = 'draft.txt';
  await withFile.attach([file]);
  await withFile.speak(goal);
  await settle();
  assert.deepEqual(withFile.messages.map(m => m.type), ['toolbarOpen']);
  assert.equal(withFile.elements.goal.value, goal);
  withFile.submit();
  await settle();
  assert.equal(withFile.messages[1].attachments[0].text, 'A draft');
});

test('a goal without any link starts on the displayed search homepage from a user gesture', async () => {
  const f = await fixture();
  assert.equal(f.elements.start.disabled,true);
  assert.equal(f.requests.length,0);
  f.type('다음 주 서울 날씨 찾아줘');
  assert.match(f.elements.destination.textContent,/lookup\.example/);
  for (const modifier of [{shiftKey:true},{isComposing:true},{keyCode:229},{isTrusted:false}]) {
    assert.equal(f.enter(modifier),false);
  }
  assert.equal(f.messages.length,0);
  assert.ok(f.enter());
  assert.deepEqual(f.requests,[{origins:['https://lookup.example/*']}]);
  f.submit();
  await settle();
  assert.deepEqual(f.messages,[{type:'startWebGoal',goal:'다음 주 서울 날씨 찾아줘',url:'https://lookup.example/'}]);
  assert.equal(f.elements.start.disabled,true);
});

test('a denied grant or failed handoff preserves the request for retry, and access is host-scoped', async () => {
  const f = await fixture();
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

test('a request to open a restricted URL never requests permissions or leaves the starter', async () => {
  const f = await fixture();
  f.type('chrome://settings 열어줘');
  assert.equal(f.elements.start.disabled,true);
  f.submit();
  assert.equal(f.requests.length,0);
  assert.equal(f.messages.length,0);
});

test('a destination failure re-enables retry for its own request even if delivered before acknowledgement', async () => {
  for (const early of [true, false]) {
    const f = await fixture();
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
  const f = await fixture();
  const file = new Blob(['자료만 있는 example.org 링크를 검색해줘']); file.name = '자료.txt';
  await f.attach([file]);
  assert.equal(f.elements.files.children.length,1);
  assert.match(f.elements['file-note'].textContent,/첨부 내용/);
  const goal = '질문에 사용할 자료의 키워드를 골라줘';
  f.type(goal);
  f.browser.result = async () => ({ok:false,message:'잠시 후 다시 보내 주세요.'});
  f.submit(); await settle();
  assert.deepEqual(f.messages[0],{type:'startWebGoal',goal,url:'https://lookup.example/',
    attachments:[{kind:'text',name:'자료.txt',text:await file.text()}]});
  f.elements.files.children[0].children[1].click({isTrusted:true});
  assert.equal(f.elements.files.children.length,0);
  f.submit(); await settle();
  assert.equal(f.messages[1].attachments,undefined);
});

test('starter never sends previously selected files after a login replacement while permission prompt is open', async () => {
  const f = await fixture();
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
  const f = await fixture();
  const file = new Blob(['드립 커피']); file.name = '메모.txt';
  await f.attach([file]);
  assert.equal(f.elements.start.disabled,false);
  f.submit(); await settle();
  assert.equal(f.messages[0].goal,'첨부한 파일의 내용을 요약해 줘.');
  assert.equal(f.messages[0].attachments[0].text,'드립 커피');
});


test('the toolbar opens the composer over its original tab and submits only after the user acts', async () => {
  const f = await fixture({popup:true,openReply:{ok:true,value:{inline:false,popupDocumentId:'popup-doc',failure:'이전 작업을 이어가지 못했어요.'}}});
  const toolbar = {type:'toolbarOpen',tabId:41,windowId:8};
  assert.deepEqual(f.messages,[toolbar]);
  assert.equal(f.elements.starter.hidden,false);
  assert.equal(f.elements.start.disabled,true);
  assert.match(f.elements.intro.textContent,/이 탭에서/);
  assert.match(f.elements.status.textContent,/이전 작업/);
  assert.deepEqual(f.requests,[]);
  f.type('내일 날씨 찾아줘');
  assert.equal(f.enter(),true);
  await settle();
  assert.deepEqual(f.messages[1],{type:'startWebGoal',tabId:41,windowId:8,popupDocumentId:'popup-doc',goal:'내일 날씨 찾아줘',url:'https://lookup.example/'});
  assert.equal(f.closed(),1);
  assert.deepEqual(f.requests,[]);
});

test('an inline panel or a failed source binding cannot launch a task from the toolbar', async () => {
  const inline = await fixture({popup:true,openReply:{ok:true,value:{inline:true}}});
  assert.equal(inline.closed(),1);
  assert.equal(inline.elements.starter.hidden,true);
  assert.deepEqual(inline.requests,[]);
  const failed = await fixture({popup:true,openReply:{ok:false,message:'탭이 바뀌었어요.'}});
  assert.match(failed.elements.status.textContent,/탭이 바뀌/);
  assert.equal(failed.elements.goal.disabled,true);
  failed.type('작업 시작');
  failed.submit();
  assert.equal(failed.messages.length,1);
  assert.deepEqual(failed.requests,[]);
});


test('first-host permission is requested by a user gesture on the durable page and can be retried in place', async () => {
  const f = await fixture({hash:'#permission'});
  assert.deepEqual(f.messages,[{type:'getStartPermission'}]);
  assert.equal(f.elements.starter.hidden,false);
  assert.equal(f.elements.composer.hidden,true);
  assert.match(f.elements['permission-intro'].textContent,/iana\.org/);
  assert.equal(f.elements['permission-goal'].textContent,'도메인 찾아줘');
  assert.deepEqual(f.requests,[]);
  const allow = f.elements['permission-allow'];
  await allow.click({isTrusted:false});
  assert.deepEqual(f.requests,[]);
  f.browser.grant = async () => false;
  await allow.click({isTrusted:true});
  assert.equal(f.messages.length,1);
  assert.equal(allow.disabled,false);
  assert.match(f.elements['permission-status'].textContent,/허용/);
  f.browser.grant = async () => true;
  await allow.click({isTrusted:true});
  const everySite = {origins:['http://*/*','https://*/*']};
  assert.deepEqual(f.requests,[everySite,everySite]);
  assert.deepEqual(f.messages[1],{type:'finishStartPermission',requestId:'permission-1'});
  assert.equal(allow.disabled,true);
});

test('declining every site leaves the choice of the one site the task needs', async () => {
  const f = await fixture({hash:'#permission'});
  const allow = f.elements['permission-allow'], onlySite = f.elements['permission-site'];
  f.browser.grant = async () => false;
  await allow.click({isTrusted:true});
  assert.equal(onlySite.disabled,false);
  await onlySite.click({isTrusted:false});
  assert.equal(f.requests.length,1);
  f.browser.grant = async () => true;
  await onlySite.click({isTrusted:true});
  assert.deepEqual(f.requests[1],{origins:['https://iana.org/*']});
  assert.deepEqual(f.messages[1],{type:'finishStartPermission',requestId:'permission-1'});
});

test('cancelling the durable prompt discards only its bound request and returns to the original page', async () => {
  const f = await fixture({hash:'#permission'});
  await f.elements['permission-cancel'].click({isTrusted:true});
  assert.deepEqual(f.messages,[{type:'getStartPermission'},{type:'cancelStartPermission',requestId:'permission-1'}]);
  assert.deepEqual(f.requests,[]);
  assert.equal(f.backs(),1);
  const expired = await fixture({hash:'#permission',permissionReply:{ok:false,message:'이 작업의 시간이 지났어요.'}});
  assert.equal(expired.elements['permission-allow'].hidden,true);
  assert.match(expired.elements['permission-status'].textContent,/시간이 지났/);
  await expired.elements['permission-cancel'].click({isTrusted:true});
  assert.equal(expired.backs(),1);
  assert.deepEqual(expired.requests,[]);
});


test('a fresh tab returns to blank even when its permission request expired before cancellation', async () => {
  const f = await fixture({hash:'#permission',historyLength:1});
  const cancel = f.elements['permission-cancel'];
  f.browser.result = async () => ({ok:false,message:'이 작업의 시간이 지났어요.'});
  await cancel.click({isTrusted:true});
  assert.equal(cancel.textContent,'돌아가기');
  assert.equal(cancel.disabled,false);
  assert.equal(f.elements['permission-allow'].hidden,true);
  await cancel.click({isTrusted:true});
  assert.equal(f.backs(),0);
  assert.equal(f.restoredURL(),'about:blank');
  assert.deepEqual(f.messages.map(m=>m.type),['getStartPermission','cancelStartPermission']);
});

test('the native popup starts at toolbar size while standalone and permission pages release it',async()=>{
  assert.match(read('start.html'),/<html\b[^>]*\bdata-toolbar\b/);
  for (const [options,toolbar] of [[{popup:true},true],[{},false],[{hash:'#permission'},false]]) {
    const {document}=await fixture(options);
    assert.equal(Object.hasOwn(document.documentElement.dataset,'toolbar'),toolbar);
  }
});

test('a blank tab accepts a user-chosen starting site once and keeps the goal out of its URL', async () => {
  const f = await fixture({preferredHome:''});
  f.type('Find my evening classes');
  assert.equal(f.elements.start.disabled, true);
  assert.equal(f.elements['search-home-label'].hidden, false);
  const home = f.elements['search-home'];
  home.value = 'unfamiliar.education';
  home.input();
  assert.equal(f.elements.start.disabled, false);
  f.submit();
  await settle();
  assert.equal(f.preferences.searchHome, 'https://unfamiliar.education/');
  assert.equal(f.messages[0].url, f.preferences.searchHome);
  const next = await fixture({preferredHome:f.preferences.searchHome});
  next.type('Open https://other.museum/exhibits');
  assert.equal(next.elements['search-home-label'].hidden, true);
  next.submit();
  await settle();
  assert.equal(next.messages[0].url, 'https://other.museum/exhibits');
  assert.equal(next.preferences.searchHome, f.preferences.searchHome);
});
