const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const background = readFileSync(path.join(__dirname, '../extension/background.js'), 'utf8');
const manifest = require('../extension/manifest.json');
const startURL = 'chrome-extension://yogi/start.html';

function toolbar(url, options = {}) {
  const calls = {navigation:[], scripts:[], messages:[], verified:[], sources:[]};
  const sender = {id:'yogi',url:startURL};
  const event = {addListener() {}};
  const chrome = {
    action:{setBadgeText:async () => {},setTitle:async () => {}},
    runtime:{id:'yogi',getURL:name=>'chrome-extension://yogi/'+name,onMessage:event},
    storage:{session:{},onChanged:event},
    tabs:{
      async create(spec) { calls.navigation.push(['create',spec]); },
      async update(id,changes) { calls.navigation.push(['update',id,changes]); },
      async remove(id) { calls.navigation.push(['remove',id]); },
      async sendMessage(id,msg,target) {
        calls.messages.push([id,msg.type,target.documentId]);
        return 'ack' in options ? options.ack : {ok:true};
      },
    },
    scripting:{async executeScript({target,files}) {
      calls.scripts.push({id:target.tabId,files});
      if (options.denied) throw Error('Cannot access this page');
      return [{frameId:0,documentId:'page-'+target.tabId}];
    }},
  };
  const ctx = vm.createContext({chrome, URL, importScripts() {}, YogiConfig:{},
    YogiAgentVision:{grant:async () => false},
    YogiAgentSession:{resume:async () => options.resume || false},
    YogiTabs:{
      async popupSource(msg,source) {
        assert.equal(source,sender);
        calls.sources.push(msg.popupDocumentId);
        if (options.dismiss && msg.popupDocumentId) throw Error('Popup closed');
        return {id:msg.tabId,windowId:msg.windowId,url,popupDocumentId:'popup-'+msg.windowId};
      },
      popupFailure:async () => options.failure,
      resume:async () => false,
      verifyPanel:async (tabId,documentId) => calls.verified.push([tabId,documentId]),
    },
  });
  vm.runInContext(background,ctx,{filename:'background.js'});
  const handle = vm.runInContext('handle',ctx);
  async function open(tabId=7,windowId=3) {
    const result = await handle({type:'toolbarOpen',tabId,windowId},sender);
    assert.deepEqual(calls.navigation,[]);
    return {...result};
  }
  return {calls,open};
}

test('icon and the existing Chrome action shortcut open one native popup', () => {
  assert.equal(manifest.action.default_popup,'start.html');
  assert.ok(manifest.commands._execute_action);
});

test('protected, blank, undisclosed and non-injectable pages keep the composer on the invoking tab', async () => {
  for (const url of ['chrome://newtab/','chrome://settings/','about:blank','file:///tmp/doc.txt',
    'https://chromewebstore.google.com/detail/example','https://example.org/protected',undefined]) {
    const ui = toolbar(url,{denied:true});
    assert.deepEqual(await ui.open(),{inline:false,popupDocumentId:'popup-3'});
    assert.deepEqual(ui.calls.messages,[]);
  }
});

test('a page with no links or no disclosed URL can open the regular in-page panel', async () => {
  for (const url of ['https://example.org/robots.txt',undefined]) {
    const ui = toolbar(url);
    assert.deepEqual(await ui.open(),{inline:true});
    assert.deepEqual(ui.calls.messages,[[7,'toggle','page-7']]);
    assert.deepEqual(ui.calls.verified,[[7,'page-7']]);
    assert.deepEqual(ui.calls.sources,[undefined,'popup-3']);
  }
});

test('an unacknowledged panel or a stored handoff error stays in the native popup', async () => {
  for (const ack of [undefined,{ok:false}]) {
    const ui = toolbar('https://example.org/',{ack});
    assert.equal((await ui.open()).inline,false);
  }
  const failed = toolbar('https://example.org/',{failure:{message:'retry'}});
  assert.deepEqual(await failed.open(),{inline:false,popupDocumentId:'popup-3',failure:'retry'});
  assert.deepEqual(failed.calls.scripts,[]);
});

test('the popup cannot toggle a document after switching tabs or closing the popup', async () => {
  const ui = toolbar('https://example.org/',{dismiss:true});
  assert.equal((await ui.open()).inline,false);
  assert.deepEqual(ui.calls.messages,[]);
  assert.deepEqual(ui.calls.verified,[]);
});

test('a resumable task continues in place and protected tabs in different windows stay independent', async () => {
  const resumed = toolbar('https://example.org/',{resume:true});
  assert.deepEqual(await resumed.open(),{inline:true});
  assert.deepEqual(resumed.calls.scripts,[]);
  const ui = toolbar('chrome://newtab/');
  assert.deepEqual(await Promise.all([ui.open(1,2),ui.open(4,5)]),[
    {inline:false,popupDocumentId:'popup-2'},{inline:false,popupDocumentId:'popup-5'},
  ]);
});
