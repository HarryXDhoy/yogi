// node tests/choice-handoff-chrome.cjs [unpacked-extension-directory]
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {createServer} = require('node:http');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');

const goal = 'Find out when my workshop starts. Ask me which session I want, open its schedule in a new tab and report the time.';
const answer = 'The evening workshop starts at 7:35 PM.';
const question = 'Which workshop session should I check?';
const searchGoal = 'Search the catalog for petrichor and tell me the publication year.';
const searchTerm = 'petrichor';
const searchAnswer = 'The Petrichor Almanac was published in 1986.';
const catalogContext = 'RjQmW9Dg81nEb5HsJ4kZxXQvTiK3aPtypNv62x3KxtPjSnkZw1fVM73u6vA5Frqe';
const service = 'https://account.yogi.invalid';

async function until(label, observe, timeout = 20000) {
  const end = Date.now() + timeout;
  do {
    const result = await observe();
    if (result) return result;
    await delay(60);
  } while (Date.now() < end);
  throw Error('Timed out waiting for ' + label);
}

function launch(profile) {
  const chrome = process.env.GOOGLE_CHROME_BIN || [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome-stable', '/usr/bin/google-chrome',
    ...[process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]
      .filter(Boolean).map(folder => join(folder, 'Google/Chrome/Application/chrome.exe')),
  ].find(existsSync);
  if (!chrome) throw Error('Set GOOGLE_CHROME_BIN to the installed stable Google Chrome executable.');
  const child = spawn(chrome, ['--user-data-dir=' + profile, '--remote-debugging-pipe',
    '--enable-unsafe-extension-debugging', '--headless=new', '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--window-size=1280,900',
    '--host-resolver-rules=MAP workshop.test 127.0.0.1', 'about:blank'],
  {stdio:['ignore','ignore','ignore','pipe','pipe']});
  const pending = new Map();
  let buffer = '', sequence = 0, onEvent = () => {};
  const stopped = once(child, 'exit').catch(() => {});
  function rejectPending(error) {
    for (const command of pending.values()) command.reject(error);
    pending.clear();
  }
  child.once('error', rejectPending);
  child.once('exit', () => rejectPending(Error('Chrome exited')));
  child.stdio[3].on('error', rejectPending);
  child.stdio[4].setEncoding('utf8').on('data', chunk => {
    buffer += chunk;
    let end;
    while ((end = buffer.indexOf('\0')) !== -1) {
      const message = JSON.parse(buffer.slice(0,end));
      buffer = buffer.slice(end + 1);
      const command = pending.get(message.id);
      if (command) {
        pending.delete(message.id);
        if (message.error) command.reject(Error(command.method + ': ' + message.error.message));
        else command.resolve(message.result);
      } else if (message.method) onEvent(message);
    }
  });
  function send(method, params = {}, sessionId) {
    if (child.exitCode !== null || child.signalCode !== null) return Promise.reject(Error('Chrome exited'));
    return new Promise((resolve, reject) => {
      const id = ++sequence;
      const timer = setTimeout(() => { pending.delete(id); reject(Error('CDP timeout: ' + method)); }, 15000);
      pending.set(id, {method, resolve:v => { clearTimeout(timer); resolve(v); }, reject:e => { clearTimeout(timer); reject(e); }});
      child.stdio[3].write(JSON.stringify({id,method,params,sessionId}) + '\0');
    });
  }
  async function evaluate(sessionId, expression) {
    const {result,exceptionDetails} = await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true},sessionId);
    if (exceptionDetails) throw Error(exceptionDetails.exception?.description || exceptionDetails.text);
    return result.value;
  }
  return {send, evaluate, listen:fn => { onEvent = fn; },
    attach:async id => (await send('Target.attachToTarget',{targetId:id,flatten:true})).sessionId,
    targets:async type => (await send('Target.getTargets',{filter:[{type}]})).targetInfos,
    async close() {
      if (child.pid && child.exitCode === null && child.signalCode === null) {
        const timeout = setTimeout(() => child.kill('SIGKILL'), 2500);
        try { child.kill(); await stopped; } finally { clearTimeout(timeout); }
      }
    },
  };
}

