// Worker owns both the native input channel and the provider request. There is no
// command, script, URL, or unrestricted screenshot endpoint for content scripts.
globalThis.YogiComputerWorker=(()=>{
  const runs=new Map();
  const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;
  const error=()=>Object.assign(Error('화면 조작 권한이나 작업 탭이 바뀌었어요.'),{code:'document_changed'});
  function close(run) {
    if (!run || runs.get(run.sender.documentId)!==run) return;
    runs.delete(run.sender.documentId);run.stop.abort();run.driver?.cancel('computer_closed');
  }
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area==='local' && (changes.computerControl?.newValue===false || changes.modelRevision || changes.approvalRevision || changes.yogiCloudSession?.newValue===undefined && changes.yogiCloudSession))
      for(const run of runs.values())close(run);
  });
  async function maskedImage(run,m) {
    if(typeof m.base!=='string' || m.base.length>262166 || !m.base.startsWith('data:image/png;base64,') ||
       !Array.isArray(m.clips) || m.clips.length>100 || ![m.width,m.height].every(n=>Number.isInteger(n)&&n>=20&&n<=16000))throw error();
    const bitmap=async url=>createImageBitmap(await (await fetch(url)).blob());
    const art=await bitmap(m.base);let native;
    try {
      const scale=Math.min(1,960/m.width,960/m.height);
      if(art.width!==Math.floor(scale*m.width) || art.height!==Math.floor(scale*m.height))throw error();
      const canvas=new OffscreenCanvas(art.width,art.height), g=canvas.getContext('2d');
      try {
        g.drawImage(art,0,0);
        if(m.clips.length) {
          const data=await run.driver.execute({id:crypto.randomUUID(),kind:'capture'});
          native=await bitmap('data:image/png;base64,'+data);
          const sx=native.width/m.width,sy=native.height/m.height;
          if(Math.abs(sx-sy)>.03 || sx<.25 || sx>8)throw error();
          for(const b of m.clips) {
            if(![b.x,b.y,b.w,b.h].every(Number.isFinite) || b.x<0 || b.y<0 || b.w<1 || b.h<1 || b.w>380 || b.h>110 || b.x+b.w>m.width || b.y+b.h>m.height)throw error();
            g.drawImage(native,b.x*sx,b.y*sy,b.w*sx,b.h*sy,b.x*art.width/m.width,b.y*art.height/m.height,b.w*art.width/m.width,b.h*art.height/m.height);
          }
        }
        const png=await canvas.convertToBlob({type:'image/png'});
        if(png.size>196608)throw Object.assign(Error('화면 이미지가 너무 복잡해요.'),{code:'invalid'});
        const bytes=new Uint8Array(await png.arrayBuffer());
        let binary='';for(let i=0;i<bytes.length;i+=16384)binary+=String.fromCharCode(...bytes.subarray(i,i+16384));
        return {image:'data:image/png;base64,'+btoa(binary),sx:art.width/m.width,sy:art.height/m.height};
      }finally{canvas.width=canvas.height=1;}
    }finally{art.close();native?.close();}
  }
  async function handle(m,sender) {
    const documentId=sender.documentId;
    if(!documentId || !uuid.test(m.runId))throw error();
    let run=runs.get(documentId);
    if(m.type==='computerClose') {if(run?.id===m.runId)close(run);return {};}
    if(!uuid.test(m.step) || m.observedURL!==sender.url)throw error();
    const grant=()=>YogiRunGrants.forSource(sender,m.runId,m.goal);
    const allowed=async()=>{
      const [g,state]=await Promise.all([grant(),YogiConfig.read()]);
      return !!g && g.modelRevision===m.expectedModelRevision && state.computerControl && ['browser','auto'].includes(g.mode);
    };
    if(!await allowed())throw error();
    run=runs.get(documentId);
    if(!run) {
      if(m.type!=='computerPrepare' || m.ticket)throw error();
      run={id:m.runId,sender,step:m.step,stop:new AbortController(),pending:[],busy:false};
      runs.set(documentId,run);
      try {
        run.driver=YogiBrowserDriver.create({owner:{runId:crypto.randomUUID(),tabId:sender.tab.id,windowId:sender.tab.windowId,documentId,url:sender.url},timeoutMs:30000,
          async authorize(owner,action){
            if(runs.get(documentId)!==run || !(await allowed()))return null;
            const probe=await chrome.tabs.sendMessage(sender.tab.id,{type:'computerProbe',runId:run.id,step:run.step,kind:action.kind,
              ticket:action.target?.ticket,phase:action.phase,command:action.command},{documentId}).catch(()=>null);
            return probe?.ok && !run.stop.signal.aborted ? {...owner,consent:true}:null;
          },onInvalidated:()=>close(run)});
      }catch(e){close(run);throw e;}
    }
    if(run.id!==m.runId || run.busy || run.stop.signal.aborted)throw error();
    run.busy=true;
    try{
      if(m.type==='computerPrepare'){
        if(run.prepared)throw error();
        await run.driver.observe({id:crypto.randomUUID()});
        run.prepared=true;return {ok:true};
      }
      if(m.type==='computerInput') {
        const issued=run.pending.shift();
        if(m.step!==run.step || !issued || m.kind!==issued.kind || !uuid.test(m.actionId) || m.target?.ticket!==m.actionId ||
          m.targetId!==issued.targetId || m.target.x!==issued.path[0].x || m.target.y!==issued.path[0].y ||
          (m.kind==='drag' && (!Array.isArray(m.path) || m.path.length!==issued.path.length ||
            m.path.some((p,i)=>p.x!==issued.path[i].x || p.y!==issued.path[i].y))))throw error();
        const result=await run.driver.execute({id:m.actionId,kind:m.kind,target:{ticket:m.actionId,...issued.path[0]},...(m.kind==='drag'?{path:issued.path}:{})});
        return {ok:result.ok};
      }
      if(m.type!=='computerStep' || m.ticket!==run.ticket || run.lastStep===m.step || !Array.isArray(m.notes) ||
        !m.notes.every(x=>typeof x==='string'&&x.length<=230) || !Array.isArray(m.history) || m.history.length>12)throw error();
      run.step=run.lastStep=m.step;run.pending=[];
      const {image,sx,sy}=await maskedImage(run,m);
      const probe=await chrome.tabs.sendMessage(sender.tab.id,{type:'computerProbe',runId:run.id,step:run.step,kind:'capture',phase:'after'},{documentId}).catch(()=>null);
      if(!probe?.ok || !(await allowed()) || run.stop.signal.aborted)throw error();
      const payload=YogiAgentModel.checked({observationId:m.step,goal:m.goal,userAnswers:m.userAnswers,language:m.language,observation:m.notes.slice(0,20),history:m.history,candidates:[]});
      const reply=await YogiAccount.computer(payload,{image,surfaces:m.surfaces,ticket:run.ticket,verifyOnly:m.verifyOnly===true,taskId:run.id,signal:run.stop.signal});
      if(!(await allowed()) || run.stop.signal.aborted)throw error();
      if(m.verifyOnly && reply.status==='actions')throw error();
      if(reply.status==='actions') {
        run.ticket=reply.ticket;
        run.pending=reply.actions.filter(a=>['click','drag','move'].includes(a.type)).map(a=>({kind:a.type,targetId:reply.targetId,
          path:(a.type==='drag'?a.path:[a]).map(p=>({x:Math.round(p.x/sx),y:Math.round(p.y/sy)}))}));
      }
      return reply;
    }finally{run.busy=false;}
  }
  async function dispatch(message,sender) {
    try {return await handle(message,sender);}
    catch(cause) {
      // The driver names every failure with a bare code. The panel needs a sentence.
      if(cause.code==='document_changed' || cause.message===cause.code)
        throw Object.assign(Error(message.language==='en'?'I lost the current drawing surface. Check the tab and try again.':'작업하던 화면이나 조작 권한이 바뀌었어요. 탭을 확인하고 다시 시도해 주세요.'),{code:cause.code});
      throw cause;
    }
  }
  return {handle:dispatch};
})();
