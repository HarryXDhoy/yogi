const assert = require('node:assert/strict');
const {webcrypto} = require('node:crypto');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const worker = readFileSync(join(__dirname,'../extension/handoff-permission.js'),'utf8');
function fixture() {
  const base = 'chrome-extension://yogi/';
  const source = {tab:{id:1,windowId:2},documentId:'source-doc',frameId:0,url:'https://source.example/start'};
  const request = {runId:'run-a',step:3};
  const origin = 'https://docs.example.org';
  const permission = {origins:[origin+'/*']};
  const tabs = [], data = new Map(), verified = new Set(), checks = [], scans = [];
  const state = {pending:true,deliveries:0,activeTab:source.tab.id};
  const session = {
    async pendingAccess(from,runId,step) {
      if (state.pending && from.documentId===source.documentId && from.url===source.url &&
          from.tab.id===source.tab.id && from.tab.windowId===source.tab.windowId &&
          runId===request.runId && step===request.step) return {permission,targetTab:2};
      return null;
    },
    async cancelAccess(record) {
      assert.equal(record.targetTab,2);
      assert.equal(record.runId,request.runId);
      assert.equal(record.step,request.step);
      assert.deepEqual(structuredClone(record.source),source);
      const active=state.pending;
      state.pending=false;
      return active;
    },
    async retryAccess(spec) {
      scans.push(structuredClone(spec));
      if (state.pending) { state.deliveries++; state.pending=false; }
    },
  };
  const chrome = {
    runtime:{getURL:path=>base+path},
    storage:{session:{
      get:async key=>({[key]:structuredClone(data.get(key))}),
      set:async values=>{for (const [key,value] of Object.entries(values)) data.set(key,structuredClone(value));},
      remove:async key=>{data.delete(key);},
    }},
    tabs:{
      onRemoved:{addListener() {}},
      get:async id=>({...source.tab,active:state.activeTab===id}),
      create:async opts=>{
        const tab={...opts,id:tabs.length+10};tabs.push(tab);
        if (tab.active) state.activeTab=tab.id;
        return tab;
      },
    },
    permissions:{contains:async spec=>{
      checks.push(structuredClone(spec));
      return JSON.stringify(spec)===JSON.stringify(permission) && verified.has(origin);
    }},
  };
  const context = vm.createContext({chrome,crypto:webcrypto,URL,YogiAgentSession:session});
  vm.runInContext(worker,context);
  const api = context.YogiHandoffPermission;
  async function open() {
    await api.open(request,source);
    const tab = tabs.at(-1);
    const sender = {tab:{id:tab.id,windowId:tab.windowId},frameId:0,documentId:'access-document',url:tab.url};
    const requestId = new URL(tab.url).searchParams.get('request');
    return {sender,requestId,info:{type:'agentAccessInfo',requestId},finish:{type:'agentAccessFinish',requestId,granted:true}};
  }
  return {api,open,request,origin,source,permission,state,tabs,session,verified,checks,scans};
}

test('approval can open only for the exact source, run and handoff step',async()=>{
  const f=fixture();
  for (const [request,source] of [
    [f.request,{...f.source,documentId:'replaced-document'}],
    [f.request,{...f.source,url:'https://source.example/another-page'}],
    [{...f.request,runId:'another-run'},f.source],
    [{...f.request,step:1},f.source],
  ]) await assert.rejects(f.api.open(request,source),{code:'access_expired'});
  assert.equal(f.tabs.length,0);
  const ctx=await f.open();
  assert.equal(f.tabs[0].openerTabId,f.source.tab.id);
  assert.equal(f.tabs[0].windowId,f.source.tab.windowId);
  assert.ok(ctx.requestId);
  assert.deepEqual({...await f.api.handle(ctx.info,ctx.sender)},{origin:f.origin});
  f.state.pending=false;
  await assert.rejects(f.api.handle(ctx.info,ctx.sender),{code:'access_expired'});
});

test('a copied nonce cannot be used from another page, tab, window or frame, or with a foreign ticket',async()=>{
  const f=fixture(), {sender,info,finish}=await f.open();
  f.verified.add(f.origin);
  for (const msg of [info,finish,{...info,type:'agentAccessCancel'}]) {
    for (const other of [{url:f.source.url},{url:sender.url+'#duplicate'},{frameId:1},
      {tab:{...sender.tab,id:321}},{tab:{...sender.tab,windowId:123}}])
      await assert.rejects(f.api.handle(msg,{...sender,...other}),{code:'access_expired'});
    await assert.rejects(f.api.handle({...msg,requestId:'some-other-request'},sender),{code:'access_expired'});
  }
  assert.deepEqual(f.scans,[]);
  assert.equal((await f.api.handle(finish,sender)).granted,true);
});

test('an already granted host resumes in place and a stale source click never steals focus',async()=>{
  const f=fixture();
  f.state.activeTab=5;
  await assert.rejects(f.api.open(f.request,f.source));
  assert.equal(f.tabs.length,0);
  assert.deepEqual(f.scans,[]);
  f.state.activeTab=f.source.tab.id;
  f.verified.add(f.origin);
  assert.equal((await f.api.open(f.request,f.source)).opened,false);
  assert.equal(f.tabs.length,0);
  assert.deepEqual(f.scans,[f.permission]);
  const other=fixture();
  const openings=await Promise.allSettled([other.api.open(other.request,other.source),other.api.open(other.request,other.source)]);
  assert.equal(openings[0].status,'fulfilled');
  assert.equal(openings[1].status,'rejected');
  assert.equal(other.tabs.length,1);
});

test('denial and a grant already revoked in Chrome consume the ticket without resuming',async()=>{
  for (const claimedGrant of [false,true]) {
    const f=fixture(), {finish,sender}=await f.open();
    const result=await f.api.handle({...finish,granted:claimedGrant},sender);
    assert.notEqual(result.granted,true);
    if (!claimedGrant) assert.equal(result.stopped,true);
    assert.deepEqual(f.checks,claimedGrant ? [f.permission,f.permission] : [f.permission]);
    assert.deepEqual(f.scans,[]);
    await assert.rejects(f.api.handle(finish,sender),{code:'access_expired'});
  }
});

test('the explicit stop consumes the same protected permission ticket exactly once',async()=>{
  const f=fixture(), {info,finish,sender}=await f.open();
  assert.equal((await f.api.handle({...info,type:'agentAccessCancel'},sender)).stopped,true);
  assert.equal(f.state.pending,false);
  await assert.rejects(f.api.handle(finish,sender),{code:'access_expired'});
  assert.equal(f.state.deliveries,0);
});

test('grant completion is idempotent even when the browser permission event already delivered the task',async()=>{
  for (const alreadyDelivered of [false,true]) {
    const f=fixture(), {finish,sender}=await f.open();
    f.verified.add(f.origin);
    if (alreadyDelivered) await f.session.retryAccess(f.permission);
    const [first,duplicate]=await Promise.allSettled([f.api.handle(finish,sender),f.api.handle(finish,sender)]);
    assert.equal(first.status,'fulfilled');
    assert.equal(first.value.granted,true);
    assert.equal(duplicate.status,'rejected');
    assert.equal(duplicate.reason.code,'access_expired');
    assert.deepEqual(f.checks,[f.permission,f.permission]);
    assert.deepEqual(f.scans,alreadyDelivered ? [f.permission,f.permission] : [f.permission]);
    assert.equal(f.state.deliveries,1);
  }
});
