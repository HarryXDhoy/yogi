const uninstallSurveyURL = 'https://docs.google.com/forms/d/e/1FAIpQLSe7oJUaZhT3rH0RNQ01X8_Q776CA8P889arVkCNYdBq4UZE9Q/viewform';
let surveyRegistration;
function ensureUninstallSurvey() {
  // A worker can wake without an install event. Keep a successful registration for this worker's lifetime.
  surveyRegistration ??= chrome.runtime.setUninstallURL?.(uninstallSurveyURL).catch(() => {
    surveyRegistration = undefined;
    console.warn(uiText`요기 삭제 설문 주소를 Chrome에 등록하지 못했어요.`);
  });
}
ensureUninstallSurvey();

importScripts('task-limits.js', 'english.js', 'i18n.js', 'config.js', 'account-config.js', 'account.js', 'membership.js', 'agent-model.js', 'agent-vision.js', 'agent-layout.js', 'destinations.js', 'tab-routing.js', 'navigation-ownership.js', 'agent-session.js', 'presence.js');
importScripts('conversation-history.js','routines.js','scheduled-work.js');
importScripts('browser-driver.js','computer-worker.js','decision-elements.js');
importScripts('handoff-permission.js');
importScripts('voice-bridge.js','voice-capture.js');

const uiText = globalThis.YogiI18n?.message || String.raw;
const configStore = YogiConfig;
const languageReady = globalThis.YogiI18n?.connectStorage();
const files = ['task-limits.js', 'english.js', 'i18n.js', 'attachments.js', 'theme.js', 'dock.js', 'destinations.js', 'cursor.js', 'control-indicator.js', 'elements.js', 'scroll.js', 'typing.js', 'narration.js', 'voice.js', 'dictation.js', 'subject-selection.js',
  'code-task.js', 'account-ui.js', 'quota-dialog.js', 'agent-keys.js', 'page-agent.js', 'agent-model.js', 'agent-runner.js', 'computer-page.js', 'routines.js', 'first-use.js', 'chat-panel.js', 'followups.js', 'companion.js'];
const inflight = new Map();
importScripts('plan-worker.js');
const settingsURL = chrome.runtime.getURL('settings.html');
let firstUseWrite = Promise.resolve();
function offerFirstUse(sender) {
  const next = firstUseWrite.then(async () => {
    const {firstUseShown} = await chrome.storage.local.get('firstUseShown');
    if (firstUseShown !== true && sender.documentId) {
      const reply = await chrome.tabs.sendMessage(sender.tab.id, {type:'showFirstUse'},
        {documentId:sender.documentId}).catch(() => null);
      if (reply?.shown) await chrome.storage.local.set({firstUseShown:true});
    }
    return {};
  });
  firstUseWrite = next.catch(() => {});
  return next;
}
let approvalWrite = Promise.resolve();

function saveApproval(approvalMode) {
  if (!configStore.approvalModes.includes(approvalMode)) throw Error(uiText`승인 방식을 다시 선택해 주세요.`);
  // Two panels may write at once. A revision keeps late replies from restoring an older mode.
  const save = approvalWrite.then(async () => {
    const state = await configStore.read();
    const value = { approvalMode, approvalRevision: state.approvalRevision + 1 };
    await chrome.storage.local.set(value);
    return value;
  });
  approvalWrite = save.catch(() => {});
  return save;
}

let modelWrite = Promise.resolve();
const modelErrors = {
  get stale() { return uiText`이용권이나 모델이 바뀌었어요. 현재 화면에서 다시 요청해 주세요.`; },
  get document_changed() { return uiText`작업할 탭이나 화면이 바뀌었어요. 해당 탭을 선택한 뒤 다시 요청해 주세요.`; },
};
function modelFailure(code) {
  return Object.assign(Error(modelErrors[code]), {code});
}
function serializeModel(operation) {
  const result = modelWrite.then(operation);
  modelWrite = result.catch(() => {});
  return result;
}
function publicSelection(state, access) {
  const stored=YogiMembership.publicView(state.accountBinding || {state:'signed_out'});
  const info={provider:'yogi',mode:'hosted',name:stored.state==='max' ? uiText`요기 Max` : stored.state==='pro' ? uiText`요기 Pro` : uiText`요기`,
    method:uiText`요기 제공`,model:stored.defaultModel};
  // The document that asked sees a failed check even when the saved plan is kept.
  const account=access?.state==='unavailable' ? YogiMembership.publicView(access) : stored;
  return {includedAI:true,monthlyQuota:true,info,account,modelRevision:state.modelRevision,
    usageRevision:state.accountBinding?.usageRevision || 0};
}
async function modelState(expected) {
  await modelWrite;
  const state = await configStore.read();
  if (expected !== undefined && expected !== state.modelRevision) throw modelFailure('stale');
  return state;
}
async function modelDocument(sender, observedURL=sender.url, allowInactive=false) {
  // Chrome may keep MessageSender.url at the document's entry path after pushState.
  let page;
  try { page=new URL(observedURL); } catch { throw modelFailure('document_changed'); }
  if (typeof observedURL!=='string' || observedURL.length>8192 || page.origin!==new URL(sender.url).origin ||
      page.username || page.password) throw modelFailure('document_changed');
  const id = sender.documentId;
  if (!id || (sender.documentLifecycle && sender.documentLifecycle!=='active') ||
      (await chrome.storage.session.get(id))[id] !== sender.tab.id) throw modelFailure('document_changed');
  const tab = await chrome.tabs.get(sender.tab.id).catch(()=>null);
  if (!tab || (!allowInactive && !tab.active) || tab.discarded || tab.frozen || tab.pendingUrl ||
      (sender.tab.windowId!==undefined && tab.windowId!==sender.tab.windowId) ||
      (tab.url && tab.url !== page.href)) throw modelFailure('document_changed');
  const probe = await chrome.tabs.sendMessage(tab.id, {type:'routeProbe'}, {documentId:id}).catch(() => null);
  if (probe?.url !== page.href) throw modelFailure('document_changed');
  return {...sender,tab:{...sender.tab,...tab},url:page.href};
}

