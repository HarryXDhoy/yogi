// node tests/decisions-production-chrome.cjs <release.zip> <dedicated-Chrome-profile> <new-report.json>
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const {closeSync, existsSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');
const {launch, until, readPanel, click} = require('./stable-chrome.cjs');

const start = 'https://www.iana.org/domains';
const goal = 'Open the reserved domains information on this website and tell me the exact main heading of the destination page.';
const destination = 'https://www.iana.org/domains/reserved';
const service = 'https://zozcmydtvlqinyvevigs.supabase.co/functions/v1/yogi-api';
const executedActions = new Set(['click','type','replace','press','select','focus','scroll','open_tab','return_tab','computer']);

function composerControls() {
  const center = selector => {
    const rect = this.querySelector(selector)?.getBoundingClientRect();
    return rect?.width && rect.height ? {x:rect.x+rect.width/2,y:rect.y+rect.height/2} : null;
  };
  return {
    skip:center('.tourSkip'),
    field:this.querySelector('.approvalToggle')?.dataset.ready === 'true' && center('.question'),
  };
}

function traceRows() {
  return Array.from(this.querySelectorAll('.agentTrace li[data-observation-id]'), row => ({
    observationId:row.dataset.observationId, action:row.dataset.action, targetId:row.dataset.targetId,
    selected:row.dataset.selected, requestId:row.dataset.requestId, result:row.textContent,
  }));
}

async function run() {
  const [zipArg,profileArg,reportArg] = process.argv.slice(2);
  if (!(zipArg && profileArg && reportArg)) throw Error('Provide a release ZIP, a dedicated QA profile directory and a new report path.');
  const archive = resolve(zipArg), profile = resolve(profileArg), output = resolve(reportArg);
  const packageSha256 = createHash('sha256').update(readFileSync(archive)).digest('hex');
  const handle = openSync(output,'wx',0o600);
  const report = {started:new Date().toISOString(), goal, start, packageSha256, submissions:0, testerActions:[],
    calls:[], pages:[], trace:[], status:'blocked'};
  const directory = mkdtempSync(join(tmpdir(),'yogi-release-'));
  let browser;
  const pending = new Map(), reading = new Set(), networkErrors = [];
  try {
    execFileSync(process.platform === 'win32' ? 'python' : 'python3',['-m','zipfile','-e',archive,directory]);
    const extension = existsSync(join(directory,'extension/manifest.json')) ? join(directory,'extension') : directory;
    const manifest = JSON.parse(readFileSync(join(extension,'manifest.json')));
    browser = launch(profile);
    report.chrome = (await browser.send('Browser.getVersion')).product;
    const {id} = await browser.send('Extensions.loadUnpacked',{path:extension});
    async function attachWorker() {
      const workerInfo = await until('Yogi service worker',async () =>
        (await browser.targets('service_worker')).find(t => t.url.startsWith('chrome-extension://'+id+'/')));
      return browser.attach(workerInfo.targetId);
    }
    let worker = await attachWorker();
    const evaluate = script => browser.evaluate(worker,script);
    await until('Yogi account service',() => evaluate('typeof YogiAccount !== "undefined"'));
    report.version = await evaluate('chrome.runtime.getManifest().version');
    assert.equal(report.version,manifest.version,'Installed extension differs from the release');
    let state = await evaluate('YogiAccount.status().then(s=>s.state)');
    if (state === 'signed_out') {
      const settings = await browser.send('Target.createTarget',{url:'chrome-extension://'+id+'/settings.html#account-title'});
      await browser.send('Target.activateTarget',{targetId:settings.targetId});
      const settingsSession = await browser.attach(settings.targetId);
      const login = await until('Google sign-in control',() => browser.evaluate(settingsSession,`(() => {
        const button = [...document.querySelectorAll('#account-controls button')].find(el=>/Google/i.test(el.textContent) && !el.hidden && !el.disabled);
        if (!button) return null;
        button.scrollIntoView({block:'center',behavior:'instant'});
        const rect = button.getBoundingClientRect();
        return rect.width && rect.height && {x:rect.x+rect.width/2,y:rect.y+rect.height/2};
      })()`).catch(()=>null));
      await click(browser,settingsSession,login);
      console.log('Complete sign-in in the Google window.');
      report.testerActions.push('Opened Google sign-in before task submission.');
      state = await until('Google sign-in',async () => {
        await delay(4000);
        const current = await browser.evaluate(settingsSession,
          "chrome.runtime.sendMessage({type:'accountStatus'}).then(reply=>reply.value?.account?.state)");
        return current && current !== 'signed_out' && current;
      },600000);
      // Google authentication can outlive the original MV3 worker.
      worker = await attachWorker();
    }
    assert.ok(['free','pro','max'].includes(state),'A production Yogi account is required ('+state+')');

    // Observe only this goal's POSTs to the production function. Authentication headers and
    // other account traffic, images, attachments and unrelated history never enter the report.
    async function onNetwork({method,params,sessionId}) {
      if (sessionId !== worker) return;
      const key = params.requestId;
      if (method === 'Network.requestWillBeSent' && params.request.url === service && params.request.method === 'POST') {
        const postData = params.request.postData || (await browser.send('Network.getRequestPostData',{requestId:key},worker)).postData;
        const data = JSON.parse(postData);
        if (data.action !== 'step' || data.taskGoal !== goal || data.payload?.goal !== goal) return;
        const row = {at:new Date().toISOString(), taskId:data.taskId, observationId:data.payload.observationId,
          decisionRequired:data.decisionRequired === true, phase:data.payload.phase || 'act'};
        pending.set(key,{row,candidates:data.payload.candidates || []}); report.calls.push(row);
      }
      const entry = pending.get(key);
      if (!entry) return;
      if (method === 'Network.responseReceived') entry.row.httpStatus = params.response.status;
      if (method === 'Network.loadingFailed') { entry.row.networkFailure = true; pending.delete(key); }
      if (method !== 'Network.loadingFinished') return;
      const reply = await browser.send('Network.getResponseBody',{requestId:key},worker);
      const data = JSON.parse(reply.base64Encoded ? Buffer.from(reply.body,'base64').toString('utf8') : reply.body);
      const row = entry.row, answer = data.answer;
      if (data.code) row.error = data.code;
      if (answer) {
        const candidate = entry.candidates.find(c => c.id === answer.targetId);
        Object.assign(row,{action:answer.action,targetId:answer.targetId,target:candidate?.name,role:candidate?.role});
        assert.equal(answer.observationId,row.observationId);
      }
      if (data.computer?.status === 'actions') {
        assert.equal(data.computer.actions.length,1,'Each visual action needs a distinct Decisions receipt');
        row.action = data.computer.actions[0].type;
        row.targetId = data.computer.targetId;
        row.gesture = row.action !== 'wait';
      }
      if (data.decision) {
        const {engine,model,selected,requestId} = data.decision;
        row.decision = {engine,model,selected,requestId};
      }
      pending.delete(key);
    }
    browser.listen(event => {
      if (!event.method.startsWith('Network.')) return;
      const done = onNetwork(event).catch(e => { networkErrors.push(e.message); }).finally(() => reading.delete(done));
      reading.add(done);
    });
    await browser.send('Network.enable',{maxPostDataSize:8*1024*1024},worker);

    const initial = await browser.send('Target.createTarget',{url:start});
    const source = await browser.attach(initial.targetId);
    await browser.send('Target.activateTarget',{targetId:initial.targetId});
    await until('public starting page',() => browser.evaluate(source,'document.readyState==="complete" && location.href==='+JSON.stringify(start)).catch(()=>false));
    const tab = await until('starting tab',async () => (await browser.targets('tab')).find(t=>t.url===start));
    await browser.send('Extensions.triggerAction',{id,targetId:tab.targetId});
    const controls = await until('Yogi composer',async () => {
      const ui = await readPanel(browser,source,composerControls);
      if (ui?.skip) {
        await click(browser,source,ui.skip);
        report.testerActions.push('Skipped the first-use tutorial.');
        return null;
      }
      return ui?.field;
    });
    await click(browser,source,controls);
    await browser.send('Input.insertText',{text:goal},source);
    for (const type of ['rawKeyDown','keyUp']) await browser.send('Input.dispatchKeyEvent',{
      type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13,nativeVirtualKeyCode:36,
    },source);
    report.submissions++;
    // Yogi needs its own debugger attachment on the task page.
    await browser.send('Target.detachFromTarget',{sessionId:source});
    const seen = new Set();
    report.outcome = await until('task outcome',async () => {
      for (const t of await browser.targets('page')) {
        if (!t.url.startsWith('https://www.iana.org/')) continue;
        const key = t.targetId+' '+t.url;
        if (seen.has(key)) continue;
        seen.add(key);
        report.pages.push({url:new URL(t.url).origin+new URL(t.url).pathname,at:new Date().toISOString(),initialTab:t.targetId===initial.targetId});
      }
      const taskId = report.calls[0]?.taskId || null;
      const outcome = await evaluate(`(async()=>{const key='yogiConversations/'+await YogiAccount.userId();
        const rows=(await chrome.storage.local.get(key))[key] || [];
        return rows.find(r=>r.at>=${Date.parse(report.started)} && r.question===${JSON.stringify(goal)} &&
          (!${JSON.stringify(taskId)} || r.id===${JSON.stringify(taskId)}))?.outcome || '';})()`);
      if (!outcome) await delay(350);
      return outcome;
    },240000);
    await Promise.all([...reading]);
    const final = (await browser.targets('page')).find(t=>t.url===destination);
    if (final) {
      const session = await browser.attach(final.targetId);
      report.finalPage = {url:final.url,heading:await browser.evaluate(session,'document.querySelector("h1")?.innerText.trim()')};
      report.trace = await until('rendered action history',async () => {
        const rows = await readPanel(browser,session,traceRows);
        return rows?.length && rows;
      },6000);
    }
    assert.deepEqual(networkErrors,[]);
    assert.equal(pending.size,0,'Incomplete production network observations');
    assert.ok(report.finalPage?.heading && report.outcome.includes(report.finalPage.heading),'Outcome must include the actual heading on the reserved-domains page');
    assert.match(report.outcome,/^(완료|Done) · /u);
    assert.equal(new Set(report.calls.map(c=>c.taskId)).size,1,'Original task id changed');
    const actions = report.calls.filter(call=>call.gesture || executedActions.has(call.action));
    assert.ok(actions.length>0,'No browser action observed');
    for (const call of actions) {
      assert.ok(call.httpStatus===200 && call.decisionRequired && call.decision?.engine==='decisions' &&
        call.decision.model && call.decision.selected && call.decision.requestId,'Missing production Decisions receipt for '+call.observationId);
      assert.ok(report.trace.some(row=>row.observationId===call.observationId && row.requestId===call.decision.requestId &&
        row.selected===call.decision.selected && row.action===call.action && row.targetId===call.targetId && row.result),
      'Missing corresponding browser action and result for '+call.observationId);
    }
    for (const row of report.trace) assert.ok(report.calls.some(call=>call.observationId===row.observationId && call.decision?.requestId===row.requestId),
      'Browser trace has no matching production decision');
    report.status = 'passed';
  } catch (error) {
    report.error = error.message;
    if (report.submissions) report.status = 'failed';
    throw error;
  } finally {
    try {
      if (browser && report.submissions && report.status!=='passed' && !report.trace.length) {
        for (const tab of await browser.targets('page').catch(()=>[])) {
          if (!tab.url.startsWith('https://www.iana.org/')) continue;
          const session = await browser.attach(tab.targetId).catch(()=>null);
          if (!session) continue;
          const rows = await readPanel(browser,session,traceRows).catch(()=>null);
          if (rows) report.trace.push(...rows);
        }
      }
    } finally {
      if (browser) await browser.close();
      report.finished = new Date().toISOString();
      writeFileSync(handle,JSON.stringify(report,null,2)+'\n'); closeSync(handle);
      rmSync(directory,{recursive:true,force:true});
      console.log(report.status,output);
    }
  }
}
run().catch(error => { console.error(error.message); process.exitCode=1; });
