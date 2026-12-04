const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync,writeFileSync,readdirSync,mkdtempSync,cpSync,rmSync,symlinkSync} = require('node:fs');
const {join} = require('node:path');
const {tmpdir} = require('node:os');
const {spawnSync} = require('node:child_process');
const {webcrypto,randomUUID,createHash} = require('node:crypto');
const vm = require('node:vm');
const root = join(__dirname,'..');
const source = readFileSync(join(root,'extension/account.js'),'utf8');
const planner = readFileSync(join(root,'extension/agent-model.js'),'utf8');
const project = 'https://yogi.example';
const id = 'pkdhonmhnimkehmfdklgkgjieaeiiolc';
const callback = 'https://'+id+'.chromiumapp.org/supabase';
const key = 'sb_publishable_publicexample123';
function pending() {
  let resolve;
  const promise = new Promise(r => {resolve = r;});
  return {promise,resolve};
}
function json(body,status=200) { return Response.json(body,{status}); }

test('Google session exposes only supported monthly KRW offers including a server with no pricing field',async()=>{
  const a=setup(), w=a.worker;
  await w.signIn();
  const base=await (await a.status()).json();
  assert.equal((await w.status()).monthlyPriceKrw,null);
  for (const offer of [null,{currency:'USD',amount:4900,intervalMonths:1},
        {currency:'KRW',amount:'4900',intervalMonths:1},{currency:'KRW',amount:4900,intervalMonths:12}]) {
    a.status=()=>json({...base,offer});
    const view=await w.status();
    assert.equal(view.state,'free');
    assert.equal(view.monthlyPriceKrw,null);
  }
  a.status=()=>json({...base,offer:{currency:'KRW',amount:4900,intervalMonths:1,allowance:{limit:70,unit:'tasks',private:'secret'},extra:'private'}});
  const view=await w.status();
  assert.equal(view.monthlyPriceKrw,4900);
  assert.deepEqual({...view.proAllowance},{limit:70,unit:'tasks'});
  assert.ok(!JSON.stringify(view).includes('private'));
  await w.checkout(view.monthlyPriceKrw,view.proAllowance);
  assert.deepEqual(a.requests.at(-1).req,{monthlyQuota:true,includedAI:true,expectedPriceKrw:4900,expectedAllowance:{limit:70,unit:'tasks'},action:'checkout'});
});
function setup({store = {},config = {supabaseUrl:project,publishableKey:key}}={}) {
  const api = {store,requests:[],popups:[],user:randomUUID(),next:1};
  const tokens = () => ({access_token:'access-'+api.next,refresh_token:'refresh-'+api.next++,expires_in:3600,
    user:{id:api.user,email:'private@example.invalid'},provider_token:'google-token'});
  api.tokenResponse = () => json(tokens());
  api.redirect = () => callback+'?code=opaque-authorization-code';
  api.status = () => json({includedAI:true,monthlyQuota:true,plan:'free',proUntil:null,defaultModel:'free-model',
    usage:{used:3,limit:10,unit:'tasks',resetsAt:'2099-12-01T00:00:00Z',private:'secret'},
    secretExtra:'filtered-out'});
  api.checkout = () => json({url:'https://www.groble.im/pay/order?ref=abc'});
  api.oauthRefresh = () => api.tokenResponse();
  api.step = req => json({answer:{observationId:req.payload.observationId,action:'done',targetId:'',
    value:'결과',guide:'찾았어요',reason:'확인했어요'},model:'trial-model',usedImage:!!req.image});
  api.restart = () => {
    const chrome = {
      identity:{
        getRedirectURL:(s) => 'https://'+id+'.chromiumapp.org/'+s,
        launchWebAuthFlow:async options => {api.popups.push(options);return api.redirect();},
      },
      storage:{local:{
        setAccessLevel:async level => {api.level=level.accessLevel;},
        get:async name => structuredClone({[name]:api.store[name]}),
        set:async value => Object.assign(api.store,structuredClone(value)),
        remove:async name => {delete api.store[name];},
      }},
    };
    const ctx = vm.createContext({chrome,YogiAccountConfig:config,URL,URLSearchParams,crypto:webcrypto,AbortSignal,AbortController,
      TextEncoder,atob,btoa,Uint8Array,fetch:async (url,options) => {
        assert.equal(new URL(url).origin,project);
        assert.equal(options.redirect,'error');assert.equal(options.credentials,'omit');
        assert.equal(options.headers.apikey,key);
        const req=JSON.parse(options.body);
        api.requests.push({url,req,token:options.headers.Authorization,signal:options.signal});
        if(url.includes('grant_type=pkce')) return api.tokenResponse();
        if(url.includes('grant_type=refresh_token')) return api.oauthRefresh();
        if(url.includes('/auth/v1/logout?scope=local')) return new Response(null,{status:204});
        if (new URL(url).pathname === '/rest/v1/rpc/yogi_sync_history') {
          assert.match(options.headers.Authorization,/^Bearer access-/);
          return api.history(req);
        }
        assert.equal(new URL(url).pathname,'/functions/v1/yogi-api');
        assert.match(options.headers.Authorization,/^Bearer access-/);
        return api[req.action](req);
      }});
    vm.runInContext(planner,ctx); vm.runInContext(source,ctx);
    return ctx.YogiAccount;
  };
  api.worker=api.restart();
  return api;
}
test('Google PKCE login, stored session on worker restart, presentation data excludes OAuth secrets', async () => {
  const a=setup(), w=a.worker;
  assert.equal((await w.status()).state,'signed_out');
  const [s,t]=await Promise.all([w.signIn(),w.signIn()]);
  assert.deepEqual(s,t);
  assert.equal(s.state,'free');
  assert.deepEqual({...s.usage},{used:3,limit:10,unit:'tasks',resetsAt:'2099-12-01T00:00:00Z'});
  assert.equal(a.level,'TRUSTED_CONTEXTS');assert.equal(a.popups.length,1);
  const url=new URL(a.popups[0].url), params=url.searchParams;
  assert.equal(url.origin,project);assert.equal(params.get('provider'),'google');
  assert.equal(params.get('redirect_to'),callback);assert.equal(params.get('code_challenge_method'),'s256');
  const exchange=a.requests.find(r=>r.url.includes('grant_type=pkce')).req;
  assert.equal(exchange.auth_code,'opaque-authorization-code');
  assert.equal(params.get('code_challenge'),createHash('sha256').update(exchange.code_verifier).digest('base64url'));
  assert.equal((await a.restart().status()).state,'free');
  assert.equal(await a.restart().accountKey(),await w.accountKey());
  assert.equal(await w.userId(),a.user);
  assert.ok(!JSON.stringify(a.store).match(/google-token|private@example|opaque-authorization-code|code_verifier/));
  assert.ok(!JSON.stringify(s).match(/access-|refresh-|filtered-out|loginKey|userId/));
});
test('history RPC only sends conversation fields under the current user and does not expose database credentials',async()=>{
  const a=setup(), w=a.worker, runId=randomUUID(), replyId=randomUUID();
  const row={id:runId,at:Date.now(),question:'글을 읽어줘',image:'do not sync',
    replies:[{id:replyId,guide:'읽었어요',reason:'요청',draft:'초안🌙\ud83d\u0000',url:'do not sync'}]};
  const clean={id:runId,threadId:runId,at:row.at,question:row.question,
    replies:[{id:replyId,guide:'읽었어요',reason:'요청',draft:'초안🌙\ufffd\ufffd'}],outcome:''};
  const body={items:[row],deletedRunIds:[randomUUID()],deletedThreadIds:[],userId:randomUUID(),token:'do not sync'};
  await assert.rejects(w.syncHistory(a.user,body),{code:'login'});
  await w.signIn();
  a.history=req=>json({items:[{...req.p_items[0],authorization:'private'}],userId:'private'});
  const before=a.requests.length;
  await assert.rejects(w.syncHistory(randomUUID(),body),{code:'stale'});
  await assert.rejects(w.syncHistory(a.user,{items:[],deletedRunIds:['bad-id']}),{code:'invalid'});
  assert.equal(a.requests.length,before);
  const view=await w.syncHistory(a.user,body), last=a.requests.at(-1);
  assert.deepEqual(JSON.parse(JSON.stringify(view)),{items:[clean]});
  assert.deepEqual(last.req,{p_items:[clean],p_deleted_runs:body.deletedRunIds,p_deleted_threads:[]});
  assert.equal(last.url,project+'/rest/v1/rpc/yogi_sync_history');
  assert.equal(last.token,'Bearer '+a.store.yogiCloudSession.accessToken);
});

