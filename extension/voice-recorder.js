// This document has the extension's origin even when the requesting site changes.
(() => {
  let port,current;
  function stop(record) {
    if (!record || record!==current) return;
    current=null;
    clearInterval(record.keepAlive);
    const rec=record.rec;
    if (rec) {
      rec.onstart=rec.onspeechstart=rec.onresult=rec.onerror=rec.onend=null;
      try { rec.abort(); } catch {}
    }
    for (const track of record.stream?.getTracks() || []) track.stop();
  }
  function send(record,data) {
    if (current!==record) return;
    try { port.postMessage({id:record.id,...data}); } catch { stop(record); }
  }
  async function start({id,local,language}) {
    stop(current);
    const record={id}; current=record;
    const ready=value=>send(record,{type:'ready',...value});
    const event=detail=>send(record,{type:'event',detail});
    try {
      const auth=await navigator.permissions.query({name:'microphone'});
      if (current!==record) return;
      if (auth.state!=='granted') { ready({permissionRequired:true}); stop(record); return; }
      const Recognition=globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
      if (!Recognition || !navigator.mediaDevices?.getUserMedia) { ready({}); stop(record); return; }
      const stream=await navigator.mediaDevices.getUserMedia({audio:true});
      if (current!==record) { for (const track of stream.getTracks()) track.stop(); return; }
      record.stream=stream;
      const track=stream.getAudioTracks()[0];
      if (!track || track.readyState!=='live') throw Error();
      const rec=new Recognition();
      record.rec=rec; rec.lang=language==='en' ? 'en-US' : 'ko-KR'; rec.continuous=true; rec.interimResults=true; rec.maxAlternatives=4;
      if (local && typeof Recognition.available==='function' && 'processLocally' in rec) {
        try { rec.processLocally=await Recognition.available({langs:[rec.lang],processLocally:true})==='available'; } catch {}
        if (current!==record) return;
      }
      rec.onstart=()=>event({event:'start'});
      rec.onspeechstart=()=>event({event:'speechstart'});
      rec.onresult=({results,resultIndex})=>{
        const changed=[];
        for (let i=resultIndex;i<results.length;i++) {
          const row=results[i];
          changed.push({final:row.isFinal,alternatives:Array.from(row,alt=>alt.transcript)});
        }
        event({event:'result',resultIndex,results:changed});
      };
      rec.onerror=({error})=>{ event({event:'error',error}); stop(record); };
      rec.onend=()=>{ event({event:'end'}); stop(record); };
      track.onended=()=>{ event({event:'error',error:'audio-capture'}); stop(record); };
      try { rec.start(track); }
      catch (error) { if (error.name!=='TypeError') throw error; rec.start(); }
      ready({started:true});
      // An explicitly enabled wake-word session can be silent for several minutes.
      if (current===record) record.keepAlive=setInterval(()=>send(record,{type:'listening'}),20000);
    } catch (error) {
      if (current!==record) return;
      ready(error.name==='NotAllowedError' ? {permissionRequired:true} : {});
      stop(record);
    }
  }
  function connect() {
    if (port) return;
    const next=chrome.runtime.connect({name:'yogi-recorder'});
    port=next;
    next.onMessage.addListener(message=>{
      if (message.type==='start') void start(message);
      if (message.type==='stop' && current?.id===message.id) stop(current);
    });
    next.onDisconnect.addListener(()=>{ if (port===next) { port=null; stop(current); } });
  }
  chrome.runtime.onMessage.addListener((msg,sender)=>{
    if (msg.type==='voiceRecorderConnect' && sender.id===chrome.runtime.id && !sender.tab) connect();
  });
  window.addEventListener('pagehide',()=>stop(current));
  connect();
})();
