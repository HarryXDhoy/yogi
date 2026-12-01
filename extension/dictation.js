// Dictation owns only text Yogi has just inserted and verified in this document.
(() => {
  const uiText = globalThis.YogiI18n?.message || String.raw;
  if (globalThis.YogiDictation) return;
  const revisionIntent = text => /(?:방금|직전|마지막|아까).{0,12}(?:글|문장|초안|내용|텍스트)|받아\s*쓴\s*(?:글|문장|내용|텍스트)/u.test(text) &&
    /줄|늘|고쳐|다듬|바꿔|수정|요약|번역|정리|존댓말|반말|다시\s*써|문장으로/u.test(text);
  const changed = () => Error(uiText`입력칸이 바뀌었어요. 원래 입력칸에서 받아쓴 부분을 다시 선택한 뒤 수정해 주세요.`);
  function revisionRequest(id,instruction,text) {
    return {observationId:id,actor:'user',
      goal:uiText`첨부된 받아쓰기 원문을 요청대로 수정하여 선택된 입력칸에 넣을 평문만 type.value로 작성하세요. 수정 요청: ${instruction.slice(0,920)}`,
      observation:[],history:[],candidates:[{id:'dictation_'+id,name:uiText`사용자가 선택한 받아쓰기 범위`,role:'textbox',actions:['type']}],
      attachments:[{name:uiText`받아쓴 글.txt`,kind:'text',text}]};
  }
  function replacement(payload,answer) {
    if (answer?.observationId!==payload.observationId || answer.action!=='type' || answer.targetId!==payload.candidates[0].id ||
        typeof answer.value!=='string' || !answer.value.trim() || answer.value.length>6000)
      throw Error(uiText`수정된 글을 확인하지 못했어요. 수정할 내용을 다시 말씀해 주세요.`);
    return answer.value;
  }
  const plain = field => field.matches('input,textarea');
  const textOf = field => plain(field) ? field.value : field.textContent;
  function offsets(mark) {
    if (plain(mark.field)) return [mark.start,mark.end];
    if (!mark.range || !mark.field.contains(mark.range.commonAncestorContainer)) throw changed();
    const prefix = mark.range.cloneRange();
    prefix.selectNodeContents(mark.field);
    prefix.setEnd(mark.range.startContainer,mark.range.startOffset);
    const start = prefix.toString().length;
    return [start, start + mark.range.toString().length];
  }
  function textRange(field,start,end) {
    const doc=field.ownerDocument, walker=doc.createTreeWalker(field,4);
    const range=doc.createRange();
    let offset=0, foundStart=false;
    for (let node=walker.nextNode(); node; node=walker.nextNode()) {
      const limit=offset+node.length;
      if (!foundStart && start<=limit) { range.setStart(node,start-offset); foundStart=true; }
      if (foundStart && end<=limit) { range.setEnd(node,end-offset); return range; }
      offset=limit;
    }
    throw changed();
  }
  function attach({root,on,typing,safe,active,preview,status,revise,canRevise,cancelCommand,openFallback,microphone}) {
    const doc=root.ownerDocument, button=root.querySelector('.dictate'), edit=root.querySelector('.editDictation');
    const fallback=root.querySelector('.dictationFallback');
    let choosing=false, target=null, failedMark=null, staged=null, last=null, revision=0, revising=null, requestEdit=false;
    let recording=false;
    function refresh() { button.textContent=recording || choosing ? uiText`받아쓰기 취소` : uiText`받아쓰기`; }
    const issued = new WeakSet();
    const speech=globalThis.YogiVoice.session({
      win:doc.defaultView, active, literal:true, maxLength:6000, microphone,
      openVoicePage() {
        const mark=target;
        stop();
        if (!mark || !safe(mark.el) || !typing.current(mark)) { status(changed().message); return; }
        openFallback(mark);
      },
      update(state) {
        recording=state.mic;
        button.setAttribute('aria-pressed',String(recording || choosing));
        refresh();
        if (state.note) status(state.note);
        if (!state.mic && state.note) {
          failedMark=state.fallbackAvailable ? target : null;
          target=null;
          if (fallback) fallback.hidden=!failedMark || !openFallback;
        }
      },
      ask(text) {
        const mark=target;
        target=null;
        try { stage(mark,text,true); }
        catch(err) { status(err.message); }
      },
    });
    function stop() {
      revision++;
      choosing=requestEdit=false;
      target=staged=revising=failedMark=null;
      if (fallback) fallback.hidden=true;
      speech.stop();
    }
    function clear() { stop(); last=null; edit.hidden=true; }
    function stage(mark,text,automatic) {
      if (!mark || !safe(mark.el) || !typing.current(mark)) throw changed();
      const [start,end]=offsets(mark);
      if (!Number.isInteger(start) || !Number.isInteger(end)) throw changed();
      if (!plain(mark.field) && /[\r\n]/u.test(text)) throw Error(uiText`여러 줄 받아쓰기는 일반 텍스트 입력칸에서 사용할 수 있어요.`);
      staged={mark,start,end,before:textOf(mark.field)};
      issued.add(mark);
      preview(mark,text,automatic);
    }
    function canApply(mark,text) {
      if (!issued.has(mark)) return true;
      return active() && staged?.mark===mark && safe(mark.el) && typing.current(mark) &&
        (plain(mark.field) || !/[\r\n]/u.test(text));
    }
    function committed(mark,text) {
      if (staged?.mark!==mark) return;
      const {start,end,before}=staged;
      staged=null;
      if (!safe(mark.el) || textOf(mark.field)!==before.slice(0,start)+text+before.slice(end)) {
        last=null; edit.hidden=true;
        throw Error(uiText`페이지가 입력 내용을 바꿨어요. 받아쓴 부분의 범위를 확인하지 못했어요.`);
      }
      last={after:typing.capture(mark.el),start,text};
      edit.hidden=!last.after;
    }
    function pick(element) {
      if (!choosing) return false;
      if (!safe(element)) { status(uiText`일반 글 입력칸에서 글을 넣을 위치를 클릭해 주세요.`); return true; }
      const mark=typing.capture(element);
      try {
        const [start,end]=offsets(mark);
        if (start!==end || !Number.isInteger(start)) throw changed();
      } catch {
        status(uiText`기존 글의 선택을 해제하고 글을 넣을 위치를 한 번 클릭해 주세요.`);
        return true;
      }
      choosing=false;
      target=mark;
      speech.toggleMic(true);
      return true;
    }
    function acceptVoicePage(mark,text) {
      if (!active()) return false;
      try {
        if (!mark || !safe(mark.el) || !typing.current(mark)) throw changed();
        const current=typing.capture(mark.el);
        if (!current || current.field!==mark.field) throw changed();
        const [start,end]=offsets(mark), [currentStart,currentEnd]=offsets(current);
        if (start!==currentStart || end!==currentEnd) throw changed();
        stage(mark,text,true);
        return true;
      } catch(error) { status(error.message); return false; }
    }
    function rangeForRevision(record) {
      const {after,start,text}=record;
      if (!after || !safe(after.el) || after.url!==location.href) throw changed();
      const mark=typing.capture(after.el);
      if (!mark || mark.field!==after.field) throw changed();
      if (typing.current(after) && textOf(mark.field).slice(start,start+text.length)===text) {
        if (plain(mark.field)) { mark.start=start; mark.end=start+text.length; }
        else mark.range=textRange(mark.field,start,start+text.length);
      } else {
        // After an edit, only the user's exact selection in the original field can authorize a replacement.
        const [a,b]=offsets(mark);
        if (textOf(mark.field).slice(a,b)!==text || a===b) throw changed();
      }
      return mark;
    }
    async function rewrite(instruction) {
      const record=last, version=++revision;
      try {
        if (!record) throw Error(uiText`이 대화에서 먼저 글을 받아쓴 뒤 수정해 주세요.`);
        if (!canRevise()) throw Error(uiText`요기 이용권과 남은 사용량을 확인한 뒤 다시 요청해 주세요.`);
        const mark=rangeForRevision(record);
        revising=mark;
        status(uiText`받아쓴 부분을 다듬고 있어요…`);
        const result=await revise(instruction,record.text);
        if (!active() || revision!==version || record!==last) return;
        stage(mark,result,false);
        status(uiText`수정안을 확인해 주세요.`);
      } catch(err) {
        if (active() && revision===version) status(err.message || uiText`수정안을 만들지 못했어요.`);
      } finally { if (revision===version) revising=null; }
    }
    function intercept(text) {
      if (!requestEdit && (!last || !revisionIntent(text))) return false;
      requestEdit=false;
      if (!text.trim()) return false;
      void rewrite(text.trim());
      return true;
    }
    on(button,'click',e => {
      if (!e.isTrusted) return;
      if (choosing || target) { stop(); status(uiText`받아쓰기를 취소했어요.`); return; }
      cancelCommand();
      stop();
      choosing=true;
      refresh();
      button.setAttribute('aria-pressed','true');
      status(uiText`웹페이지에서 받아쓸 입력 위치를 클릭한 뒤 말씀해 주세요.`);
    });
    on(edit,'click',e => {
      if (!e.isTrusted || !last) return;
      stop();
      requestEdit=true;
      status(uiText`방금 받아쓴 글을 어떻게 바꿀까요? 수정 요청을 적거나 마이크로 말씀해 주세요.`);
      root.querySelector('.question').focus({preventScroll:true});
    });
    if (fallback && openFallback) on(fallback,'click',e => {
      if (!e.isTrusted || fallback.hidden || !failedMark) return;
      const mark=failedMark;
      stop();
      if (!safe(mark.el) || !typing.current(mark)) { status(changed().message); return; }
      openFallback(mark);
    });
    // Preserve any subsequent user edit or selection, including one made while the model is responding.
    function userInput(event) {
      if (!event.isTrusted || event.composedPath().includes(root.host)) return;
      const mark=target || staged?.mark || revising || failedMark;
      if (!mark || (event.type==='focusin' && event.composedPath().includes(mark.field))) return;
      stop();
      status(uiText`입력 위치가 바뀌어 받아쓰기를 멈췄어요. 원하는 위치를 다시 선택해 주세요.`);
    }
    for (const name of ['pointerdown','keydown','focusin']) on(doc,name,userInput,{capture:true});
    on(doc,'visibilitychange',() => { if (doc.hidden) stop(); });
    return {pick,stop,clear,refresh,intercept,canApply,committed,acceptVoicePage,owns:mark=>!!mark && issued.has(mark),
      awaitingTarget:()=>choosing, listening:()=>!!target};
  }
  globalThis.YogiDictation=Object.freeze({attach,revisionIntent,revisionRequest,replacement});
})();
