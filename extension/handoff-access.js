(() => {
  const status = document.querySelector('#status');
  const allow = document.querySelector('#allow');
  const close = () => window.close();
  document.querySelector('#close').onclick = close;
  window.addEventListener('keydown', event => { if (event.key === 'Escape') close(); });

  const requestId = new URLSearchParams(location.search).get('request');
  const expired = '이 권한 요청은 끝났어요. 작업을 맡긴 탭에서 진행 상황을 확인해 주세요.';
  if (location.protocol !== 'chrome-extension:' || !globalThis.chrome?.runtime?.id || !requestId) {
    status.textContent = expired;
    return;
  }
  async function send(type, data = {}) {
    const reply = await chrome.runtime.sendMessage({type, requestId, ...data});
    if (!reply?.ok) throw Error(reply?.message || expired);
    return reply.value;
  }
  async function load() {
    const info = await send('agentAccessInfo');
    const origin = info?.origin;
    let site;
    try { site = new URL(origin); } catch { throw Error(expired); }
    if (!['https:', 'http:'].includes(site.protocol) || origin !== site.origin || site.hostname.includes('*'))
      throw Error(expired);
    const permission = {origins:[origin + '/*']};
    status.textContent = origin + '에서 요기가 하던 일을 이어가려면 Chrome에서 이 사이트 접근을 허용해 주세요.';
    allow.hidden = false;
    allow.onclick = async event => {
      if (!event.isTrusted || allow.disabled) return;
      allow.disabled = true;
      let granted;
      try {
        // Chrome requires the permission request to start inside this click.
        granted = await chrome.permissions.request(permission);
      } catch {
        status.textContent = 'Chrome에서 권한 요청을 열지 못했어요. 다시 눌러 주세요.';
        allow.disabled = false;
        return;
      }
      allow.hidden = true;
      try {
        const result = await send('agentAccessFinish', {granted});
        if (granted && result?.granted === true) close();
        else if (granted) status.textContent = 'Chrome에서 이 사이트의 접근 권한을 확인할 수 없어요. 원래 탭에서 진행 상황을 확인해 주세요.';
        else status.textContent = '허용을 취소했어요. 이 창을 닫으면 원래 탭으로 돌아갈 수 있어요.';
      } catch (error) {
        status.textContent = (granted ? '사이트 접근은 허용됐어요. ' : '') + (error.message || expired);
      }
    };
  }
  load().catch(error => { status.textContent = error.message || expired; });
})();
