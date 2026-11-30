// A new page only needs this button. Load the companion when the user opens it.
(() => {
  const uiText = globalThis.YogiI18n?.message || String.raw;
  if (globalThis.YogiDock) return;
  const style = `
    .yogi-logo{all:initial;box-sizing:border-box;position:fixed;display:grid;place-items:center;
      width:44px;height:44px;border:1px solid var(--dock-line,#d8d7d0);border-radius:13px;background:var(--dock-bg,#fff);cursor:pointer;
      pointer-events:auto;touch-action:none;user-select:none;box-shadow:0 3px 12px #28203229,0 1px 3px #33293918;color:#8062e8;
      transition:opacity 130ms,transform 180ms cubic-bezier(.2,.72,.2,1),visibility 0s}
    .yogi-logo svg{width:29px;height:29px;pointer-events:none}
    .yogi-logo[data-mic]::after{content:"";position:absolute;right:1px;bottom:1px;width:9px;height:9px;border-radius:50%;background:#19724e;border:2px solid #fff}
    .yogi-launch-note{position:fixed;bottom:72px;right:18px;width:max-content;max-width:min(280px,85vw);margin:0;padding:9px 12px;
      background:#302938;color:white;border-radius:10px;box-shadow:0 2px 10px #28203229;font:13px/1.5 system-ui,sans-serif;pointer-events:none}
    .yogi-launch-note[hidden]{display:none}
    :host([data-yogi-corner^="top-"]) .yogi-launch-note{top:72px;bottom:auto}
    :host([data-yogi-corner$="-left"]) .yogi-launch-note{left:18px;right:auto}
    .yogi-logo:hover{background:var(--dock-hover,#f4f3ef);transform:translateY(-2px)}
    .yogi-logo:active{transform:scale(.95)}
    .yogi-logo:focus-visible{outline:2px solid #7155bd;outline-offset:3px}
    :host([data-theme-resolved="dark"]) .yogi-logo{--dock-bg:#272725;--dock-line:#55554e;--dock-hover:#353531;color-scheme:dark}
    .yogi-logo[data-resting]{opacity:0;visibility:hidden;pointer-events:none}
    .yogi-logo,.panel{--dock-gap:18px;--dock-top:auto;--dock-right:var(--dock-gap);--dock-bottom:var(--dock-gap);--dock-left:auto;
      inset:var(--dock-top) var(--dock-right) var(--dock-bottom) var(--dock-left)}
    :host([data-yogi-corner^="top-"]) :is(.yogi-logo,.panel){--dock-top:var(--dock-gap);--dock-bottom:auto}
    :host([data-yogi-corner$="-left"]) :is(.yogi-logo,.panel){--dock-right:auto;--dock-left:var(--dock-gap)}
    .panel.away,.panel.picking{inset:var(--dock-bottom) var(--dock-left) var(--dock-top) var(--dock-right)}
    .yogi-logo[data-dragging]{inset:var(--drag-top) auto auto var(--drag-left);transform:none;transition:none;cursor:grabbing}
    @media(max-width:420px){.yogi-logo,.panel{--dock-gap:10px}}
    @media(prefers-reduced-motion:reduce){.yogi-logo{transition:none}.yogi-logo:hover,.yogi-logo:active{transform:none}}
  `;
  let dormant, dismissed = false, corner = 'bottom-right';
  function place(root, next) {
    if (/^(top|bottom)-(left|right)$/.test(next)) corner = next;
    root.host.dataset.yogiCorner = corner;
  }
  function button(root, open) {
    const css = document.createElement('style');
    css.textContent = style;
    const logo = document.createElement('button');
    logo.type = 'button';
    logo.className = 'yogi-logo';
    logo.title = '클릭하면 요기가 열려요. 끌어서 모서리로 옮길 수 있어요.';
    logo.setAttribute('aria-label', '요기 펼치기');
    globalThis.YogiI18n?.bindMarkup(logo);
    logo.innerHTML = '<svg viewBox="0 0 32 32" aria-hidden="true"><path fill="currentColor" stroke="#3b324a" stroke-width="1.15" stroke-linejoin="round" d="M5 3.5 28.4 14c1.2.5 1.1 1.5-.3 1.9l-8 1.7 4.3 6.1c.6.8.3 1.2-.3 1.7l-2.8 1.8c-.7.4-1.1.3-1.6-.4l-4.4-6.6-4.2 6.4c-.6.9-1.3.7-1.5-.4Z"/><path d="m11.5 11.5.5 2m3.1-1.4.5 2" fill="none" stroke="var(--eyes,#241d30)" stroke-width="2.1" stroke-linecap="round"/></svg>';
    place(root);
    let drag = null, suppressClick = false;
    logo.addEventListener('pointerdown', e => {
      if (!e.isTrusted || !e.isPrimary || e.button !== 0) return;
      const rect = logo.getBoundingClientRect();
      drag = {id:e.pointerId, x:e.clientX, y:e.clientY, dx:e.clientX-rect.left, dy:e.clientY-rect.top};
      suppressClick = false;
      logo.setPointerCapture(e.pointerId);
    });
    logo.addEventListener('pointermove', e => {
      if (!e.isTrusted || drag?.id !== e.pointerId) return;
      if (!suppressClick && Math.hypot(e.clientX-drag.x, e.clientY-drag.y) < 6) return;
      suppressClick = true;
      logo.dataset.dragging = '';
      const x = Math.max(0, Math.min(innerWidth-logo.offsetWidth, e.clientX-drag.dx));
      const y = Math.max(0, Math.min(innerHeight-logo.offsetHeight, e.clientY-drag.dy));
      logo.style.setProperty('--drag-left', x + 'px');
      logo.style.setProperty('--drag-top', y + 'px');
    });
    function endDrag(e) {
      if (drag?.id !== e.pointerId) return;
      drag = null;
      delete logo.dataset.dragging;
      if (e.type !== 'pointerup' || !e.isTrusted || !suppressClick) return;
      const next = (e.clientY < innerHeight/2 ? 'top-' : 'bottom-') + (e.clientX < innerWidth/2 ? 'left' : 'right');
      if (next === corner) return;
      const previous = corner;
      place(root, next);
      void chrome.runtime.sendMessage({type:'setLogoCorner', corner:next}).then(reply => {
        if (!reply?.ok) throw Error();
      }).catch(() => {
        if (corner === next) place(root, previous);
      });
    }
    for (const type of ['pointerup','pointercancel','lostpointercapture']) logo.addEventListener(type, endDrag);
    logo.addEventListener('click', e => {
      if (e.isTrusted && !(suppressClick && e.detail > 0)) open();
      suppressClick = false;
    });
    root.append(css, logo);
    return logo;
  }
  function color(logo, hex) {
    if (!/^#[0-9a-f]{6}$/i.test(hex)) return;
    logo.style.color = hex;
    const [r,g,b] = hex.slice(1).match(/../g).map(v => parseInt(v, 16));
    logo.style.setProperty('--eyes', .2126*r + .7152*g + .0722*b < 110 ? '#fff' : '#241d30');
  }
  function remove() {
    if (!dormant) return;
    dormant.events.abort();
    dormant.theme?.destroy();
    chrome.runtime.onMessage.removeListener(dormant.receive);
    dormant.host.remove();
    dormant = null;
  }
  function dismiss() { dismissed = true; remove(); }
  function offer(hex, position, theme) {
    if (dismissed || document.querySelector('[data-yogi]')) return;
    if (dormant) {
      color(dormant.logo, hex);
      place(dormant.logo.getRootNode(), position);
      if (theme !== undefined) dormant.theme?.set(theme);
      return;
    }
    const host = document.createElement('div');
    host.setAttribute('data-yogi-standby', '');
    host.style.cssText = 'all:initial!important;position:fixed!important;inset:0!important;pointer-events:none!important;z-index:2147483647!important';
    const root = host.attachShadow({mode:'closed'});
    const appearance = globalThis.YogiTheme?.bind(host);
    appearance?.set(theme);
    const activationHelp = {
      get inactive() { return uiText`이 탭을 먼저 선택한 뒤 요기 로고를 다시 눌러 주세요.`; },
      get permission() { return uiText`Chrome 도구 모음의 요기 아이콘을 눌러 이 페이지에서 사용할 권한을 주세요.`; },
      get update() { return uiText`Chrome 확장 관리에서 요기를 새로고침한 뒤 이 페이지를 다시 열어 주세요.`; },
    };
    const note = document.createElement('p');
    note.className = 'yogi-launch-note';
    note.id = 'yogi-launch-note';
    note.setAttribute('role','status');
    note.hidden = true;
    const logo = button(root, async () => {
      logo.disabled = true;
      note.textContent = uiText`요기를 열고 있어요…`;
      note.hidden = false;
      try {
        const reply = await chrome.runtime.sendMessage({type:'openFromLogo'});
        if (!reply?.ok) {
          // Older workers returned a Korean message without a code.
          const legacy = reply?.message === '현재 탭에서 요기를 다시 열어 주세요.' ? 'inactive' :
            reply?.message === '탭이나 질문이 바뀌었어요. 현재 화면에서 다시 질문해 주세요.' ? 'update' : '';
          throw Object.assign(Error(),{code:reply?.code || legacy});
        }
        note.hidden = true;
      } catch (error) {
        note.textContent = activationHelp[error.code] || uiText`Chrome 도구 모음에서 요기 아이콘을 눌러 이 탭을 열어 주세요.`;
        logo.title = note.textContent;
      } finally { logo.disabled = false; }
    });
    logo.setAttribute('aria-describedby',note.id);
    root.append(note);
    color(logo, hex);
    place(root, position);
    const events = new AbortController();
    const receive = (msg, sender) => {
      if (sender.id !== chrome.runtime.id) return;
      if (msg.type === 'clearStandby') remove();
      if (msg.type === 'standbyLanguage') globalThis.YogiI18n?.set(msg.language);
      if (msg.type === 'standbyTheme') appearance?.set(msg.theme);
      if (msg.type === 'standbyColor') color(logo, msg.color);
      if (msg.type === 'logoCorner') place(root, msg.corner);
    };
    dormant = {host, logo, events, receive, theme:appearance};
    chrome.runtime.onMessage.addListener(receive);
    window.addEventListener('pagehide', remove, {once:true, signal:events.signal});
    document.documentElement.append(host);
  }
  function returnToPage(hex, theme) { dismissed = false; offer(hex, undefined, theme); }
  globalThis.YogiDock = {button, color, place, offer, dismiss, returnToPage};
})();
