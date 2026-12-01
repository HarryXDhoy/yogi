const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const test=require('node:test');
const vm=require('node:vm');

const id='00601111-2222-3333-4444-555555555555';
const otherId='00601111-2222-3333-4444-666666666666';
const source={tab:{id:9,windowId:1},documentId:'doc-on-first-site'};
const recorderURL='chrome-extension://yogi/voice-recorder.html';
const next=()=>new Promise(setImmediate);
function event() {
  const handlers=[];
  return {addListener(fn){ handlers.push(fn); },emit(...args){ for (const fn of handlers) fn(...args); }};
}
function port(sender) {
  return {name:'yogi-recorder',sender,sent:[],onMessage:event(),onDisconnect:event(),
    postMessage(data){ this.sent.push(structuredClone(data)); },
    disconnect(){ this.disconnected=true; this.onDisconnect.emit(); }};
}
function run(name,bindings) {
  const scope=vm.createContext({clearTimeout,setTimeout,clearInterval,setInterval,...bindings});
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../extension/'+name),'utf8'),scope);
  return scope;
}
function worker() {
  const via=port({id:'yogi',url:recorderURL});
  const state={active:9,focused:true,records:[],created:0};
  const chrome={
    runtime:{id:'yogi',getURL:()=>recorderURL,onConnect:event(),getContexts:async()=>[],sendMessage:async()=>{}},
    offscreen:{async createDocument({url,reasons}) {
      assert.equal(url,recorderURL);
      assert.deepEqual([...reasons],['USER_MEDIA']);
      state.created++;
      chrome.runtime.onConnect.emit(via);
    }},
    windows:{get:async()=>({focused:state.focused}),onFocusChanged:event()},
    tabs:{get:async tab=>({active:tab===state.active,windowId:1}),onActivated:event(),onRemoved:event(),onUpdated:event(),
      async sendMessage(tab,msg,target){ state.records.push({tab,msg:structuredClone(msg),target:structuredClone(target)}); return {ok:state.mounted!==false}; }},
  };
  const api=run('voice-capture.js',{chrome}).YogiVoiceCapture;
  async function begin(sender=source,requestId=id,data={started:true}) {
    const begun=api.start(sender,{requestId},async()=>{});
    await next();
    via.onMessage.emit({type:'ready',id:requestId,...data});
    return begun;
  }
  return {via,state,api,chrome,begin};
}

test('a single extension recorder serves successive origins and routes speech only to the requesting document',async()=>{
  const f=worker();
  assert.equal((await f.begin(source,id,{permissionRequired:true})).permissionRequired,true);
  assert.deepEqual(f.state.records,[]);
  assert.equal((await f.begin()).started,true);
  const result={event:'result',resultIndex:0,results:[{final:true,alternatives:['요기야']}]};
  f.via.onMessage.emit({type:'event',id,detail:result});
  await next();
  assert.deepEqual(f.state.records,[{tab:9,target:{documentId:source.documentId},msg:{type:'voiceCaptureEvent',requestId:id,...result}}]);
  const sent=f.via.sent.length;
  f.api.cancel({...source,documentId:'a-new-document'},{requestId:id});
  f.api.cancel(source,{requestId:otherId});
  assert.equal(f.via.sent.length,sent);
  f.state.active=11;
  f.chrome.tabs.onActivated.emit({tabId:11,windowId:1});
  assert.deepEqual(f.via.sent.at(-1),{type:'stop',id});
  f.via.onMessage.emit({type:'event',id,detail:result});
  assert.equal((await f.begin({tab:{id:11,windowId:1},documentId:'other-site'},otherId)).started,true);
  assert.equal(f.state.created,1);
  f.via.onMessage.emit({type:'event',id:otherId,detail:{event:'end'}});
  await next();
  assert.equal(f.state.records.at(-1).tab,11);
  assert.equal(f.state.records.at(-1).target.documentId,'other-site');
  assert.ok(!f.state.records.some(m=>m.tab===11 && m.msg.event==='result'));
});

test('a recorder must be the extension offscreen document and a hidden or canceled request cannot acquire the mic',async()=>{
  const f=worker();
  for (const claim of [
    {id:'elsewhere',url:recorderURL},{id:'yogi',url:'https://site.invalid/'},
    {id:'yogi',url:recorderURL,tab:{id:22}},
  ]) {
    const forged=port(claim);
    f.chrome.runtime.onConnect.emit(forged);
    assert.ok(forged.disconnected);
  }
  await assert.rejects(f.api.start(source,{requestId:'bad'},async()=>{}));
  await assert.rejects(f.api.start(source,{requestId:id},async()=>{ throw Error('wrong document'); }));
  let validate;
  const pending=f.api.start(source,{requestId:id},()=>new Promise(resolve=>{validate=resolve;}));
  f.api.cancel(source,{requestId:id});
  validate();
  await assert.rejects(pending);
  f.state.focused=false;
  await assert.rejects(f.api.start(source,{requestId:id},async()=>{}));
  assert.equal(f.state.created,0);
  assert.deepEqual(f.via.sent,[]);
});

