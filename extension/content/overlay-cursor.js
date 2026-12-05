// HeyClicky visual execution layer inside Shadow DOM:
// - Soft active viewport edge aura
// - Smooth Yogi cursor buddy + monochrome glass action label + click ripple
// - Crisp target ring around interactive controls
// - Top-center Instant Takeover pill + Esc / mouse movement interruption
globalThis.YogiContent = globalThis.YogiContent || {};

globalThis.YogiContent.Overlay = (() => {
  let root = null;
  let auraEl = null;
  let pillEl = null;
  let pillTextEl = null;
  let takeoverBtn = null;
  let stopBtn = null;
  let ringEl = null;
  let cursorEl = null;
  let cursorLabelEl = null;
  let rippleEl = null;

  let isDriving = false;
  let onInterruptCb = null;
  let onStopCb = null;
  let mouseAnchor = null;
  let mouseTravel = 0;
  let ignoreMouseUntil = 0;

  function mount(shadowRoot, { onInterrupt, onStop }) {
    root = shadowRoot;
    onInterruptCb = onInterrupt;
    onStopCb = onStop;

    auraEl = document.createElement('div');
    auraEl.className = 'yogi-aura';

    pillEl = document.createElement('div');
    pillEl.className = 'yogi-takeover-pill';
    pillEl.innerHTML = `
      <span class="gb-dots"><i></i><i></i><i></i></span>
      <span class="yogi-takeover-text">요기가 작업 중 · Esc 또는 마우스로 바로 멈춤</span>
      <button type="button" class="gb-btn gb-btn-sm gb-btn-secondary" data-action="takeover">내가 할게요</button>
      <button type="button" class="gb-btn gb-btn-sm gb-btn-danger" data-action="stop">중지</button>
    `;
    pillTextEl = pillEl.querySelector('.yogi-takeover-text');
    takeoverBtn = pillEl.querySelector('[data-action="takeover"]');
    stopBtn = pillEl.querySelector('[data-action="stop"]');

    takeoverBtn.addEventListener('click', () => onInterruptCb?.('takeover_button'));
    stopBtn.addEventListener('click', () => onStopCb?.());

    ringEl = document.createElement('div');
    ringEl.className = 'yogi-target-ring';

    cursorEl = document.createElement('div');
    cursorEl.className = 'yogi-cursor';
    cursorEl.innerHTML = `
      <span class="yogi-cursor-ripple"></span>
      <svg class="yogi-cursor-svg" viewBox="0 0 32 32" fill="none" aria-hidden="true">
        <path d="M4.5 3.5L27 13L16.8 16.8L12.8 27L4.5 3.5Z" fill="#885CF5" stroke="#241748" stroke-width="2" stroke-linejoin="round"/>
        <rect x="10.2" y="10.2" width="2.2" height="4.2" rx="1.1" fill="#18122B"/>
        <rect x="14.2" y="10.2" width="2.2" height="4.2" rx="1.1" fill="#18122B"/>
      </svg>
      <span class="yogi-cursor-label" hidden></span>
    `;
    rippleEl = cursorEl.querySelector('.yogi-cursor-ripple');
    cursorLabelEl = cursorEl.querySelector('.yogi-cursor-label');

    root.append(auraEl, ringEl, cursorEl, pillEl);

    // Esc key & deliberate mouse movement immediately pause execution cleanly
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && isDriving) {
        onInterruptCb?.('escape');
      }
    }, true);

    window.addEventListener('mousemove', (e) => {
      if (!isDriving || Date.now() < ignoreMouseUntil) {
        mouseAnchor = null;
        mouseTravel = 0;
        return;
      }
      if (!e.isTrusted) return;
      if (!mouseAnchor) {
        mouseAnchor = { x: e.clientX, y: e.clientY };
        mouseTravel = 0;
        return;
      }
      mouseTravel += Math.hypot(e.clientX - mouseAnchor.x, e.clientY - mouseAnchor.y);
      mouseAnchor = { x: e.clientX, y: e.clientY };
      if (mouseTravel > 64) {
        mouseAnchor = null;
        mouseTravel = 0;
        onInterruptCb?.('mouse_takeover');
      }
    }, { passive: true, capture: true });
  }

  function updateLocale(locale) {
    const i18n = globalThis.YogiI18n;
    if (!pillTextEl || !i18n) return;
    pillTextEl.textContent = i18n.t(locale, 'takeoverBanner');
    takeoverBtn.textContent = i18n.t(locale, 'takeOver');
    stopBtn.textContent = i18n.t(locale, 'stop');
  }

  function setDriving(active) {
    isDriving = Boolean(active);
    if (auraEl) auraEl.dataset.active = isDriving ? 'true' : 'false';
    if (pillEl) pillEl.dataset.visible = isDriving ? 'true' : 'false';
    if (isDriving) {
      ignoreMouseUntil = Date.now() + 700;
      mouseAnchor = null;
      mouseTravel = 0;
    } else {
      hideCursor();
    }
  }

  function highlightRect(rect, label = '') {
    if (!rect || !ringEl || !cursorEl) return;
    ringEl.style.left = `${Math.max(0, Math.round(rect.left - 4))}px`;
    ringEl.style.top = `${Math.max(0, Math.round(rect.top - 4))}px`;
    ringEl.style.width = `${Math.round(rect.width + 8)}px`;
    ringEl.style.height = `${Math.round(rect.height + 8)}px`;
    ringEl.dataset.visible = 'true';

    const cx = Math.round(rect.left + rect.width / 2);
    const cy = Math.round(rect.top + rect.height / 2);
    cursorEl.style.setProperty('--cx', `${cx}px`);
    cursorEl.style.setProperty('--cy', `${cy}px`);
    cursorEl.dataset.visible = 'true';

    if (label) {
      cursorLabelEl.textContent = label;
      cursorLabelEl.hidden = false;
    } else {
      cursorLabelEl.hidden = true;
    }
  }

  function pulseClick() {
    if (!rippleEl) return;
    rippleEl.dataset.pulse = 'false';
    void rippleEl.offsetWidth;
    rippleEl.dataset.pulse = 'true';
  }

  function hideCursor() {
    if (ringEl) ringEl.dataset.visible = 'false';
    if (cursorEl) cursorEl.dataset.visible = 'false';
  }

  return Object.freeze({
    mount,
    updateLocale,
    setDriving,
    highlightRect,
    pulseClick,
    hideCursor,
  });
})();
