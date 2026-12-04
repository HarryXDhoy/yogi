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
const browserActions = new Set(['click','type','replace','press','select','focus','scroll','open_tab','return_tab','computer']);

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

// Executed inside the QA worker. Browser navigation events are independent of
// the task model, its trace and the target page's own scripts.
async function watchTaskNavigation(startURL, endURL) {
  const [tab]=await chrome.tabs.query({active:true,lastFocusedWindow:true});
  if (!tab) throw Error('No active task tab');
  const source=await chrome.webNavigation.getFrame({tabId:tab.id,frameId:0});
  if (source?.url!==startURL || !source.documentId) throw Error('Starting tab is not the intended document');
  const taskTabs=new Set([tab.id]);
  const events=[];
  chrome.tabs.onCreated.addListener(child=>{
    if (taskTabs.has(child.openerTabId)) taskTabs.add(child.id);
  });
  chrome.webNavigation.onCreatedNavigationTarget.addListener(target=>{
    if (target.sourceFrameId===0 && taskTabs.has(target.sourceTabId)) taskTabs.add(target.tabId);
  });
  chrome.webNavigation.onCommitted.addListener(event=>{
    if (event.frameId!==0 || !taskTabs.has(event.tabId) || event.url!==endURL ||
        !event.documentId || event.documentId===source.documentId) return;
    events.push({tabId:event.tabId,documentId:event.documentId,url:event.url,at:new Date(event.timeStamp).toISOString(),
      transition:event.transitionType,sourceTab:event.tabId===tab.id});
  },{url:[{urlEquals:endURL}]});
  globalThis.yogiAcceptanceNavigation=events;
  return {tabId:tab.id,documentId:source.documentId,url:source.url};
}

