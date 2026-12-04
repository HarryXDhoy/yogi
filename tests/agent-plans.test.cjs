const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const source=name=>readFileSync(join(__dirname,'../extension',name),'utf8');
const owner='00000000-0000-4000-8000-000000000001';
const end='2099-12-23T00:00:00Z';
const offer={tier:'max',months:1,amount:300,monthlyBudget:200,productId:'sample-id',url:'https://groble.im/pay/test'};

test('status maps paid billing class to Max and quotes operator terms without publishing checkout identifiers',async()=>{
  const {createHandler}=await import('../supabase/functions/yogi-api/api.mjs');
  const env={SUPABASE_URL:'https://project.example',SUPABASE_PUBLISHABLE_KEYS:'{"default":"test-public"}',
    SUPABASE_SECRET_KEYS:'{"default":"sb_secret_test"}',YOGI_MODEL_API_KEY:'fixture',GROBLE_WEBHOOK_SECRET:'fixture',
    YOGI_AGENT_OFFERS:JSON.stringify({sales:[offer],trials:[{tier:'max',days:2,tasks:3}]})};
  let access={plan:'free',tier:'free',usagePeriod:'day',trialEligible:true,usage:{unit:'tasks',used:1,limit:3,resetsAt:end}};
  const calls=[];
  const handle=createHandler(k=>env[k],async(url,opts)=>{
    const path=new URL(url).pathname;
    if (path==='/auth/v1/user') return Response.json({id:owner,identities:[{provider:'google'}]});
    if (path.endsWith('/yogi_monthly_access')) return Response.json(access);
    calls.push([path,JSON.parse(opts.body)]);
    if (path.endsWith('/yogi_start_agent_trial')) return Response.json(true);
    return Response.json({ref:'fixture-quoted-order-ref'});
  });
  const call=async body=>{
    const res=await handle(new Request('https://project.example/functions/v1/yogi-api',{method:'POST',
      headers:{Authorization:'Bearer fixture'},body:JSON.stringify(body)}));
    return {status:res.status,data:await res.json()};
  };
  let {data}=await call({action:'status'});
  assert.equal(data.usagePeriod,'day');
  assert.equal(data.usage.limit,3);
  const sale={tier:'max',months:1,amount:300,monthlyBudget:200};
  assert.deepEqual(data.sales,[sale]);
  assert.deepEqual(data.trials,[{tier:'max',days:2,tasks:3}]);
  assert.equal((await call({action:'agentCheckout',...sale,amount:1})).status,409);
  assert.equal((await call({action:'agentTrial',tier:'max',days:300,tasks:3})).status,409);
  assert.equal(calls.length,0);
  assert.equal((await call({action:'agentTrial',...data.trials[0]})).status,200);
  const checkout=await call({action:'agentCheckout',...sale});
  assert.equal(checkout.data.url,offer.url+'?ref=fixture-quoted-order-ref');
  assert.deepEqual(calls[1][1],{p_user_id:owner,p_tier:'max',p_product_id:'sample-id',p_amount:300,p_budget:200,p_months:1});
  access={plan:'pro',tier:'max',trial:true,proUntil:end,usage:{unit:'tasks',limit:3,used:0,resetsAt:end}};
  data=(await call({action:'status'})).data;
  assert.equal(data.plan,'max');assert.equal(data.trial,true);assert.deepEqual(data.trials,[]);
});

function resourceApi(fetch) {
  const ctx=vm.createContext({URL,URLSearchParams,crypto,AbortSignal,TextDecoder,Uint8Array,atob,fetch});
  vm.runInContext(source('connected-resources.js'),ctx);
  return ctx.YogiResources;
}

test('MCP reads the selected textual resource using a negotiated session and ignores unrelated SSE messages',async()=>{
  const methods=[];
  const api=resourceApi(async(url,opts)=>{
    assert.equal(url,'https://mcp.example/reader');assert.equal(opts.redirect,'error');assert.equal(opts.credentials,'omit');
    assert.equal(opts.headers.Authorization,'Bearer sample-token');
    if (opts.method==='DELETE') return new Response(null,{status:204});
    const {id,method,params}=JSON.parse(opts.body);methods.push(method);
    if (method==='initialize') return Response.json({id,jsonrpc:'2.0',result:{protocolVersion:'2025-11-25',capabilities:{resources:{}}}},
      {headers:{'Mcp-Session-Id':'fixture-session'}});
    assert.equal(opts.headers['Mcp-Session-Id'],'fixture-session');
    if (method==='notifications/initialized') return new Response(null,{status:202});
    const result=method==='resources/list' ? {resources:[{uri:'doc://selected',name:'My note'}]} :
      {contents:[{uri:'doc://not-selected',text:'unrelated'},{uri:params.uri,text:'Only selected text'}]};
    const data='data: {"method":"notifications/message"}\r\n\r\ndata: '+JSON.stringify({jsonrpc:'2.0',id,result})+'\r\n\r\n';
    return new Response(data,{headers:{'content-type':'text/event-stream'}});
  });
  const custom={url:'https://mcp.example/reader'}, {items}=await api.list(custom,'sample-token');
  const file=await api.contents(custom,'sample-token',items[0]);
  assert.deepEqual({...file},{kind:'text',name:'My note',text:'Only selected text'});
  assert.deepEqual(methods,['initialize','notifications/initialized','resources/list','initialize','notifications/initialized','resources/read']);
});

