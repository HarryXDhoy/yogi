(() => {
  const uiText = globalThis.YogiI18n?.message || String.raw;
  if (globalThis.YogiControlIndicator) return;

  // This face also accompanies the first-run practice task.
  function attachFace(holder) {
    holder.setAttribute('aria-hidden', 'true');
    holder.innerHTML = `
      <style>
        [data-yj-expression] {
          display:inline-grid; place-items:center; flex:none; width:36px; height:36px;
          border-radius:12px; background:color-mix(in srgb,var(--yj-control-accent,#8062e8) 22%,#f4efff);
        }
        .yj-bot-head {
          display:grid; place-items:center; width:27px; height:23px; border-radius:47% 47% 42% 42%;
          background:#292632; box-shadow:inset 0 1.5px 0 #ffffff38,0 2px 0 #2926322b;
        }
        .yj-bot-eyes { display:flex; align-items:center; justify-content:center; gap:4px; }
        .yj-bot-eyes::before,.yj-bot-eyes::after { content:''; width:4px; height:7px; border-radius:3px; background:#fffaf5; }
        [data-yj-expression="reading"] .yj-bot-eyes { animation:yj-bot-scan 2.1s ease-in-out infinite; }
        [data-yj-expression="acting"] .yj-bot-head { transform:rotate(9deg); animation:yj-bot-nod .8s ease-in-out infinite alternate; }
        [data-yj-expression="acting"] .yj-bot-eyes { transform:translate(2px,2px); }
        [data-yj-expression="acting"] .yj-bot-eyes::after { height:4px; }
        [data-yj-expression="waiting"] .yj-bot-head { transform:rotate(-12deg); }
        [data-yj-expression="waiting"] .yj-bot-eyes::before { transform:translateY(-2px); height:8px; }
        [data-yj-expression="waiting"] .yj-bot-eyes::after { height:5px; }
        [data-yj-expression="done"] .yj-bot-eyes::before,[data-yj-expression="done"] .yj-bot-eyes::after {
          height:3px; width:6px; background:transparent; border:2px solid #fffaf5; border-bottom:0; border-radius:6px 6px 0 0;
        }
        @keyframes yj-bot-scan { 0%,100% {transform:translateX(-2px)} 50%,64% {transform:translateX(2px)} }
        @keyframes yj-bot-nod { to {transform:translateY(1.5px) rotate(4deg)} }
        @media(prefers-reduced-motion:reduce) { [data-yj-expression] :is(.yj-bot-head,.yj-bot-eyes) { animation:none; } }
        @media(forced-colors:active) {
          [data-yj-expression] { border:1px solid CanvasText; }
          .yj-bot-head { background:CanvasText; forced-color-adjust:none; }
          .yj-bot-eyes::before,.yj-bot-eyes::after { background:Canvas; }
        }
      </style>
      <span class="yj-bot-head"><span class="yj-bot-eyes"></span></span>`;
    const setExpression = expression => holder.setAttribute('data-yj-expression', expression);
    setExpression('reading');
    return setExpression;
  }

  const actions = {
    scroll: ['화면을 스크롤하고 있어요', '스크롤을 마쳤어요'],
    click: ['버튼을 누르고 있어요', '버튼을 눌렀어요'],
    drag: ['화면에서 드래그하고 있어요', '드래그를 마쳤어요'],
    move: ['커서를 옮기고 있어요', '커서를 옮겼어요'],
    type: ['내용을 입력하고 있어요', '입력을 마쳤어요'],
    select: ['값을 선택하고 있어요', '값을 선택했어요'],
    key: ['키보드로 조작하고 있어요', '키보드 조작을 마쳤어요'],
    tab: ['탭을 전환하고 있어요', '탭을 전환했어요'],
  };
  const phases = {
    checking: ['화면 확인 중', '다음 행동을 찾고 있어요.'],
    recovery: ['다른 방법 찾는 중', '바뀐 화면과 다른 선택지를 확인해요.'],
    loading: ['페이지 이동 중', '새 화면에서 작업을 이어갈게요.'],
    approval: ['승인 대기 중', '요기 패널에서 이번 조작을 허용해 주세요.'],
    choice: ['사용자 선택', '답변을 기다리고 있어요.'],
  };
  const caution = '잠시 마우스와 키보드를 사용하지 마세요.';
  const template = `
    <style>
      [data-yj-control] {
        all:initial; display:contents;
        pointer-events:none; user-select:none; direction:ltr; color-scheme:light;
        font:14px/1.4 system-ui,-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;
        --yj-control-accent:#8062e8;
        --pill-bg:#fff; --pill-ink:#292824; --pill-muted:#5b5b54; --pill-line:#d8d7d0; --pill-hover:#efefeb; --pill-focus:#286ca5;
      }
      :host([data-theme-resolved="dark"]) [data-yj-control] {
        color-scheme:dark; --pill-bg:#292927; --pill-ink:#f3f2ee; --pill-muted:#c3c2ba;
        --pill-line:#53534c; --pill-hover:#393936; --pill-focus:#96c8ef;
      }
      [data-yj-control] *,[data-yj-control] *::before,[data-yj-control] *::after { box-sizing:border-box; pointer-events:none; }
      [data-state="idle"] .yj-control-pill { display:none; }
      .yj-control-pill {
        position:fixed; bottom:max(18px,env(safe-area-inset-bottom,0px)); left:50%;
        transform:translateX(-50%); width:max-content; max-width:calc(100% - 24px);
        display:flex; align-items:center; gap:10px; padding:8px 13px 8px 9px;
        border:1px solid var(--pill-line); border-radius:15px; background:var(--pill-bg); color:var(--pill-ink);
        box-shadow:0 4px 20px #171c392e,0 1px 3px #11121e55;
        text-align:left; letter-spacing:-.018em; word-break:keep-all; overflow-wrap:anywhere;
      }
      .yj-control-lines { display:grid; gap:1px; min-width:0; }
      .yj-control-title { font-weight:650; font-size:14px; }
      .yj-control-caution { color:var(--pill-muted); font-size:12px; }
      [data-yj-control] .yj-control-stop { flex:none; display:flex; align-items:center; gap:4px; justify-content:center;
        min-width:48px; min-height:44px; margin:-5px -8px -5px 0; padding:6px; touch-action:manipulation;
        border:0; border-radius:9px; background:transparent; color:var(--pill-ink); font:600 13px/1.3 system-ui,sans-serif;
        pointer-events:auto; cursor:pointer; }
      .yj-control-stop:hover { background:var(--pill-hover); }
      .yj-control-stop:focus-visible { outline:2px solid var(--pill-focus); outline-offset:0; }
      .yj-control-stop kbd { font:500 10px/1.6 system-ui,sans-serif; border:1px solid var(--pill-line); border-radius:4px; padding:0 3px; }
      [data-state="done"] .yj-control-caution,[data-yj-control][data-state="done"] .yj-control-stop { display:none; }
      [data-state="done"] .yj-control-pill { padding:6px 11px 6px 7px; }
      .yj-control-live {
        position:absolute; width:1px; height:1px; padding:0; overflow:hidden;
        clip-path:inset(50%); white-space:nowrap;
      }
      @media (min-width:800px) and (max-width:1200px) {
        :host([data-yogi-corner="bottom-right"]) [data-yj-control]:has(~ .panel:not([inert])) .yj-control-pill { left:calc(50% - 200px); }
        :host([data-yogi-corner="bottom-left"]) [data-yj-control]:has(~ .panel:not([inert])) .yj-control-pill { left:calc(50% + 200px); }
      }
      @media (max-width:799px) {
        :host(:not([data-yogi-corner^="top"])) .yj-control-pill { top:max(10px,env(safe-area-inset-top,0px)); bottom:auto; }
        [data-yj-control]:not([data-state="idle"],[data-state="done"]) ~ .panel { max-height:calc(100dvh - 104px); }
      }
      @media (max-height:360px) { .yj-control-pill { bottom:5px; } }
      @media (forced-colors:active) {
        .yj-control-pill,.yj-control-mark { background:Canvas; color:CanvasText; border:1px solid CanvasText; }
        .yj-control-caution,[data-yj-control] .yj-control-stop { color:CanvasText; }
      }
    </style>
    <div class="yj-control-pill">
      <span class="yj-control-mark"></span>
      <span class="yj-control-lines" aria-hidden="true"><span class="yj-control-title"></span><span class="yj-control-caution"></span></span>
      <button class="yj-control-stop" type="button" aria-label="요기 작업 멈추기" aria-keyshortcuts="Escape">멈추기 <kbd aria-hidden="true">Esc</kbd></button>
    </div>
    <span class="yj-control-live" role="status" aria-live="polite" aria-atomic="true"></span>`;

  function create(root, onStop) {
    const layer = root.ownerDocument.createElement('div');
    layer.setAttribute('data-yj-control', '');
    layer.dataset.state = 'idle';
    layer.lang = 'ko';
    layer.innerHTML = template;
    globalThis.YogiI18n?.bindMarkup(layer);
    const translate = value => globalThis.YogiI18n?.text(value) ?? value;
    root.prepend(layer);
    const title = layer.querySelector('.yj-control-title');
    const warning = layer.querySelector('.yj-control-caution');
    const live = layer.querySelector('.yj-control-live');
    const expression = attachFace(layer.querySelector('.yj-control-mark'));
    layer.querySelector('.yj-control-stop').addEventListener('click', event => {
      if (!event.isTrusted || layer.dataset.state === 'idle' || layer.dataset.state === 'done') return;
      event.stopPropagation();
      onStop();
    });
    let timer;

    function hide() {
      clearTimeout(timer);
      layer.dataset.state = 'idle';
      delete layer.dataset.action;
      title.textContent = warning.textContent = live.textContent = '';
    }
    function render(state, label, detail, mood) {
      clearTimeout(timer);
      layer.dataset.state = state;
      title.textContent = label;
      warning.textContent = detail;
      live.textContent = [label,detail].filter(Boolean).join('. ');
      expression(mood);
    }
    function phase(state) {
      if (!Object.hasOwn(phases,state) || layer.dataset.state===state) return;
      delete layer.dataset.action;
      const [label,detail] = phases[state].map(translate);
      render(state,uiText`요기 · ${label}`,detail,['choice','approval'].includes(state) ? 'waiting' : 'reading');
    }
    function show(action) {
      if (!Object.hasOwn(actions,action)) return hide();
      if (layer.dataset.state==='active' && layer.dataset.action===action) return;
      const label = translate(actions[action][0]);
      layer.dataset.action = action;
      render('active',uiText`요기가 ${label}`,translate(caution),'acting');
    }
    function done(action = layer.dataset.action) {
      const arrival = layer.dataset.state==='idle' && action==='tab';
      const finishing = layer.dataset.state==='active' && action===layer.dataset.action;
      if (!arrival && !finishing) return;
      layer.dataset.action = action;
      render('done',translate(actions[action][1]),'','done');
      timer = setTimeout(hide,1100);
    }
    function color(hex) {
      if (/^#[0-9a-f]{6}$/i.test(hex)) layer.style.setProperty('--yj-control-accent',hex);
    }
    function destroy() {
      hide();
      layer.remove();
    }
    return {phase,show,hide,color,done,destroy};
  }
  globalThis.YogiControlIndicator = Object.freeze({create,attachFace});
})();
