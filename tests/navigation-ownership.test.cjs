const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const vm=require('node:vm');
const source=['task-limits','navigation-ownership'].map(name=>readFileSync(join(__dirname,'../extension',name+'.js'),'utf8')).join('\n');

function fixture() {
  let now=100000;
  const data={}, listeners=new Map();
  const event=name=>({addListener(fn){listeners.set(name,fn);}});
  const chrome={storage:{session:{get:async key=>structuredClone(key?{[key]:data[key]}:data),
    set:async values=>Object.assign(data,structuredClone(values)),remove:async key=>{delete data[key];}}},webNavigation:{}};
  for (const name of ['onBeforeNavigate','onCommitted','onCreatedNavigationTarget','onHistoryStateUpdated','onReferenceFragmentUpdated']) chrome.webNavigation[name]=event(name);
  function worker() {
    const context=vm.createContext({chrome,URL,Date:{now:()=>now},Promise,crypto:require('node:crypto').webcrypto,TextEncoder});
    vm.runInContext(source,context);
    return context.YogiNavigation;
  }
  let api=worker();
  const record=(extra={})=>({runId:'task-one',step:4,windowId:1,sourceTab:1,sourceDocument:'SOURCE_opaque',targetTab:1,
    sourceURL:'https://source.example/start',expectedURL:'https://reference.example/guide',expires:now+120000,
    clickStartUntil:now+5000,...extra});
  async function emit(name,details) {
    now++;
    const body={frameId:0,tabId:1,timeStamp:now,...details};
    listeners.get(name)(body);
    // arrival enters the same serialization queue after the actual event listener.
    await api.arrival(record(),body.tabId);
    await new Promise(resolve=>setImmediate(resolve));
  }
  const before=(r,url=r.expectedURL)=>emit('onBeforeNavigate',{tabId:r.targetTab,url});
  const commit=(r,extra={})=>emit('onCommitted',{tabId:r.targetTab,url:r.expectedURL,documentId:'DEST_exact',transitionType:'link',transitionQualifiers:[],...extra});
  const read=async(r,id=r.targetTab)=>JSON.parse(JSON.stringify(await api.arrival(r,id)));
  return {data,record,emit,before,commit,read,advance:ms=>{now+=ms;},get api(){return api;},restart(){api=worker();return api;}};
}

test('the receipt is task-scoped, pending only after an attributed request, and survives worker restart with exact document IDs',async()=>{
  const f=fixture(),r=f.record();
  await f.api.begin(r,{kind:'click'});
  assert.deepEqual(await f.read(r),{state:'pending',started:false});
  await f.before(r);
  assert.deepEqual(await f.read(r),{state:'pending',started:true});
  f.advance(15000);
  const final='https://other.example/versioned';
  await f.commit(r,{url:final,documentId:'UPPER_00aaBB',transitionQualifiers:['server_redirect']});
  f.restart();
  assert.deepEqual(await f.read(r),{state:'committed',documentId:'UPPER_00aaBB',url:final});
  const row=f.data['navigation-owner:'+r.runId];
  for (const field of ['goal','history','attachments','account']) assert.equal(Object.hasOwn(row,field),false);
  assert.equal(await f.api.finish({...r,sourceDocument:'source_opaque'}),false);
  assert.equal(await f.api.finish(r),true);
  assert.deepEqual(await f.read(r),{state:'interrupted'});
});

test('manual navigation is rejected before first arrival as well as after a committed load',async()=>{
  for (const after of [false,true]) for (const cause of [
    {transitionType:'typed',transitionQualifiers:['from_address_bar']},
    {transitionType:'typed',transitionQualifiers:['from_address_bar','server_redirect']},
    {transitionType:'reload',transitionQualifiers:[]},
    {transitionType:'auto_bookmark',transitionQualifiers:[]},
    {transitionType:'link',transitionQualifiers:['forward_back']},
    {transitionType:'link',transitionQualifiers:[]},
  ]) {
    const f=fixture(),r=f.record({targetTab:10});
    await f.api.begin(r,{kind:'open'});await f.before(r);
    if (after) await f.commit(r,{transitionType:'typed'});
    await f.before(r,'https://manual.example/unrelated');
    await f.commit(r,{url:'https://manual.example/unrelated',documentId:'MANUAL',...cause});
    assert.equal((await f.read(r)).state,'interrupted',JSON.stringify({after,cause}));
  }
});

