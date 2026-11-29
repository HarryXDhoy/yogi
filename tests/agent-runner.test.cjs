const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const {webcrypto} = require('node:crypto');
const source = fs.readFileSync(path.join(__dirname,'../extension/agent-runner.js'),'utf8');
function harness(choose, change = true) {
  const ctx = vm.createContext({crypto:webcrypto,URL,TextEncoder,AbortController,setTimeout,clearTimeout,location:{origin:'',pathname:''}});
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../extension/destinations.js'),'utf8'),ctx);
  vm.runInContext(source,ctx);
  let count=0, calls=0, value=false;
  const element={}, callsSeen=[], records=[];
  const row = () => ({id:String(count),name:'Control',role:'button',actions:['click'],state:value?'checked':'unchecked'});
  const observation = () => value?'Selection is active':'Selection is inactive';
  const page = {
    observe() {count++;return {evidence:[observation()],candidates:[row()]};},
    resolve(id) {return id===String(count)?{element}:null;},
    key(){return 'same-control';},
    execute() {calls++; if(change) value=true;return {ok:change,changed:change,evidence:change?[observation()]:[]};},
  };
  const controller = new AbortController();
  const opts={goal:'test',runId:'test',signal:controller.signal,page,current:()=>true,
    point:async()=>{},authorize:async()=>true,arm:async()=>{},disarm:async()=>{},control:(_,go)=>go(),
    update:u=>{if(u.history) records.push(u.history);},
    decide:async p=>{callsSeen.push(p);return {observationId:p.observationId,value:'',guide:'result',reason:'why',...choose(p,callsSeen.length)};},
  };
  return {ctx,run:(extra={})=>ctx.YogiAgentRunner.run({...opts,...extra}),ops:()=>calls,controller,callsSeen,records,page};
}
test('reobserves the actual result before accepting a completed objective',async()=>{
  const h=harness((p,n)=>n===1?{action:'click',targetId:p.candidates[0].id}:{action:'done',value:p.observation[0]});
  const r=await h.run();
  assert.equal(r.status,'done');assert.equal(r.evidence,'Selection is active');assert.equal(h.ops(),1);
  assert.notEqual(h.callsSeen[0].observationId,h.callsSeen[1].observationId);
  assert.match(h.callsSeen[1].history[0],/Selection is active/);
});
test('replans after a no-op and never clicks a renamed snapshot ID for the same unchanged action',async()=>{
  const h=harness(p=>p.candidates.length ? {action:'click',targetId:p.candidates[0].id}
    : {action:'blocked',reason:'다른 대상이 없어요.'},false);
  assert.equal((await h.run()).status,'blocked');assert.equal(h.ops(),1);
  assert.match(h.callsSeen[1].history[0],/미확인/);
  assert.equal(h.callsSeen[1].candidates.length,0);
});