test('Google Docs uses a fixed API origin, only text export, and refuses an oversized attachment',async()=>{
  let size=5;
  const api=resourceApi(async(url,opts)=>{
    assert.equal(url.origin,'https://www.googleapis.com');assert.equal(opts.headers.Authorization,'Bearer sample');
    if (url.pathname.endsWith('/export')) {
      assert.equal(url.pathname,'/drive/v3/files/id/export');assert.equal(url.searchParams.get('mimeType'),'text/plain');
      return new Response('a'.repeat(size));
    }
    assert.match(url.searchParams.get('q'),/application\/vnd.google-apps.document/);
    return Response.json({files:[{id:'id',name:'Demo'}]});
  });
  const src={id:'docs'}, list=await api.list(src,'sample','a');const item=list.items[0];
  assert.equal((await api.contents(src,'sample',item)).text,'aaaaa');
  size=24001;await assert.rejects(api.contents(src,'sample',item),/첨부/);
});

test('the Calendar picker reuses the initial time and query for subsequent pages',async()=>{
  const calls=[];
  const api=resourceApi(async url=>{
    calls.push(Object.fromEntries(url.searchParams));
    return Response.json({items:[],nextPageToken:calls.length===1 ? 'second' : ''});
  });
  const source={id:'calendar'}, context={};
  const first=await api.list(source,'sample','school','',context);
  await new Promise(resolve=>setTimeout(resolve,5));
  await api.list(source,'sample','school',first.next,context);
  assert.ok(calls[0].timeMin);
  assert.deepEqual(calls[1],{...calls[0],pageToken:'second'});
});

test('picker pages large MCP catalogs without discarding entries or changing server sessions',async()=>{
  const methods=[];
  const url='https://mcp.example/catalog',id='server',source={id,name:'My server',url};
  const rows=Array.from({length:201},(_,i)=>({uri:'doc:'+i,name:'Document '+i}));
  const api=resourceApi(async(endpoint,opts)=>{
    assert.equal(endpoint,url);
    if (opts.method==='DELETE') { methods.push('DELETE');return new Response(null,{status:204}); }
    const {id,method,params}=JSON.parse(opts.body);methods.push(method);
    if (method==='initialize') return Response.json({jsonrpc:'2.0',id,result:{protocolVersion:'2025-11-25',capabilities:{resources:{}}}},
      {headers:{'Mcp-Session-Id':'session-1'}});
    assert.equal(opts.headers['Mcp-Session-Id'],'session-1');
    if (method==='notifications/initialized') return new Response(null,{status:202});
    const result=method==='resources/read' ? {contents:[{uri:params.uri,text:'selected text'}]} :
      params.cursor==='second' ? {resources:[{uri:'doc:last',name:'Last'}]} : {resources:rows,nextCursor:'second'};
    return Response.json({jsonrpc:'2.0',id,result});
  });
  const values={['connection-sources/'+owner]:{[id]:source}};
  const store={get:async k=>({[k]:structuredClone(values[k])}),set:async obj=>Object.assign(values,structuredClone(obj)),
    remove:async keys=>[keys].flat().forEach(k=>delete values[k])};
  const ctx=vm.createContext({URL,crypto,importScripts(){},YogiResources:api,chrome:{storage:{session:store,local:store}},
    YogiMembership:{read:async()=>({owner,session:'login',state:'pro'}),unchanged:async()=>{},check(){},can:()=>true}});
  vm.runInContext(readFileSync(join(__dirname,'../extension/plan-worker.js'),'utf8'),ctx);
  const request=(command,fields={})=>ctx.YogiPlans.settings({command,source:id,session:'login',...fields},{tab:{id:12}});
  const first=await request('list');
  assert.equal(first.items.length,200);
  await assert.rejects(request('list',{cursor:first.next,query:'different'}));
  const overflow=await request('list',{cursor:first.next});
  assert.equal(overflow.items[0].id,'doc:200');
  assert.equal((await request('preview',{item:'doc:200'})).file.text,'selected text');
  const last=await request('list',{cursor:overflow.next});
  assert.deepEqual([...last.items].map(row=>row.id),['doc:last']);
  assert.equal(last.next,'');
  await request('disconnect');
  assert.deepEqual(methods,['initialize','notifications/initialized','resources/list','resources/read','resources/list','DELETE']);
});

