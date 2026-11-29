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