test('a native GET receipt requires the complete verified form and Chrome submission provenance',async()=>{
  const canonical='https://source.example/find?q=early+rain', actual=canonical+'&language=en&extra=one&extra=two';
  for (const [url,type,qual] of [
    [actual,'form_submit',[]],[actual,'link',[]],[actual,'typed',['from_address_bar']],
    [actual,'form_submit',['forward_back']],[canonical,'form_submit',[]],
    [actual.replace('source.example','other.example'),'form_submit',[]],
    [actual.replace('/find','/post'),'form_submit',[]],[actual+'#different','form_submit',[]],
    [actual.replace('early+rain','cloud'),'form_submit',[]],[actual+'&q=other','form_submit',[]],
    [actual.replace('two','one'),'form_submit',[]],[actual+'&next=checkout','form_submit',[]],
  ]) {
    const f=fixture(),r=f.record({expectedURL:canonical});
    await f.api.begin(r,{kind:'click',formURL:actual});
    f.restart(); await f.before(r,url);
    assert.ok(!JSON.stringify(f.data).includes('language=en'));
    await f.commit(r,{url,transitionType:type,transitionQualifiers:qual});
    const matches=url===actual && type==='form_submit' && !qual.length;
    assert.equal((await f.read(r)).state,matches?'committed':'interrupted',url+' '+type);
    if (matches) {
      await f.emit('onHistoryStateUpdated',{url,documentId:'DEST_exact',transitionType:'generated',transitionQualifiers:[]});
      assert.equal((await f.read(r)).formSubmission,true);
      await f.emit('onHistoryStateUpdated',{url:canonical,documentId:'DEST_exact',transitionType:'link',transitionQualifiers:[]});
      assert.equal((await f.read(r)).formSubmission,undefined);
    }
  }
});

test('a native GET child is attributed on the source, initial URL and form commit',async()=>{
  for (const createdURL of ['form','about:blank']) for (const cause of ['link','form_submit']) {
    const f=fixture(),r=f.record({targetTab:null,beforeClick:[1],expectedURL:'https://source.example/find?q=snow'});
    const actual=r.expectedURL+'&language=en';
    await f.api.begin(r,{kind:'click',formURL:actual});
    await f.emit('onCreatedNavigationTarget',{sourceTabId:1,sourceFrameId:0,tabId:12,url:r.expectedURL});
    assert.equal(await f.api.child(r,12),false);
    await f.emit('onCreatedNavigationTarget',{sourceTabId:1,sourceFrameId:0,tabId:11,url:createdURL==='form' ? actual : createdURL});
    assert.equal(await f.api.child(r,11),true);
    await f.before({...r,targetTab:11},actual);
    await f.commit({...r,targetTab:11},{url:actual,transitionType:cause});
    const arrived=await f.read(r,11);
    if (cause==='link' && createdURL==='about:blank') assert.equal(arrived.state,'interrupted');
    else assert.equal(arrived.formSubmission,true);
  }
  const f=fixture(),r=f.record({targetTab:1,beforeClick:[1],expectedURL:'https://source.example/find?q=snow'});
  const actual=r.expectedURL+'&language=en';
  await f.api.begin(r,{kind:'click',formURL:actual});
  await f.emit('onCreatedNavigationTarget',{sourceTabId:1,sourceFrameId:0,tabId:10,url:actual});
  assert.equal(await f.api.child(r,10),false,'a same-tab GET may not be claimed by a coincident new tab');
});

test('a fresh child first observed after redirect is bound only by the matching Chrome navigation target',async()=>{
  for (const invalid of ['none','foreign source','subframe','preexisting','late','wrong initial URL']) {
    const f=fixture(),r=f.record({targetTab:null,beforeClick:[1,2],claimUntil:102000});
    await f.api.begin(r,{kind:'click'});
    if (invalid==='late') f.advance(3000);
    const event={sourceTabId:invalid==='foreign source'?2:1,sourceFrameId:invalid==='subframe'?1:0,
      tabId:invalid==='preexisting'?2:10,url:invalid==='wrong initial URL'?'https://ads.example/':r.expectedURL};
    await f.emit('onCreatedNavigationTarget',event);
    assert.equal(await f.api.child(r,event.tabId),invalid==='none',invalid);
    if (invalid==='none') {
      const final='https://other.example/version';
      await f.commit({...r,targetTab:10},{url:final,transitionQualifiers:['server_redirect']});
      assert.deepEqual(await f.read(r,10),{state:'committed',documentId:'DEST_exact',url:final});
      await f.emit('onCreatedNavigationTarget',{sourceTabId:1,sourceFrameId:0,tabId:11,url:r.expectedURL});
      assert.equal(await f.api.child(r,11),false);
    }
  }
});

test('typed programmatic opens need the exact initiated URL and cannot use a stale or unrelated request',async()=>{
  for (const wrong of [false,true]) {
    const f=fixture(),r=f.record({targetTab:10});
    await f.api.begin(r,{kind:'open'});
    await f.before(r,wrong?'https://unrelated.example/':r.expectedURL);
    await f.commit(r,{transitionType:'typed'});
    assert.equal((await f.read(r)).state,wrong?'interrupted':'committed');
  }
  const f=fixture(),r=f.record();
  await f.api.begin(r,{kind:'click'});f.advance(6000);
  await f.before(r);await f.commit(r);
  assert.equal((await f.read(r)).state,'interrupted');
});

