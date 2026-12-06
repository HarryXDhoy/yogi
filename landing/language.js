// Language applies to this public page. Saved choices stay on this origin.
(() => {
  const valid = (value) => value === 'en' || value === 'ko';

  function detectBrowserLanguage() {
    try {
      const list = Array.isArray(navigator.languages) && navigator.languages.length
        ? navigator.languages
        : (navigator.language ? [navigator.language] : []);
      const primary = String(list[0] || '').trim().toLowerCase();
      return primary.startsWith('ko') ? 'ko' : 'en';
    } catch {
      return 'en';
    }
  }

  let requested = null;
  try {
    const url = new URL(location.href);
    requested = url.searchParams.get('lang');
  } catch {}

  let saved = null;
  try { saved = localStorage.getItem('yogi.language'); } catch { /* Storage may be disabled. */ }

  let currentLang = valid(requested) ? requested : (valid(saved) ? saved : detectBrowserLanguage());
  if (valid(requested)) {
    try { localStorage.setItem('yogi.language', currentLang); } catch {}
  }

  const alternate = document.querySelector('[data-language-link]');
  const origTextMap = new WeakMap();
  const origAttrMap = new WeakMap();
  const TRANSLATABLE_ATTRS = ['title', 'alt', 'aria-label', 'placeholder', 'content'];

  function translateToEn(value) {
    const strings = globalThis.YogiSiteEnglish || {};
    const key = String(value || '').trim().replace(/\s+/g, ' ');
    return Object.hasOwn(strings, key)
      ? value.replace(/\S[\s\S]*\S|\S/u, () => strings[key])
      : value;
  }

  function translateForCurrent(value) {
    return currentLang === 'en' ? translateToEn(value) : value;
  }

  globalThis.YogiSiteText = translateForCurrent;

  function updateLink() {
    if (!alternate) return;
    const other = currentLang === 'ko' ? 'en' : 'ko';
    alternate.textContent = other === 'en' ? 'English' : '한국어';
    alternate.lang = alternate.hreflang = other;
    try {
      const next = new URL(location.href);
      next.searchParams.set('lang', other);
      alternate.href = next.href;
    } catch {
      alternate.setAttribute('href', `?lang=${other}`);
    }
  }

  function applyDomLanguage(lang) {
    const walker = document.createTreeWalker(document.documentElement, 5, {
      acceptNode(n) {
        return ['STYLE', 'SCRIPT', 'NOSCRIPT', 'CODE'].includes(n.nodeName) || n === alternate ? 2 : 1;
      },
    });
    for (let n; (n = walker.nextNode());) {
      if (n.nodeType === 3) {
        if (!origTextMap.has(n)) origTextMap.set(n, n.nodeValue);
        const koVal = origTextMap.get(n);
        const nextVal = lang === 'en' ? translateToEn(koVal) : koVal;
        if (n.nodeValue !== nextVal) n.nodeValue = nextVal;
      } else if (n.nodeType === 1) {
        let attrStore = origAttrMap.get(n);
        for (const a of TRANSLATABLE_ATTRS) {
          if (!n.hasAttribute(a)) continue;
          if (!attrStore) {
            attrStore = new Map();
            origAttrMap.set(n, attrStore);
          }
          if (!attrStore.has(a)) attrStore.set(a, n.getAttribute(a));
          const koAttr = attrStore.get(a);
          const nextAttr = lang === 'en' ? translateToEn(koAttr) : koAttr;
          if (n.getAttribute(a) !== nextAttr) n.setAttribute(a, nextAttr);
        }
      }
    }

    const localeMeta = document.querySelector('meta[property="og:locale"]');
    if (localeMeta) localeMeta.content = lang === 'en' ? 'en_US' : 'ko_KR';

    for (const link of document.querySelectorAll('a[href*="PRIVACY"]')) {
      if (lang === 'en') {
        link.href = link.href.replace(/PRIVACY\.md$/, 'PRIVACY.en.md');
      } else {
        link.href = link.href.replace(/PRIVACY\.en\.md$/, 'PRIVACY.md');
      }
    }
  }

  function setLanguage(nextLang, { persist = false, updateUrl = false } = {}) {
    const lang = valid(nextLang) ? nextLang : 'en';
    currentLang = lang;
    globalThis.YogiSiteLang = lang;
    document.documentElement.lang = lang;
    if (persist) {
      try { localStorage.setItem('yogi.language', lang); } catch {}
    }
    if (updateUrl) {
      try {
        const nextUrl = new URL(location.href);
        nextUrl.searchParams.set('lang', lang);
        history.replaceState(null, '', nextUrl.pathname + nextUrl.search + nextUrl.hash);
      } catch {}
    }
    applyDomLanguage(lang);
    updateLink();
    try {
      window.dispatchEvent(new CustomEvent('yogi:langchange', { detail: { lang } }));
    } catch {}
    return lang;
  }

  globalThis.YogiSetSiteLang = (nextLang) => setLanguage(nextLang, { persist: true, updateUrl: true });

  if (alternate) {
    alternate.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      const next = currentLang === 'ko' ? 'en' : 'ko';
      setLanguage(next, { persist: true, updateUrl: true });
    });
  }

  addEventListener('hashchange', updateLink);
  setLanguage(currentLang, { persist: false, updateUrl: false });
})();
