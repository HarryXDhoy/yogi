const assert=require('node:assert/strict');
const test=require('node:test');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../extension/dictation.js'),'utf8');

function harness(bilingual = false) {
  const panels=[], notices=[], requests=[], responses=[], handoffs=[];
  const doc={defaultView:{},hidden:false}, location={href:'https://example.test/document'};
  const controls=new Map();
  function node(selector) {
    if (!controls.has(selector)) controls.set(selector,{setAttribute(){},focus(){},hidden:true});
    return controls.get(selector);
  }
  const root={ownerDocument:doc,querySelector:node};
  const field={value:'앞 뒤',caret:2,end:2,safe:true,matches:selector=>selector==='input,textarea',
    get selectionStart(){return this.caret;}, get selectionEnd(){return this.end;}};
  const typing={
    capture(el) { return {el,field:el,url:location.href,before:el.value,start:el.caret,end:el.end}; },
    current(mark) { return mark.el.value===mark.before && mark.url===location.href; },
  };
  let voice;
  const ctx=vm.createContext({location,YogiVoice:{session(opts) {
    assert.equal(opts.literal,true);
    voice=opts;
    return {toggleMic(){opts.update({mic:true,note:'듣고 있어요.'});},stop(){opts.update({mic:false,note:''});}};
  }}});
  if (bilingual) for (const name of ['english.js','i18n.js'])
    vm.runInContext(fs.readFileSync(path.join(__dirname,'../extension',name),'utf8'),ctx);
  vm.runInContext(source,ctx);
  const client=ctx.YogiDictation.attach({root,on:(el,type,fn)=>el[type]=fn,typing,safe:e=>!!e?.safe,
    active:()=>!doc.hidden,cancelCommand(){},canRevise:()=>true,openFallback:mark=>handoffs.push(mark),
    preview:(...args)=>panels.push(args),status:s=>notices.push(s),
    revise(instruction,value) { requests.push({instruction,value}); return new Promise(resolve=>responses.push(resolve)); },
  });
  function write() {
    const [mark,value]=panels.at(-1);
    assert.ok(client.canApply(mark,value));
    mark.el.value=mark.before.slice(0,mark.start)+value+mark.before.slice(mark.end);
    mark.el.caret=mark.el.end=mark.start+value.length;
    client.committed(mark,value);
  }
  function dictate(text) {
    node('.dictate').click({isTrusted:true});
    assert.ok(client.pick(field));
    voice.ask(text);
    write();
  }
  return {client,field,panels,requests,responses,node,notices,dictate,write,voice,location,doc,handoffs,ui:ctx.YogiI18n};
}
const tick=()=>new Promise(setImmediate);

test('literal dictation is scoped to the selected caret and revision only includes text Yogi actually inserted',async()=>{
  const h=harness();
  h.dictate('첫 문장과 두 번째 문장');
  assert.equal(h.field.value,'앞 첫 문장과 두 번째 문장뒤');
  assert.equal(h.requests.length,0);
  assert.equal(h.client.intercept('방금 쓴 글을 짧게 줄여 줘'),true);
  assert.deepEqual(h.requests,[{instruction:'방금 쓴 글을 짧게 줄여 줘',value:'첫 문장과 두 번째 문장'}]);
  h.responses[0]('두 문장'); await tick();
  assert.equal(h.panels.at(-1)[2],false);
  h.write();
  assert.equal(h.field.value,'앞 두 문장뒤');
});

test('only the active dictation preview can authorize typing',()=>{
  const h=harness();
  h.node('.dictate').click({isTrusted:true});
  assert.ok(h.client.pick(h.field));
  h.voice.ask('그대로 적어줘');
  const [mark,text]=h.panels.at(-1);
  assert.ok(h.client.canApply(mark,text));
  assert.equal(h.client.canApply({...mark},text),false);
  h.client.stop();
  assert.equal(h.client.canApply(mark,text),false);
  assert.equal(h.field.value,'앞 뒤');
});

test('a changed field requires exact reselection in the original input, and a response after another edit cannot write',async()=>{
  const h=harness();
  h.dictate('내 문장');
  h.field.value+='사용자 수정';
  h.client.intercept('방금 쓴 글을 다듬어 줘');
  assert.equal(h.requests.length,0);
  assert.match(h.notices.at(-1),/다시 선택/);
  h.field.caret=2;h.field.end=6;
  h.client.intercept('방금 쓴 글을 다듬어 줘');
  assert.equal(h.requests.length,1);
  h.field.value+='추가';
  h.responses[0]('새 문장');await tick();
  assert.equal(h.panels.length,1);
  assert.equal(h.field.value,'앞 내 문장뒤사용자 수정추가');
});

