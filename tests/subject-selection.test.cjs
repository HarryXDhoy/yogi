const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source=fs.readFileSync(path.join(__dirname,'../extension/subject-selection.js'),'utf8');
test('a rectangle stays bound to the same live elements and relative area while scrolling; changed text and navigations invalidate it',()=>{
  const location={href:'https://example.test/read'};
  const context=vm.createContext({location}); vm.runInContext(source,context);
  let top=80, name='대기 중인 주문';
  const element={isConnected:true, getBoundingClientRect:()=>({left:15,top,width:200,height:50})};
  const privateElement={isConnected:true};
  const clips=[];
  const describe=(el,clip)=>{
    if(el===privateElement) return null;
    clips.push({...clip});
    return {name,role:'text',context:'설명',control:false};
  };
  const rect={left:20,right:180,top:85,bottom:110};
  const selected=context.YogiSubjectSelection.capture([privateElement,element,element],rect,location.href,describe);
  top=40;
  assert.equal(selected.read().length,1);
  assert.deepEqual(clips.at(-1),{left:20,right:180,top:45,bottom:70});
  name='다른 내용';
  assert.equal(selected.read().length,0);
  name='대기 중인 주문'; location.href+='?new';
  assert.equal(selected.read().length,0);
  location.href='https://example.test/read'; element.isConnected=false;
  assert.equal(selected.read().length,0);
});

test('the expanded panel uncovers the same link before each read, but an actual page overlay still blocks it',()=>{
  const location={href:'https://example.test/'};
  const context=vm.createContext({location}); vm.runInContext(source,context);
  const {capture,panelPlacement}=context.YogiSubjectSelection;
  const target={left:1081,right:1268,top:97,bottom:147,width:187,height:50};
  const el={isConnected:true,getBoundingClientRect:()=>target};
  let panel={left:856,right:1262,top:550,bottom:882,width:406,height:332};
  let siteOverlay=false, moves=0;
  const describe=()=>!siteOverlay && !(panel.left<target.right && panel.right>target.left &&
    panel.top<target.bottom && panel.bottom>target.top) ? {name:'RFC',role:'link',context:'Main'} : null;
  const subject=capture([el],target,location.href,describe,regions=>{
    const placement=panelPlacement(panel,regions,1280,900,18);
    if (!placement) return;
    moves++;
    const left=placement.right ? 1280-18-panel.width : 18;
    const top=placement.bottom ? 900-18-placement.maxHeight : 18;
    panel={left,top,right:left+panel.width,bottom:top+placement.maxHeight,width:panel.width,height:placement.maxHeight};
  });
  assert.equal(subject.read().length,1);
  assert.equal(moves,0);
  panel.top=64; panel.height=818; // Chat grew as the first response arrived.
  assert.equal(subject.read()[0].element,el);
  assert.equal(moves,1);
  assert.equal(subject.read()[0].element,el);
  assert.equal(moves,1);
  siteOverlay=true;
  assert.equal(subject.read().length,0);
});

test('a rotating selection keeps only public text for explanation and requires an unambiguous live link for action',()=>{
  const location={href:'https://example.test/news'};
  const ctx=vm.createContext({location}); vm.runInContext(source,ctx);
  const anchors=[], tree={querySelectorAll:()=>anchors};
  const story=href=>({tagName:'A',href,isConnected:true,visible:true,getRootNode:()=>tree});
  const original=story('https://example.test/story'), other=story('https://example.test/different');
  anchors.push(original,other);
  const describe=el=>el.visible && {name:'기사 읽기',role:'link',context:'대학 뉴스',control:true};
  const selected=ctx.YogiSubjectSelection.capture([original],null,location.href,describe);
  original.visible=false;
  assert.equal(selected.read().length,0);
  assert.deepEqual(Object.keys(selected.excerpt()[0]).sort(),['context','name','role']);
  const a=story(original.href), b=story(original.href); anchors.push(a,b);
  assert.equal(selected.read().length,0);
  b.visible=false;
  assert.equal(selected.read()[0].element,a);
  a.href=other.href;
  assert.equal(selected.read().length,0);
  location.href+='/new';
  assert.equal(selected.excerpt().length,0);
});

test('a narrow screen can keep a shortened chat and a selected button visible together',()=>{
  const ctx=vm.createContext({}); vm.runInContext(source,ctx);
  const box={left:10,right:380,top:20,bottom:780,width:370,height:760};
  const button={left:150,right:250,top:340,bottom:380};
  const pos=ctx.YogiSubjectSelection.panelPlacement(box,[button],390,800,10);
  assert.equal(pos.bottom,true);
  assert.equal(pos.maxHeight,405);
});

test('a title card can reflow without losing its live control, but every originally selected control must still match',()=>{
  const location={href:'https://example.test/news'}, ctx=vm.createContext({location});
  vm.runInContext(source,ctx);
  const button={isConnected:true}, caption={isConnected:true}, other={isConnected:true};
  const describe=el=>el.hidden ? null : {control:el!==caption,name:el===caption?'뉴스':'자세히',context:'공개 기사',role:el===caption?'text':'button'};
  const capture=elements=>ctx.YogiSubjectSelection.capture(elements,null,location.href,describe);
  const one=capture([button,caption]), two=capture([button,caption,other]);
  caption.hidden=true;
  assert.equal(one.read().length,0);
  assert.equal(one.read(true)[0].element,button);
  assert.equal(two.read(true).length,2);
  other.hidden=true;
  assert.equal(two.read(true).length,0);
});