test('after a failed click the model can choose another control, and a changed screen can offer the old control again',async()=>{
  const h=harness((p,n)=>{
    if(n===2) assert.deepEqual([...p.candidates.map(c=>c.name)],['Options']);
    if(n===3) assert.ok(p.candidates.some(c=>c.name==='Next'));
    return n<4 ? {action:'click',targetId:p.candidates.find(c=>c.name===(n===2?'Options':'Next')).id}
      : {action:'done',value:'Review ready'};
  });
  let stage=0; const target={element:{}};
  h.page.key=id=>id;
  h.page.observe=()=>({evidence:[['Nothing selected','Option selected','Review ready'][stage]],
    candidates:['Next','Options'].map(name=>({id:name,name,role:'button',actions:['click']}))});
  h.page.resolve=()=>target;
  h.page.execute=({id})=>{
    if(id==='Next' && stage===0) return {ok:false,changed:false};
    stage++;return {ok:true,changed:true};
  };
  assert.equal((await h.run()).status,'done');
});
test('long tasks can use the last action and get a separate read-only completion observation',async()=>{
  const h=harness(p=>p.candidates.length ? {action:'click',targetId:p.candidates[0].id} :
    {action:'done',value:'Selection is active'});
  const result=await h.run({step:h.ctx.YogiAgentRunner.maxSteps-1});
  assert.equal(result.status,'done');assert.equal(h.ops(),1);
  assert.equal(h.callsSeen[1].candidates.length,0);
});
test('completion claims without a verifiable on-screen quote exhaust the recovery budget',async()=>{
  const h=harness(()=>({action:'done',value:'made-up result'}));
  assert.equal((await h.run()).status,'blocked');assert.equal(h.ops(),0);
});
test('cancellation during model inference prevents a late action',async()=>{
  const h=harness(p=>{h.controller.abort();return {action:'click',targetId:p.candidates[0].id};});
  await assert.rejects(h.run(),{name:'AbortError'});assert.equal(h.ops(),0);
});
test('navigation handoff retains the pending checkpoint until the destination can acknowledge it',async()=>{
  const h=harness(p=>({action:'click',targetId:p.candidates[0].id}));
  const el={}; h.page.resolve=()=>({element:el,navigation:{url:'url',newTab:true}});
  h.page.execute=async()=>({ok:true,changed:false,navigationPending:true});
  let armed=0,disarmed=0;
  const result=await h.run({arm:async()=>armed++,disarm:async()=>disarmed++,waitForNavigation:async()=>'handoff'});
  assert.equal(result.status,'handoff');assert.equal(armed,1);assert.equal(disarmed,0);
});
test('automatic mode completes two distinct actions from one goal even after the model tries to hand the first one to the user',async()=>{
  const h=harness((p,n)=>{
    assert.ok(p.candidates.every(c=>!c.actions.includes('focus')));
    if(n===1) return {action:'focus',targetId:p.candidates[0].id};
    if(n<=3) return {action:'click',targetId:p.candidates[0].id};
    return {action:'done',value:'Result visible'};
  });
  let actions=0;
  const selected={element:{}};
  h.page.observe=()=>({evidence:[['Start','Next control visible','Result visible'][actions]],candidates:[{id:'target'+actions,
    name:'Widget '+actions,role:'button',actions:['click']}]});
  h.page.key=id=>id;
  h.page.resolve=()=>selected;
  h.page.execute=async()=>{actions++;return {ok:true,changed:true,evidence:['View '+actions]};};
  const output=await h.run();
  assert.equal(output.status,'done');assert.equal(actions,2);assert.equal(h.callsSeen.length,4);
});
test('guidance waits for the user, reobserves and completes without invoking approval or execution',async()=>{
  const h=harness((p,n)=>{
    assert.equal(p.actor,'user');
    if(n===1) return {action:'click',targetId:p.candidates[0].id};
    assert.match(p.history[0],/사용자 click/);
    return {action:'done',value:p.observation[0]};
  });
  let acted=false, release;
  h.page.observe=()=>({evidence:[acted?'Selection is active':'Selection is inactive'],candidates:[{
    id:'control',name:'Control',role:'button',actions:['click']}]});
  h.page.resolve=()=>({element:{}});
  h.page.waitForUser=()=>new Promise(resolve=>{release=()=>{acted=true;resolve({ok:true,changed:true,evidence:['checked=true']});};});
  const running=h.run({guideOnly:true,authorize:()=>assert.fail(),control:()=>assert.fail()});
  await new Promise(r=>setImmediate(r));
  assert.equal(h.callsSeen.length,1);release();
  assert.equal((await running).status,'done');assert.equal(h.ops(),0);
});

