(() => {
  if (globalThis.YeopjariControlIndicator) return;

  const actions = {
    scroll: ['요기가 화면을 스크롤하고 있어요', '스크롤을 마쳤어요', 'M12 3v18m-4-14 4-4 4 4m-8 10 4 4 4-4'],
    click: ['요기가 버튼을 누르고 있어요', '버튼을 눌렀어요', 'm5 4 4.2 15 3-6.1 6.6-1.9z'],
    type: ['요기가 내용을 입력하고 있어요', '입력을 마쳤어요', 'M4 7h16v10H4zM7 10h1m3 0h1m3 0h1m-8 4h8'],
    key: ['요기가 키보드로 조작하고 있어요', '키보드 조작을 마쳤어요', 'M3 6h18v12H3zM6 10h1m2 0h1m2 0h1m2 0h1m-9 4h8'],
    tab: ['요기가 탭을 전환하고 있어요', '탭을 전환했어요', 'M3 6h10v3M3 6v10h4m1-6h13v9H8z'],
  };
  const caution = '잠시 마우스와 키보드를 사용하지 마세요.';
  const check = 'm5 12 4.5 4.5L19 7';
  const template = `
    <style>
      [data-yj-control] {
        all:initial; position:fixed; inset:0; z-index:2147483647; display:block;
        pointer-events:none; user-select:none; direction:ltr; color-scheme:light dark;
        font:13px/1.45 system-ui,-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;
        --yj-control-accent:#8062e8;
      }
      [data-yj-control] *,[data-yj-control] *::before { box-sizing:border-box; pointer-events:none; }
      .yj-control-edge {
        position:absolute; inset:0; display:none;
        border:2px solid color-mix(in srgb,var(--yj-control-accent) 82%,#aaa2b4);
        box-shadow:inset 0 0 0 1px #fffc,inset 0 0 0 2px #231a342d;
      }
      .yj-control-edge::before {
        content:''; position:absolute; inset:-1px;
        box-shadow:inset 0 0 16px 2px color-mix(in srgb,var(--yj-control-accent) 42%,transparent);
        animation:yj-control-breathe 2.4s ease-in-out infinite alternate;
      }
      @keyframes yj-control-breathe { from { opacity:.55 } to { opacity:1 } }
      [data-yj-control][data-state="active"] .yj-control-edge { display:block; }
      .yj-control-pill {
        position:absolute; top:max(12px,env(safe-area-inset-top,0px)); left:50%;
        transform:translateX(-50%); width:max-content; max-width:calc(100% - 20px);
        display:flex; align-items:center; gap:9px; padding:8px 12px 8px 8px;
        border:1px solid #ffffff59; border-radius:19px; background:#28252f; color:#fff;
        box-shadow:0 2px 6px #17121c33,0 0 0 1px #201928b3;
        text-align:left; letter-spacing:-.022em; word-break:keep-all; overflow-wrap:anywhere;
      }
      [data-yj-control][data-state="idle"] .yj-control-pill { display:none; }
      .yj-control-mark {
        flex:none; display:grid; place-items:center; width:28px; height:28px; border-radius:50%;
        color:#211c29; background:color-mix(in srgb,var(--yj-control-accent) 42%,#fff);
      }
      .yj-control-mark svg { width:17px; height:17px; }
      .yj-control-lines { display:grid; gap:1px; min-width:0; }
      .yj-control-title { font-weight:650; font-size:13px; line-height:1.4; }
      .yj-control-caution { color:#e4dfe9; font-size:12px; line-height:1.45; }
      .yj-control-key { color:#e4dfe9; font:500 10px/1.5 system-ui,sans-serif;
        border:1px solid #ffffff5e; border-radius:5px; padding:0 5px; white-space:nowrap; }
      [data-yj-control][data-state="done"] .yj-control-caution,
      [data-yj-control][data-state="done"] .yj-control-key { display:none; }
      [data-yj-control][data-state="done"] .yj-control-pill { padding:5px 11px 5px 6px; }
      [data-yj-control][data-state="done"] .yj-control-mark { width:22px; height:22px; }
      .yj-control-live {
        position:absolute; width:1px; height:1px; padding:0; overflow:hidden;
        clip-path:inset(50%); white-space:nowrap;
      }
      @media (max-width:420px) { .yj-control-key { display:none; } }
      @media (prefers-reduced-motion:reduce) { .yj-control-edge::before { animation:none; opacity:.7; } }
      @media (forced-colors:active) {
        .yj-control-edge { border-color:Highlight; }
        .yj-control-pill,.yj-control-mark { background:Canvas; color:CanvasText; border:1px solid CanvasText; }
        .yj-control-caution,.yj-control-key { color:CanvasText; }
      }
    </style>
    <div class="yj-control-edge" aria-hidden="true"></div>
    <div class="yj-control-pill" aria-hidden="true">
      <span class="yj-control-mark"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path></path></svg></span>
      <span class="yj-control-lines"><span class="yj-control-title"></span><span class="yj-control-caution"></span></span>
      <span class="yj-control-key">Esc 중지</span>
    </div>
    <span class="yj-control-live" role="status" aria-live="polite" aria-atomic="true"></span>`;

  function create(root) {
    const layer = root.ownerDocument.createElement('div');
    layer.setAttribute('data-yj-control', '');
    layer.dataset.state = 'idle';
    layer.lang = 'ko';
    layer.innerHTML = template;
    root.append(layer);
    const title = layer.querySelector('.yj-control-title');
    const warning = layer.querySelector('.yj-control-caution');
    const live = layer.querySelector('.yj-control-live');
    const path = layer.querySelector('path');
    let timer;

    function hide() {
      clearTimeout(timer);
      layer.dataset.state = 'idle';
      delete layer.dataset.action;
      title.textContent = warning.textContent = live.textContent = '';
    }
    function show(action) {
      if (!Object.hasOwn(actions, action)) return hide();
      if (layer.dataset.state === 'active' && layer.dataset.action === action) return;
      clearTimeout(timer);
      const [label,, icon] = actions[action];
      title.textContent = label;
      warning.textContent = caution;
      path.setAttribute('d', icon);
      layer.dataset.action = action;
      layer.dataset.state = 'active';
      live.textContent = label + '. ' + caution;
    }
    function done(action = layer.dataset.action) {
      // A newly entered tab can acknowledge the switch without claiming control.
      const arrival = layer.dataset.state === 'idle' && action === 'tab';
      const finishing = layer.dataset.state === 'active' && action === layer.dataset.action;
      if (!arrival && !finishing) return;
      const label = actions[action][1];
      layer.dataset.action = action;
      layer.dataset.state = 'done';
      path.setAttribute('d', check);
      warning.textContent = '';
      title.textContent = live.textContent = label;
      timer = setTimeout(hide, 1100);
    }
    function color(hex) {
      if (/^#[0-9a-f]{6}$/i.test(hex)) layer.style.setProperty('--yj-control-accent', hex);
    }
    function destroy() {
      hide();
      layer.remove();
    }
    return { show, hide, color, done, destroy };
  }
  globalThis.YeopjariControlIndicator = Object.freeze({ create });
})();
