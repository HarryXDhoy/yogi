const {test} = require('node:test');
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname,'../extension/conversation-history.js'),'utf8');

function profile(afterRead) {
  let owner = 'account-a', failRemoval = false;
  const data = new Map(), session = {doc:8}, sender = {documentId:'doc',tab:{id:8}};
  const ctx = vm.createContext({TextEncoder, YogiAccount:{userId:async()=>owner},
    YogiConfig:{read:async()=>({modelRevision:3,accountBinding:{owner}})},
    chrome:{storage:{session:{
      get:async keys=>Object.fromEntries([].concat(keys).filter(key=>key in session).map(key=>[key,session[key]])),
      set:async values=>Object.assign(session,values),
      remove:async keys=>{ for (const key of [].concat(keys)) delete session[key]; },
    },local:{
      get:async key=>{
        const stored=structuredClone(data.get(key));
        afterRead?.();
        return {[key]:stored};
      },
      set:async patch=>Object.entries(patch).forEach(([key,val])=>data.set(key,structuredClone(val))),
      remove:async key=>{
        if (failRemoval) { failRemoval=false; throw Error('storage unavailable'); }
        data.delete(key);
      },
    }}}});
  vm.runInContext(source,ctx);
  const send = (type,fields={},settings=false,from=sender,verify=async()=>{}) =>
    ctx.YogiHistory.handle({type,expectedModelRevision:3,...fields},from,settings,verify);
  return {send,list:async()=>(await send('historyList',{},true)).items,login:value=>{owner=value;},
    restart:()=>vm.runInContext(source,ctx),session,failRemoval:()=>{failRemoval=true;}};
}

test('a retry, tab handoff or late reply cannot duplicate or revive a deleted conversation',async()=>{
  const h=profile(), runId=randomUUID(), replyId=randomUUID(), start={runId,question:'도움말은 어디 있어?'};
  const answer={runId,replyId,guide:'여기 있어요',reason:'도움말 버튼이에요',draft:'<test>',image:'discard-me'};
  await Promise.all([h.send('historyStart',start),h.send('historyStart',start)]);
  await Promise.all([h.send('historyReply',answer),h.send('historyReply',answer),
    h.send('historyOutcome',{runId,outcome:'완료'})]);
  const [record]=await h.list();
  assert.equal(record.replies.length,1);
  assert.equal(record.replies[0].draft,'<test>');
  assert.ok(!JSON.stringify(record).includes('discard-me'));
  assert.equal(record.outcome,'완료');
  await h.send('historyDelete',{runId},true);
  await h.send('historyReply',{...answer,replyId:randomUUID()});
  assert.equal((await h.list()).length,0);
});

test('only extension settings can read or delete history, and accounts and private tabs stay separate',async()=>{
  const h=profile(), runId=randomUUID(), start={runId,question:'첫 질문'};
  await h.send('historyStart',start,false,{documentId:'doc',tab:{id:8,incognito:true}});
  await h.send('historyStart',{...start,expectedModelRevision:2});
  assert.equal((await h.list()).length,0);
  await h.send('historyStart',start);
  await assert.rejects(h.send('historyList'));
  await assert.rejects(h.send('historyDelete',{runId}));
  for (const owner of ['account-b','']) {
    h.login(owner);
    assert.equal((await h.list()).length,0);
    await h.send('historyDelete',{runId},true);
  }
  h.login('account-a');
  assert.equal((await h.list())[0].question,'첫 질문');
});

test('a settings read ending after an account switch withholds the former account history',async()=>{
  let switchOnRead=false;
  const h=profile(()=>{if (switchOnRead) h.login('account-b');});
  await h.send('historyStart',{runId:randomUUID(),question:'첫 번째 계정에서 보낸 질문'});
  assert.equal((await h.list()).length,1);
  switchOnRead=true;
  assert.equal((await h.list()).length,0);
});

test('the enrolled panel can list a legacy thread and reopen only its own turns',async()=>{
  const h=profile(), first=randomUUID(), second=randomUUID(), other=randomUUID();
  await h.send('historyStart',{runId:first,question:'첫 번째 질문'});
  await h.send('historyStart',{runId:second,threadId:first,question:'이어서 물어보기'});
  await h.send('historyStart',{runId:other,threadId:randomUUID(),question:'새 질문'});
  const {items}=await h.send('panelHistory');
  assert.deepEqual(Array.from(items,r=>[r.id,r.count,r.title]),[[other,1,'새 질문'],[first,2,'첫 번째 질문']]);
  assert.ok(items.every(r=>!r.replies && !r.outcome));
  assert.deepEqual(Array.from((await h.send('panelThread',{runId:second})).items,r=>r.id),[first,second]);
  await assert.rejects(h.send('panelThread',{runId:first,expectedModelRevision:1}));
  await assert.rejects(h.send('panelHistory',{},false,{documentId:'other',tab:{id:8}}));
  assert.equal((await h.send('panelHistory',{},false,{documentId:'doc',tab:{id:8,incognito:true}})).items.length,0);
  h.login('account-b');
  assert.equal((await h.send('panelThread',{runId:first})).items.length,0);
});

test('removing one thread in settings deletes its follow-ups but keeps a separate thread',async()=>{
  const h=profile(), thread=randomUUID(), followup=randomUUID(), separate=randomUUID();
  await h.send('historyStart',{runId:thread,question:'첫 질문'});
  await h.send('historyStart',{runId:followup,threadId:thread,question:'후속 질문'});
  await h.send('historyStart',{runId:separate,question:'별도 대화'});
  assert.equal((await h.send('historyDelete',{runId:thread,wholeThread:true},true)).deletedThread,thread);
  await h.send('historyOutcome',{runId:followup,outcome:'뒤늦은 답변'});
  assert.deepEqual(Array.from(await h.list(),row=>row.id),[separate]);
});

