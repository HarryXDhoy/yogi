(() => {
  if (globalThis.YogiControlIndicator) return;

  const cursor = 'm5 4 4.2 15 3-6.1 6.6-1.9z';
  const actions = {
    scroll: ['화면을 스크롤하고 있어요', '스크롤을 마쳤어요', 'M12 3v18m-4-14 4-4 4 4m-8 10 4 4 4-4'],
    click: ['버튼을 누르고 있어요', '버튼을 눌렀어요', cursor],
    type: ['내용을 입력하고 있어요', '입력을 마쳤어요', 'M4 7h16v10H4zM7 10h1m3 0h1m3 0h1m-8 4h8'],
    select: ['값을 선택하고 있어요', '값을 선택했어요', 'M4 5h16v14H4zM8 11l3 3 5-5'],
    key: ['키보드로 조작하고 있어요', '키보드 조작을 마쳤어요', 'M3 6h18v12H3zM6 10h1m2 0h1m2 0h1m2 0h1m-9 4h8'],
    tab: ['탭을 전환하고 있어요', '탭을 전환했어요', 'M3 6h10v3M3 6v10h4m1-6h13v9H8z'],
  };
  const phases = {
    checking: ['화면 확인 중', '다음 행동을 찾고 있어요.', 'M11 4a7 7 0 1 0 0 14 7 7 0 1 0 0-14m5 12 5 5'],
    recovery: ['다른 방법 찾는 중', '바뀐 화면과 다른 선택지를 확인해요.', 'M4 10h5v5m-5-5a8 8 0 1 1 2 9'],
    loading: ['페이지 이동 중', '새 화면에서 작업을 이어갈게요.', actions.tab[2]],
    approval: ['승인 대기 중', '요기 패널에서 이번 조작을 허용해 주세요.', 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18m0 5v5m0 3v.1'],
  };
  const caution = '잠시 마우스와 키보드를 사용하지 마세요.';
  const template = `
    <style>
      [data-yj-control] {
        all:initial; position:fixed; inset:0; display:block; overflow:hidden;
        pointer-events:none; user-select:none; direction:ltr; color-scheme:light;
        font:14px/1.4 system-ui,-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;
        --yj-control-accent:#8062e8;
        --pill-bg:#fff; --pill-ink:#292824; --pill-muted:#5b5b54; --pill-line:#d8d7d0; --pill-hover:#efefeb; --pill-focus:#286ca5;
        --yj-rim:color-mix(in srgb,#728dff 65%,var(--yj-control-accent));
      }
      :host([data-theme-resolved="dark"]) [data-yj-control] {
        color-scheme:dark; --pill-bg:#292927; --pill-ink:#f3f2ee; --pill-muted:#c3c2ba;
        --pill-line:#53534c; --pill-hover:#393936; --pill-focus:#96c8ef;
      }
      [data-yj-control] *,[data-yj-control] *::before,[data-yj-control] *::after { box-sizing:border-box; pointer-events:none; }
      [data-state="idle"] .yj-control-edge,[data-state="idle"] .yj-control-pill { display:none; }
      .yj-control-edge {
        position:absolute; inset:0; opacity:.64;
        border:1px solid color-mix(in srgb,var(--yj-rim) 72%,transparent);
        box-shadow:inset 0 0 12px 1px #7a9dff7a,inset 0 0 38px 3px #8aa7ff45;
      }
      .yj-control-dots {
        position:absolute; inset:0; overflow:hidden;
        --yj-dot-pitch:12px;
        --yj-dot:color-mix(in srgb,#4668b2 80%,var(--yj-control-accent));
        --yj-dot-mask:radial-gradient(ellipse farthest-side at center,#0003 25%,#0008 76%,#000 100%);
        -webkit-mask-image:var(--yj-dot-mask); mask-image:var(--yj-dot-mask);
        opacity:.76;
      }
      .yj-control-dots::before {
        content:''; position:absolute; inset:calc(0px - var(--yj-dot-pitch));
        background-image:radial-gradient(circle,var(--yj-dot) 1px,transparent 1.35px),
          radial-gradient(circle,#ffffffb3 .85px,transparent 1.3px);
        background-size:var(--yj-dot-pitch) var(--yj-dot-pitch); background-position:0 0,0 1px;
      }
      @media (prefers-reduced-motion:no-preference) {
        .yj-control-dots::before { animation:yj-dot-drift 1.2s linear infinite; }
      }
      @keyframes yj-dot-drift {
        from { transform:translate(0,0); }
        to { transform:translate(var(--yj-dot-pitch),var(--yj-dot-pitch)); }
      }
      .yj-control-edge::before {
        content:''; position:absolute; inset:-1px;
        box-shadow:inset 0 -15px 38px -14px #b3a0ffad,inset 12px 1px 30px -12px #9bcfffdb,
          inset -14px 0 38px -13px #a89affa8,inset 0 0 26px 4px color-mix(in srgb,var(--yj-rim) 44%,transparent);
        animation:yj-control-breathe 2.8s ease-in-out infinite alternate;
      }
      @keyframes yj-control-breathe { from { opacity:.45 } to { opacity:1 } }
      [data-state="active"] .yj-control-edge { opacity:1; }
      [data-state="approval"] .yj-control-edge,[data-state="done"] .yj-control-edge { display:none; }
      .yj-control-pill {
        position:absolute; bottom:max(18px,env(safe-area-inset-bottom,0px)); left:50%;
        transform:translateX(-50%); width:max-content; max-width:calc(100% - 24px);
        display:flex; align-items:center; gap:10px; padding:8px 13px 8px 9px;
        border:1px solid var(--pill-line); border-radius:15px; background:var(--pill-bg); color:var(--pill-ink);
        box-shadow:0 4px 20px #171c392e,0 1px 3px #11121e55;
        text-align:left; letter-spacing:-.018em; word-break:keep-all; overflow-wrap:anywhere;
      }
      .yj-control-mark {
        flex:none; display:grid; place-items:center; width:30px; height:30px; border-radius:10px;
        color:#242436; background:linear-gradient(140deg,#bddeff,color-mix(in srgb,var(--yj-control-accent) 40%,#f1edff));
      }
      .yj-control-mark svg { width:18px; height:18px; }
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
      [data-state="approval"] .yj-control-mark { background:#f7dca8; }
      [data-state="done"] .yj-control-caution,[data-yj-control][data-state="done"] .yj-control-stop { display:none; }
      [data-state="done"] .yj-control-pill { padding:6px 11px 6px 7px; }
      [data-state="done"] .yj-control-mark { width:23px; height:23px; }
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
      @media (prefers-reduced-motion:reduce) { .yj-control-edge::before { animation:none; opacity:.75; } }
      @media (forced-colors:active) {
        .yj-control-edge { border:3px solid Highlight; }
        .yj-control-edge::before,.yj-control-dots { display:none; }
        .yj-control-pill,.yj-control-mark { background:Canvas; color:CanvasText; border:1px solid CanvasText; }
        .yj-control-caution,[data-yj-control] .yj-control-stop { color:CanvasText; }
      }
    </style>
    <div class="yj-control-edge" aria-hidden="true"><div class="yj-control-dots"></div></div>
    <div class="yj-control-pill">
      <span class="yj-control-mark" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path></path></svg></span>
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
    // Keep the agent panel and its controls above the page effect.
    root.prepend(layer);
    const title = layer.querySelector('.yj-control-title');
    const warning = layer.querySelector('.yj-control-caution');
    const live = layer.querySelector('.yj-control-live');
    const path = layer.querySelector('path');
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
    function render(state, label, detail, icon) {
      clearTimeout(timer);
      layer.dataset.state = state;
      title.textContent = label;
      warning.textContent = detail;
      live.textContent = [label,detail].filter(Boolean).join('. ');
      path.setAttribute('d',icon);
    }
    function phase(state) {
      if (!Object.hasOwn(phases,state) || layer.dataset.state===state) return;
      delete layer.dataset.action;
      const [label,detail,icon] = phases[state];
      render(state,'요기 · '+label,detail,icon);
    }
    function show(action) {
      if (!Object.hasOwn(actions,action)) return hide();
      if (layer.dataset.state==='active' && layer.dataset.action===action) return;
      const [label,,icon] = actions[action];
      layer.dataset.action = action;
      render('active','요기가 '+label,caution,icon);
    }
    function done(action = layer.dataset.action) {
      const arrival = layer.dataset.state==='idle' && action==='tab';
      const finishing = layer.dataset.state==='active' && action===layer.dataset.action;
      if (!arrival && !finishing) return;
      layer.dataset.action = action;
      render('done',actions[action][1],'','m5 12 4.5 4.5L19 7');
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
  globalThis.YogiControlIndicator = Object.freeze({create});
})();