test('history refreshes an expired JWT once and rejects malformed snapshots without clearing the cache',async()=>{
  const a=setup(), w=a.worker;
  await w.signIn();
  let attempts=0;
  a.history=()=>++attempts===1 ? json({code:'PGRST301'},401) : json({items:[]});
  assert.equal((await w.syncHistory(a.user)).items.length,0);
  assert.equal(attempts,2);
  assert.equal(a.requests.filter(r=>r.url.includes('grant_type=refresh_token')).length,1);
  a.history=()=>json({items:[{id:'malformed'}]});
  await assert.rejects(w.syncHistory(a.user),{code:'invalid'});
  a.history=()=>json({message:'private database error'},503);
  await assert.rejects(w.syncHistory(a.user),e=>e.code==='network' && !e.message.includes('database'));
  assert.equal(await w.userId(),a.user);
});

test('logout cancels a history download even after signing back in and discards a response for a replaced session',async()=>{
  const a=setup(), w=a.worker; await w.signIn();
  for (const logout of [true,false]) {
    const started=pending(), finish=pending();
    a.history=()=>{started.resolve();return finish.promise;};
    const request=w.syncHistory(a.user);
    await started.promise;
    const signal=a.requests.at(-1).signal;
    if (logout) {
      await w.signOut(); assert.ok(signal.aborted); await w.signIn();
    } else {
      a.store.yogiCloudSession={...a.store.yogiCloudSession,loginKey:randomUUID(),userId:randomUUID()};
    }
    finish.resolve(json({items:[]}));
    await assert.rejects(request,{code:'stale'});
  }
});
test('wrong OAuth callback, duplicate code and unfinished login cannot write an access token',async()=>{
  for (const end of ['https://evil.example/supabase?code=a',callback+'-another-path?code=a',callback+'?code=a&code=b',
                      callback+'?code=a#access_token=no',callback+'?error=access_denied',undefined]) {
    const a=setup(); a.redirect=()=>end;
    await assert.rejects(a.worker.signIn(),e=>['login','cancelled'].includes(e.code));
    assert.equal(await a.worker.accountKey(),''); assert.equal(a.requests.length,0);
  }
});
test('logout aborts a pending sign-in or model, and a subsequent login has independent session identity',async()=>{
  const a=setup(), w=a.worker;
  const opened=pending(), release=pending();
  a.redirect=()=>{opened.resolve();return release.promise;};
  const first=w.signIn();await opened.promise;
  await w.signOut();
  release.resolve(callback+'?code=cancelled');
  await assert.rejects(first,{code:'stale'});assert.equal(a.requests.length,0);
  a.redirect=()=>callback+'?code=fresh';
  await w.signIn(); const firstKey=await w.accountKey(), firstUser=await w.userId();
  const modelStarted=pending(), result=pending();
  a.step=()=>{modelStarted.resolve(); return result.promise;};
  const execution=w.model({observationId:randomUUID()});
  await modelStarted.promise;
  await w.signOut();
  assert.ok(a.requests.find(r=>r.req.action==='step').signal.aborted);
  a.user=randomUUID(); await w.signIn();
  result.resolve(json({model:'late'}));
  await assert.rejects(execution,{code:'stale'});
  assert.notEqual(await w.accountKey(),firstKey); assert.notEqual(await w.userId(),firstUser);
  assert.ok(a.requests.some(r=>r.url.endsWith('/auth/v1/logout?scope=local')));
});
test('concurrent status calls share a single expiry refresh; temporary failure preserves the session',async()=>{
  const a=setup(); await a.worker.signIn();
  a.store.yogiCloudSession.expiresAt=Date.now()-1;
  const w=a.restart();
  await Promise.all([w.status(),w.status(),w.status()]);
  assert.equal(a.requests.filter(r=>r.url.includes('grant_type=refresh_token')).length,1);
  assert.ok(a.requests.filter(r=>r.req.action==='status').slice(-3).every(r=>r.token==='Bearer access-2'));
  a.store.yogiCloudSession.expiresAt=Date.now()-1;
  a.oauthRefresh=()=>json({private:'detail'},503);
  const unavailable=await w.status();
  assert.equal(unavailable.state,'unavailable');assert.equal(unavailable.issue,'network');
  assert.equal(await w.userId(),a.user);
  a.oauthRefresh=()=>json({private:'detail'},400);
  assert.equal((await w.status()).state,'signed_out');assert.equal(await w.accountKey(),'');
});
test('401 refreshes once, provider rotation for a different user is rejected, 429 never logs out',async()=>{
  const a=setup(),w=a.worker;
  await w.signIn();
  let count=0; const status=a.status;
  a.status=()=> ++count === 1 ? json({code:'login'},401) : status();
  assert.equal((await w.status()).state,'free'); assert.equal(count,2);
  a.status=()=>json({code:'limit',message:'untrusted'},429);
  const throttled=await w.status();
  assert.equal(throttled.state,'unavailable');assert.equal(throttled.issue,'service_busy');
  assert.ok(!JSON.stringify(throttled).includes('untrusted'));
  assert.ok(await w.accountKey());
  a.user=randomUUID(); a.status=()=>json({code:'login'},401);
  assert.equal((await w.status()).state,'signed_out');
});
test('only HTTPS Groble checkout addresses and results from the same model observation are accepted',async()=>{
  const a=setup(),w=a.worker; await w.signIn();
  assert.equal((await w.checkout()).url,'https://www.groble.im/pay/order?ref=abc');
  assert.equal(a.requests.find(r=>r.req.action==='checkout').req.includedAI,true);
  for(const url of ['https://www.groble.im.evil.example','https://name@groble.im/a','http://groble.im',
                    'https://groble.im:4040','javascript:alert(1)']){
    a.checkout=()=>json({url}); await assert.rejects(w.checkout(),{code:'invalid'});
  }
  const p={observationId:randomUUID(),observation:['결과'],goal:'보기',history:[],candidates:[]};
  assert.equal((await w.model(p)).reply.action,'done');
  assert.equal(a.requests.find(r=>r.req.action==='step').req.includedAI,true);
  a.step=()=>json({answer:{observationId:randomUUID(),action:'done',targetId:'',value:'결과',guide:'결과',reason:'결과'},
    model:'trial-model',usedImage:false});
  await assert.rejects(w.model(p),{code:'target_mismatch'});
});
test('unconfigured builds and server-private keys never open OAuth or a network connection',async()=>{
  for(const config of [{},{supabaseUrl:project,publishableKey:'sb_secret_wrong'},
    {supabaseUrl:'https://user@bad.example',publishableKey:key},{supabaseUrl:'http://bad.example',publishableKey:key}]){
    const a=setup({config});
    assert.equal((await a.worker.status()).state,'setup');
    await assert.rejects(a.worker.signIn(),{code:'setup'});await assert.rejects(a.worker.checkout(),{code:'setup'});
    assert.equal(a.requests.length,0);assert.equal(a.popups.length,0);
  }
});
test('release configuration accepts only public values and grants exactly the active Supabase origin',()=>{
  const folder=mkdtempSync(join(tmpdir(),'yogi-build-'));
  try {
    for(const f of ['manifest.json','account-config.js']) cpSync(join(root,'extension',f),join(folder,f));
    const run=(url,k)=>spawnSync('python3',[join(root,'scripts/configure_account.py'),'--extension-dir',folder,'--url',url,'--key',k],{encoding:'utf8'});
    for(const url of ['https://yogi.example','https://release.example/']) assert.equal(run(url,key).status,0);
    const read=f=>readFileSync(join(folder,f),'utf8');
    assert.deepEqual(JSON.parse(read('manifest.json')).host_permissions,['https://release.example/*']);
    const before=read('account-config.js');
    const jwt=role=>['e30',Buffer.from(JSON.stringify({role})).toString('base64url'),'x'].join('.');
    for(const [url,k] of [[project,jwt('service_role')],[project,'sb_secret_secret'],['http://bad.example',key],[project+'?invalid',key]]){
      assert.notEqual(run(url,k).status,0);
      assert.equal(read('account-config.js'),before);
    }
    assert.equal(run(project,jwt('anon')).status,0);
    const ref='aaabbbcccdddeeefffgg';
    const legacy='e30.'+Buffer.from(JSON.stringify({role:'anon',ref})).toString('base64url')+'.x';
    assert.equal(run('https://'+ref+'.supabase.co',legacy).status,0);
    const valid=read('account-config.js');
    assert.notEqual(run('https://anotherproject.supabase.co',legacy).status,0);
    assert.equal(read('account-config.js'),valid);
    assert.equal(run('https://auth.custom.example',legacy).status,0);
  } finally {rmSync(folder,{recursive:true,force:true});}
});
test('offline readiness checks the installed folder or chosen ZIP without leaking settings or changing files',()=>{
  const tmp=mkdtempSync(join(tmpdir(),'yogi-readiness-'));
  try {
    const folder=join(tmp,'extension'), archive=join(tmp,'release.zip'), envFile=join(tmp,'server.env');
    cpSync(join(root,'extension'),folder,{recursive:true});
    const run=(...args)=>spawnSync('python3',[join(root,'scripts/configure_account.py'),'--extension-dir',folder,...args],{encoding:'utf8'});
    const check=(...args)=>run('--check','--env-file',envFile,...args);
    const before=readFileSync(join(folder,'account-config.js'),'utf8');
    const empty=check();
    assert.equal(empty.status,1);
    assert.match(empty.stdout,/서버 .env 파일이 없습니다/);
    assert.match(empty.stdout,/GROBLE_WEBHOOK_SECRET — 미입력/);
    assert.equal(run('--url',project,'--key',key,'--zip',archive).status,0);
    const all=['YOGI_DEFAULT_MODEL','YOGI_PRO_MODEL','YOGI_MODEL_API_KEY','GROBLE_CHECKOUT_URL','GROBLE_PRODUCT_ID','GROBLE_PRICE_KRW','GROBLE_WEBHOOK_SECRET'];
    const entries=['private-trial-model','gpt-6.2-sol','unique-key-do-not-print','https://groble.im/unique-private-url','private-test-product','4900','unique-webhook-secret'];
    const configured=all.map((name,i)=>name+'="'+entries[i]+'"').join('\n');
    writeFileSync(envFile,configured);
    const complete=check('--zip',archive);
    assert.equal(complete.status,0,complete.stderr);
    for (const name of all) assert.ok(complete.stdout.includes(name+' — 입력됨'));
    for (const secret of [entries[0],entries[2],entries[3],entries[4],entries[6],project,key]) assert.ok(!(complete.stdout+complete.stderr).includes(secret));
    for (const incompatible of ['YOGI_PRO_MONTHLY_TASKS=20','YOGI_PRO_MONTHLY_BUDGET_KRW=5000','GROBLE_PRICE_KRW=9900',
      'YOGI_PRO_INPUT_KRW_PER_MILLION=0','YOGI_MODEL_BASE_URL=https://custom.example/v1','YOGI_PRO_PRICED_MODEL=other']) {
      writeFileSync(envFile,configured+'\n'+incompatible);
      assert.equal(check('--zip',archive).status,1,incompatible);
    }
    writeFileSync(envFile,configured.replace('gpt-6.2-sol',''));
    const missingPro=check('--zip',archive);
    assert.equal(missingPro.status,1);
    assert.match(missingPro.stdout,/YOGI_PRO_MODEL — 미입력/);
    writeFileSync(envFile,configured.replace('private-trial-model','gpt-6.2-sol'));
    assert.equal(check('--zip',archive).status,0);
    const catalogOnly = [
      'YOGI_MODEL_API_KEY=fixture-private-model-key',
      'GROBLE_WEBHOOK_SECRET=fixture-private-webhook',
      'YOGI_AGENT_OFFERS=\'' + JSON.stringify({sales:[{tier:'max',months:12,amount:10000,monthlyBudget:100,
        productId:'private-product',url:'https://groble.im/private-catalog-path'}],trials:[]}) + '\'',
    ].join('\n');
    writeFileSync(envFile,catalogOnly);
    const catalogCheck=check('--zip',archive);
    assert.equal(catalogCheck.status,0,catalogCheck.stdout);
    assert.match(catalogCheck.stdout,/판매 조건 1개/);
    assert.doesNotMatch(catalogCheck.stdout,/fixture-private|private-product|private-catalog-path/);
    writeFileSync(envFile,catalogOnly.replace('GROBLE_WEBHOOK_SECRET=fixture-private-webhook','GROBLE_WEBHOOK_SECRET='));
    assert.equal(check('--zip',archive).status,1);
    writeFileSync(envFile,catalogOnly.replace('"amount":10000','"amount":-1'));
    assert.equal(check('--zip',archive).status,1);
    writeFileSync(envFile,'YOGI_MODEL_API_KEY=example\nYOGI_AGENT_OFFERS={"sales":[],"trials":[]}');
    assert.equal(check('--zip',archive).status,0);
    writeFileSync(envFile,'YOGI_MODEL_API_KEY="" # 아직 비어 있음\n');
    const partial=check('--zip',archive);
    assert.equal(partial.status,1);
    assert.match(partial.stdout,/YOGI_MODEL_API_KEY — 미입력/);
    assert.equal(readFileSync(join(folder,'account-config.js'),'utf8'),before);
  } finally {rmSync(tmp,{recursive:true,force:true});}
});
test('release ZIP is reproducible, carries only runtime assets, and preserves the previous ZIP after a bad build',()=>{
  const tmp=mkdtempSync(join(tmpdir(),'yogi-archive-'));
  try {
    const folder=join(tmp,'extension'), archive=join(tmp,'release.zip');
    cpSync(join(root,'extension'),folder,{recursive:true});
    writeFileSync(archive,'previous release');
    const script=join(root,'scripts/configure_account.py');
    const run=(...args)=>spawnSync('python3',[script,'--extension-dir',folder,...args],{encoding:'utf8',
      env:{...process.env,SUPABASE_URL:'',SUPABASE_PUBLISHABLE_KEY:''}});
    assert.notEqual(run('--zip',archive).status,0);
    assert.equal(readFileSync(archive,'utf8'),'previous release');
    const initial=readFileSync(join(folder,'account-config.js'),'utf8');
    const files=readdirSync(folder,{recursive:true,withFileTypes:true}).filter(f=>f.isFile() && !f.name.startsWith('.'))
      .map(f=>'extension/'+join(f.parentPath || f.path,f.name).slice(folder.length+1).replaceAll('\\','/')).sort();
    writeFileSync(join(folder,'.env'),'PRIVATE_TEST_VALUE');
    writeFileSync(join(folder,'unused-debug.js'),'PRIVATE_TEST_VALUE');
    const opts=['--url',project,'--key',key,'--zip',archive];
    const built=run(...opts);
    assert.equal(built.status,0,built.stderr);
    assert.equal(readFileSync(join(folder,'account-config.js'),'utf8'),initial);
    const inspect=spawnSync('python3',['-c',[
      "import json, sys, zipfile",
      "with zipfile.ZipFile(sys.argv[1]) as z:",
      " print(json.dumps({'files': z.namelist(), 'config': z.read('extension/account-config.js').decode(), 'manifest': json.loads(z.read('extension/manifest.json'))}))"
    ].join('\n'),archive],{encoding:'utf8'});
    assert.equal(inspect.status,0,inspect.stderr);
    const contents=JSON.parse(inspect.stdout);
    assert.deepEqual(contents.files,files);
    assert.ok(contents.config.includes(key) && contents.config.includes(project));
    assert.deepEqual(contents.manifest.host_permissions,[project+'/*']);
    const storeArchive=join(tmp,'store.zip');
    const store=run('--url',project,'--key',key,'--webstore','--zip',storeArchive);
    assert.equal(store.status,0,store.stderr);
    const storeCheck=spawnSync('python3',['-c',[
      'import json, sys, zipfile',
      'with zipfile.ZipFile(sys.argv[1]) as z, zipfile.ZipFile(sys.argv[2]) as direct:',
      ' assert sorted(z.namelist()) == sorted(p.removeprefix("extension/") for p in direct.namelist())',
      ' manifest=json.loads(direct.read("extension/manifest.json")); assert manifest.pop("key")',
      ' assert json.loads(z.read("manifest.json")) == manifest',
      ' assert all(z.read(p)==direct.read("extension/"+p) for p in z.namelist() if p!="manifest.json")',
    ].join('\n'),storeArchive,archive],{encoding:'utf8'});
    assert.equal(storeCheck.status,0,storeCheck.stderr);
    const bytes=readFileSync(archive);
    assert.equal(run(...opts).status,0);assert.deepEqual(readFileSync(archive),bytes);
    const bad=run('--url',project,'--key','sb_secret_private_123456789','--zip',archive);
    assert.notEqual(bad.status,0);assert.ok(!bad.stderr.includes('private_123456789'));
    assert.deepEqual(readFileSync(archive),bytes);
    const editor=join(folder,'typing.js');
    writeFileSync(editor,'const unintended="sb_secret_private_123456789";');
    assert.notEqual(run(...opts).status,0);
    assert.deepEqual(readFileSync(archive),bytes);
    rmSync(editor);symlinkSync(join(tmp,'release.zip'),editor);
    assert.notEqual(run(...opts).status,0);
    assert.deepEqual(readFileSync(archive),bytes);
    rmSync(editor);cpSync(join(root,'extension/typing.js'),editor);
    assert.equal(run('--url',project,'--key',key).status,0);
    const env={...process.env};delete env.SUPABASE_URL;delete env.SUPABASE_PUBLISHABLE_KEY;
    const second=spawnSync('python3',[script,'--extension-dir',folder,'--zip',archive],{encoding:'utf8',env});
    assert.equal(second.status,0,second.stderr);
    assert.deepEqual(readFileSync(archive),bytes);
  } finally {rmSync(tmp,{recursive:true,force:true});}
});

