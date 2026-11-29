importScripts('config.js', 'account-config.js', 'account.js', 'membership.js', 'agent-model.js', 'agent-vision.js', 'agent-layout.js', 'providers.js', 'destinations.js', 'tab-routing.js', 'tab-picker.js', 'agent-session.js', 'presence.js');
importScripts('conversation-history.js');

const configStore = YogiConfig;
const providers = YogiProviders;
const files = ['dock.js', 'destinations.js', 'cursor.js', 'control-indicator.js', 'elements.js', 'scroll.js', 'typing.js', 'voice.js',
  'code-task.js', 'graph-task.js', 'slides-task.js', 'tasks.js', 'account-ui.js', 'model-picker.js', 'agent-keys.js', 'page-agent.js', 'agent-runner.js', 'first-use.js', 'companion.js'];
const webApps = { claude: 'https://claude.ai/new', gemini: 'https://gemini.google.com/app' };
const inflight = new Map();
let manualStepWrite = Promise.resolve();
function withManualStep(operation) {
  const next = manualStepWrite.then(operation);
  manualStepWrite = next.catch(() => {});
  return next;
}
async function fingerprint(payload) {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  return Array.from(digest, b => b.toString(16).padStart(2,'0')).join('');
}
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
  if (!configStore.approvalModes.includes(approvalMode)) throw Error('승인 방식을 다시 선택해 주세요.');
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
const modelModes = {chatgpt:['subscription'], claude:['web','api'], gemini:['web','api'], custom:['api']};
const modelErrors = {
  setup:'설정에서 연결 방식과 모델 접근 권한을 확인해 주세요.',
  login:'설정에서 이 연결의 로그인 또는 API 키를 확인해 주세요.',
  limit:'이 연결의 사용 한도에 도달했어요.',
  network:'모델 목록을 가져오지 못했어요. 연결을 확인해 주세요.',
  catalog_unavailable:'모델 목록을 제공하지 않아요. 모델 ID를 직접 입력할 수 있어요.',
  stale:'모델 설정이 바뀌었어요. 목록을 다시 열어 주세요.',
  document_changed:'작업할 탭이나 화면이 바뀌었어요. 해당 탭을 선택한 뒤 다시 요청해 주세요.',
};
function modelFailure(code = 'setup') {
  return Object.assign(Error(modelErrors[code]), {code});
}
function validateProfile(provider, mode) {
  if (!Object.hasOwn(modelModes, provider) || (mode !== undefined && !modelModes[provider].includes(mode)))
    throw modelFailure();
}
function exposesKey(text, key) {
  return key && (text === key || (key.length >= 8 || /(?:key|token|bearer|secret)\s*[:=\s]/i.test(text)) && text.includes(key));
}
function serializeModel(operation) {
  const result = modelWrite.then(operation);
  modelWrite = result.catch(() => {});
  return result;
}
function publicSelection(state) {
  const account=YogiMembership.publicView(state.accountBinding || {state:'signed_out'});
  const info=account.state==='pro' && state.personalModel ? configStore.publicInfo(configStore.profile(state)) :
    {provider:'yogi',mode:'hosted',name:'요기 기본 모델',method:'요기 제공',model:account.defaultModel};
  return {info,account,modelRevision:state.modelRevision};
}
async function modelState(expected) {
  await modelWrite;
  const state = await configStore.read();
  if (expected !== undefined && expected !== state.modelRevision) throw modelFailure('stale');
  return state;
}
function publishableModel(id, p) {
  return configStore.modelId(id) && !exposesKey(id,p.apiKey) && !configStore.exposesBase(id,p);
}
async function modelDocument(sender) {
  const id = sender.documentId;
  if (!id || (await chrome.storage.session.get(id))[id] !== sender.tab.id) throw modelFailure('document_changed');
  const tab = await chrome.tabs.get(sender.tab.id).catch(()=>null);
  if (!tab?.active || tab.pendingUrl || (tab.url && tab.url !== sender.url)) throw modelFailure('document_changed');
  const probe = await chrome.tabs.sendMessage(tab.id, {type:'routeProbe'}, {documentId:id}).catch(() => null);
  if (probe?.url !== sender.url) throw modelFailure('document_changed');
}
async function patchProfile(msg, sender, membership) {
  const {provider, patch} = msg;
  validateProfile(provider);
  if (!patch || typeof patch !== 'object' || Array.isArray(patch) ||
      Object.keys(patch).some(k => !['mode','model','modelEntry','baseUrl','effort'].includes(k))) throw modelFailure();
  if (Object.hasOwn(patch,'mode')) validateProfile(provider, patch.mode);
  if (Object.hasOwn(patch,'model') && !configStore.modelId(patch.model)) throw modelFailure();
  if (Object.hasOwn(patch,'modelEntry') && !['list','manual'].includes(patch.modelEntry)) throw modelFailure();
  if (Object.hasOwn(patch,'baseUrl') && (provider !== 'custom' || typeof patch.baseUrl !== 'string' || patch.baseUrl.length > 4096))
    throw modelFailure();
  // Only the Codex subscription takes a reasoning level. Empty means automatic.
  if (Object.hasOwn(patch,'effort') && (provider !== 'chatgpt' ||
      (patch.effort !== '' && !configStore.efforts.includes(patch.effort)))) throw modelFailure();
  const hasSecret = Object.hasOwn(msg,'secret');
  if (hasSecret && (provider === 'chatgpt' || typeof msg.secret !== 'string' || msg.secret.length > 16384)) throw modelFailure();
  return serializeModel(async () => {
    const state = await configStore.read();
    if (msg.expectedRevision !== undefined && msg.expectedRevision !== state.modelRevision) throw modelFailure('stale');
    if (sender) await modelDocument(sender);
    await YogiMembership.unchanged(membership);
    const old = state.profiles[provider] || {};
    const next = {...old,...patch};
    const before = configStore.profile(state,provider);
    const profile = {...before,...patch};
    if (hasSecret && provider === 'custom' && msg.secretBaseUrl !== profile.baseUrl) throw modelFailure('stale');
    const nextProvider = msg.activate === true ? provider : state.provider;
    const secretBefore = hasSecret || provider !== 'chatgpt' && patch.model
      ? await configStore.secret(profile) : undefined;
    if (profile.model && (configStore.exposesBase(profile.model,profile) ||
        exposesKey(profile.model,secretBefore) || exposesKey(profile.model,msg.secret))) throw modelFailure();
    const changedSecret = hasSecret && msg.secret !== secretBefore;
    const personalModel=state.personalModel || msg.activate===true;
    if (personalModel===state.personalModel && !changedSecret && !msg.refreshAccount && nextProvider === state.provider &&
        Object.keys(patch).every(k => patch[k] === before[k]))
      return publicSelection(state);
    const update = {provider:nextProvider, personalModel, profiles:{...state.profiles,[provider]:next}, modelRevision:state.modelRevision + 1};
    if (changedSecret) await configStore.secret(profile, msg.secret);
    try {
      await YogiMembership.unchanged(membership);
      await chrome.storage.local.set(update);
    } catch (error) {
      if (changedSecret) await configStore.secret(profile,secretBefore);
      throw error;
    }
    for (const pending of inflight.values()) {
      if (pending.modelRevision !== undefined && pending.modelRevision !== update.modelRevision)
        pending.controller.abort();
    }
    return publicSelection({...state,...update});
  });
}
async function modelChoices(msg) {
  await modelWrite;
  const state = await configStore.read();
  validateProfile(msg.provider, msg.mode);
  const p = configStore.profile(state,msg.provider);
  if (msg.mode !== undefined) p.mode = msg.mode;
  validateProfile(p.provider,p.mode);
  const subscription = p.mode === 'subscription';
  const view = {provider:p.provider,mode:p.mode,model:p.mode !== 'web' && configStore.modelId(p.model) && !configStore.exposesBase(p.model,p) ? p.model : '',
    ...(subscription ? {effort:configStore.efforts.includes(p.effort) ? p.effort : ''} : {}),
    models:[],defaultModel:'',modelRevision:state.modelRevision};
  if (p.mode === 'web') return view;
  try {
    if (p.mode === 'api') p.apiKey = await configStore.secret(p);
    // Only worker-selected profiles reach the network. Project metadata into a public response.
    const sensitive = text => exposesKey(text,p.apiKey) || configStore.exposesBase(text,p);
    if (sensitive(view.model)) view.model = '';
    const metadata = await providers.test(p);
    const seen = new Set();
    for (const row of metadata.models || []) {
      if (!configStore.modelId(row?.id) || !row.id || sensitive(row.id) || seen.has(row.id)) continue;
      seen.add(row.id);
      const name = typeof row.name === 'string' && row.name.length <= 180 && !/[\p{C}]/u.test(row.name) &&
        !/(?:[a-z][\w+.-]*:\/\/|[^\s@]+@[^\s@]+)/iu.test(row.name) && !sensitive(row.name) ? row.name : row.id;
      const item = {id:row.id, name};
      // Keep only known reasoning levels, shallowest first, as reported for this account's model.
      const levels = subscription && Array.isArray(row.efforts) ? configStore.efforts.filter(e => row.efforts.includes(e)) : [];
      if (levels.length) {
        item.efforts = levels;
        if (levels.includes(row.defaultEffort)) item.defaultEffort = row.defaultEffort;
      }
      view.models.push(item);
    }
    if (seen.has(metadata.defaultModel)) view.defaultModel = metadata.defaultModel;
    if (metadata.statusCode === 'catalog_unavailable') throw modelFailure('catalog_unavailable');
  } catch (err) {
    const code = Object.hasOwn(modelErrors,err?.code) ? err.code : 'network';
    Object.assign(view,{statusCode:code,message:modelErrors[code]});
  }
  await modelWrite;
  if ((await configStore.read()).modelRevision !== state.modelRevision) throw modelFailure('stale');
  return view;
}
async function selectModel(msg, sender, membership) {
  validateProfile(msg.provider,msg.mode);
  if (!msg.mode || !configStore.modelId(msg.model)) throw modelFailure();
  const effort = msg.effort ?? '';
  if (typeof effort !== 'string' || (effort && (msg.mode !== 'subscription' || !configStore.efforts.includes(effort))))
    throw modelFailure();
  await modelWrite;
  const state = await configStore.read();
  if (msg.expectedRevision !== undefined && msg.expectedRevision !== state.modelRevision) throw modelFailure('stale');
  const patch = {mode:msg.mode};
  if (msg.mode === 'web') {
    if (msg.model) throw modelFailure();
  } else {
    const manual = msg.manual === true && msg.mode === 'api';
    if (manual && !msg.model) throw modelFailure();
    if (!manual) {
      const metadata = await modelChoices(msg);
      if (metadata.statusCode) throw modelFailure(metadata.statusCode);
      if (msg.model ? !metadata.models.some(m => m.id === msg.model) : msg.mode !== 'subscription' || !metadata.defaultModel)
        throw modelFailure('stale');
      // The level must be one the chosen model (or the current Codex default) reports right now.
      if (effort && !metadata.models.find(m => m.id === (msg.model || metadata.defaultModel))?.efforts?.includes(effort))
        throw modelFailure('stale');
    }
    patch.model = msg.model;
    patch.modelEntry = manual ? 'manual' : 'list';
    // A model choice without a level returns to automatic, so no stale level outlives its model.
    if (msg.mode === 'subscription') patch.effort = effort;
  }
  return patchProfile({provider:msg.provider,activate:true,patch,expectedRevision:state.modelRevision},sender,membership);
}