test('guidance commits the focused field when the requested replacement already matches',async()=>{
  let committed=false;
  const h=harness(p=>committed ? {action:'done',value:'Updated total'} :
    {action:'replace',targetId:'first',value:'4'});
  h.page.observe=()=>({evidence:[committed?'Updated total':'Previous total'],
    candidates:['first','last'].map(id=>({id,name:id,role:'textbox',actions:['replace']}))});
  h.page.resolve=id=>({element:{id}});
  h.page.guidedReplacement=(id,value)=>{
    assert.equal(id,'first');assert.equal(value,'4');return {focusId:'last'};
  };
  h.page.waitForUser=async(id,move)=>{
    assert.equal(id,'last');assert.equal(move.value,'Tab');assert.equal(move.commitEdit,true);
    committed=true;return {ok:true,changed:true,evidence:['Focus changed']};
  };
  const result=await h.run({guideOnly:true,control:()=>assert.fail()});
  assert.equal(result.status,'done');assert.equal(h.ops(),0);
});

test('both automatic modes complete a series of edits without invoking the approval dialog',async()=>{
  for(const mode of ['auto','browser']) {
    const h=harness(()=>{}), existing={value:'기존 문장'}, draft={value:''};
    const calls=[], sent=[];
    let phase=0, selected;
    const goal='기존 문장 뒤에 한 줄을 추가하고 새 초안을 작성한 다음 초안의 문장을 고쳐줘';
    const moves=[['type',' 추가'],['type','초안'],['replace','수정된 초안']];
    h.page.observe=()=>{
      const el=phase ? draft : existing;
      selected={element:el,existing:!!el.value};
      return {evidence:[phase===moves.length?'초안 수정 확인':'작성 중 '+phase],candidates:[{
        id:'form',name:'문장',role:'textbox',actions:['type','replace'],state:el.value?'내용 있음':'비어 있음',
        rawValue:el.value}],viewportMap:{localOnly:'geometry'}};
    };
    h.page.resolve=()=>selected;
    h.page.canType=(id,actual,task)=>{assert.equal(actual,mode);assert.equal(task,goal);return true;};
    h.page.canReplace=()=>mode==='browser' && selected.existing || phase===2;
    h.page.execute=(move,opts)=>{
      assert.equal(opts.mode,mode);assert.equal(opts.question,goal);
      const el=selected.element;
      if(move.action==='type')el.value+=move.value;
      else el.value=move.value;
      calls.push(move.action);phase++;
      return {ok:true,changed:true,evidence:['편집 확인 '+phase]};
    };
    const result=await h.run({mode,goal,authorize:()=>assert.fail('automatic mode must not open an approval prompt'),
      decide:(payload,visual)=>{
        assert.equal(visual.localOnly,'geometry');
        assert(!JSON.stringify(payload).includes('geometry'));
        assert(!Object.hasOwn(payload.candidates[0],'rawValue'));
        const row=payload.candidates[0];
        if(!phase)assert.equal(row.actions.includes('replace'),mode==='browser');
        if(phase===2)assert.ok(row.actions.includes('replace'));
        sent.push(payload.observationId);
        const [action,value]=moves[phase] || ['done','초안 수정 확인'];
        return {observationId:payload.observationId,targetId:row.id,action,value,guide:'수정',reason:'입력을 확인'};
      }});
    assert.equal(result.status,'done');assert.equal(existing.value,'기존 문장 추가');assert.equal(draft.value,'수정된 초안');
    assert.deepEqual(calls,['type','type','replace']);assert.equal(new Set(sent).size,4);
  }
});

test('ask mode waits for real approval and draft eligibility is checked again after a control warning',async()=>{
  const h=harness(p=>({action:'replace',value:'새 내용',targetId:p.candidates[0].id}));
  h.page.observe=()=>({evidence:['변경 전'],candidates:[{id:'field',role:'textbox',name:'내용',actions:['replace']}]});
  h.page.resolve=()=>({element:{}});
  h.page.canReplace=()=>true;
  let approved=0;
  assert.equal((await h.run({mode:'ask',authorize:async()=>{approved++;return false;}})).status,'blocked');
  assert.equal(approved,1);assert.equal(h.ops(),0);
  const g=harness((p,n)=>n===1?{action:'replace',value:'문구',targetId:'field'}:{action:'blocked',reason:'승인 필요'});
  const el={}; let owned=true;
  g.page.observe=h.page.observe; g.page.resolve=()=>({element:el});g.page.canReplace=()=>owned;
  await g.run({mode:'auto',control:async(_,execute)=>{owned=false;return execute();}});
  assert.equal(g.ops(),0);
});

