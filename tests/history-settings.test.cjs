const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = readFileSync(join(__dirname, '../extension/history-view.js'), 'utf8');

function settings(language = '') {
  const elements = new Map(), calls = [];
  let changed, respond;
  function node() {
    return {
      children:[], dataset:{}, hidden:false, open:true, disabled:false,
      append(...children) { this.children.push(...children); },
      replaceChildren(...children) { this.children = children; },
      querySelectorAll() { return []; },
      addEventListener(type, listener) { this[type] = listener; },
    };
  }
  function field(selector) {
    if (!elements.has(selector)) elements.set(selector,node());
    return elements.get(selector);
  }
  const document = {querySelector:field,createElement:node,addEventListener() {}};
  const chrome = {
    runtime:{async sendMessage(msg) { calls.push(msg); return {ok:true,value:await respond(msg)}; }},
    storage:{onChanged:{addListener(callback) { changed = callback; }}},
  };
  const ctx = vm.createContext({document,chrome,window:{confirm:() => true}});
  if (language) {
    for (const name of ['english.js','i18n.js']) vm.runInContext(readFileSync(join(__dirname,'../extension',name),'utf8'),ctx);
    ctx.YogiI18n.set(language);
  }
  vm.runInContext(source,ctx);
  return {field,calls,accountChanged:() => changed({yogiCloudSession:{}},'local'),setResponse(fn) { respond = fn; }};
}

test('settings offers import only for old local history and sends the clicked account’s receipt once',async () => {
  const page = settings();
  let imported = false, finish;
  page.setResponse(async msg => {
    if (msg.type === 'historyImport') {
      await new Promise(resolve => { finish = resolve; });
      imported = true;
    }
    return {items:[],historyOwner:'account-a',...(imported ? {} : {localOnlyCount:2,migrationToken:'receipt-a'})};
  });
  await page.field('#chat-history').toggle();
  assert.equal(page.field('#history-import').hidden,false);
  assert.match(page.field('#history-import-note').textContent,/2개/);
  const button = page.field('#history-import-button');
  await button.click({isTrusted:false});
  const sending = button.click({isTrusted:true});
  await button.click({isTrusted:true});
  const imports = page.calls.filter(call => call.type === 'historyImport');
  assert.equal(imports.length,1);
  assert.equal(imports[0].migrationToken,'receipt-a');
  finish();
  await sending;
  assert.equal(page.field('#history-import').hidden,true);
});

test('switching accounts immediately clears old history and any import receipt while the new list loads',async () => {
  const page = settings();
  page.setResponse(() => ({items:[],localOnlyCount:1,migrationToken:'receipt-old',historyOwner:'old'}));
  await page.field('#chat-history').toggle();
  let finish;
  page.setResponse(() => new Promise(resolve => { finish = resolve; }));
  page.accountChanged();
  assert.equal(page.field('#history-import').hidden,true);
  await page.field('#history-import-button').click({isTrusted:true});
  assert.equal(page.calls.filter(call => call.type === 'historyImport').length,0);
  finish({items:[],syncPending:true,historyOwner:'new'});
  await new Promise(resolve => setImmediate(resolve));
  assert.match(page.field('#history-note').textContent,/동기화 대기/);
});

test('a saved answer is not repeated as its own outcome, and stop notices follow the display language',async () => {
  for (const language of ['','ko','en']) {
    const page = settings(language), at = Date.now();
    const texts = node => [node.textContent,...(node.children || []).flatMap(texts)].filter(Boolean);
    const english = language === 'en';
    for (const [outcome,expected] of [['완료 · 찾았어요.',1],['Done · 찾았어요.',1]]) {
      page.setResponse(() => ({historyOwner:'a',items:[{id:'1',at,question:'질문',outcome,
        replies:[{guide:'찾았어요.',reason:'찾았어요.'}]}]}));
      await page.field('#chat-history').toggle();
      assert.equal(texts(page.field('#history-list')).filter(text => text.includes('찾았어요.')).length,expected,language+outcome);
    }
    for (const [outcome,shown] of [['완료 · 다른 결과',english ? 'Done · 다른 결과' : '완료 · 다른 결과'],
      ['Done · 다른 결과',english ? 'Done · 다른 결과' : '완료 · 다른 결과'],
      ['멈춤 · 로그인이 필요해요.',english ? 'Paused · 로그인이 필요해요.' : '멈춤 · 로그인이 필요해요.'],
      ['Paused · 로그인이 필요해요.',english ? 'Paused · 로그인이 필요해요.' : '멈춤 · 로그인이 필요해요.'],
      ['작업을 중단했어요.',english ? 'Task stopped.' : '작업을 중단했어요.'],
      ['Task stopped.',english ? 'Task stopped.' : '작업을 중단했어요.']]) {
      page.setResponse(() => ({historyOwner:'a',items:[{id:'1',at,question:'질문',outcome,replies:[]}]}));
      await page.field('#chat-history').toggle();
      assert.ok(texts(page.field('#history-list')).includes(shown),language+' '+outcome);
    }
  }
});
