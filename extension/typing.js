(() => {
  const uiText = globalThis.YogiI18n?.message || String.raw;
  if (globalThis.YogiTyping) return;
  const fields =
    'input,textarea,[contenteditable="true" i],[contenteditable=""],[contenteditable="plaintext-only" i]';
  const colab =
    location.hostname === 'colab.research.google.com' ? '.cell.code .inputarea > .editor' : '';
  const editors = ['.cm-editor', '.CodeMirror', '.monaco-editor:not(.gutter)', colab]
    .filter(Boolean)
    .join(',');
  const maxLength = 6000;
  function surface(el) {
    if (!(el instanceof Element)) return null;
    return (colab && el.closest(colab)) || el.closest(editors) || el.closest(fields);
  }
  function receiver(el) {
    if (el.matches(editors))
      return el.querySelector(
        '.cm-content, .native-edit-context, textarea.inputarea, .CodeMirror-code[contenteditable=true], .CodeMirror textarea',
      );
    return el;
  }
  function allowed(el) {
    if (
      !el?.isConnected ||
      el.closest('.xterm,[role=log],.terminal-wrapper') ||
      !YogiElements.visible(el) ||
      el.closest(
        '[inert],[aria-readonly=true],[aria-disabled=true],.cm-readonly,.monaco-editor.readonly,.CodeMirror-nocursor',
      )
    )
      return false;
    const field = receiver(el);
    if (!field) return !!colab && el.matches(colab) && !!el.querySelector('pre.lazy-virtualized');
    if (
      field.disabled ||
      field.readOnly ||
      field.getAttribute('aria-readonly') === 'true' ||
      field.closest('[inert],[aria-disabled=true]')
    )
      return false;
    if (field.matches('input') && !['text', 'search', 'url', 'tel', 'email'].includes(field.type))
      return false;
    if (/one-time-code|password|cc-|webauthn/i.test(field.autocomplete || '')) return false;
    if (el.matches('.cm-editor') && !field.isContentEditable) return false;
    return el.matches(editors) || field.matches('textarea,input') || field.isContentEditable;
  }
  function name(el) {
    if (colab && el.matches(colab)) {
      const number = el.closest('.cell.code')?.getAttribute('aria-label')?.match(/\d+/)?.[0];
      return number ? uiText`Colab 코드 셀 ${number}` : uiText`Colab 코드 셀`;
    }
    if (el.matches(editors)) return YogiElements.label(receiver(el) || el) || uiText`코드 편집기`;
    return YogiElements.label(el) || (el.matches('input') ? uiText`텍스트 입력칸` : uiText`본문 입력칸`);
  }
  const selection = (field) => field.getRootNode().getSelection?.() || window.getSelection();
  function contents(el) {
    if (el.matches(editors))
      return (el.querySelector('.view-lines,.cm-content,.CodeMirror-code,pre.monaco-colorized') || el)
        .textContent;
    return el.matches('input,textarea') ? el.value : el.innerHTML;
  }
  function capture(el) {
    if (!allowed(el)) return null;
    const mark = { el, url: location.href, name: name(el), before: contents(el), field: receiver(el) };
    const field = mark.field;
    if (el.matches(editors) || !field) return mark;
    if (field.matches('input,textarea')) {
      mark.start = field.selectionStart;
      mark.end = field.selectionEnd;
    } else {
      const sel = selection(field);
      if (sel?.rangeCount && field.contains(sel.anchorNode) && field.contains(sel.focusNode))
        mark.range = sel.getRangeAt(0).cloneRange();
    }
    return mark;
  }
  const stale = () => Error(uiText`입력할 위치나 내용이 바뀌었어요. 입력칸을 다시 선택해 주세요.`);
  function sameCellLocation(el, oldURL) {
    if (!colab || !el?.matches(colab) || !oldURL) return false;
    const url = new URL(location.href);
    const anchor = new URLSearchParams(url.hash.slice(1)).get('scrollTo');
    const id = el.closest('.cell.code')?.id;
    return !!anchor && id === 'cell-' + anchor && url.href.split('#')[0] === oldURL.split('#')[0];
  }
  function current(mark) {
    return (
      mark &&
      (mark.url === location.href || sameCellLocation(mark.el, mark.url)) &&
      allowed(mark.el) &&
      name(mark.el) === mark.name &&
      contents(mark.el) === mark.before &&
      (!mark.field || receiver(mark.el) === mark.field)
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
    const el = mark.el,
      field = receiver(el);
    if (!field) throw Error(uiText`코드 셀 본문을 클릭해 편집기를 연 뒤 입력칸을 다시 선택해 주세요.`);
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
    field.focus({ preventScroll: true });
    if (field.getRootNode().activeElement !== field || !canContinue() || !current(mark)) throw stale();
    if (el.matches(editors)) {
      if (field.matches('.native-edit-context') && field.editContext && typeof TextUpdateEvent === 'function') {
        const context = field.editContext;
        const start = context.selectionStart, end = context.selectionEnd;
        // EditContext editors receive composition/text edits on the context rather than the DOM.
        context.dispatchEvent(new TextUpdateEvent('textupdate', {
          text, updateRangeStart: start, updateRangeEnd: end,
          selectionStart: start + text.length, selectionEnd: start + text.length,
        }));
      } else if (field.matches('textarea.inputarea')) {
        // Monaco's textarea adapter consumes Chromium's native text input event.
        if (!document.execCommand('insertText', false, text))
          throw Error(uiText`편집기에서 텍스트 입력을 받지 않았어요.`);
      } else {
        const clipboardData = new DataTransfer();
        clipboardData.setData('text/plain', text);
        field.dispatchEvent(
          new ClipboardEvent('paste', {bubbles:true, composed:true, cancelable:true, clipboardData}),
        );
      }
      // Editors apply the edit to their own document and render it on a later frame.
      const normalized = (s) => s.replace(/[\s\u200b]+/gu, '');
      const lines = text.split(/\r?\n/).map(normalized).filter(Boolean);
      const samples = [lines[0]?.slice(0, 48), lines.at(-1)?.slice(-48)].filter(Boolean);
      for (let i = 0; i < 12; i++) {
        await new Promise((resolve) => setTimeout(resolve, 35));
        if (!canContinue() || !el.isConnected || (location.href !== mark.url && !sameCellLocation(el, mark.url))) throw stale();
        const rendered = contents(el);
        if (
          rendered !== mark.before &&
          (!samples.length || samples.some((s) => normalized(rendered).includes(s)))
        )
          return;
      }
      throw Error(uiText`편집기에서 입력 결과를 확인하지 못했어요. 셀의 내용을 확인해 주세요.`);
    }
    let expected;
    if (plain) {
      if (typeof mark.start === 'number') field.setSelectionRange(mark.start, mark.end);
      if (typeof mark.start === 'number') {
        expected = mark.before.slice(0, mark.start) + text + mark.before.slice(mark.end);
        if (field.maxLength >= 0 && expected.length > field.maxLength)
          throw Error(uiText`입력칸의 글자 수 제한을 넘어요. 초안을 줄여 주세요.`);
      }
    } else {
      const sel = selection(field),
        range = mark.range || document.createRange();
      if (!mark.range) {
        range.selectNodeContents(field);
        range.collapse(false);
      }
      if (!field.contains(range.commonAncestorContainer)) throw stale();
      sel.removeAllRanges();
      sel.addRange(range);
    }
    // Chromium's text edit participates in native undo and emits a normal input event.
    const ok = document.execCommand('insertText', false, text);
    if (!ok || (expected !== undefined ? field.value !== expected : contents(el) === mark.before))
      throw Error(uiText`페이지에서 입력 결과를 확인하지 못했어요. 입력칸의 내용을 확인해 주세요.`);
    if (plain && field.getRootNode().activeElement===field && canContinue()) notifyKeyup(field,text);
  }
  globalThis.YogiTyping = {
    surface,
    allowed,
    capture,
    current,
    sameCellLocation,
    name,
    insert,
  };
})();