test('blocked transient observations wait for screen change, never repeat an unchanged or manual block',async()=>{
  for(const kind of ['changed','unchanged','manual']) {
    let frames=0, calls=0;
    const h=harness(()=>{});
    h.page.observe=()=>({evidence:[++frames>=3 && kind==='changed'?'화면 준비 완료':'화면 대기'],candidates:[]});
    const result=await h.run({mode:'auto',decide:async p=>{
      calls++;
      if(p.observation[0]==='화면 준비 완료')return {observationId:p.observationId,action:'done',value:'화면 준비 완료',guide:'확인',reason:'표시됨'};
      return {observationId:p.observationId,action:'blocked',value:'',guide:'',
        reason:kind==='manual'?'로그인과 본인 인증이 필요합니다.':'결과가 아직 로딩 중입니다.'};
    }});
    assert.equal(result.status,kind==='changed'?'done':'blocked');
    assert.equal(calls,kind==='changed'?2:1);
    if(kind==='manual')assert.equal(frames,1);
  }
});

test('press navigation uses the issued key and saves the verified destination and action in the checkpoint',async()=>{
  const h=harness(p=>({action:'press',value:'Enter',targetId:p.candidates[0].id}));
  const el={};let checkpoint;
  h.page.observe=()=>({evidence:['대기'],candidates:[{id:'query',role:'searchbox',name:'검색',actions:['press'],keys:['Enter']}]});
  h.page.resolve=()=>({element:el});h.page.navigation=(id,action,key)=>action==='press'&&key==='Enter'?{url:'destination',newTab:false}:null;
  h.page.execute=async()=>({navigationPending:true});
  const res=await h.run({mode:'auto',arm:async cp=>{checkpoint=cp;},waitForNavigation:async()=>'handoff'});
  assert.equal(res.status,'handoff');assert.equal(checkpoint.keyboardKey,'Enter');
  assert.equal(checkpoint.expectedURL,'destination');assert.equal(checkpoint.history.at(-1).action,'press');
});

test('verified links opening a new tab are handed to the worker once, with no duplicate page click',async()=>{
  const h=harness(p=>({action:'click',targetId:p.candidates[0].id}));
  const el={tagName:'A'};const nav={url:'destination',newTab:true};let opens=0;
  h.page.resolve=()=>({element:el,navigation:nav});
  const output=await h.run({mode:'auto',arm:()=>assert.fail('double handoff'),disarm:()=>assert.fail('committed transfer'),
    follow:async cp=>{opens++;assert.equal(cp.newTab,true);assert.equal(cp.history.at(-1).action,'click');return {opened:true};}});
  assert.equal(output.status,'handoff');assert.equal(opens,1);assert.equal(h.ops(),0);
});

test('a resumed run that already carries 32 history rows can still arm its next navigation',async()=>{
  const h=harness(p=>({action:'press',value:'Enter',targetId:p.candidates[0].id}));
  const el={};let checkpoint;
  h.page.observe=()=>({evidence:['대기'],candidates:[{id:'query',role:'searchbox',name:'검색',actions:['press'],keys:['Enter']}]});
  h.page.resolve=()=>({element:el});h.page.navigation=(id,action,key)=>action==='press'&&key==='Enter'?{url:'destination',newTab:false}:null;
  h.page.execute=async()=>({navigationPending:true});
  const history=Array.from({length:32},(_,i)=>({action:'click',target:'이전 단계 '+i,result:'확인',key:''}));
  const res=await h.run({mode:'auto',history,arm:async cp=>{checkpoint=cp;},waitForNavigation:async()=>'handoff'});
  assert.equal(res.status,'handoff');
  // agent-session's checkpoint() rejects more than 32 rows.
  assert.equal(checkpoint.history.length,32);assert.equal(checkpoint.history.at(-1).action,'press');
});