test('Google login survives hosted service setup failure and a retry can resolve the account without another popup',async()=>{
  const a=setup(),status=a.status;
  a.status=()=>json({code:'setup',message:'private operator detail'},503);
  const view=await a.worker.signIn();
  assert.equal(view.state,'unavailable');assert.equal(view.issue,'setup');
  assert.ok(!JSON.stringify(view).includes('private'));
  assert.equal(await a.worker.userId(),a.user);
  a.status=status;
  assert.equal((await a.restart().status()).state,'free');
  assert.equal(a.popups.length,1);
});

test('monthly accounts reject older and malformed access and send only the current task binding',async()=>{
  const a=setup();
  const current=await (await a.status()).json();
  await a.worker.signIn();
  for (const old of [{plan:'trial',includedAI:true},{...current,monthlyQuota:false},
    {...current,usage:{used:1,limit:10,resetsAt:'bad'}},{...current,usage:{...current.usage,limit:11}},
    {...current,plan:'pro',proUntil:null}]){
    a.status=()=>json(old);
    assert.equal((await a.worker.status()).state,'unavailable');
  }
  a.status=()=>json({...current,offer:{amount:4900,currency:'KRW',intervalMonths:1}});
  assert.equal((await a.worker.status()).monthlyPriceKrw,null);
  const taskId=randomUUID(), taskGoal='확인';
  const page={observationId:randomUUID(),goal:taskGoal,observation:['결과'],history:[],candidates:[]};
  assert.equal((await a.worker.model(page,{taskId,taskGoal,apiKey:'untrusted'})).reply.action,'done');
  assert.deepEqual(a.requests.at(-1).req,{action:'step',includedAI:true,monthlyQuota:true,taskId,taskGoal,payload:page});
  a.step=()=>json({code:'monthly_limit'},429);
  await assert.rejects(a.worker.model(page,{taskId,taskGoal}),{code:'monthly_limit'});
});