function fixture(req, res) {
  if (req.url === '/redirect') { res.writeHead(302, {Location:'/schedule'}); return res.end(); }
  res.setHeader('Content-Type','text/html;charset=utf-8');
  if (['/catalog','/catalog/new-tab'].includes(req.url)) return res.end('<title>Catalog</title><h1>Catalog</h1>' +
    '<form role="search" action="/catalog/results" method="get" target="'+(req.url==='/catalog'?'_self':'_blank')+'"><input type="search" name="q" aria-label="Search the catalog">' +
    '<input type="hidden" name="language" value="en"><input type="hidden" name="context" value="'+catalogContext+'">' +
    '<button type="submit">Search</button></form>');
  const {pathname, searchParams} = new URL(req.url,'http://workshop.test');
  if (pathname === '/catalog/results' && searchParams.get('q') === searchTerm &&
      searchParams.get('language') === 'en' && searchParams.get('context') === catalogContext)
    return res.end('<title>Catalog results</title><h1>Catalog results</h1><p>' + searchAnswer + '</p>');
  if (req.url === '/start') return res.end('<title>Workshops</title><h1>Workshops</h1>' +
    '<a target="_blank" href="/morning">Morning schedule</a> <a target="_blank" href="/redirect">Evening schedule</a>');
  if (req.url === '/schedule') return res.end('<title>Evening schedule</title><h1>Evening workshop</h1>' +
    '<button aria-controls="time" aria-expanded="false">Show start time</button><p hidden id="time">' + answer + '</p>' +
    '<script>document.querySelector("button").onclick = event => { event.currentTarget.setAttribute("aria-expanded","true");' +
    'document.getElementById("time").hidden=false; document.body.dataset.opens=String(1+Number(document.body.dataset.opens||0)); }</script>');
  res.writeHead(404); res.end();
}

function decide(payload) {
  const reply = {observationId:payload.observationId, action:'task', targetId:'', value:'', guide:'Check the schedule.', reason:'Read the selected session.'};
  if (payload.goal === searchGoal) {
    const search = {...reply,guide:'Read the catalog entry.',reason:'Find the publication year.'};
    if (payload.phase === 'intent') return search;
    const result = payload.observation.find(line => line.includes(searchAnswer));
    if (result) return {...search,action:'done',value:result,guide:searchAnswer};
    const field = payload.candidates.find(c => c.name === 'Search the catalog' && c.actions.includes('type'));
    assert.ok(field,'expected a visible catalog search field');
    if (payload.history.some(line => line.startsWith('type ·'))) {
      assert.ok(field.keys?.includes('Enter'));
      return {...search,action:'press',targetId:field.id,value:'Enter'};
    }
    return {...search,action:'type',targetId:field.id,value:searchTerm};
  }
  if (payload.phase === 'intent') return reply;
  if (!payload.userAnswers?.length) return {...reply,action:'ask_user',guide:question,value:'Morning\nEvening'};
  const line = payload.observation.find(s => s.includes(answer));
  if (line) return {...reply,action:'done',value:line,guide:answer};
  const target = payload.candidates.find(c => ['Evening schedule','Show start time'].includes(c.name));
  assert.ok(target,'expected a visible control for the selected session');
  return {...reply,action:'click',targetId:target.id};
}

async function panel(browser, session) {
  const {root} = await browser.send('DOM.getDocument',{depth:0},session);
  const {nodeId} = await browser.send('DOM.querySelector',{nodeId:root.nodeId,selector:'[data-yogi]'},session);
  if (!nodeId) return null;
  const {node} = await browser.send('DOM.describeNode',{nodeId,depth:1,pierce:true},session);
  if (!node.shadowRoots?.length) return null;
  const {object} = await browser.send('DOM.resolveNode',{backendNodeId:node.shadowRoots[0].backendNodeId},session);
  function controls() {
    const box = el => {
      const rect = el?.getBoundingClientRect();
      return rect?.width && rect.height ? {x:rect.x + rect.width/2, y:rect.y + rect.height/2} : null;
    };
    const face = this.querySelector('[data-yj-control] [data-yj-expression]');
    return {
      composer:this.querySelector('.approvalToggle')?.dataset.ready === 'true' && !this.querySelector('.send').disabled && box(this.querySelector('.question')),
      evening:box([...this.querySelectorAll('.taskChoices button')].find(button => button.textContent === 'Evening')),
      expression:box(face) && face.dataset.yjExpression,
    };
  }
  try {
    const state = await browser.send('Runtime.callFunctionOn',{objectId:object.objectId,functionDeclaration:controls.toString(),returnByValue:true},session);
    if (state.exceptionDetails) throw Error(state.exceptionDetails.text);
    return state.result.value;
  } finally { await browser.send('Runtime.releaseObject',{objectId:object.objectId},session); }
}

