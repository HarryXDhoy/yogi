// The transcript is delivered once, to the document that requested the microphone.
globalThis.YogiVoiceBridge = (() => {
  const uiText = globalThis.YogiI18n?.message || String.raw;
  const page = chrome.runtime.getURL('voice-page.html');
  const key = id => 'voice-input:' + id;
  const submitting = new Set();
  const preparing = new Set();
  const expired = () => Error(uiText`이 음성 입력은 끝났어요. 원래 탭에서 마이크를 다시 눌러 주세요.`);

  async function open(sender, {requestId,mode='command'}) {
    const {tab, documentId} = sender;
    if (!['command','dictation'].includes(mode) || sender.id !== chrome.runtime.id || sender.frameId !== 0 || !documentId ||
        !/^https?:\/\//i.test(sender.url) || !Number.isInteger(tab?.id) || !Number.isInteger(tab.windowId) ||
        typeof requestId !== 'string' || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(requestId)) throw expired();
    const origin = await chrome.tabs.get(tab.id);
    if (!origin.active || origin.windowId !== tab.windowId || origin.pendingUrl) throw expired();
    // Register the route before the voice page can send its first message.
    const voice = await chrome.tabs.create({url:'about:blank', windowId:tab.windowId, openerTabId:tab.id, active:false});
    try {
      await chrome.storage.session.set({[key(voice.id)]:{tabId:tab.id, windowId:tab.windowId, documentId, requestId,
        site:new URL(sender.url).hostname, mode, expires:Date.now() + 180000}});
      if (!(await chrome.tabs.get(tab.id)).active) throw expired();
      await chrome.tabs.update(voice.id, {url:page, active:true});
      return {opened:true};
    } catch (error) {
      await chrome.storage.session.remove(key(voice.id));
      await chrome.tabs.remove(voice.id).catch(() => {});
      throw error;
    }
  }

  async function verifyRoute(id,record) {
    const [probe,source,voice,win]=await Promise.all([
      chrome.tabs.sendMessage(record.tabId,{type:'voiceProbe',requestId:record.requestId},
        {documentId:record.documentId}).catch(()=>null),
      chrome.tabs.get(record.tabId).catch(()=>null),chrome.tabs.get(id).catch(()=>null),
      chrome.windows.get(record.windowId).catch(()=>null),
    ]);
    return probe?.ok && source?.windowId===record.windowId && !source.pendingUrl &&
      !source.discarded && !source.frozen && voice?.windowId===record.windowId &&
      !voice.pendingUrl && voice.active && win?.focused;
  }

  async function handle(msg, sender) {
    if (sender.id !== chrome.runtime.id || sender.frameId !== 0 || sender.url !== page ||
        !Number.isInteger(sender.tab?.id)) throw expired();
    const id = sender.tab.id;
    const k = key(id);
    const record = (await chrome.storage.session.get(k))[k];
    if (!record || record.windowId !== sender.tab.windowId || record.expires <= Date.now()) {
      if (record) await chrome.storage.session.remove(k);
      throw expired();
    }
    const dictating=record.mode==='dictation';
    if (msg.type === 'voicePageReady') {
      const info={site:record.site,mode:dictating ? 'dictation' : 'command',autoStart:false};
      if (record.autoStartUsed || preparing.has(id) || submitting.has(id)) return info;
      preparing.add(id);
      try {
        if (!await verifyRoute(id,record)) throw expired();
        const current=(await chrome.storage.session.get(k))[k];
        if (current?.requestId!==record.requestId || current.expires<=Date.now()) throw expired();
        if (current.autoStartUsed) return info;
        await chrome.storage.session.set({[k]:{...current,autoStartUsed:true}});
        return {...info,autoStart:true};
      } finally {
        preparing.delete(id);
      }
    }
    if (msg.type !== 'voicePageSubmit' || submitting.has(id) || preparing.has(id)) throw expired();
    const text = typeof msg.text === 'string' ? msg.text.trim() : '';
    const maxLength=dictating ? 6000 : 1000;
    if (!text || text.length > maxLength) throw Error(uiText`${maxLength.toLocaleString('ko-KR')}자 이내로 다시 말씀해 주세요.`);
    submitting.add(id);
    try {
      const target = {documentId:record.documentId};
      if (!await verifyRoute(id,record)) throw expired();
      // Consume before delivery. A repeated click or a worker restart cannot replay a spoken goal.
      await chrome.storage.session.remove(k);
      await chrome.tabs.update(record.tabId, {active:true});
      const reply = await chrome.tabs.sendMessage(record.tabId,
        {type:'voiceResult', requestId:record.requestId, text}, target).catch(() => null);
      if (!reply?.ok) throw expired();
      return {delivered:true};
    } finally {
      submitting.delete(id);
    }
  }

  async function canceled(id) {
    const k = key(id);
    const record = (await chrome.storage.session.get(k))[k];
    if (!record) return;
    await chrome.storage.session.remove(k);
    await chrome.tabs.sendMessage(record.tabId, {type:'voiceCanceled', requestId:record.requestId},
      {documentId:record.documentId}).catch(() => {});
  }
  chrome.tabs.onRemoved.addListener(id => { void canceled(id).catch(() => {}); });
  return {open, handle};
})();
