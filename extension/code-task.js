// Generated source is plain text. Commit only to a verified editor and never run it.
(() => {
  const uiText = globalThis.YogiI18n?.message || String.raw;
  if (globalThis.YogiCodeTask) return;
  function isCodeSurface(el) {
    if (!el?.isConnected || !(el.matches('textarea') || el.isContentEditable || el.editContext) ||
        !globalThis.YogiTyping.allowed(el) || el.closest('search,[role=search]')) return false;
    const label = [globalThis.YogiTyping.name(el), el.getAttribute('aria-roledescription')].join(' ');
    if (/인증\s*코드|검색|password|passcode|verification|one.time|\bsearch\b/iu.test(label)) return false;
    return !!el.closest('pre,code,[data-language]') ||
      /코드\s*(?:편집기|셀)|소스\s*코드|\b(?:code[ _-]*(?:editor|cell)|source[ _-]*code)\b/iu.test(label);
  }

  // Only native textareas expose an authoritative full value and end offset.
  // A rendered editor or EditContext may contain just the visible document slice.
  function capture(mark) {
    if (!mark?.field || !isCodeSurface(mark.el)) return null;
    return {mark, position:caret(mark.field),
      canAppend:mark.el.matches('textarea') && !mark.context && Number.isInteger(mark.start)};
  }

  function caret(field) {
    if (!field) return null;
    const source = field.editContext || field;
    if (typeof source.selectionStart === 'number' && typeof source.selectionEnd === 'number')
      return {start:source.selectionStart, end:source.selectionEnd};
    const sel = field.getRootNode().getSelection?.() || window.getSelection();
    if (!sel?.rangeCount || !field.contains(sel.anchorNode) || !field.contains(sel.focusNode)) return null;
    return {start:sel.anchorOffset, end:sel.focusOffset, anchor:sel.anchorNode, focus:sel.focusNode};
  }
  function selectionPresent(position) {
    return position && (position.start !== position.end || position.anchor !== position.focus);
  }
  function capturedSelection(mark) {
    return (typeof mark.start === 'number' && mark.start !== mark.end) || (mark.range && !mark.range.collapsed);
  }

  function prepare(text, snapshot, {append = false} = {}) {
    if (typeof text !== 'string' || !text.trim() || text.length > 6000 || text.includes('\0'))
      throw Error(uiText`편집기에 넣을 프로그램 형식을 확인할 수 없어요. 6,000자 이내의 소스 코드로 다시 요청해 주세요.`);
    const mark = snapshot?.mark;
    if (!mark || !isCodeSurface(mark.el) || !globalThis.YogiTyping.current(mark))
      throw Error(uiText`코드 편집기나 내용이 바뀌었어요. 사용할 셀을 다시 선택해 주세요.`);
    if (append) {
      if (!snapshot.canAppend)
        throw Error(uiText`이 편집기의 마지막 줄과 전체 원문을 확인할 수 없어요. 빈 코드 셀을 선택해 주세요.`);
      return {code:text, mark, appendBefore:mark.before, requiresConfirmation:!!mark.before};
    }
    const position = snapshot.position;
    return {code:text, mark, position,
      requiresConfirmation: !!(mark.before || !mark.field || selectionPresent(position) || capturedSelection(mark))};
  }

  async function insert(prepared, text = prepared?.code, canContinue = () => document.visibilityState === 'visible') {
    const typing = globalThis.YogiTyping, mark = prepared?.mark;
    if (!mark || !isCodeSurface(mark.el) || !typing.current(mark)) throw Error(uiText`코드 셀이나 기존 내용이 바뀌어 입력을 멈췄어요.`);
    if (!mark.field) throw Error(uiText`코드 셀 안을 눌러 편집기를 연 뒤 입력 위치를 다시 선택해 주세요.`);
    if (typeof text !== 'string' || !text.trim() || text.length > 6000 || text.includes('\0')) throw Error(uiText`입력할 코드를 확인해 주세요.`);
    if (typeof prepared.appendBefore === 'string') {
      const before = prepared.appendBefore;
      const addition = before && !before.endsWith('\n') && !text.startsWith('\n') ? '\n' + text : text;
      return typing.insert({...mark,start:before.length,end:before.length},addition,canContinue);
    }
    const now = caret(mark.field), was = prepared.position;
    if (capturedSelection(mark) || selectionPresent(now) || selectionPresent(was))
      throw Error(uiText`선택한 코드를 덮어쓸 수 있어요. 빈 코드 셀이나 글자가 선택되지 않은 위치를 골라 주세요.`);
    if (mark.before && (!was || !now || now.start !== was.start || now.anchor !== was.anchor ||
        typeof mark.start === 'number' && mark.start !== now.start ||
        mark.range && (mark.range.startContainer !== now.anchor || mark.range.startOffset !== now.start))) {
      throw Error(uiText`기존 코드를 보존할 입력 위치를 확인할 수 없어요. 빈 셀을 선택해 주세요.`);
    }
    return typing.insert(mark,text,canContinue);
  }
  globalThis.YogiCodeTask = {isCodeSurface, capture, prepare, insert};
})();
