const {test} = require('node:test');
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname,'../extension/conversation-history.js'),'utf8');

function profile(afterRead,syncHistory,now = Date.now) {
  let owner = 'account-a', failRemoval = false;
  const data = new Map(), session = {doc:8}, sender = {documentId:'doc',tab:{id:8}};
  const ctx = vm.createContext({TextEncoder, Date:{now}, crypto:require('node:crypto').webcrypto, YogiAccount:{userId:async()=>owner,syncHistory},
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
      set:async patch=>{
        if (failRemoval && Object.entries(patch).some(([k,v])=>k.startsWith('yogiConversations/') && !v.length)) {
          failRemoval=false; throw Error('storage unavailable');
        }
        Object.entries(patch).forEach(([key,val])=>data.set(key,structuredClone(val)));
      },
      remove:async key=>{
        if (failRemoval) { failRemoval=false; throw Error('storage unavailable'); }
        data.delete(key);
      },
    }}}});
  vm.runInContext(source,ctx);
  const send = (type,fields={},settings=false,from=sender,verify=async()=>{}) =>
    ctx.YogiHistory.handle({type,expectedModelRevision:3,...fields},from,settings,verify);
  return {send,data,retry:()=>ctx.YogiHistory.retryPending(),list:async()=>(await send('historyList',{},true)).items,login:value=>{owner=value;},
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
  // English-mode versions 0.27–0.28.1 saved the translated word.
  const english=randomUUID();
  await h.send('historyStart',{runId:english,question:'When is it?'});
  await h.send('historyOutcome',{runId:english,outcome:'Done · December 3.'});
  await h.send('historyOutcome',{runId:english,outcome:'Task stopped.'});
  assert.equal((await h.list()).find(row=>row.id===english).outcome,'Done · December 3.');
  await h.send('historyOutcome',{runId:english,outcome:'완료 · December 3.'});
  assert.equal((await h.list()).find(row=>row.id===english).outcome,'완료 · December 3.');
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

function sharedService() {
  const archives = new Map(), calls = [];
  async function sync(owner,payload) {
    calls.push(structuredClone({owner,...payload}));
    if (!archives.has(owner)) archives.set(owner,{rows:new Map(),runs:new Set(),threads:new Set()});
    const {rows,runs,threads} = archives.get(owner);
    for (const id of payload.deletedRunIds) runs.add(id);
    for (const id of payload.deletedThreadIds) threads.add(id);
    for (const [id,r] of rows) if (runs.has(id) || threads.has(r.threadId)) rows.delete(id);
    for (const row of structuredClone(payload.items)) {
      if (runs.has(row.id) || threads.has(row.threadId)) continue;
      const existing = rows.get(row.id);
      if (!existing) rows.set(row.id,row);
      else {
        const ids = new Set(existing.replies.map(r=>r.id));
        existing.replies.push(...row.replies.filter(r=>!ids.has(r.id)));
        if (row.outcome && !existing.outcome.startsWith('완료 · ')) existing.outcome = row.outcome;
      }
    }
    const items = [...rows.values()].sort((a,b)=>b.at-a.at);
    for (const row of items.splice(30)) { runs.add(row.id); rows.delete(row.id); }
    return structuredClone({items});
  }
  return {calls,sync};
}

test('two profiles reopen and continue the same conversation and a deletion wins over late offline work',async()=>{
  const now = () => 1700000000000;
  const cloud = sharedService(), a = profile(undefined,cloud.sync,now);
  let online = true;
  const b = profile(undefined,(owner,payload)=>{
    if (!online) throw Error('offline');
    return cloud.sync(owner,payload);
  },now);
  const runId=randomUUID(), child=randomUUID(), replyId=randomUUID();
  await a.send('historyStart',{runId,question:'지난 일정'});
  await a.send('historyReply',{runId,replyId,guide:'첫 기기 답변',reason:'표에서 확인',draft:'금요일'});
  await a.list();
  const reopened=await b.send('panelThread',{runId});
  assert.equal(reopened.items[0].replies[0].draft,'금요일');
  await b.send('historyStart',{runId:child,threadId:runId,question:'어디에서 해?'});
  await b.list();
  assert.deepEqual(Array.from((await a.send('panelThread',{runId})).items,row=>row.question),['지난 일정','어디에서 해?']);
  assert.equal((await a.send('panelHistory')).items[0].title,'지난 일정');
  assert.deepEqual(Array.from(await a.list(),row=>row.id),[child,runId]);
  online=false;
  await b.send('historyOutcome',{runId:child,outcome:'오프라인에서 추가된 답변'});
  assert.equal((await b.send('historyList',{},true)).syncPending,true);
  await a.send('panelDeleteThread',{runId});
  online=true;
  b.restart();
  await b.retry();
  assert.equal((await b.list()).length,0);
  b.login('account-b');
  assert.equal((await b.list()).length,0);
  assert.ok(!cloud.calls.filter(x=>x.owner==='account-b').some(x=>x.items.length));
});

test('writes arriving while a request is in flight survive the ACK including a concurrent deletion',async()=>{
  const cloud=sharedService(), runId=randomUUID(), keep=randomUUID();
  let release,started;
  const gated=new Promise(resolve=>{started=resolve;});
  let hold=true;
  const h=profile(undefined,async(owner,payload)=>{
    const reply=await cloud.sync(owner,payload);
    if (hold && payload.items.some(r=>r.id===runId)) {
      hold=false;started();
      await new Promise(resolve=>{release=resolve;});
    }
    return reply;
  });
  await h.send('historyStart',{runId,question:'오래 걸리는 작업'});
  await gated;
  await h.send('historyReply',{runId,replyId:randomUUID(),guide:'나중에 온 답변',reason:''});
  await h.send('historyStart',{runId:keep,question:'다음 작업'});
  const deletion=h.send('panelDeleteThread',{runId});
  await new Promise(resolve=>setImmediate(resolve));
  release();
  await deletion;
  const second=profile(undefined,cloud.sync);
  assert.deepEqual(Array.from(await second.list(),r=>r.id),[keep]);
});

test('local-only archives need explicit consent and a migration from an old account cannot be replayed',async()=>{
  const cloud=sharedService(), h=profile(undefined,cloud.sync), id=randomUUID(), other=randomUUID();
  const archive={id,at:Date.now()-1000,question:'기기에만 있는 질문',replies:[],outcome:''};
  h.data.set('yogiConversations/account-a',[archive]);
  h.data.set('yogiConversations/account-b',[{...archive,id:other}]);
  const previous=await h.send('historyList',{},true);
  assert.equal(previous.localOnlyCount,1);
  assert.equal(previous.historyOwner,'account-a');
  const follow=randomUUID();
  await h.send('historyStart',{runId:follow,threadId:id,question:'새 질문'});
  await h.list();
  assert.ok(!JSON.stringify(cloud.calls).includes(archive.question));
  assert.equal((await h.send('panelHistory')).migrationToken,undefined);
  await assert.rejects(h.send('historyImport',{migrationToken:previous.migrationToken},false));
  h.login('account-b');
  await assert.rejects(h.send('historyImport',{migrationToken:previous.migrationToken},true));
  await assert.rejects(h.send('historyDelete',{runId:other,expectedOwner:previous.historyOwner},true));
  h.login('account-a');
  const migrated=await h.send('historyImport',{migrationToken:previous.migrationToken},true);
  assert.equal(migrated.localOnlyCount,0);assert.equal(migrated.syncPending,false);
  const b=profile(undefined,cloud.sync);
  assert.deepEqual(Array.from((await b.send('panelThread',{runId:id})).items,r=>r.question),[archive.question,'새 질문']);
});

test('offline approval of a full archive uploads outstanding and approved turns in bounded batches after restart',async()=>{
  const cloud=sharedService(), sent=[], h=profile(undefined,async(owner,payload)=>{
    if (!online) throw Error('offline');
    if (payload.items.length) sent.push(structuredClone(payload.items));
    return cloud.sync(owner,payload);
  });
  let online=false;
  const archive=Array.from({length:30},(_,i)=>({id:randomUUID(),at:Date.now()-10000-i,
    question:'기존 질문 '+i,replies:[],outcome:''}));
  h.data.set('yogiConversations/account-a',archive);
  const {migrationToken}=await h.send('historyList',{},true);
  const newIds=[];
  for (let i=0;i<30;i++) {
    const id=randomUUID();newIds.push(id);
    await h.send('historyStart',{runId:id,question:'새 질문 '+i});
  }
  const confirmed=await h.send('historyImport',{migrationToken},true);
  assert.equal(confirmed.syncPending,true);
  assert.equal(confirmed.items.length,60);
  h.restart();
  online=true;
  await h.retry();
  assert.ok(sent.every(batch=>batch.length<=30 && Buffer.byteLength(JSON.stringify(batch))<=1024*1024+32));
  const ids=new Set(sent.flat().map(r=>r.id));
  assert.deepEqual(ids,new Set([...newIds,...archive.map(r=>r.id)]));
  assert.deepEqual(new Set((await h.list()).map(r=>r.id)),new Set(newIds));
});

test('a late server response and untrusted or private callers cannot cross account boundaries',async()=>{
  let release,began;
  const started=new Promise(resolve=>{began=resolve;});
  let calls=0;
  const h=profile(undefined,async()=>{
    calls++;began();await new Promise(resolve=>{release=resolve;});
    return {items:[{id:randomUUID(),at:123,question:'다른 계정의 비밀',replies:[],outcome:''}]};
  });
  const from={documentId:'doc',tab:{id:8,incognito:true}};
  await h.send('historyStart',{runId:randomUUID(),question:'시크릿'},false,from);
  await h.send('historyList',{},true,from);
  await assert.rejects(h.send('panelHistory',{expectedModelRevision:42}));
  assert.equal(calls,0);
  const pending=h.send('historyList',{},true);
  await started;h.login('account-b');release();
  assert.deepEqual(Array.from((await pending).items),[]);
  assert.ok(!JSON.stringify([...h.data.values()]).includes('다른 계정의 비밀'));
});

test('the worker records why a navigated-away task ended only on its own unfinished run, and retries a failed write',async()=>{
  const owner='11111111-1111-4111-8111-111111111111', other='22222222-2222-4222-8222-222222222222';
  let current=owner, failSave=false;
  const data=new Map(), session={doc:8}, synced=[], remote=new Map();
  const ctx=vm.createContext({TextEncoder,Date,crypto:require('node:crypto').webcrypto,
    // The service keeps earlier rows across pulls; returning only the dirty ones would look like remote deletion.
    YogiAccount:{userId:async()=>current,syncHistory:async(_owner,payload)=>{
      synced.push(structuredClone(payload));
      for (const item of payload.items) remote.set(item.id,structuredClone(item));
      for (const id of payload.deletedRunIds) remote.delete(id);
      return {items:[...remote.values()]};
    }},
    YogiConfig:{read:async()=>({modelRevision:3,accountBinding:{owner:current}})},
    chrome:{storage:{session:{get:async keys=>Object.fromEntries([].concat(keys).filter(k=>k in session).map(k=>[k,session[k]])),
      set:async values=>Object.assign(session,values),remove:async()=>{}},
    local:{get:async key=>({[key]:structuredClone(data.get(key))}),
      set:async patch=>{
        if (failSave && Object.keys(patch).some(k=>k.startsWith('yogiConversations/'))) { failSave=false; throw Error('storage unavailable'); }
        Object.entries(patch).forEach(([k,v])=>data.set(k,structuredClone(v)));
      },
      remove:async key=>{data.delete(key);}}}}});
  vm.runInContext(source,ctx);
  const history=ctx.YogiHistory, sender={documentId:'doc',tab:{id:8}};
  const send=(type,fields)=>history.handle({type,expectedModelRevision:3,...fields},sender,false,async()=>{});
  const rows=()=>data.get('yogiConversations/'+owner) || [];
  const [open,finished,deleted]=[randomUUID(),randomUUID(),randomUUID()];
  for (const runId of [open,finished,deleted]) await send('historyStart',{runId,question:'검색해서 알려줘'});
  await send('historyOutcome',{runId:finished,outcome:'완료 · 답'});
  await history.handle({type:'historyDelete',runId:deleted},{},true);
  const reason='멈춤 · 이동한 페이지에 작업을 전달하지 못해 멈췄어요.';
  // Malformed identifiers, a finished run, a deleted run and an unknown run change nothing.
  assert.equal(await history.settle('not-an-id',open,reason),false);
  assert.equal(await history.settle(owner,'not-an-id',reason),false);
  assert.equal(await history.settle(owner,open,'  '),false);
  for (const runId of [finished,deleted,randomUUID()]) assert.equal(await history.settle(owner,runId,reason),false);
  assert.equal(rows().find(r=>r.id===finished).outcome,'완료 · 답');
  assert.equal(rows().some(r=>r.id===deleted),false);
  // A different signed-in account keeps the entry queued instead of writing it into its own history.
  current=other;
  assert.equal(await history.settle(owner,open,reason),false);
  assert.equal(data.get('yogiConversations/'+other),undefined);
  assert.equal(data.get('yogiOutcomeOutbox/'+owner).length,1);
  current=owner;
  // A transient local failure leaves the entry queued; the next worker start writes it once.
  failSave=true;
  await assert.rejects(history.settle(owner,open,reason));
  assert.equal(rows().find(r=>r.id===open).outcome,'');
  assert.equal(data.get('yogiOutcomeOutbox/'+owner).length,1);
  await history.retryPending();
  assert.equal(rows().find(r=>r.id===open).outcome,reason);
  assert.equal(data.get('yogiOutcomeOutbox/'+owner),undefined);
  await new Promise(resolve=>setImmediate(resolve));
  assert.ok(synced.some(payload=>payload.items.some(item=>item.id===open && item.outcome===reason)));
  // The page's own later result still wins over the worker's stop reason only when it is a completion.
  assert.equal(await history.settle(owner,open,'멈춤 · 다른 이유'),false);
  assert.equal(rows().find(r=>r.id===open).outcome,reason);
});
