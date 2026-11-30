(() => {
  const uiText = globalThis.YogiI18n?.message || String.raw;
  if (globalThis.YogiSubjectSelection) return;
  const goals = {
    get explain() { return uiText`지금 선택한 부분이 무엇인지 설명해 줘.`; },
    get locate() { return uiText`선택한 부분에서 사용할 버튼을 가리켜 줘.`; },
    get act() { return uiText`지금 선택한 항목을 한 번 눌러 줘.`; },
  };
  function bounds(a,b) {
    return {left:Math.min(a.x,b.x), right:Math.max(a.x,b.x), top:Math.min(a.y,b.y), bottom:Math.max(a.y,b.y)};
  }
  // A rectangle is relative to the selected element. A scroll moves both together.
  function relative(el, rect) {
    if (!rect) return null;
    const r=el.getBoundingClientRect();
    return {left:(rect.left-r.left)/r.width, right:(rect.right-r.left)/r.width,
      top:(rect.top-r.top)/r.height, bottom:(rect.bottom-r.top)/r.height};
  }
  function project(el,f) {
    if (!f) return null;
    const r=el.getBoundingClientRect();
    return {left:r.left+f.left*r.width,right:r.left+f.right*r.width,top:r.top+f.top*r.height,bottom:r.top+f.bottom*r.height};
  }
  function capture(elements, rect, url, describe, makeRoom) {
    const marks=[];
    for (const el of new Set(elements)) {
      const info=describe(el,rect);
      if (!info) continue;
      const href=info.role==='link' && el.tagName==='A' ? el.href : '';
      marks.push({element:el, fraction:relative(el,rect), name:info.name, role:info.role, context:info.context,
        control:info.control===true, href, tree:href ? el.getRootNode() : null});
      if (marks.length===8) break;
    }
    if (!marks.length) return null;
    const controls=marks.filter(mark=>mark.control);
    function match(mark, el) {
      if (!el.isConnected || (mark.href && el.href!==mark.href)) return null;
      const info=describe(el,project(el,mark.fraction));
      return info && info.name===mark.name && info.role===mark.role && info.context===mark.context ? {...info,element:el} : null;
    }
    function reveal() {
      if (!makeRoom || location.href!==url) return;
      const regions=[];
      for (const mark of marks) {
        if (!mark.element.isConnected) continue;
        const r=mark.element.getBoundingClientRect(), clip=project(mark.element,mark.fraction);
        regions.push(clip ? {left:Math.max(r.left,clip.left),right:Math.min(r.right,clip.right),
          top:Math.max(r.top,clip.top),bottom:Math.min(r.bottom,clip.bottom)} : r);
      }
      makeRoom(regions);
    }
    return {reveal,label:marks[0].name+(marks.length>1 ? uiText` 외 ${marks.length-1}개` : ''),
      excerpt() {
        return location.href===url ? marks.map(({name,role,context})=>({name,role,context})) : [];
      },
      read(controlsOnly=false) {
        if (location.href!==url) return [];
        reveal();
        const rows=[];
        for (const mark of controlsOnly && controls.length ? controls : marks) {
          let row=match(mark,mark.element);
          if (!row && /^https?:\/\//iu.test(mark.href)) {
            // A carousel can render a new anchor for the same story. A label alone
            // cannot establish identity. More than one visible match is ambiguous.
            for (const link of mark.tree.querySelectorAll('a[href]')) {
              if (link===mark.element || link.href!==mark.href) continue;
              const candidate=match(mark,link);
              if (!candidate) continue;
              if (row) return [];
              row=candidate;
            }
          }
          if (!row) return [];
          mark.element=row.element;
          rows.push(row);
        }
        return rows;
      }
    };
  }
  // Only move our own panel. The page's hit tests still reject covered or replaced controls.
  function panelPlacement(box, regions, width, height, gap) {
    const visible=regions.filter(r=>r.right>0 && r.left<width && r.bottom>0 && r.top<height);
    const overlaps=(a,b)=>a.left<b.right+4 && a.right>b.left-4 && a.top<b.bottom+4 && a.bottom>b.top-4;
    if (!visible.some(r=>overlaps(box,r))) return null;
    const candidates=[];
    for (const right of [true,false]) for (const bottom of [true,false]) {
      const left=right ? width-gap-box.width : gap;
      const top=bottom ? height-gap-box.height : gap;
      const area={left,right:left+box.width,top,bottom:top+box.height};
      const hits=visible.filter(r=>overlaps(area,r));
      // On a narrow screen, keep as much of the chat as fits above or below the target.
      const maxHeight=!hits.length ? box.height : bottom ?
        height-gap-Math.max(...hits.map(r=>r.bottom))-5 : Math.min(...hits.map(r=>r.top))-gap-5;
      if (hits.length && maxHeight<100) continue;
      const distance=Math.hypot(left-box.left,top-box.top);
      candidates.push({right,bottom,maxHeight,distance});
    }
    candidates.sort((a,b)=>b.maxHeight-a.maxHeight || a.distance-b.distance);
    return candidates[0] || null;
  }
  function attach({root,host,on,ask,notice,signal}) {
    const page=globalThis.YogiPageAgent;
    const box=root.querySelector('.subjectOverlay'), area=root.querySelector('.subjectRect');
    const trigger=root.querySelector('.subjectPick'), options=root.querySelector('.subjectOptions');
    const label=root.querySelector('.subjectLabel');
    let selection=null, lastGuided=null, origin=null, pointer=null, picking=false, revision=0;
    const panel=root.querySelector('.panel');
    function restorePlacement() {
      if (Object.hasOwn(panel.dataset,'subjectMoved')) {
        delete panel.dataset.subjectMoved; panel.style.removeProperty('inset'); panel.style.removeProperty('max-height');
      }
    }
    function makeRoom(regions) {
      if (!regions.length || picking || panel.inert || document.hidden) return;
      const box=panel.getBoundingClientRect();
      const gap=parseFloat(getComputedStyle(panel).getPropertyValue('--dock-gap')) || 0;
      const placement=panelPlacement(box,regions,document.documentElement.clientWidth,document.documentElement.clientHeight,gap);
      if (!placement) return;
      const {right,bottom,maxHeight}=placement, g='var(--dock-gap)';
      panel.dataset.subjectMoved='';
      panel.style.inset=[bottom?'auto':g,right?g:'auto',bottom?g:'auto',right?'auto':g].join(' ');
      if (maxHeight<box.height) panel.style.maxHeight=Math.floor(maxHeight)+'px';
    }
    function revealSelection() { (selection || lastGuided)?.reveal(); }
    if (globalThis.ResizeObserver) {
      const observer=new ResizeObserver(revealSelection);
      observer.observe(panel);
      signal?.addEventListener('abort',()=>observer.disconnect(),{once:true});
    }
    on(window,'resize',revealSelection);
    on(window,'scroll',revealSelection,{capture:true,passive:true});
    function clear() { revision++; restorePlacement(); selection=lastGuided=null; options.hidden=true; label.textContent=''; }
    function cancel(restoreFocus=false) {
      if (!picking) return;
      picking=false; pointer=null; origin=null; area.hidden=true; box.hidden=true;
      host.removeAttribute('data-picking-subject');
      revealSelection();
      if (restoreFocus) trigger.focus({preventScroll:true});
    }
    function set(elements, rect=null) {
      revision++;
      restorePlacement();
      selection=capture(elements,rect,location.href,page.describeSubject,makeRoom);
      options.hidden=!selection;
      label.textContent=selection?.label || '';
      if (!selection) notice(uiText`그 부분에서 공개된 글이나 컨트롤을 확인하지 못했어요. 화면의 글 또는 버튼을 다시 선택해 주세요.`);
      return !!selection;
    }
    function elementAt(x,y) {
      let el=document.elementFromPoint(x,y);
      while (el && el!==host && el.shadowRoot) {
        const child=el.shadowRoot.elementFromPoint(x,y);
        if (!child || child===el) break;
        el=child;
      }
      return el===host ? null : el;
    }
    function selectElement(el) {
      if (!el?.isConnected || el===host || el.ownerDocument!==document) return false;
      const subject=el.closest(page.subjectControls) || el.closest(page.subjectText) || el;
      return set([subject]);
    }
    function startAction(mode) {
      if (!selection || !Object.hasOwn(goals,mode)) return false;
      const rows=mode==='explain' ? selection.excerpt() : selection.read(true);
      if (!rows.length) { notice(uiText`지금 그 항목이 보이지 않아요. 다시 나타나면 누르거나 원하는 항목을 새로 선택해 주세요.`); return false; }
      if (mode==='act' && rows.filter(row=>row.control).length!==1) {
        notice(uiText`대신 누를 버튼 하나를 선택하거나, 어떤 일을 원하는지 적어 주세요.`);
        root.querySelector('.question').focus({preventScroll:true});
        return false;
      }
      ask(goals[mode],mode);
      return true;
    }
    on(trigger,'click',event=>{
      if (!event.isTrusted) return;
      picking=true; box.hidden=false; area.hidden=true;
      host.setAttribute('data-picking-subject','');
      box.focus({preventScroll:true});
    });
    function paint(rect) {
      Object.assign(area.style,{left:rect.left+'px',top:rect.top+'px',width:(rect.right-rect.left)+'px',height:(rect.bottom-rect.top)+'px'});
      area.hidden=false;
    }
    on(box,'pointerdown',event=>{
      if (!picking || !event.isTrusted || event.button!==0 || !event.isPrimary) return;
      event.preventDefault(); origin={x:event.clientX,y:event.clientY}; pointer=event.pointerId;
      box.setPointerCapture(pointer);
    });
    on(box,'pointermove',event=>{
      if (origin && pointer===event.pointerId) paint(bounds(origin,{x:event.clientX,y:event.clientY}));
    });
    on(box,'pointercancel',()=>cancel(true));
    on(box,'pointerup',event=>{
      if (!event.isTrusted || !origin || event.pointerId!==pointer) return;
      event.preventDefault();
      const rect=bounds(origin,{x:event.clientX,y:event.clientY});
      box.hidden=true; // Hit-test the site while the panel is still out of the way.
      try {
        if (rect.right-rect.left<6 && rect.bottom-rect.top<6) {
          const hit=elementAt(event.clientX,event.clientY);
          if (hit) selectElement(hit); else set([]);
        } else {
          const hits=[];
          for (const tree of globalThis.YogiElements.roots(host)) {
            for (const el of tree.querySelectorAll(page.subjectControls+','+page.subjectText)) {
              const r=el.getBoundingClientRect();
              if (r.width && r.height && r.right>rect.left && r.bottom>rect.top && r.left<rect.right && r.top<rect.bottom)
                hits.push(el);
            }
          }
          set(hits,rect);
        }
      } finally { cancel(true); }
    });
    on(box,'click',event=>{ event.preventDefault(); event.stopPropagation(); });
    on(root.querySelector('.subjectClear'),'click',e=>{ if (e.isTrusted) clear(); });
    for (const action of options.querySelectorAll('[data-subject-action]'))
      on(action,'click',e=>{if(e.isTrusted) startAction(action.dataset.subjectAction);});
    on(document,'visibilitychange',()=>{if(document.hidden) cancel();});
    function reference(mode,goal='') {
      const short=goal.trim().replace(/^(?:그럼|그러면)[\s,]+/u,'').replace(/[.!?。！？]+$/u,'').trim();
      const explanation=/^(?:이게|이건|이거|그게)\s*(?:뭐야|뭐예요|설명해\s*줘)$/u.test(short) ||
        (!/(?:\S고\s|\S[아어]서\s|(?:한|연|누른|친)\s*(?:뒤|후|다음))/u.test(short) && /(?:^|\s)(?:설명|번역)해\s*(?:줘(?:요)?|주세요|줄래(?:요)?)$/u.test(short));
      const inferred=/^(?:(?:네가|니가|요기가|직접|대신)\s*)+(?:대신\s*)?(?:해|눌러)\s*(?:줘|주세요|줄래)$/u.test(short) ? 'act' :
        explanation ? 'explain' :
        (/^어디를?\s*눌러(?:야\s*(?:해|돼))?$/u.test(short) || globalThis.YogiAgentRunner?.asksForControlLocation(short)) ? 'locate' : '';
      const intent=mode || Object.keys(goals).find(key=>goals[key]===goal) || inferred;
      const target=selection || (intent ? lastGuided : null);
      const version=revision;
      return target && {read:()=>revision===version ? target.read(intent==='locate' || intent==='act') : [],mode:intent || 'custom',
        ...(intent==='explain' ? {excerpt:()=>revision===version ? target.excerpt() : []} : {})};
    }
    return {clear, cancel, selectElement, startAction, reference, get picking(){return picking;},
      rememberGuidance(el) {
        if (!selection && el?.isConnected) makeRoom([el.getBoundingClientRect()]);
        if (!selection && !el) restorePlacement();
        lastGuided=el ? capture([el],null,location.href,page.describeSubject,makeRoom) : null;
      }};
  }
  globalThis.YogiSubjectSelection=Object.freeze({goals,capture,panelPlacement,attach});
})();
