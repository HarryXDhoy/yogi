// Worker-only, Chrome-only transport. No model/provider or raw command endpoint.
(() => {
  'use strict';
  if (globalThis.YogiBrowserDriver) return;
  const tabs = new Map(), runs = new Set();
  const ownerKeys = ['runId','tabId','windowId','documentId','url'];
  const keys = Object.freeze({Enter:13,Escape:27,Backspace:8,Delete:46,ArrowLeft:37,ArrowUp:38,ArrowRight:39,ArrowDown:40,Home:36,End:35});
  const error = code => Object.assign(new Error(code), {code});
  const exact = (o, allowed) => o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).every(k => allowed.includes(k));
  const token = s => typeof s === 'string' && s.length > 0 && s.length <= 256 && !/[\x00-\x20\x7f]/u.test(s);
  const integer = n => Number.isSafeInteger(n) && n >= 0;
  function ownerCopy(o) {
    if (!exact(o,ownerKeys) || !token(o.runId) || !token(o.documentId) || !integer(o.tabId) || !integer(o.windowId) || typeof o.url !== 'string') throw error('invalid_owner');
    let url; try { url = new URL(o.url); } catch { throw error('invalid_owner'); }
    if (!['http:','https:'].includes(url.protocol) || url.username || url.password) throw error('invalid_owner');
    return Object.freeze(Object.fromEntries(ownerKeys.map(k => [k,o[k]])));
  }
  function actionCopy(a) {
    const fields = {move:['id','kind','target'],click:['id','kind','target'],drag:['id','kind','target','path'],capture:['id','kind'],type:['id','kind','target','text','mode'],key:['id','kind','target','key'],scroll:['id','kind','target','deltaX','deltaY'],observe:['id','kind']};
    if (!a || !Object.hasOwn(fields,a.kind) || !exact(a,fields[a.kind]) || !fields[a.kind].every(k=>Object.hasOwn(a,k)) || !token(a.id)) throw error('invalid_action');
    const out = {...a};
    if (!['observe','capture'].includes(a.kind)) {
      const t=a.target;
      if (!exact(t,['ticket','x','y','backendNodeId']) || !['ticket','x','y'].every(k=>Object.hasOwn(t,k)) || !token(t.ticket) || !integer(t.x) || !integer(t.y) || t.x>16000 || t.y>16000 ||
          (t.backendNodeId !== undefined && (!Number.isSafeInteger(t.backendNodeId) || t.backendNodeId<=0))) throw error('invalid_target');
      out.target=Object.freeze({...t});
    }
    if (a.kind==='drag') {
      if (!Array.isArray(a.path) || a.path.length<2 || a.path.length>256 ||
          !a.path.every(p=>exact(p,['x','y']) && integer(p.x) && integer(p.y) && p.x<=16000 && p.y<=16000) ||
          a.path[0].x!==a.target.x || a.path[0].y!==a.target.y) throw error('invalid_action');
      out.path=Object.freeze(a.path.map(p=>Object.freeze({x:p.x,y:p.y})));
    }
    if (a.kind==='type' && (typeof a.text!=='string' || !a.text.length || a.text.length>4096 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/u.test(a.text) || !['insert','replace'].includes(a.mode))) throw error('invalid_action');
    if (a.kind==='key' && !Object.hasOwn(keys,a.key)) throw error('invalid_action');
    if (a.kind==='scroll' && (![a.deltaX,a.deltaY].every(n=>Number.isInteger(n)&&Math.abs(n)<=2000) || (!a.deltaX&&!a.deltaY))) throw error('invalid_action');
    return Object.freeze(out);
  }
  function create(options) {
    const api=options?.chrome || globalThis.chrome, owner=ownerCopy(options?.owner), authorize=options?.authorize;
    const timeoutMs=options?.timeoutMs ?? 8000;
    if (typeof authorize!=='function' || !api?.debugger?.attach || !api?.permissions?.contains || !api?.tabs?.get || !Number.isInteger(timeoutMs) || timeoutMs<50 || timeoutMs>30000) throw error('invalid_configuration');
    if (tabs.has(owner.tabId) || runs.has(owner.runId)) throw error('owner_conflict');
    // A run ID is single-use for this worker lifetime, including canceled runs.
    const lease={};tabs.set(owner.tabId,lease);runs.add(owner.runId);
    let invalid=null, attached=false, attaching=false, detaching=false, pending=0, tail=Promise.resolve(), mainFrame=null;
    const ids=new Set(), listeners=[];
    let stop; const stopped=new Promise(resolve=>{stop=resolve;});
    const debuggee=Object.freeze({tabId:owner.tabId});
    const assertLive=()=>{if(invalid)throw error(invalid);};
    const unlisten=()=>{for(const [event,fn] of listeners.splice(0))event.removeListener(fn);};
    function release() { if (!attached && !attaching) { if(tabs.get(owner.tabId)===lease)tabs.delete(owner.tabId);unlisten(); } }
    function detach() {
      if (!attached || detaching) { release(); return; }
      detaching=true;
      // Cleanup only. Never request authorization to cease control.
      Promise.resolve().then(()=>api.debugger.detach(debuggee)).then(()=>{attached=false;detaching=false;release();},()=>{
        detaching=false; // Unknown attachment state: keep tab quarantined, no retry.
      });
    }
    function invalidate(reason='cancelled') {
      if (!invalid) {
        invalid=token(reason)?reason:'cancelled';stop();
        try { const result=options.onInvalidated?.(owner,invalid);Promise.resolve(result).catch(()=>{}); } catch {}
      }
      detach();
      return {invalidated:true,reason:invalid};
    }
    function listen(event,fn) { if(event?.addListener){event.addListener(fn);listeners.push([event,fn]);} }
    listen(api.debugger.onDetach,(source)=>{if(source.tabId===owner.tabId&&!source.sessionId){attached=false;invalidate('debugger_detached');release();}});
    listen(api.debugger.onEvent,(source,method,params)=>{
      if(source.tabId!==owner.tabId||source.sessionId)return;
      if (method==='Page.frameNavigated' && !params.frame?.parentId || method==='Page.navigatedWithinDocument' && (!mainFrame || params.frameId===mainFrame) ||
          method==='Page.frameStartedLoading' && (!mainFrame || params.frameId===mainFrame)) invalidate('document_changed');
    });
    listen(api.tabs.onUpdated,(id,change)=>{if(id===owner.tabId&&(change.status==='loading'||change.url!==undefined&&change.url!==owner.url))invalidate('document_changed');});
    listen(api.tabs.onRemoved,id=>{if(id===owner.tabId)invalidate('tab_removed');});
    listen(api.tabs.onDetached,id=>{if(id===owner.tabId)invalidate('window_changed');});
    listen(api.tabs.onReplaced,(_added,removed)=>{if(removed===owner.tabId)invalidate('tab_replaced');});
    listen(api.permissions.onRemoved,()=>invalidate('permission_removed'));
    listen(api.webNavigation?.onCommitted,d=>{if(d.tabId===owner.tabId&&d.frameId===0)invalidate('document_changed');});
    async function wait(promise) {
      const result=await Promise.race([promise,stopped.then(()=>{throw error(invalid);})]);assertLive();return result;
    }
    async function guard(action,phase,command=null,backendNodeId=null) {
      assertLive();
      const receipt=await wait(Promise.resolve().then(()=>authorize(owner,Object.freeze({...action,phase,command,backendNodeId}))));
      if (!receipt || receipt.consent!==true || !ownerKeys.every(k=>receipt[k]===owner[k])) throw error('authorization_denied');
      const tab=await wait(api.tabs.get(owner.tabId));
      if(tab.id!==owner.tabId||tab.windowId!==owner.windowId||tab.url!==owner.url||tab.pendingUrl||tab.discarded||tab.incognito)throw error('document_changed');
      if(await wait(api.permissions.contains({permissions:['debugger']}))!==true)throw error('permission_missing');
      // Validator runs last as well: tabs/permissions calls may have awaited a revocation.
      const finalReceipt=await wait(Promise.resolve().then(()=>authorize(owner,Object.freeze({...action,phase,command,backendNodeId}))));
      if(!finalReceipt||finalReceipt.consent!==true||!ownerKeys.every(k=>finalReceipt[k]===owner[k]))throw error('authorization_denied');
      assertLive();
    }
    async function send(action,command,params={},backendNodeId=null) {
      await guard(action,'command',command,backendNodeId);
      assertLive();
      return wait(api.debugger.sendCommand(debuggee,command,params));
    }
    async function attach(action) {
      if(attached)return;
      await guard(action,'attach');assertLive();attaching=true;
      let promise;
      try { promise=Promise.resolve(api.debugger.attach(debuggee,'1.3')); }
      catch(e){attaching=false;throw e;}
      const settled=promise.then(()=>{attaching=false;attached=true;if(invalid)detach();},e=>{attaching=false;if(invalid)release();throw e;});
      await wait(settled);
      await send(action,'Page.enable');
      const tree=await send(action,'Page.getFrameTree');
      const frame=tree?.frameTree?.frame;
      mainFrame=frame?.id;
      // CDP reports the fragment separately. The entire address must still
      // match the enrolled document, including the drawing or section ID.
      if(!mainFrame || frame.url+(frame.urlFragment || '')!==owner.url)throw error('document_changed');
    }
    async function run(a) {
      const started=Date.now();let sent=0,hit=null;
      await attach(a);
      const command=async(method,params={},backend=null)=>{const r=await send(a,method,params,backend);sent++;return r;};
      if(a.kind==='capture') {
        const image=await command('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false});
        await guard(a,'after');
        if(typeof image?.data!=='string' || image.data.length>24*1024*1024) throw error('observation_unavailable');
        return image.data;
      }
      if(a.kind==='observe') {
        const metrics=await command('Page.getLayoutMetrics');
        await guard(a,'after');
        const v=metrics.cssVisualViewport, c=metrics.cssContentSize;
        if(!v||!c)throw error('observation_unavailable');
        // Geometry only: no page content, accessibility tree, pixels, or form values.
        return {ok:true,id:a.id,kind:a.kind,documentId:owner.documentId,observedAt:Date.now(),viewport:{pageX:v.pageX,pageY:v.pageY,width:v.clientWidth,height:v.clientHeight},content:{width:c.width,height:c.height},goalVerified:false};
      }
      const t=a.target;
      const metrics=await command('Page.getLayoutMetrics');
      const viewport=metrics.cssVisualViewport;
      if(!viewport||t.x>=viewport.clientWidth||t.y>=viewport.clientHeight)throw error('target_outside_viewport');
      hit=await command('DOM.getNodeForLocation',{x:t.x,y:t.y,includeUserAgentShadowDOM:false,ignorePointerEventsNone:false});
      if(!Number.isSafeInteger(hit.backendNodeId)||hit.backendNodeId<=0||hit.frameId!==mainFrame||t.backendNodeId!==undefined&&t.backendNodeId!==hit.backendNodeId)throw error('target_changed');
      const node=hit.backendNodeId;
      // Parent must validate ticket identity/hit-testing at each authorization;
      // backendNodeId from this hit is supplied to every consequential command.
      if(a.kind==='drag') {
        if(a.path.some(p=>p.x>=viewport.clientWidth || p.y>=viewport.clientHeight)) throw error('target_outside_viewport');
        await command('Input.dispatchMouseEvent',{type:'mouseMoved',x:t.x,y:t.y,buttons:0},node);
        try {
          await command('Input.dispatchMouseEvent',{type:'mousePressed',x:t.x,y:t.y,button:'left',buttons:1,clickCount:1},node);
          for(const p of a.path.slice(1))
            await command('Input.dispatchMouseEvent',{type:'mouseMoved',x:p.x,y:p.y,button:'left',buttons:1},node);
          const end=a.path.at(-1);
          await command('Input.dispatchMouseEvent',{type:'mouseReleased',x:end.x,y:end.y,button:'left',buttons:0,clickCount:1},node);
        } catch(e) {
          if(attached && !detaching) await api.debugger.sendCommand(debuggee,'Input.cancelDragging').catch(()=>{});
          throw e;
        }
      } else if(a.kind==='move') {
        await command('Input.dispatchMouseEvent',{type:'mouseMoved',x:t.x,y:t.y,buttons:0},node);
      } else if(a.kind==='click') {
        await command('Input.dispatchMouseEvent',{type:'mousePressed',x:t.x,y:t.y,button:'left',buttons:1,clickCount:1},node);
        await command('Input.dispatchMouseEvent',{type:'mouseReleased',x:t.x,y:t.y,button:'left',buttons:0,clickCount:1},node);
      } else if(a.kind==='scroll') {
        await command('Input.dispatchMouseEvent',{type:'mouseWheel',x:t.x,y:t.y,deltaX:a.deltaX,deltaY:a.deltaY},node);
      } else {
        await command('DOM.focus',{backendNodeId:node},node);
        if(a.kind==='type') {
          if(a.mode==='replace') {
            await command('Input.dispatchKeyEvent',{type:'keyDown',key:'a',code:'KeyA',commands:['selectAll']},node);
            await command('Input.dispatchKeyEvent',{type:'keyUp',key:'a',code:'KeyA'},node);
          }
          await command('Input.insertText',{text:a.text},node);
        } else {
          await command('Input.dispatchKeyEvent',{type:'keyDown',key:a.key,windowsVirtualKeyCode:keys[a.key]},node);
          await command('Input.dispatchKeyEvent',{type:'keyUp',key:a.key,windowsVirtualKeyCode:keys[a.key]},node);
        }
      }
      await guard(a,'after',null,node);
      return {ok:true,id:a.id,kind:a.kind,documentId:owner.documentId,backendNodeId:node,commandsAcknowledged:sent,startedAt:started,finishedAt:Date.now(),effect:'unverified',goalVerified:false};
    }
    function enqueue(input) {
      let action;
      try {assertLive();action=actionCopy(input);if(ids.has(action.id))throw error('duplicate_action');if(ids.size>=256||pending>=16)throw error('queue_limit');}
      catch(e){return Promise.reject(e);}
      ids.add(action.id);pending++;
      // Deadline includes queue wait. A timed-out input is ambiguous, never replayed.
      const timer=setTimeout(()=>invalidate('timeout'),timeoutMs);
      const operation=tail.then(()=>{assertLive();return run(action);}).catch(e=>{invalidate(e.code||'command_failed');throw Object.assign(error(e.code||'command_failed'),{actionId:action.id,effect:'unknown',goalVerified:false});});
      tail=operation.catch(()=>{});
      return wait(operation).catch(e=>{throw Object.assign(error(e.code||invalid||'command_failed'),{actionId:action.id,effect:'unknown',goalVerified:false});}).finally(()=>{clearTimeout(timer);pending--;});
    }
    return Object.freeze({
      execute:action=>enqueue(action),
      observe:({id}={})=>enqueue({id,kind:'observe'}),
      cancel:invalidate,
      status:()=>({runId:owner.runId,tabId:owner.tabId,attached,attaching,invalidated:!!invalid,reason:invalid,pending})
    });
  }
  globalThis.YogiBrowserDriver=Object.freeze({create});
})();
