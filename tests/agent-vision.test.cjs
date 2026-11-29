const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const vm=require('node:vm');

function setup() {
  const map={version:1,batch:'ax918bcd',width:100,height:60,dpr:2,items:[{id:'z',rect:[8,6,24,24]}]};
  const candidates=[{id:'a',actions:['click']},{id:'z',actions:['click']}],request={observationId:'12345678-1234-1234-1234-123456789abc',viewportMap:map,candidates};
  const tab={id:12,windowId:2,url:'https://site.example/help',active:true},sender={id:'test-extension',tab,documentId:'doc',frameId:0,url:tab.url};
  const state={captures:0,closed:0,canvases:[],focus:true,active:tab.id,doc:sender.documentId,shape:'plus',phases:[]};
  const storage={doc:tab.id};
  const event=()=>{const listeners=new Set();return {addListener:f=>listeners.add(f),removeListener:f=>listeners.delete(f),
    emit:(...args)=>[...listeners].forEach(f=>f(...args)),get size(){return listeners.size;}};};
  const chrome={runtime:{id:sender.id},storage:{session:{set:async o=>Object.assign(storage,o),get:async keys=>Object.fromEntries(keys.map(k=>[k,storage[k]]))},onChanged:event()},
    windows:{get:async()=>({focused:state.focus}),onFocusChanged:event()},tabs:{
      get:async()=>tab,query:async()=>[{id:state.active}],onActivated:event(),onUpdated:event(),onRemoved:event(),onDetached:event(),onReplaced:event(),
      captureVisibleTab:async()=>{
        state.captures++;state.onCapture?.();
        return 'data:image/png;base64,'+Buffer.from('private full-page pixels').toString('base64');
      }},
    scripting:{executeScript:async command=>{
      const phase=command.args?.[1];if (phase) state.phases.push(phase);
      return [{frameId:0,documentId:state.doc,result:phase?state.changed&&phase==='after'?null:map:true}];
    }}
  };
  const ctx={
    fillRect(){},save(){},restore(){},translate(){},beginPath(){},moveTo(){},lineTo(){},stroke(){},arc(){},fill(){},
  };
  class Canvas {
    constructor(w,h){this.width=w;this.height=h;this.text=[];this.draw=[];state.canvases.push(this);}
    getContext(){return {...ctx,drawImage:(...a)=>this.draw.push(a),fillText:t=>this.text.push(t),getImageData:()=>{
      const rgba=new Uint8ClampedArray(24*24*4).fill(255);
      for(let y=0;y<24;y++) for(let x=0;x<24;x++){
        const plus=(Math.abs(x-12)<=1 && y>=3 && y<=21)||(Math.abs(y-12)<=1 && x>=3 && x<=21);
        const radius=Math.hypot(x-12,y-12);
        if(state.shape==='ring' && radius>=5 && radius<8 || state.shape==='plus' && plus || state.shape==='noise' && ((x+3*y)%7<3)){
          const n=(y*24+x)*4;rgba[n]=rgba[n+1]=rgba[n+2]=10;
        }
      }
      return {data:rgba};
    }};}
    convertToBlob(){assert.equal(this.draw.length,0,'source bitmap must never draw into encoded canvas');
      return new Blob(['canonical '+this.text.join(',')],{type:'image/png'});}
  }
  const sandbox={chrome,OffscreenCanvas:Canvas,createImageBitmap:async()=>({width:state.width||200,height:120,close(){state.closed++;}}),
    Blob,Uint8Array,atob,btoa,Date,Math,console};
  const context=vm.createContext(sandbox);
  vm.runInContext(readFileSync(join(__dirname,'../extension/agent-vision.js'),'utf8'),context);
  return {api:context.YogiAgentVision,chrome,map,request,sender,tab,storage,state,run:()=>context.YogiAgentVision.capture(sender,request,new AbortController().signal)};
}

test('uses the exact action-granted document and returns only a canonical icon and candidate ordinal',async()=>{
  const {api,tab,run,state}=setup();
  assert.equal(await run(),null);assert.equal(state.captures,0);
  assert.equal(await api.grant(tab),true);
  const result=await run();
  assert.equal(Buffer.from(result.split(',')[1],'base64').toString(),'canonical #2');
  assert.equal(state.closed,1);
  assert.equal(state.canvases.length,2);assert.deepEqual(state.canvases[0].draw[0].slice(1),[16,12,48,48,0,0,24,24]);
  assert.deepEqual(state.canvases[1].draw,[]);assert.deepEqual(state.canvases[1].text,['#2']);
  assert.ok(state.phases.filter(x=>x==='after').length>=2);
});
test('the native toolbar popup can authorize its document while actual capture still requires the focused page',async()=>{
  const {api,tab,run,state}=setup();
  state.focus=false;
  assert.equal(await api.grant(tab),false);
  assert.equal(await api.grant(tab,async()=>false),false);
  assert.equal(await api.grant(tab,async()=>true),true);
  assert.equal(await run(),null);
  assert.equal(state.captures,0);
  state.focus=true;
  assert.ok(await run());
});
test('missing/user-inactive/foreign or changed document never releases a visual',async()=>{
  for(const change of ['inactive','wrong tab','frame','id','before','during','back-and-forth','DOM','approval','scale']) {
    const {api,tab,run,sender,state,chrome}=setup();await api.grant(tab);
    if(change==='inactive') state.focus=false;
    if(change==='wrong tab') state.active=25;
    if(change==='frame') sender.frameId=1;
    if(change==='id') sender.id='other-extension';
    if(change==='before') state.doc='another';
    if(change==='during') state.onCapture=()=>{state.doc='replacement';};
    if(change==='back-and-forth') state.onCapture=()=>{chrome.tabs.onActivated.emit({windowId:2,tabId:24});chrome.tabs.onActivated.emit({windowId:2,tabId:12});};
    if(change==='DOM') state.onCapture=()=>{state.changed=true;};
    if(change==='approval') state.onCapture=()=>chrome.storage.onChanged.emit({approvalRevision:{}},'local');
    if(change==='scale') state.width=125;
    assert.equal(await run(),null,change);assert.equal(state.canvases.length<2,true,change);
    assert.equal(chrome.tabs.onActivated.size,0);
  }
});
test('an unfamiliar isolated symbol is represented without including the browser bitmap',async()=>{
  const {api,tab,run,state}=setup();
  state.shape='ring';await api.grant(tab);
  assert.ok(await run());
  assert.deepEqual(state.canvases[1].draw,[]);
  assert.deepEqual(state.canvases[1].text,['#2']);
});
test('invalid regions and unknown silhouettes fall back with no attached image',async()=>{
  for(const kind of ['out of bounds','large','unknown id','secret source','zero','noise']){
    const {api,tab,run,map,state}=setup();await api.grant(tab);
    if(kind==='out of bounds') map.items[0].rect[0]=99;
    if(kind==='large') map.items[0].rect[2]=49;
    if(kind==='unknown id') map.items[0].id='unissued';
    if(kind==='secret source') map.items=[];
    if(kind==='zero') state.shape='empty';
    if(kind==='noise') state.shape='noise';
    assert.equal(await run(),null,kind);
    assert.ok(!state.canvases[1],kind);
  }
});