test('quota errors distinguish actual exhaustion from a step that cannot fit the remaining allowance',async()=>{
  const a=setup(), taskId=randomUUID(), taskGoal='확인';
  await a.worker.signIn();
  const page={observationId:randomUUID(),goal:taskGoal,observation:[],history:[],candidates:[]};
  for (const [quotaState,message] of [
    ['free_exhausted',/0%.*무료 사용량을 다 썼어요/],
    ['pro_budget_exhausted',/0%.*Pro 사용량을 다 썼어요/],
    ['pro_tasks_exhausted',/0%.*Pro 사용량을 다 썼어요/],
    ['no_allowance',/Pro 사용량이 없어요/],
    ['insufficient_budget',/이번 단계를 진행하기에 부족/],
    ['unknown',/이번 단계를 진행하기에 부족/],
  ]) {
    a.step=()=>json({code:'monthly_limit',quotaState,message:'private server detail'},429);
    await assert.rejects(a.worker.model(page,{taskId,taskGoal}),{code:'monthly_limit',message});
  }
  for (const [status,serverCode,expected] of [
    [429,'limit','service_busy'],[429,'unknown','service_busy'],[503,'provider_busy','provider_busy'],
    [503,'provider_billing','provider_billing'],[503,'auth_busy','auth_busy'],[429,'task_limit','task_limit'],
  ]) {
    let steps=0;
    a.step=()=>{ steps++;return json({code:serverCode,message:'private server detail'},status); };
    await assert.rejects(a.worker.model(page,{taskId,taskGoal}),err=>{
      assert.equal(err.code,expected);
      assert.doesNotMatch(err.message,/사용 한도|다 썼어요|private server detail/);
      return true;
    });
    assert.equal(steps,1);
  }
});

