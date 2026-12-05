// HeyClicky Visual Execution & Teaching Layer v2.1 inside Shadow DOM:
// - Soft active viewport edge aura
// - High-visibility 32px Yogi cursor with dark plum stroke, edge-clamped action pill & click ripple
// - Animated SVG hand-drawn red/purple highlight box & underline (HeyClicky teaching style)
// - Sleek dark frosted floating bottom-center caption pill
// - Top-center Instant Takeover pill + Esc / mouse movement interruption
globalThis.YogiContent = globalThis.YogiContent || {};

globalThis.YogiContent.Overlay = (() => {
  const SVG_NS = 'http://www.w3.org/2000/svg';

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
  let annotationSvg = null;
  let captionEl = null;
  let captionTextEl = null;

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

    // Animated HeyClicky Hand-Drawn SVG Annotation Layer
    annotationSvg = document.createElementNS(SVG_NS, 'svg');
    annotationSvg.setAttribute('class', 'yogi-annotation-layer');
    annotationSvg.setAttribute('aria-hidden', 'true');

    // Floating dark bottom-center caption pill
    captionEl = document.createElement('div');
    captionEl.className = 'yogi-caption-pill';
    captionEl.innerHTML = `
      <span class="yogi-caption-dot" aria-hidden="true"></span>
      <span class="yogi-caption-text"></span>
      <button type="button" class="yogi-caption-close" aria-label="Close">×</button>
    `;
    captionTextEl = captionEl.querySelector('.yogi-caption-text');
    captionEl.querySelector('.yogi-caption-close').addEventListener('click', () => {
      clearAnnotations();
    });

    // High-visibility 32px Yogi Cursor
    cursorEl = document.createElement('div');
    cursorEl.className = 'yogi-cursor';
    cursorEl.innerHTML = `
      <span class="yogi-cursor-ripple"></span>
      <svg class="yogi-cursor-svg" viewBox="0 0 32 32" fill="none" aria-hidden="true">
        <path d="M4.5 3.5L27.5 13L17 17L13 27.5L4.5 3.5Z" fill="#885CF5" stroke="#1F123D" stroke-width="2.2" stroke-linejoin="round"/>
        <rect x="10.2" y="10.2" width="2.4" height="4.5" rx="1.2" fill="#FFFFFF"/>
        <rect x="14.4" y="10.2" width="2.4" height="4.5" rx="1.2" fill="#FFFFFF"/>
      </svg>
      <span class="yogi-cursor-label" hidden></span>
    `;
    rippleEl = cursorEl.querySelector('.yogi-cursor-ripple');
    cursorLabelEl = cursorEl.querySelector('.yogi-cursor-label');

    root.append(auraEl, annotationSvg, ringEl, cursorEl, pillEl, captionEl);

    // Esc key & deliberate mouse movement immediately pause execution cleanly
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (isDriving) onInterruptCb?.('escape');
        else clearAnnotations();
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

  function moveCursor(x, y, label = '') {
    if (!cursorEl) return;
    const vw = window.innerWidth || 1200;
    const vh = window.innerHeight || 900;
    const cx = Math.max(4, Math.min(vw - 24, Math.round(x)));
    const cy = Math.max(4, Math.min(vh - 24, Math.round(y)));

    cursorEl.style.setProperty('--cx', `${cx}px`);
    cursorEl.style.setProperty('--cy', `${cy}px`);
    cursorEl.dataset.flipX = String(cx > vw - 260);
    cursorEl.dataset.flipY = String(cy > vh - 80);
    cursorEl.dataset.visible = 'true';

    if (label) {
      cursorLabelEl.textContent = label;
      cursorLabelEl.hidden = false;
    } else {
      cursorLabelEl.hidden = true;
    }
  }

  function highlightRect(rect, label = '') {
    if (!rect || !ringEl || !cursorEl) return;
    ringEl.style.left = `${Math.max(0, Math.round(rect.left - 4))}px`;
    ringEl.style.top = `${Math.max(0, Math.round(rect.top - 4))}px`;
    ringEl.style.width = `${Math.round(rect.width + 8)}px`;
    ringEl.style.height = `${Math.round(rect.height + 8)}px`;
    ringEl.dataset.visible = 'true';

    moveCursor(rect.left + rect.width / 2, rect.top + rect.height / 2, label);
  }

  function buildSketchBoxPath(rect) {
    const pad = 6;
    const x1 = Math.max(4, rect.left - pad);
    const y1 = Math.max(4, rect.top - pad);
    const x2 = Math.min((window.innerWidth || 1200) - 4, rect.left + rect.width + pad);
    const y2 = Math.min((window.innerHeight || 900) - 4, rect.top + rect.height + pad);
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    // Organic slightly hand-drawn Bezier box matching HeyClicky visual aesthetic
    return [
      `M ${x1 + 4} ${y1 + 1}`,
      `Q ${mx} ${y1 - 2.5}, ${x2 - 2} ${y1 + 2}`,
      `Q ${x2 + 2.5} ${my}, ${x2 - 1} ${y2 - 2}`,
      `Q ${mx} ${y2 + 2.5}, ${x1 + 2} ${y2 - 1}`,
      `Q ${x1 - 2.5} ${my}, ${x1 + 6} ${y1 - 1}`,
    ].join(' ');
  }

  function buildSketchUnderlinePath(rect) {
    const x1 = Math.max(4, rect.left - 2);
    const x2 = Math.min((window.innerWidth || 1200) - 4, rect.left + rect.width + 2);
    const y = Math.min((window.innerHeight || 900) - 6, rect.top + rect.height + 4);
    const mx = (x1 + x2) / 2;
    return `M ${x1} ${y + 1} Q ${mx} ${y - 2.5}, ${x2} ${y}`;
  }

  function showAnnotation(rect, { style = 'box', caption = '' } = {}) {
    if (!annotationSvg) return;
    annotationSvg.innerHTML = '';
    const vw = window.innerWidth || 1200;
    const vh = window.innerHeight || 900;
    annotationSvg.setAttribute('viewBox', `0 0 ${vw} ${vh}`);
    annotationSvg.setAttribute('width', String(vw));
    annotationSvg.setAttribute('height', String(vh));

    if (rect && rect.width > 1 && rect.height > 1) {
      if (style === 'ring') {
        highlightRect(rect, '');
      } else {
        const path = document.createElementNS(SVG_NS, 'path');
        const d = style === 'underline' ? buildSketchUnderlinePath(rect) : buildSketchBoxPath(rect);
        path.setAttribute('d', d);
        path.setAttribute('class', 'yogi-sketch-path');
        path.setAttribute('stroke', style === 'underline' ? '#885cf5' : '#ef4444');
        path.setAttribute('stroke-width', style === 'underline' ? '3.2' : '2.8');
        const approxLen = Math.round((rect.width + rect.height) * 2.6 + 80);
        path.style.setProperty('--sketch-len', String(approxLen));
        annotationSvg.appendChild(path);
        moveCursor(rect.left + rect.width + 8, rect.top + rect.height / 2, '');
      }
    }

    if (caption) showCaption(caption);
  }

  function showCaption(caption) {
    if (!captionEl || !captionTextEl) return;
    if (!caption) {
      captionEl.dataset.visible = 'false';
      return;
    }
    captionTextEl.textContent = String(caption);
    captionEl.dataset.visible = 'true';
  }

  function clearAnnotations() {
    if (annotationSvg) annotationSvg.innerHTML = '';
    if (captionEl) captionEl.dataset.visible = 'false';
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
    moveCursor,
    highlightRect,
    showAnnotation,
    showCaption,
    clearAnnotations,
    pulseClick,
    hideCursor,
  });
})();
