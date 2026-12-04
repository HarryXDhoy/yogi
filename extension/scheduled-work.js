// The worker owns due times, run IDs and account binding. Each occurrence enters
// the ordinary page agent with a fresh observation in an independently owned tab.
globalThis.YogiWork = (() => {
  const text = globalThis.YogiI18n?.message || String.raw;
  const alarm = 'yogi-scheduled-work';
  const key = owner => 'yogiWork/' + owner;
  const tabKey = id => 'yogiWorkTab/' + id;
  const local = chrome.storage.local, session = chrome.storage.session;
  const retry = 60000;
  let writing = Promise.resolve();
  function serial(fn) {
    const result = writing.then(fn);
    writing = result.catch(() => {});
    return result;
  }
  async function rows(owner) { return (await local.get(key(owner)))[key(owner)] || []; }
  async function save(owner, items) {
    if (await YogiAccount.userId() !== owner) throw Error(text`계정이 바뀌었어요. 다시 열어 주세요.`);
    await local.set({[key(owner)]:items});
  }
  async function browserSession() {
    const name = 'yogiWorkSession';
    let id = (await session.get(name))[name];
    if (!id) { id = crypto.randomUUID(); await session.set({[name]:id}); }
    return id;
  }
  function origin(url) { const site = new URL(url); return site.protocol + '//' + site.hostname + '/*'; }
  function planAllows(account, capability) { return YogiMembership.can(account,capability); }
  async function entitlement() { return YogiMembership.check(await YogiMembership.read()); }
  function publicRow({id,kind,goal,nextAt,note,active,schedule,startURL,threadId}) {
    return {id,kind,goal,nextAt,note,running:Boolean(active),schedule,origin:origin(startURL),threadId};
  }
  async function handle(msg, sender, trusted, starter) {
    if (sender.tab?.incognito || chrome.extension?.inIncognitoContext) throw Error(text`일반 Chrome 창에서 예약 작업을 관리해 주세요.`);
    if (msg.type !== 'workCreate' && !trusted) throw modelFailure('document_changed');
    if (msg.type === 'workCreate' && !trusted && !starter) await modelDocument(sender,msg.observedURL);
    if (starter && !sender.tab) await YogiTabs.popupSource(msg,sender);
    const owner = await YogiAccount.userId();
    if (!owner) {
      if (msg.type === 'workList') return {items:[]};
      throw Error(text`로그인한 다음 루틴이나 프로젝트를 저장할 수 있어요.`);
    }
    if (msg.owner && msg.owner !== owner) throw modelFailure('stale');
    if (msg.type === 'workList') return {owner,items:(await rows(owner)).map(publicRow)};
    const account = ['workRemove','workOpen'].includes(msg.type) ? null : await entitlement();
    if (account && account.owner !== owner) throw modelFailure('stale');
    return serial(async () => {
      const items = await rows(owner);
      if (msg.type === 'workCreate') {
        const parsed = YogiRoutines.parse(msg.goal);
        if (parsed?.error) throw Error(parsed.error);
        const parallel = !parsed && msg.parallel === true;
        if (!parsed && !parallel) throw Error(text`반복할 일과 시간 또는 프로젝트 이름을 적어 주세요.`);
        const kind = parallel ? 'parallel' : parsed.kind;
        const goal = parallel ? msg.goal : parsed.goal;
        if (typeof goal !== 'string' || !goal.trim() || goal.length > 1000) throw Error(text`작업 내용을 확인해 주세요.`);
        const feature = {routine:'routines',project:'projects',parallel:'parallel'}[kind];
        if (!planAllows(account,feature)) throw Error(text`프로젝트와 동시 작업은 Max에서 사용할 수 있어요.`);
        const state = await modelState();
        const requested = YogiDestinations.requestedURL(goal);
        const startURL = requested === '' && !trusted && !starter ? YogiDestinations.permittedURL(msg.observedURL) :
          YogiDestinations.startURL(goal,state.searchHome);
        if (!startURL) throw Error(text`작업을 시작할 웹페이지를 확인해 주세요.`);
        const schedule = parsed?.schedule;
        const nextAt = schedule ? YogiRoutines.nextDue(schedule,Date.now()) : Date.now();
        const hasAccess = await chrome.permissions.contains({origins:[origin(startURL)]});
        const accessNote = text`설정의 루틴과 프로젝트에서 시작 사이트 접근을 허용해 주세요.`;
        const row = {id:crypto.randomUUID(),kind,goal,schedule,nextAt,startURL,note:hasAccess ? '' : accessNote};
        // Repeated clicks or a lost UI response must not register the same routine twice.
        const existing = kind === 'routine' && items.find(item => item.kind===kind && item.startURL===startURL &&
          item.goal===goal && JSON.stringify(item.schedule)===JSON.stringify(schedule));
        if (!existing) { items.push(row); await save(owner,items); }
        kick();
        if (!hasAccess && !trusted) {
          const settings = await openSettingsTab(sender.tab?.windowId);
          await chrome.tabs.update(settings.id,{url:chrome.runtime.getURL('settings.html#saved-work')});
        }
        const message = kind === 'routine' ?
          text`루틴을 저장했어요. 제시간에 실행하려면 Chrome을 켜 두세요. 꺼져 있으면 다음에 열 때 실행해요.` :
          text`별도 탭에서 작업을 시작해요. 설정의 루틴과 프로젝트에서 진행 상황을 확인하세요.`;
        return {item:publicRow(existing || row),message:hasAccess ? message : message+' '+accessNote};
      }
      const row = items.find(item => item.id === msg.id);
      if (!row) throw Error(text`저장한 작업을 찾을 수 없어요.`);
      if (msg.type === 'workOpen') {
        const run = row.active;
        const grant = run && await YogiRunGrants.find(owner,run.runId);
        const tabId = grant?.tabId || run?.tabId;
        if (!tabId || !grant && !(await session.get(tabKey(tabId)))[tabKey(tabId)]) throw modelFailure('document_changed');
        const tab = await chrome.tabs.update(tabId,{active:true});
        await chrome.windows.update(tab.windowId,{focused:true});
        return {};
      }
      if (row.active) throw Error(text`진행 중인 작업을 해당 탭에서 멈춘 다음 다시 시도해 주세요.`);
      if (msg.type === 'workRemove') items.splice(items.indexOf(row),1);
      else if (msg.type === 'workContinue') {
        if (row.kind === 'project' && !planAllows(account,'projects')) throw Error(text`프로젝트를 이어가려면 Max가 필요해요.`);
        if (row.kind === 'parallel' && !planAllows(account,'parallel')) throw Error(text`동시 작업에는 Max가 필요해요.`);
        if (msg.goal !== undefined && (row.kind !== 'project' || typeof msg.goal !== 'string' ||
            !msg.goal.trim() || msg.goal.length > 1000)) throw Error(text`다음 작업 내용을 확인해 주세요.`);
        row.pendingGoal = msg.goal?.trim() || row.goal;
        if (row.kind === 'project') {
          const destination = YogiDestinations.requestedURL(row.pendingGoal);
          if (destination === null) throw Error(text`작업을 시작할 웹페이지를 확인해 주세요.`);
          row.startURL = destination || row.resumeURL || row.startURL;
        }
        // Running an interval routine early must leave its original cadence intact.
        if (row.schedule?.intervalMinutes) row.intervalAnchor ??= row.nextAt;
        row.nextAt = Date.now();
        row.note = '';
      } else throw Error(text`지원하지 않는 요청이에요.`);
      await save(owner,items);
      kick();
      return {};
    });
  }
  async function kickAlarm(when) {
    if (Number.isFinite(when)) await chrome.alarms.create(alarm,{when});
    else await chrome.alarms.clear(alarm);
  }
  function kick() { return serial(tick).catch(() => kickAlarm(Date.now()+retry).catch(()=>{})); }
  async function deliver(row) {
    const run = row.active;
    const {documentId,url,modelRevision,approvalRevision} = run.delivery;
    // A service worker can die between sendMessage and its acknowledgement.
    // The pinned content document deduplicates this same run ID and initial step.
    let reply;
    try {
      reply = await chrome.tabs.sendMessage(run.tabId,{type:'agentResume',runId:run.runId,goal:run.goal,
        expectedModelRevision:modelRevision,approvalRevision,expectedURL:url,backgroundAuthorized:true,
        newTurn:true,threadId:row.threadId || run.runId,previousTurn:row.previousTurn,history:[],step:0},{documentId});
    } catch (error) {
      if (Date.now()-run.at <= 120000) return;
      throw error;
    }
    if (!reply?.ok) {
      await YogiRunGrants.end({tab:{id:run.tabId},documentId},run.runId);
      throw Error(text`작업 페이지에서 요기를 시작하지 못했어요.`);
    }
    delete run.delivery;
    delete row.pendingGoal;
  }
  async function tick() {
    const owner = await YogiAccount.userId();
    const items = owner ? await rows(owner) : [];
    if (!items.length) return kickAlarm(Infinity);
    const before = JSON.stringify(items);
    const epoch = await browserSession();
    const now = Date.now();
    let account, normalWindow;
    const retryAt = new Map();
    for (const row of items) {
      if (row.active && row.active.epoch !== epoch) {
        // A delivered action might already have affected the site. Keep its history
        // for review; only an occurrence that never reached the page can auto-restart.
        if (row.active.dispatched) row.note = text`Chrome이 닫혔어요. 기록을 확인한 뒤 다음 작업을 이어가세요.`;
        else row.nextAt = row.active.due;
        delete row.active;
      }
      if (!row.active && row.nextAt && row.nextAt <= now) {
        account ||= await entitlement();
        if (owner !== account.owner) throw modelFailure('stale');
        if (!planAllows(account,{routine:'routines',project:'projects',parallel:'parallel'}[row.kind])) {
          row.note = text`현재 이용권으로 실행할 수 없어요.`;
          row.nextAt = row.schedule ? YogiRoutines.nextDue(row.schedule,now,row.intervalAnchor ?? row.nextAt) : null;
          continue;
        }
        const usage = account.usage;
        if (!account.defaultModel || usage && usage.used>=usage.limit) {
          row.note = text`사용할 수 있는 AI 사용량이 생기면 작업을 실행해요.`;
          const resetsAt = Date.parse(usage?.resetsAt);
          if (resetsAt>now) retryAt.set(row.id,resetsAt);
          continue;
        }
        if (!planAllows(account,'parallel') && (items.some(item=>item.active) || await YogiRunGrants.busy(account))) continue;
        const state = await modelState();
        if (!['auto','browser'].includes(state.approvalMode)) {
          row.note = text`자동 조작 모드로 바꾸면 예약한 작업을 시작해요.`;
          continue;
        }
        if (!await chrome.permissions.contains({origins:[origin(row.startURL)]})) {
          row.note = text`설정의 루틴과 프로젝트에서 시작 사이트 접근을 허용해 주세요.`;
          continue;
        }
        if (!normalWindow) {
          const windows = (await chrome.windows.getAll({windowTypes:['normal']})).filter(win=>!win.incognito);
          normalWindow = windows.find(win=>win.focused) || windows[0];
        }
        if (!normalWindow) { row.note = text`일반 Chrome 창이 열리면 작업을 시작해요.`; continue; }
        const due = row.nextAt;
        row.active = {runId:crypto.randomUUID(),epoch,due,windowId:normalWindow.id,goal:row.pendingGoal || row.goal,at:now};
        row.nextAt = row.schedule ? YogiRoutines.nextDue(row.schedule,now,row.intervalAnchor ?? row.nextAt) : null;
        row.note = '';
        await save(owner,items);
      }
      const run = row.active;
      if (!run) continue;
      try {
        if (!run.tabId) {
          // Persist the claim before navigation; an abandoned blank tab has executed no action.
          const tab = await chrome.tabs.create({windowId:run.windowId,url:chrome.runtime.getURL('reserved-tab.html'),active:false});
          if (tab.incognito) { await chrome.tabs.remove(tab.id); throw Error(text`일반 Chrome 창에서 다시 실행해 주세요.`); }
          run.tabId = tab.id;
          await session.set({[tabKey(tab.id)]:true});
          await save(owner,items);
          await chrome.tabs.update(tab.id,{url:row.startURL});
        }
        if (run.dispatched) {
          const grant = await YogiRunGrants.find(owner,run.runId);
          if (!grant) throw Error(text`작업 탭이 닫혔거나 실행이 중단됐어요. 대화 기록에서 마지막 진행 상황을 확인하세요.`);
          if (run.delivery) {
            if (grant.tabId===run.tabId && grant.documentId===run.delivery.documentId) await deliver(row);
            else delete run.delivery; // The destination already received the same running task.
          }
          continue;
        }
        const tab = await chrome.tabs.get(run.tabId);
        if (now-run.at > 120000) throw Error(text`작업할 페이지가 열리지 않았어요. 시작 사이트를 확인해 주세요.`);
        if (tab.pendingUrl || tab.status !== 'complete') continue;
        if (tab.url === chrome.runtime.getURL('reserved-tab.html')) {
          await chrome.tabs.update(tab.id,{url:row.startURL});
          continue;
        }
        // Never inject into an unrelated tab or an unexpected cross-origin redirect.
        if (!tab.url || !YogiDestinations.permittedURL(tab.url) || new URL(row.startURL).origin !== new URL(tab.url).origin)
          throw Error(text`시작 사이트가 다른 주소로 바뀌었어요. 열린 탭을 확인해 주세요.`);
        account ||= await entitlement();
        if (account.owner !== owner || !planAllows(account,{routine:'routines',project:'projects',parallel:'parallel'}[row.kind]))
          throw modelFailure('stale');
        const frame = (await chrome.scripting.executeScript({target:{tabId:tab.id},files})).find(result=>result.frameId===0);
        if (!frame?.documentId) throw modelFailure('document_changed');
        const documentId = frame.documentId;
        await YogiTabs.verifyPanel(tab.id,documentId);
        const state = await modelState();
        const sender = {tab,documentId,frameId:0,url:tab.url};
        const launch = {goal:run.goal,runId:run.runId,expectedModelRevision:state.modelRevision,
          approvalRevision:state.approvalRevision,observedURL:tab.url};
        await session.set({[documentId]:tab.id});
        await YogiRunGrants.begin(launch,sender,true);
        run.dispatched = true;
        run.delivery = {documentId,url:tab.url,modelRevision:state.modelRevision,approvalRevision:state.approvalRevision};
        if (row.kind === 'project') row.threadId ||= run.runId;
        await save(owner,items);
        await deliver(row);
      } catch (error) {
        row.note = error.message || text`작업을 시작하지 못했어요.`;
        if (run.tabId) await session.remove(tabKey(run.tabId));
        delete row.active;
      }
    }
    if (JSON.stringify(items)!==before) await save(owner,items);
    await kickAlarm(Math.min(...items.flatMap(row=>[row.active ? now+retry : Infinity,
      row.nextAt ? (row.nextAt > now ? row.nextAt : (retryAt.get(row.id) || now+retry)) : Infinity])));
  }
  async function outcome(msg,sender) {
    const owner = await YogiAccount.userId();
    if (!owner || sender.tab?.incognito || typeof msg.outcome !== 'string') return;
    await serial(async () => {
      const items = await rows(owner);
      const row = items.find(item=>item.active?.runId===msg.runId);
      if (!row) return;
      const grant = await YogiRunGrants.find(owner,msg.runId);
      if (!grant || grant.tabId !== sender.tab?.id || grant.documentId !== sender.documentId) return;
      row.note = msg.outcome.slice(0,640);
      if (row.kind === 'project') row.previousTurn = {question:row.active.goal.slice(0,500),answer:row.note.slice(0,400)};
      const resumeURL = row.kind==='project' && YogiDestinations.permittedURL(sender.url);
      if (resumeURL) row.resumeURL = resumeURL;
      if (row.active.tabId) await session.remove(tabKey(row.active.tabId));
      delete row.active;
      delete row.pendingGoal;
      await save(owner,items);
    });
  }
  return {handle,kick,outcome,alarm,tabKey};
})();
