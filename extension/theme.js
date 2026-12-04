// Bind only an extension-owned element. On a website this is the isolated overlay host.
(() => {
  if (globalThis.YogiTheme) return;
  // The same colors reach the extension documents and their closed page overlays.
  const palettes = {
    light: {
      paper:'#ffffff', ink:'#1b1b1c', muted:'#606165', line:'#e1e1e3',
      surface:'#f6f6f7', hover:'#ececee', edge:'#c9c9cd', focus:'#405dba',
      shadow:'0 1px 2px #1010140a, 0 12px 32px -12px #10101430',
    },
    dark: {
      paper:'#202022', ink:'#f4f4f5', muted:'#b6b6bc', line:'#3b3b40',
      surface:'#29292d', hover:'#35353a', edge:'#525259', focus:'#a9baff',
      shadow:'0 1px 2px #0004, 0 12px 32px -12px #000a',
    },
  };
  function bind(root) {
    const media = root.ownerDocument.defaultView.matchMedia('(prefers-color-scheme: dark)');
    let theme = 'system';
    function apply() {
      root.dataset.theme = theme;
      const resolved = theme === 'system' ? (media.matches ? 'dark' : 'light') : theme;
      root.dataset.themeResolved = resolved;
      for (const [name, value] of Object.entries(palettes[resolved])) {
        root.style.setProperty('--yj-' + name, value);
      }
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