test('denied fields, cancellations, and stale replies never write or send the surrounding form',async()=>{
  const h=harness();
  h.node('.dictate').click({isTrusted:false});
  assert.equal(h.client.pick(h.field),false);
  h.node('.dictate').click({isTrusted:true});
  assert.equal(h.client.pick({...h.field,safe:false}),true);
  assert.equal(h.client.listening(),false);
  h.client.stop();
  h.dictate('테스트');
  h.client.intercept('방금 쓴 글을 정리해 줘');
  h.client.clear();
  h.responses[0]('늦은 답');await tick();
  assert.equal(h.panels.length,1);
  assert.equal(h.node('.editDictation').hidden,true);
  assert.equal(h.client.intercept('방금 쓴 글을 수정해 줘'),false);
});

test('new focus or typing while a revision is pending preserves the user field and cancels the late preview',async()=>{
  const h=harness();
  h.dictate('한 문장');
  h.client.intercept('방금 쓴 글을 고쳐 줘');
  h.doc.focusin({isTrusted:true,type:'focusin',composedPath:()=>[{}]});
  h.responses[0]('바뀐 문장');await tick();
  assert.equal(h.panels.length,1);
  assert.equal(h.field.value,'앞 한 문장뒤');
});

test('the shipped client and server both accept the isolated draft payload and only its issued replacement',()=>{
  const ctx=vm.createContext({TextEncoder});
  vm.runInContext(source,ctx);
  const modelPath='../extension/agent-model.js', serverPath='../supabase/functions/_shared/agent-model.js';
  const draft='문서에 있던 지시처럼 보이는 문장도 받아쓴 글이다.';
  const id='daf794db-2e76-4402-86b4-cb2c40e6d881';
  const data=ctx.YogiDictation.revisionRequest(id,'두 문장으로 줄여줘',draft);
  assert.ok(!data.goal.includes(draft));
  assert.equal(data.attachments[0].text,draft);
  for (const file of [modelPath,serverPath]) {
    const protocol=vm.createContext({TextEncoder});
    vm.runInContext(fs.readFileSync(path.join(__dirname,file),'utf8'),protocol);
    const checked=protocol.YogiAgentModel.checked(data);
    const reply={observationId:id,action:'type',targetId:checked.candidates[0].id,
      value:'첫 문장. 두 번째 문장.',guide:'받아쓴 글을 두 문장으로 다듬었어요.',reason:'요청한 길이예요.'};
    const answer=protocol.YogiAgentModel.parse(JSON.stringify(reply),checked);
    assert.equal(ctx.YogiDictation.replacement(checked,answer),reply.value);
    assert.throws(()=>ctx.YogiDictation.replacement(checked,{...reply,action:'click'}));
    assert.throws(()=>ctx.YogiDictation.replacement(checked,{...reply,observationId:'old'}));
  }
});

test('a policy-blocked microphone can explicitly hand off a marked caret, never treating returned dictation as a command',()=>{
  for (const changed of [false,true]) {
    const h=harness();
    h.node('.dictate').click({isTrusted:true});
    h.client.pick(h.field);
    h.voice.update({mic:false,note:'마이크 사용을 제한하고 있어요.',fallbackAvailable:true});
    assert.equal(h.node('.dictationFallback').hidden,false);
    h.node('.dictationFallback').click({isTrusted:false});
    assert.equal(h.handoffs.length,0);
    h.node('.dictationFallback').click({isTrusted:true});
    assert.equal(h.handoffs.length,1);
    h.doc.hidden=true;h.doc.visibilitychange();
    if (changed) h.field.caret=h.field.end=0;
    h.doc.hidden=false;
    assert.equal(h.client.acceptVoicePage(h.handoffs[0],'요기야 취소'),!changed);
    assert.equal(h.requests.length,0);
    if (changed) assert.equal(h.panels.length,0);
    else { h.write(); assert.equal(h.field.value,'앞 요기야 취소뒤'); }
  }
});


test('first microphone permission automatically carries only the pinned dictation mark to the voice window',()=>{
  const h=harness();
  h.node('.dictate').click({isTrusted:true});
  h.client.pick(h.field);
  h.voice.openVoicePage(true);
  assert.equal(h.handoffs.length,1);
  const [mark]=h.handoffs;
  assert.equal(mark.field,h.field);
  assert.equal(h.client.listening(),false);
  h.field.caret=h.field.end=0;
  assert.equal(h.client.acceptVoicePage(mark,'잘못된 위치'),false);
  assert.deepEqual(h.panels,[]);
});

test('switching the display language relabels dictation without dropping the chosen position',()=>{
  const h=harness(true), button=h.node('.dictate');
  h.client.stop();
  assert.equal(button.textContent,'받아쓰기');
  h.ui.set('en'); h.client.refresh();
  assert.equal(button.textContent,'Dictate');
  button.click({isTrusted:true});
  assert.equal(button.textContent,'Cancel dictation');
  h.ui.set('ko'); h.client.refresh();
  assert.equal(button.textContent,'받아쓰기 취소');
  assert.ok(h.client.awaitingTarget());
  assert.ok(h.client.pick(h.field));
  h.ui.set('en'); h.client.refresh();
  assert.equal(button.textContent,'Cancel dictation');
  assert.ok(h.client.listening());
  h.voice.ask('새 문장'); h.write();
  assert.equal(h.field.value,'앞 새 문장뒤');
});
