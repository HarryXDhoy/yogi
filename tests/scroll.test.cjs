const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
test('a granted scroll finishes on its original element even when a tab switch suspends animation frames',async()=>{
  const document=new EventTarget();
  const scope=vm.createContext({YogiElements:{},document,DOMException,matchMedia:()=>({matches:false}),
    requestAnimationFrame:()=>1,cancelAnimationFrame(){},setTimeout,clearTimeout});
  vm.runInContext(fs.readFileSync(path.resolve(__dirname,'../extension/scroll.js'),'utf8'),scope);
  const signal=new AbortController().signal;
  const el={scrollTop:0,scrollLeft:0,scrollHeight:500,clientHeight:100,
    scrollTo({top,behavior}) { if (behavior==='instant') this.scrollTop=top; }};
  document.visibilityState='visible';
  const movement=scope.YogiScroll.move(el,'down',{signal,canContinue:()=>true});
  document.visibilityState='hidden';
  document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(await movement,true);
  assert.equal(el.scrollTop,82);
  assert.equal(await scope.YogiScroll.move(el,'down',{signal,canContinue:()=>true}),true);
  await assert.rejects(scope.YogiScroll.move(el,'down',{signal}),{name:'AbortError'});
  assert.equal(el.scrollTop,164);
});

test('aborting an in-flight scroll stops at the current vertical position',async()=>{
  const document=Object.assign(new EventTarget(),{visibilityState:'visible'});
  const scope=vm.createContext({document,DOMException,matchMedia:()=>({matches:false}),
    requestAnimationFrame:()=>1,cancelAnimationFrame(){},setTimeout,clearTimeout});
  vm.runInContext(fs.readFileSync(path.resolve(__dirname,'../extension/scroll.js'),'utf8'),scope);
  const moves=[], controller=new AbortController();
  const el={scrollTop:150,scrollHeight:500,clientHeight:100,scrollTo:options=>moves.push({...options})};
  const pending=scope.YogiScroll.move(el,'up',{signal:controller.signal});
  el.scrollTop=128;
  controller.abort();
  await assert.rejects(pending,{name:'AbortError'});
  assert.deepEqual(moves,[{top:68,behavior:'smooth'},{top:128,behavior:'instant'}]);
});