test('focus loss, navigation, close and worker-port loss release the active capture',async()=>{
  for (const leave of [
    f=>f.chrome.windows.onFocusChanged.emit(-1),
    f=>f.chrome.tabs.onUpdated.emit(9,{status:'loading'}),
    f=>f.chrome.tabs.onRemoved.emit(9),
    f=>f.via.disconnect(),
  ]) {
    const f=worker();
    await f.begin();
    leave(f);
    f.via.onMessage.emit({type:'event',id,detail:{event:'result',results:[],resultIndex:0}});
    await next();
    assert.ok(f.via.disconnected || f.via.sent.at(-1).type==='stop');
    assert.ok(!f.state.records.some(r=>r.msg.event==='result'));
  }
});

function recorder(bindings={}) {
  const via=port(),state={permission:'prompt',queries:0,captures:0,recognitions:[]};
  const track={readyState:'live',stop(){this.stops=(this.stops||0)+1;}};
  const stream={getTracks:()=>[track],getAudioTracks:()=>[track]};
  const chrome={runtime:{connect:()=>via,id:'yogi',onMessage:event()}};
  const navigator={
    permissions:{query:async({name})=>{ assert.equal(name,'microphone'); state.queries++; return {state:state.permission}; }},
    mediaDevices:{getUserMedia:async({audio})=>{ assert.equal(audio,true); state.captures++; return stream; }},
  };
  class Recognition {
    constructor(){ state.recognitions.push(this); }
    start(mic){ this.mic=mic; }
    abort(){ this.aborted=true; }
  }
  run('voice-recorder.js',{chrome,navigator,SpeechRecognition:Recognition,window:{addEventListener(){}},...bindings});
  const start=async(requestId=id)=>{via.onMessage.emit({type:'start',id:requestId}); await next();};
  return {via,state,start,track,stream,navigator};
}

test('offscreen rechecks permission on every start, never requests permission itself and releases tracks on stop',async()=>{
  const f=recorder();
  try {
    for (const permission of ['prompt','denied']) {
      f.state.permission=permission;
      await f.start();
      assert.deepEqual(f.via.sent.at(-1),{id,type:'ready',permissionRequired:true});
    }
    assert.equal(f.state.captures,0);
    f.state.permission='granted';
    await f.start();
    const rec=f.state.recognitions[0];
    assert.equal(rec.mic,f.track);
    assert.equal(rec.lang,'ko-KR');
    const row=Object.assign([{transcript:'새 말'}],{isFinal:true});
    rec.onresult({resultIndex:1,results:[[{transcript:'지난 말'}],row]});
    assert.deepEqual(f.via.sent.at(-1),{id,type:'event',detail:{event:'result',resultIndex:1,results:[{final:true,alternatives:['새 말']}]}});
    f.via.onMessage.emit({type:'stop',id:otherId});
    assert.ok(!rec.aborted);
    f.via.onMessage.emit({type:'stop',id});
    assert.equal(f.track.stops,1);
    assert.equal(rec.aborted,true);
    f.state.permission='denied';
    await f.start(otherId);
    assert.equal(f.state.captures,1);
    assert.equal(f.state.queries,4);
  } finally { f.via.disconnect(); }
});

test('a recorder that loses its connection while announcing a start leaves no timer behind',async()=>{
  const timers=new Set();
  const clock={setInterval(){ const timer={}; timers.add(timer); return timer; },clearInterval(timer){ timers.delete(timer); }};
  const listening=recorder(clock);
  listening.state.permission='granted';
  await listening.start();
  assert.equal(timers.size,1);
  listening.via.onMessage.emit({type:'stop',id});
  assert.equal(timers.size,0);

  const lost=recorder(clock);
  lost.state.permission='granted';
  lost.via.postMessage=()=>{ throw Error('Attempting to use a disconnected port object'); };
  await lost.start();
  assert.equal(lost.track.stops,1);
  assert.equal(timers.size,0);
});

test('a stream released after cancellation never reaches recognition',async()=>{
  const f=recorder();
  f.state.permission='granted';
  let release;
  f.navigator.mediaDevices.getUserMedia=()=>new Promise(resolve=>{release=resolve;});
  await f.start();
  f.via.disconnect();
  release(f.stream);
  await next();
  assert.equal(f.track.stops,1);
  assert.equal(f.state.recognitions.length,0);
  assert.deepEqual(f.via.sent,[]);
});

test('a silent microphone releases when its originating panel is removed',async()=>{
  const f=worker();
  await f.begin();
  f.state.mounted=false;
  f.via.onMessage.emit({type:'listening',id});
  await next();
  assert.deepEqual(f.state.records.map(r=>r.msg.event),['listening']);
  assert.deepEqual(f.via.sent.at(-1),{type:'stop',id});
});
