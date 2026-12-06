// Aside-style Local Vault Auto-Save Detector & Shadow DOM Prompt (v2.8.0)
// Active ONLY on https: (plus http://localhost / http://127.0.0.1).
// Never runs on insecure http:, respects 3.5s autofill cooldown, ignores signup/change-password forms,
// and renders the translucent prompt strictly in the top frame (window.top === window).
(() => {
  if (globalThis.__yogiVaultCaptureMounted) return;
  globalThis.__yogiVaultCaptureMounted = true;

  const HOST_ID = 'yogi-vault-save-host';
  const AUTOFILL_COOLDOWN_MS = 3500;
  const SPA_PASSWORD_WINDOW_MS = 5000;
  const LOGIN_BTN_RE = /(?:log\s*in|sign\s*in|signin|login|continue|next|submit|로그인|계속|다음|확인|입장)/i;

  const passwordInputTimestamps = new WeakMap();
  let lastEditedPassword = { el: null, ts: 0 };
  let lastOfferedSig = '';
  let lastOfferedAt = 0;

  function isAllowedOrigin() {
    try {
      const proto = location.protocol;
      const host = String(location.hostname || '').toLowerCase();
      return proto === 'https:' || host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
    } catch {
      return false;
    }
  }

  function isInAutofillCooldown() {
    const filledAt = Number(window.__yogiVaultAutofilledAt || 0);
    return filledAt > 0 && (Date.now() - filledAt) < AUTOFILL_COOLDOWN_MS;
  }

  function isElementVisible(el) {
    if (!el || !el.isConnected || el.disabled) return false;
    try {
      const st = window.getComputedStyle(el);
      if (st && (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0)) {
        return false;
      }
      const r = el.getBoundingClientRect?.();
      if (r && r.width === 0 && r.height === 0) return false;
    } catch {}
    return true;
  }

  function collectPasswordFields(scopeRoot) {
    const root = scopeRoot && typeof scopeRoot.querySelectorAll === 'function' ? scopeRoot : document;
    return [...(root.querySelectorAll('input') || [])].filter((el) => {
      if (!el || el.disabled) return false;
      const t = String(el.getAttribute?.('type') || el.type || '').toLowerCase();
      return t === 'password';
    });
  }

  function findNearbyUsernameField(pwEl, scopeRoot) {
    const root = scopeRoot && typeof scopeRoot.querySelectorAll === 'function' ? scopeRoot : document;
    const allInputs = [...(root.querySelectorAll('input') || [])];
    const scoreField = (el) => {
      const type = String(el.getAttribute?.('type') || el.type || 'text').toLowerCase();
      if (['password', 'hidden', 'checkbox', 'radio', 'submit', 'button', 'reset', 'file'].includes(type)) return -1;
      const auto = String(el.getAttribute?.('autocomplete') || '').toLowerCase();
      const name = String(el.getAttribute?.('name') || el.name || '').toLowerCase();
      if (type === 'email' || auto.includes('username') || auto === 'email') return 3;
      if (/(?:user|id|email|login)/i.test(name)) return 2;
      if (type === 'text' || type === '') return 1;
      return 0;
    };

    const allCandidates = allInputs.filter((el) => {
      if (!el || el === pwEl || el.disabled) return false;
      if (scoreField(el) <= 0) return false;
      const val = String(el.value || '').trim();
      return val.length > 0 && isElementVisible(el);
    });

    if (allCandidates.length === 0) return null;

    // Prefer a field preceding pwEl in document order (tie-break by semantic score)
    let bestPreceding = null;
    let bestPrecedingScore = -1;
    let bestAny = allCandidates[0];
    let bestAnyScore = scoreField(allCandidates[0]);
    for (const c of allCandidates) {
      const sc = scoreField(c);
      if (sc > bestAnyScore) {
        bestAny = c;
        bestAnyScore = sc;
      }
      try {
        if (typeof c.compareDocumentPosition === 'function') {
          const pos = c.compareDocumentPosition(pwEl);
          if ((pos & Node.DOCUMENT_POSITION_FOLLOWING) && sc >= bestPrecedingScore) {
            bestPreceding = c;
            bestPrecedingScore = sc;
          }
        }
      } catch {}
    }
    return bestPreceding || bestAny;
  }

  function tryOfferFromScope(scopeRoot, preferredPwEl = null) {
    if (!isAllowedOrigin() || isInAutofillCooldown()) return;

    const pwFields = collectPasswordFields(scopeRoot);
    if (pwFields.length === 0 && preferredPwEl) {
      pwFields.push(preferredPwEl);
    }
    const nonEmptyPw = pwFields.filter((el) => typeof el.value === 'string' && el.value.length > 0);
    if (nonEmptyPw.length === 0) return;

    // Ignore signup / change-password forms with >= 2 distinct non-empty password values or new-password fields
    const distinctPasswords = new Set(nonEmptyPw.map((el) => el.value));
    if (distinctPasswords.size >= 2) return;
    if (nonEmptyPw.some((el) => /\bnew-password\b/i.test(String(el.getAttribute?.('autocomplete') || '')))) {
      return;
    }

    const pwEl = (preferredPwEl && preferredPwEl.value) ? preferredPwEl : nonEmptyPw[0];
    const password = String(pwEl.value || '');
    if (!password) return;

    const userField = findNearbyUsernameField(pwEl, scopeRoot) ||
      (scopeRoot !== document ? findNearbyUsernameField(pwEl, document) : null);
    const username = String(userField?.value || '').trim();
    if (!username) return;

    const sig = `${location.hostname}|${username}|${password.length}`;
    if (sig === lastOfferedSig && (Date.now() - lastOfferedAt) < 1200) {
      return;
    }
    lastOfferedSig = sig;
    lastOfferedAt = Date.now();

    try {
      const res = chrome.runtime?.sendMessage?.({
        type: 'YOGI_VAULT_OFFER_SAVE',
        origin: location.origin,
        domain: location.hostname,
        username,
        password,
      });
      if (res && typeof res.catch === 'function') res.catch(() => {});
    } catch {}
  }

  // Track password field edits
  document.addEventListener('input', (ev) => {
    const target = ev?.target;
    if (!target || target.tagName !== 'INPUT') return;
    const type = String(target.getAttribute?.('type') || target.type || '').toLowerCase();
    if (type !== 'password') return;
    if (typeof target.value === 'string' && target.value.length > 0) {
      const now = Date.now();
      passwordInputTimestamps.set(target, now);
      lastEditedPassword = { el: target, ts: now };
    }
  }, true);

  // (a) Standard <form> submit (document capture + direct form bindings)
  document.addEventListener('submit', (ev) => {
    const form = ev?.target;
    if (!form) return;
    tryOfferFromScope(form);
  }, true);
  try {
    for (const form of document.querySelectorAll?.('form') || []) {
      form.addEventListener?.('submit', (ev) => {
        tryOfferFromScope(ev?.target || form);
      }, true);
    }
  } catch {}

  // (b) Enter key inside non-empty password input
  document.addEventListener('keydown', (ev) => {
    if (!ev || ev.key !== 'Enter') return;
    const target = ev.target;
    if (!target || target.tagName !== 'INPUT') return;
    const type = String(target.getAttribute?.('type') || target.type || '').toLowerCase();
    if (type !== 'password' || !target.value) return;
    tryOfferFromScope(target.form || document, target);
  }, true);

  // (c) SPA login button click within 5s of password edit
  document.addEventListener('click', (ev) => {
    const rawTarget = ev?.target;
    if (!rawTarget || typeof rawTarget.closest !== 'function') return;
    if (rawTarget.closest(`#${HOST_ID}`)) return;
    const btn = rawTarget.closest('button[type="submit"], input[type="submit"], button, [role="button"]');
    if (!btn) return;

    const now = Date.now();
    const recentPw = lastEditedPassword.el && lastEditedPassword.el.isConnected && (now - lastEditedPassword.ts) <= SPA_PASSWORD_WINDOW_MS
      ? lastEditedPassword.el
      : null;
    if (!recentPw || !recentPw.value) return;

    const btnType = String(btn.getAttribute?.('type') || btn.type || '').toLowerCase();
    const btnLabel = String(btn.innerText || btn.textContent || btn.value || btn.getAttribute?.('aria-label') || '').trim();
    if (btnType !== 'submit' && !LOGIN_BTN_RE.test(btnLabel)) return;

    const scopeRoot = btn.form || recentPw.form || btn.closest?.('[role="dialog"], section, main, form') || document;
    tryOfferFromScope(scopeRoot, recentPw);
  }, true);

  // ==================== Translucent Shadow DOM Prompt Card (Top Frame Only) ====================

  let autoHideTimer = null;

  function removePromptHost() {
    if (autoHideTimer) {
      clearTimeout(autoHideTimer);
      autoHideTimer = null;
    }
    const existing = document.getElementById(HOST_ID);
    if (existing) existing.remove();
  }

  async function resolveLocale() {
    try {
      const sync = await globalThis.chrome?.storage?.sync?.get?.(['locale']);
      if (sync?.locale === 'en' || sync?.locale === 'ko') return sync.locale;
    } catch {}
    let lang = 'en';
    try {
      lang =
        globalThis.chrome?.i18n?.getUILanguage?.() ||
        (typeof navigator !== 'undefined' ? navigator.language : '') ||
        'en';
    } catch {}
    return /^ko\b/i.test(lang) ? 'ko' : 'en';
  }

  function detectDarkTheme() {
    try {
      const explicit = document.documentElement?.getAttribute?.('data-theme');
      if (explicit === 'dark') return true;
      if (explicit === 'light') return false;
      return Boolean(window.matchMedia?.('(prefers-color-scheme: dark)')?.matches);
    } catch {
      return false;
    }
  }

  function buildCopy(locale, isUpdate) {
    const isEn = locale === 'en';
    return {
      title: isUpdate
        ? (isEn ? 'Update saved password?' : '비밀번호를 업데이트할까요?')
        : (isEn ? 'Save login to Yogi Vault?' : '요기 Vault에 저장할까요?'),
      sub: isEn ? 'Encrypted locally on this device only' : '이 기기에만 암호화해 저장해요',
      saveBtn: isUpdate ? (isEn ? 'Update' : '업데이트') : (isEn ? 'Save' : '저장'),
      laterBtn: isEn ? 'Not now' : '나중에',
      neverBtn: isEn ? 'Never' : '이 사이트 제외',
      savedToast: isEn ? 'Encrypted and saved on this device' : '이 기기에 암호화 저장됨',
    };
  }

  async function renderVaultSavePrompt({ offerId, domain, usernameMasked, isUpdate = false }) {
    if (window.top !== window) return;
    if (!offerId || !domain) return;

    removePromptHost();

    const locale = await resolveLocale();
    const copy = buildCopy(locale, Boolean(isUpdate));
    const dark = detectDarkTheme();

    const host = document.createElement('div');
    host.id = HOST_ID;
    host.style.cssText = 'all: initial; position: fixed; top: 16px; right: 16px; z-index: 2147483647; pointer-events: auto;';

    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = `
      :host, :host * {
        box-sizing: border-box;
        font-family: -apple-system, BlinkMacSystemFont, 'Apple SD Gothic Neo', 'Pretendard Variable', 'Pretendard', 'Noto Sans KR', 'Segoe UI', sans-serif !important;
      }
      .yv-card {
        width: 320px;
        max-width: calc(100vw - 32px);
        padding: 15px 16px;
        border-radius: 22px;
        background: ${dark ? 'rgba(30, 30, 36, 0.88)' : 'rgba(255, 255, 255, 0.90)'};
        color: ${dark ? '#f2f2f6' : '#1f1f23'};
        border: 1px solid ${dark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(31, 31, 35, 0.08)'};
        backdrop-filter: blur(22px) saturate(165%);
        -webkit-backdrop-filter: blur(22px) saturate(165%);
        box-shadow: ${dark
          ? '0 16px 40px -10px rgba(0, 0, 0, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.08)'
          : '0 14px 34px -8px rgba(31, 31, 35, 0.14), 0 2px 6px rgba(31, 31, 35, 0.05), inset 0 1px 0 rgba(255, 255, 255, 0.9)'};
        animation: yvEnter 200ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
      }
      @keyframes yvEnter {
        from { opacity: 0; transform: translateY(-8px) scale(0.97); }
        to { opacity: 1; transform: translateY(0) scale(1); }
      }
      @media (prefers-reduced-motion: reduce) {
        .yv-card { animation: none; }
      }
      .yv-head {
        display: flex;
        align-items: center;
        gap: 10px;
      }
      .yv-icon {
        width: 34px;
        height: 34px;
        border-radius: 12px;
        background: linear-gradient(135deg, #885cf5 0%, #6d8dff 100%);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        box-shadow: 0 4px 12px rgba(136, 92, 245, 0.32), inset 0 1px 0 rgba(255,255,255,0.4);
      }
      .yv-title {
        font-size: 14px;
        font-weight: 700;
        line-height: 1.3;
        margin: 0;
      }
      .yv-sub {
        font-size: 11.5px;
        color: ${dark ? '#a0a0ae' : '#666670'};
        margin: 2px 0 0;
      }
      .yv-meta {
        margin-top: 11px;
        padding: 8px 11px;
        border-radius: 14px;
        background: ${dark ? 'rgba(46, 46, 54, 0.72)' : 'rgba(242, 241, 237, 0.85)'};
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        font-size: 12px;
      }
      .yv-domain {
        font-weight: 600;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .yv-user {
        color: ${dark ? '#a0a0ae' : '#666670'};
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .yv-actions {
        margin-top: 12px;
        display: flex;
        align-items: center;
        gap: 6px;
      }
      .yv-btn {
        border: 0;
        border-radius: 999px;
        height: 32px;
        padding: 0 12px;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        transition: transform 140ms ease, opacity 140ms ease;
      }
      .yv-btn:active {
        transform: scale(0.97);
      }
      .yv-btn-primary {
        background: #885cf5;
        color: #ffffff;
        box-shadow: 0 3px 10px rgba(136, 92, 245, 0.30);
      }
      .yv-btn-ghost {
        background: ${dark ? 'rgba(255,255,255,0.08)' : 'rgba(31,31,35,0.06)'};
        color: ${dark ? '#f2f2f6' : '#1f1f23'};
      }
      .yv-btn-muted {
        background: transparent;
        color: ${dark ? '#a0a0ae' : '#666670'};
        margin-left: auto;
        padding: 0 8px;
      }
      .yv-toast {
        font-size: 13px;
        font-weight: 600;
        text-align: center;
        padding: 6px 4px;
        color: ${dark ? '#a8e6cf' : '#15803d'};
      }
    `;

    const card = document.createElement('div');
    card.className = 'yv-card';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', copy.title);

    const head = document.createElement('div');
    head.className = 'yv-head';

    const icon = document.createElement('div');
    icon.className = 'yv-icon';
    icon.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>';

    const headText = document.createElement('div');
    const titleEl = document.createElement('p');
    titleEl.className = 'yv-title';
    titleEl.textContent = copy.title;
    const subEl = document.createElement('p');
    subEl.className = 'yv-sub';
    subEl.textContent = copy.sub;
    headText.append(titleEl, subEl);
    head.append(icon, headText);

    const meta = document.createElement('div');
    meta.className = 'yv-meta';
    const domEl = document.createElement('span');
    domEl.className = 'yv-domain';
    domEl.textContent = domain;
    const userEl = document.createElement('span');
    userEl.className = 'yv-user';
    userEl.textContent = usernameMasked || '';
    meta.append(domEl, userEl);

    const actions = document.createElement('div');
    actions.className = 'yv-actions';

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'yv-btn yv-btn-primary';
    saveBtn.setAttribute('data-vault-action', 'save');
    saveBtn.textContent = copy.saveBtn;

    const laterBtn = document.createElement('button');
    laterBtn.type = 'button';
    laterBtn.className = 'yv-btn yv-btn-ghost';
    laterBtn.setAttribute('data-vault-action', 'dismiss');
    laterBtn.textContent = copy.laterBtn;

    const neverBtn = document.createElement('button');
    neverBtn.type = 'button';
    neverBtn.className = 'yv-btn yv-btn-muted';
    neverBtn.setAttribute('data-vault-action', 'never');
    neverBtn.textContent = copy.neverBtn;

    actions.append(saveBtn, laterBtn, neverBtn);
    card.append(head, meta, actions);
    shadow.append(style, card);
    (document.body || document.documentElement).appendChild(host);

    autoHideTimer = setTimeout(removePromptHost, 45_000);
    autoHideTimer?.unref?.();

    saveBtn.addEventListener('click', async () => {
      saveBtn.disabled = true;
      try {
        const res = await chrome.runtime.sendMessage({
          type: 'YOGI_VAULT_CONFIRM_SAVE',
          offerId,
        });
        if (res?.ok) {
          card.innerHTML = '';
          const toast = document.createElement('div');
          toast.className = 'yv-toast';
          toast.textContent = copy.savedToast;
          card.appendChild(toast);
          if (autoHideTimer) clearTimeout(autoHideTimer);
          autoHideTimer = setTimeout(removePromptHost, 2500);
          autoHideTimer?.unref?.();
          return;
        }
      } catch {}
      removePromptHost();
    });

    laterBtn.addEventListener('click', () => {
      try {
        chrome.runtime?.sendMessage?.({ type: 'YOGI_VAULT_DISMISS_SAVE', offerId })?.catch?.(() => {});
      } catch {}
      removePromptHost();
    });

    neverBtn.addEventListener('click', () => {
      try {
        chrome.runtime?.sendMessage?.({ type: 'YOGI_VAULT_EXCLUDE_DOMAIN', offerId, domain })?.catch?.(() => {});
      } catch {}
      removePromptHost();
    });
  }

  chrome.runtime?.onMessage?.addListener?.((msg, _sender, sendResponse) => {
    if (!msg || msg.type !== 'YOGI_SHOW_VAULT_SAVE_PROMPT') return false;
    if (window.top !== window) return false;
    void renderVaultSavePrompt(msg)
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  });
})();
