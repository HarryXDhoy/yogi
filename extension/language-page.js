(() => {
  const language = YogiI18n;
  language.bindMarkup(document.documentElement);
  const picker = document.getElementById('language');
  const note = document.getElementById('language-note');
  const show = () => { if (picker) picker.value = language.preference; };
  const policy = document.querySelector('a[href$="/PRIVACY.md"]');
  function updatePolicy() {
    if (policy) policy.href = 'https://github.com/HarryXDhoy/yogi/blob/main/' +
      (language.language === 'en' ? 'PRIVACY.en.md' : 'PRIVACY.md');
  }
  language.onChange(updatePolicy);
  updatePolicy();
  language.connectStorage().then(() => { show(); if (picker) picker.disabled = false; });
  if (!picker) return;
  chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.language) show(); });
  picker.addEventListener('change', async () => {
    const value = picker.value;
    picker.disabled = true;
    try {
      await chrome.storage.local.set({language:value});
      language.set(value);
      note.textContent = '';
    } catch {
      note.textContent = language.text('언어 설정을 저장하지 못했어요. 다시 선택해 주세요.');
    } finally { show(); picker.disabled = false; }
  });
})();
