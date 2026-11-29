(() => {
  if (globalThis.YogiSubjectSelection) return;
  const goals = {
    explain:'지금 선택한 부분이 무엇인지 설명해 줘.',
    locate:'선택한 부분에서 사용할 버튼을 가리켜 줘.',
    act:'지금 선택한 항목을 한 번 눌러 줘.'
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
  function capture(elements, rect, url, describe) {
    const marks=[];
    for (const el of new Set(elements)) {
      const info=describe(el,rect);
      if (!info) continue;
      marks.push({element:el, fraction:relative(el,rect), name:info.name, role:info.role, context:info.context});
      if (marks.length===8) break;
    }
    if (!marks.length) return null;
    return {label:marks[0].name+(marks.length>1 ? ' 외 '+(marks.length-1)+'개' : ''),
      read() {
        if (location.href!==url) return [];
        const rows=[];
        for (const mark of marks) {
          if (!mark.element.isConnected) return [];
          const info=describe(mark.element,project(mark.element,mark.fraction));
          if (!info || info.name!==mark.name || info.role!==mark.role || info.context!==mark.context) return [];
          rows.push({...info,element:mark.element});
        }
        return rows;
      }
    };
  }
  function attach({root,host,on,ask,notice}) {
    const page=globalThis.YogiPageAgent;
    const box=root.querySelector('.subjectOverlay'), area=root.querySelector('.subjectRect');
    const trigger=root.querySelector('.subjectPick'), options=root.querySelector('.subjectOptions');
    const label=root.querySelector('.subjectLabel');
    let selection=null, lastGuided=null, origin=null, pointer=null, picking=false;
    function clear() { selection=lastGuided=null; options.hidden=true; label.textContent=''; }
    function cancel(restoreFocus=false) {
      if (!picking) return;
      picking=false; pointer=null; origin=null; area.hidden=true; box.hidden=true;
      host.removeAttribute('data-picking-subject');
      if (restoreFocus) trigger.focus({preventScroll:true});
    }
    function set(elements, rect=null) {
      selection=capture(elements,rect,location.href,page.describeSubject);
      options.hidden=!selection;
      label.textContent=selection?.label || '';
      if (!selection) notice('그 부분에서 공개된 글이나 컨트롤을 확인하지 못했어요. 화면의 글 또는 버튼을 다시 선택해 주세요.');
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
      const rows=selection.read();
      if (!rows.length) { clear(); notice('선택한 부분이 바뀌었어요. 다시 선택해 주세요.'); return false; }
      if (mode==='act' && rows.filter(row=>row.control).length!==1) {
        notice('대신 누를 버튼 하나를 선택하거나, 어떤 일을 원하는지 적어 주세요.');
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
      const inferred=/^(?:(?:네가|니가|요기가|직접|대신)\s*)+(?:대신\s*)?(?:해|눌러)\s*(?:줘|주세요|줄래)$/u.test(short) ? 'act' :
        /^(?:이게|이건|이거|그게)\s*(?:뭐야|뭐예요|설명해\s*줘)$/u.test(short) ? 'explain' :
        /^어디를?\s*눌러(?:야\s*(?:해|돼))?$/u.test(short) ? 'locate' : '';
      const intent=mode || Object.keys(goals).find(key=>goals[key]===goal) || inferred;
      const target=selection || (intent ? lastGuided : null);
      return target && {read:target.read,mode:intent || 'custom'};
    }
    return {clear, cancel, selectElement, startAction, reference, get picking(){return picking;},
      rememberGuidance(el) {lastGuided=el ? capture([el],null,location.href,page.describeSubject) : null;}};
  }
  globalThis.YogiSubjectSelection=Object.freeze({goals,capture,attach});
})();
