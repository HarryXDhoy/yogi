(() => {
  const uiText = globalThis.YogiI18n?.message || String.raw;
  if (globalThis.YogiTyping) return;
  const fields = 'input,textarea,[contenteditable],[role=textbox],[role=searchbox]';
  const maxLength = 6000;
  function surface(el) {
    if (!(el instanceof Element)) return null;
    if (!el.editContext && !el.matches(fields) && el.closest('button,a[href],select,summary,[role=button],[role=link]')) return null;
    const owner = el.editContext ? el : el.closest(fields);
    if (!owner || owner.getAttribute('contenteditable') === 'false') return null;
    return owner;
  }
  function allowed(el) {
    if (!el?.isConnected || !YogiElements.visible(el) ||
        el.closest('[inert],[aria-hidden=true],[aria-readonly=true],[aria-disabled=true],[contenteditable=false]') ||
        el.closest(YogiElements.commandArea) || el.disabled || el.readOnly) return false;
    if (el.matches('input') && !['text', 'search', 'url', 'tel', 'email'].includes(el.type)) return false;
    if (/one-time-code|password|cc-|webauthn/i.test(el.autocomplete || '')) return false;
    return el.matches('textarea,input') || el.isContentEditable || !!el.editContext;
  }
  function name(el) {
    return YogiElements.label(el) || (el.matches('input') ? uiText`텍스트 입력칸` : uiText`본문 입력칸`);
  }
  const selection = (field) => field.getRootNode().getSelection?.() || window.getSelection();
  function contents(el) {
    if (el.editContext) return el.editContext.text;
    return el.matches('input,textarea') ? el.value : el.innerHTML;
  }
  function capture(el) {
    if (!allowed(el)) return null;
    const mark = {el, field:el, url:location.href, name:name(el), before:contents(el)};
    if (el.editContext) {
      mark.context = el.editContext;
      mark.start = mark.context.selectionStart;
      mark.end = mark.context.selectionEnd;
    } else if (el.matches('input,textarea')) {
      mark.start = el.selectionStart;
      mark.end = el.selectionEnd;
    } else {
      const sel = selection(el);
      if (sel?.rangeCount && el.contains(sel.anchorNode) && el.contains(sel.focusNode))
        mark.range = sel.getRangeAt(0).cloneRange();
    }
    return mark;
  }
  const stale = () => Error(uiText`입력할 위치나 내용이 바뀌었어요. 입력칸을 다시 선택해 주세요.`);
  function current(mark) {
    return (
      mark &&
      mark.url === location.href &&
      allowed(mark.el) &&
      name(mark.el) === mark.name &&
      contents(mark.el) === mark.before &&
      mark.field === mark.el && mark.context === (mark.el.editContext || undefined)
    );
  }
  function notifyKeyup(field,text) {
    // Some fields update results on key release. Send only a printable input character.
    if (!field.getAttribute('onkeyup')) return;
    const key=Array.from(text).at(-1);
    if (key && !/\p{C}/u.test(key))
      field.dispatchEvent(new KeyboardEvent('keyup',{key,bubbles:true,composed:true}));
  }
  async function insert(mark, text, canContinue = () => document.visibilityState === 'visible') {
    if (!canContinue() || !current(mark)) throw stale();
    if (!text || text.length > maxLength) throw Error(uiText`입력할 내용을 1~6,000자로 작성해 주세요.`);
    const el = mark.el, field = mark.field;
    if (el.matches('input') && /[\r\n]/.test(text))
      throw Error(uiText`한 줄 입력칸이에요. 줄바꿈을 지우거나 여러 줄 입력칸을 골라 주세요.`);
    const plain = el.matches('input,textarea');
    if (plain && document.visibilityState !== 'visible') {
      // Address the issued field directly even when another tab owns keyboard focus.
      const start = mark.start, end = mark.end;
      if (!Number.isInteger(start) || !Number.isInteger(end)) throw stale();
      const expected = mark.before.slice(0,start) + text + mark.before.slice(end);
      if (field.maxLength >= 0 && expected.length > field.maxLength)
        throw Error(uiText`입력칸의 글자 수 제한을 넘어요. 초안을 줄여 주세요.`);
      const selectionStart = field.selectionStart, selectionEnd = field.selectionEnd;
      const init = {data:text,inputType:'insertText',bubbles:true,composed:true};
      if (!field.dispatchEvent(new InputEvent('beforeinput',{...init,cancelable:true})) ||
          !canContinue() || !current(mark) || field.selectionStart !== selectionStart || field.selectionEnd !== selectionEnd) throw stale();
      field.setRangeText(text,start,end,'end');
      field.dispatchEvent(new InputEvent('input',init));
      if (field.value !== expected) throw stale();
      if (field.isConnected && canContinue()) notifyKeyup(field,text);
      return;
    }
    if (document.visibilityState !== 'visible') throw stale();
    field.focus({ preventScroll: true });
    if (field.getRootNode().activeElement !== field || !canContinue() || !current(mark)) throw stale();
    if (mark.context) {
      const {context,start,end} = mark;
      if (context.selectionStart !== start || context.selectionEnd !== end ||
          typeof TextUpdateEvent !== 'function') throw stale();
      context.dispatchEvent(new TextUpdateEvent('textupdate', {
        text, updateRangeStart:start, updateRangeEnd:end,
        selectionStart:start + text.length, selectionEnd:start + text.length,
      }));
      if (!canContinue() || field.editContext !== context ||
          context.text !== mark.before.slice(0,start) + text + mark.before.slice(end)) throw stale();
      return;
    }
    let expected;
    if (plain) {
      if (Number.isInteger(mark.start) && Number.isInteger(mark.end)) {
        field.setSelectionRange(mark.start, mark.end);
        expected = mark.before.slice(0, mark.start) + text + mark.before.slice(mark.end);
      } else if (!mark.before) expected = text;
      else throw stale();
      if (field.maxLength >= 0 && expected.length > field.maxLength)
        throw Error(uiText`입력칸의 글자 수 제한을 넘어요. 초안을 줄여 주세요.`);
    } else {
      const sel = selection(field);
      const range = mark.range || document.createRange();
      if (!mark.range) {
        // An editor can render only part of its document. Never infer a caret at
        // the end of existing content from its last visible line.
        if (field.textContent || field.querySelector('img,svg,canvas,video,iframe,[contenteditable=false]')) throw stale();
        range.selectNodeContents(field);
        range.collapse(false);
        expected = text;
      } else {
        if (!field.contains(range.commonAncestorContainer)) throw stale();
        const prefix = range.cloneRange(), suffix = range.cloneRange();
        prefix.selectNodeContents(field);
        prefix.setEnd(range.startContainer, range.startOffset);
        suffix.selectNodeContents(field);
        suffix.setStart(range.endContainer, range.endOffset);
        const left = prefix.toString(), right = suffix.toString();
        if (field.innerText !== left + range.toString() + right) throw stale();
        expected = left + text + right;
      }
      sel.removeAllRanges();
      sel.addRange(range);
    }
    // Read back the whole value available to this edit. A partial paste or another
    // field changing must not count as a successful insertion.
    const ok = document.execCommand('insertText', false, text);
    if (!ok || (plain ? field.value : field.innerText) !== expected || !canContinue() || !field.isConnected)
      throw Error(uiText`페이지에서 입력 결과를 확인하지 못했어요. 입력칸의 내용을 확인해 주세요.`);
    if (plain && field.getRootNode().activeElement===field && canContinue()) notifyKeyup(field,text);
  }
  globalThis.YogiTyping = {
    surface,
    allowed,
    capture,
    current,
    name,
    insert,
  };
})();