const taskIdPattern=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
// Chrome may restart this worker while the user's other tab is active.
// Keep one owner per task tab. Each decision still probes that exact live document.
globalThis.YogiRunGrants = (() => {
  const storage=chrome.storage.session;
  const key=id=>'running-task:'+id;
  const read=async id=>(await storage.get(key(id)))[key(id)];
  let writing=Promise.resolve();
  function change(fn) {
    const result=writing.then(fn);
    writing=result.catch(()=>{});
    return result;
  }
  async function matches(record) {
    if (!record) return false;
    const state=await modelState();
    if (state.modelRevision!==record.modelRevision || state.accountBinding?.owner!==record.owner ||
        state.approvalMode!==record.mode || state.approvalRevision!==record.approvalRevision) return false;
    // Signing out or replacing a login can precede the next membership refresh.
    try { await YogiMembership.unchanged(state.accountBinding); return true; }
    catch { return false; }
  }
  async function forSource(sender,runId,goal) {
    await writing;
    const record=await read(sender.tab.id);
    if (!record || record.runId!==runId || record.documentId!==sender.documentId ||
        record.windowId!==sender.tab.windowId || (goal!==undefined && record.goal!==goal)) return null;
    return await matches(record) ? record : null;
  }
  async function liveGrant(owner,predicate) {
    const state = await storage.get(null);
    for (const [id,record] of Object.entries(state)) {
      if (!id.startsWith('running-task:') || record?.owner!==owner || !predicate(record) || !await matches(record)) continue;
      const tab = await chrome.tabs.get(record.tabId).catch(()=>null);
      if (!tab || tab.discarded || tab.frozen) continue;
      const frame = await chrome.webNavigation?.getFrame?.({tabId:record.tabId,frameId:0}).catch(()=>null);
      const handoffs = Object.values(state['agent-navigation-runs:'+record.windowId] || {});
      if (!frame || frame.documentId===record.documentId || record.manual?.expires>Date.now() || handoffs.some(p=>p.runId===record.runId && p.expires>Date.now()))
        return record;
    }
    return null;
  }
  const find = (owner,runId) => liveGrant(owner,record=>record.runId===runId);
  const busy = (account,exceptId,exceptTab) => liveGrant(account.owner,record=>record.runId!==exceptId && record.tabId!==exceptTab);
  function begin(msg,sender,workerLaunch=false) {
    return change(async()=>{
      if ((!workerLaunch && sender.tab.active===false) || !Number.isInteger(sender.tab.windowId) || typeof msg.runId!=='string' || !taskIdPattern.test(msg.runId) ||
          typeof msg.goal!=='string' || !msg.goal.trim() || msg.goal.length>1000) throw modelFailure('document_changed');
      // MessageSender.tab is Chrome's snapshot at submission. A switch during this
      // asynchronous validation is fine; the URL, document and window must still match.
      await modelDocument(sender,msg.observedURL,workerLaunch || sender.tab.active===true);
      const state=await modelState(msg.expectedModelRevision);
      if (!Number.isSafeInteger(msg.expectedModelRevision) || !['auto','browser'].includes(state.approvalMode) ||
          msg.approvalRevision!==state.approvalRevision) throw modelFailure('stale');
      const account=YogiMembership.check(state.accountBinding || {state:'signed_out'});
      await YogiMembership.unchanged(account);
      if (!YogiMembership.can(account,'parallel') && await busy(account,msg.runId,workerLaunch ? undefined : sender.tab.id))
        throw Error(uiText`다른 작업이 진행 중이에요. 끝난 뒤 다시 요청하거나 Max로 동시에 실행하세요.`);
      await storage.set({[key(sender.tab.id)]:{tabId:sender.tab.id,windowId:sender.tab.windowId,
        documentId:sender.documentId,runId:msg.runId,goal:msg.goal,mode:state.approvalMode,
        approvalRevision:state.approvalRevision,modelRevision:state.modelRevision,owner:account.owner}});
      return {};
    });
  }
  function end(sender,runId) {
    return change(async()=>{
      const record=await read(sender.tab.id);
      if (!record || record.documentId!==sender.documentId || (runId!==undefined && runId!==record.runId)) return;
      const request=inflight.get(record.documentId);
      if (request?.taskId===record.runId) request.controller.abort(modelFailure('document_changed'));
      await storage.remove(key(sender.tab.id));
    });
  }
  function rememberIntent(grant, reply, signal, listLookup) {
    return change(async()=>{
      const record=await read(grant.tabId);
      signal.throwIfAborted();
      if (!record || record.runId!==grant.runId || record.documentId!==grant.documentId ||
          record.goal!==grant.goal || record.owner!==grant.owner ||
          record.modelRevision!==grant.modelRevision || record.approvalRevision!==grant.approvalRevision)
        throw modelFailure('document_changed');
      // The hosted reply has already passed the intent schema in YogiAccount.model.
      // Only the goal classification follows the task, never page data or target IDs.
      record.intent={action:reply.action,value:reply.value};
      record.listLookup=listLookup===true;
      await storage.set({[key(grant.tabId)]:record});
    });
  }
  function transfer(source,destination) {
    return change(async()=>{
      const record=await read(source.tabId);
      if (record?.runId!==source.runId || record.documentId!==source.documentId ||
          destination.windowId!==record.windowId || !await matches(record)) return false;
      if (record.tabId!==destination.tabId) {
        const occupied=await read(destination.tabId);
        if (occupied?.documentId===destination.documentId && occupied.runId!==record.runId && await matches(occupied)) return false;
      }
      // Move ownership in one storage write, including across worker restarts.
      const move = {[key(destination.tabId)]:{...record,...destination}};
      if (record.tabId!==destination.tabId) move[key(record.tabId)] = null;
      await storage.set(move);
      if (record.tabId!==destination.tabId) await storage.remove(key(record.tabId));
      return true;
    });
  }
  function consumeNavigationRecovery(grant,url,step) {
    return change(async()=>{
      const record=await read(grant.tabId), recovery=record?.navigationRecovery;
      if (!record || record.runId!==grant.runId || record.documentId!==grant.documentId ||
          record.goal!==grant.goal || record.owner!==grant.owner || record.modelRevision!==grant.modelRevision ||
          record.approvalRevision!==grant.approvalRevision || !recovery || !Number.isInteger(step) || step<=recovery.step ||
          typeof url!=='string' || !url ||
          ![recovery.expectedURL,recovery.searchHome].includes(url) || !await matches(record)) return null;
      // Consume before opening a tab. A lost reply must not send the same recovery twice.
      record.navigationRecovery=null;
      record.recoveryTried=[...new Set([...(record.recoveryTried || []),url])].slice(-32);
      await storage.set({[key(record.tabId)]:record});
      return record;
    });
  }
  function manualWait(msg,sender) {
    return change(async()=>{
      const record=await read(sender.tab.id);
      if (!record || record.runId!==msg.runId || record.goal!==msg.goal || record.documentId!==sender.documentId ||
          record.windowId!==sender.tab.windowId || !await matches(record)) throw modelFailure('document_changed');
      if (msg.type==='manualWait') {
        const owner=await modelDocument(sender,msg.observedURL,true);
        const {step,history,userAnswers,priorKeys,attachments}=YogiAgentSession.checkpoint({...msg,expectedURL:owner.url},owner);
        const address=new URL(owner.url);
        record.manual={origin:address.origin,expires:Date.now()+15*60*1000,
          ...(msg.publicReturn && !address.search && !address.hash ? {returnPath:address.pathname} : {}),
          step,history,userAnswers,priorKeys,attachments};
      } else delete record.manual;
      await storage.set({[key(record.tabId)]:record});
      return {};
    });
  }
  async function manualOffer(sender) {
    const record=await read(sender.tab.id);
    if (!record?.manual || record.manual.expires<=Date.now() || record.windowId!==sender.tab.windowId ||
        record.manual.origin!==new URL(sender.url).origin || !await matches(record)) return null;
    return record;
  }
  function resumeManual(msg,sender) {
    return change(async()=>{
      const page=await modelDocument(sender,msg.observedURL);
      const record=await manualOffer(page);
      if (!record || record.runId!==msg.runId) throw modelFailure('document_changed');
      const [scope]=await chrome.scripting.executeScript({target:{tabId:record.tabId,documentIds:[page.documentId]},
        func:()=>globalThis.YogiPageAgent.publicNavigationURL(location.href)});
      if (scope?.documentId!==page.documentId || scope.result!==page.url) throw modelFailure('document_changed');
      await modelDocument(page,page.url);
      const {step,history,userAnswers,priorKeys,attachments}=record.manual;
      delete record.manual;
      record.documentId=page.documentId;
      await storage.set({[key(record.tabId)]:record});
      return {runId:record.runId,goal:record.goal,expectedURL:page.url,expectedModelRevision:record.modelRevision,
        approvalRevision:record.approvalRevision,backgroundAuthorized:true,step,history,userAnswers,priorKeys,attachments};
    });
  }
  async function offerManualOnReturn(tabId) {
    const record=await read(tabId);
    if (!record?.manual?.returnPath || record.manual.expires<=Date.now()) return;
    const tab=await chrome.tabs.get(tabId);
    if (!tab.active || tab.discarded || tab.frozen || tab.pendingUrl || tab.status!=='complete' || tab.windowId!==record.windowId) return;
    const frame=await chrome.webNavigation.getFrame({tabId,frameId:0});
    if (!frame?.documentId || frame.documentId===record.documentId ||
        frame.url!==record.manual.origin+record.manual.returnPath || !await matches(record)) return;
    const target={tabId,documentIds:[frame.documentId]};
    await chrome.scripting.executeScript({target,files});
    await chrome.tabs.sendMessage(tabId,{type:'offerManualReturn',expectedURL:frame.url},{documentId:frame.documentId});
  }
  function forget(id) {
    for (const request of inflight.values()) {
      if (request.tabId===id) request.controller.abort(modelFailure('document_changed'));
    }
    void change(()=>storage.remove(key(id))).catch(()=>{});
  }
  chrome.tabs?.onRemoved?.addListener(forget);
  chrome.tabs?.onReplaced?.addListener((_added,removed)=>forget(removed));
  chrome.tabs?.onDetached?.addListener(forget);
  chrome.tabs?.onUpdated?.addListener((id,delta)=>{
    if (delta.frozen || delta.discarded) forget(id);
    else if (delta.status==='complete') void offerManualOnReturn(id).catch(()=>{});
  });
  chrome.tabs?.onActivated?.addListener(({tabId})=>{void offerManualOnReturn(tabId).catch(()=>{});});
  return {begin,end,forSource,rememberIntent,transfer,consumeNavigationRecovery,busy,find,manualWait,manualOffer,resumeManual};
})();
async function openSettingsTab(windowId) {
  // First install has no window to target; otherwise stay in the window that asked.
  const scope = windowId === undefined ? {} : {windowId};
  const [existing] = await chrome.tabs.query({...scope, url:settingsURL});
  if (existing) return chrome.tabs.update(existing.id, {active:true});
  return chrome.tabs.create({...scope, url:settingsURL, active:true});
}

