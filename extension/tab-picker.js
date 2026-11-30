// A user gesture on this extension-owned page opens Chrome's permission prompt.
globalThis.YogiTabPicker = (() => {
  const uiText = globalThis.YogiI18n?.message || String.raw;
  const prefix = 'route-access:';
  const key = id => prefix + id;
  const page = chrome.runtime.getURL('tab-picker.html');
  const storage = chrome.storage.session;
  const closing = new Set();
  const stale = () => Error(uiText`이 질문의 권한 요청이 끝났어요. 원래 탭에서 다시 질문해 주세요.`);

  async function open(source, requestId, permission) {
    const popup = await chrome.windows.create({type:'popup', url:'about:blank', width:430, height:360, focused:true});
    try {
      const tabId = popup.tabs?.[0]?.id ?? (await chrome.tabs.query({windowId:popup.id}))[0]?.id;
      if (!Number.isInteger(tabId)) throw stale();
      const nonce = crypto.randomUUID();
      await storage.set({[key(popup.id)]: {source, requestId, permission, nonce, tabId, expires:Date.now()+600000}});
      await chrome.tabs.update(tabId, {url:page+'?request='+nonce});
      return {permissionPending:true};
    } catch (error) {
      await chrome.windows.remove(popup.id).catch(() => {});
      throw error;
    }
  }
  async function tell(record, granted, message) {
    await chrome.tabs.sendMessage(record.source.tabId, {type:'routePermissionResult', requestId:record.requestId, granted, message},
      {documentId:record.source.documentId}).catch(() => {});
  }
  async function handle(msg, sender) {
    const windowId = sender.tab?.windowId, k = key(windowId);
    const record = (await storage.get(k))[k];
    if (!record || record.tabId !== sender.tab.id || record.expires <= Date.now() ||
        sender.url !== page + '?request=' + record.nonce || closing.has(windowId)) throw stale();
    if (msg.type === 'routePermissionInfo') return {permission: record.permission};
    if (msg.type !== 'routePermissionFinish') throw stale();
    closing.add(windowId);
    try {
      const granted = msg.granted === true && await chrome.permissions.contains(record.permission);
      const source = await chrome.tabs.get(record.source.tabId).catch(() => null);
      const current = await chrome.windows.get(windowId).catch(() => null);
      let resume = granted && source?.active && source.windowId === record.source.windowId && current?.focused;
      await storage.remove(k);
      if (resume) {
        await chrome.windows.update(source.windowId,{focused:true});
        resume = (await chrome.windows.get(source.windowId)).focused;
      }
      await tell(record, !!resume, granted ? uiText`원래 질문 탭에서 다시 시작해 주세요.` : uiText`권한 요청을 취소했어요.`);
      return {};
    } finally { closing.delete(windowId); }
  }
  async function cancel(source, requestId) {
    const all = await storage.get(null);
    await Promise.all(Object.entries(all).filter(([k,r]) => k.startsWith(prefix) && r.source.tabId === source.tabId &&
      r.source.documentId === source.documentId && (!requestId || requestId === r.requestId)).map(async ([k]) => {
      await storage.remove(k);
      await chrome.windows.remove(Number(k.slice(prefix.length))).catch(() => {});
    }));
  }
  chrome.windows.onRemoved.addListener(async id => {
    const k = key(id), record = (await storage.get(k))[k];
    if (!record || closing.has(id)) return;
    await storage.remove(k);
    await tell(record, false, uiText`권한 창을 닫아 이동을 취소했어요.`);
  });
  return {open, handle, cancel};
})();