test('only an observable current document error is reported, with HTTP and visible-page evidence distinguished',async()=>{
  const href='https://status.example/not-found';
  const ctx=vm.createContext({location:{href},performance:{getEntriesByType:()=>[{name:href,responseStatus:404}]},
    document:{visibilityState:'visible'}});
  vm.runInContext(source,ctx);
  const runner=ctx.YogiAgentRunner;
  assert.equal(runner.documentError().source,'response');
  const blocked=await runner.run({goal:'도움말 찾아줘',runId:'x',page:{observe:()=>assert.fail()},decide:()=>assert.fail()});
  assert.equal(blocked.status,'blocked');assert.match(blocked.message,/HTTP 404/);
  ctx.location.href=href+'/another-route';assert.equal(runner.documentError(),null);
  ctx.document.title='404 Not Found';
  const heading={innerText:'404 Not Found',checkVisibility:()=>true};
  ctx.document.body={childElementCount:1,innerText:'404 Not Found',checkVisibility:()=>true,
    querySelector:q=>q==='h1,pre'?heading:null};
  assert.deepEqual({...runner.documentError()},{code:404,source:'page'});
  assert.doesNotMatch(runner.errorMessage(runner.documentError()),/HTTP/);
  ctx.document.title='HTTP 상태 코드 설명';heading.innerText='What does 404 Not Found mean?';
  assert.equal(runner.documentError(),null);
  ctx.document.visibilityState='hidden';assert.equal(runner.documentError(),null);
});

test('a verified SPA navigation survives the frame after disarm, reobserves the destination and preserves the goal and click receipt',async()=>{
  const start=new URL('https://view.example/'),to=new URL('/genres/',start);
  const h=harness((p,n)=>{
    assert.equal(p.goal,'find a listed item');
    if(n===1 || n===2)return {action:'click',targetId:p.candidates[0].id};
    return {action:'done',value:'Reggae list'};
  });
  h.ctx.location=start;
  const route=h.ctx.YogiAgentRunner.documentRoute(start.href),node={tagName:'A'};
  const nav={url:to.href,newTab:false};
  let count=0,clicks=0,disarmed=0;
  h.page.observe=()=>({evidence:[h.ctx.location.href===to.href?'Reggae list':'Discover'],candidates:[
    {id:'a'+(++count),name:'Browse',role:'link',state:'',actions:['click']} ]});
  h.page.resolve=()=>({element:node,navigation:nav});
  h.page.execute=()=>{clicks++;h.ctx.location=to;return {ok:true,changed:false,navigationPending:true};};
  const result=await h.run({goal:'find a listed item',
    current:()=>route.accepts(h.ctx.location.href),
    control:async(_action,go,issued)=>{route.allow(issued);return go();},
    waitForNavigation:async issued=>{
      assert.equal(issued.url,h.ctx.location.href);assert.ok(route.accepts(h.ctx.location.href));
      return 'same-document';
    },
    disarm:async()=>{route.disarm();disarmed++;assert.ok(route.accepts(h.ctx.location.href));},
  });
  assert.equal(result.status,'done');assert.equal(clicks,1);assert.equal(disarmed,1);
  assert.match(h.callsSeen[1].history[0],/화면 변화 확인/);
  assert.match(h.callsSeen[2].history.at(-1),/이미 이 링크의 목적지/);
  assert.deepEqual([...h.callsSeen[1].observation],['Reggae list']);
});
test('same-document permission is single-use, exact, tied to the current origin and cleared on cancellation',()=>{
  const h=harness(()=>{}),route=h.ctx.YogiAgentRunner.documentRoute('https://site.example/start');
  const nav={url:'https://site.example/browse?q=one#top'};
  for(const next of ['https://site.example/other','https://site.example/browse?q=two#top','https://other.example/browse?q=one#top'])
    {route.allow(nav);assert.equal(route.accepts(next),false);route.disarm();}
  assert.equal(route.accepts(nav.url),false);
  for(const invalid of [{url:'https://elsewhere.example/path'},{url:'https://name@site.example/private'},{...nav,newTab:true}]) {
    route.allow(invalid);assert.equal(route.accepts(invalid.url),false);
  }
  route.allow(nav);assert.equal(route.accepts(nav.url),true);
  route.disarm();assert.equal(route.accepts(nav.url),true);
  assert.equal(route.accepts('https://site.example/start'),false);
});