chrome.runtime.onInstalled?.addListener(({ reason }) => {
  ensureUninstallSurvey();
  if (reason === 'install') void chrome.tabs.create({url:chrome.runtime.getURL('welcome.html'), active:true}).catch(() => {});
});

// Chrome opens the action popup even on tabs that cannot host a content script.
// On ordinary web pages the same action toggles the in-page companion.
async function openFromToolbar(msg, sender) {
  const tab = await YogiTabs.popupSource(msg, sender);
  const fallback = {inline:false, popupDocumentId:tab.popupDocumentId};
  const failure = await YogiTabs.popupFailure(tab.id);
  if (failure) return {...fallback, failure:failure.message};
  if (tab.url && !/^https?:\/\//i.test(tab.url)) return fallback;
  const currentPopupTab = () => YogiTabs.popupSource({...msg, popupDocumentId:tab.popupDocumentId}, sender);
  await YogiAgentVision.grant(tab, async () => (await currentPopupTab()).url === tab.url);
  try {
    if (await YogiAgentSession.resume(tab.id, true) || await YogiTabs.resume(tab.id, true)) return {inline:true};
    const frames = await chrome.scripting.executeScript({target:{tabId:tab.id}, files});
    const documentId = frames.find(frame => frame.frameId === 0)?.documentId;
    if (!documentId) return fallback;
    // Injection can finish after the user switches tabs or dismisses the popup.
    await currentPopupTab();
    await YogiTabs.verifyPanel(tab.id, documentId);
    const reply = await chrome.tabs.sendMessage(tab.id, {type:'toggle'}, {documentId});
    if (reply?.ok !== true) return fallback;
  } catch {
    return fallback;
  }
  await Promise.allSettled([
    chrome.action.setBadgeText({tabId:tab.id, text:''}),
    chrome.action.setTitle({tabId:tab.id, title:uiText`요기 열기 · 닫기`}),
  ]);
  return {inline:true};
}

async function broadcast(type, payload) {
  const activeDocuments = await chrome.storage.session.get();
  await Promise.all(
    Object.entries(activeDocuments).filter(([, tabId]) => Number.isInteger(tabId)).map(async ([documentId, tabId]) => {
      try {
        await chrome.tabs.sendMessage(tabId, { type, ...payload }, { documentId });
      } catch {
        await chrome.storage.session.remove(documentId);
      }
    }),
  );
}
async function notifyHistoryDeletion(result) {
  if (result.deletedThreadIds?.length || result.runIds?.length) {
    await broadcast('chatDeleted', {threadIds:result.deletedThreadIds, runIds:result.runIds,
      ...(result.deletedThread ? {threadId:result.deletedThread} : {})}).catch(() => {});
  }
  return result;
}
if (globalThis.YogiWork) {
  YogiWork.kick();
  chrome.alarms.onAlarm.addListener(alarm => { if (alarm.name === YogiWork.alarm) YogiWork.kick(); });
  chrome.runtime.onStartup?.addListener(YogiWork.kick);
  chrome.windows.onCreated?.addListener(YogiWork.kick);
  chrome.permissions.onAdded?.addListener(YogiWork.kick);
  chrome.tabs.onUpdated.addListener((id,change) => {
    if (change.status !== 'complete') return;
    const key=YogiWork.tabKey(id);
    void chrome.storage.session.get(key).then(s=>{if(s[key]) YogiWork.kick();}).catch(()=>{});
  });
}
const retryHistory = () => { void globalThis.YogiHistory?.retryPending().catch(() => {}); };
chrome.runtime.onStartup?.addListener(retryHistory);
globalThis.addEventListener?.('online', retryHistory);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.accountBinding?.oldValue?.owner !== changes.accountBinding?.newValue?.owner ||
      changes.yogiCloudSession?.oldValue?.userId !== changes.yogiCloudSession?.newValue?.userId)
    void broadcast('chatAccountChanged', {});
  if (changes.yogiCloudSession || changes.approvalMode ||
      changes.accountBinding?.oldValue?.state !== changes.accountBinding?.newValue?.state) globalThis.YogiWork?.kick();
  if (changes.language) void broadcast('language', {language:globalThis.YogiI18n?.normalize(changes.language.newValue) || 'ko'});
  if (changes.theme) void broadcast('theme', {theme:configStore.theme(changes.theme.newValue)});
  if (changes.guideTextSize || changes.speechRate || changes.narrationVoice || changes.readAloud || changes.showSuggestions) {
    void configStore.read().then(({guideTextSize,speechRate,narrationVoice,readAloud,showSuggestions}) =>
      broadcast('readingOptions',{guideTextSize,speechRate,narrationVoice,readAloud,showSuggestions})).catch(() => {});
  }
  if (changes.color) void broadcast('color', { color: changes.color.newValue });
  if (changes.approvalMode && changes.approvalRevision) {
    void broadcast('approvalMode', configStore.approval({
      approvalMode: changes.approvalMode.newValue,
      approvalRevision: changes.approvalRevision.newValue,
    }));
  } else if (changes.approvalMode || changes.approvalRevision) {
    void configStore.read().then(state => broadcast('approvalMode', configStore.approval(state))).catch(() => {});
  }
  if (changes.modelRevision || changes.accountBinding)
    void configStore.read().then(state => broadcast('model', publicSelection(state))).catch(() => {});
});
// Draft previews and one-step cursor guidance use the same metered server API
// as the autonomous planner. The page still verifies the candidate before acting.
function guidanceObservation(data) {
  if (typeof data?.question !== 'string' || !Array.isArray(data.candidates) ||
      !data.candidates.length || data.candidates.length > 80) throw Error(uiText`현재 화면의 대상을 다시 확인해 주세요.`);
  return YogiAgentModel.checked({
    observationId:data.observationId, goal:data.question, actor:'user', observation:[], history:[],
    candidates:data.candidates.map(({id,name,role}) => {
      let actions=['focus'];
      if (data.draft === true) actions=['type'];
      else if (['button','link','checkbox','radio','switch','tab','menuitem','option','summary','combobox','listbox'].includes(role)) actions=['click','focus'];
      else if (['textbox','searchbox','spinbutton'].includes(role)) actions=['type','focus'];
      return {id,name,role,actions};
    }),
  });
}
function guidanceReply(reply, observation, draft) {
  if (!reply.targetId) throw Object.assign(Error(uiText`현재 화면에서 이 요청에 맞는 대상을 찾지 못했어요.`),{code:'no_match'});
  const role=observation.candidates.find(candidate=>candidate.id===reply.targetId)?.role;
  const action=reply.action==='type' ? 'input' : role==='slider' ? 'drag' : reply.action;
  return {targetId:reply.targetId,guide:reply.guide,reason:reply.reason,action,...(draft ? {text:reply.value} : {})};
}
async function handle(msg, sender) {
  if (sender.id !== chrome.runtime.id) throw Error(uiText`허용되지 않은 요청이에요.`);
  const trusted = sender.url?.split('#')[0] === settingsURL;
  const content =
    !trusted && sender.tab?.id != null && sender.frameId === 0 && /^https?:/.test(sender.url || '');
  if (['voicePageReady','voicePageSubmit'].includes(msg.type)) return YogiVoiceBridge.handle(msg,sender);
  if (content && msg.type === 'voiceCaptureStart') return YogiVoiceCapture.start(sender,msg,()=>modelDocument(sender,msg.observedURL));
  if (content && msg.type === 'voiceCaptureStop') return YogiVoiceCapture.cancel(sender,msg);
  if (content && msg.type === 'openVoicePage') return YogiVoiceBridge.open(await modelDocument(sender,msg.observedURL),msg);
  if (msg.type === 'toolbarOpen') return openFromToolbar(msg, sender);
  if (['workCreate','workList','workRemove','workContinue','workOpen'].includes(msg.type)) {
    const starter = sender.frameId===0 && (sender.url===chrome.runtime.getURL('start.html') ||
      (msg.type==='workCreate' && !!sender.tab && sender.url===chrome.runtime.getURL('welcome.html')));
    if (!content && !trusted && !starter) throw Error(uiText`허용되지 않은 화면이에요.`);
    return YogiWork.handle(msg,sender,trusted,starter);
  }
  if (msg.type === 'startWebGoal') return YogiTabs.startWebGoal(msg,sender);
  if (sender.url === chrome.runtime.getURL('start.html') + '#permission' && sender.frameId === 0 &&
      ['getStartPermission','finishStartPermission','cancelStartPermission'].includes(msg.type)) {
    return YogiTabs[msg.type](msg, sender);
  }
  if (sender.frameId===0 && sender.url?.startsWith(chrome.runtime.getURL('handoff-access.html')+'?') &&
      ['agentAccessInfo','agentAccessFinish','agentAccessCancel'].includes(msg.type)) return YogiHandoffPermission.handle(msg,sender);
  const tourAccount = sender.frameId === 0 && sender.url === chrome.runtime.getURL('welcome.html') &&
    ['accountStatus','accountSignIn'].includes(msg.type);
  if (!trusted && !content && !tourAccount) throw Error(uiText`허용되지 않은 화면이에요.`);
  if ((trusted || content) && msg.type==='planCompare') return YogiPlans.compare(content ? await modelDocument(sender,msg.observedURL) : sender);
  if (content && msg.type==='planPickResource') return YogiPlans.pick(await modelDocument(sender,msg.observedURL));
  if (trusted && sender.frameId===0 && msg.type==='planSettings') return YogiPlans.settings(msg,sender);
  if (content && msg.type === 'firstUse') return offerFirstUse(sender);
  if(content && ['computerPrepare','computerStep','computerInput','computerClose'].includes(msg.type)) return YogiComputerWorker.handle(msg,sender);
  if (content && msg.type === 'decisionElements') {
    const verify = async () => {
      const grant = await YogiRunGrants.forSource(sender,msg.runId,msg.goal);
      if (msg.backgroundAuthorized && !grant) throw modelFailure('document_changed');
      await modelState(msg.expectedModelRevision);
      return modelDocument(sender,msg.observedURL,!!grant);
    };
    return YogiDecisionElements.read({...sender,url:msg.observedURL},msg.observationId,msg.ids,verify);
  }
  if (content && ['manualWait','manualFinished'].includes(msg.type)) return YogiRunGrants.manualWait(msg,sender);
  if (content && msg.type==='resumeManual') return YogiRunGrants.resumeManual(msg,sender);
  if (content && msg.type === 'agentBegin') return YogiRunGrants.begin(msg,sender);
  if (content && msg.type === 'agentRequestAccess') {
    const source = await modelDocument(sender,msg.sourceURL);
    return YogiHandoffPermission.open(msg,source);
  }
  if (content && msg.type === 'agentVerify') {
    await modelDocument(sender,msg.observedURL,true);
    const grant=await YogiRunGrants.forSource(sender,msg.runId,msg.goal);
    if (!grant || grant.modelRevision!==msg.expectedModelRevision || grant.goal!==msg.goal)
      throw modelFailure('document_changed');
    return {};
  }
  if (content && ['panelHistory','panelThread'].includes(msg.type)) {
    const ownThread=msg.type==='panelThread' && msg.taskId===msg.runId &&
      await YogiRunGrants.forSource(sender,msg.taskId);
    const document = await modelDocument(sender,msg.observedURL,!!ownThread);
    return YogiHistory.handle(msg, document, false, () => modelDocument(sender,msg.observedURL,!!ownThread));
  }
  if (content && ['panelDeleteThread','panelClearHistory'].includes(msg.type)) {
    return notifyHistoryDeletion(await YogiHistory.handle(msg, sender, false,
      () => modelDocument(sender, msg.observedURL)));
  }
  if (['historyList','historyImport','historyDelete','historyStart','historyReply','historyOutcome'].includes(msg.type)) {
    const done=content && msg.type==='historyOutcome' && typeof msg.runId==='string' && taskIdPattern.test(msg.runId);
    if (done) await globalThis.YogiWork?.outcome(msg,sender);
    const [result]=await Promise.all([YogiHistory.handle(msg,sender,trusted),
      done && YogiRunGrants.end(sender,msg.runId),done && YogiAgentSession.finished(sender,msg.runId)]);
    if (done) globalThis.YogiWork?.kick();
    return notifyHistoryDeletion(result);
  }
  const documentKey = sender.documentId;
  const expectedModel = content ? msg.expectedModelRevision : undefined;
  if (['accountStatus','accountSignIn','accountSignOut','accountCheckout'].includes(msg.type)) {
    if (content) sender=await modelDocument(sender,msg.observedURL);
    if (msg.type==='accountSignOut' && !trusted) throw Error(uiText`설정에서 로그아웃해 주세요.`);
    if (msg.type==='accountSignIn') await YogiAccount.signIn();
    if (msg.type==='accountSignOut') await YogiAccount.signOut();
    const access=await YogiMembership.read();
    if (msg.type==='accountCheckout') {
      if (msg.intervalMonths!==undefined && ![1,12].includes(msg.intervalMonths))
        throw Object.assign(Error(uiText`결제 주기를 다시 선택해 주세요.`),{code:'invalid'});
      if (msg.intervalMonths===12) {
        const selection=publicSelection(await modelState(),access), offer=selection.account.annualOffer;
        if (selection.account.state!=='free' || msg.expectedModelRevision!==selection.modelRevision ||
            !offer || msg.expectedPriceKrw!==offer.priceKrw || msg.expectedAllowance?.unit!=='krw' ||
            msg.expectedAllowance.limit!==offer.monthlyBudgetKrw) return {...selection,checkoutOpened:false};
      }
      if (msg.expectedFreeResetAt!==undefined) {
        const selection=publicSelection(await modelState(),access), {account}=selection, usage=account.usage;
        // A dialog may outlive its sign-in or the allowance that triggered it.
        if (selection.modelRevision!==msg.expectedModelRevision || account.state!=='free' || usage?.unit!=='tasks' ||
            usage.used<usage.limit || usage.resetsAt!==msg.expectedFreeResetAt || !(Date.parse(usage.resetsAt)>Date.now()))
          return {...selection,checkoutOpened:false};
      }
      YogiMembership.check(access);
      if (access.state==='free') {
        const {url}=await YogiAccount.checkout(msg.expectedPriceKrw,msg.expectedAllowance,msg.intervalMonths);
        if (access.session!==await YogiAccount.accountKey()) throw modelFailure('stale');
        if (content) await modelDocument(sender);
        await chrome.tabs.create({url,...(Number.isInteger(sender.tab?.windowId) ? {windowId:sender.tab.windowId} : {})});
      }
    }
    return publicSelection(await modelState(),access);
  }
  if (content) {
    if (msg.type === 'openFromLogo') {
      const tab = await chrome.tabs.get(sender.tab.id);
      // Chrome can omit Tab.url when the user has granted access only to the
      // current document. Pin injection to the sender's top-level document ID.
      if (!sender.documentId || !tab.active || tab.pendingUrl ||
          (tab.url && new URL(tab.url).origin !== new URL(sender.url).origin))
        throw Object.assign(Error(uiText`탭을 앞으로 가져온 뒤 요기를 다시 눌러 주세요.`),{code:'inactive'});
      if (await YogiAgentSession.resume(tab.id, true) || await YogiTabs.resume(tab.id, true)) return {};
      const target = {tabId:tab.id, documentIds:[sender.documentId]};
      const previous = await chrome.tabs.sendMessage(tab.id,{type:'routeProbe'},{documentId:sender.documentId}).catch(()=>null);
      if (!previous?.url) {
        try { await chrome.scripting.executeScript({target, files}); }
        catch { throw Object.assign(Error(uiText`현재 문서에 접근할 수 없어요.`),{code:'permission'}); }
      }
      try {
        await YogiTabs.verifyPanel(tab.id, sender.documentId);
        const opened=await chrome.tabs.sendMessage(tab.id, {type:'expandLogo'}, {documentId:sender.documentId});
        if (!opened?.ok) throw Error();
      } catch { throw Object.assign(Error(uiText`요기 업데이트를 적용한 뒤 페이지를 새로고침해 주세요.`),{code:'update'}); }
      return {};
    }
    if (['agentArm','agentOpen','agentFollow','agentReturn'].includes(msg.type))
      YogiMembership.check(await YogiMembership.read());
    if (msg.type==='agentDisarm' && msg.closeRun===true) await YogiRunGrants.end(sender,msg.runId);
    if (['agentArm','agentDisarm','agentOpen','agentFollow','agentReturn','agentNavigationPending','agentHandoffStatus'].includes(msg.type)) return YogiAgentSession.handle(msg,sender);
  }
  if (msg.type === 'cancel' && content) {
    const request = inflight.get(documentKey);
    if (request && request.id === msg.id) request.controller.abort();
    return {};
  }
  if (msg.type === 'closed' && content) {
    inflight.get(documentKey)?.controller.abort();
    await Promise.all([chrome.storage.session.remove(documentKey),
      !msg.pagehide && YogiAgentSession.closed(sender),
      !msg.pagehide && YogiRunGrants.end(sender)]);
    return {};
  }
  if (msg.type === 'preferences') {
    if (content) {
      await chrome.storage.session.set({ [documentKey]:sender.tab.id, ['logo-tab:' + sender.tab.id]:new URL(sender.url).origin });
    }
    const access = await YogiMembership.read();
    const state = await configStore.read();
    const paused=content && await YogiRunGrants.manualOffer(sender);
    return { ...(paused ? {pausedRunId:paused.runId} : {}), searchHome:YogiDestinations.searchHomepage(state.searchHome), language:state.language, color: state.color, theme:state.theme, logoCorner:state.logoCorner, guideTextSize:state.guideTextSize, speechRate:state.speechRate, narrationVoice:state.narrationVoice, readAloud:state.readAloud, showSuggestions:state.showSuggestions, computerControl:state.computerControl, ...publicSelection(state,access), ...configStore.approval(state) };
  }
  if (msg.type === 'setApprovalMode') return saveApproval(msg.approvalMode);
  if (msg.type === 'setLogoCorner' && configStore.logoCorners.includes(msg.corner)) {
    await chrome.storage.local.set({logoCorner:msg.corner});
    return {};
  }
  if (msg.type === 'settings' && content) {
    await openSettingsTab(sender.tab.windowId);
    return {};
  }
  if (msg.type === 'agentStep' || msg.type === 'ask') {
    if (!content || !Number.isSafeInteger(expectedModel)) throw modelFailure('stale');
    const agent = msg.type === 'agentStep';
    const payload = agent ? YogiAgentModel.checked(msg.payload) : guidanceObservation(msg.payload);
    if (typeof msg.taskId!=='string' || !taskIdPattern.test(msg.taskId))
      throw Error(uiText`이 작업의 요청 번호를 확인할 수 없어요. 요기를 다시 열어 주세요.`);
    const activeWhenSent=sender.tab.active!==false;
    const grant=agent && payload.actor!=='user' && await YogiRunGrants.forSource(sender,msg.taskId,payload.goal);
    if (msg.backgroundAuthorized===true && !grant) throw modelFailure('document_changed');
    const checkDocument=async (url=sender.url)=>{
      if (grant && !await YogiRunGrants.forSource(sender,msg.taskId,payload.goal)) throw modelFailure('document_changed');
      return modelDocument(sender,url,!!grant);
    };
    sender=await checkDocument(msg.observedURL);
    const membership=YogiMembership.check(await YogiMembership.read());
    const preferences = await modelState(expectedModel);
    payload.language = globalThis.YogiI18n?.resolve(preferences.language) || 'ko';
    inflight.get(documentKey)?.controller.abort();
    const current={id:agent ? payload.observationId : payload.candidates[0].id,
      tabId:sender.tab.id,taskId:msg.taskId,controller:new AbortController()};
    inflight.set(documentKey,current);
    let modelRequested=false, stopped=false, answerReady=false;
    try {
      const options={signal:current.controller.signal,taskId:msg.taskId,taskGoal:payload.goal,
        requireDecisions:agent && !payload.phase && payload.actor!=='user'};
      if (agent && (msg.viewportMap || msg.layoutMap)) {
        if (msg.viewportMap && activeWhenSent && sender.tab.active) options.image = await YogiAgentVision.capture(sender,{observationId:payload.observationId,
          candidates:payload.candidates,viewportMap:msg.viewportMap},options.signal);
        options.signal.throwIfAborted();
        if (!options.image && msg.layoutMap) options.image = await YogiAgentLayout.render(msg.layoutMap,payload.candidates);
        await checkDocument();
        await modelState(expectedModel);
        options.signal.throwIfAborted();
      }
      await YogiMembership.unchanged(membership);
      options.signal.throwIfAborted();
      await checkDocument();
      options.signal.throwIfAborted();
      const intentRequest=grant && payload.phase==='intent';
      if (intentRequest && grant.intent && (grant.listLookup===true)===(payload.listLookup===true)) {
        answerReady=true;
        return {answer:{observationId:payload.observationId,...grant.intent},model:YogiMembership.serviceName,usedImage:false};
      }
      modelRequested=true;
      const result=await YogiAccount.model(payload,options);
      await YogiMembership.unchanged(membership);
      if (current.controller.signal.aborted) throw current.controller.signal.reason?.code==='document_changed'
        ? current.controller.signal.reason : modelFailure('stale');
      await checkDocument();
      if (intentRequest) await YogiRunGrants.rememberIntent(grant,result.reply,current.controller.signal,payload.listLookup);
      answerReady=true;
      return {answer:agent ? result.reply : guidanceReply(result.reply,payload,msg.payload.draft===true),
        model:YogiMembership.serviceName,...(agent ? {usedImage:result.usedImage===true} : {})};
    } catch (error) {
      // Keep the reason a request failed. Only a cancelled one is explained by a changed plan.
      stopped=!current.controller.signal.aborted;
      throw error;
    } finally {
      if (inflight.get(documentKey) === current) inflight.delete(documentKey);
      // A provider can use part of the allowance even when a step fails. Publish
      // the server balance for both the companion and settings after either outcome.
      if (modelRequested) await YogiMembership.refreshAfterStep().catch(() => {});
      if (!stopped && expectedModel !== undefined) await modelState(expectedModel);
      if (answerReady && grant) await checkDocument();
    }
  }
  throw Error(uiText`지원하지 않는 요청이에요.`);
}
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  Promise.resolve(languageReady).then(() => handle(msg, sender)).then(
    (value) => sendResponse({ ok: true, value }),
    (error) => sendResponse({ ok: false, code: error.code, message: globalThis.YogiI18n?.text(error.message) || error.message || uiText`연결할 수 없어요.` }),
  );
  return true;
});