function traceOutcome(call,text) {
  const label=call.target?.slice(0,110);
  const message=label && text.startsWith(label+' · ') ? text.slice(label.length+3) : text;
  // These are emitted by the released renderer. Unknown messages must not
  // become successful operations merely because a model action appears on the row.
  if (/^(?:화면 변화 확인\.|Page change confirmed\.)/u.test(message) ||
      /(?:^| · )(?:목적지 주소와 문서를 확인했어요\.|Confirmed the destination address and document\.)$/u.test(message) ||
      /(?:^| · )(?:조작 후 화면의 변화를 확인했어요\.|Observed the change on the page\.)$/u.test(message)) return 'observed';
  if (/^(?:대상이 사라졌거나|The target disappeared|행동 직전에 대상이 교체|The target was replaced before|커서가 도착하기 전에|The target changed before|같은 상태에서 이미 시도|This action was already tried|이미 이 링크의 목적지|This link’s destination is already open|새 탭으로 열 수 있는|Check for a link that can open)/u.test(message) ||
      /(?:실행 직전에 Chrome에서 대상이나 상태가 바뀐|Chrome found that the target or its state changed)/u.test(message)) return 'skipped';
  if (/^(?:예상한 변화 미확인\.|Expected change not verified\.|링크를 누른 뒤 사이트가 연 새 탭을 확인하지 못해|Couldn[’']t verify the new tab opened by the site)/u.test(message) ||
      /(?:^| · )(?:조작 결과를 화면에서 확인할 수 없었어요\.|Could not verify a change on the page\.)$/u.test(message)) return 'unconfirmed';
  return 'unknown';
}

function annotateActions(report) {
  const actions=report.calls.filter(call=>call.gesture || browserActions.has(call.action));
  for (const call of actions) {
    const matching=report.trace.filter(row=>row.observationId===call.observationId && row.requestId===call.decision?.requestId &&
      row.selected===call.decision?.selected && row.action===call.action && row.targetId===call.targetId && row.result);
    call.traceOutcomes=matching.map(row=>traceOutcome(call,row.result));
    if (!matching.length) call.traceOutcomes=['missing'];
  }
  return actions;
}

function compareActions(report) {
  const actions=annotateActions(report);
  assert.ok(actions.length>0,'No browser action proposed');
  for (const call of actions) {
    assert.ok(call.httpStatus===200 && call.decisionRequired && call.decision?.engine==='decisions' &&
      call.decision.model && call.decision.selected && call.decision.requestId,'Missing production Decisions receipt for '+call.observationId);
    assert.ok(call.traceOutcomes.every(state=>!['missing','unknown'].includes(state)),'Missing or unrecognized browser result for '+call.observationId);
  }
  for (const row of report.trace) assert.ok(report.calls.some(call=>call.observationId===row.observationId && call.decision?.requestId===row.requestId),
    'Browser trace has no matching production decision');
  const normalized=s=>String(s || '').replace(/\s+/gu,' ').trim();
  const witnessed=report.navigation.some(event=>{
    // After the model response and before another action decision: a stale,
    // earlier proposal cannot borrow the navigation a later decision caused.
    const prior=actions.filter(call=>call.responseAt && call.responseAt<=event.at);
    const call=prior.at(-1);
    if (!call || !['click','open_tab','press'].includes(call.action) || !call.target ||
        !call.traceOutcomes.includes('observed') || call.traceOutcomes.includes('skipped') ||
        event.documentId!==report.finalPage?.documentId || event.url!==destination || report.finalPage?.url!==destination ||
        !report.destinationLinkNames.some(name=>[normalized(name),normalized(name).slice(0,84)].includes(normalized(call.target)))) return false;
    event.observationId=call.observationId;
    event.requestId=call.decision.requestId;
    return true;
  });
  assert.ok(witnessed,'No observed selected link matches the actual Chrome navigation to the inspected document');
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
  let browser, worker;
  const pending = new Map(), reading = new Set(), networkErrors = [];
  try {
    execFileSync(process.platform === 'win32' ? 'python' : 'python3',['-m','zipfile','-e',archive,directory]);
    const extension = existsSync(join(directory,'extension/manifest.json')) ? join(directory,'extension') : directory;
    const manifest = JSON.parse(readFileSync(join(extension,'manifest.json')));
    browser = launch(profile);
    report.chrome = (await browser.send('Browser.getVersion')).product;
    const {id} = await browser.send('Extensions.loadUnpacked',{path:extension});
    const workerInfo = await until('Yogi service worker',async () =>
      (await browser.targets('service_worker')).find(t => t.url.startsWith('chrome-extension://'+id+'/')));
    worker = await browser.attach(workerInfo.targetId);
    const evaluate = script => browser.evaluate(worker,script);
    await until('Yogi account service',() => evaluate('typeof YogiAccount !== "undefined"'));
    report.version = await evaluate('chrome.runtime.getManifest().version');
    assert.equal(report.version,manifest.version,'Installed extension differs from the release');
    const state = await evaluate('YogiAccount.status().then(s=>s.state)');
    if (state === 'signed_out') {
      throw Error('Open this QA profile in regular Chrome without remote debugging, sign in through Yogi Settings, close that profile, then rerun with a new report path.');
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
        pending.set(key,{row,candidates:data.payload.candidates || [],wallTime:params.wallTime*1000,requestTime:params.timestamp}); report.calls.push(row);
      }
      const entry = pending.get(key);
      if (!entry) return;
      if (method === 'Network.responseReceived') {
        entry.row.httpStatus = params.response.status;
        // CDP supplies the browser's wall clock at request time and a monotonic response time.
        entry.row.responseAt = new Date(entry.wallTime+(params.timestamp-entry.requestTime)*1000).toISOString();
      }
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
    report.sourceDocument=await evaluate('('+watchTaskNavigation.toString()+')('+JSON.stringify(start)+','+JSON.stringify(destination)+')');
    report.destinationLinkNames=await browser.evaluate(source,`[...new Set([...document.querySelectorAll('a[href]')]
      .filter(a=>a.href===${JSON.stringify(destination)})
      .flatMap(a=>[a.innerText,a.getAttribute('aria-label'),a.getAttribute('title'),
        ...[...a.querySelectorAll('h1,h2,h3,h4')].map(h=>h.innerText)]).filter(Boolean))]`);
    assert.ok(report.destinationLinkNames.length,'Starting page has no link to the expected destination');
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
    report.navigation=await evaluate('globalThis.yogiAcceptanceNavigation || []');
    const arrival=report.navigation.at(-1);
    if (arrival) {
      // Match the Chrome tab/document pair to this exact DevTools page target.
      // A preexisting tab with the expected URL must not provide the heading or trace.
      const finalTarget=await evaluate('chrome.debugger.getTargets().then(list=>list.find(t=>t.type==="page" && t.tabId==='+
        JSON.stringify(arrival.tabId)+')?.id)');
      assert.ok(finalTarget,'Could not identify the destination tab');
      const session = await browser.attach(finalTarget);
      const finalDocument=await evaluate('chrome.scripting.executeScript({target:'+
        JSON.stringify({tabId:arrival.tabId,documentIds:[arrival.documentId]})+
        ',func:()=>({url:location.href,heading:document.querySelector("h1")?.innerText.trim()})}).then(rows=>rows[0])');
      report.finalPage = {...finalDocument.result,documentId:finalDocument.documentId};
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
    compareActions(report);
    report.status = 'passed';
  } catch (error) {
    report.error = error.message;
    if (report.submissions) report.status = 'failed';
    throw error;
  } finally {
    try {
      if (browser && worker && report.submissions && !report.navigation) {
        report.navigation=await browser.evaluate(worker,'globalThis.yogiAcceptanceNavigation || []').catch(()=>[]);
      }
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
      annotateActions(report);
      if (browser) await browser.close();
      report.finished = new Date().toISOString();
      writeFileSync(handle,JSON.stringify(report,null,2)+'\n'); closeSync(handle);
      rmSync(directory,{recursive:true,force:true});
      console.log(report.status,output);
    }
  }
}
if (require.main===module) run().catch(error => { console.error(error.message); process.exitCode=1; });
module.exports={compareActions,watchTaskNavigation};