test('a live scripted button can replace its view and continue the original goal after its href-less click',async()=>{
  const start='https://view.example/search', found='https://view.example/results?page=2';
  const h=harness((p,n)=>n===1 ? {action:'click',targetId:'next'} : {action:'done',value:'Result 21'});
  h.ctx.location=new URL(start); h.ctx.YogiPageAgent={publicNavigationURL:url=>url};
  const route=h.ctx.YogiAgentRunner.documentRoute(start), element={tagName:'BUTTON'};
  const source=()=>h.ctx.location.href===start;
  h.page.observe=()=>({evidence:[source()?'Result 1':'Result 21'],candidates:source()?[{id:'next',name:'Next',role:'button',actions:['click']}]:[]});
  h.page.resolve=()=>({element});h.page.canArmClick=id=>id==='next' && source();
  let armed=false, disarmed=false;
  h.page.execute=(_action,opts)=>{
    assert.equal(armed,true);assert.equal(opts.navigation,undefined);
    h.ctx.location=new URL(found);return {ok:false,changed:false,reason:'old document view was replaced'};
  };
  const r=await h.run({current:()=>route.accepts(h.ctx.location.href),expectRoute:nav=>route.allow(nav),
    arm:async cp=>{
      assert.equal(cp.expectedURL,start);assert.equal(cp.sameOriginClick,true);assert.equal(cp.clickTargetId,'next');
      assert.equal(cp.allowPageTab,false);assert.equal(cp.newTab,false);assert.equal(cp.history.at(-1).target,'Next');armed=true;
    },
    waitForNavigation:async nav=>{assert.ok(nav.sameOriginClick && route.accepts(found));return 'same-document';},
    disarm:async()=>{route.disarm();disarmed=true;}
  });
  assert.equal(r.status,'done');assert.equal(disarmed,true);
  assert.match(h.callsSeen[1].history[0],/같은 사이트의 새 화면/);
  assert.equal(route.accepts(found),true);assert.equal(route.accepts(start),false);
});

test('a scripted navigation ticket never authorizes another origin, protected route or second route',()=>{
  const h=harness(()=>{}), start='https://view.example/search', next='https://view.example/results';
  h.ctx.YogiPageAgent={publicNavigationURL:url=>url.includes('/login')?'':url};
  const route=h.ctx.YogiAgentRunner.documentRoute(start); route.allow({url:start,sameOriginClick:true});
  assert.equal(route.accepts('https://other.example/results'),false);
  assert.equal(route.accepts('https://view.example/login'),false);
  assert.equal(route.accepts(next),true);assert.equal(route.accepts(next+'/other'),false);
});

