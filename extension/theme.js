// Bind only an extension-owned element. On a website this is the isolated overlay host.
(() => {
  if (globalThis.YogiTheme) return;
  function bind(root) {
    const media = root.ownerDocument.defaultView.matchMedia('(prefers-color-scheme: dark)');
    let theme = 'system';
    function apply() {
      root.dataset.theme = theme;
      root.dataset.themeResolved = theme === 'system' ? (media.matches ? 'dark' : 'light') : theme;
    }
    function set(value) {
      theme = value === 'light' || value === 'dark' ? value : 'system';
      apply();
    }
    media.addEventListener('change', apply);
    apply();
    return {set, destroy:() => media.removeEventListener('change', apply)};
  }
  globalThis.YogiTheme = {bind};
})();
