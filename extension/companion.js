(() => {
  const uiText = globalThis.YogiI18n?.message || String.raw;
  if (!['https:', 'http:'].includes(location.protocol)) return;
  // Chrome may expose the native PDF viewer as a document containing one plugin.
  if (globalThis.document?.contentType?.toLowerCase() === 'application/pdf' ||
      globalThis.document?.body?.firstElementChild?.matches?.('embed[type="application/pdf" i]:only-child')) return;
  const inbox = globalThis.chrome?.runtime?.onMessage;
  // A standby logo has a listener of its own even when the panel never loaded.
  if (!inbox || (globalThis.__yogiPanelListener && inbox.hasListener(globalThis.__yogiPanelListener))) return;
  const { YogiElements: elements, YogiTyping: typing, YogiScroll: scroll,
    YogiCursor, YogiControlIndicator, YogiDestinations } = globalThis;
  if (!elements || !typing || !scroll || !YogiCursor || !YogiControlIndicator || !YogiDestinations) return;
  if (!globalThis.YogiVoice || !globalThis.YogiDock || !globalThis.YogiChatPanel) return;
  const {YogiTasks: tasks, YogiCodeTask: codeTask, YogiGraphTask: graphTask, YogiSlidesTask: slidesTask} = globalThis;
  if (!tasks || !codeTask || !graphTask || !slidesTask) return;
  async function message(type, data = {}) {
    let r;
    try {
      r = await chrome.runtime.sendMessage({ type, ...data });
    } catch (error) {
      if (!/extension context invalidated/i.test(error?.message) && globalThis.chrome?.runtime?.id) throw error;
      if (ui) ui.contextInvalidated();
      else updateNotice?.pageReload();
      throw Object.assign(Error(uiText`이 페이지를 새로고침하고 요기를 다시 열어 주세요.`), {code:'context_invalidated'});
    }
    if (!r?.ok) throw Object.assign(Error(r?.message || uiText`요기를 다시 열어 주세요.`), {code:r ? r.code : 'missing_reply'});
    return r.value;
  }
  function wantsAnotherTab(q) {
    q = typing.literalRequest(q)?.instruction ?? q;
    if (typing.intents.test(q)) q = q.replace(/["“‘'`][^"”’'`]*["”’'`]/gu, ' ');
    if (/탭\s*키|\btab key\b/iu.test(q)) return false;
    return /다른\s*(탭|페이지)|원래\s*(탭|페이지)|이전\s*탭|처음\s*탭|브라우저\s*탭|탭\s*(?:으로|에서|에\s*(?:있는|가)|을?\s*(?:열|이동|전환))|\b(?:tabs?|switch back)\b/iu.test(q)
      && !/^(?:현재|지금|이)\s*탭(?:에서|의)|\b(?:this|current) tab only\b/iu.test(q);
  }
  function mustStay(q) {
    return /(?:새|다른)\s*탭(?:을|은)?\s*(?:열|띄우|만들)지\s*(?:말|마|않)|다른\s*탭(?:은|으로)?\s*말고|(?:현재|지금|이)\s*(?:브라우저\s*)?(?:탭|페이지|화면)(?:\s*(?:에서|안에서))?(?:만(?![가-힣])|만(?:은|을|으로|요|이라도)(?![가-힣])|\s+만(?=[\s,.!?]|$)(?!\s*(?:원|명|개|건|번|점|보|년|달러|[\d천백])))|탭(?:을|은)?\s*(?:바꾸|옮기|전환하|이동하|변경하)지\s*(?:말|마|않)|다른\s*탭(?:으로|에)?\s*(?:가|이동하|전환하)지\s*(?:말|마|않)|\bstay (?:on|in) (?:this|the current) tab\b|\b(?:only (?:on|in) (?:this|the current) tab|(?:this|current) tab only)\b|\b(?:do not|don['’]t) (?:switch|change|leave|move to another|open (?:a )?new) tabs?\b/iu.test(q);
  }
  function asksForPrevious(q) {
    return /원래\s*(?:탭|페이지)|이전\s*탭|처음\s*탭|\b(?:original|previous|starting) tab\b|\bback to (?:the )?(?:first|original)\b/iu.test(q);
  }
  function outsideQuotes(q) {
    // Preserve UTF-16 offsets so literal text is copied from the untouched question.
    return q.replace(/```[\s\S]*?(?:```|$)|“[^”]*(?:”|$)|‘[^’]*(?:’|$)|"(?:\\[\s\S]|[^"\\])*(?:"|$)|(?<![\p{L}\p{N}])'(?:\\[\s\S]|[^'\\])*(?:'|$)|`[^`]*(?:`|$)/gu,
      text => '_'.repeat(text.length));
  }
  function splitSteps(q) {
    const single = { first:q, next:'' };
    const literal = typing.literalRequest?.(q);
    let text = outsideQuotes(q);
    // Unquoted "검색창에 … 입력해줘" can also contain literal action words.
    if (Number.isInteger(literal?.start) && Number.isInteger(literal.end)) {
      text = text.slice(0,literal.start) + '_'.repeat(literal.end - literal.start) + text.slice(literal.end);
    } else if (literal?.text) text = text.replaceAll(literal.text, '_'.repeat(literal.text.length));
    if (guidanceOnly(text)) return single;
    if (!literal && /^(?:검색창|검색칸|검색란|검색\s*입력칸|입력칸|메모란)\s*에\s+/u.test(text) &&
        typing.intents.test(text) && /(?:열고|펼치고|누르고|클릭하고|선택하고|\bthen\b)[\s,，]/iu.test(text)) {
      return {...single, ambiguousText:true};
    }
    const verbs = {열고:'열어줘',연:'열어줘',펼치고:'펼쳐줘',펼친:'펼쳐줘',누르고:'눌러줘',누른:'눌러줘',
      클릭하고:'클릭해줘',클릭한:'클릭해줘',선택하고:'선택해줘',선택한:'선택해줘',접고:'접어줘',접은:'접어줘',
      이동하고:'이동해줘',이동한:'이동해줘',전환하고:'전환해줘',전환한:'전환해줘'};
    const connectors = /(?:^|\s)(?:(열고|펼치고|누르고|클릭하고|선택하고|접고|이동하고|전환하고)(?:\s+나서)?|(연|펼친|누른|클릭한|선택한|접은|이동한|전환한)\s+(?:다음|뒤|후)(?:에)?)[\s,，]+(?:그\s*다음(?:에)?[\s,，]+)?|[\s,，]+(?:(?:그\s*)?다음(?:에)?|그\s*후(?:에)?|(?:and\s+)?then\b)[\s,，]+/giu;
    let steps;
    for (const match of text.matchAll(connectors)) {
      const tail = text.slice(match.index + match[0].length).trim();
      if (!tail || /^(?:있는|있던|싶은|있는데|있지만)\s/u.test(tail)) continue;
      if (!(typing.intents.test(tail) || wantsAnotherTab(tail) || requestsClick(tail) || /찾아\s*줘[.!\s]*$/u.test(tail))) continue;
      const prefix = q.slice(0, match.index).trim();
      const verb = verbs[match[1] || match[2]];
      if (!prefix || (!verb && !wantsAnotherTab(tail) && !requestsClick(outsideQuotes(prefix)))) continue;
      if (steps) return {...single, tooMany:true};
      steps = {first:verb ? prefix + ' ' + verb : prefix, next:q.slice(match.index + match[0].length).trim()};
    }
    return steps || single;
  }
  function requestsDestination(q) {
    const instruction = typing.literalRequest?.(q)?.instruction || q;
    return wantsAnotherTab(instruction) || !!YogiDestinations.plan(instruction).direct;
  }
  const compact = (s) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  function guidanceOnly(q) {
    const instruction = q.replace(/“[^”]*”|‘[^’]*’|"[^"]*"|'[^']*'|`[^`]*`/gu, ' ');
    return /어디|어느\s*(?:칸|버튼|탭)|어떻게|알려\s*줘|설명해|가리켜|위치만|안내만|대신.{0,12}말|(?:누르|클릭하|입력하|작성하|쓰|옮기|이동하|열|조작하|실행하)지\s*(?:는\s*)?(?:말|마|않)|(?:해야|러야|어야|아야)\s*(?:해|하|할|돼|되)|(?:해|러|어|아|워|줘)도\s*(?:돼|되|될|괜찮)|(?:누르|클릭하|열|쓰|입력하)면.{0,20}(?:뭐|어떻|될까|되나|돼)|\b(?:where|how (?:do|can|should) I|(?:can|should|may) I|what (?:if|happens)|show me where|guide me|do not|don't)\b/iu.test(instruction);
  }
  function requestsClick(q) {
    if (guidanceOnly(q)) return false;
    return /(?:눌러|클릭\s*해|펼쳐|접어|열어|선택해|전환해)(?:\s*(?:줘|주라|주세요|줘요|주실래요?|줄래요?|줄\s*수\s*있(?:어|나요)|봐))?[.!?\s]*$/iu.test(q) ||
      /^(?:(?:please|could you|can you|would you)\s+)*(?:click|press|expand|collapse|toggle|select|open)\b/iu.test(q);
  }
  // A unique visible label in a short direct request can be resolved on this page.
  // Keep punctuation significant (e.g. C and C++) and leave paraphrases to the model.
  function namedControl(question, candidates) {
    const q = question.trim().replace(/[.!?。？！]+$/u, '').trim();
    const click = q.match(/^(.+?)\s*(?:좀\s*)?(눌러|클릭해|펼쳐|접어|열어|선택해)(?:\s*(?:줘|주세요|주라|봐|줄래요?))?$/u);
    const locate = !click && q.match(/^(.+?)\s*(?:좀\s*)?(?:어디(?:에)?\s*(?:있(?:어|나요|지)|야)?|찾아\s*줘|가리켜\s*줘|위치(?:를)?\s*알려\s*줘)$/u);
    const enClick = !click && q.match(/^(?:please\s+)?(click|open|expand|collapse)\s+(?:on\s+)?(?:the\s+)?(.+)$/iu);
    const enLocate = !locate && q.match(/^(?:where (?:is|can I find)|point (?:me )?to|show me where to find)\s+(?:the\s+)?(.+)$/iu);
    if (!click && !locate && !enClick && !enLocate) return null;
    const label = (click?.[1] || locate?.[1] || enClick?.[2] || enLocate[1]).trim();
    const normalize = text => text.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim();
    const query = normalize(label);
    const terms = [query, query.replace(/[을를이가은는]$/u, '').trim()];
    function unquote(term) {
      const match = /^(?:“(.+)”|‘(.+)’|"(.+)"|'(.+)')$/u.exec(term);
      return match ? match.slice(1).find(Boolean) : term;
    }
    const roleTags = {button:'버튼', link:'링크', tab:'탭', textbox:'입력칸', searchbox:'검색창', slider:'슬라이더'};
    const matches = candidates.filter(c => {
      const name = normalize(c.name);
      const tag = enClick || enLocate ? ({textbox:'field',searchbox:'search box'}[c.role] || c.role) : roleTags[c.role];
      return terms.some(term => unquote(term) === name ||
        (tag && term.endsWith(' ' + tag) && unquote(term.slice(0, -tag.length).trimEnd()) === name));
    });
    return matches.length ? {matches, action:click || enClick ? 'click' : 'focus', verb:click?.[2] || enClick?.[1].toLowerCase()} : null;
  }
  function expandedState(el) {
    if (el.matches('details > summary:first-of-type')) return el.parentElement.open;
    const aria = el.getAttribute('aria-expanded');
    return aria === 'true' ? true : aria === 'false' ? false : null;
  }
  function namedTab(q, tabs) {
    if (asksForPrevious(q)) {
      const previous = tabs.filter((t) => t.previous);
      if (previous.length === 1) return previous[0];
    }
    const text = compact(q);
    const matches = tabs.filter((tab) => {
      const names = [tab.name, ...tab.name.split(/[|·—–:»›]|\s-\s|\s+/u)].map(compact).filter(Boolean);
      return names.some((name) => text.includes(name + '탭') || text.includes(name + 'tab') ||
        text.includes('tab' + name) || (name.length > 1 && text.includes(name + '에서')));
    });
    return matches.length === 1 ? matches[0] : null;
  }
  function explicitBrowserChange(q) {
    return /다른\s*(?:브라우저\s*)?탭|원래\s*(?:탭|페이지)|이전\s*탭|처음\s*탭|브라우저\s*탭|\b(?:other|another|previous|original|browser) tab\b/iu.test(q);
  }
  function requestUuid() {
    if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    const b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 15) | 64;
    b[8] = (b[8] & 63) | 128;
    const hex = Array.from(b, (v) => v.toString(16).padStart(2, '0')).join('');
    return [hex.slice(0,8), hex.slice(8,12), hex.slice(12,16), hex.slice(16,20), hex.slice(20)].join('-');
  }
  function onlySwitch(q) {
    if (/[,&;]|(?:하고|해서|한 뒤|다음|한 다음|그리고|\band\b|\bthen\b)/iu.test(q)) return false;
    return /탭(?:으로|으?로|에)?\s*(?:(?:이동|전환)(?:해|하자|하기|시켜)?|돌아가|가|열어)(?:\s*(?:줘|주세요|요|자))?[.!?\s]*$/u.test(q)
      || /^(?:please\s+)?(?:switch|go|return|move|jump)(?:\s+back)?\s+to\s+[^?]+\btab[.!\s]*$/iu.test(q);
  }
  const approvalModes = {
    ask: ['항상 확인', '매 단계에서 허용하면 요기가 대신 조작해요.'],
    auto: ['안전한 조작 자동', '기존 내용을 보존하며 작업해요. 다른 탭을 봐도 계속해요.'],
    guide: ['안내만', '내가 직접 조작하면 요기가 결과를 보고 다음 단계를 가리켜요.'],
    browser: ['브라우저 자동 조작', '입력칸 수정과 편집기 입력도 맡길 수 있어요. 다른 탭을 봐도 계속해요.'],
  };
  const markup = `
    <style>
      :host{all:initial!important;position:fixed!important;inset:0!important;display:block!important;pointer-events:none!important;z-index:2147483647!important;color-scheme:light!important}
      *{box-sizing:border-box}[hidden]{display:none!important}
      :host([data-theme-resolved="dark"]){color-scheme:dark!important}
      .panel{
        color-scheme:light;--paper:#fff;--ink:#292824;--muted:#65635e;--line:#e6e4df;--edge:#d6d4ce;--header:#faf9f7;
        --surface:#f6f5f2;--hover:#ebeae5;--focus:#356894;--danger:#943c37;--danger-hover:#faeeec;
        --primary:#292824;--on-primary:#fff;--progress:#667b6f;--voice-on:#dfefe6;--voice-ink:#175d3a;--shadow:0 10px 38px #25252124,0 2px 5px #25252112;
        position:fixed;right:18px;bottom:18px;width:min(406px,calc(100vw - 24px));max-height:calc(100dvh - 38px);
        display:flex;flex-direction:column;overflow:hidden;pointer-events:auto;background:var(--paper);color:var(--ink);
        border:1px solid var(--edge);border-radius:16px;box-shadow:var(--shadow);
        font:16px/1.55 system-ui,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;text-align:left;letter-spacing:-.02em
      }
      :host([data-theme-resolved="dark"]) .panel{
        color-scheme:dark;--paper:#232321;--ink:#f0efea;--muted:#b0aea7;--line:#3a3936;--edge:#4a4945;--header:#252523;
        --surface:#2c2c29;--hover:#3b3b37;--focus:#9fc8ed;--danger:#ffb1a8;--danger-hover:#502f2c;
        --primary:#efeee8;--on-primary:#262623;--progress:#a3b9a7;--voice-on:#274638;--voice-ink:#b8e7c5;--shadow:0 12px 42px #0006,0 2px 8px #0003
      }
      .panel :where(button,input,textarea,select){font:inherit;color:inherit}
      .panel button,.panel summary{cursor:pointer}
      .panel :is(button,a,summary,select,textarea,[tabindex]):focus-visible{outline:2px solid var(--focus);outline-offset:-2px}
      .panel button:disabled{opacity:.5;cursor:default}
      .panel h2{margin:0 0 14px;font-size:21px;line-height:1.35;letter-spacing:-.045em}
      .panel header,.identity,.tools,.choices,.foot,.voiceBar,.chatArchiveTitle,.chatDeleteActions,.taskRow{display:flex;align-items:center;gap:7px}
      .panel header,.foot,.chatArchiveTitle{justify-content:space-between}
      .panel header{flex:none;min-height:48px;padding:3px 8px 3px 12px;background:var(--header);border-bottom:1px solid var(--line)}
      .identity{gap:3px;min-width:0;flex:none}.identity b{font-size:20px;letter-spacing:-.07em}.anchor{width:36px;height:38px;flex:none}
      .tools{gap:1px;min-width:0}.tools .icon{display:inline-flex;align-items:center;justify-content:center;gap:4px;min-width:35px;min-height:40px;border:0;background:transparent;border-radius:6px;padding:0 7px;color:var(--muted);font-size:14px;font-weight:550;white-space:nowrap}
      .tools .minimize,.tools .close{font-size:21px;font-weight:400}
      .tools .icon:hover,.panel .chatRow:hover,.approvalToggle:hover{background:var(--hover);color:var(--ink)}
      .tools .icon[aria-expanded=true],.approvalToggle[aria-expanded=true]{color:var(--ink);background:var(--hover)}
      .tools svg,.voiceMic svg{width:18px;height:18px;flex:none}
      .panelBody,.firstUse{flex:0 1 auto;min-height:0;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin}
      .panelBody{padding:15px 18px 9px}
      .planSummary{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:baseline;column-gap:8px;row-gap:3px;margin:0 0 16px;line-height:1.4;overflow-wrap:anywhere}
      .planSummary strong{font-size:14px;font-weight:600}.planSummary span,.planSummary small{color:var(--muted);font-size:12px;font-variant-numeric:tabular-nums}
      .planSummary small,.planSummary progress{grid-column:1/-1}.planSummary progress{width:100%;height:4px;appearance:none;overflow:hidden;border:0;border-radius:4px;background:var(--line)}
      .planSummary progress::-webkit-progress-bar{background:var(--line)}.planSummary progress::-webkit-progress-value{background:var(--progress);border-radius:4px}
      .planSummary:not(:has(progress[value="0"])) small{display:none}
      .planSummary:has(progress[value="0"]) strong{color:var(--danger)}
      .chatWorkspace{min-width:0}.recentLabel,.chatHint{margin:8px 0 4px;color:var(--muted);font-size:14px}
      .pageLocation{display:flex;align-items:center;gap:6px;max-width:100%;margin:0 0 6px;color:var(--muted);font-size:13px}
      .pageLocation svg{width:16px;height:16px;flex:none}
      .pageLocation span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;direction:ltr}
      .chatHome h2{font-size:clamp(22px,5vw,27px);line-height:1.22;margin-bottom:12px;letter-spacing:-.055em}
      .chatRow{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;min-height:42px;border:none;border-radius:5px;padding:6px 5px;background:transparent;text-align:left}
      .chatRow span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.chatRow small{flex:none;color:var(--muted);font-size:12px;font-variant-numeric:tabular-nums}
      .chatLog,.allChats{max-height:min(43dvh,360px);overflow:auto;overscroll-behavior:contain;scrollbar-width:thin}
      .chatLog{display:flex;flex-direction:column;gap:14px;padding:3px 2px;font-size:var(--yj-guide-size,18px);line-height:1.55}
      .chatUser,.chatAssistant{max-width:100%;margin:0;white-space:pre-wrap;overflow-wrap:anywhere}
      .chatTurn{display:grid;gap:8px;min-width:0}
      .chatUser{align-self:stretch;max-width:100%;padding:6px 11px;border-left:3px solid var(--edge);background:var(--surface);border-radius:0 5px 5px 0}
      .chatAssistant{align-self:stretch}.chatAssistant p{margin:0 0 4px}
      .chatSteps,.agentTrace{color:var(--muted);font-size:14px}.chatSteps summary,.agentTrace summary{padding:5px 0}
      .chatSteps pre,.chatSteps p{white-space:pre-wrap;margin:5px 0}.agentTrace ol{margin:5px 0;padding-left:22px}
      .chatArchiveTitle h2{margin:0}.allChats{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:0 4px}.allChats>.chatHint{grid-column:1/-1}
      .chatDeleteRow,.chatClearHistory,.chatCancelDelete,.chatConfirmDelete,.link{min-height:40px;padding:6px 9px;border:0;border-radius:5px;background:none;font-size:14px}
      .panel :is(.chatDeleteRow,.chatClearHistory){color:var(--danger)}.panel :is(.chatDeleteRow,.chatClearHistory):hover{background:var(--danger-hover)}
      .chatDeleteBox,.result,.writer{margin:9px 0;padding:12px;border:1px solid var(--line);border-radius:7px;overflow-wrap:anywhere}
      .chatDeletePrompt,.chatDeleteNotice{margin:0 0 8px;font-size:15px;overflow-wrap:anywhere}.chatDeleteNotice:empty{margin:0}.chatDeletePrompt{max-height:min(22vh,7em);overflow:auto}
      .chatDeleteActions{justify-content:flex-end}.panel .chatConfirmDelete{background:var(--danger);color:var(--paper)}
      .voiceBar,.choices,.foot{flex-wrap:wrap}.voiceBar:has(button:not([hidden])),.choices:has(button:not([hidden])){margin:7px 0}
      .approvalToggle,.voiceBar button,.planButtons button,.choices button{min-height:40px;padding:6px 10px;border:1px solid var(--line);border-radius:6px;background:var(--paper);font-weight:550}
      .panel .choices .cta{background:var(--primary);color:var(--on-primary);border-color:var(--primary)}
      .panel :is(.secondary,.voiceBar button,.planButtons button,.tourBack,.tourSkip):hover{background:var(--hover)}
      .draft{border:1px solid var(--edge);border-radius:6px;padding:6px;background:var(--paper)}
      .draft{display:block;width:100%;min-height:64px;margin:5px 0;resize:vertical;white-space:pre;tab-size:4;font:14px/1.5 ui-monospace,monospace}
      .resultItems{padding-left:20px;margin:5px 0}.resultItems:empty{display:none}.download{display:inline-block;margin-top:5px;color:var(--focus);font-weight:600}
      .approvalMenu{background:var(--paper);border:1px solid var(--line);border-radius:11px}
      .panelBody>.accountControls[data-ready=true]{display:none}
      .planStatus,.planNote,.approvalNotice{margin:5px 0 9px;overflow-wrap:anywhere}
      .planButtons{display:flex;gap:6px;flex-wrap:wrap}
      .foot{flex:0 1 auto;min-width:0;gap:0}
      .approvalToggle{display:inline-flex;align-items:center;gap:5px}
      .foot .approvalToggle{min-width:0;max-width:100%;border:0;border-radius:7px;background:transparent;padding:3px 5px;color:var(--muted);font-size:14px}
      .approvalLabel{min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
      .approvalToggle svg{width:16px;height:16px;flex:none}.approvalToggle .chevron{width:11px;height:11px}.approvalToggle[aria-expanded=true] .chevron{transform:rotate(180deg)}
      .foot .approvalToggle:is(:hover,[aria-expanded=true]){color:var(--ink);background:var(--hover)}
      .taskLabel::before{display:inline-block;border-radius:50%}
      .approvalMenu{display:grid;gap:2px;margin:5px 0;padding:4px;max-height:min(40dvh,270px);overflow:auto;overscroll-behavior:contain}
      .approvalMenu button{position:relative;display:grid;gap:1px;width:100%;min-height:43px;padding:7px 28px 7px 9px;background:none;border:0;border-radius:5px;text-align:left;line-height:1.45}
      .approvalMenu button:is(:hover,[aria-checked=true]){background:var(--surface)}.approvalMenu button[aria-checked=true]::after{content:'';position:absolute;right:12px;top:50%;width:9px;height:5px;border:solid currentColor;border-width:0 0 2px 2px;transform:translateY(-65%) rotate(-45deg)}
      .approvalMenu small{font-size:14px;color:var(--muted)}
      .historyWarning,.voiceNote{color:var(--muted);font-size:14px;margin:4px 0 8px;overflow-wrap:anywhere}
      .chatWorkspace:has(.chatArchive:not([hidden])) .followups{display:none}
      .composerArea{flex:none;max-height:52dvh;overflow:auto;overscroll-behavior:contain;padding:6px 13px 13px;background:var(--paper)}
      .composerArea form{display:grid;grid-template-columns:minmax(0,1fr);gap:4px;padding:8px;border:1px solid var(--edge);border-radius:17px;background:var(--surface)}
      .composerArea form:focus-within{border-color:var(--muted)}
      .composerArea .question{display:block;width:100%;min-width:0;height:auto;min-height:40px;max-height:min(22dvh,132px);resize:none;field-sizing:content;padding:6px 7px;border:0;border-radius:6px;background:transparent;font-size:16px;line-height:1.5}
      .panel .question:focus-visible{outline:none}.composerArea form:has(.question:focus-visible){outline:2px solid var(--focus);outline-offset:1px}
      .panel .feedbackLink{display:inline-flex;align-self:flex-start;align-items:center;gap:4px;flex:none;min-height:44px;margin-inline:13px;padding:0 6px;color:var(--muted);font-size:15px;text-decoration:underline;text-underline-offset:.2em;border-radius:5px}
      .panel .feedbackLink:hover{color:var(--ink);background:var(--hover)}
      .question::placeholder{color:var(--muted);opacity:1}
      .yogi-file-list{display:flex;flex-wrap:wrap;gap:5px;padding:2px 4px;max-height:15vh;overflow:auto}
      .yogi-file-list:empty,.yogi-file-note:empty{display:none}
      .yogi-file-chip{display:inline-flex;align-items:center;gap:4px;max-width:100%;min-width:0;padding:1px 4px 1px 9px;border:1px solid var(--line);border-radius:6px;background:var(--paper);font-size:14px}
      .yogi-file-name{min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
      .yogi-file-remove{flex:none;border:0;background:transparent;border-radius:4px;width:29px;min-height:29px;color:var(--muted)}
      .yogi-file-remove:hover{color:var(--ink);background:var(--hover)}.yogi-file-note{margin:1px 5px;color:var(--muted);font-size:14px}
      .composerTools{display:flex;align-items:center;min-width:0;gap:2px}
      .composerTools :is(.attachFile,.subjectPick,.voiceMic,.send){display:grid;place-items:center;flex:none;width:38px;height:38px;padding:0;border:0;border-radius:50%;background:transparent;color:var(--muted)}
      .subjectOverlay{position:fixed;inset:0;z-index:3;cursor:crosshair;pointer-events:auto;touch-action:none;outline:0;font:16px/1.5 system-ui}
      :host([data-picking-subject]) :is(.panel,.yogi-logo){visibility:hidden!important}
      .subjectOverlay span{position:absolute;top:12px;left:50%;transform:translateX(-50%);padding:6px 12px;border-radius:6px;background:#292824;color:white;pointer-events:none}
      .subjectRect{position:absolute;pointer-events:none;border:2px solid #316ccc;background:#5793e72b}
      .subjectOptions{display:flex;flex-wrap:wrap;align-items:center;gap:4px;padding:5px}
      .subjectLabel{flex:1 1 70%;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;color:var(--muted);font-size:14px}
      .subjectOptions button{min-height:36px;padding:4px 7px;border:1px solid var(--line);border-radius:5px;background:var(--paper)}
      .composerTools .voiceMic{display:inline-flex;align-items:center;justify-content:center;gap:4px;width:auto;margin-left:auto;padding:0 8px;border-radius:8px;color:var(--ink)}
      .micLabel{font-size:14px;font-weight:550;white-space:nowrap}
      .composerTools .send{background:var(--primary);color:var(--on-primary)}.composerTools .send:disabled{opacity:.5}
      .composerTools :is(.attachFile,.subjectPick,.voiceMic):hover{background:var(--hover);color:var(--ink)}
      .composerTools .voiceMic[aria-pressed=true],.voiceBar button[aria-pressed=true]{background:var(--voice-on);color:var(--voice-ink)}
      .visuallyHidden{position:absolute;width:1px;height:1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
      .taskRow{justify-content:space-between;margin:0 0 8px;gap:10px}
      .taskRow:has(.status[hidden]):has(.stopTask[hidden]),.taskRow:has(.stopTask[hidden]) .taskLabel,.taskRow:has(.status:not([hidden])) .taskLabel{display:none}
      .taskLabel{display:flex;align-items:center;gap:7px;font-size:15px;font-weight:600}.taskLabel::before{content:'';width:8px;height:8px;background:var(--progress)}
      .panel .status{margin:0;max-height:min(22dvh,8em);overflow:auto;white-space:pre-line;overflow-wrap:anywhere;font-size:var(--yj-guide-size,18px)}
      .panel .stopTask{display:inline-flex;align-items:center;gap:6px;align-self:flex-start;flex:none;min-height:40px;padding:5px 10px;border:1px solid var(--edge);border-radius:6px;background:var(--paper);color:var(--danger);font-weight:600}.stopTask::before{content:'';width:9px;height:9px;border-radius:1px;background:currentColor}
      .historyOpen .panelBody>:not(.chatWorkspace),.historyOpen .composerArea,.tourOpen .chatNew,.tourOpen .chatHistory{display:none!important}
      .panel.picking{pointer-events:none}.panel.picking .panelBody,.panel.picking .composerArea>:not(.taskRow),.panel.picking .tools>:not(.close){display:none}.panel.picking .close{pointer-events:auto}
      .firstUse{padding:14px 17px}.tourTop,.tourNav{display:flex;align-items:center;justify-content:space-between;gap:8px}
      .tourCount{color:var(--muted);font-size:14px}.tourTitle:focus{outline:none}.tourBody{font-size:var(--yj-guide-size,18px);line-height:1.55;overflow-wrap:anywhere}
      .firstUse :is(.tourSkip,.tourBack,.tourNext,.tourExample){min-height:44px;padding:6px 11px;border:0;border-radius:5px;background:var(--surface);font-weight:600}
      .firstUse .tourNext{margin-left:auto;background:var(--primary);color:var(--on-primary)}.tourExample{width:100%;text-align:left}.tourNav{border-top:1px solid var(--line);margin-top:15px;padding-top:8px}
      @media(max-width:380px){.tools .icon{min-width:32px;padding:0 4px}.panel header{padding-inline:7px}.composerTools .foot .approvalToggle>svg:first-child{display:none}}
      @media(max-width:320px){.tools .chatHistory span,.tools .chatNew span{display:none}.composerTools :is(.attachFile,.subjectPick,.send){height:36px;width:36px}.panelBody,.firstUse{padding-inline:11px}}
      @media(max-height:350px){.panel{max-height:calc(100dvh - 20px)}.panel header{min-height:38px;padding-block:0}.panelBody,.firstUse{padding-block:6px}.composerArea{max-height:48dvh;padding-block:4px}.panel .status{max-height:18dvh}}
      @media(max-height:200px){.panel{overflow:auto}.panelBody,.firstUse,.composerArea{flex:none;max-height:none;overflow:visible}}
      @media(forced-colors:active){.composerArea form,.panel,.panel .send,.panel .stopTask{border:1px solid ButtonText}.taskLabel::before{background:CanvasText}}
      .panel{transform-origin:0 0;transition:transform 360ms cubic-bezier(.2,.78,.22,1),border-radius 360ms ease-out,opacity 90ms ease-out,visibility 0s}
      .panel>*{transition:opacity 155ms ease-out 75ms}
      .panel[inert]{transform:var(--fold-transform);border-radius:34%;opacity:0;visibility:hidden;pointer-events:none;
        transition:transform 320ms cubic-bezier(.45,.05,.32,1),border-radius 320ms ease-in-out,opacity 75ms ease-in 245ms,visibility 0s 320ms}
      .panel[inert]>*{opacity:0;transition:opacity 100ms ease-in}
      .panel[inert]~.yogi-logo{transition:opacity 85ms ease-out 215ms,visibility 0s}
      .panel[inert]~.yogi-logo svg{animation:yj-dock-arrive 230ms 175ms both}
      @keyframes yj-dock-arrive{
        0%{transform:scale(.66) rotate(-9deg)}
        65%{transform:scale(1.08) rotate(2deg)}
        100%{transform:scale(1) rotate(0)}
      }
      .panel.initialFold,.panel.initialFold[inert]{transition:none}
      .panel.tourOpen>:not(header):not(.firstUse):not(.feedbackLink),.panel.picking>.feedbackLink{display:none!important}
      .panel[inert] *{pointer-events:none!important}
      /* The live cursor positions itself with inline visibility; folding takes precedence. */
      .panel[inert]~[data-yj-cursor]{visibility:hidden!important}
      @media(prefers-reduced-motion:reduce){
        .panel,.panel[inert],.panel>*,.panel[inert]>*,.panel[inert]~.yogi-logo{transition:none;transform:none}
        .panel[inert]~.yogi-logo svg{animation:none}
      }
    </style>
    <div class="subjectOverlay" tabindex="-1" hidden aria-label="화면 선택"><span>한 곳을 누르거나 영역을 드래그하세요. Esc로 취소</span><i class="subjectRect" hidden></i></div>
    <section class="panel" id="yj-panel" aria-label="요기 AI 도우미">
      <header>
        <div class="identity"><span class="anchor" aria-hidden="true"></span><b>요기</b></div>
        <div class="tools">
          <button class="icon chatNew" type="button" title="새 대화" aria-label="새 대화"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M12 5H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-6m-9 1 8.5-8.5 2 2L12 15l-3 1z"/></svg><span>새 대화</span></button>
          <button class="icon chatHistory" type="button" title="대화 목록" aria-label="대화 목록" aria-controls="yj-chats" aria-expanded="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M4 8a9 9 0 1 1-1 7M3 3v6h6m3-3v6l4 2"/></svg><span>대화 목록</span></button>
          <button class="icon settings" type="button" title="설정" aria-label="설정 열기"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M3 7h4m5 0h9M3 17h11m5 0h2"/><circle cx="9.5" cy="7" r="2.5"/><circle cx="16.5" cy="17" r="2.5"/></svg></button>
          <button class="icon minimize" type="button" title="로고로 접기 (Esc)" aria-label="로고로 접기" aria-keyshortcuts="Escape">−</button>
          <button class="icon close" type="button" title="닫기" aria-label="닫기">×</button>
        </div>
      </header>
      <div class="panelBody">
        <div class="planSummary" role="group" aria-label="남은 사용량" hidden></div>
        <div class="chatWorkspace">
          <div class="chatHome">
            <p class="pageLocation"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><rect x="2" y="3" width="16" height="14" rx="2.5"/><path d="M2 7h16"/></svg><span></span></p>
            <h2>이 페이지에서 무엇을 할까요?</h2>
            <p class="recentLabel" hidden>최근 대화</p><div class="recentChats"></div>
          </div>
          <section class="chatArchive" aria-label="대화 목록" id="yj-chats" hidden>
            <div class="chatArchiveTitle"><h2>대화 목록</h2><button class="chatClearHistory" type="button" hidden>전체 삭제</button></div>
            <p class="chatDeleteNotice" role="status"></p>
            <div class="chatDeleteBox" role="group" aria-labelledby="yj-delete-prompt" hidden>
              <p class="chatDeletePrompt" id="yj-delete-prompt"></p>
              <div class="chatDeleteActions"><button class="chatCancelDelete" type="button">취소</button><button class="chatConfirmDelete" type="button">삭제</button></div>
            </div>
            <div class="allChats"></div>
          </section>
          <section class="chatLog" role="region" aria-label="현재 대화" tabindex="0" hidden></section>
          <div class="choices followups" role="group" aria-label="이어서 물어보기" hidden></div>
        </div>
        <p class="historyWarning" role="status" hidden>이 대화를 기기에 저장하지 못했어요.</p>
        <section class="writer" aria-label="대신 입력" hidden>
          <label class="writeLabel" for="yj-draft"></label>
          <textarea id="yj-draft" class="draft" maxlength="6000" rows="4" aria-label="입력할 내용" placeholder="글이나 코드를 입력하세요" spellcheck="false"></textarea>
          <div class="choices"><button class="cta writeApply" type="button">여기에 입력</button><button class="secondary generate" type="button">AI로 작성</button><button class="link retarget" type="button">위치 변경</button></div>
        </section>
        <p class="taskPlan" hidden></p>
        <details class="agentTrace" hidden><summary>작업 기록</summary><ol></ol></details>
        <section class="result" aria-label="요기 작업 결과" hidden><b class="resultTitle"></b><ol class="resultItems"></ol><textarea class="resultCode draft" aria-label="생성한 코드" readonly hidden></textarea><a class="download" hidden></a></section>
        <div class="choices motionApproval" hidden><button type="button" class="cta allowMove">이번만 허용</button><button type="button" class="secondary skipMove">취소</button></div>
        <div class="choices tabChoices" hidden aria-label="이동할 탭"></div>
        <div class="choices"><button class="cta once" hidden>한 번 보여줘</button><button class="secondary retry" hidden>다시 찾기</button></div>
        <div class="voiceBar">
          <button class="dictate" type="button" aria-pressed="false" title="선택한 웹페이지 입력칸에 말한 문장을 입력">받아쓰기</button>
          <button class="editDictation" type="button" hidden>받아쓴 글 수정</button>
          <button class="voiceRepeat" type="button" hidden>다시 듣기</button>
          <button class="voiceFold" type="button" hidden>작게 대기</button>
        </div>
        <div class="accountControls" aria-label="요기 이용권"></div>
        <div class="approvalMenu" id="yj-approval-menu" role="menu" aria-label="조작 방식" hidden></div>
      </div>
      <div class="composerArea">
        <div class="taskRow">
          <span class="taskLabel">작업 진행 중</span>
          <p class="status" role="status" hidden></p>
          <button class="stopTask" type="button" hidden>멈추기</button>
        </div>
        <div class="choices"><button class="cta siteAccess" type="button" hidden>사이트 접근 허용</button></div>
        <p class="voiceNote" id="yj-mic-note" role="status" hidden></p>
        <div class="choices"><button class="secondary voicePageFallback" type="button" hidden>요기 음성 창에서 다시 말하기</button><button class="secondary dictationFallback" type="button" hidden>요기 음성 창에서 받아쓰기</button></div>
        <p class="approvalNotice" role="status" hidden></p>
        <form>
          <input class="fileInput" type="file" multiple hidden>
          <div class="subjectOptions" role="group" aria-label="선택한 부분에 대해 물어보기" hidden>
            <span class="subjectLabel"></span><button class="subjectClear" type="button" aria-label="화면 선택 해제">×</button>
            <button type="button" data-subject-action="explain">이게 뭐야?</button>
            <button type="button" data-subject-action="locate">어디를 눌러?</button>
            <button type="button" data-subject-action="act">네가 해줘</button>
          </div>
          <div class="yogi-file-list" role="group" aria-label="첨부 파일"></div>
          <p class="yogi-file-note" role="status"></p>
          <label class="questionLabel visuallyHidden" for="yj-question">요기에게 부탁하기</label>
          <textarea class="question" id="yj-question" rows="1" maxlength="1000" placeholder="요기에게 무엇을 부탁할까요?" autocomplete="off" aria-describedby="yj-compose-help"></textarea>
          <span id="yj-compose-help" class="visuallyHidden">Enter로 보내기, Shift와 Enter로 줄 바꾸기</span>
          <div class="composerTools">
            <button class="subjectPick" type="button" title="화면에서 선택" aria-label="화면에서 선택"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M3 9V4h5m8 0h5v5M3 15v5h5m13-5v5h-5M9 9l6 3-3 1-1 3z"/></svg></button>
            <button class="attachFile" type="button" title="파일 첨부" aria-label="파일 첨부"><svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M10 3.5v13m-6.5-6.5h13"/></svg></button>
            <div class="foot"><button class="approvalToggle" type="button" aria-haspopup="menu" aria-controls="yj-approval-menu" aria-expanded="false" aria-label="승인 방식: 항상 확인" data-ready="false"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m10 2.3 6.3 2.5v4.1c0 3.6-2.7 6.5-6.3 8.6-3.6-2.1-6.3-5-6.3-8.6V4.8z"/><path d="m7 9.5 2 2.1 4-4"/></svg><span class="approvalLabel">항상 확인</span><svg class="chevron" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m2.5 4.5 3.5 3.3 3.5-3.3"/></svg></button></div>
            <button class="voiceMic" type="button" aria-pressed="false" aria-describedby="yj-mic-note" title="요기의 마이크로 말하기. Chrome 음성 서비스가 음성을 처리할 수 있어요.">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 11a7 7 0 0 0 14 0m-7 7v4m-4 0h8"/></svg><span class="micLabel">말로 부탁하기</span>
            </button>
            <button class="send" type="submit" aria-label="보내기" title="보내기 (Enter)"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5m-6 6 6-6 6 6"/></svg></button>
          </div>
        </form>
      </div>
      <a class="feedbackLink" href="https://yogi-yogi.vercel.app/feedback" target="_blank" rel="noopener noreferrer" aria-label="개선 의견 보내기 (새 탭에서 열림)">개선 의견 보내기 <span aria-hidden="true">↗</span></a>
    </section>`;

  let acceptedStart;
  let ui, incoming, updateNotice, olderWorker=false, lastTheme='system';
  const receivedRuns = new Map();
  function panelHost() {
    const host = document.createElement('div');
    host.setAttribute('data-yogi', '');
    host.dataset.yogiVersion = chrome.runtime.getManifest().version;
    host.style.cssText =
      'all:initial!important;position:fixed!important;inset:0!important;pointer-events:none!important;z-index:2147483647!important';
    return host;
  }
  function panelRoot(host) {
    const root=host.attachShadow({mode:'closed'});
    // Composed clicks still leave a closed shadow tree. Stop at its bubble
    // boundary, after the control handlers, without canceling native actions.
    // Keep this listener through the event that closes or replaces the panel.
    const contain=event=>event.stopPropagation();
    for (const type of ['pointerdown','pointerup','pointercancel','mousedown','mouseup','touchstart',
      'touchend','touchcancel','click','auxclick','dblclick','contextmenu'])
      root.addEventListener(type,contain);
    return root;
  }
  function showUpdateNotice(pageOnly=false) {
    if (updateNotice) return;
    YogiDock.dismiss();
    const host=panelHost(), root=panelRoot(host);
    const surfaceTheme=globalThis.YogiTheme?.bind(host);
    surfaceTheme?.set(lastTheme);
    root.innerHTML=`<style>
      section{position:fixed;right:14px;bottom:14px;width:min(320px,calc(100vw - 28px));box-sizing:border-box;padding:16px;pointer-events:auto;background:#fffdff;color:#302837;border:1px solid #d7cfdf;border-radius:16px;box-shadow:0 4px 24px #30243724;font:14px/1.5 system-ui,sans-serif}
      p{margin:7px 0 12px}button{font:inherit;color:inherit;background:#f4eff9;border:1px solid #d7cade;border-radius:7px;padding:5px 10px;cursor:pointer}button:focus-visible{outline:2px solid #6246ab}
      :host([data-theme-resolved="dark"]) section{color-scheme:dark;background:#232321;color:#f0efea;border-color:#4a4945}
      :host([data-theme-resolved="dark"]) button{background:#333330;color:#f0efea;border-color:#54534e}
      :host([data-theme-resolved="dark"]) button:focus-visible{outline-color:#9fc8ed}
      </style><section role="dialog" aria-labelledby="yj-update-title"><strong id="yj-update-title">요기를 새로고침해 주세요</strong>
      <p>Chrome 확장 프로그램 관리(chrome://extensions)에서 요기의 새로고침 ↻을 누르세요. 그다음 이 웹페이지를 새로고침하고 요기를 다시 열어 주세요.</p>
      <button type="button" class="retry">다시 확인</button> <button type="button" class="close">닫기</button>
      <span role="status"></span></section>`;
    globalThis.YogiI18n?.bindMarkup(root);
    const retry=root.querySelector('.retry'), dismiss=root.querySelector('.close'), status=root.querySelector('[role=status]');
    const events=new AbortController(), previous=document.activeElement;
    function hide() {
      events.abort();
      surfaceTheme?.destroy();
      host.remove();
      updateNotice=null;
    }
    function close() {
      hide();
      previous?.focus?.({preventScroll:true});
      void message('closed').catch(()=>{});
    }
    function pageReload() {
      root.querySelector('strong').textContent=uiText`이 페이지를 새로고침해 주세요`;
      root.querySelector('p').textContent=uiText`확장이 업데이트되어 이 탭의 요기 연결이 끊겼어요. 작성 중인 내용을 저장한 뒤 이 페이지를 새로고침하고 요기를 다시 열어 주세요.`;
      retry.hidden=true;
      status.textContent='';
    }
    const notice={close,pageReload,theme:value=>surfaceTheme?.set(value)};
    if (pageOnly) pageReload();
    updateNotice=notice;
    retry.addEventListener('click',async event=>{
      if (!event.isTrusted || retry.disabled || retry.hidden) return;
      retry.disabled=true;
      try {
        const prefs=await message('preferences');
        if (notice!==updateNotice) return;
        if (globalThis.YogiAccountUI && prefs?.account?.state) {
          olderWorker=false;
          hide();
          open(false,prefs);
          return;
        }
        olderWorker=true;
        status.textContent=uiText`아직 이전 버전이 열려 있어요.`;
      } catch { if (notice===updateNotice && !retry.hidden) status.textContent=uiText`현재 페이지를 새로고침한 뒤 요기를 열어 주세요.`; }
      finally { retry.disabled=false; }
    },{signal:events.signal});
    dismiss.addEventListener('click',event=>{if(event.isTrusted)close();},{signal:events.signal});
    window.addEventListener('keydown',event=>{
      if(event.isTrusted && event.key==='Escape'){event.preventDefault();event.stopPropagation();close();}
    },{capture:true,signal:events.signal});
    window.addEventListener('pagehide',hide,{once:true,signal:events.signal});
    document.documentElement.append(host);
    dismiss.focus({preventScroll:true});
  }
  function open(fromLogo = false, verifiedPreferences, userOpened = true) {
    YogiDock.dismiss();
    const host = panelHost();
    const root = panelRoot(host);
    const surfaceTheme=globalThis.YogiTheme?.bind(host);
    surfaceTheme?.set(verifiedPreferences?.theme || lastTheme);
    if (verifiedPreferences?.language) globalThis.YogiI18n?.set(verifiedPreferences.language);
    root.innerHTML = markup;
    globalThis.YogiI18n?.bindMarkup(root);
    document.documentElement.append(host);
    const $ = (sel) => root.querySelector(sel),
      listeners = new AbortController();
    const on = (el, event, func, opts = {}) =>
      el.addEventListener(event, func, { ...opts, signal: listeners.signal });
    // Page shortcuts see the shadow host as the target and can cancel native
    // editing (e.g. Desmos cancels Backspace). Keep text-field events local.
    for (const type of ['keydown', 'keypress', 'keyup', 'beforeinput', 'input',
      'compositionstart', 'compositionupdate', 'compositionend']) {
      on(root, type, e => {
        if (e.target.matches?.('input, textarea')) e.stopPropagation();
      });
    }
    const anchor = $('.anchor'),
      question = $('.question'),
      siteAccess = $('.siteAccess'),
      once = $('.once');
    function resizeQuestion() {
      if (globalThis.CSS?.supports('field-sizing', 'content')) return;
      question.style.height = 'auto';
      if (question.scrollHeight) question.style.height = question.scrollHeight + 'px';
    }
    function setQuestion(value) {
      question.value = value;
      resizeQuestion();
    }
    on(window, 'resize', resizeQuestion);
    $('.pageLocation span').textContent = location.hostname;
    let generation = 0,
      target = null,
      pending = null,
      currentURL = location.href;
    let info = { model: '' },
      lastQuestion = '',
      closed = false;
    let memberState = 'loading', canUseAI = false;
    let attachments, freeExhaustion = null;
    const syncSend = () => { $('.send').disabled = (!canUseAI && !freeExhaustion) || !!attachments?.busy(); };
    attachments = YogiAttachments.bind({button:$('.attachFile'),input:$('.fileInput'),
      list:$('.yogi-file-list'),note:$('.yogi-file-note'),onChange:syncSend});
    const subjectPicker=globalThis.YogiSubjectSelection?.attach({root,host,on,signal:listeners.signal,
      ask:(goal,mode)=>askFromPanel(goal,false,mode),notice:text=>status(text,false)});
    let modelRevision = -1, needsModelRefresh = false;
    let approvalMode = 'ask';
    let approvalReady = false;
    let savedApproval = null, approvalSaving = false, approvalSaveFailed = false;
    const approvalToggle = $('.approvalToggle'), approvalMenu = $('.approvalMenu');
    let dictation;
    let lastCaret = null, writing = null, applying = null, picking = false, pickText = '', pickCell = null;
    let preparedCode = null, fileURL = null;
    let activeField = document.activeElement;
    while (activeField?.shadowRoot?.activeElement) activeField = activeField.shadowRoot.activeElement;
    lastCaret = typing.capture(typing.surface(activeField));
    let scrollController = null, lastPageElement = activeField;
    const indicator = YogiControlIndicator.create(root, stopRequested);
    let control = null;
    let flow = null, routing = null, arrival = null, agent = null, delivery = null;
    let motionDecision = null;
    let retryCount = 0,
      verify = null,
      stopWatchingClick = null,
      pendingControlChange = false,
      routeFrame = 0;
    const cursor = YogiCursor.create({
      root,
      onLost: (el) =>
        queueMicrotask(() => {
          if (target?.anchor === el) lost();
        }),
    });
    cursor.idle(anchor);
    const chat = YogiChatPanel.attach({root,on,focusInput:()=>question.focus({preventScroll:true}),
      getModelRevision:()=>modelRevision,
      read:(type, fields)=>message(type,{...fields,observedURL:location.href,expectedModelRevision:fields.expectedModelRevision ?? modelRevision,
        ...(type==='panelThread' && agent?.id===fields.runId && backgroundAllowed(agent) ? {taskId:agent.id} : {})}),
      pauseWork(){ if (agent) { reset(); status(''); } },
      resetWork(){ dictation?.clear(); clearModelWork(); attachments.clear(); subjectPicker?.clear(); traceAgent([]); setQuestion(''); }
    });
    const panel = $('.panel');
    let quotaDialog = null, shownQuotaKey = null, quotaPanelOpened = userOpened;
    let preserveGuidance = false;
    function showFreeExhaustion(requested = false) {
      const model = freeExhaustion && accountControls.freeExhaustion;
      if (!model) { quotaDialog?.hide(); return false; }
      if (closed || panel.inert || document.hidden || agent || control || delivery && !delivery.terminal) return false;
      if (!requested && (!quotaPanelOpened || preserveGuidance || pending || writing || picking ||
          subjectPicker?.picking || dictation?.listening() || (shownQuotaKey === model.key && !quotaDialog?.open))) return false;
      if (!globalThis.YogiQuotaDialog) return false;
      quotaDialog ??= YogiQuotaDialog.mount(root, {
        signal:listeners.signal, returnFocus:() => question,
        onUpgrade:(_event, displayedModel) => accountControls.checkoutExhausted(displayedModel),
      });
      leaveFirstUse();
      quotaDialog.show(model);
      shownQuotaKey = model.key;
      return true;
    }
    const accountControls=YogiAccountUI.bind($('.accountControls'),{
      send:(type,fields)=>message(type,{...fields,observedURL:location.href}),summary:$('.planSummary'),signal:listeners.signal,
      onChange(value) {
        const previousState=memberState, previousRevision=modelRevision, wasReady=canUseAI;
        memberState=value.account.state;
        freeExhaustion=accountControls.freeExhaustion || null;
        canUseAI=['free','pro'].includes(memberState) && Boolean(value.account.defaultModel) &&
          value.account.usage?.used < value.account.usage?.limit;
        if (canUseAI) shownQuotaKey = null;
        if (previousState!==memberState || wasReady!==canUseAI) {
          if (memberState==='signed_out') { dictation?.clear(); chat.clear(); }
        }
        $('.accountControls').dataset.ready = String(canUseAI);
        syncSend();
        receiveModel(value);
        if (previousState!==memberState || previousRevision!==modelRevision) chat.refresh();
        showFreeExhaustion();
      }});
    $('.send').disabled=true;
    let firstUse = null;
    function leaveFirstUse() {
      firstUse?.finish(false);
      firstUse = null;
    }
    let previousFocus = null, voiceTicket = null;
    const logo = YogiDock.button(root, () => unfold(true));
    logo.dataset.resting = '';
    logo.inert = true;
    logo.setAttribute('aria-controls', panel.id);
    logo.setAttribute('aria-expanded', 'true');
    function measureFold() {
      // Use layout bounds, not the animated bounds, when reversing mid-flight.
      const dx = logo.offsetLeft - panel.offsetLeft, dy = logo.offsetTop - panel.offsetTop;
      const sx = logo.offsetWidth / panel.offsetWidth, sy = logo.offsetHeight / panel.offsetHeight;
      panel.style.setProperty('--fold-transform', `translate(${dx}px,${dy}px) scale(${sx},${sy})`);
    }
    function fold(focusLogo = false) {
      if (panel.inert || closed) return;
      quotaDialog?.hide();
      voice.waitForWake();
      voiceTicket = null;
      previousFocus = panel.contains(root.activeElement) ? root.activeElement : question;
      closeApprovalMenu();
      measureFold();
      panel.inert = true;
      logo.inert = false;
      delete logo.dataset.resting;
      logo.setAttribute('aria-expanded', 'false');
      if (focusLogo) logo.focus({preventScroll:true});
    }
    function unfold(refocus = false) {
      if (refocus) quotaPanelOpened = true;
      if (!panel.inert) {
        if (refocus) showFreeExhaustion();
        return;
      }
      // An answer or a window resize may have changed the panel while it was hidden.
      if (getComputedStyle(panel).visibility === 'hidden') {
        panel.classList.add('initialFold');
        measureFold();
        panel.getBoundingClientRect();
        panel.classList.remove('initialFold');
      }
      panel.inert = false;
      logo.dataset.resting = '';
      logo.inert = true;
      logo.setAttribute('aria-expanded', 'true');
      if (refocus) {
        const field = previousFocus?.isConnected && previousFocus.checkVisibility() ? previousFocus : question;
        field.focus({preventScroll:true});
      }
      showFreeExhaustion();
    }
    on($('.minimize'), 'click', e => { if (e.isTrusted) fold(true); });
    const microphone = YogiVoice.sharedMicrophone({send:message,newId:requestUuid,url:()=>location.href,
      visible:()=>!closed && !document.hidden && host.isConnected});
    const voice = globalThis.YogiVoice.attach({root, on, maxLength:question.maxLength, ask:askFromPanel, microphone,
      openVoicePage:resumeWake=>openVoicePage(null,resumeWake),
      beforeMic() { voiceTicket = null; if (dictation?.listening() || dictation?.awaitingTarget()) dictation.stop(); },
      fold:() => fold(true), unfold, fallback:openVoicePage});
    dictation=globalThis.YogiDictation?.attach({root,on,typing,microphone,safe:YogiPageAgent.dictationField,
      active:()=>!closed && !document.hidden, status:text=>status(text,false), preview, openFallback:openVoicePage,
      canRevise:()=>canUseAI && !needsModelRefresh && modelRevision>=0,
      cancelCommand(){ reset(); flow=arrival=incoming=null; voice.stop(); }, revise:reviseDictation});
    async function reviseDictation(instruction,text) {
      const id=requestUuid(), payload=YogiDictation.revisionRequest(id,instruction,text);
      const {answer}=await message('agentStep',{payload,taskId:id,observedURL:location.href,expectedModelRevision:modelRevision});
      return YogiDictation.replacement(payload,answer);
    }
    async function openVoicePage(dictationMark=null,resumeWake=false) {
      if (closed || !host.isConnected || document.hidden) return;
      const ticket = {requestId:requestUuid(), url:location.href, dictationMark, resumeWake};
      voiceTicket = ticket;
      try {
        await message('openVoicePage',{requestId:ticket.requestId, observedURL:ticket.url,...(dictationMark ? {mode:'dictation'} : {})});
      } catch (error) {
        if (voiceTicket !== ticket) return;
        voiceTicket = null;
        status(error.message || uiText`음성 창을 열지 못했어요. 다시 눌러 주세요.`,false);
      }
    }
    function expectsVoice(id) {
      return !!voiceTicket && !closed && host.isConnected && !panel.inert && voiceTicket.requestId === id && voiceTicket.url === location.href;
    }
    async function receiveVoice(msg) {
      if (!expectsVoice(msg.requestId) || typeof msg.text !== 'string' || !msg.text.trim() ||
          msg.text.length > (voiceTicket.dictationMark ? 6000 : question.maxLength)) return false;
      // Tab activation may be acknowledged before this document receives visibilitychange.
      if (document.hidden) await new Promise(resolve => {
        function finish() { clearTimeout(timer); document.removeEventListener('visibilitychange',finish); resolve(); }
        const timer = setTimeout(finish,800);
        document.addEventListener('visibilitychange',finish);
      });
      if (document.hidden || !expectsVoice(msg.requestId)) return false;
      const {dictationMark,resumeWake}=voiceTicket;
      voiceTicket = null;
      if (dictationMark) return dictation?.acceptVoicePage(dictationMark,msg.text) === true;
      if (resumeWake) voice.resumeWake();
      askFromPanel(msg.text);
      return true;
    }
    let themeUpdated = false;
    function receiveTheme(value) {
      if (!['system','light','dark'].includes(value)) return;
      lastTheme = value;
      surfaceTheme?.set(value);
    }
    let readingUpdated = false, readAloud;
    let showSuggestions = true;
    function clearSuggestions() {
      const box = $('.followups');
      box.hidden = true;
      box.replaceChildren();
    }
    function offerSuggestions(run, result, page) {
      if (result.status==='guidance' && run.lastChoice) subjectPicker?.rememberGuidance(page.resolve(run.lastChoice.id)?.element);
      if (!showSuggestions || !globalThis.YogiFollowups || !subjectPicker ||
          !['guidance','done','answer'].includes(result.status) || document.hidden) return;
      const box = $('.followups');
      let rows = run.observedChoices || [], previous = run.lastChoice;
      if (!rows.length && run.subject) {
        const [selected] = run.subject.read();
        const section = selected?.element.closest('article,section,nav,li,tr,main,[role=region]');
        if (!section) return;
        previous = selected;
        rows = [];
        for (const el of Array.from(section.querySelectorAll('a[href],button,summary,[role=tab]')).slice(0,36)) {
          const info = YogiPageAgent.describeSubject(el);
          if (info) rows.push({...info,element:el});
        }
      }
      const choices = YogiFollowups.choose(rows,run.goal,result.evidence || result.message,previous);
      const url = location.href;
      for (const row of choices) {
        const el = row.element || page.resolve(row.id)?.element;
        if (!el || YogiPageAgent.describeSubject(el)?.name !== row.name) continue;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'secondary';
        button.textContent = uiText`${row.name} 알아보기`;
        button.addEventListener('click',event => {
          if (!event.isTrusted) return;
          clearSuggestions();
          if (url !== location.href || YogiPageAgent.describeSubject(el)?.name !== row.name || !subjectPicker.selectElement(el)) {
            status(uiText`항목이 바뀌었어요. 궁금한 부분을 다시 선택해 주세요.`,false);
            return;
          }
          subjectPicker.startAction('explain');
        },{once:true});
        box.append(button);
        if (box.children.length === 2) break;
      }
      box.hidden = !box.children.length;
    }
    function receiveReading(value) {
      if (typeof value.showSuggestions === 'boolean') {
        showSuggestions = value.showSuggestions;
        if (!showSuggestions) clearSuggestions();
      }
      host.style.setProperty('--yj-guide-size', value.guideTextSize === 22 ? '22px' : '18px');
      voice.setVoice(value.narrationVoice || '');
      voice.setRate([0.8, 1, 1.15].includes(value.speechRate) ? value.speechRate : 1);
      if (typeof value.readAloud === 'boolean' && value.readAloud !== readAloud) {
        readAloud = value.readAloud;
        voice.setSound(readAloud);
      }
    }
    function askFromPanel(text, fromComposer = false, subjectMode) {
      if (closed || document.hidden) return;
      if (dictation?.intercept(text)) { setQuestion(''); return; }
      setQuestion(text);
      if (attachments.busy()) { status(uiText`첨부 파일을 읽고 있어요. 잠시 뒤 보내 주세요.`,false); return; }
      const files = attachments.files();
      if (files.length && !fromComposer) {
        status(uiText`첨부 파일과 질문을 함께 보내려면 보내기를 눌러 주세요.`,false);
        return;
      }
      const goal = text.trim() || (files.length ? uiText`첨부한 파일의 내용을 요약해 줘.` : '');
      voice.question(goal);
      const selected=subjectPicker?.reference(subjectMode,goal);
      if (selected && !(selected.excerpt || selected.read)().length) {
        status(uiText`지금 그 항목이 보이지 않아요. 다시 나타나면 누르거나 원하는 항목을 새로 선택해 주세요.`,false); return;
      }
      if (selected?.mode==='act' && selected.read().filter(row=>row.control).length!==1) {
        status(uiText`대신 누를 버튼 하나를 선택하거나 원하는 작업을 적어 주세요.`,false); return;
      }
      if (submit(goal, false, null, null, false, files, selected)) {
        setQuestion('');
        attachments.clear();
      }
    }
    let lastGuide = '';
    function narrate(text) {
      lastGuide = text;
      $('.voiceRepeat').hidden = !text;
      if (!document.hidden) voice.say(text);
    }
    on($('.voiceRepeat'), 'click', e => { if (e.isTrusted && lastGuide) voice.repeat(lastGuide); });
    function stopRequested() {
      reset();
      flow = arrival = incoming = null;
      voice.stop();
      status(uiText`멈췄어요. 다른 부탁을 말씀하거나 적어 주세요.`);
    }
    on($('.stopTask'), 'click', e => {
      if (e.isTrusted && (agent || delivery && !delivery.terminal)) stopRequested();
    });
    function status(text, readAloud = true) {
      $('.status').textContent = text || '';
      $('.status').hidden = !text;
      if (readAloud && text && !text.includes('…')) narrate(text);
    }
    function clearModelWork() {
      reset();
      flow = arrival = incoming = null;
      lastQuestion = '';
      status('');
    }
    function receiveModel(value, startingQuestion = false) {
      const next = value?.info;
      if (closed || !next?.mode || !Number.isSafeInteger(value.modelRevision) || value.modelRevision < 0) return;
      const revision = value.modelRevision;
      if (revision < modelRevision) return;
      const changed = modelRevision >= 0 && (revision > modelRevision ||
        next.model !== info.model);
      if (changed && !startingQuestion) clearModelWork();
      modelRevision = revision;
      needsModelRefresh = false;
      info = next;
    }
    function staleModel() {
      clearModelWork();
      needsModelRefresh = true;
      status(uiText`이용 상태가 바뀌었어요. 질문을 다시 보내 주세요.`);
    }
    function approvalNote(text = '') {
      $('.approvalNotice').textContent = text;
      $('.approvalNotice').hidden = !text;
    }
    function approvalLabel(mode) { return globalThis.YogiI18n?.text(approvalModes[mode][0]) || approvalModes[mode][0]; }
    function setApproval(mode, ready) {
      approvalMode = mode;
      approvalReady = ready;
      const label = approvalLabel(mode);
      $('.approvalLabel').textContent = label;
      approvalToggle.setAttribute('aria-label', uiText`승인 방식: ${label}`);
      approvalToggle.dataset.ready = String(ready);
      for (const item of approvalMenu.children)
        item.setAttribute('aria-checked', String(item.dataset.approvalMode === mode));
    }
    function cancelApprovalWork() {
      const active = !!(agent || control || flow || pending || target || writing || picking || delivery && !delivery.terminal);
      reset();
      flow = incoming = arrival = null;
      if (active) status(uiText`승인 방식이 바뀌었어요. 계속하려면 질문을 다시 보내 주세요.`);
    }
    function receiveApproval(value) {
      if (closed || !Object.hasOwn(approvalModes, value?.approvalMode)) return false;
      const revision = Number.isSafeInteger(value.approvalRevision) ? value.approvalRevision : 0;
      if (savedApproval && revision < savedApproval.revision) return true;
      const changed = savedApproval && (savedApproval.revision !== revision || savedApproval.mode !== value.approvalMode);
      savedApproval = { mode: value.approvalMode, revision };
      if (!approvalSaving && !approvalSaveFailed) {
        if (approvalReady && changed) cancelApprovalWork();
        setApproval(savedApproval.mode, true);
        approvalNote();
      }
      return true;
    }
    function closeApprovalMenu(refocus = false) {
      if (approvalMenu.hidden) return;
      approvalMenu.hidden = true;
      approvalToggle.setAttribute('aria-expanded', 'false');
      if (refocus) approvalToggle.focus({ preventScroll: true });
    }
    function openApprovalMenu() {
      if (approvalSaving) return;
      approvalMenu.hidden = false;
      approvalToggle.setAttribute('aria-expanded', 'true');
      approvalMenu.querySelector('[aria-checked="true"]').focus();
    }
    async function selectApproval(mode) {
      closeApprovalMenu(true);
      if (approvalSaving || (approvalReady && mode === approvalMode)) return;
      approvalSaving = true;
      approvalSaveFailed = false;
      cancelApprovalWork();
      // Keep an existing or requested guide-only restriction while a write is unconfirmed.
      setApproval(approvalMode === 'guide' || mode === 'guide' ? 'guide' : 'ask', false);
      approvalToggle.setAttribute('aria-busy', 'true');
      approvalNote(uiText`승인 방식을 저장하고 있어요…`);
      try {
        const saved = await message('setApprovalMode', { approvalMode: mode });
        if (closed) return;
        if (!receiveApproval(saved)) throw Error();
        if (approvalMode !== savedApproval.mode && (agent || flow || control || pending || target || writing || picking))
          cancelApprovalWork();
        setApproval(savedApproval.mode, true);
        approvalNote();
      } catch {
        if (closed) return;
        approvalSaveFailed = true;
        approvalNote(uiText`저장하지 못했어요. 이 탭은 ‘${approvalLabel(approvalMode)}’으로 진행해요. 다시 선택해 주세요.`);
      } finally {
        approvalSaving = false;
        approvalToggle.removeAttribute('aria-busy');
      }
    }
    function setColor(color) {
      cursor.color(color);
      YogiDock.color(logo, color);
      indicator.color(color);
      $('.panel').style.setProperty('--cursor', color);
    }
    const colors=YogiCursor.colorSelection({render:color=>{ if (!closed) setColor(color); }});
    function clearVerify() {
      stopWatchingClick?.();
      stopWatchingClick = null;
      pendingControlChange = false;
      verify?.disconnect();
      verify = null;
    }
    function releaseRoute() {
      const old = routing;
      routing = null;
      if (old) void message('routeCancel', { requestId: old.id }).catch(() => {});
    }
    function showAgentPhase(run, phase) {
      if (run && agent === run && !run.controller.signal.aborted && approvalReady && (approvalMode !== 'guide' || run.subject?.mode==='act') && !document.hidden)
        indicator.phase(phase);
    }
    function stopControl() {
      if (!control) return;
      const op = control;
      control = null;
      op.controller.abort();
      indicator.hide();
    }
    function automaticMode() {
      return approvalReady && (approvalMode === 'auto' || approvalMode === 'browser');
    }
    function backgroundAllowed(run) {
      return !!run && run.backgroundAuthorized && agent === run && !closed && !run.controller.signal.aborted &&
        automaticMode() && modelRevision === run.revision && savedApproval.revision === run.approvalRevision;
    }
    function beginControl(kind, controller = new AbortController(), run = null) {
      stopControl();
      control = { kind, controller, run, url: location.href, ready: false };
      if (!document.hidden) indicator.show(kind);
      return control;
    }
    function finishControl(op, succeeded) {
      if (!op || control !== op) return;
      control = null;
      if (agent && !document.hidden) showAgentPhase(agent,'checking');
      else if (succeeded && !document.hidden) indicator.done(op.kind);
      else indicator.hide();
    }
    // A click or text insertion can finish before Chrome paints. Give the
    // notice a short head start during which the user can take over.
    function prepareControl(op) {
      const signal = op.controller.signal;
      return new Promise((resolve) => {
        const finish = () => {
          clearTimeout(timer);
          signal.removeEventListener('abort', finish);
          document.removeEventListener('visibilitychange', visibility);
          op.ready = !signal.aborted && control === op && !closed && op.url === location.href &&
            (!document.hidden || backgroundAllowed(op.run));
          resolve(op.ready);
        };
        const visibility = () => { if (document.hidden) finish(); };
        const timer = setTimeout(finish, 450);
        document.addEventListener('visibilitychange', visibility);
        signal.addEventListener('abort', finish, { once: true });
        if (signal.aborted || document.hidden) finish();
      });
    }
    function invalidate(handoffRunId) {
      clearSuggestions();
      $('.taskPlan').hidden = true;
      voiceTicket = null;
      const continuing = !!handoffRunId && (agent?.id===handoffRunId || delivery?.runId===handoffRunId);
      stopAgent(continuing);
      if (continuing) clearDelivery();
      lastGuide = '';
      $('.voiceRepeat').hidden = true;
      preparedCode = null;
      if (fileURL) URL.revokeObjectURL(fileURL);
      fileURL = null;
      $('.result').hidden = true;
      $('.download').removeAttribute('href');
      $('.download').hidden = true;
      $('.resultCode').hidden = true;
      $('.resultCode').value = '';
      $('.resultItems').replaceChildren();
      motionDecision?.(false);
      $('.tabChoices').replaceChildren();
      $('.tabChoices').hidden = true;
      stopControl();
      indicator.hide();
      scrollController?.abort();
      scrollController = null;
      releaseRoute();
      if (pending)
        void message('cancel', { id: pending.payload.candidates[0].id }).catch(() => {});
      generation++;
      pending = null;
      target = null;
      clearVerify();
      picking = false;
      $('.panel').classList.remove('away', 'picking');
      pickCell = null;
      applying = null;
      pickText = '';
      writing = null;
      $('.writer').hidden = true;
      $('.draft').value = '';
      once.hidden = true;
      once.disabled = false;
      $('.retry').hidden = true;
    }
    function reset(handoffRunId) {
      preserveGuidance = false;
      dictation?.stop();
      invalidate(handoffRunId);
      cursor.idle(anchor);
    }
    function fail(error) {
      once.hidden = true;
      status(error.message || uiText`다시 시도해 주세요.`);
      $('.retry').hidden = false;
    }
    function permitMotion(label, manualInstruction) {
      if (closed || document.hidden) return false;
      if (approvalMode === 'guide') {
        status(manualInstruction);
        return false;
      }
      if (automaticActions()) return true;
      status(uiText`${label} · 진행할까요?`);
      $('.motionApproval').hidden = false;
      return new Promise(resolve => {
        motionDecision = granted => {
          motionDecision = null;
          $('.motionApproval').hidden = true;
          resolve(granted && !closed && !document.hidden && approvalMode !== 'guide');
        };
      });
    }
    function automaticActions() {
      return approvalReady && !panel.inert && (approvalMode === 'auto' || approvalMode === 'browser') && !flow?.interrupted;
    }
    on($('.allowMove'), 'click', e => { if (e.isTrusted) motionDecision?.(true); });
    on($('.skipMove'), 'click', e => {
      if (e.isTrusted && motionDecision) { reset(); flow = null; status(uiText`요청을 취소했어요.`); }
    });
    function lost() {
      if (closed || !target || pendingControlChange) return;
      if (flow && lastQuestion && retryCount++ === 0) {
        void askGeneral();
        return;
      }
      reset();
      status(uiText`가리키던 항목이 화면에서 사라졌어요.`);
    }
    function changed() {
      if (flow?.next) {
        if (closed || document.hidden || flow.interrupted || flow.modelRevision !== modelRevision) return;
        const next = flow.next;
        const localOnly = flow.keepHere || !requestsDestination(next);
        submit(next, localOnly);
      } else {
        invalidate();
        cursor.idle(anchor);
        status(uiText`화면이 바뀌었어요. 다음 질문을 입력해 주세요.`);
      }
    }
    function watchClick(el) {
      const pageRoot = el.getRootNode();
      const controlled = el.matches('summary')
        ? el.parentElement
        : pageRoot.getElementById(el.getAttribute('aria-controls'));
      const next = flow?.next;
      const opening = next && /(?:열어줘|펼쳐줘)$/.test(flow.first);
      const folding = next && /접어줘$/.test(flow.first);
      const nextWrite = next && !requestsDestination(next) && typing.intents.test(next);
      const hint = nextWrite ? compact(typing.literalRequest?.(next)?.instruction || outsideQuotes(next)) : '';
      const expectsSearch = /검색(?:창|칸|란)|search(?:field|box)/iu.test(hint);
      const expanded = () => controlled?.matches('details') ? controlled.open :
        el.hasAttribute('aria-expanded') ? el.getAttribute('aria-expanded') === 'true' : null;
      function hasNextField() {
        if (!nextWrite) return false;
        return typing.candidates().some(({element}) => {
          const name = compact(typing.name(element));
          return (name.length > 1 && hint.includes(name)) || (expectsSearch &&
            (element.matches('input[type=search],[role=searchbox]') || /검색|search/iu.test(name)));
        });
      }
      if (opening || folding) {
        target.stepAlreadyDone = () => {
          if (!el.isConnected || !controlled?.isConnected || expanded() !== !!opening) return false;
          return controlled.matches('details') || controlled.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) === !!opening;
        };
      }
      const readState = () => {
        if (next) {
          if (!el.isConnected || controlled && !controlled.isConnected) return null;
          return JSON.stringify([expanded(), el.getAttribute('aria-selected'), el.getAttribute('aria-checked'),
            el.getAttribute('aria-pressed'), controlled?.checkVisibility({ checkOpacity:true, checkVisibilityCSS:true })]);
        }
        if (!controlled) {
          if (!el.isConnected) return 'removed';
          return JSON.stringify([elements.label(el), el.getAttribute('aria-expanded'),
            el.getAttribute('aria-selected'), el.getAttribute('aria-pressed'), el.getAttribute('aria-checked')]);
        }
        if (!controlled.isConnected) return 'removed';
        const r = controlled.getBoundingClientRect();
        return JSON.stringify([
          controlled.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }),
          Math.round(r.width),
          Math.round(r.height),
          controlled.innerText,
          controlled.matches('details') && controlled.open,
        ]);
      };
      function observeClick(event) {
        if (target?.el !== el || (!event.isTrusted && !target.clickRequested)) return;
        const before = readState();
        const hadNextField = hasNextField();
        const confirm = () => {
          if (target?.el !== el || document.hidden) return;
          const after = readState();
          if (after === null || before === null) return;
          const open = expanded();
          if ((opening && open === false) || (folding && open === true)) return;
          if ((opening || folding) && controlled && !controlled.matches('details') &&
              controlled.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) !== !!opening) return;
          const hasField = nextWrite && hasNextField();
          if (expectsSearch && !hasField) return;
          if (after !== before || (!hadNextField && hasField)) changed();
        };
        once.hidden = true;
        once.disabled = true;
        status(uiText`화면이 바뀌는지 확인하고 있어요.`);
        verify?.disconnect();
        verify = new MutationObserver(confirm);
        verify.observe(pageRoot, {
          subtree: true,
          childList: true,
          characterData: true,
          attributes: true,
          attributeFilter: ['open', 'aria-expanded', 'aria-selected', 'aria-pressed', 'aria-checked', 'aria-label', 'hidden', 'style', 'class'],
        });
        requestAnimationFrame(confirm);
      }
      el.addEventListener('click', observeClick, true);
      stopWatchingClick = () => el.removeEventListener('click', observeClick, true);
    }
    function watchNewControls(candidate, data, previous) {
      const surface = candidate.anchor;
      const oldElements = new Set(previous.map(c => c.element));
      const signature = c => c.role + '\n' + c.name;
      const oldNames = new Set(previous.map(signature));
      const events = data.action === 'input' ? ['input', 'keyup', 'compositionend'] : ['pointerdown', 'click', 'keyup'];
      let debounce, expiry, observer, lastEdit = 0;
      function inspect() {
        debounce = null;
        if (!pendingControlChange || target?.el !== candidate.element) return;
        const controls = elements.collect(flow.first, host);
        const controlsWithChanges = controls.map(c => ({
          ...c, appeared: !oldElements.has(c.element) && !oldNames.has(signature(c)),
        }));
        if (!controlsWithChanges.some(c => c.appeared)) return;
        const action = data.action === 'input' ? uiText`입력` : uiText`클릭`;
        const prompt = uiText`${flow.first}
사용자가 안내한 위치에서 ${action}한 뒤 화면이 바뀌었습니다. 방금 나타난 후보는 이름 뒤에 표시했습니다. 원래 목표에 다음 행동이 필요하면 지금 할 행동 하나만 안내하고, 끝났으면 targetId를 비우세요.`;
        invalidate();
        cursor.idle(anchor);
        void askModel(prompt, controlsWithChanges, {followUp: true});
      }
      function schedule() {
        if (!debounce) debounce = setTimeout(inspect, Math.max(90, lastEdit + 700 - performance.now()));
      }
      function interact(e) {
        if (!e.isTrusted || e.isComposing || (e.type === 'keyup' && e.key.length !== 1 && !['Enter','Backspace','Delete'].includes(e.key))) return;
        lastEdit = data.action === 'input' ? performance.now() : 0;
        clearTimeout(debounce);
        debounce = null;
        if (!pendingControlChange) {
          pendingControlChange = true;
          observer = new MutationObserver(schedule);
          observer.observe(surface.getRootNode(), {subtree:true, childList:true, attributes:true, attributeFilter:['hidden','role','aria-hidden','aria-label']});
        }
        schedule();
        clearTimeout(expiry);
        expiry = setTimeout(() => {
          observer.disconnect();
          pendingControlChange = false;
          if (target?.el === candidate.element && !surface.getClientRects().length) lost();
        }, 4500);
      }
      for (const event of events) surface.addEventListener(event, interact, true);
      stopWatchingClick = () => {
        for (const event of events) surface.removeEventListener(event, interact, true);
        observer?.disconnect();
        clearTimeout(expiry);
        clearTimeout(debounce);
      };
    }
    function show(candidate, data, previous) {
      const el = candidate.element;
      target = { el, anchor: candidate.anchor, data, name: candidate.name };
      if (data.action === 'click' && (elements.safeButton(el) || flow?.next)) watchClick(el);
      else if (flow?.next && ['input', 'drag'].includes(data.action)) {
        const value = () => el.getAttribute('aria-valuenow') ?? (typeof el.value === 'string' ? el.value : null);
        const before = value();
        const afterEdit = e => { if (e.isTrusted && target?.el === el && before !== null && value() !== before) changed(); };
        el.addEventListener('change', afterEdit);
        stopWatchingClick = () => el.removeEventListener('change', afterEdit);
      }
      if (!stopWatchingClick && ['click', 'input'].includes(data.action))
        watchNewControls(candidate, data, previous);
      cursor.guide(candidate.anchor, {
        text: data.guide,
        reason: data.reason,
        onArrive: () => {
          if (target?.el !== el) return;
          if (target.stepAlreadyDone?.()) { changed(); return; }
          narrate([data.guide, data.reason].filter(Boolean).join(' '));
          const canClick = data.action === 'click' && elements.safeButton(el) && approvalMode !== 'guide';
          once.hidden = !canClick;
          if (canClick && automaticActions() && requestsClick(flow?.first || '')) {
            void clickTarget();
          } else if (canClick && approvalMode === 'ask' && requestsClick(flow?.first || '')) {
            once.textContent = uiText`이번 클릭 허용`;
          } else once.textContent = uiText`한 번 보여줘`;
        },
      });
    }
    function validCandidate(c) {
      return c && elements.anchor(c.element) === c.anchor &&
        elements.label(c.element) === c.name && elements.role(c.element) === c.role;
    }
    function snapshot(el) {
      return lastCaret?.el === el && typing.current(lastCaret) ? lastCaret : typing.capture(el);
    }
    function labelPosition(mark) {
      const replacing = mark.end > mark.start || (mark.range && !mark.range.collapsed);
      $('.writeLabel').textContent = mark.name + (replacing ? uiText` · 선택한 글 바꾸기` : uiText` · 입력할 내용`);
    }
    function preview(mark, text, automatic = false, code = null) {
      if (!typing.current(mark)) throw Error(uiText`입력칸이 바뀌었어요. 현재 화면에서 다시 요청해 주세요.`);
      preparedCode = code;
      $('.retarget').hidden=!!dictation?.owns(mark);
      $('.generate').hidden=!!dictation?.owns(mark);
      writing = mark;
      $('.writer').hidden = false;
      labelPosition(mark);
      $('.draft').value = text;
      $('.writeApply').disabled = !text || !mark.field;
      $('.writeApply').hidden = approvalMode === 'guide';
      const canAutoWrite = automatic && automaticActions() && !!mark.field && !!text &&
        (code ? !code.requiresConfirmation : (approvalMode === 'browser' || (mark.el.matches('input, textarea') && mark.before === '')));
      const inGuide = approvalMode === 'guide';
      const panel = $('.panel');
      panel.classList.remove('picking', 'away');
      const box = panel.getBoundingClientRect(), field = mark.el.getBoundingClientRect();
      if (box.left < field.right && box.right > field.left && box.top < field.bottom && box.bottom > field.top)
        panel.classList.add('away');
      const guard = generation;
      cursor.guide(mark.el, {
        text:inGuide ? uiText`이곳에 입력하세요.` : uiText`이곳에 입력할게요.`,
        reason:inGuide ? uiText`필요한 내용을 초안에서 복사해 직접 넣을 수 있어요.` :
          canAutoWrite ? uiText`요청한 내용을 이 위치에 입력해요.` : uiText`내용을 확인하고 ‘여기에 입력’을 누르세요.`,
        onArrive:() => {
          if (canAutoWrite && writing === mark && guard === generation && !flow?.interrupted &&
              $('.draft').value === text && automaticActions()) void applyWriting();
        }
      });
      status(mark.field ? '' : uiText`코드 셀 본문에서 입력할 위치를 한 번 클릭해 주세요.`);
    }
    function pick(text) {
      reset();
      flow = null;
      picking = true;
      $('.panel').classList.add('picking');
      pickText = text;
      status(uiText`원하는 입력칸이나 코드 셀 안에서 글을 넣을 위치를 클릭하세요.`);
    }
    async function useAnswer(reply, req) {
      if (req.generation !== generation || location.href !== req.url) return;
      const c = req.map.get(reply?.targetId);
      if (!c) throw Object.assign(Error(uiText`답변의 대상 ID가 이번 후보와 달라요.`), { code: 'target_mismatch' });
      if (req.task) {
        const result = tasks.read(reply.text);
        await applyTask(req, c, result);
        if (req.generation === generation) pending = null;
        return;
      }
      if (req.payload.draft) {
        if (!typing.current(c.mark)) {
          await recoverMismatch(req);
          return;
        }
        pending = null;
        preview(c.mark, reply.text, req.previousDraft === null && certainField(req.payload.question, [...req.map.values()]) === c);
        return;
      }
      if (c.browserTab) {
        if (!['focus', 'click'].includes(reply.action) || !routing || req.route !== routing)
          throw Error(uiText`이번 질문에서 선택한 탭을 다시 확인해 주세요.`);
        await moveTo(c, routing);
        return;
      }
      if (!validCandidate(c)) {
        await recoverMismatch(req);
        return;
      }
      pending = null;
      status('');
      $('.retry').hidden = true;
      releaseRoute();
      if (flow) flow.scan = null;
      show(c, reply, Array.from(req.map.values()).filter(item => item.element));
    }
    async function askModel(q, list, { route = null, retryTabs = false, draft = false, task = null, previousDraft = null, correcting = false, followUp = false, scrollSearch = false, taskId } = {}) {
      const expectedModelRevision = flow?.modelRevision ?? modelRevision;
      if (needsModelRefresh || expectedModelRevision < 0 || expectedModelRevision !== modelRevision) {
        status(uiText`요기 연결을 확인하지 못했어요. 질문을 다시 보내 주세요.`);
        return;
      }
      // Decimal digits are easier for text models to copy. Every snapshot has
      // its own random prefix, including a fresh reference to each browser tab.
      const [nonce] = crypto.getRandomValues(new BigUint64Array(1));
      const id = nonce.toString().padStart(20, '0');
      const map = new Map();
      for (const [i, c] of list.entries()) map.set(id + '_' + i, c);
      const payload = {
        observationId: requestUuid(),
        draft,
        question: q,
        candidates: Array.from(map, ([id, c]) => ({
          id, name: c.appeared ? uiText`${c.name} (방금 나타남)` : c.name, role: c.role,
        })),
      };
      const req = { payload, map, generation, expectedModelRevision, url: location.href, route, retryTabs, task, previousDraft, correcting, followUp, scrollSearch,
        taskId:taskId ?? (agent?.goal === q ? agent.id : payload.observationId) };
      pending = req;
      status(
        correcting ? uiText`현재 화면에서 대상을 다시 확인하고 있어요…` : (task ? uiText`${tasks.definitions[task].name}에 넣을 내용을 준비하고 있어요…` : draft ? uiText`입력할 내용을 작성하고 있어요…` : uiText`다음 행동을 고르고 있어요…`),
      );
      try {
        const result = await message('ask', {taskId:req.taskId,payload,observedURL:req.url,expectedModelRevision});
        if (closed || pending !== req || req.generation !== generation || req.url !== location.href) return;
        await useAnswer(result.answer, req);
      } catch (e) {
        if (!closed && req.generation === generation) await answerError(e, req);
      }
    }
    async function moveTo(tab, ticket) {
      if (routing !== ticket || ticket.switching || ticket.url !== location.href) return;
      const duplicate = !ticket.picked && ticket.tabs?.some((other) => other.id !== tab.id && compact(other.name) === compact(tab.name));
      if (duplicate && !(tab.previous && asksForPrevious(flow.first))) {
        releaseRoute();
        pending = null;
        fail(Error(uiText`이름이 같은 참여 탭이 여러 개예요. 원하는 탭을 직접 열고 거기서 질문해 주세요.`));
        return;
      }
      if (Number.isInteger(tab.linkIndex)) {
        const link = ticket.links[tab.linkIndex];
        if (!link?.element.isConnected || link.element.href !== link.url || elements.label(link.element) !== link.name ||
            !elements.visible(link.element) || link.element.hasAttribute('download')) {
          releaseRoute();
          status(uiText`링크가 바뀌었어요. 현재 화면에서 다시 질문해 주세요.`);
          return;
        }
      }
      if (ticket.approved !== tab.id) {
        const allowed = await permitMotion(uiText`탭 이동 · ${tab.name}`, uiText`${tab.name} 탭을 직접 열어 주세요.`);
        if (!allowed || routing !== ticket || ticket.url !== location.href || document.hidden) return;
        ticket.approved = tab.id;
      }
      ticket.switching = true;
      pending = null;
      status(uiText`${tab.name} · 이동하고 있어요.`);
      try {
        ticket.choice = tab;
        const result = await message('routeSwitch', { requestId: ticket.id, id: tab.id, question: ticket.question });
        if (routing === ticket && result?.permissionPending) {
          ticket.switching = false;
          status(uiText`Chrome에서 이 사이트 접근을 허용하면 요청을 이어가요.`);
        } else if (routing === ticket && result?.reselect) {
          ticket.switching = false;
          ticket.approved = null;
          ticket.choice = null;
          if (result.tabs?.length) {
            ticket.tabs = result.tabs;
            presentChoices(uiText`어느 탭에서 할까요?`, ticket.tabs, choice => {
              if (routing === ticket) { ticket.picked = true; void moveTo(choice, ticket); }
            });
          } else await withTabs(elements.collect(flow.first, host), 'explicit');
        }
      } catch (err) {
        if (routing === ticket) {
          releaseRoute();
          fail(err);
        }
      } finally {
        if (control?.ticket === ticket) finishControl(control, false);
      }
    }
    function offerTabs(text) {
      releaseRoute();
      pending = null;
      status(uiText`${text} 이동할 탭의 이름이나 사이트 주소를 질문에 넣어 주세요.`);
      $('.retry').hidden = false;
    }
    function localQuestion() {
      return flow?.arrivedHere
        ? uiText`이미 요청한 탭으로 이동했어요. 현재 페이지에서 남은 행동 한 가지만 안내해 주세요.
${flow.first}`
        : flow.first;
    }
    function linksToOpen(q) {
      if (!/(?:새(?:로운)?\s*탭|new tab)/iu.test(q) || typing.intents.test(q)) return [];
      return elements.collect(q, host).filter(c => c.role === 'link' && c.element instanceof HTMLAnchorElement &&
        !c.element.hasAttribute('download') && YogiDestinations.webURL(c.element.href) &&
        !/(?:로그아웃|탈퇴|결제|삭제|sign out|log out|checkout|delete)/iu.test(c.name)).slice(0, 24);
    }
    async function withTabs(list, why) {
      const ticket = { id: requestUuid(), question: flow?.destinationQuestion || lastQuestion, url: location.href, generation };
      releaseRoute();
      routing = ticket;
      ticket.links = linksToOpen(flow.first).map(c => ({element:c.element, name:c.name, url:c.element.href}));
      try {
        const result = await message('routeOptions', { requestId: ticket.id, question: ticket.question, explicit:why === 'explicit', guideOnly:approvalMode === 'guide', links:ticket.links.map(({name,url}) => ({name,url})) });
        if (closed || routing !== ticket || ticket.url !== location.href) return;
        if (result?.permissionPending) {
          status(uiText`Chrome에서 열린 탭 확인을 허용하면 요청을 이어가요.`);
          return;
        }
        const tabs = (result?.tabs || []).slice(0, 80).map((tab) => ({ ...tab, browserTab: true, role: 'browser tab' }));
        ticket.tabs = tabs;
        if (result?.ambiguous && tabs.length) {
          presentChoices(uiText`어느 탭에서 할까요?`, tabs, tab => {
            if (routing === ticket) { ticket.picked = true; void moveTo(tab, ticket); }
          });
          return;
        }
        if (!tabs.length) {
          releaseRoute();
          offerTabs(why === 'explicit' ? uiText`현재 함께 안내할 다른 탭이 없어요.` : uiText`현재 화면에서 맞는 대상을 찾지 못했어요.`);
          return;
        }
        // A named destination can be resolved locally without disclosing tab labels to a provider.
        const direct = tabs.find(t => t.preferred) || namedTab(flow.first, tabs);
        if (direct) {
          await moveTo(direct, ticket);
          return;
        }
        if (onlySwitch(flow.first)) {
          if (tabs.length === 1 && /다른\s*탭|\b(?:other|another) tab\b/iu.test(flow.first)) {
            await moveTo(tabs[0], ticket);
          } else {
            presentChoices(uiText`어느 탭으로 이동할까요?`, tabs, tab => {
              if (routing === ticket) { ticket.picked = true; void moveTo(tab, ticket); }
            });
          }
          return;
        }
        const local = why === 'explicit' && (explicitBrowserChange(flow.first) || tabs.some(t => Number.isInteger(t.linkIndex))) ? [] : list.slice(0, 80 - tabs.length);
        await askModel(localQuestion(), [...local, ...tabs], { route: ticket });
      } catch (err) {
        if (!closed && routing === ticket && ticket.url === location.href) {
          releaseRoute();
          if (why === 'explicit' || why === 'noMatch' || !list.length) fail(err);
          else await askModel(localQuestion(), list);
        }
      }
    }
    function freshFields() {
      return typing.candidates(lastCaret?.el).map((c) => ({ ...c, mark: snapshot(c.element) })).filter((c) => c.mark);
    }
    function offerFile(blob, title, ext, label) {
      if (fileURL) URL.revokeObjectURL(fileURL);
      fileURL = URL.createObjectURL(blob);
      const a = $('.download');
      a.href = fileURL;
      a.download = tasks.filename(title, ext);
      a.textContent = label;
      a.hidden = false;
    }
    function pointAtExpression(progress, signal) {
      return new Promise((resolve, reject) => {
        function finish(error) {
          clearTimeout(deadline);
          signal.removeEventListener('abort', cancelled);
          if (error) reject(error);
          else resolve();
        }
        const cancelled = () => finish(new Error(uiText`그래프 작성을 중지했어요.`));
        const deadline = setTimeout(() => finish(new Error(uiText`수식칸의 위치를 다시 확인해 주세요.`)), 4000);
        if (signal.aborted) { cancelled(); return; }
        signal.addEventListener('abort', cancelled, {once:true});
        cursor.guide(progress.element, {text:progress.expression, reason:uiText`이 칸에 수식을 입력해요.`, onArrive:() => finish()});
      });
    }
    async function startTask(kind) {
      const questionText = flow.first;
      const count = kind === 'slides' && tasks.slideCount(questionText);
      if (count !== null && kind === 'slides' && (count < 1 || count > 12)) {
        status(uiText`한 번에 만들 슬라이드 수를 1~12장으로 정해 주세요.`);
        return;
      }
      const ask = candidate => askModel(tasks.prompt(kind, questionText), [candidate], {draft:true, task:kind});
      const output = {element:$('.result'), name:tasks.definitions[kind].name, role:'document'};
      if (kind === 'code') {
        const {choices, selected} = codeTask.targets({preferred:lastCaret});
        if (selected) await ask(selected);
        else if (choices.length) presentChoices(uiText`프로그램을 작성할 편집기를 골라 주세요.`, choices, c => void ask(c));
        else await ask(output);
      } else if (kind === 'graph') {
        if (!graphTask.isSupported()) {
          if (flow.localOnly) { status(uiText`그래프를 추가할 Desmos 계산기 탭에서 요기를 열어 주세요.`); return; }
          flow.destinationQuestion = uiText`Desmos에서 ${lastQuestion}`;
          await withTabs([], 'explicit');
          return;
        }
        const element = graphTask.anchor();
        if (!element) { status(uiText`Desmos의 수식 목록을 열고 다시 요청해 주세요.`); return; }
        await ask({element, name:uiText`현재 Desmos 계산기의 수식 목록`, role:'textbox'});
      } else await ask(output);
    }
    async function applyTask(req, candidate, result) {
      if (document.hidden || !candidate.element?.isConnected || req.generation !== generation ||
          req.url !== location.href || req.expectedModelRevision !== modelRevision)
        throw Error(uiText`작성할 화면이 바뀌었어요. 현재 탭에서 다시 요청해 주세요.`);
      const panel = $('.result');
      const title = $('.resultTitle');
      title.textContent = result.title;
      $('.resultItems').replaceChildren();
      if (req.task === 'slides') {
        const expected = tasks.slideCount(flow.first);
        if (!Array.isArray(result.slides) || result.slides.length > 12 || (expected && result.slides.length !== expected))
          throw Error(uiText`모델이 만든 슬라이드 장수가 요청과 달라요. 다시 시도해 주세요.`);
        const file = slidesTask.create(result);
        for (const slide of result.slides) {
          const item = document.createElement('li');
          item.textContent = slide.title;
          $('.resultItems').append(item);
        }
        offerFile(file, result.title, 'pptx', uiText`PowerPoint 파일 받기`);
        panel.hidden = false;
        status(uiText`${result.slides.length}장의 편집 가능한 발표 파일을 만들었어요.`);
      } else if (req.task === 'code') {
        if (candidate.mark) {
          const code = codeTask.materialize(result, candidate, {question:flow.first});
          preview(code.mark, code.code, !code.requiresConfirmation && !flow.interrupted, code);
          return;
        }
        if (typeof result.code !== 'string' || !result.code.trim() || result.code.length > 6000 || typeof result.language !== 'string')
          throw Error(uiText`생성된 코드의 형식을 확인하지 못했어요.`);
        const extensions = new Map(Object.entries({python:'py',javascript:'js',typescript:'ts',html:'html',css:'css',java:'java',rust:'rs',cpp:'cpp'}));
        $('.resultCode').value = result.code;
        $('.resultCode').hidden = false;
        offerFile(new Blob([result.code], {type:'text/plain;charset=utf-8'}), result.title,
          extensions.get(result.language.trim().toLowerCase()) || 'txt', uiText`소스 파일 받기`);
        panel.hidden = false;
        status(uiText`현재 탭에서 코드 편집기를 찾지 못해 소스 파일로 준비했어요.`);
      } else {
        const expressions = graphTask.validate(result.expressions);
        for (const expr of expressions) {
          const item = document.createElement('li');
          item.textContent = expr;
          $('.resultItems').append(item);
        }
        panel.hidden = false;
        if (!await permitMotion(uiText`Desmos 수식 ${expressions.length}개 추가`, uiText`수식 목록에 표시된 식을 차례로 입력하세요.`) ||
            req.generation !== generation || document.hidden) return;
        const op = beginControl('type');
        try {
          if (!await prepareControl(op)) return;
          const summary = await graphTask.run(expressions, {signal:op.controller.signal, async onProgress(p) {
            status(uiText`Desmos에서 수식 ${p.completed}/${p.total}개 확인`);
            if (p.phase === 'writing') await pointAtExpression(p, op.controller.signal);
          }});
          if (control !== op || req.generation !== generation) return;
          finishControl(op, true);
          cursor.idle(anchor);
          status(uiText`Desmos에서 수식 ${summary.completed}개를 확인했어요. 새로 추가한 식은 ${summary.inserted}개예요.`);
        } catch (err) {
          if (req.generation === generation && !op.controller.signal.aborted) {
            cursor.idle(anchor);
            throw Error(uiText`${(err.completed || 0) + '/' + expressions.length}개 확인. ${err.message}`);
          }
        } finally { finishControl(op, false); }
      }
    }
    function certainField(q, list) {
      const instruction = typing.literalRequest(q)?.instruction ?? q;
      const hint = compact(instruction);
      if (/검색(?:창|칸|란)|search(?:box|field)/iu.test(hint)) {
        const fields = list.filter(c => c.mark.el.matches('input[type=search],[role=searchbox]') || /검색|search/iu.test(c.mark.name));
        const named = fields.filter(c => compact(c.mark.name).length > 1 && hint.includes(compact(c.mark.name)));
        if (named.length === 1) return named[0];
        return fields.length === 1 ? fields[0] : null;
      }
      const named = list.filter(c => compact(c.mark.name).length > 1 && hint.includes(compact(c.mark.name)));
      if (named.length) return named.length === 1 ? named[0] : null;
      if (/여기|이곳|방금|선택한|이\s*(?:칸|셀)|\b(?:here|selected|this field)\b/i.test(instruction) && typing.current(lastCaret))
        return list.find(c => c.mark.el === lastCaret.el);
      // A named location absent from the page is ambiguous even when a different field is the only one visible.
      const specified = instruction.match(/([\p{L}\p{N}]+)\s+(?:입력칸|입력창|필드|란)(?:에|\s|$)/u);
      if (specified && !/^(?:이|그|빈|현재|여기|보이는|선택한|하나뿐인)$/.test(specified[1])) return null;
      return list.length === 1 ? list[0] : null;
    }
    function presentChoices(prompt, choices, select) {
      const box = $('.tabChoices'), guard = generation, url = location.href;
      box.replaceChildren(); box.setAttribute('aria-label', prompt); box.hidden = false;
      status(prompt);
      for (const choice of choices) {
        const button = document.createElement('button');
        button.type = 'button'; button.className = 'secondary'; button.textContent = choice.name;
        button.addEventListener('click', e => {
          if (!e.isTrusted || closed || generation !== guard || location.href !== url || document.hidden) return;
          box.replaceChildren(); box.hidden = true;
          select(choice);
        });
        box.append(button);
      }
    }
    async function recoverMismatch(req) {
      if (pending !== req || closed || generation !== req.generation || location.href !== req.url) return;
      pending = null;
      cursor.idle(anchor);
      releaseRoute();
      if (document.hidden) return;
      const original = [...req.map.values()];
      if (req.route && !original.some((c) => !c.browserTab)) {
        status(uiText`이번 답변에서 이동할 탭을 확인하지 못했어요. 원하는 탭 이름을 넣어 다시 질문해 주세요.`);
        return;
      }
      if (req.correcting) {
        status(uiText`화면을 다시 확인했지만 요청에 맞는 대상을 찾지 못했어요.`);
        return;
      }
      let list;
      if (!req.payload.draft) {
        list = elements.collect(req.payload.question, host);
      } else if (req.previousDraft !== null) {
        // A user-picked insertion range belongs to that exact field and original contents.
        const chosen = original[0];
        list = typing.current(chosen?.mark) && typing.candidates(chosen.element).some((c) => c.element === chosen.element)
          ? [chosen] : [];
      } else {
        list = freshFields();
      }
      if (!list.length) {
        status(req.previousDraft !== null ? uiText`초안을 요청한 뒤 입력칸이 바뀌어 입력을 멈췄어요.` : uiText`현재 화면에서 요청에 맞는 대상을 찾지 못했어요.`);
        return;
      }
      // Retry with new element IDs while preserving the caller's original goal and billing identity.
      await askModel(req.payload.question, list, { correcting:true, taskId:req.taskId, draft:req.payload.draft,
        previousDraft:req.previousDraft, followUp:req.followUp, scrollSearch:req.scrollSearch });
    }
    async function answerError(err, req) {
      if (closed || pending !== req || generation !== req.generation || location.href !== req.url) return;
      if (err.code === 'stale') { staleModel(); return; }
      if (req.task) { pending = null; fail(err); return; }
      if (err.code === 'target_mismatch' || (req.correcting && err.code === 'no_match')) { await recoverMismatch(req); return; }
      if (req.followUp && err.code === 'no_match') {
        reset();
        status(uiText`화면이 바뀌었어요. 더 필요한 일이 있으면 질문해 주세요.`);
        return;
      }
      if (req.previousDraft !== null) {
        const c = req.map.values().next().value;
        if (typing.current(c?.mark)) {
          pending = null;
          preview(c.mark, req.previousDraft);
          status(err.message);
          return;
        }
      }
      if (err.code !== 'no_match') { fail(err); return; }
      pending = null;
      if (req.scrollSearch || (!req.route && flow?.scan)) {
        await scanFurther();
      } else if (req.retryTabs && !flow?.localOnly) {
        await withTabs(elements.collect(flow.first, host), 'noMatch');
      } else if (req.route) {
        offerTabs(uiText`함께 안내 중인 탭에서도 맞는 대상을 찾지 못했어요.`);
      } else {
        fail(Error(uiText`현재 화면에서 맞는 대상을 찾지 못했어요. 화면을 바꾸거나 질문을 더 구체적으로 입력해 주세요.`));
      }
    }
    async function withScroll(run) {
      const guard = generation;
      if (!await permitMotion(uiText`화면 스크롤`, uiText`원하는 위치까지 화면을 직접 스크롤해 주세요.`) ||
          guard !== generation || document.hidden) return null;
      const controller = new AbortController();
      scrollController = controller;
      let op;
      try {
        const changed = await run(controller.signal, () => {
          if (!op && !controller.signal.aborted) op = beginControl('scroll', controller);
        });
        finishControl(op, changed);
        return guard === generation && !controller.signal.aborted ? changed : null;
      } catch (err) {
        if (guard === generation && err.name !== 'AbortError') fail(err);
        return null;
      } finally {
        finishControl(op, false);
        if (scrollController === controller) scrollController = null;
      }
    }
    async function movePage(cmd, area = scroll.container(cmd, lastPageElement, host)) {
      if (!area?.isConnected || (area !== document.scrollingElement && !elements.visible(area))) {
        if (flow) flow.scan = null;
        status(uiText`스크롤할 영역을 찾지 못했어요. 원하는 목록 안을 클릭한 뒤 다시 요청해 주세요.`);
        return null;
      }
      return withScroll((signal, onStart) => scroll.move(area, cmd, signal, onStart));
    }
    // Each scan examines freshly visible controls. A long or infinite feed is
    // bounded per question, and never sends individual scroll offsets to the model.
    async function scanFurther() {
      const job = flow?.scan;
      while (job && job.remaining > 0) {
        job.remaining--;
        status(uiText`다음 화면에서 대상을 찾고 있어요…`);
        const moved = await movePage(job.command, job.pane);
        if (moved === null || flow?.scan !== job) return;
        if (!moved) break;
        const list = elements.collect(flow.first, host, job.pane);
        if (list.length) { await askModel(localQuestion(), list, {scrollSearch:true}); return; }
      }
      if (flow) flow.scan = null;
      if (job?.tryTabs && !flow?.localOnly) {
        await withTabs(elements.collect(flow.first, host), 'noMatch');
        return;
      }
      fail(Error(uiText`확인한 화면에서 맞는 대상을 찾지 못했어요. 대상 이름이나 찾을 위치를 더 알려 주세요.`));
    }
    async function handleScroll(cmd) {
      if (cmd.direct) {
        status(uiText`화면을 스크롤하고 있어요…`);
        const moved = await movePage(cmd);
        if (moved === null) return;
        if (moved && flow?.next) { changed(); return; }
        if (moved) status(cmd.sign > 0 ? uiText`아래로 스크롤했어요.` : uiText`위로 스크롤했어요.`);
        else status(cmd.sign > 0 ? uiText`이 영역에서는 더 아래로 내려갈 수 없어요.` : uiText`이 영역에서는 더 위로 올라갈 수 없어요.`);
        return;
      }
      const scoped = ['sidebar', 'toc', 'pane'].includes(cmd.scope);
      const pane = scoped ? scroll.container(cmd, lastPageElement, host) : undefined;
      if (scoped && !pane) {
        status(uiText`찾을 목록을 확인하지 못했어요. 원하는 목록 안을 클릭하고 다시 요청해 주세요.`);
        return;
      }
      const match = scroll.destination(flow.first, host, pane);
      const job = {command:cmd, pane, remaining:cmd.edge || match ? 0 : 2, tryTabs:!scoped && !cmd.located && !match};
      if (match?.visible || (!match && !cmd.located)) {
        if (!match || scoped) flow.scan = job;
        if (!scoped) return false;
        const list = elements.collect(flow.first, host, pane);
        if (list.length) await askModel(localQuestion(), list, {scrollSearch:true});
        else await scanFurther();
        return;
      }
      flow.scan = job;
      status(uiText`화면을 옮겨 대상을 확인하고 있어요…`);
      const moved = match ? await withScroll((signal, onStart) => scroll.reveal(match, signal, pane, onStart)) : await movePage(cmd, pane);
      if (moved === null || flow?.scan !== job) return;
      if (match && !moved) {
        flow.scan = null;
        fail(Error(uiText`대상이 바뀌었거나 화면에 가려져 있어요. 위치를 확인하고 다시 찾아 주세요.`));
        return;
      }
      const list = elements.collect(flow.first, host, pane);
      if (match && !list.some(c => c.element === match.el)) {
        const anchor = elements.anchor(match.el);
        if (anchor && elements.label(match.el) === match.name)
          list.unshift({element:match.el, anchor, role:elements.role(match.el), name:match.name});
      }
      if (list.length) await askModel(localQuestion(), list, {scrollSearch:true});
      else await scanFurther();
    }
    async function askGeneral() {
      invalidate();
      cursor.idle(anchor);
      if (!flow) return;
      const instruction = typing.literalRequest(flow.first)?.instruction ?? flow.first;
      const plan = YogiDestinations.plan(instruction);
      const task = tasks.detect(flow.first);
      const needsSite = plan.direct && plan.site && !YogiDestinations.matches(plan.site, location.href);
      if (task && (flow.arrivedHere || !wantsAnotherTab(instruction)) && (!needsSite || flow.localOnly || flow.arrivedHere)) {
        await startTask(task);
        return;
      }
      if (!flow.localOnly && (plan.blank || plan.suggestions || (plan.site && !YogiDestinations.matches(plan.site, location.href)) || linksToOpen(flow.first).length)) {
        await withTabs(elements.collect(flow.first, host), 'explicit');
        return;
      }
      const local = flow.arrivedHere || !wantsAnotherTab(flow.first);
      if (local) {
        const cmd = scroll.parse(instruction);
        if (cmd.direct || (cmd.search && !typing.intents.test(flow.first) && !flow.checkedScroll)) {
          flow.checkedScroll = true;
          if (await handleScroll(cmd) !== false) return;
        }
      }
      if (!guidanceOnly(instruction) && typing.intents.test(flow.first) && (flow.arrivedHere || !wantsAnotherTab(flow.first))) {
        const list = freshFields();
        if (!list.length) { status(uiText`지금 보이는 화면에 입력할 수 있는 칸이 없어요. 입력칸을 연 뒤 다시 요청해 주세요.`); return; }
        const chosen = certainField(flow.first, list);
        const literal = typing.literalText(flow.first);
        if (literal !== null) {
          const write = field => {
            if (typing.current(field.mark)) preview(field.mark, literal, true);
            else status(uiText`입력칸이 바뀌었어요. 다시 요청해 주세요.`);
          };
          if (chosen) write(chosen);
          else presentChoices(uiText`어느 칸에 입력할까요?`, list, write);
        } else await askModel(localQuestion(), chosen ? [chosen] : list, {draft:true});
        return;
      }
      const visible = elements.collect(flow.first, host, undefined, Infinity);
      const list = visible.slice(0, 75);
      const named = local && !explicitBrowserChange(flow.first) && namedControl(flow.first, visible);
      if (named) {
        const {matches} = named;
        if (matches.length > 1) {
          const ordered = matches.map(c => ({c, rect:c.anchor.getBoundingClientRect()}))
            .sort((a,b) => a.rect.top - b.rect.top || a.rect.left - b.rect.left);
          presentChoices(uiText`같은 이름의 항목이 여러 개예요. 어떤 항목인지 골라 주세요.`,
            ordered.map(({c}, i) => ({name:uiText`${c.name} · 화면 순서 ${i + 1}`, candidate:c})),
            choice => display(choice.candidate));
        } else display(matches[0]);
        return;
      }
      function display(candidate) {
        if (!validCandidate(candidate)) { status(uiText`선택한 항목이 바뀌었어요. 현재 화면에서 다시 요청해 주세요.`); return; }
        const {action, verb} = named;
        const desired = ['열어', '펼쳐', 'open', 'expand'].includes(verb) ? true : ['접어','collapse'].includes(verb) ? false : null;
        const state = expandedState(candidate.element);
        if (desired !== null && state === desired) {
          if (flow.next) changed();
          else status('‘' + candidate.name + '’' + (state ? uiText` 항목이 이미 열려 있어요.` : uiText` 항목이 이미 접혀 있어요.`));
          return;
        }
        flow.scan = null;
        const guide = action === 'click' ? uiText`‘${candidate.name}’ 항목을 누르세요.` : uiText`‘${candidate.name}’ 항목이 여기 있어요.`;
        show(candidate, {action, guide, reason:uiText`현재 화면에서 요청한 이름과 일치해요.`, desired}, list);
      }
      const here = !explicitBrowserChange(flow.first) && (
        namedTab(flow.first, [{ name: document.title }]) ||
        list.some((c) => c.role === 'tab' && namedTab(flow.first, [c])));
      if (!list.length && flow.scan) { await scanFurther(); return; }
      if (!flow.localOnly && ((!here && wantsAnotherTab(flow.first)) || !list.length)) {
        await withTabs(list, wantsAnotherTab(flow.first) ? 'explicit' : 'noMatch');
      } else if (list.length) {
        await askModel(localQuestion(), list, { retryTabs: !flow.localOnly && !here });
      } else {
        fail(Error(uiText`지금 보이는 버튼이나 입력칸을 찾지 못했어요. 화면을 옮긴 뒤 다시 찾아 주세요.`));
      }
    }
    function clearDelivery() {
      delivery=null;
      siteAccess.hidden=true;
      siteAccess.disabled=false;
      if (!agent) $('.stopTask').hidden=true;
    }
    function stopAgent(keepHandoff = false) {
      if (!keepHandoff && delivery) {
        if (!agent && !delivery.terminal) void message('agentDisarm',{runId:delivery.runId,closeRun:true}).catch(()=>{});
        clearDelivery();
      }
      const run = agent;
      if (!run) return;
      if (run.historyStarted && !run.historyFinished && !keepHandoff && !run.transferring)
        void saveHistory(run,'historyOutcome',{outcome:'작업을 중단했어요.'});
      agent = null;
      $('.stopTask').hidden = true;
      run.controller.abort();
      if (run.observationId) void message('cancel', {id:run.observationId}).catch(() => {});
      if (!keepHandoff) void message('agentDisarm', {runId:run.id,closeRun:true}).catch(() => {});
      motionDecision?.(false);
      stopControl();
      indicator.hide();
    }
    function traceAgent(log) {
      const box = $('.agentTrace');
      box.hidden = !log.length;
      box.querySelector('summary').textContent = uiText`작업 기록 (${log.length})`;
      const items = log.map(h => {
        const li = document.createElement('li');
        li.textContent = [h.target,h.result].filter(Boolean).join(' · ');
        return li;
      });
      box.querySelector('ol').replaceChildren(...items);
    }
    async function saveHistory(run, type, fields) {
      if (type==='historyOutcome') run.historyFinished=true;
      if (!closed && type!=='historyStart') chat.change(run.id,fields);
      try { await message(type,{runId:run.id,expectedModelRevision:run.revision,...fields}); }
      catch { if (!closed) $('.historyWarning').hidden=false; }
    }
    async function decideAgent(run, payload, viewportMap, layoutMap) {
      run.observationId = payload.observationId;
      const observedURL=location.href;
      const result = await message('agentStep', {taskId:run.id,payload,viewportMap,layoutMap,observedURL,expectedModelRevision:run.revision,backgroundAuthorized:run.backgroundAuthorized});
      run.controller.signal.throwIfAborted();
      if (typeof result.usedImage === 'boolean') host.dataset.yogiObservation = result.usedImage ? 'elements-and-image' : 'elements';
      return result.answer;
    }
    function pointAgent(hit, answer, signal, stillMatches) {
      const run = agent;
      return new Promise((resolve,reject) => {
        let settled = false;
        const done = err => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          signal.removeEventListener('abort', abort);
          document.removeEventListener('visibilitychange', visibility);
          if (err) reject(err); else resolve();
        };
        const abort = () => {
          if (!settled && agent===run) cursor.idle(anchor);
          done(new DOMException(uiText`취소`,'AbortError'));
        };
        const visibility = () => {
          if (!document.hidden) return;
          cursor.idle(anchor);
          if (backgroundAllowed(run)) done();
          else abort();
        };
        const timer = setTimeout(() => {
          if (agent===run) cursor.idle(anchor);
          done(Error(uiText`대상의 위치가 바뀌었어요.`));
        },4000);
        if (signal.aborted) { abort(); return; }
        if (document.hidden) { visibility(); return; }
        signal.addEventListener('abort',abort,{once:true});
        document.addEventListener('visibilitychange',visibility);
        const el = hit.anchor || hit.element;
        // The viewport has no button edge to point at.
        if (!el || el === document.documentElement || el === document.body) {
          cursor.idle(anchor);
          narrate([answer.guide, answer.reason].filter(Boolean).join(' '));
          done(); return;
        }
        cursor.guide(el, {text:answer.guide, reason:answer.reason, stillMatches,
          onLost:() => done(Error(uiText`안내하던 대상이 사라졌어요.`)), onArrive:() => {
          if (!settled && !signal.aborted) narrate([answer.guide, answer.reason].filter(Boolean).join(' '));
          done();
        }});
      });
    }
    function agentApproval(hit, answer) {
      const delegated=approvalMode==='guide' && agent?.subject?.mode==='act' && answer.action==='click' && !!hit.element;
      if (approvalMode === 'guide' && !delegated || !approvalReady) return false;
      if (approvalMode !== 'ask' && !delegated) return true;
      const run = agent;
      showAgentPhase(run,'approval');
      unfold();
      status(uiText`${answer.guide + (['type','replace'].includes(answer.action) ? uiText`
입력할 내용 · ${answer.value}` : '')}
이번 조작을 허용할까요?`);
      $('.motionApproval').hidden = false;
      return new Promise(resolve => {
        motionDecision = yes => {
          motionDecision = null;
          $('.motionApproval').hidden = true;
          if (yes) showAgentPhase(run,'checking');
          else indicator.hide();
          resolve(yes);
        };
      });
    }
    function deliveryUpdate(msg) {
      // A site's click handler can open a new tab even when the link itself
      // targeted this document. Only the worker can identify the actual child.
      const armed = agent?.childReceipt;
      if (armed && msg.runId===armed.runId && msg.step===armed.step &&
          msg.sourceURL===armed.sourceURL && location.href===armed.sourceURL) {
        delivery = armed;
        agent.childReceipt = null;
      }
      if (!delivery || msg.runId!==delivery.runId || msg.step!==delivery.step || location.href!==delivery.sourceURL ||
          msg.sourceURL && msg.sourceURL!==location.href || delivery.terminal) return;
      const site=msg.site || delivery.site;
      const labels={
        loading:uiText`목적지 탭을 열었어요. 페이지가 로드되면 작업을 전달해요.`,
        retrying:uiText`작업할 탭의 화면을 다시 확인하고 있어요.`,
        permission:site ? uiText`${site}에서 작업을 이어가려면 사이트 접근을 허용해 주세요. 허용하면 요기가 이어서 진행해요.` :
          uiText`요기가 연 새 탭에서 Chrome 오른쪽 위 퍼즐 아이콘을 누르고 요기를 선택해 주세요.`,
        'verify-site':uiText`요청한 사이트는 이미 허용됐어요. 새 탭의 주소를 확인해 주세요. Chrome 주소 표시줄에 요기 접근 요청이 보이면 허용하거나, 그 탭에서 요기 아이콘을 누르면 이어서 확인해요.`,
        received:uiText`요기가 목적지 탭에서 같은 작업을 이어가고 있어요. 그 탭에서 진행 상황을 볼 수 있어요.`,
        stopped:uiText`사이트 접근을 기다리던 작업을 멈췄어요.`,
        interrupted:uiText`탭이나 작업 상태가 바뀌어 목적지로 작업을 전달하지 못했어요.`,
        redirected:uiText`요청한 주소와 다른 페이지가 열려 작업을 멈췄어요. 주소를 확인한 뒤 해당 탭에서 다시 요청해 주세요.`,
        expired:uiText`새 탭에서 작업을 이어갈 시간이 지났어요. 목적지에서 다시 요청해 주세요.`,
        failed:uiText`목적지 페이지에 작업을 전달하지 못했어요. 주소와 사이트 접근 권한을 확인해 주세요.`,
      };
      if (['permission','verify-site'].includes(delivery.state) && msg.state==='loading') return;
      if (delivery.state===msg.state && delivery.site===site) return;
      const detail=msg.state==='page-error' && (msg.error?.source==='verification' ||
        Number.isInteger(msg.error?.code) && msg.error.code>=400 && msg.error.code<=599)
        ? YogiAgentRunner.errorMessage(msg.error) : labels[msg.state];
      if (!detail) return;
      delivery.site=site;
      delivery.state=msg.state;
      delivery.terminal=!['loading','retrying','permission','verify-site'].includes(msg.state);
      siteAccess.hidden=msg.state!=='permission' || !site;
      if (!agent) $('.stopTask').hidden=delivery.terminal;
      status(detail);
    }
    on(siteAccess,'click',async e=>{
      const request=delivery;
      if (!e.isTrusted || closed || document.hidden || panel.inert || siteAccess.disabled || siteAccess.hidden ||
          request?.state!=='permission' || !request.site || request.sourceURL!==location.href) return;
      siteAccess.disabled=true;
      try {
        const {runId,step,sourceURL}=request;
        await message('agentRequestAccess',{runId,step,sourceURL});
      } catch (err) {
        if (closed || delivery!==request || request.state!=='permission' || request.sourceURL!==location.href) return;
        if (err.code==='access_expired') deliveryUpdate({...request,state:'expired'});
        else status(uiText`사이트 접근 허용 창을 열지 못했어요. 버튼을 눌러 다시 시도해 주세요.`);
      } finally {
        if (delivery===request) siteAccess.disabled=false;
      }
    });
    async function runGoal(run, resume) {
      const signal = run.controller.signal;
      const background = () => backgroundAllowed(run);
      const current = () => !closed && agent===run && !signal.aborted && run.revision===modelRevision &&
        (run.backgroundAuthorized ? background() : !document.hidden) && run.route.accepts(location.href);
      async function perform(action, execute, nav) {
        const kind = ({replace:'type',press:'key',open_tab:'tab'})[action] || action;
        const op = beginControl(kind, undefined, run);
        try {
          if (!await prepareControl(op)) throw Error(uiText`조작이 중지됐어요.`);
          if (run.backgroundAuthorized) {
            await message('agentVerify',{runId:run.id,goal:run.goal,observedURL:location.href,expectedModelRevision:run.revision});
          }
          signal.throwIfAborted();
          if (!current()) throw Error(uiText`조작하기 전에 화면이 바뀌었어요.`);
          run.route.allow(nav);
          const outcome = await execute();
          finishControl(op,outcome.ok && outcome.changed);
          return outcome;
        } finally { finishControl(op,false); }
      }
      const checkpoint = async (type,data) => {
        run.transferring = true;
        const receipt = {runId:run.id,step:data.step,sourceURL:location.href};
        run.childReceipt = type==='agentArm' && data.allowPageTab!==false ? receipt : null;
        const nextDelivery = type==='agentArm' ? null : receipt;
        if (nextDelivery) {
          clearDelivery();
          delivery=nextDelivery;
        }
        try {
          const result=await message(type,{...data,...(run.subject?.mode==='act' ? {stopAfterNavigation:true} : {}),
            ...(run.attachments.length ? {attachments:run.attachments} : {}),sourceURL:location.href,approvalRevision:savedApproval?.revision || 0,
            expectedModelRevision:run.revision,requiresRunGrant:run.backgroundAuthorized});
          if (type!=='agentArm' && !result.opened) {
            run.transferring=false;
            if (nextDelivery && delivery===nextDelivery) clearDelivery();
          }
          if (nextDelivery && delivery===nextDelivery && !delivery.state && result.opened)
            deliveryUpdate({runId:run.id,step:data.step,...(result.delivery || {state:result.awaitingAccess ? 'permission' : 'loading'})});
          return result;
        } catch (e) {
          // Chrome can close the message channel after the worker reserved a tab.
          // Read its checkpoint; sending the original action again would open a second tab.
          const lostReply=e.code==='missing_reply' || /message (?:port|channel).*closed|receiving end does not exist|asynchronous response.*closed/iu.test(e.message || '');
          if (lostReply && nextDelivery && delivery===nextDelivery && run.backgroundAuthorized && !signal.aborted) {
            const recovered=await message('agentHandoffStatus',{...receipt,goal:run.goal,expectedURL:data.expectedURL}).catch(()=>null);
            signal.throwIfAborted();
            if (delivery===nextDelivery && (delivery.state==='received' || recovered?.opened && !delivery.terminal)) {
              if (!delivery.state && recovered?.delivery) deliveryUpdate({...receipt,...recovered.delivery});
              return {opened:true,delivery:{state:delivery.state || 'loading'}};
            }
          }
          run.transferring=false;
          run.childReceipt=null;
          if (nextDelivery && delivery===nextDelivery) clearDelivery();
          throw e;
        }
      };
      if (!resume && run.backgroundRequested) {
        // Start the grant from the initiating document before any preference or history I/O.
        await message('agentBegin',{runId:run.id,goal:run.goal,observedURL:location.href,
          expectedModelRevision:run.revision,approvalRevision:run.approvalRevision});
        signal.throwIfAborted();
        run.backgroundAuthorized = true;
      }
      let computerControl=false, computerLanguage;
      await preferencesReady;
      signal.throwIfAborted();
      {
        const prefs = await message('preferences');
        computerControl=prefs.computerControl===true;
        computerLanguage=globalThis.YogiI18n?.resolve(prefs.language) || 'ko';
        signal.throwIfAborted();
        if (!['free','pro'].includes(prefs.account?.state) || !prefs.account.defaultModel) throw Error(uiText`이용권에 포함된 AI의 준비 상태를 확인해 주세요.`);
        if (prefs.includedAI!==true || prefs.monthlyQuota!==true) throw Error(uiText`요기를 다시 로드하고 이 페이지를 새로고침해 주세요.`);
        receiveModel(prefs,true);
        receiveApproval(prefs);
      }
      if (resume && Number.isInteger(resume.expectedModelRevision) && resume.expectedModelRevision !== modelRevision)
        throw Error(uiText`이동 중에 모델이 바뀌었어요. 새 모델로 진행하려면 질문을 다시 보내 주세요.`);
      if (run.backgroundAuthorized && (run.revision !== modelRevision ||
          run.approvalRevision !== savedApproval?.revision || !automaticMode()))
        throw Error(uiText`이용 상태나 승인 방식이 바뀌었어요. 질문을 다시 보내 주세요.`);
      run.revision = modelRevision;
      if (!current() || !approvalReady || modelRevision < 0) throw Error(uiText`요기 연결과 현재 탭의 조작 방식을 확인해 주세요.`);
      showAgentPhase(run,'checking');
      run.historyStarted = true;
      if (!resume) await saveHistory(run,'historyStart',{question:run.goal,threadId:run.threadId});
      const conversation = resume || run.threadId !== run.id ? await chat.resume(run.id) : [];
      signal.throwIfAborted();
      const log = resume?.history || [];
      traceAgent(log);
      const gate=YogiAgentRunner.documentError(current);
      if (gate?.source==='verification') {
        const outcome=YogiAgentRunner.errorMessage(gate);
        status(outcome); await saveHistory(run,'historyOutcome',{outcome}); return;
      }
      if (resume?.stopAfterNavigation && resume.expectedURL===location.href) {
        const outcome=uiText`선택한 항목을 눌러 ${location.hostname} 페이지로 이동했어요.`;
        status(''); narrate(outcome); await saveHistory(run,'historyOutcome',{outcome}); return;
      }
      const explicit = YogiDestinations.explicitURLs(run.goal);
      const allowNewTabs = !mustStay(run.goal);
      const destination = allowNewTabs && !resume && !run.startedHere && !run.attachments.length && explicit.length===1 && explicit[0];
      const freshTab = /(?:새|새로운)\s*탭|\bnew tab\b/iu.test(run.goal);
      if (destination && (freshTab || destination!==location.href)) {
        if (approvalMode === 'guide') {
          const guide=uiText`요청한 주소를 열어 주세요. ${destination}`;
          preserveGuidance=true;
          status(guide); await saveHistory(run,'historyOutcome',{outcome:guide}); return;
        }
        if (!await agentApproval({}, {action:'click',guide:uiText`요청한 주소를 열어요. ${destination}`})) {
          await saveHistory(run,'historyOutcome',{outcome:uiText`탭 열기를 취소했어요.`}); return;
        }
        signal.throwIfAborted();
        status(uiText`요청한 주소를 새 탭에서 열고 있어요…`);
        await perform('tab',async () => {
          const opened = await checkpoint('agentOpen',{runId:run.id,goal:run.goal,history:log,step:0,expectedURL:destination,freshTab});
          if (!opened.opened) throw Error(uiText`요청한 주소를 새 탭에서 열지 못했어요.`);
          return {ok:true,changed:true};
        });
        return;
      }
      const page = YogiPageAgent.create({host,signal,backgroundAllowed:background,subject:run.subject});
      const mode=approvalMode==='guide' && run.subject?.mode==='act' ? 'ask' : approvalMode;
      const computer=computerControl && run.backgroundAuthorized && globalThis.YogiComputerPage
        ? observation=>YogiComputerPage.run({...observation,page,goal:run.goal,id:run.id,current,signal,control:perform,language:computerLanguage,
          send:(type,data)=>message(type,{...data,runId:run.id,goal:run.goal,language:computerLanguage,
            observedURL:location.href,expectedModelRevision:run.revision}),
          report:(action,name)=>status(computerLanguage==='en'? (action==='drag'?'Dragging on ':action==='move'?'Moving to ':'Clicking ')+name :
            (action==='drag'?'드래그하고 있어요 · ':action==='move'?'커서를 옮기고 있어요 · ':'클릭하고 있어요 · ')+name)})
        : undefined;
      const result = await YogiAgentRunner.run({goal:run.goal,runId:run.id,history:log,conversation,attachments:run.attachments,step:resume?.step || 0,subjectMode:run.subject?.mode,computer,
        page, signal,current,mode,guideOnly:mode === 'guide',
        authorize:agentApproval,point:pointAgent,
        expectRoute:nav=>run.route.allow(nav),
        async decide(payload,icons,layout) {
          const answer = await decideAgent(run,payload,icons,layout);
          signal.throwIfAborted();
          run.observedChoices = payload.candidates;
          const chosen = payload.candidates.find(row => row.id === answer.targetId);
          if (chosen) run.lastChoice = chosen;
          if (!run.planShown && automaticMode() && !run.subject && !YogiAgentRunner.asksForControlLocation?.(run.goal) &&
              chosen && ['click','open_tab','press','type','replace','scroll','select'].includes(answer.action)) {
            run.planShown = true;
            const plan = $('.taskPlan');
            plan.textContent = uiText`먼저 ${answer.guide} 이어서 ${answer.reason}`;
            plan.hidden = false;
          }
          // A recalled quote becomes conversation history after the runner verifies it.
          if (answer.action !== 'recall') {
            await saveHistory(run,'historyReply',{replyId:payload.observationId,guide:answer.guide,reason:answer.reason,action:answer.action,
              draft:['type','replace'].includes(answer.action) ? answer.value : ''});
          }
          return answer;
        },
        arm:data => checkpoint('agentArm',data),
        follow:data => checkpoint('agentFollow',data),
        openDestination:data => checkpoint('agentOpen',data),
        returnDestination:data => checkpoint('agentReturn',data), returnTab:resume?.returnTab,
        reference:resume?.reference,
        allowNewTabs, tabDestinations:allowNewTabs && !run.subject ? YogiDestinations.tabDestinations(run.goal,location.href) : [],
        async waitForNavigation(nav, signal, sourceURL) {
          showAgentPhase(run,'loading');
          let nextCheck=performance.now()+3500;
          do {
            signal.throwIfAborted();
            // Loading and permission receipts already mean Chrome has bound the
            // click to a child. The worker owns delivery, even on a slow site.
            if (delivery?.runId===run.id && delivery.state) return 'handoff';
            if (document.hidden && !background()) return 'handoff';
            const arrived=location.href!==sourceURL || !nav.sameOriginClick && location.href===nav.url;
            if (!nav.newTab && arrived && run.route.accepts(location.href)) {
              currentURL=location.href;
              return 'same-document';
            }
            if (!run.route.accepts(location.href)) throw Error(uiText`요기가 누른 링크와 다른 화면으로 이동해 작업을 멈췄어요.`);
            if (performance.now()>=nextCheck) {
              if (nav.newTab || nav.fragment) return 'stayed';
              const loading=await message('agentNavigationPending',{runId:run.id});
              if (delivery?.runId===run.id && delivery.state) return 'handoff';
              if (!loading.pending) return 'stayed';
              status(uiText`페이지를 불러오고 있어요. 열리면 같은 작업을 이어갈게요.`);
              nextCheck=performance.now()+3500;
            }
            await new Promise(resolve => setTimeout(resolve, 80));
          } while (!signal.aborted);
          signal.throwIfAborted();
        },
        async disarm(runId) {
          run.route.disarm();
          run.transferring = false;
          run.childReceipt = null;
          await message('agentDisarm',{runId});
        },
        control:perform,
        update(update) {
          if (update.history) traceAgent(update.history);
          if (update.message) status(update.awaitingUser ? uiText`내 차례 · ${update.message}` : update.message,!update.cursorInstruction);
          if (update.awaitingUser) {
            indicator.hide();
            $('.taskLabel').textContent = uiText`내 차례`;
          } else if (!control && !motionDecision && typeof update.recovering === 'boolean') {
            $('.taskLabel').textContent = uiText`작업 진행 중`;
            showAgentPhase(run, update.recovering ? 'recovery' : 'checking');
          }
        }});
      signal.throwIfAborted();
      indicator.hide();
      $('.taskPlan').hidden = true;
      if (result.status !== 'guidance') cursor.idle(anchor);
      preserveGuidance = result.status==='guidance' || result.status==='handoff';
      if (result.status==='handoff' && delivery?.state) return;
      // The worker, server and other devices compare these saved markers, so they stay the same in
      // every language. The chat translates them for display.
      const prefix = result.status === 'done' ? '완료 · ' : result.status === 'blocked' ? '멈춤 · ' : '';
      if (result.evidence) chat.change(run.id,{evidence:result.evidence});
      offerSuggestions(run,result,page);
      if (result.status==='handoff') status(result.message);
      else { status(''); if (result.status!=='guidance') narrate(result.message); }
      if (result.status!=='handoff') await saveHistory(run,'historyOutcome',{outcome:prefix + result.message});
    }
    function submit(q, localOnly = false, arrivedId = null, resumed = null, startedHere = false, files = [], subject = null) {
      if (!resumed && !canUseAI) {
        if (!showFreeExhaustion(true) && !agent)
          status(accountControls.limitMessage || $('.planStatus').textContent || uiText`요기 이용 상태를 확인하고 있어요.`);
        return false;
      }
      // Text copied from Word or PowerPoint can hold control characters, which a model request cannot carry.
      q = q.replace(/[\u000b\u000c]/gu,'\n').replace(/[\u0000-\u0008\u000e-\u001f\u007f]/gu,' ').trim();
      if (!q) { question.focus(); return false; }
      quotaDialog?.hide();
      subjectPicker?.rememberGuidance(null);
      reset(resumed?.runId);
      flow = null;
      incoming = null;
      arrival = arrivedId;
      lastQuestion = q;
      $('.historyWarning').hidden=true;
      currentURL=location.href;
      // A cursor hint describes the visible page to the person looking at it.
      // The worker accepts user-guidance requests only in that foreground tab.
      const foregroundGuidance = subject?.mode==='locate' || subject?.mode==='explain' || YogiAgentRunner.asksForControlLocation(q);
      const run = {id:resumed?.runId || requestUuid(), goal:q, attachments:resumed?.attachments ?? files, subject, startedHere, route:YogiAgentRunner.documentRoute(currentURL), controller:new AbortController(),
        revision:resumed?.expectedModelRevision ?? modelRevision,
        approvalRevision:resumed?.approvalRevision ?? savedApproval?.revision,
        backgroundRequested:resumed ? resumed.backgroundAuthorized===true : !foregroundGuidance && automaticMode() && modelRevision>=0,
        backgroundAuthorized:resumed?.backgroundAuthorized===true};
      if (resumed) chat.clear();
      Object.assign(run,chat.begin(run.id,q));
      status('');
      agent = run;
      const stopWatchingFrames = watchFramePointers(run);
      $('.taskLabel').textContent = uiText`작업 진행 중`;
      $('.stopTask').hidden = false;
      showAgentPhase(run,'checking');
      void runGoal(run,resumed).catch(async err => {
        if (agent === run && !run.controller.signal.aborted) {
          indicator.hide();
          cursor.idle(anchor);
          // Another tab may have reserved the last request after this composer was ready.
          if (err.code==='monthly_limit' && memberState==='free' && !resumed &&
              !question.value && !attachments.busy() && !attachments.files().length) {
            setQuestion(q);
            if (files.length) attachments.replace(files);
          }
          const exhausted=err.code==='monthly_limit' && accountControls.limitMessage;
          const reason=exhausted || err.message || uiText`현재 화면에서 진행할 수 없어요.`;
          status(uiText`멈춤 · ${reason}`);
          if (run.historyStarted) await saveHistory(run,'historyOutcome',{outcome:'멈춤 · '+reason});
          else if (run.backgroundAuthorized) await message('agentDisarm',{runId:run.id,closeRun:true}).catch(()=>{});
        }
      }).finally(() => {
        stopWatchingFrames();
        if (agent === run) {
          $('.taskPlan').hidden = true;
          indicator.hide();
          agent = null;
          $('.stopTask').hidden = !delivery || delivery.terminal;
          if (!closed) {
            showFreeExhaustion();
            void accountControls.check();
          }
        }
      });
      return true;
    }
    function close(departedRequestId, replacingPanel=false) {
      if (closed) return;
      closed = true;
      quotaDialog?.destroy();
      dictation?.clear();
      const pagehide = departedRequestId?.type === 'pagehide';
      stopAgent(pagehide && (agent?.transferring || (delivery && !delivery.terminal)));
      if (pagehide) clearDelivery();
      attachments.clear();
      voice.close();
      incoming = null;
      if (!replacingPanel) void message('closed', {pagehide, departedRequestId: typeof departedRequestId === 'string' ? departedRequestId : undefined }).catch(() => {});
      listeners.abort();
      surfaceTheme?.destroy();
      reset();
      cancelAnimationFrame(routeFrame);
      cursor.destroy();
      indicator.destroy();
      host.remove();
      ui = null;
    }
    function route() {
      if (location.href!==currentURL) subjectPicker?.clear();
      if (location.href!==currentURL && (!document.hidden || backgroundAllowed(agent)) && agent?.route.accepts(location.href)) currentURL=location.href;
      if (location.href !== currentURL && !agent && typing.sameCellLocation(writing?.el || applying?.el || pickCell, currentURL)) {
        currentURL = location.href;
      }
      if (location.href !== currentURL) {
        dictation?.clear();
        currentURL = location.href;
        if (YogiPageAgent.publicNavigationURL(currentURL) && !document.hidden) voice.waitForWake();
        else voice.stop();
        reset();
        lastQuestion = '';
        flow = null;
        arrival = null;
        incoming = null;
        status(uiText`페이지가 바뀌었어요. 새 화면에서 질문해 주세요.`);
      }
      if (!closed) routeFrame = requestAnimationFrame(route);
    }
    function stopScrolling() {
      if (!scrollController && !pending?.scrollSearch) {
        if (pending && flow) flow.scan = null;
        return;
      }
      if (flow) flow.scan = null;
      reset();
      status(uiText`스크롤 안내를 멈췄어요.`);
    }
    function pageInteraction(e) {
      if (!e.isTrusted || globalThis.YogiComputerPage?.expectedPointer(e)) return;
      if (agent) {
        if (e.composedPath().includes(host)) return;
        if (approvalMode==='guide' && agent.subject?.mode!=='act') return;
        stopAgent();
        cursor.idle(anchor);
        status(uiText`직접 조작을 감지해 요기가 멈췄어요.`);
      }
      if (control && control.kind !== 'scroll') {
        const kind = control.kind;
        stopControl();
        if (kind === 'tab') releaseRoute();
        status(uiText`요기 조작을 멈췄어요. 직접 조작할 수 있어요.`);
      }
      if (e.composedPath().includes(host)) {
        if (scrollController) stopScrolling();
        return;
      }
      const node = e.composedPath().find(n => n instanceof Element);
      if (node) lastPageElement = node;
      if (flow) flow.interrupted = true;
      stopScrolling();
    }
    // Frame input does not bubble into the parent. Observe only a real pointer
    // press in accessible frames; focus changes can be caused by a page script.
    function watchFramePointers(run) {
      if (approvalMode === 'guide' && run.subject?.mode!=='act') return () => {};
      const events = new AbortController();
      const options = {capture:true, passive:true, signal:events.signal};
      const watched = new WeakSet();
      const takeOver = e => {
        if (e.isTrusted && !document.hidden && agent === run && !run.controller.signal.aborted) stopRequested();
      };
      const watch = frame => {
        const doc = frame.contentDocument;
        if (!doc || watched.has(doc)) return;
        watched.add(doc);
        doc.addEventListener('pointerdown', takeOver, options);
      };
      const stop = () => events.abort();
      for (const frame of document.querySelectorAll('iframe')) watch(frame);
      document.addEventListener('load', e => {
        if (e.target instanceof HTMLIFrameElement) watch(e.target);
      }, options);
      run.controller.signal.addEventListener('abort',stop,{once:true,signal:events.signal});
      return stop;
    }
    on(document, 'focusin', e => {
      const node = e.composedPath()[0];
      if (e.isTrusted && !e.composedPath().includes(host) && node instanceof Element) lastPageElement = node;
    }, {capture:true});
    for (const kind of ['wheel','touchstart','pointerdown'])
      on(document, kind, pageInteraction, {capture:true, passive:true});
    on(document, 'keydown', e => {
      // Chrome can deliver the modifier key to the old document before it switches tabs.
      if (agent?.backgroundRequested && (
        ['Control','Meta','Alt','Shift'].includes(e.key) ||
        e.ctrlKey && ['Tab','PageUp','PageDown'].includes(e.key) ||
        (e.metaKey || e.ctrlKey) && /^[1-9t]$/i.test(e.key) ||
        e.metaKey && (e.altKey && ['ArrowLeft','ArrowRight'].includes(e.key) ||
          e.shiftKey && ['BracketLeft','BracketRight'].includes(e.code))
      )) return;
      if (agent || control || ['PageDown','PageUp','Home','End','ArrowDown','ArrowUp',' '].includes(e.key)) pageInteraction(e);
    }, {capture:true});
    function suspendControl() {
      if (scrollController || pending?.scrollSearch) stopScrolling();
      if (control && !backgroundAllowed(control.run)) {
        // Hiding the source is expected once Chrome accepts a tab switch.
        if (control.kind === 'tab' && control.ready) indicator.hide();
        else stopControl();
      }
    }
    on(document, 'visibilitychange', () => {
      if (document.hidden) {
        if (agent && !agent.backgroundRequested && !agent.transferring) {
          stopAgent(); cursor.idle(anchor); status(uiText`탭이 바뀌어 작업을 멈췄어요.`);
        }
        suspendControl();
        indicator.hide();
      } else if (backgroundAllowed(agent)) {
        if (control?.run === agent) indicator.show(control.kind);
        else showAgentPhase(agent,'checking');
      } else showFreeExhaustion();
    });
    if (window.navigation) on(window.navigation,'navigate',e=>{
      // A browser Back/Forward gesture can change an SPA without a click in the page.
      if (agent && e.navigationType==='traverse' && e.userInitiated) {
        stopAgent(); cursor.idle(anchor); status(uiText`직접 이동해서 요기가 멈췄어요.`);
      }
    });
    on(window, 'blur', e => {
      if (e.target !== window) return;
      if (control) suspendControl();
      // Clicks inside an embedded document do not bubble into its parent.
      requestAnimationFrame(() => {
        if (!closed && !picking && !document.hidden && document.activeElement instanceof HTMLIFrameElement) fold();
      });
    });
    on(window, 'pageshow', (e) => {
      if (e.persisted) close();
    });
    on(window, 'pagehide', close, { once: true });
    on(
      window,
      'keydown',
      (e) => {
        if (!e.isTrusted || e.key !== 'Escape' || e.isComposing || e.keyCode === 229) return;
        if (quotaDialog?.open) return;
        if (subjectPicker?.picking) { e.preventDefault(); e.stopImmediatePropagation(); subjectPicker.cancel(true); return; }
        const transferring = routing && (!routing.tabs || routing.switching || routing.choice);
        const running = agent || control || scrollController || motionDecision || transferring || delivery && !delivery.terminal;
        if (panel.inert && !running) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!running && !approvalMenu.hidden) { closeApprovalMenu(true); return; }
        if (flow) flow.interrupted = true;
        incoming = arrival = null;
        // Leave the question, response and draft in place. Stop browser actions
        // separately so minimizing never discards the conversation's UI.
        if (running) {
          stopAgent();
          cursor.idle(anchor);
          if (transferring) releaseRoute();
          motionDecision?.(false);
          scrollController?.abort();
          stopControl();
          status(uiText`진행 중인 조작을 멈췄어요.`);
        }
        fold(document.activeElement === host);
      },
      { capture: true },
    );
    on($('.retarget'), 'click', e => { if (e.isTrusted) pick($('.draft').value); });
    on(document, 'pointerdown', e => {
      if (e.isTrusted && picking && !e.composedPath().includes(host)) pickCell = typing.surface(e.composedPath()[0]);
    }, {capture:true});
    function clickedField(e) {
      if (!e.isTrusted || e.composedPath().includes(host)) return;
      const el = (picking && pickCell) || typing.surface(e.composedPath()[0]);
      if (!el || !typing.allowed(el)) return;
      const choosing = picking;
      const guard = generation;
      requestAnimationFrame(async () => {
        if (closed || generation !== guard) return;
        const mark = await typing.caretAfterClick(el);
        if (!mark || closed || generation !== guard) return;
        lastCaret = mark;
        if (choosing && picking) {
          const text = pickText;
          picking = false;
          preview(mark, text);
        } else if (writing?.el === el && !writing.field && mark.field) {
          preview(mark, $('.draft').value);
        }
      });
    }
    on(document, 'click', e => {
      const path = e.composedPath();
      if (e.isTrusted && !path.includes(host)) {
        if (dictation?.pick(typing.surface(path[0]))) return;
        if (dictation?.listening()) dictation.stop();
      }
      const followingGuide = agent && approvalMode==='guide' || target && (path.includes(target.el) || path.includes(target.anchor));
      if (e.isTrusted && !path.includes(host) && !picking && !followingGuide) fold();
      clickedField(e);
    }, {capture:true});
    on(document, 'keyup', clickedField, {capture:true});
    on(document, 'focusout', e => {
      if (!e.isTrusted || e.composedPath().includes(host)) return;
      const mark = typing.capture(typing.surface(e.composedPath()[0]));
      if (!mark) return;
      lastCaret = mark;
      if (writing?.el === mark.el && !dictation?.owns(writing) && typing.current(writing)) {
        writing = mark;
        labelPosition(mark);
      }
    }, {capture:true});
    on($('.draft'), 'input', () => { $('.writeApply').disabled = !writing?.field || !$('.draft').value; });
    function generateDraft() {
      if (!writing) return;
      const q = question.value.trim() || lastQuestion;
      if (!q) { status(uiText`위 질문칸에 어떤 글이나 코드가 필요한지 적어 주세요.`); question.focus(); return; }
      const mark = writing;
      if (!typing.current(mark)) { status(uiText`입력칸이 바뀌었어요. 위치를 다시 선택해 주세요.`); return; }
      const previousDraft = $('.draft').value;
      invalidate();
      lastQuestion = q;
      setQuestion('');
      void askModel(q, [{element:mark.el, name:mark.name, role:'textbox', mark}], {draft:true, previousDraft});
    }
    on($('.generate'), 'click', e => { if (e.isTrusted) generateDraft(); });
    async function applyWriting() {
      if (approvalMode === 'guide' || !writing || $('.writeApply').disabled || document.hidden) return;
      const mark = writing, text = $('.draft').value;
      if (!typing.current(mark)) { status(uiText`입력할 위치나 내용이 바뀌었어요. 위치를 다시 선택해 주세요.`); return; }
      $('.writeApply').disabled = true;
      writing = null;
      applying = mark;
      const guard = generation;
      const op = beginControl('type');
      try {
        if (!await prepareControl(op)) {
          if (!closed && guard === generation && typing.current(mark)) {
            writing = mark;
            $('.writeApply').disabled = !$('.draft').value;
          }
          return;
        }
        if (preparedCode?.mark === mark) await codeTask.insert(preparedCode, text);
        else if (dictation?.owns(mark)) {
          await typing.insert(mark,text,()=>!closed && !document.hidden && control===op &&
            guard===generation && dictation.canApply(mark,text));
          dictation.committed(mark,text);
        } else await typing.insert(mark, text);
        if (closed || guard !== generation || control !== op) return;
        finishControl(op, true);
        if (flow?.next) { changed(); return; }
        invalidate(); cursor.idle(anchor);
        status(uiText`선택한 위치에 입력했어요.`);
      } catch (err) {
        if (!closed && guard === generation && control === op) status(uiText`${err.message} ‘위치 변경’으로 다시 고를 수 있어요.`);
      } finally {
        finishControl(op, false);
        if (applying === mark) applying = null;
      }
    }
    on($('.writeApply'), 'click', e => { if (e.isTrusted) void applyWriting(); });
    on($('.close'), 'click', (e) => {
      if (e.isTrusted) close();
    });
    on($('.settings'), 'click', (e) => {
      if (e.isTrusted) void message('settings').catch(fail);
    });
    on($('form'), 'submit', (e) => {
      e.preventDefault();
      if (!e.isTrusted) return;
      askFromPanel(question.value,true);
    });
    on(question, 'keydown', e => {
      if (!e.isTrusted || e.key !== 'Enter' || e.shiftKey || e.altKey || e.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      if (!e.repeat && !$('.send').disabled) askFromPanel(question.value,true);
    });
    on(question, 'input', e => {
      if (e.isTrusted) voiceTicket = null;
      resizeQuestion();
      if (e.isTrusted && !freeExhaustion && (flow || agent) && question.value.trim() !== lastQuestion) {
        if (flow && writing && !control) { flow.interrupted = true; return; }
        reset();
        flow = null;
        status('');
      }
    });
    on($('.retry'), 'click', (e) => {
      if (e.isTrusted) submit(lastQuestion, flow?.localOnly, arrival);
    });
    for (const [mode, [label, description]] of Object.entries(approvalModes)) {
      const item = document.createElement('button');
      item.type = 'button';
      item.tabIndex = -1;
      item.dataset.approvalMode = mode;
      item.setAttribute('role', 'menuitemradio');
      item.setAttribute('aria-checked', String(mode === approvalMode));
      const name = document.createElement('strong'), hint = document.createElement('small');
      name.textContent = label;
      hint.textContent = description;
      item.append(name, hint);
      globalThis.YogiI18n?.bindMarkup(item);
      on(item, 'click', e => { if (e.isTrusted) void selectApproval(mode); });
      approvalMenu.append(item);
    }
    on(approvalToggle, 'click', e => {
      if (!e.isTrusted) return;
      if (approvalMenu.hidden) openApprovalMenu();
      else closeApprovalMenu(true);
    });
    on(approvalToggle, 'keydown', e => {
      if (!e.isTrusted || !['ArrowDown', 'ArrowUp'].includes(e.key)) return;
      e.preventDefault();
      openApprovalMenu();
    });
    on(approvalMenu, 'keydown', e => {
      if (!e.isTrusted) return;
      if (e.key === 'Tab') { closeApprovalMenu(true); return; }
      const items = Array.from(approvalMenu.children), index = items.indexOf(root.activeElement);
      const next = { Home: 0, End: items.length - 1, ArrowDown: (index + 1) % items.length,
        ArrowUp: (index + items.length - 1) % items.length };
      if (!Object.hasOwn(next, e.key)) return;
      e.preventDefault();
      items[next[e.key]].focus();
    });
    for (const event of ['pointerdown', 'focusin']) {
      on(root, event, e => {
        if (!approvalMenu.contains(e.target) && !approvalToggle.contains(e.target)) closeApprovalMenu();
      });
      on(document, event, e => {
        if (!e.composedPath().includes(host)) closeApprovalMenu();
      }, {capture:true});
    }
    async function clickTarget() {
      if (approvalMode === 'guide' || !cursor.isArrived() || !target || once.disabled || document.hidden) return;
      const { el, data, name } = target;
      const ok = name === elements.label(el) && elements.safeButton(el);
      if (!ok || data.action !== 'click') {
        lost();
        return;
      }
      once.disabled = true;
      once.hidden = true;
      const selected = target;
      const op = beginControl('click');
      try {
        if (!await prepareControl(op)) {
          if (!closed && selected === target && cursor.isArrived() && elements.safeButton(el)) {
            once.disabled = false;
            once.hidden = false;
          }
          return;
        }
        if (target !== selected || !cursor.isArrived() || !elements.safeButton(el) || name !== elements.label(el)) {
          if (selected === target) lost();
          return;
        }
        if (typeof data.desired === 'boolean' && expandedState(el) === data.desired) {
          changed();
          return;
        }
        selected.clickRequested = true;
        el.click();
        finishControl(op, true);
      } finally {
        finishControl(op, false);
      }
    }
    on(once, 'click', e => { if (e.isTrusted) void clickTarget(); });
    ui = {
      close,
      expectsVoice, receiveVoice, captureEvent:microphone.receive,
      cancelVoice(id) { if (voiceTicket?.requestId === id) voiceTicket = null; },
      showFirstUse() {
        if (!userOpened || quotaDialog?.open || !globalThis.YogiFirstUse || !host.isConnected || panel.inert ||
            document.hidden || agent || arrival || question.value || attachments.busy() || attachments.files().length ||
            root.activeElement !== question) return false;
        firstUse=YogiFirstUse.show({panel,question,closeMenus:closeApprovalMenu});
        return true;
      },
      contextInvalidated() {
        if (closed) return;
        close(undefined,true);
        showUpdateNotice(true);
      },
      resumeAgent(msg) {
        leaveFirstUse();
        unfold();
        const pageError=YogiAgentRunner.documentError(()=>msg.backgroundAuthorized===true);
        if (pageError) { status(YogiAgentRunner.errorMessage(pageError));return {ok:false,pageError}; }
        return {ok:submit(msg.goal,true,msg.runId,msg)};
      },
      deliveryUpdate,
      clearChat(){
        quotaDialog?.hide();
        freeExhaustion=null;
        syncSend();
        dictation?.clear(); chat.clear(); clearModelWork(); attachments.clear(); subjectPicker?.clear(); traceAgent([]); setQuestion(''); chat.refresh();
        void accountControls.check();
      },
      deletedChat:chat.deleted,
      toggle() { if (panel.inert) unfold(true); else close(); },
      expand() { unfold(true); },
      permissionResult(msg) {
        const ticket = routing;
        if (!ticket || ticket.id !== msg.requestId || ticket.url !== location.href || !flow) return;
        if (!msg.granted) {
          releaseRoute();
          status(msg.message || uiText`Chrome 권한 요청이 취소됐어요.`);
        } else if (ticket.choice) {
          ticket.switching = false;
          void moveTo(ticket.choice, ticket);
        } else void withTabs(elements.collect(flow.first, host), 'explicit');
      },
      async beforeNavigating(id) {
        const ticket = routing;
        if (!ticket?.switching || ticket.id !== id || document.hidden) return false;
        const op = beginControl('tab');
        op.ticket = ticket;
        return await prepareControl(op) && routing === ticket;
      },
      leave(id) {
        if (routing?.id !== id) return false;
        routing = null;
        close(id);
        YogiDock.returnToPage(panel.style.getPropertyValue('--cursor'),host.dataset.theme);
        return true;
      },
      abort(id) {
        if (arrival === id) close();
      },
      enter(msg) {
        leaveFirstUse();
        unfold();
        reset();
        indicator.done('tab');
        arrival = msg.requestId;
        const guard = generation;
        void preferencesReady.then(() => {
          if (closed || generation !== guard || arrival !== msg.requestId || location.href !== msg.expectedURL) return;
          if (msg.starter) setQuestion(msg.question);
          const files = msg.attachments || [];
          const started = submit(msg.question, true, msg.requestId, null, msg.starter === true, files);
          if (msg.starter) {
            if (started) { setQuestion(''); attachments.clear(); }
            else if (files.length) attachments.replace(files);
          }
        });
      },
      color: colors.receive,
      theme(value) { themeUpdated = true; receiveTheme(value); },
      reading(value) { readingUpdated = true; receiveReading(value); },
      corner: value => YogiDock.place(root, value),
      approval: receiveApproval,
      model: value => accountControls.apply(value),
    };
    routeFrame = requestAnimationFrame(route);
    if (fromLogo) {
      panel.classList.add('initialFold');
      fold();
      unfold();
    }
    // Keep the destination site's active editor or field when an existing task arrives.
    if (userOpened && !document.hidden) question.focus({ preventScroll: true });
    if (userOpened && globalThis.YogiFirstUse && !document.hidden)
      void message('firstUse').catch(() => {});
    let languageUpdated = false;
    globalThis.YogiI18n?.onChange(() => {
      languageUpdated = true;
      host.lang = globalThis.YogiI18n.language;
      setApproval(approvalMode, approvalReady);
      voice.refresh?.();
      dictation?.refresh?.();
    }, listeners.signal);
    host.lang = globalThis.YogiI18n?.language || 'ko';
    const preferencesReady = (verifiedPreferences ? Promise.resolve(verifiedPreferences) : message('preferences'))
      .then((value) => {
        if (!closed) {
          if (!value?.account?.state) {
            olderWorker=true;
            close(undefined,true);
            showUpdateNotice();
            return;
          }
          if (!languageUpdated) globalThis.YogiI18n?.set(value.language);
          if (!receiveApproval(value) && !approvalReady && !approvalSaving && !approvalSaveFailed)
            approvalNote(uiText`승인 방식을 확인하지 못했어요. 사용할 방식을 다시 선택해 주세요.`);
          if (!themeUpdated) receiveTheme(value.theme || 'system');
          if (!readingUpdated) receiveReading(value);
          colors.receive(value.color,true);
          YogiDock.place(root, value.logoCorner);
          accountControls.apply(value);
        }
      })
      .catch(() => {
        if (!closed) void accountControls.check();
        if (!closed && !approvalReady && !approvalSaving && !approvalSaveFailed)
          approvalNote(uiText`설정을 읽지 못했어요. 이 탭에서는 조작하기 전에 물어봐요.`);
      });
  }
  const receivePanel = (msg, sender, respond) => {
    if (sender.id !== chrome.runtime.id) return;
    if (msg.type==='computerProbe' && !sender.tab) { respond(globalThis.YogiComputerPage?.probe(msg) || {ok:false}); return; }
    if (msg.type === 'routeProbe') {
      respond({url:location.href,title:document.title});
      return;
    }
    if (msg.type === 'showFirstUse') {
      respond({shown:Boolean(ui?.showFirstUse())});
      return;
    }
    if (msg.type === 'voiceCaptureEvent') { respond({ok:!sender.tab && !!ui?.captureEvent(msg)}); return; }
    if (msg.type === 'voiceProbe') { respond({ok:!!ui?.expectsVoice(msg.requestId)}); return; }
    if (msg.type === 'voiceCanceled') { ui?.cancelVoice(msg.requestId); respond({ok:true}); return; }
    if (msg.type === 'voiceResult') {
      Promise.resolve(ui?.receiveVoice(msg)).then(ok => respond({ok:!!ok}), () => respond({ok:false}));
      return true;
    }
    // An old worker may inject the updated companion with its previous scripts list.
    if (!globalThis.YogiAccountUI || !globalThis.YogiAttachments) olderWorker=true;
    if (olderWorker || updateNotice) {
      if (msg.type === 'toggle' && updateNotice) updateNotice.close();
      else if (msg.type === 'toggle' || msg.type === 'expandLogo') showUpdateNotice();
      else { respond({ok:false}); return; }
      respond({ok:true});
      return;
    }
    if (msg.type === 'agentResume') {
      if (msg.expectedURL !== location.href || (document.hidden && msg.backgroundAuthorized !== true) || !msg.runId || !msg.goal) {respond({ok:false});return;}
      const prior = receivedRuns.get(msg.runId);
      if (prior && prior.step >= msg.step) {
        respond({ok:prior.step === msg.step && prior.url === msg.expectedURL && prior.goal === msg.goal});
        return;
      }
      if (!ui) open(false,undefined,false);
      const reply = ui.resumeAgent(msg);
      if (reply.ok) {
        receivedRuns.set(msg.runId,{step:msg.step,url:msg.expectedURL,goal:msg.goal});
        if (receivedRuns.size>32) receivedRuns.delete(receivedRuns.keys().next().value);
      }
      respond(reply);
    } else if (msg.type==='agentDelivery') {
      ui?.deliveryUpdate(msg);
      respond({ok:true});
    } else if (msg.type === 'routeControlStart') {
      if (!ui || location.href !== msg.expectedURL) { respond({ok:false}); return; }
      ui.beforeNavigating(msg.requestId).then(ok => respond({ok}), () => respond({ok:false}));
      return true;
    } else if (msg.type === 'routeReady') {
      const ok = typeof msg.question === 'string' && !!msg.question.trim() && location.href === msg.expectedURL;
      if (ok) incoming = { id:msg.requestId, question:msg.question, url:msg.expectedURL, starter:msg.starter === true };
      respond({ ok });
    } else if (msg.type === 'routeEnter') {
      if (msg.starter && acceptedStart?.id === msg.requestId && acceptedStart.question === msg.question &&
          acceptedStart.url === location.href && msg.expectedURL === location.href) {
        if (incoming?.id === msg.requestId) incoming = null;
        respond({ok:true});
        return;
      }
      const ok = incoming?.id === msg.requestId && incoming.question === msg.question &&
        incoming.starter === (msg.starter === true) && incoming.url === location.href &&
        msg.expectedURL === location.href && document.visibilityState === 'visible';
      if (ok) {
        const ticket = incoming;
        incoming = null;
        const pageError = msg.starter && YogiAgentRunner.documentError();
        if (pageError) { respond({ok:false,pageError}); return; }
        if (!ui) open(false,undefined,false);
        ui.enter(msg);
        if (msg.starter) acceptedStart = ticket;
      }
      respond({ ok });
    } else if (msg.type === 'routeAbort') {
      if (incoming?.id === msg.requestId) incoming = null;
      ui?.abort(msg.requestId);
      respond({ ok: true });
    } else if (msg.type === 'routeLeave') {
      respond({ ok: location.href === msg.expectedURL && !!ui?.leave(msg.requestId) });
    } else if (msg.type === 'routePermissionResult') {
      ui?.permissionResult(msg);
      respond({ ok: true });
    } else if (msg.type === 'expandLogo') {
      if (ui) ui.expand();
      else open(true);
      respond({ok:true});
    } else if (msg.type === 'toggle') {
      if (ui) ui.toggle();
      else open();
      respond({ok:true});
    } else if (msg.type === 'chatAccountChanged') {
      ui?.clearChat();
      respond({ok:true});
    } else if (msg.type === 'chatDeleted') {
      const threads = msg.threadIds || (msg.threadId ? [msg.threadId] : []);
      ui?.deletedChat([...threads,...(msg.runIds || [])]);
      respond({ok:true});
    } else if (msg.type === 'color') {
      // The worker unregisters a document whose message is not answered.
      ui?.color(msg.color);
      respond({ok:true});
    } else if (msg.type === 'language') {
      globalThis.YogiI18n?.set(msg.language);
      respond({ok:true});
    } else if (msg.type === 'theme') {
      if (['system','light','dark'].includes(msg.theme)) {
        lastTheme = msg.theme;
        ui?.theme(msg.theme);
        updateNotice?.theme(msg.theme);
      }
      respond({ok:true});
    } else if (msg.type === 'readingOptions') {
      ui?.reading(msg);
      respond({ok:true});
    } else if (msg.type === 'logoCorner') {
      ui?.corner(msg.corner);
      respond({ok:true});
    } else if (msg.type === 'approvalMode') {
      ui?.approval(msg);
      respond({ok:true});
    }
    else if (msg.type === 'model') {
      ui?.model(msg);
      respond({ok:true});
    }
  };
  inbox.addListener(receivePanel);
  globalThis.__yogiPanelListener = receivePanel;
  globalThis.__yogiLoaded = true;
})();