test('annual checkout binds a verified twelve-month charge to a one-month KRW allowance',async()=>{
  const a=setup(),w=a.worker;
  await w.signIn();
  const base=await (await a.status()).json();
  const stock={currency:'KRW',amount:53900,intervalMonths:12,allowanceIntervalMonths:1,allowance:{unit:'krw',limit:4500}};
  for (const broken of [{currency:'USD'},{intervalMonths:1},{allowanceIntervalMonths:12},{allowanceIntervalMonths:undefined},
    {allowance:{unit:'tasks',limit:10}},{amount:0},{amount:53900.5}]) {
    a.status=()=>json({...base,annualOffer:{...stock,...broken}});
    assert.equal((await w.status()).annualOffer,null);
  }
  a.status=()=>json({...base,annualOffer:{...stock,extra:'private'}});
  const view=await w.status();
  assert.deepEqual({...view.annualOffer},{priceKrw:53900,monthlyBudgetKrw:4500});
  const budget={unit:'krw',limit:view.annualOffer.monthlyBudgetKrw};
  await assert.rejects(w.checkout(view.annualOffer.priceKrw,budget,12),e=>e.code==='price_changed');
  a.checkout=()=>json({url:'https://www.groble.im/pay/annual?ref=example',intervalMonths:12});
  assert.equal((await w.checkout(53900,budget,12)).url,'https://www.groble.im/pay/annual?ref=example');
  assert.deepEqual(a.requests.at(-1).req,{action:'checkout',monthlyQuota:true,includedAI:true,intervalMonths:12,expectedPriceKrw:53900,expectedAllowance:budget});
  await assert.rejects(w.checkout(53900,budget,1),e=>e.code==='price_changed');
});

