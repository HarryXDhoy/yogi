// The worker owns one live microphone lease. The recorder sends transcripts over
// its private Port and the worker delivers them only to the original document.
globalThis.YogiVoiceCapture = (() => {
  const uiText = globalThis.YogiI18n?.message || String.raw;
  const recorderURL=chrome.runtime.getURL('voice-recorder.html');
  const connecting=new Set();
  const validRequest=id=>typeof id==='string' && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id);
  const expired=()=>Error(uiText`음성 입력이 끝났어요. 원래 탭에서 마이크를 다시 눌러 주세요.`);
  let recorder,opening,connected,owner;
  function deliver(record,event) {
    return chrome.tabs.sendMessage(record.tabId,{type:'voiceCaptureEvent',requestId:record.id,...event},
      {documentId:record.doc}).catch(()=>null);
  }
  function stop(record,notify=false) {
    if (!record || record.closed) return;
    record.closed=true;
    if (owner===record) {
      owner=null;
      try { recorder?.postMessage({type:'stop',id:record.id}); } catch {}
      if (notify) void deliver(record,{event:'error',error:'aborted'});
    }
    record.started?.({canceled:true});
  }
  async function active(record) {
    const [tab,win]=await Promise.all([chrome.tabs.get(record.tabId).catch(()=>null),chrome.windows.get(record.win).catch(()=>null)]);
    return tab && tab.active && tab.windowId===record.win && !tab.pendingUrl && !tab.discarded && !tab.frozen && win?.focused;
  }
  function onRecorder(data) {
    const record=owner;
    if (!record || !data || data.id!==record.id) return;
    if (data.type==='ready') {
      const response=data.started ? {started:true} : data.permissionRequired ? {permissionRequired:true} : {useVoicePage:true};
      record.started?.(response);
      if (!data.started) stop(record);
      return;
    }
    // Even a completely silent wake-word session must still have a live panel.
    const detail=data.type==='listening' ? {event:'listening'} : data.type==='event' ? data.detail : null;
    if (!detail) return;
    record.queue=record.queue.then(async()=>{
      if (owner!==record) return;
      if (!await active(record)) { stop(record,true); return; }
      if (owner!==record) return;
      const reply=await deliver(record,detail);
      if (!reply?.ok || ['end','error'].includes(detail.event)) stop(record);
    }).catch(()=>stop(record,true));
  }
  chrome.runtime.onConnect.addListener(port=>{
    if (port.name!=='yogi-recorder') return;
    if (port.sender?.id!==chrome.runtime.id || port.sender.url!==recorderURL || port.sender.tab) {
      port.disconnect(); return;
    }
    recorder?.disconnect();
    recorder=port;
    port.onMessage.addListener(data=>{ if (port===recorder) onRecorder(data); });
    port.onDisconnect.addListener(()=>{
      if (recorder!==port) return;
      recorder=null;
      stop(owner,true);
    });
    connected?.(port);
  });
  async function connect() {
    if (recorder) return recorder;
    if (!opening) opening=(async()=>{
      const docs=await chrome.runtime.getContexts({contextTypes:['OFFSCREEN_DOCUMENT'],documentUrls:[recorderURL]});
      if (!docs.length) await chrome.offscreen.createDocument({url:recorderURL,reasons:['USER_MEDIA'],
        justification:uiText`사용자가 켠 요기 마이크에서 한국어 음성을 인식합니다.`});
      if (recorder) return recorder;
      // A dormant worker may have lost its Port while the offscreen document survived.
      return new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>{ connected=null; reject(expired()); },3500);
        connected=port=>{ clearTimeout(timer); connected=null; resolve(port); };
        void chrome.runtime.sendMessage({type:'voiceRecorderConnect'}).catch(()=>{});
      });
    })().finally(()=>{opening=null;});
    return opening;
  }
  async function start(sender,msg,validate) {
    if (!validRequest(msg.requestId)) throw expired();
    const record={tabId:sender.tab.id,win:sender.tab.windowId,doc:sender.documentId,id:msg.requestId,queue:Promise.resolve()};
    connecting.add(record);
    try {
      await validate();
      if (!await active(record) || record.closed) throw expired();
      if (!chrome.offscreen?.createDocument) return {useVoicePage:true};
      let port;
      try { port=await connect(); } catch { return {useVoicePage:true}; }
      if (!await active(record) || record.closed) throw expired();
      stop(owner,true);
      owner=record;
      const answer=await new Promise(resolve=>{
        const timer=setTimeout(()=>{ resolve({useVoicePage:true}); stop(record); },9000);
        record.started=value=>{ clearTimeout(timer); record.started=null; resolve(value); };
        try { port.postMessage({type:'start',id:record.id,local:msg.local===true,language:globalThis.YogiI18n?.language || 'ko'}); }
        catch { record.started({useVoicePage:true}); stop(record); }
      });
      if (answer.canceled) throw expired();
      return answer;
    } finally { connecting.delete(record); }
  }
  function stopIf(test,notify) {
    for (const record of connecting) if (test(record)) stop(record,notify);
    if (owner && test(owner)) stop(owner,notify);
  }
  function cancel(sender,msg) {
    stopIf(r=>r.tabId===sender.tab.id && r.doc===sender.documentId && r.id===msg.requestId,false);
    return {stopped:true};
  }
  chrome.tabs.onRemoved.addListener(id=>stopIf(r=>r.tabId===id,false));
  chrome.tabs.onUpdated.addListener((id,change)=>{
    if (change.status==='loading' || change.url || change.discarded || change.frozen) stopIf(r=>r.tabId===id,true);
  });
  chrome.tabs.onActivated.addListener(({tabId,windowId})=>stopIf(r=>r.win===windowId && r.tabId!==tabId,true));
  chrome.windows.onFocusChanged.addListener(id=>stopIf(r=>r.win!==id,true));
  return {start,cancel};
})();
