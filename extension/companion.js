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
  function mustStay(q) {
    return /(?:새|다른)\s*탭(?:을|은)?\s*(?:열|띄우|만들)지\s*(?:말|마|않)|다른\s*탭(?:은|으로)?\s*말고|(?:현재|지금|이)\s*(?:브라우저\s*)?(?:탭|페이지|화면)(?:\s*(?:에서|안에서))?(?:만(?![가-힣])|만(?:은|을|으로|요|이라도)(?![가-힣])|\s+만(?=[\s,.!?]|$)(?!\s*(?:원|명|개|건|번|점|보|년|달러|[\d천백])))|탭(?:을|은)?\s*(?:바꾸|옮기|전환하|이동하|변경하)지\s*(?:말|마|않)|다른\s*탭(?:으로|에)?\s*(?:가|이동하|전환하)지\s*(?:말|마|않)|\bstay (?:on|in) (?:this|the current) tab\b|\b(?:only (?:on|in) (?:this|the current) tab|(?:this|current) tab only)\b|\b(?:do not|don['’]t) (?:switch|change|leave|move to another|open (?:a )?new) tabs?\b/iu.test(q);
  }
  function requestUuid() {
    if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    const b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 15) | 64;
    b[8] = (b[8] & 63) | 128;
    const hex = Array.from(b, (v) => v.toString(16).padStart(2, '0')).join('');
    return [hex.slice(0,8), hex.slice(8,12), hex.slice(12,16), hex.slice(16,20), hex.slice(20)].join('-');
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
        color-scheme:light;--paper:var(--yj-paper);--ink:var(--yj-ink);--muted:var(--yj-muted);
        --line:var(--yj-line);--edge:var(--yj-edge);--surface:var(--yj-surface);--hover:var(--yj-hover);--focus:var(--yj-focus);
        --primary:var(--ink);--on-primary:var(--paper);--danger:#943c37;--danger-hover:#faeeec;
        --progress:#587969;--voice-on:#dfefe6;--voice-ink:#175d3a;--shadow:var(--yj-shadow);
        position:fixed;right:18px;bottom:18px;width:min(406px,calc(100vw - 24px));max-height:calc(100dvh - 38px);
        display:flex;flex-direction:column;overflow:hidden;pointer-events:auto;background:var(--paper);color:var(--ink);
        border:1px solid var(--edge);border-radius:16px;box-shadow:var(--shadow);
        font:16px/1.55 system-ui,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;text-align:left;letter-spacing:-.02em
      }
      :host([data-theme-resolved="dark"]) .panel{
        color-scheme:dark;--danger:#ffb1a8;--danger-hover:#502f2c;
        --progress:#a3b9a7;--voice-on:#274638;--voice-ink:#b8e7c5
      }
      .panel :where(button,input,textarea,select){font:inherit;color:inherit}
      .panel button,.panel summary{cursor:pointer}
      .panel :is(button,a,summary,select,textarea,[tabindex]):focus-visible{outline:2px solid var(--focus);outline-offset:-2px}
      .panel button:disabled{opacity:.5;cursor:default}
      .panel h2{margin:0 0 14px;font-size:21px;line-height:1.35;letter-spacing:-.045em}
      .panel header,.identity,.tools,.choices,.foot,.voiceBar,.chatArchiveTitle,.chatDeleteActions,.taskRow{display:flex;align-items:center;gap:7px}
      .panel header,.foot,.chatArchiveTitle{justify-content:space-between}
      .panel header{flex:none;min-height:48px;padding:4px 10px 4px 14px;background:var(--paper);border-bottom:1px solid var(--line)}
      .panel .tools .icon span{display:none}
      .identity{gap:3px;min-width:0;flex:none}.identity b{font-size:20px;letter-spacing:-.07em}.anchor{width:36px;height:38px;flex:none}
      .tools{gap:1px;min-width:0}.tools .icon{display:inline-flex;align-items:center;justify-content:center;gap:4px;min-width:35px;min-height:40px;border:0;background:transparent;border-radius:6px;padding:0 7px;color:var(--muted);font-size:14px;font-weight:550;white-space:nowrap}
      .tools .minimize,.tools .close{font-size:21px;font-weight:400}
      .tools .icon:hover,.panel .chatRow:hover,.approvalToggle:hover{background:var(--hover);color:var(--ink)}
      .tools .icon[aria-expanded=true],.approvalToggle[aria-expanded=true]{color:var(--ink);background:var(--hover)}
      .tools svg,.voiceMic svg{width:18px;height:18px;flex:none}
      .panelBody,.firstUse{flex:0 1 auto;min-height:0;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin}
      .panelBody{padding:15px 18px 9px}
      .planSummary{display:grid;gap:3px;margin:0 0 16px;line-height:1.4;overflow-wrap:anywhere}
      .planSummary strong{font-size:14px;font-weight:600;font-variant-numeric:tabular-nums}.planSummary small{color:var(--muted);font-size:12px}
      .planSummary progress{width:100%;height:4px;appearance:none;overflow:hidden;border:0;border-radius:4px;background:var(--line)}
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
      .chatTurn{display:grid;gap:10px;min-width:0}
      .chatUser{justify-self:end;max-width:92%;padding:8px 12px;background:var(--surface);border-radius:16px 16px 4px 16px}
      .chatAssistant{align-self:stretch}.chatAssistant p{margin:0 0 4px}
      .chatSteps,.agentTrace{color:var(--muted);font-size:14px}.chatSteps summary,.agentTrace summary{padding:5px 0}
      .chatSteps pre,.chatSteps p{white-space:pre-wrap;margin:5px 0}.agentTrace ol{margin:5px 0;padding-left:22px}
      .chatArchiveTitle h2{margin:0}.allChats{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:0 4px}.allChats>.chatHint{grid-column:1/-1}
      .chatDeleteRow,.chatClearHistory,.chatCancelDelete,.chatConfirmDelete,.link{min-height:40px;padding:6px 9px;border:0;border-radius:5px;background:none;font-size:14px}
      .panel :is(.chatDeleteRow,.chatClearHistory){color:var(--danger)}.panel :is(.chatDeleteRow,.chatClearHistory):hover{background:var(--danger-hover)}
      .chatDeleteBox,.writer{margin:9px 0;padding:12px;border:1px solid var(--line);border-radius:7px;overflow-wrap:anywhere}
      .chatDeletePrompt,.chatDeleteNotice{margin:0 0 8px;font-size:15px;overflow-wrap:anywhere}.chatDeleteNotice:empty{margin:0}.chatDeletePrompt{max-height:min(22vh,7em);overflow:auto}
      .chatDeleteActions{justify-content:flex-end}.panel .chatConfirmDelete{background:var(--danger);color:var(--paper)}
      .voiceBar,.choices,.foot{flex-wrap:wrap}.voiceBar:has(button:not([hidden])),.choices:has(button:not([hidden])){margin:7px 0}
      .approvalToggle,.voiceBar button,.planButtons button,.choices button{min-height:40px;padding:6px 10px;border:1px solid var(--line);border-radius:6px;background:var(--paper);font-weight:550}
      .panel .choices .cta{background:var(--primary);color:var(--on-primary);border-color:var(--primary)}
      .panel :is(.secondary,.voiceBar button,.planButtons button,.tourBack,.tourSkip):hover{background:var(--hover)}
      .draft{border:1px solid var(--edge);border-radius:6px;padding:6px;background:var(--paper)}
      .draft{display:block;width:100%;min-height:64px;margin:5px 0;resize:vertical;white-space:pre;tab-size:4;font:14px/1.5 ui-monospace,monospace}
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
      .approvalMenu{display:grid;gap:2px;margin:5px 0;padding:4px;max-height:min(40dvh,270px);overflow:auto;overscroll-behavior:contain}
      .approvalMenu button{position:relative;display:grid;gap:1px;width:100%;min-height:43px;padding:7px 28px 7px 9px;background:none;border:0;border-radius:5px;text-align:left;line-height:1.45}
      .approvalMenu button:is(:hover,[aria-checked=true]){background:var(--surface)}.approvalMenu button[aria-checked=true]::after{content:'';position:absolute;right:12px;top:50%;width:9px;height:5px;border:solid currentColor;border-width:0 0 2px 2px;transform:translateY(-65%) rotate(-45deg)}
      .approvalMenu small{font-size:14px;color:var(--muted)}
      .historyWarning,.voiceNote{color:var(--muted);font-size:14px;margin:4px 0 8px;overflow-wrap:anywhere}
      .chatWorkspace:has(.chatArchive:not([hidden])) .followups{display:none}
      .composerArea{flex:none;max-height:52dvh;overflow:auto;overscroll-behavior:contain;padding:6px 13px 13px;background:var(--paper)}
      .composerArea form{display:grid;grid-template-columns:minmax(0,1fr);gap:6px;padding:8px;border:1px solid var(--edge);border-radius:16px;background:var(--paper);box-shadow:var(--shadow)}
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
      .composerTools :is(.attachConnection,.attachFile,.subjectPick,.voiceMic,.send){display:grid;place-items:center;flex:none;width:38px;height:38px;padding:0;border:0;border-radius:50%;background:transparent;color:var(--muted)}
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
      .composerTools :is(.attachConnection,.attachFile,.subjectPick,.voiceMic):hover{background:var(--hover);color:var(--ink)}
      .composerTools .voiceMic[aria-pressed=true],.voiceBar button[aria-pressed=true]{background:var(--voice-on);color:var(--voice-ink)}
      .visuallyHidden{position:absolute;width:1px;height:1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
      .taskCard{margin:0 0 8px}
      .taskCard:has(.taskRow .status[hidden]):has(.stopTask[hidden]):has(.motionApproval[hidden]):has(.taskChoices[hidden]){display:none}
      .taskCard:has(:is(.motionApproval,.taskChoices):not([hidden])){
        padding:12px 14px;border:1px solid var(--line);border-radius:16px;background:var(--surface);
        animation:yj-card-in 180ms ease-out
      }
      .taskCard .choices:has(button:not([hidden])){margin:10px 0 0;gap:8px}
      .taskCard .choices button{max-width:100%;overflow-wrap:anywhere;border-radius:8px}
      .taskCard:has(:is(.motionApproval,.taskChoices):not([hidden])) .status::before{display:none}
      .taskRow{justify-content:space-between;gap:10px}
      @keyframes yj-card-in{from{opacity:.4;transform:translateY(2px)}}
      @media(prefers-reduced-motion:reduce){.taskCard:has(:is(.motionApproval,.taskChoices):not([hidden])){animation:none}}
      .taskRow:has(.status[hidden]):has(.stopTask[hidden]),.taskRow:has(.stopTask[hidden]) .taskLabel,.taskRow:has(.status:not([hidden])) .taskLabel{display:none}
      .taskLabel{display:flex;align-items:center;font-size:15px;font-weight:600}
      .working .taskRow :is(.taskLabel,.status)::before{content:'';display:inline-block;width:5px;height:5px;margin:0 19px 2px 2px;flex:none;border-radius:50%;color:var(--progress);background:currentColor;box-shadow:6px 0 currentColor,12px 0 currentColor;animation:yogi-wait 1.2s ease-in-out infinite alternate}
      @keyframes yogi-wait{to{opacity:.45;transform:translateY(-2px)}}
      @media(prefers-reduced-motion:reduce){.working .taskRow :is(.taskLabel,.status)::before{animation:none}}
      .panel .status{margin:0;max-height:min(22dvh,8em);overflow:auto;white-space:pre-line;overflow-wrap:anywhere;font-size:var(--yj-guide-size,18px)}
      .panel .stopTask{display:inline-flex;align-items:center;gap:6px;align-self:flex-start;flex:none;min-height:40px;padding:5px 10px;border:1px solid var(--edge);border-radius:6px;background:var(--paper);color:var(--danger);font-weight:600}.stopTask::before{content:'';width:9px;height:9px;border-radius:1px;background:currentColor}
      .historyOpen .panelBody>:not(.chatWorkspace),.historyOpen .composerArea,.tourOpen .chatNew,.tourOpen .chatHistory{display:none!important}
      .firstUse{padding:16px}.tourTop,.tourNav{display:flex;align-items:center;justify-content:space-between;gap:8px}
      .tourCount{color:var(--muted);font-size:14px}.tourTitle:focus{outline:none}.tourBody{font-size:var(--yj-guide-size,18px);line-height:1.55;overflow-wrap:anywhere}
      .firstUse :is(.tourSkip,.tourBack,.tourNext,.tourExample){min-height:44px;padding:6px 12px;border:0;border-radius:8px;background:var(--surface);font-weight:600}
      .firstUse .tourNext{margin-left:auto;background:var(--primary);color:var(--on-primary)}.tourExample{width:100%;text-align:left}.tourNav{border-top:1px solid var(--line);margin-top:15px;padding-top:8px}
      @media(max-width:380px){.tools .icon{min-width:32px;padding:0 4px}.panel header{padding-inline:7px}.composerTools .foot .approvalToggle>svg:first-child{display:none}}
      @media(max-width:320px){.tools .chatHistory span,.tools .chatNew span{display:none}.composerTools :is(.attachConnection,.attachFile,.subjectPick,.send){height:36px;width:36px}.panelBody,.firstUse{padding-inline:11px}}
      @media(max-height:350px){.panel{max-height:calc(100dvh - 20px)}.panel header{min-height:38px;padding-block:0}.panelBody,.firstUse{padding-block:6px}.composerArea{max-height:48dvh;padding-block:4px}.panel .status{max-height:18dvh}}
      @media(max-height:200px){.panel{overflow:auto}.panelBody,.firstUse,.composerArea{flex:none;max-height:none;overflow:visible}}
      /* While Yogi acts, a growing conversation must not cover the page controls it is about to use. */
      @media(min-height:520px){.panel.working{max-height:min(calc(100dvh - 38px),max(46dvh,340px))}}
      @media(forced-colors:active){.composerArea form,.panel,.panel .send,.panel .stopTask{border:1px solid ButtonText}.working .taskRow :is(.taskLabel,.status)::before{color:CanvasText}}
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
      .panel.tourOpen>:not(header):not(.firstUse):not(.feedbackLink){display:none!important}
      .panel[inert] *{pointer-events:none!important}
      /* The live cursor positions itself with inline visibility; folding takes precedence. */
      .panel[inert]:not(.working)~[data-yj-cursor]{visibility:hidden!important}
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
            <h2>무엇을 하고 싶으세요?</h2>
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
          <div class="choices"><button class="cta writeApply" type="button">여기에 입력</button></div>
        </section>
        <p class="taskPlan" hidden></p>
        <details class="agentTrace" hidden><summary>작업 기록</summary><ol></ol></details>
        <div class="choices"><button class="secondary retry" hidden>다시 찾기</button></div>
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
        <div class="taskCard">
          <div class="taskRow">
            <span class="taskLabel">작업 진행 중</span>
            <p class="status" role="status" id="yj-task-question" hidden></p>
            <button class="stopTask" type="button" hidden>멈추기</button>
          </div>
          <div class="choices motionApproval" role="group" aria-labelledby="yj-task-question" hidden><button type="button" class="cta allowMove">이번만 허용</button><button type="button" class="secondary skipMove">취소</button></div>
          <div class="choices taskChoices" role="group" aria-labelledby="yj-task-question" hidden></div>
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
          <textarea class="question" id="yj-question" rows="1" maxlength="1000" placeholder="여기에 요청을 적어 주세요" autocomplete="off" aria-describedby="yj-compose-help"></textarea>
          <span id="yj-compose-help" class="visuallyHidden">Enter로 보내기, Shift와 Enter로 줄 바꾸기</span>
          <div class="composerTools">
            <button class="subjectPick" type="button" title="화면에서 선택" aria-label="화면에서 선택"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M3 9V4h5m8 0h5v5M3 15v5h5m13-5v5h-5M9 9l6 3-3 1-1 3z"/></svg></button>
            <button class="attachConnection" type="button" hidden title="연결한 앱에서 첨부" aria-label="연결한 앱에서 첨부"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="m10 13 4-4m-4 6-2 2a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0m0 2 2-2a4 4 0 0 1 6 6l-4 4a4 4 0 0 1-6 0" transform="translate(1 -1)"/></svg></button>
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
      section{position:fixed;right:14px;bottom:14px;width:min(320px,calc(100vw - 28px));box-sizing:border-box;padding:16px;pointer-events:auto;background:var(--yj-paper,#fff);color:var(--yj-ink,#1b1b1c);border:1px solid var(--yj-line,#e1e1e3);border-radius:16px;box-shadow:var(--yj-shadow);font:14px/1.5 system-ui,sans-serif}
      p{margin:8px 0 12px}button{font:inherit;color:inherit;background:var(--yj-surface,#f6f6f7);border:1px solid var(--yj-line,#e1e1e3);border-radius:8px;min-height:40px;padding:6px 12px;cursor:pointer}button:focus-visible{outline:2px solid var(--yj-focus,#405dba)}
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
    // editing. Keep text-field events local.
    for (const type of ['keydown', 'keypress', 'keyup', 'beforeinput', 'input',
      'compositionstart', 'compositionupdate', 'compositionend']) {
      on(root, type, e => {
        if (e.target.matches?.('input, textarea')) e.stopPropagation();
      });
    }
    const anchor = $('.anchor'),
      question = $('.question'),
      siteAccess = $('.siteAccess');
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
      currentURL = location.href;
    let info = { model: '' },
      lastQuestion = '',
      closed = false;
    let memberState = 'loading', canUseAI = false;
    let attachments, freeExhaustion = null, pendingReply = null;
    const syncSend = () => { $('.send').disabled = !pendingReply && ((!canUseAI && !freeExhaustion) || !!attachments?.busy()); };
    attachments = YogiAttachments.bind({button:$('.attachFile'),input:$('.fileInput'),
      list:$('.yogi-file-list'),note:$('.yogi-file-note'),onChange:syncSend});
    const attachConnection = $('.attachConnection');
    on(attachConnection, 'click', async event => {
      if (!event.isTrusted || attachConnection.hidden || attachments.busy()) return;
      try { await message('planPickResource', {observedURL:location.href}); }
      catch (error) { status(error.message, false); }
    });
    const subjectPicker=globalThis.YogiSubjectSelection?.attach({root,host,on,signal:listeners.signal,
      ask:(goal,mode)=>askFromPanel(goal,false,mode),notice:text=>status(text,false)});
    let modelRevision = -1;
    let approvalMode = 'ask';
    let approvalReady = false;
    let savedApproval = null, approvalSaving = false, approvalSaveFailed = false;
    const approvalToggle = $('.approvalToggle'), approvalMenu = $('.approvalMenu');
    let dictation;
    let writing = null, applying = null;
    const indicator = YogiControlIndicator.create(root, stopRequested);
    let control = null;
    let arrival = null, agent = null, delivery = null;
    let motionDecision = null;
    let routeFrame = 0;
    const cursor = YogiCursor.create({root});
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
      if (!requested && (!quotaPanelOpened || preserveGuidance || writing ||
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
        attachConnection.hidden = !['pro','max'].includes(memberState);
        freeExhaustion=accountControls.freeExhaustion || null;
        canUseAI=['free','pro','max'].includes(memberState) && Boolean(value.account.defaultModel) &&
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
      canRevise:()=>canUseAI && modelRevision>=0,
      cancelCommand(){ reset(); arrival=incoming=null; voice.stop(); }, revise:reviseDictation});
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
      const choices = YogiFollowups.choose(rows,previous);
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
    let savingWork = false;
    function askFromPanel(text, fromComposer = false, subjectMode) {
      if (closed || document.hidden) return;
      if (pendingReply && !subjectMode) {
        if (pendingReply(text)) setQuestion('');
        return;
      }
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
      const savedWork = globalThis.YogiRoutines?.parse(goal);
      const parallelWork = !!(agent || delivery && !delivery.terminal) && memberState === 'max';
      if (savedWork || parallelWork) {
        if (savedWork?.error) { status(savedWork.error); return; }
        if (files.length || subjectMode) { status(uiText`별도 작업에는 요청 문장을 보내 주세요. 파일과 선택한 영역은 현재 탭에서 사용할 수 있어요.`); return; }
        if (savingWork) return;
        savingWork = true;
        void message('workCreate',{goal,observedURL:location.href,parallel:parallelWork}).then(result => {
          if (!closed) { if (question.value.trim()===goal) setQuestion(''); status(result.message); }
        }).catch(error=>{ if (!closed) status(error.message); }).finally(()=>{ savingWork = false; });
        return;
      }
      const selected=subjectPicker?.reference(subjectMode,goal);
      if (selected && !(selected.excerpt || selected.read)().length) {
        status(uiText`지금 그 항목이 보이지 않아요. 다시 나타나면 누르거나 원하는 항목을 새로 선택해 주세요.`,false); return;
      }
      if (selected?.mode==='act' && selected.read().filter(row=>row.control).length!==1) {
        status(uiText`대신 누를 버튼 하나를 선택하거나 원하는 작업을 적어 주세요.`,false); return;
      }
      if (submit(goal, {files, subject:selected})) {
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
      arrival = incoming = null;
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
      arrival = incoming = null;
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
      info = next;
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
      const active = !!(agent || control || writing || delivery && !delivery.terminal);
      reset();
      incoming = arrival = null;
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
        if (approvalMode !== savedApproval.mode && (agent || control || writing))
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
    let hasCursorColor = false;
    function setColor(hex, initial = false) {
      if (closed || (initial && hasCursorColor) || typeof hex !== 'string' || !/^#[a-f0-9]{6}$/i.test(hex)) return;
      hasCursorColor = true;
      const color = hex.toUpperCase();
      cursor.color(color);
      YogiDock.color(logo, color);
      indicator.color(color);
      $('.panel').style.setProperty('--cursor', color);
    }
    function showAgentPhase(run, phase) {
      if (!run || agent!==run || run.controller.signal.aborted) return;
      run.phase=phase;
      if (approvalReady && !document.hidden) indicator.phase(phase);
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
    function beginControl(kind, run = null) {
      stopControl();
      control = { kind, controller:new AbortController(), run, url:location.href, ready:false };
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
      motionDecision?.(false);
      stopControl();
      indicator.hide();
      generation++;
      panel.classList.remove('away');
      applying = null;
      writing = null;
      $('.writer').hidden = true;
      $('.draft').value = '';
      $('.retry').hidden = true;
    }
    function reset(handoffRunId) {
      preserveGuidance = false;
      dictation?.stop();
      invalidate(handoffRunId);
      cursor.idle(anchor);
    }
    function fail(error) {
      status(error.message || uiText`다시 시도해 주세요.`);
      $('.retry').hidden = false;
    }
    on($('.allowMove'), 'click', e => { if (e.isTrusted) motionDecision?.(true); });
    on($('.skipMove'), 'click', e => {
      if (e.isTrusted && motionDecision) { reset(); status(uiText`요청을 취소했어요.`); }
    });
    function labelPosition(mark) {
      const replacing = mark.end > mark.start || (mark.range && !mark.range.collapsed);
      $('.writeLabel').textContent = mark.name + (replacing ? uiText` · 선택한 글 바꾸기` : uiText` · 입력할 내용`);
    }
    function preview(mark, text, automatic = false) {
      if (!typing.current(mark)) throw Error(uiText`입력칸이 바뀌었어요. 현재 화면에서 다시 요청해 주세요.`);
      writing = mark;
      $('.writer').hidden = false;
      labelPosition(mark);
      $('.draft').value = text;
      $('.writeApply').disabled = !text || !mark.field;
      $('.writeApply').hidden = approvalMode === 'guide';
      const canAutoWrite = () => automatic && automaticMode() && !panel.inert && !!text &&
        (approvalMode === 'browser' || (mark.el.matches('input, textarea') && mark.before === ''));
      const inGuide = approvalMode === 'guide';
      panel.classList.remove('away');
      const box = panel.getBoundingClientRect(), field = mark.el.getBoundingClientRect();
      if (box.left < field.right && box.right > field.left && box.top < field.bottom && box.bottom > field.top)
        panel.classList.add('away');
      const guard = generation;
      cursor.guide(mark.el, {
        text:inGuide ? uiText`이곳에 입력하세요.` : uiText`이곳에 입력할게요.`,
        reason:inGuide ? uiText`필요한 내용을 초안에서 복사해 직접 넣을 수 있어요.` :
          canAutoWrite() ? uiText`요청한 내용을 이 위치에 입력해요.` : uiText`내용을 확인하고 ‘여기에 입력’을 누르세요.`,
        onArrive:() => {
          if (writing === mark && guard === generation && $('.draft').value === text && canAutoWrite()) void applyWriting();
        }
      });
      status('');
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
      panel.classList.remove('working');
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
        if (h.decision) Object.assign(li.dataset,h.decision);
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
      const result = await message('agentStep', {taskId:run.id,payload,viewportMap,layoutMap,observedURL,expectedModelRevision:run.revision,backgroundAuthorized:run.backgroundAuthorized && payload.actor!=='user'});
      run.controller.signal.throwIfAborted();
      if (typeof result.usedImage === 'boolean') host.dataset.yogiObservation = result.usedImage ? 'elements-and-image' : 'elements';
      return result.answer;
    }
    function pointAgent(hit, answer, signal, stillMatches, reacquire) {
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
        cursor.guide(el, {text:answer.guide, reason:reacquire ? '' : answer.reason, stillMatches,reacquire,
          onLost:() => done(Error(uiText`안내하던 대상이 사라졌어요.`)), onArrive:() => {
          if (!settled && !signal.aborted) narrate(reacquire ? answer.guide : [answer.guide, answer.reason].filter(Boolean).join(' '));
          done();
        }});
      });
    }
    function askForChoice(run, prompt, options, limit, buttonsOnly=false) {
      const signal=run.controller.signal;
      signal.throwIfAborted();
      const choices=$('.taskChoices'), placeholder=question.placeholder, readOnly=question.readOnly;
      showAgentPhase(run,'choice');
      if (!document.hidden) unfold();
      status(prompt);
      question.readOnly=buttonsOnly;
      question.placeholder=buttonsOnly ? '' : uiText`답변을 입력해 주세요`;
      return new Promise((resolve,reject)=>{
        const cleanup=()=>{
          signal.removeEventListener('abort',cancel);
          pendingReply=null;
          choices.replaceChildren();
          choices.hidden=true;
          question.placeholder=placeholder;
          question.readOnly=readOnly;
          syncSend();
        };
        const cancel=()=>{ cleanup(); reject(signal.reason); };
        const answer=text=>{
          if (document.hidden || agent!==run || signal.aborted || typeof text!=='string') return false;
          const value=text.trim();
          if (!value || value.length>limit || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)) {
            status(value.length>limit ? uiText`답변은 ${limit}자 이내로 적어 주세요.` : prompt,false);
            return false;
          }
          cleanup();
          showAgentPhase(run,'checking');
          resolve(value);
          return true;
        };
        pendingReply=buttonsOnly ? ()=>false : answer;
        syncSend();
        signal.addEventListener('abort',cancel,{once:true});
        choices.replaceChildren(...options.map(label=>{
          const button=document.createElement('button');
          button.type='button';
          button.className='secondary';
          button.textContent=label;
          button.addEventListener('click',event=>{ if (event.isTrusted) answer(label); });
          return button;
        }));
        choices.hidden=!options.length;
        if (!document.hidden && !question.value) (choices.firstElementChild || question).focus({preventScroll:true});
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
        'manual-verification':uiText`목적지 탭에서 사람 확인을 마친 뒤 작업 계속하기를 눌러 주세요.`,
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
      async function waitForManual(prompt,progress={}) {
        run.manualWaiting=true;
        try {
          if (run.backgroundAuthorized && !run.subject) {
            await message('manualWait',{runId:run.id,goal:run.goal,observedURL:location.href,
              publicReturn:YogiPageAgent.publicNavigationURL(location.href)===location.href,
              step:progress.step ?? resume?.step ?? 0,history:progress.history ?? resume?.history ?? [],
              priorKeys:progress.priorKeys ?? resume?.priorKeys,userAnswers:progress.userAnswers ?? resume?.userAnswers,
              ...(run.attachments?.length ? {attachments:run.attachments} : {})});
            signal.throwIfAborted();
            run.manualPersisted=true;
          }
          const label=uiText`작업 계속하기`;
          await askForChoice(run,prompt,[label],label.length,true);
          if (run.manualPersisted) {
            await message('manualFinished',{runId:run.id,goal:run.goal});
            run.manualPersisted=false;
          }
        } finally { run.manualWaiting=false; }
      }
      async function perform(action, execute, nav) {
        const kind = ({replace:'type',press:'key',open_tab:'tab'})[action] || action;
        const op = beginControl(kind, run);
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
      let computerControl=false, computerLanguage, searchHome;
      await preferencesReady;
      signal.throwIfAborted();
      {
        const prefs = await message('preferences');
        run.plan=prefs.account?.state;
        computerControl=prefs.computerControl===true;
        searchHome=prefs.searchHome;
        computerLanguage=globalThis.YogiI18n?.resolve(prefs.language) || 'ko';
        signal.throwIfAborted();
        if (!['free','pro','max'].includes(prefs.account?.state) || !prefs.account.defaultModel) throw Error(uiText`이용권에 포함된 AI의 준비 상태를 확인해 주세요.`);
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
      if (!resume || resume.newTurn) await saveHistory(run,'historyStart',{question:run.goal,threadId:resume?.threadId || run.threadId});
      const conversation = resume || run.threadId !== run.id ? await chat.resume(run.id) : [];
      if (!conversation.length && resume?.newTurn && resume.previousTurn) conversation.push(resume.previousTurn);
      signal.throwIfAborted();
      const log = resume?.history || [];
      traceAgent(log);
      while (YogiAgentRunner.documentError(current)?.source==='verification') {
        await waitForManual(uiText`사이트에서 사람 확인을 요청했어요. 사이트에서 확인을 마친 뒤 계속해 주세요.`);
        signal.throwIfAborted();
      }
      if (resume?.stopAfterNavigation && resume.expectedURL===location.href) {
        const outcome=uiText`선택한 항목을 눌러 ${location.hostname} 페이지로 이동했어요.`;
        status(''); narrate(outcome); await saveHistory(run,'historyOutcome',{outcome}); return;
      }
      const explicit = YogiDestinations.explicitURLs(run.goal);
      const allowNewTabs = !mustStay(run.goal);
      const destination = allowNewTabs && !resume && !run.startedHere && !run.attachments.length && explicit.length===1 && explicit[0];
      const freshTab = /(?:새|새로운)\s*탭|\bnew tab\b/iu.test(run.goal);
      if (approvalMode === 'guide' && destination && (freshTab || destination!==location.href)) {
        const guide=uiText`요청한 주소를 열어 주세요. ${destination}`;
        preserveGuidance=true;
        status(guide); await saveHistory(run,'historyOutcome',{outcome:guide}); return;
      }
      const page = YogiPageAgent.create({host,signal,backgroundAllowed:background,subject:run.subject});
      const mode=approvalMode==='guide' && run.subject?.mode==='act' ? 'ask' : approvalMode;
      const computer=computerControl && run.backgroundAuthorized && globalThis.YogiComputerPage
        ? observation=>YogiComputerPage.run({...observation,page,goal:run.goal,id:run.id,current,signal,control:perform,language:computerLanguage,
          send:(type,data)=>message(type,{...data,...(observation.userAnswers?.length ? {userAnswers:observation.userAnswers} : {}),runId:run.id,goal:run.goal,language:computerLanguage,
            observedURL:location.href,expectedModelRevision:run.revision}),
          report:(action,name)=>status(computerLanguage==='en'? (action==='drag'?'Dragging on ':action==='move'?'Moving to ':'Clicking ')+name :
            (action==='drag'?'드래그하고 있어요 · ':action==='move'?'커서를 옮기고 있어요 · ':'클릭하고 있어요 · ')+name)})
        : undefined;
      const result = await YogiAgentRunner.run({goal:run.goal,runId:run.id,history:log,conversation,attachments:run.attachments,step:resume?.step || 0,plan:run.plan,
        verifiedArrival:!!resume && resume.expectedURL===location.href,priorKeys:resume?.priorKeys,subjectMode:run.subject?.mode,computer,
        page, signal,current,mode,guideOnly:mode === 'guide',
        readElements:(observationId,ids)=>message('decisionElements',{runId:run.id,goal:run.goal,observationId,ids,
          backgroundAuthorized:run.backgroundAuthorized,observedURL:location.href,expectedModelRevision:run.revision}),
        assess:payload=>decideAgent(run,payload),
        userAnswers:resume?.userAnswers,
        waitForManual,
        async askUser(prompt,options,limit) {
          const reply=await askForChoice(run,prompt,options,limit);
          signal.throwIfAborted();
          await saveHistory(run,'historyReply',{replyId:requestUuid(),guide:prompt,reason:uiText`사용자 선택`+' · '+reply,action:'ask_user'});
          return reply;
        },
        authorize:agentApproval,point:pointAgent,
        expectRoute:nav=>run.route.allow(nav),
        async decide(payload,icons,layout) {
          const answer = await decideAgent(run,payload,icons,layout);
          signal.throwIfAborted();
          run.observedChoices = payload.candidates;
          const chosen = payload.candidates.find(row => row.id === answer.targetId);
          if (chosen) run.lastChoice = chosen;
          const plan = $('.taskPlan');
          plan.hidden = !chosen || !automaticMode() || !!run.subject || YogiAgentRunner.asksForControlLocation?.(run.goal);
          if (!plan.hidden) plan.textContent = [answer.guide, answer.reason].filter(Boolean).join(' ');
          // A recalled quote becomes conversation history after the runner verifies it.
          if (!['recall','done','ask_user'].includes(answer.action)) {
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
        allowNewTabs, tabDestinations:allowNewTabs && !run.subject ? [
          ...YogiDestinations.recoveryDestinations(resume?.navigationRecovery,location.href),
          ...YogiDestinations.tabDestinations(run.goal,location.href,searchHome).filter(site => !resume?.navigationRecovery || !site.searchHome),
        ].filter((site,index,all)=>all.findIndex(other=>other.url===site.url)===index) : [],
        async waitForNavigation(nav, signal, sourceURL) {
          showAgentPhase(run,'loading');
          let nextCheck=performance.now()+3500, quiet=0;
          do {
            signal.throwIfAborted();
            // Loading and permission receipts already mean Chrome has bound the
            // click to a child. The worker owns delivery, even on a slow site.
            if (delivery?.runId===run.id && delivery.state) return 'handoff';
            if (document.hidden && !background()) return 'handoff';
            const arrived=location.href!==sourceURL || !nav.sameOriginClick && location.href===nav.url;
            if (!run.route.accepts(location.href)) throw Error(uiText`요기가 누른 링크와 다른 화면으로 이동해 작업을 멈췄어요.`);
            if (!nav.newTab && arrived) {
              if (!run.route.unsettled(location.href)) {
                currentURL=location.href;
                return 'same-document';
              }
              // The address is not the clicked destination. A page that is being left can rewrite
              // its own address first, so ask whether the clicked navigation is still loading.
              const loading=await message('agentNavigationPending',{runId:run.id}).catch(()=>({pending:false}));
              signal.throwIfAborted();
              if (delivery?.runId===run.id && delivery.state) return 'handoff';
              if (loading.pending) quiet=0;
              else if (++quiet>=5) {
                if (!run.route.arrive(location.href)) throw Error(uiText`요기가 누른 링크와 다른 화면으로 이동해 작업을 멈췄어요.`);
                currentURL=location.href;
                return 'same-document';
              }
              await new Promise(resolve => setTimeout(resolve, 120));
              continue;
            }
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
            showAgentPhase(run,'choice');
            $('.taskLabel').textContent = uiText`내 차례`;
          } else if (!control && !motionDecision && typeof update.recovering === 'boolean') {
            $('.taskLabel').textContent = uiText`작업 진행 중`;
            showAgentPhase(run, update.recovering ? 'recovery' : 'checking');
          }
        }});
      signal.throwIfAborted();
      indicator.hide();
      $('.taskPlan').hidden = true;
      if (result.status !== 'guidance' && !result.holdPointer) cursor.idle(anchor);
      preserveGuidance = !!result.holdPointer || result.status==='guidance' || result.status==='handoff';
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
    function submit(q, {arrivedId = null, resumed = null, startedHere = false, files = [], subject = null} = {}) {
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
      if (resumed) {
        chat.clear();
        // Its conversation row already exists, so a stop before the first step is still recorded.
        run.historyStarted=true;
        run.route.settle(5000);
      }
      Object.assign(run,chat.begin(run.id,q));
      status('');
      agent = run;
      panel.classList.add('working');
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
          panel.classList.remove('working');
          $('.stopTask').hidden = !delivery || delivery.terminal;
          if (!closed) {
            showFreeExhaustion();
            void accountControls.check();
          }
        }
      });
      return true;
    }
    function close(event, replacingPanel=false) {
      if (closed) return;
      closed = true;
      quotaDialog?.destroy();
      dictation?.clear();
      const pagehide = event?.type === 'pagehide';
      stopAgent(pagehide && (agent?.transferring || agent?.manualPersisted || (delivery && !delivery.terminal)));
      if (pagehide) clearDelivery();
      attachments.clear();
      voice.close();
      incoming = null;
      if (!replacingPanel) void message('closed', {pagehide}).catch(() => {});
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
      if (agent?.manualPersisted && location.href!==currentURL) {
        // A manual login may change an SPA route. A fresh panel must explicitly reclaim the saved task.
        stopAgent(true); close(undefined,true); open(false,undefined,false); return;
      }
      if (location.href!==currentURL) subjectPicker?.clear();
      if (location.href!==currentURL && (!document.hidden || backgroundAllowed(agent)) && agent?.route.accepts(location.href)) currentURL=location.href;
      if (location.href !== currentURL) {
        dictation?.clear();
        currentURL = location.href;
        if (YogiPageAgent.publicNavigationURL(currentURL) && !document.hidden) voice.waitForWake();
        else voice.stop();
        reset();
        lastQuestion = '';
        arrival = null;
        incoming = null;
        status(uiText`페이지가 바뀌었어요. 새 화면에서 질문해 주세요.`);
      }
      if (!closed) routeFrame = requestAnimationFrame(route);
    }
    function pageInteraction(e) {
      if (!e.isTrusted || globalThis.YogiComputerPage?.expectedPointer(e)) return;
      if (agent) {
        if (e.composedPath().includes(host) || agent.manualWaiting) return;
        if (approvalMode==='guide' && agent.subject?.mode!=='act') return;
        stopAgent();
        cursor.idle(anchor);
        status(uiText`직접 조작을 감지해 요기가 멈췄어요.`);
      }
      if (control && control.kind !== 'scroll') {
        stopControl();
        status(uiText`요기 조작을 멈췄어요. 직접 조작할 수 있어요.`);
      }
    }
    // Frame input does not bubble into the parent. Observe only a real pointer
    // press in accessible frames; focus changes can be caused by a page script.
    function watchFramePointers(run) {
      if (approvalMode === 'guide' && run.subject?.mode!=='act') return () => {};
      const events = new AbortController();
      const options = {capture:true, passive:true, signal:events.signal};
      const watched = new WeakSet();
      const takeOver = e => {
        if (e.isTrusted && !document.hidden && agent === run && !run.manualWaiting && !run.controller.signal.aborted) stopRequested();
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
      if (agent || control) pageInteraction(e);
    }, {capture:true});
    function suspendControl() {
      if (control && !backgroundAllowed(control.run)) {
        // Hiding the source is expected once Chrome accepts a tab switch.
        if (control.kind === 'tab' && control.ready) indicator.hide();
        else stopControl();
      }
    }
    on(document, 'visibilitychange', () => {
      if (document.hidden) {
        if (agent && !agent.backgroundRequested && !agent.transferring && !agent.manualWaiting) {
          stopAgent(); cursor.idle(anchor); status(uiText`탭이 바뀌어 작업을 멈췄어요.`);
        }
        suspendControl();
        indicator.hide();
      } else if (backgroundAllowed(agent)) {
        if (control?.run === agent) indicator.show(control.kind);
        else {
          showAgentPhase(agent,agent.phase || 'checking');
          if (pendingReply) unfold();
        }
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
        if (!closed && !document.hidden && document.activeElement instanceof HTMLIFrameElement) fold();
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
        const running = agent || control || motionDecision || delivery && !delivery.terminal;
        if (panel.inert && !running) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!running && !approvalMenu.hidden) { closeApprovalMenu(true); return; }
        incoming = arrival = null;
        // Leave the question, response and draft in place. Stop browser actions
        // separately so minimizing never discards the conversation's UI.
        if (running) {
          stopAgent();
          cursor.idle(anchor);
          motionDecision?.(false);
          stopControl();
          status(uiText`진행 중인 조작을 멈췄어요.`);
        }
        fold(document.activeElement === host);
      },
      { capture: true },
    );
    on(document, 'click', e => {
      if (!e.isTrusted || e.composedPath().includes(host)) return;
      if (dictation?.awaitingTarget() && dictation.pick(typing.surface(e.composedPath()[0]))) return;
      if (dictation?.listening()) dictation.stop();
      if (!(agent && approvalMode === 'guide')) fold();
    }, {capture:true});
    on($('.draft'), 'input', () => { $('.writeApply').disabled = !writing?.field || !$('.draft').value; });
    async function applyWriting() {
      if (approvalMode === 'guide' || !writing || $('.writeApply').disabled || document.hidden) return;
      const mark = writing, text = $('.draft').value;
      if (!dictation?.canApply(mark, text)) { status(uiText`입력할 위치나 내용이 바뀌었어요. 입력칸을 다시 선택해 주세요.`); return; }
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
        await typing.insert(mark, text, () => !closed && !document.hidden && control === op &&
          guard === generation && dictation.canApply(mark, text));
        dictation.committed(mark, text);
        if (closed || guard !== generation || control !== op) return;
        finishControl(op, true);
        invalidate(); cursor.idle(anchor);
        status(uiText`선택한 위치에 입력했어요.`);
      } catch (err) {
        if (!closed && guard === generation && control === op) status(err.message);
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
    });
    on($('.retry'), 'click', (e) => {
      if (e.isTrusted) submit(lastQuestion, {arrivedId:arrival});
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
    ui = {
      close,
      acceptResource(file) {
        if (closed || attachConnection.hidden || attachments.busy() || file?.kind !== 'text') return false;
        try {
          const files = YogiAgentModel.checkedAttachments([...attachments.files(), file]);
          attachments.replace(files);
          leaveFirstUse();
          unfold();
          return true;
        } catch { return false; }
      },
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
        if (pageError && pageError.source!=='verification') { status(YogiAgentRunner.errorMessage(pageError));return {ok:false,pageError}; }
        const started=submit(msg.goal,{arrivedId:msg.runId,resumed:msg});
        return {ok:started,...(started && pageError?.source==='verification' ? {waitingForUser:true} : {})};
      },
      deliveryUpdate,
      // The worker's fixed explanation for a task that ended while this page was loading.
      stopped(text) { leaveFirstUse(); unfold(); status(text); },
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
          const started = submit(msg.question, {arrivedId:msg.requestId, startedHere:msg.starter === true, files});
          if (msg.starter) {
            if (started) { setQuestion(''); attachments.clear(); }
            else if (files.length) attachments.replace(files);
          }
        });
      },
      color: setColor,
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
      chat.relocalize?.();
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
          setColor(value.color,true);
          YogiDock.place(root, value.logoCorner);
          accountControls.apply(value);
          if (value.pausedRunId && !agent && !document.hidden && YogiPageAgent.publicNavigationURL(location.href)===location.href) {
            const choices=$('.taskChoices'), button=document.createElement('button');
            button.type='button'; button.className='secondary'; button.textContent=uiText`이전 작업 계속하기`;
            button.addEventListener('click',async event=>{
              if (!event.isTrusted || button.disabled || agent || document.hidden) return;
              button.disabled=true;
              try {
                const checkpoint=await message('resumeManual',{runId:value.pausedRunId,observedURL:location.href});
                if (!closed && !agent && location.href===checkpoint.expectedURL) {
                  choices.replaceChildren(); choices.hidden=true;
                  ui.resumeAgent(checkpoint);
                }
              } catch (error) { if (!closed) { button.disabled=false; status(error.message); } }
            });
            choices.replaceChildren(button); choices.hidden=false;
          }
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
    if (msg.type==='offerManualReturn' && !sender.tab) {
      if (!ui && !document.hidden && msg.expectedURL===location.href && YogiPageAgent.publicNavigationURL(location.href)===location.href)
        open(false,undefined,false);
      respond({ok:true});
      return;
    }
    if (msg.type==='computerProbe' && !sender.tab) { respond(globalThis.YogiComputerPage?.probe(msg) || {ok:false}); return; }
    if (msg.type === 'planResourcePicked' && !sender.tab) {
      respond({accepted:ui?.acceptResource(msg.file) === true});
      return;
    }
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
      if (!ui) {
        if (msg.language) globalThis.YogiI18n?.set(msg.language);
        open(false,undefined,false);
      }
      const reply = ui.resumeAgent(msg);
      if (reply.ok) {
        receivedRuns.set(msg.runId,{step:msg.step,url:msg.expectedURL,goal:msg.goal});
        if (receivedRuns.size>32) receivedRuns.delete(receivedRuns.keys().next().value);
      }
      respond(reply);
    } else if (msg.type==='agentStopped') {
      const ok=typeof msg.message==='string' && !!msg.message.trim() && msg.message.length<=300;
      if (ok) {
        if (!ui) open(false,undefined,false);
        ui.stopped(msg.message);
      }
      respond({ok});
    } else if (msg.type==='agentDelivery') {
      ui?.deliveryUpdate(msg);
      respond({ok:true});
    } else if (msg.type === 'routeControlStart' || msg.type === 'routeLeave') {
      // Old workers may still ask this document to release a legacy tab switch.
      respond({ok:false});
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
        if (pageError && pageError.source!=='verification') { respond({ok:false,pageError}); return; }
        if (!ui) open(false,undefined,false);
        ui.enter(msg);
        if (msg.starter) acceptedStart = ticket;
      }
      respond({ ok });
    } else if (msg.type === 'routeAbort') {
      if (incoming?.id === msg.requestId) incoming = null;
      ui?.abort(msg.requestId);
      respond({ ok: true });
    } else if (msg.type === 'routePermissionResult') {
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
