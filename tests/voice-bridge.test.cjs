const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../extension/voice-bridge.js'), 'utf8');
const requestId = '12345678-1234-1234-1234-123456789abc';
const from = {id:'yogi', tab:{id:5, windowId:2}, documentId:'original', frameId:0, url:'https://site.example/private'};
const voice = {...from, tab:{id:6, windowId:2}, documentId:'voice', url:'chrome-extension://yogi/voice-page.html'};
const submit = {type:'voicePageSubmit', text:'웹페이지 내용을 읽어 줘'};
function fixture() {
  const store = {};
  const messages = [];
  const state = {active:5, focused:true, pending:true};
  let closed;
  const chrome = {
    runtime:{id:'yogi', getURL:file=>'chrome-extension://yogi/' + file},
    storage:{session:{async set(values) { Object.assign(store, values); },
      async get(key) { return {[key]:store[key]}; }, async remove(key) { delete store[key]; }}},
    windows:{get:async () => ({focused:state.focused})},
    tabs:{
      onRemoved:{addListener(handler) { closed = handler; }},
      get:async id => ({id, active:state.active === id, windowId:2}),
      create:async options => { assert.equal(options.active, false); return {id:6}; },
      update:async (id, options) => { if (options.active) state.active = id; },
      async sendMessage(id, msg, target) {
        assert.equal(id, 5);
        assert.equal(target.documentId, 'original');
        messages.push({...msg});
        return {ok:state.pending && msg.requestId === requestId};
      }
    },
  };
  function boot() {
    const scope = vm.createContext({chrome, URL});
    vm.runInContext(source, scope);
    return scope.YogiVoiceBridge;
  }
  const api = boot();
  const open = mode => api.open(from, {requestId,mode});
  return {api, boot, open, state, store, messages, close:() => closed(6)};
}

test('a worker restart preserves only routing metadata and delivers one result to the requesting document', async () => {
  const f = fixture();
  await f.open();
  assert.equal(f.state.active, 6);
  assert.ok(!JSON.stringify(f.store).includes('/private'));
  const worker = f.boot();
  const ready = await worker.handle({type:'voicePageReady'}, voice);
  assert.equal(ready.site, 'site.example');
  assert.equal(ready.autoStart, true);
  assert.equal((await f.boot().handle({type:'voicePageReady'},voice)).autoStart, false);
  const responses = await Promise.allSettled([worker.handle(submit,voice), worker.handle(submit,voice)]);
  assert.equal(responses.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(f.state.active, 5);
  assert.deepEqual(f.messages, [{type:'voiceProbe', requestId}, {type:'voiceProbe', requestId}, {type:'voiceResult', requestId, text:submit.text}]);
  assert.deepEqual(f.store, {});
  await assert.rejects(f.boot().handle(submit,voice));
});

test('voice input never delivers from another tab, frame or extension, on expiry, or after the user leaves', async () => {
  for (const change of [
    f => { f.state.active = 7; }, f => { f.state.focused = false; }, f => { f.state.pending = false; },
    f => { Object.values(f.store)[0].expires = 0; }
  ]) {
    const f = fixture();
    await f.open();
    change(f);
    const previouslyActive = f.state.active;
    await assert.rejects(f.api.handle(submit,voice));
    assert.equal(f.state.active, previouslyActive);
    assert.ok(!f.messages.some(msg => msg.type === 'voiceResult'));
  }
  const f = fixture();
  await f.open();
  for (const sender of [from, {...voice,tab:{id:7,windowId:2}}, {...voice,id:'other'}, {...voice,frameId:1}]) {
    await assert.rejects(f.api.handle(submit,sender));
  }
});

test('closing an unused voice page cancels its ticket without activating or submitting to any tab', async () => {
  const f = fixture();
  await f.open();
  f.close();
  await new Promise(setImmediate);
  assert.deepEqual(f.store, {});
  assert.deepEqual(f.messages, [{type:'voiceCanceled',requestId}]);
  await assert.rejects(f.api.handle(submit,voice));
});

test('the original tab fixes dictation intent and its 6,000-character limit before granting microphone access', async () => {
  const f=fixture();
  await assert.rejects(f.open('execute'));
  await f.open('dictation');
  assert.equal((await f.api.handle({type:'voicePageReady'},voice)).mode,'dictation');
  const text='가'.repeat(6000);
  await assert.rejects(f.api.handle({...submit,text:text+'나'},voice));
  await f.api.handle({...submit,text},voice);
  assert.equal(f.messages.at(-1).text,text);
  const command=fixture();
  await command.open();
  await assert.rejects(command.api.handle({...submit,text,mode:'dictation'},voice));
});

test('only a live focused consent tab gets one automatic start even on simultaneous readiness', async () => {
  const ready={type:'voicePageReady'};
  for (const change of [f=>{f.state.active=5;},f=>{f.state.focused=false;},f=>{f.state.pending=false;}]) {
    const f=fixture();
    await f.open();
    change(f);
    await assert.rejects(f.api.handle(ready,voice));
  }
  const f=fixture();
  await assert.rejects(f.api.handle(ready,voice));
  await f.open();
  const pair=await Promise.all([f.api.handle(ready,voice),f.api.handle(ready,voice)]);
  assert.equal(pair.filter(r=>r.autoStart).length,1);
  assert.equal((await f.boot().handle(ready,voice)).autoStart,false);
});
