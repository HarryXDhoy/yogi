// Website page-view analytics only. This file is not loaded by the extension.
(() => {
  if (location.protocol !== 'https:' || navigator.doNotTrack === '1' ||
      navigator.globalPrivacyControl === true ||
      document.querySelector('script[data-yogi-analytics]')) return;

  window.va = window.va || function () {
    (window.vaq = window.vaq || []).push(arguments);
  };
  window.va('beforeSend', event => {
    if (!event || event.type !== 'pageview') return null;
    try {
      const url = new URL(event.url);
      if (url.origin !== location.origin) return null;
      url.search = '';
      url.hash = '';
      return {...event, url: url.href};
    } catch { return null; }
  });

  const script = document.createElement('script');
  script.defer = true;
  script.src = '/_vercel/insights/script.js';
  script.dataset.yogiAnalytics = 'pageviews';
  document.head.appendChild(script);
})();
