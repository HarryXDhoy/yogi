// Shared by extension pages, the service worker and the isolated content world.
(() => {
  if (globalThis.YogiI18n) return;
  const dictionary = globalThis.YogiEnglish;
  const system = () => globalThis.chrome?.i18n?.getUILanguage?.() || globalThis.navigator?.language || 'ko';
  // Korean unless the user picks English or Chrome's language in Settings.
  const normalize = value => value === 'auto' || value === 'en' ? value : 'ko';
  const resolve = (value, browser = system()) => normalize(value) === 'auto'
    ? (/^ko(?:[-_]|$)/i.test(browser) ? 'ko' : 'en') : normalize(value);
  let preference = 'ko', language = resolve(preference), storageReady;
  const listeners = new Set();
  const bindings = new Set();
  const normalizeText = source => source.trim().replace(/\s+/gu, ' ');
  function text(source) {
    if (language === 'ko' || typeof source !== 'string') return source;
    const key = source.trim();
    const normalized = normalizeText(source);
    const english = Object.hasOwn(dictionary,key) ? dictionary[key] : Object.hasOwn(dictionary,normalized) ? dictionary[normalized] : undefined;
    return english === undefined ? source : source.replace(/\S[\s\S]*\S|\S/u, () => english);
  }
  function message(parts, ...values) {
    if (!values.length) return text(parts[0]);
    if (language === 'en') {
      const key = parts.reduce((s, part, i) => s + (i ? '{' + (i-1) + '}' : '') + part, '');
      if (Object.hasOwn(dictionary, key))
        return dictionary[key].replace(/\{(\d+)\}/g, (_, index) => String(values[Number(index)]));
    }
    return String.raw({raw:parts}, ...values);
  }
  const locale = () => language === 'ko' ? 'ko-KR' : 'en-US';
  function date(value, options) { return new Intl.DateTimeFormat(locale(), options).format(value); }
  function onChange(listener, signal) {
    if (signal?.aborted) return;
    listeners.add(listener);
    const remove = () => listeners.delete(listener);
    signal?.addEventListener('abort', remove, {once:true});
    return remove;
  }
  function paint(binding) {
    const node = binding.ref.deref();
    if (!node) { bindings.delete(binding); return; }
    const current = binding.attribute ? node.getAttribute(binding.attribute) : node.nodeValue;
    // A renderer may have replaced its initial label with a draft or site text.
    if (current !== binding.last) { bindings.delete(binding); return; }
    const next = binding.attribute === 'lang' ? language : text(binding.source);
    if (next !== current) {
      if (binding.attribute) node.setAttribute(binding.attribute, next);
      else node.nodeValue = next;
    }
    binding.last = next;
  }
  function set(value) {
    preference = normalize(value);
    const next = resolve(preference);
    if (next === language) return;
    language = next;
    for (const binding of bindings) paint(binding);
    for (const listener of listeners) listener();
  }
  function connectStorage() {
    if (storageReady) return storageReady;
    const storage = globalThis.chrome?.storage;
    if (!storage?.local) return Promise.resolve();
    let revision = 0;
    storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.language) { revision++; set(changes.language.newValue); }
    });
    storageReady = storage.local.get('language').then(state => {
      if (!revision) set(state.language);
    }).catch(() => {});
    return storageReady;
  }
  // Call immediately after inserting a trusted, static template, before adding user
  // content. Track only the text/attributes that existed then, never the host page.
  function bindMarkup(root) {
    if (!root || !root.ownerDocument?.createTreeWalker) return;
    for (const binding of bindings) if (!binding.ref.deref()) bindings.delete(binding);
    function bind(node, attribute, source) {
      if (attribute !== 'lang' && !Object.hasOwn(dictionary, source.trim()) &&
          !Object.hasOwn(dictionary, normalizeText(source))) return;
      const binding = {ref:new WeakRef(node), attribute, source, last:source};
      bindings.add(binding);
      paint(binding);
    }
    const walker = root.ownerDocument.createTreeWalker(root, 5, {
      acceptNode(node) { return node.getAttribute?.('translate') === 'no' || ['STYLE','SCRIPT','NOSCRIPT','TEXTAREA','PRE','CODE'].includes(node.nodeName) ? 2 : 1; }
    });
    for (let node = root; node; node = walker.nextNode()) {
      if (node.nodeType === 3) bind(node, '', node.nodeValue);
      else if (node.nodeType === 1) {
        for (const name of ['title','aria-label','alt','placeholder','lang']) {
          if (node.hasAttribute(name)) bind(node, name, node.getAttribute(name));
        }
      }
    }
    // Textarea values are always verbatim. Only their hints belong to Yogi.
    for (const node of root.querySelectorAll?.('textarea') || [])
      for (const name of ['placeholder','aria-label']) if (node.hasAttribute(name)) bind(node, name, node.getAttribute(name));
  }
  globalThis.YogiI18n = Object.freeze({normalize, resolve, set, text, message, date, locale, onChange, connectStorage, bindMarkup,
    get language() { return language; }, get preference() { return preference; }});
})();
