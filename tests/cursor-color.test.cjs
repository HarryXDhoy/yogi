const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
function pointerFlight(reduced=true) {
  let frame, matches=true, inside=true, arrivals=0, lost=0;
  const makeNode=()=>({style:{setProperty(){}},dataset:{},setAttribute(){},appendChild(){},remove(){},animate(){return {cancel(){}};},
    getBoundingClientRect:()=>({left:0,top:0,right:800,bottom:600,width:800,height:600})});
  const doc={documentElement:makeNode(),createElement:makeNode,createElementNS:makeNode};
  doc.defaultView={innerWidth:800,innerHeight:600,matchMedia:()=>({matches:reduced}),getComputedStyle:()=>({}),
    requestAnimationFrame:cb=>{frame=cb;return 1;},cancelAnimationFrame:()=>{frame=null;}};
  const root=Object.assign(makeNode(),{ownerDocument:doc,appendChild(child){this.layer=child;}});
  const element={parentElement:doc.documentElement,isConnected:true,getBoundingClientRect:()=>
    ({left:80,top:inside?20:720,right:160,bottom:inside?50:750,width:80,height:30})};
  doc.elementFromPoint=()=>element;
  const cursor=vm.createContext({crypto:require('node:crypto').webcrypto});
  vm.runInContext(readFileSync(join(__dirname,'../extension/cursor.js'),'utf8'),cursor);
  const pointer=cursor.YogiCursor.create({root,onLost:target=>{assert.equal(target,element);lost++;}});
  pointer.guide(element,{stillMatches:()=>inside && matches,onArrive:()=>{arrivals++;}});
  return {tick:time=>frame(time),recycle:()=>{matches=false;},setVisible:value=>{inside=value;},
    state:()=>({arrivals,lost,arrived:arrivals>0 && root.layer.style.visibility==='visible',tracking:!!frame})};
}

test('the cursor drops a recycled attached element after landing and stops tracking it',()=>{
  const p=pointerFlight();
  p.tick(100); p.tick(220);
  assert.deepEqual(p.state(),{arrivals:1,lost:0,arrived:true,tracking:true});
  p.recycle();
  p.tick(475);
  assert.deepEqual(p.state(),{arrivals:1,lost:1,arrived:false,tracking:false});
});

test('the cursor rechecks identity at arrival even between periodic checks',()=>{
  const p=pointerFlight(false);
  p.tick(100); p.tick(780); p.recycle(); p.tick(990);
  assert.deepEqual(p.state(),{arrivals:0,lost:1,arrived:false,tracking:false});
});

test('a finished location hint can leave the viewport and return on the same target',()=>{
  const p=pointerFlight();
  p.tick(100); p.tick(220);
  p.setVisible(false); p.tick(525);
  assert.deepEqual(p.state(),{arrivals:1,lost:0,arrived:false,tracking:true});
  p.setVisible(true); p.tick(550);
  assert.deepEqual(p.state(),{arrivals:1,lost:0,arrived:true,tracking:true});
});