async function click(browser, session, point) {
  for (const type of ['mousePressed','mouseReleased'])
    await browser.send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1},session);
}

async function run() {
  const dir = mkdtempSync(join(tmpdir(),'yogi-handoff-'));
  const requests = [], history = new Map(), pages = [];
  const site = createServer((req,res) => { pages.push(req.url); fixture(req,res); });
  let browser;
  try {
    site.listen(0,'127.0.0.1'); await once(site,'listening');
    const origin = 'http://workshop.test:' + site.address().port;
    const ext = join(dir,'extension');
    cpSync(resolve(process.argv[2] || join(__dirname,'../extension')), ext, {recursive:true});
    // Pre-grant only the fixture site and replace the account endpoint in this disposable copy.
    const manifestFile = join(ext,'manifest.json'), manifest = JSON.parse(readFileSync(manifestFile,'utf8'));
    manifest.host_permissions = ['http://workshop.test/*',service+'/*'];
    writeFileSync(manifestFile,JSON.stringify(manifest));
    writeFileSync(join(ext,'account-config.js'),'globalThis.YogiAccountConfig = '+JSON.stringify({
      supabaseUrl:service,publishableKey:'sb_publishable_syntheticfixturekey',
    }));
    browser = launch(join(dir,'profile'));
    const version = await browser.send('Browser.getVersion');
    const {id} = await browser.send('Extensions.loadUnpacked',{path:ext});
    const target = async (type, match) => until(type, async () => (await browser.targets(type)).find(match));
    const worker = await browser.attach((await target('service_worker', t => t.url.startsWith('chrome-extension://'+id+'/'))).targetId);
    let fail;
    const badRequest = new Promise((_,reject) => { fail=reject; });
    async function intercept({params,sessionId}) {
      const body = JSON.parse(params.request.postData), path = new URL(params.request.url).pathname;
      let result;
      if (path.endsWith('/yogi_sync_history')) {
        for (const row of body.p_items || []) history.set(row.id,row);
        result = {items:[...history.values()]};
      } else if (body.action === 'status') {
        result = {plan:'free',usagePeriod:'day',sales:[],trials:[],monthlyQuota:true,includedAI:true,
          defaultModel:'fixture',usage:{used:0,limit:5,unit:'tasks',resetsAt:'2099-12-01T00:00:00Z'}};
      } else {
        assert.equal(body.action,'step');
        requests.push(body);
        await delay(350); // Keep the reading expression visible while this deterministic planner responds.
        result = {answer:decide(body.payload),model:'fixture',usedImage:false};
      }
      await browser.send('Fetch.fulfillRequest',{requestId:params.requestId,responseCode:200,
        responseHeaders:[{name:'Content-Type',value:'application/json'}],body:Buffer.from(JSON.stringify(result)).toString('base64')},sessionId);
    }
    browser.listen(event => { if (event.method === 'Fetch.requestPaused') intercept(event).catch(fail); });
    await browser.send('Fetch.enable',{patterns:[{urlPattern:service+'/*'}]},worker);
    await until('extension worker startup', () => browser.evaluate(worker,'!!globalThis.chrome?.storage?.local && typeof YogiAccount==="object"'));
    const account = {service,userId:'00000000-0000-4000-8000-000000000001',loginKey:'00000000-0000-4000-8000-000000000002',
      accessToken:'synthetic',refreshToken:'synthetic',expiresAt:Date.now()+3600000};
    await browser.evaluate(worker,'chrome.storage.local.set('+JSON.stringify({yogiCloudSession:account,language:'en',firstUseShown:true})+')');

    async function startTask(path, prompt) {
      const start = origin+path;
      const initial = await browser.send('Target.createTarget',{url:start});
      const source = await browser.attach(initial.targetId);
      await browser.send('Target.activateTarget',{targetId:initial.targetId});
      await until('start page', () => browser.evaluate(source,'document.readyState==="complete" && location.href==='+JSON.stringify(start)));
      const tab = await target('tab',t => t.url === start);
      await browser.send('Extensions.triggerAction',{id,targetId:tab.targetId});
      const composer = await until('composer', async () => (await panel(browser,source))?.composer);
      await click(browser,source,composer);
      await browser.send('Input.insertText',{text:prompt},source);
      for (const type of ['rawKeyDown','keyUp']) await browser.send('Input.dispatchKeyEvent',{
        type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13,nativeVirtualKeyCode:36,
      },source);
      return {initial,source,start};
    }

    async function exercise() {
      const {initial,source,start} = await startTask('/start',goal);
      const choice = await until('visible choice', async () => {
        const state = await panel(browser,source);
        return state?.expression === 'waiting' && state.evening;
      });
      await click(browser,source,choice);
      const next = await target('page',t => t.url === origin+'/schedule');
      assert.notEqual(next.targetId,initial.targetId);
      const dest = await browser.attach(next.targetId), states = new Set();
      await until('verified result', async () => {
        const state = await panel(browser,dest);
        if (state?.expression) states.add(state.expression);
        return [...history.values()].some(row => row.outcome);
      });
      assert.ok(states.has('reading') && states.has('acting'),'destination expressions: '+[...states]);
      assert.ok(pages.includes('/redirect') && !pages.includes('/morning'),'followed the selected redirect');
      assert.equal(await browser.evaluate(dest,'document.body.dataset.opens'),'1');
      assert.ok((await browser.targets('page')).some(t => t.targetId===initial.targetId && t.url===start));
      assert.equal(history.size,1);
      const [row] = history.values();
      assert.equal(row.question,goal);
      assert.match(row.outcome,/^완료 · .*7:35 PM/);
      const historyKey = 'yogiConversations/'+account.userId;
      const stored = await browser.evaluate(worker,'chrome.storage.local.get('+JSON.stringify(historyKey)+')');
      assert.deepEqual(stored[historyKey].map(item => [item.id,item.question,item.outcome]),[[row.id,goal,row.outcome]]);
      assert.deepEqual([...new Set(requests.map(r => r.taskId))],[row.id]);
      assert.ok(requests.every(r => r.payload.goal===goal));
      const arrival = requests.map(r => r.payload).find(p => p.candidates.some(c => c.name==='Show start time'));
      assert.ok(arrival?.history.some(step => step.includes('Evening schedule')),'destination received the source navigation');
      assert.deepEqual(arrival.userAnswers.map(({question,answer}) => [question,answer]),[[question,'Evening']]);
      console.log(version.product+' passed: selected Evening, followed the redirect into a new tab, read the time, and completed the original task.');

      for (const newTab of [false,true]) {
        const priorIds=new Set(history.keys()), priorCount=requests.length, priorPages=pages.length;
        const previousTargets=new Set((await browser.targets('page')).map(t=>t.targetId));
        const search=await startTask(newTab ? '/catalog/new-tab' : '/catalog',searchGoal);
        const result=await until('search outcome', () => [...history.values()].find(r => !priorIds.has(r.id) && r.question===searchGoal && r.outcome));
        assert.match(result.outcome,/^완료 · .*1986/,'native GET search should continue in its result tab: '+result.outcome);
        assert.equal(history.size,priorIds.size+1);
        const resultPath='/catalog/results?q=petrichor&language=en&context='+catalogContext;
        assert.deepEqual(pages.slice(priorPages).filter(url => url.startsWith('/catalog/results')),[resultPath]);
        const targets=await browser.targets('page');
        assert.ok(targets.some(t => (t.targetId!==search.initial.targetId)===newTab && !previousTargets.has(t.targetId) && t.url===origin+resultPath));
        if (newTab) assert.ok(targets.some(t => t.targetId===search.initial.targetId && t.url===search.start));
        const steps=requests.slice(priorCount).filter(r => r.payload.goal===searchGoal);
        assert.deepEqual([...new Set(steps.map(r => r.taskId))],[result.id]);
        assert.ok(!JSON.stringify(steps).includes(catalogContext),'the hidden catalog context reached the planner');
        assert.ok(steps.some(r => r.payload.phase==='verify' && r.payload.observation.some(line => line.includes(searchAnswer))),
          'original task verified the answer on the search results page');
        console.log(version.product+' passed: submitted the native GET search and verified the year in '+(newTab?'a new tab.':'the same tab.'));
      }
    }
    await Promise.race([exercise(),badRequest]);
  } finally {
    if (browser) await browser.close();
    site.close();
    rmSync(dir,{recursive:true,force:true,maxRetries:4,retryDelay:150});
  }
}
run().catch(error => { console.error(error); process.exitCode=1; });