async function openSettingsTab(windowId, provider, mode) {
  const url = new URL(settingsURL);
  if (provider !== undefined) {
    if (!Object.hasOwn(configStore.defaults, provider)) throw Error('제공자를 다시 선택해 주세요.');
    const methods = ['claude','gemini'].includes(provider) ? ['web','api'] : [configStore.defaults[provider].mode];
    if (mode !== undefined && !methods.includes(mode)) throw Error('연결 방식을 다시 선택해 주세요.');
    const params = new URLSearchParams({provider});
    if (mode) params.set('mode', mode);
    url.hash = params.toString();
  }
  const scope = windowId === undefined ? {} : { windowId };
  const tabs = await chrome.tabs.query({ ...scope, url: settingsURL });
  const existing = tabs.find(tab => tab.url === url.href);
  if (existing) return chrome.tabs.update(existing.id, { active: true });
  return chrome.tabs.create({ ...scope, url: url.href, active: true });
}

chrome.runtime.onInstalled?.addListener(({ reason }) => {
  if (reason === 'install') void openSettingsTab().catch(() => {});
});

async function toggleTab(tab) {
  if (!tab.id) return;
  let title = '이 화면에서는 요기를 열 수 없어요. 일반 웹페이지에서 눌러 주세요.';
  try {
    if (tab.url && !/^https?:\/\//i.test(tab.url)) throw Error(title);
    if (await YogiAgentSession.resume(tab.id, true) || await YogiTabs.resume(tab.id, true)) return;
    const frames = await chrome.scripting.executeScript({ target: { tabId: tab.id }, files });
    const documentId = frames.find(frame => frame.frameId === 0)?.documentId;
    title = '웹페이지에서 요기를 시작하지 못했어요. 확장 관리에서 요기를 새로고침하고 다시 열어 주세요.';
    await YogiTabs.enroll(tab.id, documentId);
    await chrome.tabs.sendMessage(tab.id, { type: 'toggle' }, { documentId });
    await chrome.action.setBadgeText({ tabId: tab.id, text: '' });
    await chrome.action.setTitle({ tabId: tab.id, title: '요기 열기 · 닫기' });
  } catch {
    await chrome.action.setBadgeText({ tabId: tab.id, text: '×' }).catch(() => {});
    await chrome.action
      .setTitle({ tabId: tab.id, title })
      .catch(() => {});
  }
}
chrome.action.onClicked.addListener(async tab => {
  await YogiAgentVision.grant(tab);
  await toggleTab(tab);
});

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
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.color) void broadcast('color', { color: changes.color.newValue });
  if (changes.approvalMode && changes.approvalRevision) {
    void broadcast('approvalMode', configStore.approval({
      approvalMode: changes.approvalMode.newValue,
      approvalRevision: changes.approvalRevision.newValue,
    }));
  } else if (changes.approvalMode || changes.approvalRevision) {
    void configStore.read().then(state => broadcast('approvalMode', configStore.approval(state))).catch(() => {});
  }
  if (changes.profiles || changes.provider || changes.modelRevision)
    void configStore.read().then(state => broadcast('model', publicSelection(state))).catch(() => {});
});
function checkedPayload(data) {
  if (
    typeof data?.question !== 'string' ||
    !data.question.trim() ||
    data.question.length > 900 ||
    !Array.isArray(data.candidates) ||
    !data.candidates.length ||
    data.candidates.length > 80
  )
    throw Error('현재 화면에서 질문할 요소를 다시 찾아 주세요.');
  const candidates = data.candidates.map((c) => {
    if (
      !/^(?:[0-9]{20}|[a-f0-9-]{32,36})_[0-9]{1,3}$/.test(c.id) ||
      typeof c.name !== 'string' ||
      c.name.length > 110 ||
      typeof c.role !== 'string' ||
      !/^[a-zA-Z -]{1,32}$/.test(c.role)
    )
      throw Error('화면 요소를 새로 확인해 주세요.');
    return { id: c.id, name: c.name, role: c.role };
  });
  return { question: data.question, candidates, draft: data.draft === true };
}
async function handle(msg, sender) {
  if (sender.id !== chrome.runtime.id) throw Error('허용되지 않은 요청이에요.');
  const trusted = sender.url?.split('#')[0] === settingsURL;
  const content =
    !trusted && sender.tab?.id != null && sender.frameId === 0 && /^https?:/.test(sender.url || '');
  const picker = sender.frameId === 0 && sender.url?.startsWith(chrome.runtime.getURL('tab-picker.html') + '?');
  if (picker && ['routePermissionInfo', 'routePermissionFinish'].includes(msg.type))
    return YogiTabPicker.handle(msg, sender);
  if (!trusted && !content) throw Error('허용되지 않은 화면이에요.');
  if (content && msg.type === 'firstUse') return offerFirstUse(sender);
  if (['historyList','historyDelete','historyStart','historyReply','historyOutcome'].includes(msg.type))
    return YogiHistory.handle(msg,sender,trusted);
  const documentKey = sender.documentId;
  const expectedModel = content ? msg.expectedModelRevision : undefined;
  if (['accountStatus','accountSignIn','accountSignOut','accountCheckout','useHosted'].includes(msg.type)) {
    if (content) await modelDocument(sender);
    if (msg.type==='accountSignOut' && !trusted) throw Error('설정에서 로그아웃해 주세요.');
    if (msg.type==='accountSignIn') await YogiAccount.signIn();
    if (msg.type==='accountSignOut') await YogiAccount.signOut();
    const access=await YogiMembership.read();
    if (msg.type==='accountCheckout') {
      if (!['trial','expired','pro'].includes(access.state)) YogiMembership.check(access);
      if (access.state!=='pro') {
        const {url}=await YogiAccount.checkout(msg.expectedPriceKrw);
        if (access.session!==await YogiAccount.accountKey()) throw modelFailure('stale');
        if (content) await modelDocument(sender);
        await chrome.tabs.create({url,...(Number.isInteger(sender.tab?.windowId) ? {windowId:sender.tab.windowId} : {})});
      }
    }
    if (msg.type==='useHosted') {
      YogiMembership.check(access,true);
      await serializeModel(async () => {
        await YogiMembership.unchanged(access);
        const state=await configStore.read();
        if (state.personalModel) await chrome.storage.local.set({personalModel:false,modelRevision:state.modelRevision+1});
      });
    }
    return publicSelection(await modelState());
  }
  if (content) {
    if (msg.type === 'openFromLogo') {
      const tab = await chrome.tabs.get(sender.tab.id);
      // Chrome can omit Tab.url when the user has granted access only to the
      // current document. Pin injection to the sender's top-level document ID.
      if (!sender.documentId || !tab.active || tab.pendingUrl ||
          (tab.url && new URL(tab.url).origin !== new URL(sender.url).origin))
        throw Object.assign(Error('탭을 앞으로 가져온 뒤 요기를 다시 눌러 주세요.'),{code:'inactive'});
      if (await YogiAgentSession.resume(tab.id, true) || await YogiTabs.resume(tab.id, true)) return {};
      const target = {tabId:tab.id, documentIds:[sender.documentId]};
      const previous = await chrome.tabs.sendMessage(tab.id,{type:'routeProbe'},{documentId:sender.documentId}).catch(()=>null);
      if (!previous?.url) {
        try { await chrome.scripting.executeScript({target, files}); }
        catch { throw Object.assign(Error('현재 문서에 접근할 수 없어요.'),{code:'permission'}); }
      }
      try {
        await YogiTabs.enroll(tab.id, sender.documentId);
        const opened=await chrome.tabs.sendMessage(tab.id, {type:'expandLogo'}, {documentId:sender.documentId});
        if (!opened?.ok) throw Error();
      } catch { throw Object.assign(Error('요기 업데이트를 적용한 뒤 페이지를 새로고침해 주세요.'),{code:'update'}); }
      return {};
    }
    if (['routeOptions','routeSwitch','agentArm','agentOpen','agentFollow'].includes(msg.type))
      YogiMembership.check(await YogiMembership.read());
    if (msg.type === 'routeOptions') return YogiTabs.options(msg, sender);
    if (msg.type === 'routeSwitch') return YogiTabs.switchTo(msg, sender);
    if (msg.type === 'routeCancel') return YogiTabs.cancel(sender, msg.requestId);
    if (['agentArm','agentDisarm','agentOpen','agentFollow'].includes(msg.type)) return YogiAgentSession.handle(msg,sender);
  }
  const personalAction=['patchProfile','hasSecret','test','modelChoices','selectModel','webOpen','agentParse','parseWeb','ask'].includes(msg.type);
  const membership=personalAction || msg.type==='agentStep' ? YogiMembership.check(await YogiMembership.read(),personalAction) : null;
  if (msg.type === 'patchProfile' && trusted) return patchProfile(msg,null,membership);
  if (msg.type === 'hasSecret' && trusted) {
    validateProfile(msg.provider);
    await modelWrite;
    const state = await configStore.read(), p = configStore.profile(state,msg.provider);
    if (p.provider === 'custom' && typeof msg.baseUrl === 'string') p.baseUrl = msg.baseUrl;
    await YogiMembership.unchanged(membership);
    const hasSecret = !!(await configStore.secret(p));
    await YogiMembership.unchanged(membership);
    return {hasSecret};
  }
  if (msg.type === 'modelChoices' || msg.type === 'selectModel') {
    if (content) await modelDocument(sender);
    if (msg.type === 'selectModel') return selectModel(msg,content ? sender : null,membership);
    const result = await modelChoices(msg);
    await YogiMembership.unchanged(membership);
    if (content) await modelDocument(sender);
    return result;
  }
  if (msg.type === 'cancel' && content) {
    const request = inflight.get(documentKey);
    if (request && request.id === msg.id) request.controller.abort();
    if (typeof msg.id === 'string' && /^[a-f0-9-]{36}$/i.test(msg.id)) {
      const key = 'agent-reply:' + documentKey;
      await withManualStep(async () => {
        if ((await chrome.storage.session.get(key))[key]?.id === msg.id) await chrome.storage.session.remove(key);
      });
    }
    return {};
  }
  if (msg.type === 'test' && trusted) {
    validateProfile(msg.provider,msg.mode);
    await modelWrite;
    const state = await configStore.read(), p = configStore.profile(state,msg.provider);
    if (p.provider === 'custom' && msg.baseUrl !== p.baseUrl) throw modelFailure('stale');
    if (msg.mode !== undefined) p.mode = msg.mode;
    if (p.mode === 'api') p.apiKey = await configStore.secret(p);
    try {
      await YogiMembership.unchanged(membership);
      return await providers.test(p);
    } finally {
      await modelWrite;
      await YogiMembership.unchanged(membership);
      if ((await configStore.read()).modelRevision !== state.modelRevision) throw modelFailure('stale');
    }
  }
  if (msg.type === 'closed' && content) {
    inflight.get(documentKey)?.controller.abort();
    await Promise.all([withManualStep(() => chrome.storage.session.remove([documentKey,'agent-reply:' + documentKey])),
      YogiTabs.cancel(sender, undefined, msg.departedRequestId), !msg.pagehide && YogiAgentSession.closed(sender)]);
    return {};
  }
  if (msg.type === 'preferences') {
    if (content) {
      await chrome.storage.session.set({ [documentKey]:sender.tab.id, ['logo-tab:' + sender.tab.id]:new URL(sender.url).origin });
    }
    await YogiMembership.read();
    const state = await configStore.read();
    return { color: state.color, logoCorner:state.logoCorner, guideTextSize:state.guideTextSize, speechRate:state.speechRate, ...publicSelection(state), ...configStore.approval(state) };
  }
  if (msg.type === 'setReadingOption') {
    const valid = (msg.key === 'guideTextSize' && [18, 22].includes(msg.value)) ||
      (msg.key === 'speechRate' && [0.8, 1, 1.15].includes(msg.value));
    if (!valid) throw Error('글자 크기나 읽는 속도를 다시 선택해 주세요.');
    await chrome.storage.local.set({[msg.key]:msg.value});
    return {};
  }
  if (msg.type === 'setApprovalMode') return saveApproval(msg.approvalMode);
  if (msg.type === 'setLogoCorner' && configStore.logoCorners.includes(msg.corner)) {
    await chrome.storage.local.set({logoCorner:msg.corner});
    return {};
  }
  if (msg.type === 'setColor' && /^#[\da-f]{6}$/i.test(msg.color)) {
    await chrome.storage.local.set({ color: msg.color.toUpperCase() });
    return {};
  }
  if (msg.type === 'settings' && content) {
    await openSettingsTab(sender.tab.windowId, msg.provider, msg.mode);
    return {};
  }
  if (msg.type === 'webOpen') {
    const p = trusted && Object.hasOwn(webApps, msg.provider) ? {provider:msg.provider, mode:'web'} :
      configStore.profile(await modelState(expectedModel));
    if (p.mode !== 'web' || p.provider !== msg.provider || !webApps[p.provider])
      throw Error('선택한 웹앱을 다시 확인해 주세요.');
    await YogiMembership.unchanged(membership);
    if (content) await modelDocument(sender);
    await chrome.tabs.create({ url: webApps[p.provider] });
    return {};
  }
  const agent = msg.type === 'agentStep' || msg.type === 'agentParse';
  if (msg.type === 'ask' || msg.type === 'parseWeb' || agent) {
    if (agent && (!content || !Number.isSafeInteger(expectedModel))) throw modelFailure('stale');
    const payload = agent ? YogiAgentModel.checked(msg.payload) : checkedPayload(msg.payload);
    if (agent && msg.observedURL!==undefined) {
      let live;
      try { live=new URL(msg.observedURL); } catch { throw modelFailure('document_changed'); }
      if (typeof msg.observedURL!=='string' || msg.observedURL.length>8192 || live.origin!==new URL(sender.url).origin ||
          live.username || live.password) throw modelFailure('document_changed');
      // sender.url can retain its creation path after pushState. modelDocument
      // independently checks this observation against the enrolled top document and foreground tab.
      sender={...sender,url:live.href};
    }
    if (agent) await modelDocument(sender);
    const ticketKey = 'agent-reply:' + documentKey;
    if (msg.type === 'parseWeb' || msg.type === 'agentParse') {
      const p = configStore.profile(await modelState(expectedModel));
      if (
        p.mode !== 'web' ||
        p.provider !== msg.provider ||
        typeof msg.answer !== 'string' ||
        msg.answer.length > (payload.draft || agent ? 16000 : 6000)
      )
        throw Error('현재 질문의 웹앱 답변을 붙여 넣어 주세요.');
      await YogiMembership.unchanged(membership);
      if (!agent) return { answer: providers.parse(msg.answer, payload.candidates, payload.draft) };
      const hash = await fingerprint(payload);
      return withManualStep(async () => {
        const saved = (await chrome.storage.session.get(ticketKey))[ticketKey];
        if (saved?.id !== payload.observationId || saved.hash !== hash || saved.revision !== expectedModel ||
            saved.provider !== p.provider) throw Object.assign(Error('이 화면에서 준비한 웹앱 답변을 가져와 주세요.'),{code:'target_mismatch'});
        const answer = YogiAgentModel.parse(msg.answer,payload);
        await modelState(expectedModel);
        await modelDocument(sender);
        await YogiMembership.unchanged(membership);
        await chrome.storage.session.remove(ticketKey);
        return {answer};
      });
    }
    inflight.get(documentKey)?.controller.abort();
    const current = { id: agent ? payload.observationId : payload.candidates[0].id, controller: new AbortController(), modelRevision:expectedModel };
    inflight.set(documentKey, current);
    try {
      if (agent) await withManualStep(() => chrome.storage.session.remove(ticketKey));
      const state=await modelState(expectedModel);
      const hosted=agent && (membership.state==='trial' || !state.personalModel);
      const p=hosted ? {provider:'yogi',mode:'hosted',model:membership.defaultModel} : configStore.profile(state);
      if (p.mode === 'api') p.apiKey = await configStore.secret(p);
      if (expectedModel !== undefined) await modelState(expectedModel);
      if (current.controller.signal.aborted) throw Error('안내가 취소됐어요.');
      await YogiMembership.unchanged(membership);
      if (p.mode === 'web') {
        if (agent) {
          const hash = await fingerprint(payload);
          await withManualStep(async () => {
            if (current.controller.signal.aborted) throw modelFailure('stale');
            await chrome.storage.session.set({[ticketKey]:{id:payload.observationId,hash,revision:expectedModel,provider:p.provider}});
          });
        }
        return {
          prompt: providers.prompt(payload),
          provider: p.provider,
          label: configStore.names[p.provider],
        };
      }
      const options = {signal:current.controller.signal,modelRevision:expectedModel};
      if (agent && (msg.viewportMap || msg.layoutMap) && (hosted || providers.canTryImage(p,expectedModel))) {
        if (msg.viewportMap) options.image = await YogiAgentVision.capture(sender,{observationId:payload.observationId,
          candidates:payload.candidates,viewportMap:msg.viewportMap},options.signal);
        options.signal.throwIfAborted();
        if (!options.image && msg.layoutMap) options.image = await YogiAgentLayout.render(msg.layoutMap,payload.candidates);
        await modelDocument(sender);
        await modelState(expectedModel);
        options.signal.throwIfAborted();
      }
      await YogiMembership.unchanged(membership);
      const result = hosted ? await YogiAccount.model(payload,options) : await providers.request(p,payload,options);
      await YogiMembership.unchanged(membership);
      if (p.apiKey && Object.values(result.reply).some(value => typeof value === 'string' && exposesKey(value,p.apiKey)))
        throw Object.assign(Error('모델 응답에 연결 자격 정보가 포함되어 표시할 수 없어요.'),{code:'invalid'});
      if (agent) {
        if (current.controller.signal.aborted) throw modelFailure('stale');
        await modelDocument(sender);
      }
      return {answer:result.reply,model:publishableModel(result.model,p) ? result.model : '',
        ...(agent ? {usedImage:result.usedImage === true} : {})};
    } finally {
      if (inflight.get(documentKey) === current) inflight.delete(documentKey);
      if (expectedModel !== undefined) await modelState(expectedModel);
    }
  }
  throw Error('지원하지 않는 요청이에요.');
}
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  handle(msg, sender).then(
    (value) => sendResponse({ ok: true, value }),
    (error) => sendResponse({ ok: false, code: error.code, message: error.message || '연결할 수 없어요.' }),
  );
  return true;
});
