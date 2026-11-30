(() => {
  const uiText = globalThis.YogiI18n?.message || String.raw;
  const mic = document.getElementById('mic');
  const status = document.getElementById('status');
  const permissions = document.getElementById('permissions');
  async function showPermissionSettingsIfBlocked() {
    try {
      const permission = await navigator.permissions.query({name:'microphone'});
      const refresh = () => { permissions.hidden = permission.state !== 'denied'; };
      refresh();
      permission.addEventListener('change', refresh);
    } catch { /* Some Chrome configurations do not expose microphone permission status. */ }
  }
  permissions.addEventListener('click', async event => {
    if (!event.isTrusted || permissions.hidden) return;
    try {
      await chrome.tabs.create({url:'chrome://settings/content/siteDetails?site=' + encodeURIComponent(location.origin)});
    } catch {
      status.textContent = uiText`Chrome 설정에서 요기의 마이크 사용을 허용한 뒤 돌아와 주세요.`;
    }
  });
  let sending = false;
  async function send(type, fields) {
    const reply = await chrome.runtime.sendMessage({type, ...fields});
    if (!reply?.ok) throw Error(reply?.message || uiText`원래 탭과 다시 연결하려면 그 탭에서 마이크를 눌러 주세요.`);
    return reply.value;
  }
  function close() { window.close(); }
  document.getElementById('close').addEventListener('click', close);
  window.addEventListener('keydown', event => { if (event.key === 'Escape') close(); });
  let input;
  function recognition(dictating) {
    return YogiVoice.session({
      win:window, active:() => !document.hidden && !sending, literal:dictating, maxLength:dictating ? 6000 : 1000,
      update({mic:listening, note}) {
        if (sending) return;
        mic.textContent = listening ? uiText`마이크 끄기` : uiText`마이크 켜기`;
        mic.setAttribute('aria-pressed', String(listening));
        status.textContent = note || '';
      },
      async ask(text) {
        if (sending || document.hidden) return;
        sending = true;
        mic.disabled = true;
        input.close();
        const transcript = document.getElementById('transcript');
        transcript.hidden = false;
        transcript.textContent = text;
        status.textContent = uiText`원래 탭으로 돌아가고 있어요.`;
        try {
          await send('voicePageSubmit', {text});
          close();
        } catch (error) {
          status.textContent = error.message;
        }
      }
    });
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) input?.stop(); });
  window.addEventListener('pagehide', () => input?.close());
  mic.addEventListener('click', event => { if (event.isTrusted && !mic.disabled) input?.toggleMic(true); });
  send('voicePageReady').then(({site,mode,autoStart}) => {
    const dictating=mode==='dictation';
    input=recognition(dictating);
    document.getElementById('heading').textContent=dictating ? uiText`입력칸에 받아쓰기` : uiText`말로 부탁하기`;
    document.getElementById('destination').textContent = dictating ? uiText`마이크가 켜지면 ${site}에서 선택한 입력칸에 넣을 문장을 말해 주세요.` :
      uiText`마이크가 켜지면 할 일을 말해 주세요. 말씀을 마치면 ${site} 탭으로 돌아가요.`;
    void showPermissionSettingsIfBlocked();
    mic.disabled = false;
    status.textContent = '';
    // The worker confirms this tab belongs to a microphone request. A manually
    // opened or expired voice page never gets here.
    if (autoStart===true && !document.hidden) input.toggleMic(true);
  }).catch(error => { status.textContent = error.message; });
})();
