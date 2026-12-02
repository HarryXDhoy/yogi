const test=require('node:test');
const assert=require('node:assert/strict');
const load=()=>import('../supabase/functions/yogi-api/computer.mjs');
const ctx={secret:'a-test-secret',user:'qa-a',task:'task-a',goal:'Draw a shape',turn:1};
const payload={goal:ctx.goal,language:'en',history:[],observation:['Drawing surface']};
const call={id:'cu_123',type:'computer_call',call_id:'call_123',status:'completed',pending_safety_checks:[],actions:[{type:'drag',path:[{x:4,y:5},{x:50,y:50}]}]};
test('computer turns use the native Responses tool and bind the follow-up screenshot to the issued call',async()=>{
  const {computerInput,computerResult}=await load();
  const ask=part=>computerInput({...ctx,payload,part,image:'test-image'});
  const first=await ask({});
  assert.deepEqual(first.request.tools,[{type:'computer'}]);
  assert.equal(first.request.input[0].content[1].type,'input_image');
  const answer=await computerResult({status:'completed',output:[call]},ctx);
  assert.equal(answer.status,'actions');
  const next=await ask({ticket:answer.ticket});
  assert.equal(next.turn,2);
  assert.deepEqual(next.request.input.at(-1),{type:'computer_call_output',call_id:'call_123',output:{type:'computer_screenshot',image_url:'test-image'}});
  for(const overrides of [{user:'someone-else'},{task:'new-task'},{payload:{...payload,goal:'different'}}])
    await assert.rejects(computerInput({...ctx,payload,...overrides,part:{ticket:answer.ticket},image:'x'}),e=>e.code==='invalid');
  const changed=answer.ticket.replace(/^./,c=>c==='a'?'b':'a');
  await assert.rejects(ask({ticket:changed}));
});
test('native safety checks, unsupported actions, and partial output never become pointer input',async()=>{
  const {computerResult}=await load();
  const result=patch=>computerResult({status:'completed',output:[{...call,...patch}]},ctx);
  assert.equal((await result({actions:[{type:'click',x:4,y:5,keys:null}]})).status,'actions');
  await assert.rejects(result({pending_safety_checks:{unexpected:true}}));
  assert.equal((await result({pending_safety_checks:[{id:'s'}]})).status,'blocked');
  for(const action of [{type:'keypress',keys:['CTRL','L']},{type:'drag',path:[{x:-1,y:2},{x:3,y:2}]},{type:'click',x:4,y:5,button:'right'}])
    assert.equal((await result({actions:[action]})).status,'handoff');
  await assert.rejects(computerResult({status:'incomplete',output:[call]},ctx));
});

test('visual control cannot finish a task from commentary alone',async()=>{
  const {computerResult}=await load();
  const message={type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify({status:'done',message:'Shape drawn'})}]};
  const reply=output=>computerResult({status:'completed',output},ctx);
  await assert.rejects(reply([{...message,phase:'commentary'}]),err=>err.code==='invalid');
  const result=await reply([{...message,phase:'commentary'},{...message,phase:'final_answer'}]);
  assert.equal(result.status,'done');
});

