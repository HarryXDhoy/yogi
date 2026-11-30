// Generated source is plain text. Commit only to a verified editor and never run it.
(() => {
  const uiText = globalThis.YogiI18n?.message || String.raw;
  if (globalThis.YogiCodeTask) return;
  const editor = '.cm-editor,.CodeMirror,.monaco-editor:not(.gutter)';
  const excluded = '.xterm,.terminal-wrapper,[role="log"],[role="search"],[data-terminal],.monaco-workbench .terminal';
  const tools = '.find-widget,.cm-panels,.CodeMirror-dialog,[role=toolbar],[role=search]';
  const topic = /코딩|코드|프로그램|스크립트|애플리케이션|알고리즘|함수|(?:웹\s*)?앱|파이썬|자바스크립트|타입스크립트|\b(?:code|coding|program|script|application|app|function|algorithm|python|javascript|typescript|html|css|java|rust|sql)\b/iu;
  const creation = /(?:만들어|구현해|작성해|코딩해|개발해|생성해|완성해|짜\s*(?:줘|주|봐)|써\s*(?:줘|주))|(?:코딩|프로그래밍)(?:\s*작업)?(?:을|를)?\s*(?:대신\s*)?해\s*(?:줘|주|봐)|\b(?:build|implement|write|create|develop|generate|code)\b/iu;
  const outsideQuotes = text => text.replace(/“[^”]*”|‘[^’]*’|"[^"]*"|'[^']*'|`[^`]*`/gu,' ');
  function endAppend(text) {
    if (typeof text !== 'string') return false;
    const instruction = outsideQuotes(text);
    if (/추가하지|붙이지|넣지|쓰지|말고|방법|어떻게|\b(?:how|explain|never|not|don't)\b/iu.test(instruction)) return false;
    // A function's return conditions describe the generated source. Only the
    // user's actual editing sentence can specify the insertion position.
    const sentences = instruction.trim().split(/(?<=[.!?。])\s+(?=\S)|\n+/u);
    const resultCondition = /^(?!.*(?:클릭|눌러|실행해|전송해|삭제해|열어\s*줘)).{1,100}(?:면|(?:일|인|할)\s*(?:경우|때)(?:에는|는)?)\s+.{0,100}(?:반환|리턴|출력)(?:해\s*(?:줘요?|주세요|주라|줄래)?|하세요|합니다)[.!?。\s]*$/u;
    while (sentences.length > 1 && resultCondition.test(sentences.at(-1))) sentences.pop();
    const editing = sentences.join(' ');
    return /(?:맨\s*끝|마지막(?:\s*줄)?|(?:편집기|문서|파일|코드)\s*끝)\s*에/u.test(editing) &&
      /(?:추가해|덧붙여|이어\s*(?:써|붙여)|붙여\s*넣어)\s*(?:줘요?|주세요|주라|줄래|봐)?[.!?。\s]*$/u.test(editing) ||
      /\bappend\b.{0,250}\b(?:at|to) the (?:very )?end\b/iu.test(instruction);
  }
  function request(question) {
    if (typeof question !== 'string' || !question.trim() || globalThis.YogiTyping.literalRequest(question)) return false;
    const text = outsideQuotes(question);
    if (/(?:검색창|검색칸|검색란|검색어).{0,140}(?:입력해|검색해|넣어)\s*(?:줘|주세요)?[.?!\s]*$/u.test(text) ||
        /(?:이?라고|라는\s*(?:글|문구)).{0,12}(?:입력|검색|적어|써|넣어)/u.test(text) ||
        /(?:설명|해설|리뷰|원리|차이|의미|방법|예시만).{0,15}(?:알려|해\s*(?:줘|주)|보여)|(?:어떻게|뭐야|무엇인가|무슨\s*뜻)|(?:만들|작성하|코딩하|구현하|짜)지\s*(?:마|말|않)|\b(?:how (?:do|can|should|would) I|explain|review|what is|(?:do not|don't) (?:write|build|code))\b/iu.test(text)) return false;
    // Noun “code” alone is not an instruction to create a program (e.g. “run this code”).
    const actionable = creation.test(text.replace(/\bcode\b/giu,' ')) || /^\s*(?:please\s+)?code\s+(?:an?|me|the)\s/iu.test(text);
    return topic.test(text) && (actionable || endAppend(question));
  }

  function isCodeSurface(el) {
    if (!el?.isConnected || el.closest(excluded)) return false;
    if (el.matches(editor)) return true;
    if (location.hostname === 'colab.research.google.com' && el.matches('.cell.code .inputarea > .editor')) return true;
    if (!el.matches('textarea,[contenteditable="true"],[contenteditable="plaintext-only"]')) return false;
    const label = [globalThis.YogiTyping.name(el), el.id, el.getAttribute('name'), el.getAttribute('placeholder')].filter(Boolean).join(' ');
    if (/인증\s*코드|검색(?:창|어|칸)|password|passcode|verification|one.time|\bsearch\b/iu.test(label)) return false;
    return /코드\s*(?:편집기|셀)|소스\s*코드|(?:파이썬|자바스크립트)\s*코드|(?:source[\s_-]*code|code[\s_-]*(?:editor|cell)|(?:python|javascript|typescript)\s+(?:code|source|editor))/iu.test(label) ||
      /^(?:python|py|javascript|js|typescript|ts|jsx|tsx|html|css|java|rust|sql|cpp|csharp|go)$/iu.test(el.getAttribute('data-language') || '');
  }

  function targets({preferred} = {}) {
    const typing = globalThis.YogiTyping;
    let active = document.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    const focused = !active?.closest?.(tools) && typing.surface(active);
    const preferredEl = preferred?.el ? (typing.current(preferred) ? preferred.el : null) :
      !preferred?.closest?.(tools) && typing.surface(preferred);
    const choices = [];
    for (const c of typing.candidates(focused || preferredEl)) {
      if (!isCodeSurface(c.element)) continue;
      const mark = typing.capture(c.element);
      if (mark) choices.push({...c, mark, codeMirrorText: readCodeMirror(mark)});
    }
    const selected = choices.find(c => c.element === focused) || choices.find(c => c.element === preferredEl) ||
      (choices.length === 1 ? choices[0] : null);
    return {choices, selected};
  }

  function caret(field) {
    if (!field) return null;
    if (typeof field.selectionStart === 'number' && typeof field.selectionEnd === 'number')
      return {start:field.selectionStart, end:field.selectionEnd};
    if (field.editContext) return {start:field.editContext.selectionStart, end:field.editContext.selectionEnd};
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

  // CM6 joins its rendered .cm-line nodes with logical newlines. Its raw textContent
  // loses these boundaries. Gaps, folded content and widgets cannot prove a whole file.
  function readCodeMirror(mark) {
    const field = mark.field;
    if (!mark.el.matches('.cm-editor') || !field?.matches?.('.cm-content') ||
        !field.isContentEditable || !field.children.length || field.children.length > 500 ||
        field.querySelector('.cm-foldPlaceholder,.cm-gap,.cm-widgetBuffer,[contenteditable=false]')) return null;
    const lines = Array.from(field.children);
    if (lines.some(line => !line.matches('.cm-line'))) return null;
    return lines.map(line => line.textContent).join('\n');
  }

  function materialize(result, choice, {question} = {}) {
    if (!result || typeof result.title !== 'string' || typeof result.language !== 'string' ||
        !result.title.trim() || result.title.length > 180 || !result.language.trim() || result.language.length > 80 ||
        typeof result.code !== 'string' || !result.code.trim() || result.code.length > 6000 || result.code.includes('\0'))
      throw Error(uiText`편집기에 넣을 프로그램 형식을 확인할 수 없어요. 6,000자 이내의 소스 코드로 다시 요청해 주세요.`);
    const mark = choice?.mark;
    if (!mark || choice.element !== mark.el || !isCodeSurface(mark.el) || !globalThis.YogiTyping.current(mark))
      throw Error(uiText`코드 편집기나 내용이 바뀌었어요. 사용할 셀을 다시 선택해 주세요.`);
    if (endAppend(question)) {
      let before;
      if (mark.el.matches('textarea') && typeof mark.start === 'number') before = mark.before;
      else if (typeof choice.codeMirrorText === 'string' && choice.codeMirrorText === readCodeMirror(mark)) before = choice.codeMirrorText;
      else throw Error(uiText`이 편집기의 마지막 줄과 전체 원문을 확인할 수 없어요. 빈 코드 셀을 선택해 주세요.`);
      return {title:result.title.trim(), language:result.language.trim(), code:result.code, mark, appendBefore:before,
        requiresConfirmation:!!before};
    }
    const position = caret(mark.field);
    return {title:result.title.trim(), language:result.language.trim(), code:result.code, mark, position,
      requiresConfirmation: !!(mark.before || !mark.field || selectionPresent(position) || capturedSelection(mark))};
  }

  async function appendAtEnd(mark, before, code, canContinue) {
    const text = before && !before.endsWith('\n') && !code.startsWith('\n') ? '\n' + code : code;
    if (mark.el.matches('textarea')) {
      return globalThis.YogiTyping.insert({...mark,start:before.length,end:before.length},text,canContinue);
    }
    const field = mark.field;
    const unchanged = () => canContinue() && globalThis.YogiTyping.current(mark) &&
      readCodeMirror(mark) === before;
    if (!unchanged()) throw Error(uiText`코드 편집기의 기존 내용이 바뀌었어요. 다시 확인해 주세요.`);
    field.focus({preventScroll:true});
    if (field.getRootNode().activeElement !== field || !unchanged()) throw Error(uiText`코드 편집기의 입력 위치를 확인할 수 없어요.`);
    const last = field.lastElementChild;
    const selection = field.getRootNode().getSelection?.() || window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(last);
    // An empty CM6 line contains a placeholder <br>. Its caret is before that node.
    range.collapse(!last.textContent);
    if (!selection) throw Error(uiText`코드 편집기의 마지막 줄을 선택할 수 없어요.`);
    selection.removeAllRanges();
    selection.addRange(range);
    if (!selection.isCollapsed || !selection.rangeCount || !last.contains(selection.focusNode) ||
        selection.focusNode !== range.endContainer || selection.focusOffset !== range.endOffset ||
        field.getRootNode().activeElement !== field || !unchanged())
      throw Error(uiText`코드 편집기의 마지막 입력 위치를 확인할 수 없어요.`);
    if (field.editContext) {
      const context = field.editContext;
      if (typeof TextUpdateEvent !== 'function' || context.text !== before)
        throw Error(uiText`코드 편집기가 마지막 줄 전체를 입력 영역에 표시하지 않았어요.`);
      const end = before.length, after = end + text.length;
      context.dispatchEvent(new TextUpdateEvent('textupdate', {text,updateRangeStart:end,updateRangeEnd:end,
        selectionStart:after,selectionEnd:after}));
    } else {
      // A normal Chrome text edit acts on this exact collapsed DOM range and supports undo.
      if (!document.execCommand('insertText',false,text)) throw Error(uiText`편집기가 끝에 추가하는 텍스트 입력을 받지 않았어요.`);
    }
    const expected = before + text;
    for (let i = 0; i < 12; i++) {
      await new Promise(resolve => setTimeout(resolve,35));
      if (!mark.el.isConnected || !field.isConnected || location.href !== mark.url ||
          !canContinue() || !mark.el.contains(field)) break;
      if (readCodeMirror(mark) === expected) return;
    }
    throw Error(uiText`편집기에서 원문과 추가한 코드가 모두 보존됐는지 확인하지 못했어요. 입력 결과를 확인해 주세요.`);
  }

  async function insert(prepared, text = prepared?.code, canContinue = () => document.visibilityState === 'visible') {
    const typing = globalThis.YogiTyping, mark = prepared?.mark;
    if (!mark || !isCodeSurface(mark.el) || !typing.current(mark)) throw Error(uiText`코드 셀이나 기존 내용이 바뀌어 입력을 멈췄어요.`);
    if (!mark.field) throw Error(uiText`코드 셀 안을 눌러 편집기를 연 뒤 입력 위치를 다시 선택해 주세요.`);
    if (typeof text !== 'string' || !text.trim() || text.length > 6000 || text.includes('\0')) throw Error(uiText`입력할 코드를 확인해 주세요.`);
    if (typeof prepared.appendBefore === 'string') return appendAtEnd(mark,prepared.appendBefore,text,canContinue);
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
  globalThis.YogiCodeTask = {request, targets, materialize, insert};
})();