test('a requested Decisions action requires a valid receipt and exact scroll amount, including with an older server',async()=>{
  const a=setup(),w=a.worker;await w.signIn();
  const payload={observationId:randomUUID(),goal:'Read further',observation:['Page'],history:[],
    candidates:[{id:'1',role:'scrollbar',name:'Page',actions:['scroll']}]};
  const response={answer:{observationId:payload.observationId,action:'scroll',targetId:'1',value:'down',guide:'Scroll',reason:'Read further.'},
    model:'work model',usedImage:false};
  a.step=req=>{assert.equal(req.decisionRequired,true);return json(response);};
  const ask=()=>w.model(payload,{taskId:randomUUID(),taskGoal:payload.goal,requireDecisions:true});
  await assert.rejects(ask(),{code:'decision_unavailable'});
  response.decision={engine:'decisions',model:'gpt-6-luna',selected:'scroll_candidate_1_2',requestId:'req_example',
    goalProbability:0.01,progressProbability:0.7};
  await assert.rejects(ask(),{code:'decision_invalid'});
  response.decision.scrollPages=0.35;
  const {reply}=await ask();
  assert.equal(reply.scrollPages,0.35);assert.equal(reply.decision.requestId,'req_example');
  response.decision.progressProbability=2;
  await assert.rejects(ask(),{code:'decision_invalid'});
});

