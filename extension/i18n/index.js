// Bilingual i18n helper (ko / en) with Chrome UI locale auto-detection & chrome.storage.sync persistence.
globalThis.YogiI18n = (() => {
  function detectDefaultLocale() {
    try {
      const uiLang = globalThis.chrome?.i18n?.getUILanguage?.() || globalThis.navigator?.language || 'ko';
      return /^en\b/i.test(uiLang) ? 'en' : 'ko';
    } catch {
      return 'ko';
    }
  }

  function normalize(value) {
    if (value === 'en' || value === 'ko') return value;
    return detectDefaultLocale();
  }

  async function getLocale() {
    try {
      const data = await chrome.storage.sync.get(['locale']);
      if (data?.locale === 'ko' || data?.locale === 'en') return data.locale;
    } catch {
      // Fallback to browser UI language
    }
    return detectDefaultLocale();
  }

  async function setLocale(locale) {
    const next = normalize(locale);
    try {
      await chrome.storage.sync.set({ locale: next });
    } catch {
      // Ignore if storage unavailable
    }
    return next;
  }

  function t(locale, key, vars = null) {
    const norm = locale === 'en' ? 'en' : 'ko';
    const dict = globalThis.YogiI18nLocales?.[norm] || globalThis.YogiI18nLocales?.ko || {};
    let str = Object.hasOwn(dict, key) ? dict[key] : (globalThis.YogiI18nLocales?.ko?.[key] || key);
    if (vars && typeof vars === 'object') {
      for (const [k, v] of Object.entries(vars)) {
        str = str.replaceAll(`{${k}}`, String(v));
      }
    }
    return str;
  }

  function formatKrw(amount) {
    return Number(amount || 0).toLocaleString('ko-KR');
  }

  function formatCredits(amount) {
    return Number(amount || 0).toLocaleString('en-US');
  }

  function formatResetDate(iso, locale = 'ko') {
    if (!iso) return '';
    try {
      const dt = new Date(iso);
      return dt.toLocaleDateString(locale === 'en' ? 'en-US' : 'ko-KR', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return '';
    }
  }

  return Object.freeze({
    detectDefaultLocale,
    normalize,
    getLocale,
    setLocale,
    t,
    formatKrw,
    formatCredits,
    formatResetDate,
  });
})();