test('a source tab stopping after a handoff cannot replace the completed answer from the destination',async()=>{
  const h=profile(), runId=randomUUID();
  await h.send('historyStart',{runId,question:'일정을 찾아줘'});
  await h.send('historyOutcome',{runId,outcome:'완료 · 12월 3일이에요.'});
  await h.send('historyOutcome',{runId,outcome:'작업을 중단했어요.'});
  assert.equal((await h.list())[0].outcome,'완료 · 12월 3일이에요.');
});

test('an enrolled panel deletes a whole thread including late starts, follow-ups, replies and outcomes',async()=>{
  const h=profile(), root=randomUUID(), child=randomUUID(), keep=randomUUID();
  for (const [runId,threadId] of [[root,root],[child,root],[keep,keep]])
    await h.send('historyStart',{runId,threadId,question:'저장된 질문'});
  const [removed]=await Promise.all([
    h.send('panelDeleteThread',{runId:root}),
    h.send('historyStart',{runId:randomUUID(),threadId:root,question:'다른 탭에서 늦게 도착한 질문'}),
    h.send('historyReply',{runId:child,replyId:randomUUID(),guide:'늦은 답',reason:''}),
    h.send('historyOutcome',{runId:root,outcome:'늦은 결과'}),
  ]);
  assert.deepEqual(Array.from(removed.deletedThreadIds),[root]);
  assert.deepEqual(new Set(removed.runIds),new Set([root,child]));
  h.restart();
  await h.send('historyStart',{runId:child,threadId:root,question:'다시 시도'});
  await h.send('historyStart',{runId:root,question:'다시 시도'});
  await h.send('historyStart',{runId:randomUUID(),threadId:root,question:'뒤늦은 후속 질문'});
  assert.deepEqual(Array.from(await h.list(),row=>row.id),[keep]);
  assert.deepEqual(Array.from((await h.send('panelDeleteThread',{runId:root})).deletedThreadIds),[]);
});

test('bulk deletion honors the confirmed list, the active account and new unrelated conversations',async()=>{
  const h=profile(), a=randomUUID(), b=randomUUID(), c=randomUUID(), other=randomUUID();
  h.login('account-b');
  await h.send('historyStart',{runId:other,question:'다른 계정'});
  h.login('account-a');
  await h.send('historyStart',{runId:a,question:'첫 번째'});
  const snapshot=Array.from((await h.send('panelHistory')).items,row=>row.id);
  await h.send('historyStart',{runId:b,question:'확인 전에 다른 탭에서 연 대화'});
  await assert.rejects(h.send('panelClearHistory',{threadIds:snapshot}),/목록이 바뀌/);
  assert.equal((await h.list()).length,2);
  const removed=await h.send('panelClearHistory',{threadIds:[a,b]});
  assert.deepEqual(new Set(removed.deletedThreadIds),new Set([a,b]));
  assert.equal((await h.list()).length,0);
  await h.send('historyStart',{runId:c,question:'삭제 후 시작한 대화'});
  assert.deepEqual(Array.from(await h.list(),row=>row.id),[c]);
  h.login('account-b');
  await assert.rejects(h.send('panelClearHistory',{threadIds:[a,b]}),/목록이 바뀌/);
  assert.deepEqual(Array.from(await h.list(),row=>row.id),[other]);
});

test('deletion rejects unenrolled, hidden, private, signed-out and stale panels before writing',async()=>{
  const h=profile(), runId=randomUUID();
  await h.send('historyStart',{runId,question:'보관할 대화'});
  for (const [type,fields] of [['panelDeleteThread',{runId}],['panelClearHistory',{threadIds:[runId]}]]) {
    await assert.rejects(h.send(type,fields,true));
    await assert.rejects(h.send(type,fields,false,{documentId:'old-doc',tab:{id:8}}));
    await assert.rejects(h.send(type,{...fields,expectedModelRevision:1}));
    await assert.rejects(h.send(type,fields,false,undefined,async()=>{throw Error('탭이 바뀌었어요.');}));
    await assert.rejects(h.send(type,fields,false,{documentId:'doc',tab:{id:8,incognito:true}}));
    h.login('');
    await assert.rejects(h.send(type,fields));
    h.login('account-a');
  }
  for (const threadIds of [undefined,'all',['invalid'],Array(31).fill(runId)])
    await assert.rejects(h.send('panelClearHistory',{threadIds}));
  assert.equal((await h.list()).length,1);
});

test('a failed deletion preserves the conversation, removes newly staged markers and can be retried',async()=>{
  const h=profile(), runId=randomUUID(), next=randomUUID();
  await h.send('historyStart',{runId,question:'보관 중'});
  h.failRemoval();
  await assert.rejects(h.send('panelDeleteThread',{runId}),/storage unavailable/);
  assert.equal((await h.list()).length,1);
  assert.deepEqual(Object.keys(h.session),['doc']);
  await h.send('historyStart',{runId:next,threadId:runId,question:'저장 실패 후 이어요'});
  assert.equal((await h.list()).length,2);
  assert.deepEqual(new Set((await h.send('panelClearHistory',{threadIds:[runId]})).runIds),new Set([runId,next]));
  assert.equal((await h.list()).length,0);
});
