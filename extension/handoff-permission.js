// Only an extension-owned tab can request a destination's site permission.
globalThis.YogiHandoffPermission = (() => {
  const uiText = globalThis.YogiI18n?.message || String.raw;
  const page = chrome.runtime.getURL('handoff-access.html');
  const key = tabId => 'handoff-permission:' + tabId;
  const storage = chrome.storage.session;
  const expired = () => Object.assign(Error(uiText`이 요청이 끝났어요. 작업을 맡긴 탭에서 진행 상황을 확인해 주세요.`), {code:'access_expired'});
  let pending = Promise.resolve();
  function serialize(action) {
    const next = pending.then(action);
    pending = next.catch(() => {});
    return next;
  }
  async function siteFor(source,runId,step) {
    const grant = await YogiAgentSession.pendingAccess(source,runId,step).catch(() => null);
    if (!Number.isInteger(grant?.targetTab) || grant.permission?.origins?.length!==1) throw expired();
    return grant;
  }
  function open(msg,sender) {
    return serialize(async () => {
      const source = {tab:{id:sender.tab.id,windowId:sender.tab.windowId},documentId:sender.documentId,
        frameId:0,url:sender.url};
      const {permission,targetTab} = await siteFor(source,msg.runId,msg.step);
      const originTab = await chrome.tabs.get(source.tab.id);
      if (!originTab.active || originTab.windowId!==source.tab.windowId) throw Error(uiText`작업을 맡긴 탭에서 다시 눌러 주세요.`);
      if (await chrome.permissions.contains(permission)) {
        await YogiAgentSession.retryAccess(permission);
        return {opened:false};
      }
      // One trusted click opens the approval tab. Automatic retries never select a tab.
      const requestId = crypto.randomUUID();
      const tab = await chrome.tabs.create({windowId:source.tab.windowId,openerTabId:source.tab.id,
        active:true,url:page+'?request='+requestId});
      await storage.set({[key(tab.id)]:{requestId,source,runId:msg.runId,step:msg.step,permission,targetTab}});
      return {opened:true};
    });
  }
  function handle(msg,sender) {
    return serialize(async () => {
      if (sender.frameId !== 0 || !Number.isInteger(sender.tab?.id)) throw expired();
      const k = key(sender.tab.id);
      const record = (await storage.get(k))[k];
      if (!record || msg.requestId!==record.requestId || sender.tab.windowId!==record.source.tab.windowId ||
          sender.url!==page+'?request='+record.requestId) throw expired();
      if (msg.type==='agentAccessInfo') {
        const {permission,targetTab} = await siteFor(record.source,record.runId,record.step);
        if (targetTab!==record.targetTab || permission.origins[0]!==record.permission.origins[0]) throw expired();
        return {origin:new URL(permission.origins[0]).origin};
      }
      if (msg.type==='agentAccessCancel' || (msg.type==='agentAccessFinish' && msg.granted===false)) {
        const stopped=await YogiAgentSession.cancelAccess(record);
        await storage.remove(k);
        return {stopped,granted:false};
      }
      if (msg.type!=='agentAccessFinish') throw expired();
      await storage.remove(k);
      if (msg.granted!==true || !await chrome.permissions.contains(record.permission)) return {granted:false};
      // onAdded can already have delivered the handoff by the time the prompt returns.
      await YogiAgentSession.retryAccess(record.permission);
      return {granted:true};
    });
  }
  chrome.tabs.onRemoved.addListener(tabId=>{void serialize(()=>storage.remove(key(tabId))).catch(()=>{});});
  return {open,handle};
})();