test('visual Decisions receipts bind the issued surface index, target ID, and entire pixel path',async()=>{
  const a=setup(),w=a.worker;await w.signIn();
  const surfaces=[{id:'left',kind:'canvas',name:'Left',box:[0,0,50,50]},
    {id:'right',kind:'canvas',name:'Right',box:[50,0,100,50]}];
  const payload={observationId:randomUUID(),goal:'Draw on the left',history:[],observation:[],candidates:[]};
  const gesture={type:'drag',path:[{x:10,y:10},{x:49,y:20}]};
  const decision={engine:'decisions',model:'gpt-6-luna',selected:'gesture_1_target_1',goalProbability:0.2,progressProbability:0.5};
  const ask=(selected,targetId,action=gesture)=>{
    a.step=()=>json({model:'work model',usedImage:true,decision:{...decision,selected},
      computer:{status:'actions',ticket:'ticket',actions:[action],targetId}});
    return w.computer(payload,{image:'pixels',surfaces,taskId:randomUUID()});
  };
  assert.equal((await ask('gesture_1_target_1','left')).targetId,'left');
  await assert.rejects(ask('gesture_1_target_2','left'),{code:'decision_invalid'});
  await assert.rejects(ask('gesture_1_target_1','left',{...gesture,path:[{x:10,y:10},{x:50,y:20}]}),{code:'decision_invalid'});
});
