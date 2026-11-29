const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const vm = require('node:vm');
const {join} = require('node:path');

const source = readFileSync(join(__dirname,'../extension/chat-panel.js'),'utf8');

function panel(titles = ['첫 대화','둘째 대화']) {
  let items = titles.map((title,index) => ({id:String(index+1),title,at:1}));
  let focused, resets = 0, revision = 4, mutate;
  const calls = [], nodes = new Map();
  function element() {
    return {
      children:[], attributes:{}, classList:{toggle() {}}, isConnected:true,
      append(...nodes) { this.children.push(...nodes); },
      replaceChildren(...nodes) { this.children.forEach(n => { n.isConnected = false; }); this.children = nodes; },
      get childNodes() { return this.children; },
      setAttribute(key,value) { this.attributes[key] = value; },
      focus() { focused = this; }
    };
  }
  function find(key) {
    if (!nodes.has(key)) nodes.set(key,element());
    return nodes.get(key);
  }
  async function read(type,fields) {
    if (type === 'panelHistory') return {items:items.slice()};
    if (type === 'panelThread') return {items:[{id:fields.runId,question:'저장된 질문',replies:[]}]};
    calls.push({type,...structuredClone(fields)});
    if (mutate) await mutate();
    if (fields.expectedModelRevision !== revision) throw Error('계정이 바뀌었어요.');
    const ids = fields.threadIds || [fields.runId];
    items = items.filter(row => !ids.includes(row.id));
    return {deletedThreadIds:ids};
  }
  const ctx = vm.createContext({document:{createElement:element}});
  vm.runInContext(source,ctx);
  const chat = ctx.YogiChatPanel.attach({
    root:{querySelector:selector => find(selector.slice(1))}, read,
    on:(node,event,handler) => { node[event] = handler; },
    getModelRevision:() => revision, resetWork() { resets++; }, pauseWork() {}, focusInput() {}
  });
  const click = (node,trusted=true) => node.click({isTrusted:trusted});
  async function archive() {
    await click(find('chatHistory'));
    await new Promise(resolve => setImmediate(resolve));
  }
  const remove = title => find('allChats').children.find(n => n.attributes['aria-label'] === title+' 대화 삭제');
  return {find,click,archive,remove,calls,chat,focus:() => focused,resets:() => resets,
    setMutation:fn => { mutate = fn; },switchAccount:() => { revision++; }};
}

test('individual deletion names the conversation and cancel returns keyboard focus without changing history',async () => {
  const p = panel();
  await p.archive();
  const first = p.remove('첫 대화');
  await p.click(first,false);
  assert.equal(p.find('chatDeleteBox').hidden,true);
  await p.click(first);
  assert.match(p.find('chatDeletePrompt').textContent,/첫 대화/);
  assert.equal(p.focus(),p.find('chatCancelDelete'));
  await p.click(p.find('chatCancelDelete'));
  assert.equal(p.focus(),first);
  assert.equal(p.find('chatDeleteBox').hidden,true);
  assert.deepEqual(p.calls,[]);
});

test('reading earlier instructions keeps the disclosure open and focused through a new answer', () => {
  const p = panel();
  p.chat.begin('first','첫 줄은 어디에 쓰지?');
  p.chat.change('first',{replyId:'a',guide:'제목을 눌러요.',reason:'문서 위에 있어요.'});
  const log = p.find('chatLog');
  const details = log.children[0].children[1].children[1];
  const summary = details.children[0];
  details.open = true;
  summary.focus();
  p.chat.begin('next','그다음은?');
  p.chat.change('next',{replyId:'b',guide:'본문을 눌러요.'});
  assert.equal(log.children[0].children[1].children[1],details);
  assert.equal(details.open,true);
  assert.equal(p.focus(),summary);
  p.chat.clear();
  assert.equal(log.children.length,0);
});

test('removing another conversation preserves the open chat; removing the active one clears its context',async () => {
  const p = panel();
  p.chat.begin('1','첫 대화');
  await p.archive();
  await p.click(p.remove('둘째 대화'));
  await p.click(p.find('chatConfirmDelete'));
  assert.deepEqual(p.calls,[{type:'panelDeleteThread',runId:'2',expectedModelRevision:4}]);
  assert.equal(p.remove('둘째 대화'),undefined);
  assert.equal(p.resets(),0);
  await p.click(p.remove('첫 대화'));
  await p.click(p.find('chatConfirmDelete'));
  assert.equal(p.find('chatClearHistory').hidden,true);
  assert.match(p.find('allChats').children[0].textContent,/저장된 대화가 없/);
  assert.equal(p.find('chatArchive').hidden,false);
  assert.equal(p.resets(),1);
  assert.equal(p.chat.begin('3','새 질문').threadId,'3');
});

test('bulk deletion confirms count and cross-device scope, sends one snapshot, and handles its own worker broadcast',async () => {
  const p = panel();
  p.chat.begin('2','둘째 대화');
  await p.archive();
  await p.click(p.find('chatClearHistory'));
  assert.match(p.find('chatDeletePrompt').textContent,/2개.*다른 기기/);
  let commit;
  p.setMutation(() => new Promise(resolve => { commit = resolve; }));
  const pending = p.click(p.find('chatConfirmDelete'));
  await p.click(p.find('chatConfirmDelete'));
  await p.click(p.find('chatCancelDelete'));
  assert.equal(p.calls.length,1);
  assert.equal(p.find('chatConfirmDelete').disabled,true);
  p.chat.deleted(['1','2']);
  commit();
  await pending;
  assert.equal(p.calls[0].type,'panelClearHistory');
  assert.deepEqual(p.calls[0].threadIds,['1','2']);
  assert.equal(p.calls[0].expectedModelRevision,4);
  assert.equal(p.resets(),1);
  assert.equal(p.focus(),p.find('chatHistory'));
  assert.match(p.find('chatDeleteNotice').textContent,/2개를 삭제/);
});

test('a rejected deletion from a previous revision refreshes the list and leaves the active thread intact',async () => {
  const p = panel();
  p.chat.begin('1','첫 대화');
  await p.archive();
  await p.click(p.find('chatClearHistory'));
  p.switchAccount();
  await p.click(p.find('chatConfirmDelete'));
  assert.equal(p.calls[0].expectedModelRevision,4);
  assert.equal(p.resets(),0);
  assert.match(p.find('chatDeleteNotice').textContent,/삭제하지 못/);
  assert.ok(p.remove('첫 대화'));
  assert.equal(p.find('chatDeleteBox').hidden,true);
});

test('a new chat dismisses a pending deletion UI without leaking the old title or stealing focus',async () => {
  const longTitle = '긴 제목 🟣'.repeat(100);
  const p = panel([longTitle]);
  await p.archive();
  await p.click(p.remove(longTitle));
  assert.match(p.find('chatDeletePrompt').textContent,/…/);
  assert.ok(p.find('chatDeletePrompt').textContent.length < 200);
  let commit;
  p.setMutation(() => new Promise(resolve => { commit = resolve; }));
  const pending = p.click(p.find('chatConfirmDelete'));
  await p.click(p.find('chatNew'));
  p.chat.begin('other','새 질문');
  commit();
  await pending;
  assert.equal(p.find('chatDeletePrompt').textContent,'');
  assert.equal(p.find('allChats').children.length,0);
  assert.equal(p.find('recentChats').children.length,0);
  assert.equal(p.find('chatDeleteNotice').textContent,'');
  assert.equal(p.resets(),1);
  assert.equal(p.chat.begin('followup','이어서').threadId,'other');
});
