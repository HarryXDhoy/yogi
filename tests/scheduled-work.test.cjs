const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {randomUUID} = require('node:crypto');
const vm = require('node:vm');
const read = name => readFileSync(join(__dirname,'../extension',name+'.js'),'utf8');
const parser = vm.runInNewContext(read('routines')+'; YogiRoutines');
const clone = value => JSON.parse(JSON.stringify(value));

test('ordinary requests remain ordinary, and Korean/English schedules retain the actual task',()=>{
  for (const input of ['Open the daily report','What opens every day at 9 AM?','안내문에 “매일 오전 9시에 확인”이라고 적어줘','매일경제에서 오늘의 주요 기사를 찾아줘']) {
    assert.equal(parser.parse(input),null,input);
  }
  for (const [input,days,hour,minute,goal] of [
    ['평일 오전 아홉 시 반에 새 공지를 확인해 줘',[1,2,3,4,5],9,30,'새 공지를 확인해 줘'],
    ['Every Saturday at 9:15 PM, check notices',[6],21,15,'check notices'],
    ['Check the agenda every day at 7 AM',[0,1,2,3,4,5,6],7,0,'Check the agenda'],
    ['매주 월요일 오후 12시에 “심화 과정”을 찾아줘',[1],12,0,'“심화 과정”을 찾아줘'],
  ]) assert.deepEqual(clone(parser.parse(input)),{kind:'routine',goal,schedule:{days,hour,minute}});
  assert.ok(parser.parse('매일 25:00에 공지 확인').error);
  assert.ok(parser.parse('every weekday check notices').error);
  assert.equal(parser.parse('프로젝트: 기말 발표 준비하기').goal,'기말 발표 준비하기');
});
test('a weekday occurrence advances from Friday to Monday in local calendar time',()=>{
  const schedule=parser.parse('평일 오전 9시에 확인해줘').schedule;
  assert.equal(parser.nextDue(schedule,new Date(2026,11,4,9).getTime()),new Date(2026,11,7,9).getTime());
});