// A page with one slider, for the code that decides whether the pointer is needed.
function pointerPage({reply,language='ko',decide,prepare=()=>({ok:true}),input=()=>({ok:true})}) {
  const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
  const run=name=>vm.runInContext(fs.readFileSync(path.join(__dirname,'../extension',name),'utf8'),ctx,{filename:name});
  const slider={isConnected:true,value:'20',labels:null,getRootNode:()=>document,closest:()=>null,contains:()=>false,
    matches:selector=>/slider/.test(selector),checkVisibility:()=>true,querySelector:()=>null,
    getAttribute:()=>null,classList:{contains:()=>false},getBoundingClientRect:()=>({x:10,y:10,width:200,height:30})};
  const paint=new Proxy({},{get:()=>()=>{},set:()=>true});
  const document={title:'Player',querySelector:selector=>selector==='canvas'?null:slider,querySelectorAll:()=>[],
    elementFromPoint:()=>slider,createElement:()=>({getContext:()=>paint,toDataURL:()=>'data:image/png;base64,AAAA'})};
  const ctx=vm.createContext({document,location:new URL('https://player.test/'),innerWidth:800,innerHeight:600,
    visualViewport:{scale:1,offsetLeft:0,offsetTop:0},crypto:require('node:crypto').webcrypto,URL,TextEncoder,AbortController,
    setTimeout:fn=>setTimeout(fn,0),clearTimeout,YogiElements:{label:()=>'Volume'},YogiPageAgent:{visualControlAllowed:()=>true}});
  for (const name of ['english.js','i18n.js','destinations.js','agent-runner.js','computer-page.js']) run(name);
  ctx.YogiI18n.set(language);
  const page={observe:()=>({evidence:['Volume'],candidates:[{id:'c1',name:'Volume',role:'slider',actions:['select'],state:'20',range:{min:0,max:100,step:1}}]}),
    resolve:()=>({element:slider}),key:()=>'volume',snapshot:()=>({})};
  const signal=new AbortController().signal, sent=[], payloads=[];
  const computer=details=>ctx.YogiComputerPage.run({...details,page,goal:'목표',id:'run',current:()=>true,signal,language,
    control:(_kind,go)=>go(),report(){},
    send:async(type,data)=>{sent.push(type);return ({computerPrepare:prepare,computerStep:reply,computerInput:input})[type]?.(data) ?? {};}});
  const task=extra=>ctx.YogiAgentRunner.run({goal:'목표',runId:'run',page,signal,current:()=>true,computer,control:(_kind,go)=>go(),
    point:async()=>{},authorize:async()=>true,arm:async()=>{},disarm:async()=>{},update(){},
    decide:async payload=>{payloads.push(payload);return {observationId:payload.observationId,targetId:'',value:'',guide:'안내',reason:'이유',...decide(payload,payloads.length)};},...extra});
  return {task,sent,payloads,slider};
}

test('a visual task completes only on a current, observed result',async t=>{
  const click={status:'actions',ticket:'ticket',actions:[{type:'click',x:20,y:20}]};
  const done={status:'done',message:'Volume updated.'};
  for (const scenario of ['changed','unchanged final click','reverted during reply','target missed','recovers']) {
    await t.test(scenario,async()=>{
      let turn=0, inputs=0;
      const f=pointerPage({input:()=>{
        inputs++;
        if(inputs===1)f.slider.value='40';
        if(scenario==='recovers' && inputs===3)f.slider.value='60';
        return {ok:true};
      }, reply:()=>{
        turn++;
        if(turn===1)return click;
        if(turn===2 && scenario==='target missed')return {...click,actions:[{type:'click',x:500,y:400}]};
        if(turn===2 && ['unchanged final click','recovers'].includes(scenario))return click;
        if(turn===2 && scenario==='reverted during reply')f.slider.value='20';
        if(turn===4 && scenario==='recovers')return click;
        return done;
      }});
      assert.equal((await f.task()).status,['changed','recovers'].includes(scenario)?'done':'blocked');
      assert.equal(inputs,scenario==='recovers'?3:scenario==='unchanged final click'?2:1);
    });
  }
});

test('a question about the conversation is still answered after the pointer was not needed',async()=>{
  for (const language of ['ko','en']) {
    const f=pointerPage({language,reply:()=>({status:'handoff',message:'No pointer needed'}),
      decide:()=>({action:'recall',value:'달빛 산책'})});
    const result=await f.task({conversation:[{question:'제목을 뭐로 할까?',answer:'달빛 산책이 좋아요.'}]});
    assert.equal(result.status,'recall',language);
    assert.match(result.message,/달빛 산책/u);
    assert.deepEqual(f.sent,['computerPrepare','computerStep','computerClose']);
    assert.equal(f.payloads.length,1);
  }
});

test('a surface that cannot be captured leaves the task to the ordinary planner',async()=>{
  const failed=code=>()=>{throw Object.assign(Error('unavailable'),{code});};
  for (const broken of [{prepare:failed('command_failed')},{prepare:failed('owner_conflict')},
    {reply:failed('authorization_denied')},{reply:failed('invalid')}]) {
    const f=pointerPage({reply:()=>({status:'handoff',message:''}),decide:()=>({action:'done',value:'Volume'}),...broken});
    const result=await f.task();
    assert.equal(result.status,'done');
    assert.equal(f.sent.at(-1),'computerClose');
    assert.equal(f.payloads.length,1);
  }
});

