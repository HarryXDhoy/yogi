// The worker reduces eligible SVG icon buttons to a canonical glyph or a tiny
// monochrome silhouette. The full screenshot stays on-device.
(() => {
  if (globalThis.YogiAgentVision) return;
  const marker = tabId => 'vision-tab:'+tabId;
  const glyphs = {
    plus:[[3,12,21,12],[12,3,12,21]], minus:[[3,12,21,12]],
    close:[[4,4,20,20],[20,4,4,20]],
    menu:[[3,5,21,5],[3,12,21,12],[3,19,21,19]],
    left:[[15,4,7,12],[7,12,15,20]],right:[[8,4,16,12],[16,12,8,20]],
    up:[[4,15,12,7],[12,7,20,15]],down:[[4,8,12,16],[12,16,20,8]],
    check:[[3,12,9,18],[9,18,21,5]],
    more:[[4,12,4,12],[12,12,12,12],[20,12,20,12]],
    verticalMore:[[12,4,12,4],[12,12,12,12],[12,20,12,20]],
  };
  const size=24;
  function normalized(mask) {
    const ink=[];
    for (let y=0;y<size;y++) for (let x=0;x<size;x++) if (mask[y*size+x]) ink.push([x,y]);
    if (ink.length<10 || ink.length>size*size*.65) return null;
    const xs=ink.map(p=>p[0]),ys=ink.map(p=>p[1]);
    const x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);
    const scale=18/Math.max(x1-x0+1,y1-y0+1), out=new Uint8Array(size*size);
    for (let y=0;y<size;y++) for (let x=0;x<size;x++) {
      const xx=Math.round((x-11.5)/scale+(x0+x1)/2), yy=Math.round((y-11.5)/scale+(y0+y1)/2);
      if (xx>=0 && xx<size && yy>=0 && yy<size) out[y*size+x]=mask[yy*size+xx];
    }
    return out;
  }
  function template(lines,thickness) {
    const mask=new Uint8Array(size*size);
    for (let y=0;y<size;y++) for (let x=0;x<size;x++) {
      if (lines.some(([a,b,c,d])=>{
        const dx=c-a,dy=d-b,t=Math.max(0,Math.min(1,((x-a)*dx+(y-b)*dy)/(dx*dx+dy*dy||1)));
        return Math.hypot(x-a-t*dx,y-b-t*dy)<=thickness;
      })) mask[y*size+x]=1;
    }
    return normalized(mask);
  }
  let templates;
  function classify(data) {
    if (data.length!==size*size*4) return null;
    const colors=[[],[],[]];
    for (let y=0;y<size;y++) for (let x=0;x<size;x++) if (x===0 || y===0 || x===size-1 || y===size-1) {
      const i=(y*size+x)*4; for (let c=0;c<3;c++) colors[c].push(data[i+c]);
    }
    const background=colors.map(ch=>ch.sort((a,b)=>a-b)[Math.floor(ch.length/2)]);
    const mask=new Uint8Array(size*size);
    for (let i=0;i<mask.length;i++)
      mask[i]=Number(Math.max(...background.map((v,c)=>Math.abs(data[i*4+c]-v)))>62);
    const shape=normalized(mask);
    if (!shape) return null;
    templates ||= Object.entries(glyphs).map(([kind,lines])=>[kind,[1,1.5,2].map(t=>template(lines,t))]);
    const ranked=templates.map(([kind,variants])=>[kind,Math.max(...variants.map(model=>{
      let overlap=0,mass=0;
      for (let i=0;i<shape.length;i++) {overlap+=shape[i]*model[i];mass+=shape[i]+model[i];}
      return 2*overlap/(mass||1);
    }))]).sort((a,b)=>b[1]-a[1]);
    if (ranked[0][1]>=.77 && ranked[0][1]-ranked[1][1]>=.085) return {kind:ranked[0][0]};
    // Reject clipped or patterned artwork. Only a simple, isolated symbol
    // inside an already verified control may reach the numbered contact sheet.
    const silhouette=[];
    let edges=0;
    for (let y=0;y<size;y++) for (let x=0;x<size;x++) {
      const i=y*size+x;
      if ((x===0 || y===0 || x===size-1 || y===size-1) && mask[i]) return null;
      if (x>0 && mask[i]!==mask[i-1]) edges++;
      if (y>0 && mask[i]!==mask[i-size]) edges++;
      if (x%2===0 && y%2===0 && shape[i]+shape[i+1]+shape[i+size]+shape[i+size+1]>=2)
        silhouette.push([x,y]);
    }
    return edges<=145 && silhouette.length>=6 && silhouette.length<=72 ? {silhouette} : null;
  }
  function validMap(map,candidates) {
    if (!map || map.version!==1 || !/^[a-z0-9]{3,64}$/u.test(map.batch || '') ||
        ![map.width,map.height].every(v=>Number.isInteger(v) && v>0 && v<=16000) ||
        !Number.isFinite(map.dpr) || map.dpr<.25 || map.dpr>8 || !Array.isArray(map.items) ||
        !map.items.length || map.items.length>12 || !Array.isArray(candidates)) return false;
    const ids=new Set(candidates.filter(c=>c.actions?.includes('click') || c.actions?.includes('focus')).map(c=>c.id)),seen=new Set();
    return map.items.some(item=>ids.has(item.id)) && map.items.every(({id,rect})=>{
      if (typeof id!=='string' || !/^[a-z0-9_-]{1,80}$/iu.test(id) || seen.has(id) || !Array.isArray(rect) || rect.length!==4 || !rect.every(Number.isFinite)) return false;
      seen.add(id);
      const [x,y,w,h]=rect;
      return x>=0 && y>=0 && w>=9 && h>=9 && w<=48 && h<=48 && x+w<=map.width+.1 && y+h<=map.height+.1;
    });
  }
  function sameMap(a,b) {
    return a && ['version','batch','width','height','dpr'].every(key=>a[key]===b[key]) &&
      Array.isArray(a.items) && a.items.length===b.items.length &&
      a.items.every((item,i)=>item.id===b.items[i].id && item.rect?.length===4 && item.rect.every((n,j)=>n===b.items[i].rect[j]));
  }
  async function foreground(tabId,windowId,url,popupHasFocus) {
    const [tab,win,active]=await Promise.all([chrome.tabs.get(tabId),chrome.windows.get(windowId),chrome.tabs.query({active:true,windowId})]);
    return !!(tab.active && !tab.discarded && !tab.frozen && !tab.pendingUrl && tab.windowId===windowId &&
      tab.url===url && active.length===1 && active[0].id===tabId && (win.focused || await popupHasFocus?.()));
  }
  async function grant(tab,popupHasFocus) {
    try {
      if (!Number.isInteger(tab?.id) || !/^https?:\/\//u.test(tab.url) || !await foreground(tab.id,tab.windowId,tab.url,popupHasFocus)) return false;
      const [frame]=await chrome.scripting.executeScript({target:{tabId:tab.id,frameIds:[0]},
        func:()=>document.visibilityState==='visible'});
      if (frame?.frameId!==0 || !frame.result || !frame.documentId || !await foreground(tab.id,tab.windowId,tab.url,popupHasFocus)) return false;
      await chrome.storage.session.set({[marker(tab.id)]:frame.documentId});return true;
    } catch {return false;}
  }
  function contactSheet(items) {
    const columns=Math.min(4,items.length), canvas=new OffscreenCanvas(columns*80,Math.ceil(items.length/columns)*62);
    const ctx=canvas.getContext('2d',{alpha:false});
    ctx.fillStyle='#ffffff';ctx.fillRect(0,0,canvas.width,canvas.height);
    items.forEach(({number,kind,silhouette},i)=>{
      const x=(i%columns)*80,y=Math.floor(i/columns)*62;
      ctx.fillStyle='#f0f1f4';ctx.fillRect(x+2,y+2,76,58);
      ctx.save();ctx.translate(x+27,y+6);ctx.strokeStyle='#17202d';ctx.fillStyle='#17202d';ctx.lineWidth=2.6;ctx.lineCap='round';
      if (silhouette) for (const [sx,sy] of silhouette) ctx.fillRect(sx,sy,2,2);
      for (const [a,b,c,d] of glyphs[kind] || []) {
        ctx.beginPath();
        if (a===c && b===d) {ctx.arc(a,b,1.7,0,2*Math.PI);ctx.fill();}
        else {ctx.moveTo(a,b);ctx.lineTo(c,d);ctx.stroke();}
      }
      ctx.restore();ctx.fillStyle='#17202d';ctx.font='bold 13px sans-serif';ctx.textAlign='center';
      ctx.fillText('#'+number,x+40,y+49);
    });
    return canvas.convertToBlob({type:'image/png'});
  }
  const rate=new Map();
  async function capture(sender,{observationId,viewportMap:map,candidates},signal) {
    const tab=sender?.tab,doc=sender?.documentId,windowId=tab?.windowId;
    if (sender?.id!==chrome.runtime.id || sender?.frameId!==0 || !doc || !Number.isInteger(tab?.id) ||
        !Number.isInteger(windowId) || !/^https?:\/\//u.test(sender.url) || !/^[a-z0-9-]{12,80}$/iu.test(observationId) ||
        !validMap(map,candidates) || signal?.aborted) return null;
    const off=[];
    let changed=false,bitmap=null;
    const track=(event,fn)=>{
      if (event) {event.addListener(fn);off.push(()=>event.removeListener(fn));}
    };
    const check=async()=>{
      if (changed || signal?.aborted || !await foreground(tab.id,windowId,sender.url)) return false;
      const stored=await chrome.storage.session.get([marker(tab.id),doc]);
      return stored[marker(tab.id)]===doc && stored[doc]===tab.id && !changed && !signal?.aborted;
    };
    const inspect=async phase=>{
      const [frame]=await chrome.scripting.executeScript({target:{tabId:tab.id,documentIds:[doc]},world:'ISOLATED',
        func:(batch,phase,id)=>globalThis.YogiPageAgent?.visualMap(batch,phase,id) || null,args:[map.batch,phase,observationId]});
      return frame?.documentId===doc && frame.frameId===0 ? frame.result : null;
    };
    let armed=false;
    try {
      track(chrome.tabs.onActivated,info=>{if (info.windowId===windowId) changed=true;});
      track(chrome.tabs.onUpdated,(id,info)=>{if (id===tab.id && (info.url || info.status==='loading' || info.discarded || info.frozen)) changed=true;});
      track(chrome.tabs.onRemoved,id=>{if(id===tab.id) changed=true;});
      track(chrome.tabs.onReplaced,(added,removed)=>{if (removed===tab.id || added===tab.id) changed=true;});
      track(chrome.tabs.onDetached,id=>{if(id===tab.id) changed=true;});
      track(chrome.windows.onFocusChanged,()=>{changed=true;});
      track(chrome.storage.onChanged,(changes,area)=>{if (area==='local' && (changes.modelRevision || changes.approvalRevision) ||
        area==='session' && (changes[marker(tab.id)] || changes[doc])) changed=true;});
      if (!await check() || Date.now()-(rate.get(windowId)||0)<650) return null;
      armed=true;
      if (!sameMap(await inspect('before'),map) || !await check()) return null;
      rate.set(windowId,Date.now());
      let raw=await chrome.tabs.captureVisibleTab(windowId,{format:'png'});
      if (typeof raw!=='string' || raw.length>24*1024*1024 || !raw.startsWith('data:image/png;base64,') ||
          !await check() || !sameMap(await inspect('after'),map)) return null;
      let bytes=Uint8Array.from(atob(raw.slice(22)),c=>c.charCodeAt(0));
      raw=null;
      bitmap=await createImageBitmap(new Blob([bytes],{type:'image/png'}));bytes=null;
      const sx=bitmap.width/map.width,sy=bitmap.height/map.height;
      if (bitmap.width*bitmap.height>28_000_000 || Math.abs(sx-sy)>.04 ||
          Math.min(Math.abs(sx-map.dpr),Math.abs(sx-1))>.05 || !await check()) return null;
      const sampler=new OffscreenCanvas(size,size),ctx=sampler.getContext('2d',{alpha:false,willReadFrequently:true}), tiles=[];
      for (const item of map.items) {
        const index=candidates.findIndex(c=>c.id===item.id && (c.actions?.includes('click') || c.actions?.includes('focus')));
        if (index<0) continue;
        const [x,y,w,h]=item.rect;
        ctx.drawImage(bitmap,x*sx,y*sy,w*sx,h*sy,0,0,size,size);
        const symbol=classify(ctx.getImageData(0,0,size,size).data);
        if (symbol) tiles.push({number:index+1,...symbol});
      }
      bitmap.close();bitmap=null;
      if (!tiles.length) return null;
      const output=await contactSheet(tiles);
      if (output.size>128*1024) return null;
      const buffer=new Uint8Array(await output.arrayBuffer());
      if (!await check() || !sameMap(await inspect('after'),map) || changed || signal?.aborted) return null;
      let encoded='';
      for (const b of buffer) encoded+=String.fromCharCode(b);
      return 'data:image/png;base64,'+btoa(encoded);
    } catch {return null;}
    finally {
      bitmap?.close();
      for (const unsubscribe of off) unsubscribe();
      if (armed) void inspect('finish').catch(()=>{});
    }
  }
  globalThis.YogiAgentVision=Object.freeze({grant,capture});
})();