test('monthly days, several weekdays and intervals keep their requested cadence after a late wake',()=>{
  const monthly=parser.parse('매월 31일 오전 9시에 결산 자료 확인').schedule;
  assert.equal(parser.nextDue(monthly,new Date(2026,0,31,9).getTime()),new Date(2026,2,31,9).getTime());
  assert.deepEqual(clone(parser.parse('매주 월, 수, 금요일 오전 9시에 일정 확인').schedule.days),[1,3,5]);
  const interval=parser.parse('Every 3 hours, check the report');
  assert.equal(interval.goal,'check the report');
  assert.equal(parser.nextDue(interval.schedule,10*3600000,0),12*3600000);
});
function area() {
  const data={};
  return {data, async get(key) {return structuredClone(key ? {[key]:data[key]} : data);},
    async set(patch) {Object.assign(data,structuredClone(patch));},async remove(key) {delete data[key];}};
}
function fixture(reuse={}) {
  const local=reuse.local || area(), session=reuse.session || area(), tabs=reuse.tabs || new Map();
  const page='https://fixture.example/notice';
  const account={owner:'A',state:'free',defaultModel:'model'}, calls=[], grants=new Map(), alarms=new Map();
  const state={permit:true,busy:false,owner:'A',approvalMode:'auto',time:new Date(2026,11,4,8).getTime()};
  class Clock extends Date {static now() {return state.time;}}
  const config={get approvalMode(){return state.approvalMode;},approvalRevision:0,modelRevision:1,searchHome:'https://fixture.example/'};
  const sender={url:'extension://id/settings.html',frameId:0};
  const chrome={storage:{local,session},windows:{getAll:async()=>state.noWindow ? [] : [{id:9}]},runtime:{getURL:name=>'extension://id/'+name},
    permissions:{contains:async()=>state.permit},alarms:{create:async(key,{when})=>alarms.set(key,when),clear:async key=>alarms.delete(key)},
    scripting:{executeScript:async({target})=>[{frameId:0,documentId:'doc-'+target.tabId}]},
    tabs:{async create({url,active}) {const id=tabs.size+1,tab={id,url,active,status:'complete',windowId:9};tabs.set(id,tab);return tab;},
      async get(id) {if (!tabs.has(id)) throw Error('closed');return tabs.get(id);},
      async update(id,{url}) {tabs.get(id).url=url;},async sendMessage(id,msg) {calls.push(clone(msg));if(state.loseAck) {state.loseAck=false;throw Error('Reply lost');}return {ok:true};}}};
  const ctx=vm.createContext({chrome,URL,crypto:{randomUUID},Date:Clock,files:['fixture.js'],modelFailure:()=>Error('stale'),
    modelState:async()=>config,modelDocument:async()=>{},YogiAccount:{userId:async()=>state.owner},
    YogiMembership:{check:x=>x,read:async()=>({...account,owner:state.owner}),can:(a,feature)=>feature==='routines'||a.state==='max'},
    YogiRunGrants:{begin:async(req,source)=>grants.set(req.runId,source),end:async(_,id)=>grants.delete(id),
      find:async(_,id)=>{const s=grants.get(id);return s && {tabId:s.tab.id,documentId:s.documentId};},busy:async()=>state.busy||grants.size>0},YogiTabs:{verifyPanel:async()=>{}}});
  for (const name of ['destinations','routines','scheduled-work']) vm.runInContext(read(name),ctx);
  const work=ctx.YogiWork;
  const rpc=(type,fields)=>work.handle({type,...fields},sender,true,false);
  const list=()=>local.data['yogiWork/'+state.owner] || [];
  return {work,rpc,list,session,local,tabs,calls,account,state,grants,alarms,page};
}
test('missed recurring work uses one fresh run, handles overlapping wakes and deduplicates registration',async()=>{
  const original=fixture();
  const msg={goal:'Every weekday at 9 AM, open https://fixture.example/notice'};
  await Promise.all([original.rpc('workCreate',msg),original.rpc('workCreate',msg)]);
  await original.work.kick();
  assert.equal(original.list().length,1);
  assert.equal(original.calls.length,0);
  const reopened=fixture({local:original.local});
  reopened.state.time=new Date(2026,11,8,15).getTime();
  await Promise.all([reopened.work.kick(),reopened.work.kick()]);
  assert.equal(reopened.calls.length,1);
  const [launch]=reopened.calls;
  assert.equal(launch.type,'agentResume');
  assert.equal(launch.goal,'open https://fixture.example/notice');
  assert.deepEqual(launch.history,[]);
  assert.equal(launch.expectedURL,reopened.page);
  assert.equal(reopened.tabs.get(1).active,false);
  assert.equal(reopened.list()[0].nextAt,new Date(2026,11,9,9).getTime());
  await reopened.work.outcome({runId:launch.runId,outcome:'완료 · 확인했어요.'},{tab:{id:1},documentId:'doc-1'});
  reopened.grants.clear();
  await reopened.work.kick();
  reopened.state.time=new Date(2026,11,9,9).getTime();
  await reopened.work.kick();
  assert.equal(reopened.calls.length,2);
  assert.notEqual(reopened.calls[1].runId,launch.runId);
});
test('a dispatched project is retained without replay after restart and next work keeps the thread',async()=>{
  const f=fixture();
  await assert.rejects(f.rpc('workCreate',{goal:'프로젝트: first stage'}),/Max/);
  f.account.state='max';
  await f.rpc('workCreate',{goal:'프로젝트: first stage'});
  await f.work.kick();
  assert.equal(f.calls.length,1);
  const first=f.calls[0];
  await assert.rejects(f.rpc('workRemove',{id:f.list()[0].id}),/멈춘/);
  const reopened=fixture({local:f.local});reopened.account.state='max';
  reopened.state.time=new Date(2026,11,7,10).getTime();
  await reopened.work.kick();
  assert.equal(reopened.calls.length,0);
  assert.match(reopened.list()[0].note,/Chrome/);
  await reopened.rpc('workContinue',{id:reopened.list()[0].id,goal:'second stage'});
  await reopened.work.kick();
  const second=reopened.calls[0];
  assert.notEqual(second.runId,first.runId);
  assert.equal(second.threadId,first.runId);
  assert.equal(second.goal,'second stage');
  await reopened.work.outcome({runId:second.runId,outcome:'완료 · 두 번째 단계 종료'},{tab:{id:1},documentId:'doc-1'});
  await reopened.work.kick();
  assert.equal(reopened.calls.length,1);
  await reopened.rpc('workRemove',{id:reopened.list()[0].id});
  assert.deepEqual(reopened.list(),[]);
});
test('free routines queue for an available tab grant; Max runs parallel; accounts retain separate schedules',async()=>{
  const f=fixture();
  f.state.busy=true;
  await f.rpc('workCreate',{goal:'Every day at 9 AM, check notices'});
  await f.work.kick();
  f.state.time+=3600000;
  await f.work.kick();
  assert.equal(f.calls.length,0);
  f.state.busy=false;f.state.permit=false;
  await f.work.kick();
  assert.equal(f.calls.length,0);
  assert.match(f.list()[0].note,/접근/);
  f.state.permit=true;f.state.approvalMode='ask';
  await f.work.kick();
  assert.equal(f.calls.length,0);
  f.state.approvalMode='auto';f.state.owner='B';
  await f.work.kick();
  assert.equal(f.calls.length,0);
  f.state.owner='A';f.state.busy=true;f.account.state='max';
  await f.work.kick();
  assert.equal(f.calls.length,1);
  await f.rpc('workCreate',{goal:'another goal',parallel:true});
  await f.work.kick();
  assert.equal(f.calls.length,2);
  assert.equal(f.tabs.size,2);
});
test('cancelled schedules stay cancelled after Chrome reopens; no-window wake retains the due occurrence',async()=>{
  const f=fixture();
  await f.rpc('workCreate',{goal:'Every day at 9 AM check notices'});
  await f.work.kick();
  const due=f.list()[0].nextAt;
  f.state.time=due+100;
  f.state.noWindow=true;
  await f.work.kick();
  assert.equal(f.list()[0].nextAt,due);
  assert.equal(f.list()[0].active,undefined);
  await f.rpc('workRemove',{id:f.list()[0].id});
  const next=fixture({local:f.local});
  await next.work.kick();
  assert.equal(next.calls.length,0);
  assert.deepEqual(next.list(),[]);
});
test('project continuations retain last confirmed page and turn; stale documents cannot settle another tab’s run',async()=>{
  const f=fixture();f.account.state='max';
  await f.rpc('workCreate',{goal:'Project: read page one'});await f.work.kick();
  const first=f.calls[0],msg={runId:first.runId,outcome:'완료 · stage one'};
  await f.work.outcome(msg,{tab:{id:3},documentId:'doc-3'});
  await f.work.kick();
  assert.ok(f.list()[0].active);
  await f.work.outcome(msg,{tab:{id:1},documentId:'doc-1',url:'https://fixture.example/result'});
  await f.work.kick();
  await f.rpc('workContinue',{id:f.list()[0].id,goal:'use the previous result'});await f.work.kick();
  assert.equal(f.calls[1].expectedURL,'https://fixture.example/result');
  assert.deepEqual(f.calls[1].previousTurn,{question:'read page one',answer:'완료 · stage one'});
});
test('a depleted allowance waits until its reported reset without opening or billing a task',async()=>{
  const f=fixture(),resetsAt=new Date(2026,11,6,5).getTime();
  await f.rpc('workCreate',{goal:'Every day at 9 AM check the notice'});
  await f.work.kick();f.state.time=f.list()[0].nextAt;
  f.account.usage={used:1,limit:1,resetsAt:new Date(resetsAt).toISOString()};
  await f.work.kick();
  assert.equal(f.tabs.size,0);
  assert.equal(f.alarms.get(f.work.alarm),resetsAt);
  f.state.time=resetsAt;f.account.usage.used=0;
  await f.work.kick();
  assert.equal(f.calls.length,1);
});
test('running an interval routine early preserves its scheduled time through a restart',async()=>{
  const f=fixture();
  const goal='Every 3 hours, check announcements';
  await f.rpc('workCreate',{goal});
  await f.work.kick();
  const {id,nextAt}=f.list()[0];
  f.state.time+=3600000;
  await f.rpc('workContinue',{id});
  await f.work.kick();
  assert.equal(f.list()[0].nextAt,nextAt);
  assert.equal(f.calls.length,1);
  await f.work.outcome({runId:f.calls[0].runId,outcome:'완료 · 확인했어요.'},{tab:{id:1},documentId:'doc-1'});
  const reopened=fixture({local:f.local});
  reopened.state.time=nextAt;
  await reopened.work.kick();
  assert.equal(reopened.calls.length,1);
  assert.equal(reopened.list()[0].nextAt,nextAt+3*3600000);
});
test('a page cannot finish a project after ownership of the run is lost',async()=>{
  const f=fixture();
  f.account.state='max';
  await f.rpc('workCreate',{goal:'Project: Review the schedule'});
  await f.work.kick();
  const active=f.list()[0].active;
  f.grants.clear();
  await f.work.outcome({runId:active.runId,outcome:'완료 · unconfirmed'},{tab:{id:1},documentId:'doc-1'});
  assert.equal(f.list()[0].active.runId,active.runId);
  assert.equal(f.list()[0].previousTurn,undefined);
});
test('a lost acknowledgement retries the original document and run ID without creating another task tab',async()=>{
  const f=fixture();
  await f.rpc('workCreate',{goal:'Every day at 9 AM check notices'});await f.work.kick();
  f.state.loseAck=true;f.state.time=f.list()[0].nextAt;
  await f.work.kick();assert.ok(f.list()[0].active.delivery);
  await f.work.kick();assert.equal(f.list()[0].active.delivery,undefined);
  assert.equal(f.tabs.size,1);
  assert.equal(f.calls.length,2);
  assert.deepEqual(f.calls[1],f.calls[0]);
});
