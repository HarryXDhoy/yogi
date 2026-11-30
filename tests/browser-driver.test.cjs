const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../extension/browser-driver.js'),'utf8');
const event=()=>{const s=new Set();return {addListener:f=>s.add(f),removeListener:f=>s.delete(f),emit:(...a)=>[...s].forEach(f=>f(...a)),get size(){return s.size;}};};
const tick=()=>new Promise(r=>setImmediate(r));
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {resolve,reject,promise};};
function setup(extra={}) {
  const owner={runId:'run-1',tabId:7,windowId:3,documentId:'AB12CD34EF56AB78CD90EF12AB34CD56',url:'https://example.test/fixture'};
  const state={commands:[],auth:[],attached:0,detached:0,allowed:true,consent:true,invalidations:[],tab:{id:7,windowId:3,url:owner.url,active:false}};
  const chrome={debugger:{onDetach:event(),onEvent:event(),attach:async(d,v)=>{assert.deepEqual(JSON.parse(JSON.stringify(d)),{tabId:7});assert.equal(v,'1.3');state.attached++;await state.attachHook?.();},detach:async()=>{state.detached++;await state.detachHook?.();},sendCommand:async(d,m,p)=>{
    assert.equal(d.tabId,7);state.commands.push({method:m,params:JSON.parse(JSON.stringify(p))});await state.commandHook?.(m,p);
    if(m==='Page.getFrameTree')return {frameTree:{frame:{id:'main',url:owner.url,...state.frame}}};
    if(m==='Page.getLayoutMetrics')return {cssVisualViewport:{pageX:0,pageY:0,clientWidth:800,clientHeight:600},cssContentSize:{width:800,height:3000}};
    if(m==='DOM.getNodeForLocation')return {backendNodeId:42,frameId:state.frameId||'main'};return {};
  }},permissions:{contains:async()=>{await state.permissionHook?.();return state.allowed;},onRemoved:event()},tabs:{get:async()=>({...state.tab}),onUpdated:event(),onRemoved:event(),onDetached:event(),onReplaced:event()},webNavigation:{onCommitted:event()}};
  const context=vm.createContext({URL,Date,setTimeout,clearTimeout,console});vm.runInContext(source,context);
  const authorize=async(o,a)=>{state.auth.push({owner:o,action:a});await state.authHook?.(o,a);return {...o,...state.receipt,consent:state.consent};};
  const options={chrome,owner,authorize,onInvalidated:(o,r)=>state.invalidations.push(r),...extra};
  const driver=context.YogiBrowserDriver.create(options);
  const target={ticket:'opaque-target',x:40,y:50,backendNodeId:42};
  const action=(kind='click',id='a')=>({id,kind,target,...(kind==='type'?{text:'hello 한글',mode:'replace'}:{}),...(kind==='key'?{key:'Enter'}:{}),...(kind==='scroll'?{deltaX:0,deltaY:300}:{})});
  return {owner,state,chrome,driver,action,options,create:opts=>context.YogiBrowserDriver.create({...options,...opts})};
}
test('bounded trusted click/type/key/scroll and geometry observation, never goal completion',async()=>{
  const f=setup();for(const k of ['click','type','key','scroll']){const result=await f.driver.execute(f.action(k,k));assert.equal(result.effect,'unverified');assert.equal(result.goalVerified,false);assert.equal(result.backendNodeId,42);}
  const result=await f.driver.observe({id:'metrics'});assert.equal(result.viewport.height,600);assert.equal(result.goalVerified,false);
  assert.equal(f.state.attached,1);assert.ok(f.state.commands.some(c=>c.method==='Input.insertText'&&c.params.text==='hello 한글'));
  assert.ok(f.state.commands.every(c=>!/^Runtime|Emulation|Target/.test(c.method)));
  for(const {owner,action} of f.state.auth){assert.equal(owner.documentId,f.owner.documentId);assert.ok(Object.isFrozen(action));}
  f.driver.cancel();await tick();assert.equal(f.state.detached,1);
});
test('every CDP command and attach has fresh exact authorization',async()=>{
  const f=setup();let lastAuth=null;f.state.authHook=(o,a)=>{lastAuth=a;};
  f.state.commandHook=(m)=>{assert.equal(lastAuth.command,m);assert.equal(lastAuth.phase,'command');};
  await f.driver.execute(f.action());assert.ok(f.state.auth.length>=f.state.commands.length*2+4);f.driver.cancel();
});
test('reject absent trusted authorizer and non-http owner',()=>{
  const f=setup();for(const opts of [{authorize:null},{owner:{...f.owner,runId:'bad',url:'chrome://settings'}},{owner:{...f.owner,runId:'bad',url:'https://u:p@example.test/'}}])assert.throws(()=>f.create(opts));f.driver.cancel();
});
test('authorization receipts require exact owner and explicit current consent',async()=>{
  for(const field of ['runId','tabId','windowId','documentId','url','consent']){
    const f=setup();if(field==='consent')f.state.consent='true';else f.state.receipt={[field]:field==='documentId'?f.owner.documentId.toLowerCase():'wrong'};
    await assert.rejects(f.driver.execute(f.action()),{code:'authorization_denied'});assert.equal(f.state.attached,0);
  }
});
test('changed window/url, permission and incognito/discarded tabs fail before attach',async()=>{
  for(const change of [{windowId:99},{url:'https://other.test/'},{pendingUrl:'https://other.test/'},{incognito:true},{discarded:true}]){const f=setup();Object.assign(f.state.tab,change);await assert.rejects(f.driver.execute(f.action()));assert.equal(f.state.attached,0);}
  const f=setup();f.state.allowed=false;await assert.rejects(f.driver.execute(f.action()),{code:'permission_missing'});assert.equal(f.state.attached,0);
});
test('revocation while permission call waits cannot cross final guard',async()=>{
  const f=setup();f.state.permissionHook=()=>{f.state.consent=false;};await assert.rejects(f.driver.execute(f.action()),{code:'authorization_denied'});assert.equal(f.state.attached,0);
});
test('invalid and arbitrary actions fail closed without attaching',async()=>{
  const f=setup();for(const a of [{id:'x',kind:'Runtime.evaluate',expression:'alert(1)'},{...f.action(),command:'Page.bringToFront'},{...f.action('key'),key:'F12'},{...f.action('type'),mode:'append'},{...f.action('type'),text:'x'.repeat(4097)},{...f.action('scroll'),deltaY:2001},{...f.action(),target:{ticket:'x',x:-1,y:2}},{...f.action(),target:{ticket:'x',x:2,y:2,selector:'input'}}])await assert.rejects(f.driver.execute(a));assert.equal(f.state.attached,0);f.driver.cancel();
});
test('same-tab or same-run second owner rejected synchronously',()=>{
  const f=setup();assert.throws(()=>f.create({owner:{...f.owner,runId:'second'}}),{code:'owner_conflict'});assert.throws(()=>f.create({owner:{...f.owner,tabId:8}}),{code:'owner_conflict'});f.driver.cancel();assert.throws(()=>f.create({}),{code:'owner_conflict'});
});
test('queue is atomic, action snapshots immutable, duplicates never replay',async()=>{
  const f=setup(),gate=deferred();let first=true;f.state.commandHook=async m=>{if(first&&m==='Input.dispatchMouseEvent'){first=false;await gate.promise;}};
  const a=f.action('click','a'),p=f.driver.execute(a),q=f.driver.execute(f.action('type','b'));a.target.x=999;
  await tick();await assert.rejects(f.driver.execute(f.action('click','a')),{code:'duplicate_action'});gate.resolve();await Promise.all([p,q]);
  const inputs=f.state.commands.filter(c=>c.method.startsWith('Input.'));assert.equal(inputs[0].params.x,40);assert.equal(inputs[1].params.type,'mouseReleased');assert.equal(inputs.at(-1).method,'Input.insertText');f.driver.cancel();
});
test('cancel during authorization stops current + queued actions and forbids reuse',async()=>{
  const f=setup(),gate=deferred();f.state.authHook=()=>gate.promise;
  const p=f.driver.execute(f.action()),q=f.driver.execute(f.action('type','b'));await tick();f.driver.cancel('user_cancel');
  await assert.rejects(p,{code:'user_cancel'});await assert.rejects(q,{code:'user_cancel'});gate.resolve();await tick();assert.equal(f.state.attached,0);await assert.rejects(f.driver.execute(f.action('click','c')),{code:'user_cancel'});
});
test('cancel during attach quarantines tab, late success detaches with no send',async()=>{
  const f=setup(),gate=deferred();f.state.attachHook=()=>gate.promise;const p=f.driver.execute(f.action());await tick();f.driver.cancel('user_cancel');await assert.rejects(p);
  assert.throws(()=>f.create({owner:{...f.owner,runId:'new'}}),{code:'owner_conflict'});gate.resolve();await tick();assert.equal(f.state.detached,1);assert.equal(f.state.commands.length,0);
  const next=f.create({owner:{...f.owner,runId:'new'}});next.cancel();
});
test('cancel after mouse down sends no release or queued mutation (partial effect unknown)',async()=>{
  const f=setup();f.state.commandHook=(m,p)=>{if(m==='Input.dispatchMouseEvent'&&p.type==='mousePressed')f.driver.cancel('user_cancel');};
  await assert.rejects(f.driver.execute(f.action()),{code:'user_cancel'});assert.equal(f.state.commands.filter(c=>c.method.startsWith('Input.')).length,1);
});
test('detach event halts an already attached run and never reattaches',async()=>{
  const f=setup();await f.driver.observe({id:'o'});f.chrome.debugger.onDetach.emit({tabId:7},'canceled_by_user');await assert.rejects(f.driver.execute(f.action()),{code:'debugger_detached'});assert.equal(f.state.attached,1);assert.equal(f.state.detached,0);
});
test('navigation, tab removal/replacement/move, permissions loss invalidate',async()=>{
  const triggers=[f=>f.chrome.tabs.onUpdated.emit(7,{status:'loading'}),f=>f.chrome.tabs.onRemoved.emit(7),f=>f.chrome.tabs.onDetached.emit(7),f=>f.chrome.tabs.onReplaced.emit(8,7),f=>f.chrome.permissions.onRemoved.emit({}),f=>f.chrome.webNavigation.onCommitted.emit({tabId:7,frameId:0}),f=>f.chrome.debugger.onEvent.emit({tabId:7},'Page.frameNavigated',{frame:{id:'main',url:'new'}}),f=>f.chrome.debugger.onEvent.emit({tabId:7},'Page.navigatedWithinDocument',{frameId:'main'})];
  for(const trigger of triggers){const f=setup();await f.driver.observe({id:'o'});trigger(f);await assert.rejects(f.driver.execute(f.action()));await tick();assert.equal(f.state.detached,1);assert.equal(f.state.invalidations.length,1);}
});
test('backend mismatch, iframe and viewport mismatch never mutate',async()=>{
  for(const mode of ['node','iframe','bounds']){const f=setup(),a=f.action();if(mode==='node')a.target.backendNodeId=77;if(mode==='iframe')f.state.frameId='child';if(mode==='bounds')a.target.x=900;await assert.rejects(f.driver.execute(a));assert.equal(f.state.commands.filter(c=>c.method.startsWith('Input.')).length,0);}
});
test('bounded authorization timeout cancels queue even when callback never resolves',async()=>{
  const f=setup({timeoutMs:50});f.state.authHook=()=>new Promise(()=>{});const p=f.driver.execute(f.action()),q=f.driver.execute(f.action('type','b'));await assert.rejects(p,{code:'timeout'});await assert.rejects(q,{code:'timeout'});assert.equal(f.state.attached,0);
});
test('ambiguous native command timeout never retries or releases later inputs',async()=>{
  const f=setup({timeoutMs:50}),gate=deferred();f.state.commandHook=m=>m==='Input.dispatchMouseEvent'?gate.promise:undefined;
  const p=f.driver.execute(f.action());await assert.rejects(p,{code:'timeout'});gate.resolve();await tick();assert.equal(f.state.commands.filter(c=>c.method.startsWith('Input.')).length,1);assert.equal(f.state.detached,1);await assert.rejects(f.driver.execute(f.action('click','b')),{code:'timeout'});
});
test('failed detach keeps tab quarantined; attach failure does not detach another debugger',async()=>{
  const f=setup();await f.driver.observe({id:'o'});f.state.detachHook=()=>{throw Error('unknown');};f.driver.cancel();await tick();assert.throws(()=>f.create({owner:{...f.owner,runId:'new'}}),{code:'owner_conflict'});
  const g=setup();g.state.attachHook=()=>{throw Error('already attached');};await assert.rejects(g.driver.execute(g.action()));assert.equal(g.state.detached,0);
});
test('user detach while validator waits rejects both actions and preserves run tombstone',async()=>{
  const f=setup(),gate=deferred();await f.driver.observe({id:'ready'});f.state.authHook=()=>gate.promise;
  const p=f.driver.execute(f.action()),q=f.driver.execute(f.action('type','queued'));await tick();
  f.chrome.debugger.onDetach.emit({tabId:7},'canceled_by_user');
  await assert.rejects(p,{code:'debugger_detached',effect:'unknown',goalVerified:false});await assert.rejects(q,{code:'debugger_detached'});
  gate.resolve();await tick();assert.equal(f.state.commands.filter(c=>c.method.startsWith('Input.')).length,0);assert.throws(()=>f.create({}),{code:'owner_conflict'});assert.equal(f.state.attached,1);
});
test('freshness denial after focus prevents insertion; unrelated events do not invalidate',async()=>{
  const f=setup();f.chrome.debugger.onDetach.emit({tabId:99},'canceled_by_user');f.chrome.tabs.onUpdated.emit(99,{status:'loading'});
  f.state.authHook=(_o,a)=>{if(a.command==='Input.insertText')f.state.consent=false;};
  await assert.rejects(f.driver.execute(f.action('type')),{code:'authorization_denied'});
  assert.ok(f.state.commands.some(c=>c.method==='DOM.focus'));assert.ok(!f.state.commands.some(c=>c.method==='Input.insertText'));
});
test('inherited action fields are not accepted as a serializable action',async()=>{
  const f=setup();await assert.rejects(f.driver.execute(Object.create(f.action())),{code:'invalid_action'});await assert.rejects(f.driver.execute({...f.action(),target:Object.create(f.action().target)}),{code:'invalid_target'});assert.equal(f.state.attached,0);f.driver.cancel();
});
test('only the scoped worker captures pixels; no raw code, provider, tab activation or focus emulation',()=>{
  assert.doesNotMatch(source,/Runtime\.evaluate|Page\.bringToFront|setFocusEmulationEnabled|tabs\.update|windows\.update|fetch\(/);
});

test('native drag holds left down, follows the issued path and releases; bounds are checked before pressing',async()=>{
  const f=setup(), target=f.action().target;
  const path=[{x:40,y:50},{x:80,y:55},{x:100,y:65}];
  await f.driver.execute({kind:'drag',id:'gesture',target,path});
  const mouse=f.state.commands.filter(c=>c.method==='Input.dispatchMouseEvent').map(c=>c.params);
  assert.deepEqual(mouse.map(e=>[e.type,e.x,e.y,e.buttons]),[
    ['mouseMoved',40,50,0],['mousePressed',40,50,1],['mouseMoved',80,55,1],['mouseMoved',100,65,1],['mouseReleased',100,65,0]]);
  const other=setup();
  await assert.rejects(other.driver.execute({kind:'drag',id:'outside',target,path:[path[0],{x:900,y:20}]}),e=>e.code==='target_outside_viewport');
  assert.ok(!other.state.commands.some(c=>c.method==='Input.dispatchMouseEvent'));
});

test('moving the pointer never presses a button or inserts content',async()=>{
  const f=setup();
  await f.driver.execute({...f.action(),kind:'move'});
  const native=f.state.commands.filter(c=>c.method.startsWith('Input.'));
  assert.equal(native.length,1);
  assert.equal(native[0].method,'Input.dispatchMouseEvent');
  assert.equal(native[0].params.type,'mouseMoved');
  assert.equal(native[0].params.buttons,0);
  f.driver.cancel();
});

test('the native driver matches the entire enrolled address when Chrome returns a separate URL fragment',async()=>{
  for(const fragment of ['#drawing','#other']){
    const f=setup();
    f.driver.cancel();await tick();
    const owner={...f.owner,runId:'fragment-'+fragment.slice(1),url:f.owner.url+'#drawing'};
    f.state.tab.url=owner.url;
    f.state.frame={url:f.owner.url,urlFragment:fragment};
    const driver=f.create({owner,authorize:async()=>({...owner,consent:true})});
    if(fragment==='#drawing')assert.equal((await driver.observe({id:'frame'})).ok,true);
    else await assert.rejects(driver.observe({id:'frame'}),{code:'document_changed'});
    driver.cancel();
  }
});