test('a failed pointer input or debugging ended by the person never continues as another action',async()=>{
  const failed=code=>()=>{throw Object.assign(Error('stopped'),{code});};
  const click=()=>({status:'actions',ticket:'ticket',actions:[{type:'click',x:20,y:20}]});
  for (const broken of [{reply:click,input:failed('command_failed')},{prepare:failed('debugger_detached')},{reply:failed('debugger_detached')}]) {
    const f=pointerPage({reply:()=>({status:'handoff',message:''}),decide:()=>({action:'done',value:'Volume'}),...broken});
    await assert.rejects(f.task(),/stopped/);
    assert.equal(f.payloads.length,0);
  }
});

// The worker alone, with Chrome's debugger replaced by the failure under test.
function pointerWorker({language='ko',observe=async()=>({ok:true}),execute=async()=>'',create}) {
  const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
  const run=name=>vm.runInContext(fs.readFileSync(path.join(__dirname,'../extension',name),'utf8'),ctx,{filename:name});
  const sender={documentId:'document',url:'https://player.test/',tab:{id:7,windowId:3}};
  const ctx=vm.createContext({URL,TextEncoder,AbortController,crypto:require('node:crypto').webcrypto,
    chrome:{storage:{onChanged:{addListener(){}}},tabs:{sendMessage:async()=>({ok:true})}},
    YogiRunGrants:{forSource:async()=>({modelRevision:1,mode:'auto'})},YogiConfig:{read:async()=>({computerControl:true})},
    YogiBrowserDriver:{create:create || (()=>({observe,execute,cancel(){}}))},
    createImageBitmap:async()=>({width:400,height:300,close(){}}),fetch:async()=>({blob:async()=>({})}),
    OffscreenCanvas:class {getContext(){return {drawImage(){}};} async convertToBlob(){return {size:196609};}}});
  for (const name of ['english.js','i18n.js','computer-worker.js']) run(name);
  ctx.YogiI18n.set(language);
  const runId='11111111-1111-4111-8111-111111111111',step=n=>'22222222-2222-4222-8222-'+String(n).padStart(12,'0');
  const call=(type,n,data)=>ctx.YogiComputerWorker.handle({type,runId,step:step(n),goal:'목표',observedURL:sender.url,
    expectedModelRevision:1,language,...data},sender);
  // The background sends this text to the panel.
  const shown=error=>ctx.YogiI18n.text(error.message);
  return {call,shown};
}

test('a pointer failure is explained in a sentence in the chosen language',async()=>{
  const failed=code=>Object.assign(Error(code),{code});
  const read=async(f,go)=>{try {await go(f);} catch(error) {return f.shown(error);} assert.fail('expected a failure');};
  for (const language of ['ko','en']) {
    const words=language==='ko' ? /^[가-힣][^a-z]*요\.$/u : /^[A-Z][A-Za-z ,.']+\.$/u;
    for (const code of ['window_changed','tab_removed','tab_replaced','permission_removed','computer_closed','queue_limit','command_failed'])
      assert.match(await read(pointerWorker({language,observe:async()=>{throw failed(code);}}),f=>f.call('computerPrepare',1)),words,language+' '+code);
    assert.match(await read(pointerWorker({language,create:()=>{throw failed('owner_conflict');}}),f=>f.call('computerPrepare',1)),words,language);
    assert.match(await read(pointerWorker({language}),async f=>{
      await f.call('computerPrepare',1);
      await f.call('computerStep',2,{base:'data:image/png;base64,AAAA',clips:[],width:400,height:300,notes:[],history:[]});
    }),words,language+' image');
  }
});

test('a safety check asks the person to look at the page in their language',async()=>{
  const {computerResult}=await load();
  const answer=await computerResult({status:'completed',output:[{...call,pending_safety_checks:[{id:'s'}]}]},ctx);
  for (const [language,words] of [['ko',/^이 조작은/u],['en',/^Check this action/u]]) {
    const result=await pointerPage({language,reply:()=>answer}).task();
    assert.equal(result.status,'blocked');
    assert.match(result.message,words);
  }
});
