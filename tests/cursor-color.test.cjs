const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const context = vm.createContext({});
vm.runInContext(readFileSync(join(__dirname, '../extension/cursor.js'), 'utf8'), context);
const mint = '#54DAB8';
const violet = '#8062E8';
const blue = '#538AE3';

test('the cursor drops a recycled attached element after landing and stops tracking it',()=>{
  let frame, matches=true, arrivals=0, lost=0;
  const makeNode=()=>({style:{setProperty(){}},dataset:{},setAttribute(){},appendChild(){},remove(){},
    getBoundingClientRect:()=>({left:0,top:0,right:800,bottom:600,width:800,height:600})});
  const doc={documentElement:makeNode(),createElement:makeNode,createElementNS:makeNode};
  doc.defaultView={innerWidth:800,innerHeight:600,matchMedia:()=>({matches:true}),getComputedStyle:()=>({}),
    requestAnimationFrame:cb=>{frame=cb;return 1;},cancelAnimationFrame:()=>{frame=null;}};
  const root=Object.assign(makeNode(),{ownerDocument:doc});
  const element={parentElement:doc.documentElement,isConnected:true,getBoundingClientRect:()=>
    ({left:80,top:20,right:160,bottom:50,width:80,height:30})};
  doc.elementFromPoint=()=>element;
  const cursor=vm.createContext({crypto:require('node:crypto').webcrypto});
  vm.runInContext(readFileSync(join(__dirname,'../extension/cursor.js'),'utf8'),cursor);
  const pointer=cursor.YogiCursor.create({root,onLost:target=>{assert.equal(target,element);lost++;}});
  pointer.guide(element,{stillMatches:()=>matches,onArrive:()=>{arrivals++;}});
  frame(100); frame(220);
  assert.equal(arrivals,1);
  assert.equal(pointer.isArrived(),true);
  matches=false;
  frame(475);
  assert.equal(lost,1);
  assert.equal(pointer.isArrived(),false);
  assert.equal(frame,null);
});

function fixture() {
  const writes = [], rendered = [], errors = [];
  const selection = context.YogiCursor.colorSelection({
    render: value => rendered.push(value),
    save: value => new Promise((resolve,reject) => writes.push({value,resolve,reject})),
    onError: error => errors.push(error),
  });
  return {selection,writes,rendered,errors};
}

test('a stale panel never paints an uncommitted swatch and preserves a confirmed remote change on failure', async () => {
  const {selection,writes,rendered,errors} = fixture();
  selection.receive(mint,true);
  const pending = selection.select(violet);
  assert.deepEqual(rendered,[mint]);
  selection.receive(blue);
  writes[0].reject(Error('Extension context invalidated.'));
  await pending;
  assert.deepEqual(rendered,[mint,blue]);
  assert.equal(errors.length,1);
  selection.receive(mint,true);
  assert.equal(rendered.at(-1),blue);
});

test('quick successive swatches serialize writes and display the latest successful choice', async () => {
  const {selection,writes,rendered,errors} = fixture();
  selection.receive(mint,true);
  const pending = selection.select(violet);
  void selection.select(mint);
  void selection.select(blue);
  assert.deepEqual(writes.map(w=>w.value),[violet]);
  selection.receive(violet); // echoed storage event for the first write
  writes[0].resolve();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(writes.map(w=>w.value),[violet,blue]);
  assert.deepEqual(rendered,[mint]);
  writes[1].resolve();
  await pending;
  assert.deepEqual(rendered,[mint,blue]);
  assert.equal(errors.length,0);
});

test('initial preferences arriving during a save do not override its acknowledgement', async () => {
  const {selection,writes,rendered} = fixture();
  const pending = selection.select(blue);
  selection.receive(mint,true);
  writes[0].resolve();
  await pending;
  assert.equal(rendered.at(-1),blue);
});