test('only a paid account may attach the previewed source back to the same initiating browser document',async()=>{
  const store=()=>{
    const values=new Map();
    return {get:async key=>({[key]:values.get(key)}),set:async entries=>{for(const [k,v] of Object.entries(entries)) values.set(k,v);},
      remove:async keys=>{for(const k of [keys].flat()) values.delete(k);}};
  };
  const local=store(),session=store(),sent=[];
  let plan='pro',actual='https://example.org/notice';
  const settings={tab:{id:81,windowId:4}};
  const ctx=vm.createContext({chrome:{storage:{local,session},runtime:{getURL:s=>'chrome-extension://demo/'+s},
    tabs:{create:async()=>({id:81}),update:async()=>{},sendMessage:async(tab,msg,binding)=>{
      assert.equal(tab,17);assert.equal(binding.documentId,'initial');
      if (msg.type==='routeProbe') return {url:actual};
      sent.push(msg);return {accepted:true};
    }}},importScripts(){},URL,crypto,YogiMembership:{read:async()=>({state:plan,owner,session:'login'}),unchanged:async()=>{},check(){},
      publicView:({state})=>({state}),can:v=>['pro','max'].includes(v.state)},YogiResources:{apps:{docs:{}},
      list:async()=>({items:[{id:'a',name:'Document'}],next:''}),
      contents:async()=>({kind:'text',name:'Document',text:'The selected source'})}});
  vm.runInContext(source('plan-worker.js'),ctx);
  await local.set({['connection-sources/'+owner]:{docs:{id:'docs',name:'Google Docs'}}});
  await session.set({'connection-token/login/docs':'sample'});
  const view=async(command,args={})=>ctx.YogiPlans.settings({command,source:'docs',session:'login',...args},settings);
  await ctx.YogiPlans.pick({tab:{id:17,windowId:4},documentId:'initial',url:actual});
  assert.equal((await view('view')).picking,true);
  await view('list');
  await assert.rejects(view('preview',{item:'unknown'}));
  await view('preview',{item:'a'});
  actual='https://example.org/another-notice';
  await assert.rejects(view('attach',{item:'a'}));
  actual='https://example.org/notice';plan='free';
  await assert.rejects(view('attach',{item:'a'}));assert.equal(sent.length,0);
  plan='max';await view('attach',{item:'a'});
  assert.deepEqual({...sent[0].file},{kind:'text',name:'Document',text:'The selected source'});
  await assert.rejects(view('attach',{item:'a'}));
});

test('closing an unpaid checkout makes a single return offer for that account without reopening checkout',async()=>{
  const values={},single={get:async k=>({[k]:values[k]}),set:async x=>Object.assign(values,x),
    remove:async keys=>[keys].flat().forEach(k=>delete values[k])};
  const sales=[{tier:'max',months:1,amount:300,monthlyBudget:200}];let closed,opens=0;
  const ctx=vm.createContext({chrome:{storage:{session:single,local:single},tabs:{onRemoved:{addListener:cb=>{closed=cb;}},
    create:async()=>({id:++opens})}},importScripts(){},YogiResources:{apps:{}},
    YogiMembership:{read:async()=>({state:'free',owner,session:'login',sales}),check(){},can:()=>false,unchanged:async()=>{},publicView:()=>({state:'free'})},
    YogiAccount:{planAction:async()=>offer.url}});
  vm.runInContext(source('plan-worker.js'),ctx);
  const command=(command,fields={})=>ctx.YogiPlans.settings({command,session:'login',...fields},{tab:{id:88,windowId:4}});
  await command('buy',{offer:sales[0]});assert.equal(opens,1);
  closed(1);await new Promise(resolve=>setImmediate(resolve));
  assert.equal((await command('view')).followup,'max');
  assert.deepEqual(await Promise.all([command('seen'),command('seen')]),[true,false]);
  assert.equal((await command('view')).followup,null);
  await command('buy',{offer:sales[0]});closed(2);await new Promise(resolve=>setImmediate(resolve));
  assert.equal((await command('view')).followup,null);assert.equal(opens,2);
});

test('a trial user can revisit an abandoned checkout and a settled subscription clears its pending offer',async()=>{
  const key='checkout-followup/'+owner;
  const values={[key]:{status:'pending',tier:'max'}};
  const store={get:async k=>({[k]:values[k]}),set:async x=>Object.assign(values,x)};
  const account={owner,state:'pro',trial:true,session:'login',sales:[offer],trials:[]};
  const ctx=vm.createContext({chrome:{storage:{local:store,session:store}},importScripts(){},YogiResources:{apps:{}},
    YogiMembership:{read:async()=>account,check(){},can:()=>true,publicView:()=>account}});
  vm.runInContext(source('plan-worker.js'),ctx);
  const request=command=>ctx.YogiPlans.settings({command,session:'login'},{tab:{id:15}});
  assert.equal((await request('view')).followup,'max');
  account.trial=false;
  assert.equal((await request('view')).followup,null);
  account.state='free';
  assert.equal((await request('view')).followup,null);
});
