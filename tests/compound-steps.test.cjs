const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const script = name => readFileSync(path.resolve(__dirname,'../extension',name+'.js'),'utf8');
const companion = script('companion');
const bundle = script('background').match(/^const files = (\[[\s\S]*?\]);/m);
assert.ok(bundle,'the worker must declare its content-script injection bundle');
const files = vm.runInNewContext(bundle[1]);
function setup() {
  const ctx = vm.createContext({location:new URL('https://page.test/'),URL,
    chrome:{runtime:{onMessage:{hasListeners:()=>false,addListener(){}}}}});
  for (const file of files) {
    let source = script(path.basename(file,'.js'));
    // Expose private functions only after the real bundle has passed its startup checks.
    if (file === 'companion.js') source = source.replace('globalThis.__yogiLoaded = true;',
      'globalThis.plan = {splitSteps, requestsClick, requestsDestination, compact, outsideQuotes}; globalThis.__yogiLoaded = true;');
    vm.runInContext(source,ctx,{filename:file});
  }
  assert.ok(ctx.plan,'the production bundle must initialize the compound step planner');
  return ctx;
}

test('Korean click, disclosure and existing-tab sequences preserve the literal second instruction',()=>{
  const ctx=setup();
  for(const [before,first,next] of [
    ['도움말 열고 검색창에 ‘주간 계획’ 입력해줘','도움말 열어줘','검색창에 ‘주간 계획’ 입력해줘'],
    ['도움말을 펼친 다음 검색창에 “회의 목록”을 입력해줘','도움말을 펼쳐줘','검색창에 “회의 목록”을 입력해줘'],
    ['설정을 누른 뒤 원래 탭에서 검색칸을 찾아줘','설정을 눌러줘','원래 탭에서 검색칸을 찾아줘'],
    ['🟣 자료 탭으로 이동하고 검색칸에 “달력”을 적어줘','🟣 자료 탭으로 이동해줘','검색칸에 “달력”을 적어줘'],
  ]){
    const got=ctx.plan.splitSteps(before);assert.equal(got.first,first);assert.equal(got.next,next);
  }
});

test('literal words, explanations, negation and a third operation do not authorize clicks',()=>{
  const ctx=setup(),p=ctx.plan;
  for(const q of ['검색창에 “도움말 열고 다음으로” 입력해줘','검색창에 다른 탭 열고 설정 누르기라고 입력해줘',
    '도움말을 열고 검색창에 어떻게 입력해야 해?', '도움말을 열고 검색창에 입력하는 위치만 알려줘',
    '도움말 열지 말고 검색창에 “주간 계획”을 입력해줘']){
    assert.equal(p.splitSteps(q).next,'');assert.equal(p.requestsClick(q),false);
  }
  assert.equal(p.splitSteps('검색칸에 다른 탭 열고 설정 누르기 입력해줘').ambiguousText,true);
  assert.equal(p.splitSteps('도움말 열고 메뉴 펼치고 검색창에 “abc” 입력해줘').tooMany,true);
  assert.equal(p.requestsDestination('검색창에 “다른 탭 열어줘” 입력해줘'),false);
});

function watchFixture() {
  const ctx=setup(), marks=[], state={expanded:false,visible:false,search:false,queued:null};
  const group={isConnected:true,matches:()=>false,checkVisibility:()=>state.visible,innerText:'',getBoundingClientRect:()=>({width:100,height:50})};
  const el={isConnected:true,getRootNode:()=>({getElementById:()=>group}),matches:()=>false,
    getAttribute:k=> k==='aria-expanded'?String(state.expanded):null,hasAttribute:k=>k==='aria-expanded',
    addEventListener:(_name,cb)=>{state.clicked=cb;},removeEventListener(){}};
  Object.assign(ctx,{uiText:ctx.YogiI18n.message, el, group, marks, state, MutationObserver:class {constructor(cb){state.observe=cb;}observe(){}disconnect(){}},
    requestAnimationFrame:fn=>{state.queued=fn;},document:{hidden:false},typing:{...ctx.YogiTyping,
    candidates:()=>state.search?[{element:{matches:()=>true}}]:[],name:()=> '검색'},...ctx.plan});
  // Keep the production proof/advance code intact. The second submit is an observation point.
  const guards=companion.slice(companion.indexOf('    function changed()'),companion.indexOf('    function watchNewControls('));
  vm.runInContext(`let target={el}, flow={first:'도움말 열어줘',next:'검색창에 ‘주간 계획’ 입력해줘',keepHere:false,modelRevision:1};
    let verify,stopWatchingClick,closed=false,modelRevision=1;const once={},question={};const status=()=>{};
    function submit(next,localOnly){marks.push({next,localOnly,text:typing.literalRequest(next)?.text});target=null;}
    ${guards}
    watchClick(el);`,ctx);
  return {ctx,marks,state,el};
}
test('confirmation waits for both disclosure visibility and the requested search field',()=>{
  const {el,state,marks}=watchFixture();
  state.clicked({isTrusted:false});assert.equal(state.queued,null);
  state.clicked({isTrusted:true});state.queued();assert.equal(marks.length,0);
  state.expanded=true;state.observe();assert.equal(marks.length,0);
  state.visible=true;state.observe();assert.equal(marks.length,0);
  state.search=true;state.observe();
  assert.deepEqual(structuredClone(marks),[{next:'검색창에 ‘주간 계획’ 입력해줘',localOnly:true,text:'주간 계획'}]);
  assert.equal(el.isConnected,true);
});
test('unrelated DOM edits, removed targets, or an interrupted request never start the next step',()=>{
  for(const cause of ['unrelated','removed','cancel','model']){
    const {ctx,state,marks,el}=watchFixture();state.clicked({isTrusted:true});
    if(cause!=='unrelated'){state.expanded=state.visible=state.search=true;}
    if(cause==='removed')el.isConnected=false;
    if(cause==='cancel')vm.runInContext('flow.interrupted=true;',ctx);
    if(cause==='model')vm.runInContext('modelRevision=2;',ctx);
    ctx.group.innerText='현재 시간';state.observe();assert.equal(marks.length,0,cause);
  }
});