test('the planner can open a normal link in a separate tab and carry the source evidence without clicking it',async()=>{
  const h=harness(p=>({action:'open_tab',targetId:p.candidates[0].id}));
  const link={tagName:'A'}, url='https://example.org/article';
  h.page.observe=()=>({evidence:['접수 마감 5월 8일'],candidates:[{id:'article',name:'안내문',role:'link',actions:['click','open_tab']}]});
  h.page.resolve=()=>({element:link});
  h.page.navigation=(_,action)=>({url,newTab:action==='open_tab'});
  let request;
  const result=await h.run({follow:async data=>{request=data;return {opened:true};}});
  assert.equal(result.status,'handoff');
  assert.equal(request.openInNewTab,true);
  assert.equal(request.expectedURL,url);
  assert.equal(request.runId,'test');
  assert.match(request.history.at(-1).result,/마감 5월 8일/);
  assert.equal(h.ops(),0);
  assert.equal(JSON.stringify(h.callsSeen[0].candidates).includes(url),false);
});

test('browser candidates carry a single goal across a search and a return without exposing navigation arguments',async()=>{
  for (const action of ['open_tab','return_tab']) {
    const h=harness(p=>({action,targetId:p.candidates.find(c=>c.actions.includes(action)).id}));
    h.ctx.location.href='https://example.org/current';
    let target;
    const save=async data=>{target=data;return {opened:true};};
    const result=await h.run({tabDestinations:[{url:'https://www.google.com/',name:'웹 검색 시작',searchHome:true}],
      returnTab:{name:'원래 탭 · example.org'},openDestination:save,returnDestination:save});
    assert.equal(result.status,'handoff');
    assert.equal(target.runId,'test');
    assert.equal(target.goal,'test');
    assert.equal(target.step,1);
    assert.equal(target.history.at(-1).action,action);
    assert.equal(target.expectedURL,action==='open_tab'?'https://www.google.com/':undefined);
    assert.equal(target.searchHome,action==='open_tab'?true:undefined);
    assert.ok(!Object.hasOwn(target,'tabId'));
  }
});

test('guide-only, current-tab-only, denied, and last-step runs do not start a new tab',async()=>{
  for (const opt of [{mode:'guide'},{allowNewTabs:false},{mode:'ask'},{step:32}]) {
    const h=harness(p=>{
      const choice=p.candidates.find(c=>c.role==='browser');
      if (opt.mode!=='ask') assert.equal(choice,undefined);
      return choice ? {action:'open_tab',targetId:choice.id} : {action:'done',value:p.observation[0]};
    });
    const r=await h.run({...opt,tabDestinations:[{url:'https://example.org/other',name:'요청한 주소'}],
      authorize:async()=>false,openDestination:()=>assert.fail('unexpected navigation')});
    assert.equal(r.status,opt.mode==='ask'?'blocked':'done');
  }
});

test('returning lookup results are attributed to the visited tab and cannot verify later edits',async()=>{
  const reference={source:'github.com',evidence:['Open (0)']};
  const line='다녀온 탭 github.com · Open (0)';
  const lookup=harness(p=>{assert.ok(p.observation.includes(line));return {action:'done',value:line};});
  assert.equal((await lookup.run({reference})).evidence,line);
  const editing=harness((p,n)=>{
    if(n===1) return {action:'click',targetId:p.candidates[0].id};
    assert.ok(!p.observation.includes(line));
    return {action:'done',value:'Open (0)'};
  });
  assert.equal((await editing.run({reference})).status,'blocked');
});

test('handoffs do not copy contact details or private-looking credentials into the next tab',async()=>{
  const h=harness(p=>({action:'return_tab',targetId:p.candidates.find(c=>c.actions.includes('return_tab')).id}));
  h.page.observe=()=>({evidence:['person@example.org','비밀번호 입력','Open (0)'],candidates:[]});
  let ticket;
  await h.run({returnTab:{name:'원래 탭'},returnDestination:async data=>{ticket=data;return {opened:true};}});
  assert.deepEqual([...ticket.referenceEvidence],['Open (0)']);
  assert.match(ticket.history.at(-1).result,/Open \(0\)/);
  assert.doesNotMatch(JSON.stringify(ticket),/person@example|비밀번호/);
});
