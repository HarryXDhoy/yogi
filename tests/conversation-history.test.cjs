const {test} = require('node:test');
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname,'../extension/conversation-history.js'),'utf8');

function profile(afterRead) {
  let owner = 'account-a';
  const data = new Map(), sender = {documentId:'doc',tab:{id:8}};
  const ctx = vm.createContext({TextEncoder, YogiAccount:{userId:async()=>owner},
    YeopjariConfig:{read:async()=>({modelRevision:3,accountBinding:{owner}})},
    chrome:{storage:{session:{get:async()=>({doc:8})},local:{
      get:async key=>{
        const stored=structuredClone(data.get(key));
        afterRead?.();
        return {[key]:stored};
      },
      set:async patch=>Object.entries(patch).forEach(([key,val])=>data.set(key,structuredClone(val))),
      remove:async key=>data.delete(key),
    }}}});
  vm.runInContext(source,ctx);
  const send = (type,fields={},settings=false,from=sender) =>
    ctx.YogiHistory.handle({type,expectedModelRevision:3,...fields},from,settings);
  return {send,list:async()=>(await send('historyList',{},true)).items,login:value=>{owner=value;}};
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
