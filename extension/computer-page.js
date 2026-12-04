// Only the extension's isolated world can issue a scene or arm a pointer ticket.
(() => {
  if (globalThis.YogiComputerPage) return;
  let live=null;
  const privateArea='iframe,frame,object,embed,[data-private],[data-sensitive],[inert],[contenteditable]:not([contenteditable=false]),[data-yogi],[data-yogi-standby],form [autocomplete*=password]';
  const sliders='input[type=range],[role=slider]';
  const unsafe=/captcha|\/checkout|\/payment|\/billing|\/login|\/signin|\/oauth|verification|비밀번호|결제|본인.?인증/iu;
  const drawingLabel = /^(?:(?:drawing|paint|sketch)[ -])?(?:canvas|artboard|drawing area|drawing surface|캔버스|그림판)$/iu;
  const unavailable=['authorization_denied','command_failed','invalid','observation_unavailable','owner_conflict','permission_missing','setup','timeout'];
  const own=(el,node)=>!!node && (el===node || el.contains(node) || (el.labels && [...el.labels].some(l=>l.contains(node))));
  const rect=el=>{const b=el.getBoundingClientRect();return {x:b.x,y:b.y,w:b.width,h:b.height};};
  const inside=(r,p)=>p.x>=r.x && p.x<r.x+r.w && p.y>=r.y && p.y<r.y+r.h;
  const sameRect=(a,b)=>['x','y','w','h'].every(k=>Math.abs(a[k]-b[k])<1);
  const safePage=()=>/^https?:$/u.test(location.protocol) && !unsafe.test(location.pathname+' '+document.title) &&
    ![...document.querySelectorAll('input[type=password],input[autocomplete^=cc-],input[autocomplete=one-time-code]')].some(el=>el.getClientRects().length);
  const interactive='a[href],button,input,textarea,select,[role=button],[role=link],[role=dialog],foreignObject';
  function hit(entry,point) {
    if (!inside(entry.box,point)) return false;
    const node=document.elementFromPoint(point.x,point.y);
    if (!own(entry.el,node)) return false;
    return !entry.vector || !node.closest(privateArea+','+interactive);
  }
  function namedDrawingSurface(node) {
    return ['aria-roledescription','aria-label','title'].some(key => drawingLabel.test((node.getAttribute(key) || '').trim())) ||
      !!node.getAttribute('aria-labelledby') && drawingLabel.test(YogiElements.label(node));
  }
  // A layered board can publish a single labelled owner for its canvas and SVG.
  // The owner must cover the same rectangle to avoid including unrelated content.
  function drawingRoot(layer) {
    const box=rect(layer);
    for(let node=layer.parentElement;node && node!==document.body;node=node.parentElement) {
      if (!sameRect(rect(node),box)) break;
      if (namedDrawingSurface(node) && usable(node) && YogiPageAgent.visualControlAllowed(node)) return node;
    }
    return null;
  }
  function paintVectors(context,root) {
    const box=rect(root);
    context.save(); context.beginPath(); context.rect(box.x,box.y,box.w,box.h); context.clip();
    try {
      // Render geometry only. Never serialize arbitrary SVG markup, images,
      // links, foreignObject content, external paints or text from the board.
      const shapes=root.querySelectorAll('svg path,svg rect,svg circle,svg ellipse,svg line,svg polygon,svg polyline');
      if(shapes.length>1800) return false;
      let pathBytes=0;
      for(const node of shapes) {
        if(node.closest('defs,clipPath,mask,marker,symbol,'+privateArea+','+interactive) ||
           !node.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})) continue;
        const style=getComputedStyle(node),matrix=node.getScreenCTM();
        const color=paint=>/^(?:rgba?\(|#[\da-f]{3,8}$)/iu.test(paint) && !/rgba\([^)]*,\s*0(?:\.0+)?\s*\)$/u.test(paint);
        if(!matrix || !color(style.fill) && !color(style.stroke))continue;
        const bounds=node.getBoundingClientRect();
        if(bounds.right<0 || bounds.bottom<0 || bounds.left>innerWidth || bounds.top>innerHeight)continue;
        let path;
        if(node.localName==='path'){
          const d=node.getAttribute('d') || '';
          pathBytes+=d.length;
          if(pathBytes>600000)return false;
          path=new Path2D(d);
        }
        else {
          const length=node.getTotalLength(),count=Math.max(4,Math.min(200,Math.ceil(length/3)));
          if(!Number.isFinite(length) || length<=0)continue;
          path=new Path2D();
          for(let i=0;i<=count;i++){
            const point=node.getPointAtLength(length*i/count);
            if(i===0)path.moveTo(point.x,point.y);else path.lineTo(point.x,point.y);
          }
          if(!['line','polyline'].includes(node.localName))path.closePath();
        }
        context.save();
        try {
          context.transform(matrix.a,matrix.b,matrix.c,matrix.d,matrix.e,matrix.f);
          if(color(style.fill)){context.fillStyle=style.fill;context.fill(path,style.fillRule==='evenodd'?'evenodd':'nonzero');}
          if(color(style.stroke)){context.strokeStyle=style.stroke;context.lineWidth=parseFloat(style.strokeWidth)||1;context.stroke(path);}
        } finally {context.restore();}
      }
      return true;
    } catch {return false;} finally {context.restore();}
  }
  function usable(el) {
    if (!el?.isConnected || el.editContext || el.getRootNode()!==document || el.closest(privateArea) || !el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})) return false;
    const b=rect(el);
    return b.w>=4 && b.h>=4 && b.x<innerWidth && b.y<innerHeight && b.x+b.w>0 && b.y+b.h>0;
  }
  function makeScene(page,goal,frame) {
    if (!safePage() || !visualViewport || visualViewport.scale!==1 || visualViewport.offsetLeft || visualViewport.offsetTop) return null;
    const found=frame || page.observe(goal), entries=[], seen=new Set();
    for (const c of found.candidates) {
      const row=page.resolve(c.id), el=row?.anchor || row?.element;
      if (!usable(el) || seen.has(el) || el.closest('a[href],form') && !el.matches(sliders)) continue;
      const slider=el.matches(sliders);
      if (slider ? !c.actions.includes('select') : !c.actions.includes('click') || row.navigation ||
          !el.closest('button,label,input[type=button],input[type=radio],input[type=checkbox],[role=button],[role=radio],[role=tab],[role=checkbox],[role=switch]')) continue;
      const box=rect(el), entry={el,box,kind:slider?'slider':'button',name:c.name.slice(0,100),state:c.state || '',label:YogiElements.label(el),id:c.id};
      if (!hit(entry,{x:box.x+box.w/2,y:box.y+box.h/2})) continue;
      seen.add(el);entries.push(entry);
    }
    // Trust a surface's own accessible name or an observed control's explicit
    // relationship to it. A nearby button cannot authorize every canvas on a page.
    const controlled = new Set();
    for (const entry of entries) {
      const ids = entry.el.getAttribute('aria-controls')?.trim().split(/\s+/u) || [];
      for (const id of ids) if (id) controlled.add(entry.el.getRootNode().getElementById(id));
    }
    const layers = [], vectorRoots = new Set();
    for (const el of document.querySelectorAll('canvas')) {
      if (!usable(el) || !el.width || !el.height || !YogiPageAgent.visualControlAllowed(el)) continue;
      const root = drawingRoot(el);
      if (!root && !namedDrawingSurface(el) && !controlled.has(el)) continue;
      layers.push(el);
      if (root) vectorRoots.add(root);
      entries.push({el,box:rect(el),kind:'canvas',name:'Drawing surface',state:'',id:'canvas_'+entries.length});
      if (layers.length === 8) break;
    }
    for(const root of vectorRoots) entries.push({el:root,box:rect(root),kind:'canvas',vector:true,name:'Drawing surface',state:'',id:'board_'+entries.length});
    if (!layers.length && !entries.some(e=>e.kind==='slider')) return null;
    const width=innerWidth,height=innerHeight, scale=Math.min(1,960/width,960/height);
    if (width<20 || height<20 || scale<.1) return null;
    const pic=document.createElement('canvas');
    pic.width=Math.max(1,Math.floor(scale*width));pic.height=Math.max(1,Math.floor(scale*height));
    const scaleX=pic.width/width,scaleY=pic.height/height;
    const g=pic.getContext('2d',{willReadFrequently:true});g.scale(scaleX,scaleY);
    // Paint only the selected layers. The verifier receives the same size and
    // coordinates as the planner, with every other surface masked out.
    function drawingImage(layersToPaint, rootsToPaint) {
      g.fillStyle='#e7e7e7';g.fillRect(0,0,width,height);
      const painted=[];
      for (const el of layersToPaint) {
        const b=rect(el);
        if (!painted.some(old=>sameRect(old,b))) {g.fillStyle='#fff';g.fillRect(b.x,b.y,b.w,b.h);painted.push(b);}
        g.drawImage(el,b.x,b.y,b.w,b.h);
      }
      for (const root of rootsToPaint) if (!paintVectors(g,root)) return null;
      try {
        const image=pic.toDataURL('image/png');
        return image.length<=262166 ? image : null;
      } catch {return null;}
    }
    const canvasImage=drawingImage(layers,vectorRoots);
    if (!canvasImage) return null;
    function pictureOf(entry) {
      return entry.vector ? drawingImage(layers.filter(el=>entry.el.contains(el)),[entry.el]) :
        drawingImage([entry.el],[]);
    }
    const clips=[],notes=[],surfaces=[];
    for (const e of entries) {
      const b=e.box, center={x:b.x+b.w/2,y:b.y+b.h/2};
      if (!hit(e,center) && e.kind!=='canvas') continue;
      if (e.kind!=='canvas' && b.w<=380 && b.h<=110 && b.x>=0 && b.y>=0 && b.x+b.w<=width && b.y+b.h<=height &&
          [0.12,.5,.88].every(f=>[.15,.5,.85].every(h=>hit(e,{x:b.x+b.w*f,y:b.y+b.h*h}))) &&
          !e.el.querySelector('input:not([type=range]):not([type=radio]):not([type=checkbox]),iframe,canvas,video,img,[data-private],[data-sensitive]')) clips.push(b);
      if (e.kind==='canvas' && !hit(e,center)) continue;
      const xy=[b.x*scaleX,b.y*scaleY,b.w*scaleX,b.h*scaleY].map(Math.round);
      const val=e.kind==='slider' ? ' value='+String(e.el.value ?? e.el.getAttribute('aria-valuenow')).slice(0,30) : '';
      const bounds=[Math.max(0,Math.ceil(b.x*scaleX)),Math.max(0,Math.ceil(b.y*scaleY)),
        Math.min(pic.width,Math.ceil((b.x+b.w)*scaleX)),Math.min(pic.height,Math.ceil((b.y+b.h)*scaleY))];
      if (bounds[0]<bounds[2] && bounds[1]<bounds[3] && surfaces.length<100 && !unavailableControl(e.el)) {
        e.observed=e.kind==='canvas' ? (layers.length===1 && !vectorRoots.size ? canvasImage : pictureOf(e)) : stateOf(e);
        if (e.observed!==null) surfaces.push({id:e.id,kind:e.kind,name:e.name,box:bounds});
      }
      notes.push((e.name+' '+e.kind+' [x,y,width,height]='+xy.join(',')+' '+e.state+val).slice(0,225));
    }
    notes.sort((a,b)=>Number(b.startsWith('Drawing surface'))-Number(a.startsWith('Drawing surface')));
    return {entries,width,height,scaleX,scaleY,canvasImage,pictureOf,clips,surfaces,notes:notes.slice(0,60)};
  }
  function unavailableControl(el) {
    const unavailable=node=>node && (node.disabled || node.readOnly || node.closest(':disabled,[aria-disabled="true"],[aria-readonly="true"]'));
    return unavailable(el) || unavailable(el.control);
  }
  function stateOf(e) {
    if (e.kind==='slider') {
      const el=e.el;
      return JSON.stringify([el.value ?? el.getAttribute('aria-valuenow'), el.min ?? el.getAttribute('aria-valuemin'),
        el.max ?? el.getAttribute('aria-valuemax'), el.step, el.getAttribute('aria-orientation')]);
    }
    return [e.el.checked,e.el.control?.checked,e.el.getAttribute('aria-pressed'),e.el.getAttribute('aria-selected'),e.el.getAttribute('aria-checked'),e.el.getAttribute('aria-expanded')].join('|');
  }
  function valid(s,a) {
    if (!s.current() || !safePage() || innerWidth!==s.scene.width || innerHeight!==s.scene.height ||
        !visualViewport || visualViewport.scale!==1 || visualViewport.offsetLeft || visualViewport.offsetTop) return false;
    if (!a) return true;
    const {e,path}=a;
    if (!usable(e.el) || unavailableControl(e.el) || !sameRect(rect(e.el),e.box) || !YogiPageAgent.visualControlAllowed(e.el) ||
        (e.kind!=='canvas' && YogiElements.label(e.el)!==e.label)) return false;
    if (!a.pressed && (e.kind==='canvas' ? s.scene.pictureOf(e) : stateOf(e))!==e.observed) return false;
    for (let i=0;i<path.length;i++) {
      const prev=path[Math.max(0,i-1)], end=path[i], n=Math.max(1,Math.ceil(Math.hypot(prev.x-end.x,prev.y-end.y)/18));
      for(let j=1;j<=n;j++) if(!hit(e,{x:prev.x+(end.x-prev.x)*j/n,y:prev.y+(end.y-prev.y)*j/n})) return false;
    }
    return true;
  }
  function plan(s,action,targetId) {
    const points=action.type==='drag'?action.path:[action];
    const path=points.map(p=>({x:Math.round(p.x/s.scene.scaleX),y:Math.round(p.y/s.scene.scaleY)}));
    const e=s.scene.entries.find(e=>e.id===targetId && typeof e.observed==='string' && hit(e,path[0]) && (action.type==='drag'?['canvas','slider'].includes(e.kind):true));
    if (!e) return null;
    const a={e,path,id:crypto.randomUUID(),before:e.observed,pressed:false};
    return valid(s,a)?a:null;
  }
  function probe(m){
    const s=live, a=s?.active;
    if(m.kind==='observe') return {ok:!!s && s.id===m.runId && s.step===m.step && s.current() && safePage()};
    const ok=!!s && s.id===m.runId && s.step===m.step && valid(s,null) &&
      (m.kind==='capture' ? !a && s.scene.clips.every(b=>s.scene.entries.some(e=>e.box===b &&
        usable(e.el) && YogiPageAgent.visualControlAllowed(e.el) && e.label===YogiElements.label(e.el) && sameRect(rect(e.el),b) && [0.12,.5,.88].every(f=>[.15,.5,.85].every(h=>
          hit(e,{x:b.x+b.w*f,y:b.y+b.h*h}))))): a?.id===m.ticket && (m.phase==='after' || valid(s,a)));
    return {ok};
  }
  function expectedPointer(event) {
    const s=live,a=s?.active;
    if (!a || a.pressed || event.type!=='pointerdown' || event.button!==0 || !s.current() ||
        Math.abs(event.clientX-a.path[0].x)>1 || Math.abs(event.clientY-a.path[0].y)>1 || !own(a.e.el,event.composedPath()[0])) return false;
    a.pressed=true;return true;
  }
  async function run({page,goal,contract,id,current,signal,send,control,report,language,frame,visitedSurfaces,history,remaining,record}) {
    // A new batch of DOM IDs alone does not create a new drawing surface.
    // An actual canvas or slider may first appear midway through an ordinary task.
    if(!document.querySelector('canvas,'+sliders))return null;
    let scene=makeScene(page,goal,frame);
    if(!scene)return null;
    const signature=JSON.stringify([location.href,scene.entries.filter(e=>e.kind!=='button').map(e=>[e.kind,e.name])]);
    if(visitedSurfaces.has(signature))return null;
    visitedSurfaces.add(signature);
    const s={id,current,scene,step:crypto.randomUUID(),active:null};live=s;
    let ticket, sent=false, acted=false, unverifiedDrag=false, previous=null, lastResult=null, missed=0;
    let reconsidered=false;
    const ineffective=new Map();
    function readEffect(entry, fresh) {
      const live=fresh?.entries.find(candidate=>candidate.el===entry.el && candidate.kind===entry.kind &&
        candidate.name===entry.name && sameRect(candidate.box,entry.box));
      return live?.observed ?? null;
    }
    let turns=0;
    const blocked=message=>({status:'blocked',message,turns});
    const say=(ko,en)=>language==='en'?en:ko;
    const pass=()=>{
      // Nothing was operated. The planner treats this like its own second look at the page.
      record(globalThis.YogiI18n?.text('재관찰') ?? '재관찰','',say('화면 입력을 보류하고 현재 페이지 요소를 다시 확인해요.','Use a fresh set of controls before deciding on another action.'));
      return {status:'continue',turns:Math.max(1,turns)};
    };
    const fail=()=>blocked(say('화면 조작 결과를 확인할 수 없어 멈췄어요.','I stopped because I could not verify the effect on the page.'));
    const cancel=()=>{void send('computerClose',{}).catch(()=>{});};
    signal.addEventListener('abort',cancel,{once:true});
    try {
      // The Chrome debugging notice can resize the viewport. Attach before
      // issuing the first coordinates or taking the first screenshot.
      await send('computerPrepare',{step:s.step});
      await new Promise(resolve=>setTimeout(resolve,220));
      for(let turn=0;turn<Math.min(16,remaining);turn++) {
        signal.throwIfAborted();
        scene=makeScene(page,goal);
        if(!scene || !current()) return acted?fail():pass();
        s.scene=scene;s.step=crypto.randomUUID();
        if(previous) {
          const value=readEffect(previous.e,scene);
          const changed=value!==null && value!==previous.before;
          lastResult=changed ? {entry:previous.e,value} : null;
          if(previous.action==='drag')unverifiedDrag=!changed;
          if(!changed)ineffective.set(previous.e.el,previous.signature);
          const receipt=changed ? say('조작 후 화면의 변화를 확인했어요.','Observed the change on the page.') :
            say('조작 결과를 화면에서 확인할 수 없었어요.','Could not verify a change on the page.');
          record(previous.action,previous.e.name,receipt,'','',previous.decision);
          history.push(previous.action+' '+previous.e.name+' — '+receipt);
          previous=null;
        }
        turns++;
        const answer=await send('computerStep',{step:s.step,base:scene.canvasImage,clips:scene.clips,width:scene.width,height:scene.height,
          surfaces:scene.surfaces,notes:scene.notes,history:history.slice(-8),...(ticket?{ticket}:{})});
        signal.throwIfAborted();
        if(answer.status==='handoff')return acted?fail():pass();
        if(answer.status==='blocked')return blocked(globalThis.YogiI18n?.text(answer.message) ?? answer.message);
        if(answer.status==='done') {
          if(!acted)return pass();
          if(!current())return fail();
          const observed=makeScene(page,goal);
          const matches=fresh=>current() && lastResult && !unverifiedDrag && readEffect(lastResult.entry,fresh)===lastResult.value;
          if(!matches(observed)){
            if(reconsidered)return fail();
            reconsidered=true;
            history.push('The last requested change could not be confirmed. Read the current state and correct it before finishing.');
            continue;
          }
          // A changed control is grounds to check the requested value in the DOM.
          // Only a changed drawing goes to the independent read-only image verifier.
          if(lastResult.entry.kind!=='canvas' || ['set_value','drag_value'].includes(contract?.action))return {status:'continue',turns};
          if(turn+1>=Math.min(16,remaining))return fail();
          s.step=crypto.randomUUID();s.scene=observed;
          const check=await send('computerStep',{step:s.step,base:lastResult.value,clips:[],
            width:observed.width,height:observed.height,notes:[],history:[],ticket,verifyOnly:true});
          signal.throwIfAborted();
          if(check.status==='done' && matches(makeScene(page,goal)))return {status:'done',message:check.message,turns:turns+1};
          return fail();
        }
        if(answer.status!=='actions' || !answer.ticket || !Array.isArray(answer.actions))return fail();
        ticket=answer.ticket;
        if(answer.actions.some(action=>action.type==='drag'))unverifiedDrag=true;
        for (const [index,action] of answer.actions.entries()) {
          if (['wait','screenshot'].includes(action.type)) continue;
          if (!['click','drag','move'].includes(action.type))return acted?fail():pass();
          if(action.type!=='move')lastResult=null;
          const a=plan(s,action,answer.targetId);
          if(!a){
            history.push('Target was covered or outside the allowed surface. Choose another visible point.');
            if(++missed>=2)return acted?fail():pass();
            break;
          }
          a.signature=JSON.stringify([action.type,a.path,a.before]);
          if(ineffective.get(a.e.el)===a.signature) return {status:'continue',turns};
          missed=0;
          report(action.type,a.e.name);
          const result=await control(action.type,async()=>{
            if(!current() || !valid(s,a))return {ok:false,changed:false};
            s.active=a;sent=true;
            try {
              const r=await send('computerInput',{step:s.step,actionId:a.id,kind:action.type,targetId:a.e.id,target:{ticket:a.id,...a.path[0]},...(action.type==='drag'?{path:a.path}:{})});
              return {ok:r.ok===true,changed:false};
            } finally {s.active=null;}
          });
          if(!result?.ok)return fail();
          const decision=answer.decision && {...answer.decision,observationId:s.step,action:action.type,targetId:a.e.id};
          if(action.type==='move') {
            record(action.type,a.e.name,say('선택한 위치에 커서를 옮겼어요.','Moved the pointer to the selected position.'),'','',decision);
            continue;
          }
          acted=true;
          previous={...a,action:action.type,decision};
          if(answer.actions.slice(index+1).some(next=>['click','drag','move'].includes(next.type)))
            history.push('Later pointer actions in the batch were not executed. Replan from the new screen.');
          break; // One change per observation, shared by pointer and DOM actions.
        }
        await new Promise(resolve=>setTimeout(resolve,180));
      }
      return fail();
    } catch(error) {
      // Chrome or the server refused this view before any input. The task can still use the page elements.
      if(sent || signal.aborted || !current() || !unavailable.includes(error.code))throw error;
      return pass();
    } finally {signal.removeEventListener('abort',cancel);if(live===s)live=null;await send('computerClose',{}).catch(()=>{});}
  }
  globalThis.YogiComputerPage={run,expectedPointer,probe};
})();