test('a qualified client redirect can replace an undelivered receipt, but another link cannot reuse its loading authority',async()=>{
  for (const automatic of [false,true]) {
    const f=fixture(),r=f.record();
    await f.api.begin(r,{kind:'click'});await f.before(r);await f.commit(r);
    f.advance(10000);
    const next='https://other.example/public';
    await f.before(r,next);
    await f.commit(r,{url:next,documentId:'REDIRECTED',transitionQualifiers:automatic?['client_redirect']:[]});
    const arrived=await f.read(r);
    assert.equal(arrived.state,automatic?'committed':'interrupted');
    if (automatic) assert.equal(arrived.redirectedFrom,'DEST_exact');
  }
});

test('same-document public rewrites keep document identity and reject cross-origin or stale-document mutations',async()=>{
  const f=fixture(),r=f.record();
  await f.api.begin(r,{kind:'click'});await f.before(r);await f.commit(r);
  const rewritten=r.expectedURL+'/';
  await f.emit('onHistoryStateUpdated',{url:rewritten,documentId:'DEST_exact',transitionType:'link',transitionQualifiers:[]});
  assert.deepEqual(await f.read(r),{state:'committed',documentId:'DEST_exact',url:rewritten});
  await f.emit('onHistoryStateUpdated',{url:r.expectedURL,documentId:'stale-document',transitionType:'link',transitionQualifiers:[]});
  assert.equal((await f.read(r)).url,rewritten);
  await f.emit('onReferenceFragmentUpdated',{url:'https://other.example/',documentId:'DEST_exact',transitionType:'link',transitionQualifiers:[]});
  assert.equal((await f.read(r)).state,'interrupted');
});

test('duplicate begin and stale cleanup cannot reset the receipt or remove a newer task step',async()=>{
  const f=fixture(),r=f.record();
  await f.api.begin(r,{kind:'click'});await f.before(r);await f.commit(r);
  await f.api.begin(r,{kind:'click'});
  assert.equal((await f.read(r)).documentId,'DEST_exact');
  const next={...r,step:5};
  await f.api.begin(next,{kind:'click'});
  assert.equal(await f.api.finish(r),false);
  assert.equal((await f.read(next)).state,'pending');
  f.advance(120001);
  assert.equal((await f.read(next)).state,'interrupted');
  assert.equal(Object.keys(f.data).length,0);
});

test('task notifications are reentrant, and unrelated tabs and subframes leave no stored receipt',async()=>{
  const f=fixture(),r=f.record();
  const notices=[];
  f.api.onReady(async id=>{notices.push(id);await f.api.arrival(r,id);});
  await f.api.begin(r,{kind:'click'});
  await f.emit('onBeforeNavigate',{tabId:77,url:'https://private.example/unrelated'});
  await f.emit('onCommitted',{tabId:77,url:'https://private.example/unrelated',documentId:'PRIVATE',transitionType:'typed',transitionQualifiers:[]});
  await f.emit('onBeforeNavigate',{tabId:1,frameId:2,url:r.expectedURL});
  assert.equal(notices.length,0);
  assert.ok(!JSON.stringify(f.data).includes('private.example'));
  await f.before(r);await f.commit(r);
  assert.ok(notices.includes(1));
  assert.equal((await f.read(r)).state,'committed');
});


test('a second request to the same URL cannot inherit the first request even when it also redirects',async()=>{
  const f=fixture(),r=f.record({targetTab:10});
  await f.api.begin(r,{kind:'open'});
  await f.before(r);
  await f.before(r);
  await f.commit(r,{url:'https://other.example/redirected',transitionType:'typed',transitionQualifiers:['server_redirect']});
  assert.equal((await f.read(r)).state,'interrupted');
});


test('late events for the exact owned reservation do not interrupt the real background navigation',async()=>{
  const f=fixture(),r=f.record({targetTab:10}),placeholderURL='chrome-extension://yogi/reserved-tab.html?run=task-one&step=4';
  await f.api.begin(r,{kind:'open',placeholderURL});
  await f.before(r,placeholderURL);
  await f.commit(r,{url:placeholderURL,documentId:'PLACEHOLDER'});
  assert.deepEqual(await f.read(r),{state:'pending',started:false});
  await f.before(r);await f.commit(r);
  assert.equal((await f.read(r)).documentId,'DEST_exact');
});


test('a long-task lease accepts only bounded step numbers and rejects an earlier step after restart',async()=>{
  const f=fixture(),record=f.record({step:200});
  await f.api.begin(record,{kind:'click'});
  f.restart();
  await assert.rejects(f.api.begin({...record,step:199},{kind:'click'}));
  for (const step of [257,-1,0.1,Number.MAX_SAFE_INTEGER]) await assert.rejects(f.api.begin({...record,step},{kind:'click'}));
});
