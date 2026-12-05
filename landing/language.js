// Language applies to this public page. Saved choices stay on this origin.
(() => {
  const url = new URL(location.href);
  const requested = url.searchParams.get('lang');
  let saved;
  try { saved = localStorage.getItem('yogi.language'); } catch { /* Storage may be disabled. */ }
  const valid = value => value === 'en' || value === 'ko';
  const language = valid(requested) ? requested : valid(saved) ? saved : 'ko';
  if (valid(requested)) try { localStorage.setItem('yogi.language', language); } catch {}
  const alternate = document.querySelector('[data-language-link]');
  const other = language === 'ko' ? 'en' : 'ko';
  if (alternate) {
    alternate.textContent = other === 'en' ? 'English' : '한국어';
    alternate.lang = alternate.hreflang = other;
  }
  function updateLink() {
    if (!alternate) return;
    const next = new URL(location.href);
    next.searchParams.set('lang',other);
    alternate.href = next.href;
  }
  updateLink();
  addEventListener('hashchange',updateLink);
  document.documentElement.lang = language;
  const strings = globalThis.YogiSiteEnglish;
  function translate(value) {
    const key = value.trim().replace(/\s+/g,' ');
    return language === 'en' && Object.hasOwn(strings,key)
      ? value.replace(/\S[\s\S]*\S|\S/u, () => strings[key]) : value;
  }
  globalThis.YogiSiteText = translate;
  if (language !== 'en') return;
  const walker = document.createTreeWalker(document.documentElement,5,{
    acceptNode(n) { return ['STYLE','SCRIPT','NOSCRIPT','CODE'].includes(n.nodeName) || n === alternate ? 2 : 1; }
  });
  for (let n; (n=walker.nextNode());) {
    if (n.nodeType === 3) n.nodeValue = translate(n.nodeValue);
    else for (const a of ['title','alt','aria-label','placeholder','content']) {
      if (n.hasAttribute(a)) n.setAttribute(a,translate(n.getAttribute(a)));
    }
  }
  const locale = document.querySelector('meta[property="og:locale"]');
  if (locale) locale.content = 'en_US';
  for (const link of document.querySelectorAll('a[href$="/PRIVACY.md"]'))
    link.href = link.href.replace(/PRIVACY\.md$/,'PRIVACY.en.md');
})();
