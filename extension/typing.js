(() => {
  if (globalThis.YeopjariTyping) return;
  const fields =
    'input,textarea,[contenteditable="true" i],[contenteditable=""],[contenteditable="plaintext-only" i]';
  const colab =
    location.hostname === 'colab.research.google.com' ? '.cell.code .inputarea > .editor' : '';
  const editors = ['.cm-editor', '.CodeMirror', '.monaco-editor:not(.gutter)', colab]
    .filter(Boolean)
    .join(',');
  const selector = editors + ',' + fields;
  const maxLength = 6000;
  const intents =
    /(?:써|적어|채워|넣어|붙여\s*넣어|쳐|타이핑해|입력해|작성해|코딩해|짜)\s*(?:주|줘|봐)|(?:작성|타이핑|입력)\s*해(?:\s*(?:줘|주세요))?[.!\s]*$|\b(?:type|write|insert|paste|draft)\b/i;
  function literalRequest(question) {
    // Only the quotation attached to a writing verb is literal content.
    const quoted = [...question.matchAll(/“([^”]+)”|‘([^’]+)’|`([^`]+)`|"([^"]+)"|'([^']+)'/gu)];
    const values = quoted.filter(quote => {
      const tail = question.slice(quote.index + quote[0].length);
      return /^\s*(?:(?:이?라고|이?라는\s*(?:글|문구|텍스트)(?:을|를)?|을|를)\s*)?(?:써|적어|쳐|넣어|붙여\s*넣어|(?:입력|타이핑)\s*(?:해|하세요))\s*(?:줘요?|주라|주세요|봐)?[.!?\s]*$/u.test(tail) ||
        /\b(?:type|insert|paste)\s*$/i.test(question.slice(0, quote.index));
    });
    if (values.length === 1) {
      const match = values[0];
      return {
        text: match.slice(1).find(part => part !== undefined),
        start: match.index, end: match.index + match[0].length,
        instruction: question.slice(0, match.index) + ' ' + question.slice(match.index + match[0].length),
      };
    }
    if (quoted.length) return null;
    const plain = /((?:입력칸|검색창|검색칸|검색란|입력창|텍스트칸|메모란|여기|이곳)\s*에\s+)(.+?)이?라고\s+(?:입력해|적어|써|넣어|쳐)\s*(?:줘|주세요|주라)?[.!\s]*$/u.exec(question);
    if (plain) {
      const start = plain.index + plain[1].length;
      return {text: plain[2], start, end: start + plain[2].length, instruction: question.slice(0, start) + '입력해줘'};
    }

    // In a search field, the bare words between the destination and "type"
    // are commonly the search term. Leave transformations and ambiguous particles to the model.
    const search = /^(\s*(?:검색창|검색칸|검색란|검색\s*입력칸)\s*에\s+)(.{1,100}?)\s+(?:입력\s*해|타이핑\s*해|쳐)\s*(?:줘|주세요|주라|봐)?[.!?\s]*$/u.exec(question);
    if (!search || /[을를]$|해\s*(?:서|보고)|한\s*(?:후|뒤|다음)|(?:입력|검색|누르|열|클릭하)고\s|(?:찾|골|만들|바꿔|작성|추천|번역|요약|정리|대신|적당|아무|알맞|알아서|넣을|맞는|관련된)|(?:할|쓸)\s*(?:말|단어|내용)/u.test(search[2]))
      return null;
    const start = search[1].length;
    return {text: search[2], start, end: start + search[2].length, instruction: search[1] + '입력해줘'};
  }
  function literalText(question) {
    return literalRequest(question)?.text ?? null;
  }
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
      !YeopjariElements.visible(el) ||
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
      return number ? 'Colab 코드 셀 ' + number : 'Colab 코드 셀';
    }
    if (el.matches(editors)) return YeopjariElements.label(receiver(el) || el) || '코드 편집기';
    return YeopjariElements.label(el) || (el.matches('input') ? '텍스트 입력칸' : '본문 입력칸');
  }
  function candidates(preferred) {
    const list = [],
      seen = new Set(),
      roots = [document];
    for (const root of roots) {
      for (const raw of root.querySelectorAll(selector)) {
        const el = surface(raw);
        if (!el || seen.has(el)) continue;
        seen.add(el);
        if (allowed(el)) list.push({ element: el, name: name(el), role: 'textbox' });
      }
      for (const el of root.querySelectorAll('*')) if (el.shadowRoot) roots.push(el.shadowRoot);
    }
    return list
      .sort((a, b) => Number(b.element === preferred) - Number(a.element === preferred))
      .slice(0, 75)
      .map((c, i) => ({
        ...c,
        name: c.name.slice(0, 65) + ' · ' + (i + 1) + (c.element === preferred ? ' (방금 선택)' : ''),
      }));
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
  async function caretAfterClick(el) {
    const field = receiver(el);
    if (field || !colab || !el.matches(colab)) return capture(el);
    // Colab creates the editable surface after the first click in a virtualized cell.
    return new Promise((resolve) => {
      const observer = new MutationObserver(() => {
        if (receiver(el)) finish();
      });
      const timeout = setTimeout(finish, 2500);
      function finish() {
        observer.disconnect();
        clearTimeout(timeout);
        resolve(capture(el));
      }
      observer.observe(el, { childList: true, subtree: true });
    });
  }
  const stale = () => Error('입력할 위치나 내용이 바뀌었어요. 입력칸을 다시 선택해 주세요.');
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
  async function insert(mark, text) {
    if (!current(mark) || document.visibilityState !== 'visible') throw stale();
    if (!text || text.length > maxLength) throw Error('입력할 내용을 1~6,000자로 작성해 주세요.');
    const el = mark.el,
      field = receiver(el);
    if (!field) throw Error('코드 셀 본문을 클릭해 편집기를 연 뒤 입력칸을 다시 선택해 주세요.');
    if (el.matches('input') && /[\r\n]/.test(text))
      throw Error('한 줄 입력칸이에요. 줄바꿈을 지우거나 여러 줄 입력칸을 골라 주세요.');
    field.focus({ preventScroll: true });
    if (field.getRootNode().activeElement !== field || !current(mark)) throw stale();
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
          throw Error('편집기에서 텍스트 입력을 받지 않았어요.');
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
        if (!el.isConnected || (location.href !== mark.url && !sameCellLocation(el, mark.url))) throw stale();
        const rendered = contents(el);
        if (
          rendered !== mark.before &&
          (!samples.length || samples.some((s) => normalized(rendered).includes(s)))
        )
          return;
      }
      throw Error('편집기에서 입력 결과를 확인하지 못했어요. 셀의 내용을 확인해 주세요.');
    }
    const plain = el.matches('input,textarea');
    let expected;
    if (plain) {
      if (typeof mark.start === 'number') field.setSelectionRange(mark.start, mark.end);
      if (typeof mark.start === 'number') {
        expected = mark.before.slice(0, mark.start) + text + mark.before.slice(mark.end);
        if (field.maxLength >= 0 && expected.length > field.maxLength)
          throw Error('입력칸의 글자 수 제한을 넘어요. 초안을 줄여 주세요.');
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
      throw Error('페이지에서 입력 결과를 확인하지 못했어요. 입력칸의 내용을 확인해 주세요.');
    // Some editable widgets update their results on key release. Deliver only
    // a printable character from this edit, never a shortcut or a submit key.
    if (plain && field.getAttribute('onkeyup') && field.getRootNode().activeElement===field) {
      const key=Array.from(text).at(-1);
      if (key && !/\p{C}/u.test(key))
        field.dispatchEvent(new KeyboardEvent('keyup',{key,bubbles:true,composed:true}));
    }
  }
  globalThis.YeopjariTyping = {
    intents,
    literalText,
    literalRequest,
    surface,
    allowed,
    candidates,
    capture,
    caretAfterClick,
    current,
    sameCellLocation,
    name,
    insert,
  };
})();
