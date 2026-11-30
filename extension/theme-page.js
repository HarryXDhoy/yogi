// Extension-owned settings and permission pages can read the single appearance preference.
(() => {
  const uiText = globalThis.YogiI18n?.message || String.raw;
  const appearance = YogiTheme.bind(document.documentElement);
  let storageRevision = 0;
  function apply(value) {
    appearance.set(value);
    const picker = document.getElementById('theme');
    if (picker) picker.value = document.documentElement.dataset.theme;
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.theme) {
      storageRevision++;
      apply(changes.theme.newValue);
    }
  });
  const ready = chrome.storage.local.get('theme').then(({theme}) => {
    if (storageRevision === 0) apply(theme);
  }).catch(() => {});
  document.addEventListener('DOMContentLoaded', async () => {
    const picker = document.getElementById('theme');
    if (!picker) return;
    await ready;
    picker.value = document.documentElement.dataset.theme;
    picker.disabled = false;
    picker.addEventListener('change', async () => {
      const note = document.getElementById('theme-note');
      const desired = picker.value;
      const revision = storageRevision;
      picker.disabled = true;
      try {
        await chrome.storage.local.set({theme:desired});
        if (storageRevision === revision) apply(desired);
        note.textContent = '';
      } catch {
        note.textContent = uiText`화면 테마를 저장하지 못했어요. 다시 선택해 주세요.`;
      } finally {
        picker.value = document.documentElement.dataset.theme;
        picker.disabled = false;
      }
    });
  }, {once:true});
})();
