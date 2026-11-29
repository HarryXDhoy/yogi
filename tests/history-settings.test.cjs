const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = readFileSync(join(__dirname, '../extension/history-view.js'), 'utf8');

function settings() {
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
  vm.runInNewContext(source,{document,chrome,window:{confirm:() => true}});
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
