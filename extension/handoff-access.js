(() => {
  const uiText = globalThis.YogiI18n?.message || String.raw;
  const status = document.querySelector('#status');
  const allow = document.querySelector('#allow');
  const onlySite = document.querySelector('#only-site');
  const stop = document.querySelector('#stop');
  const close = () => window.close();
  document.querySelector('#close').onclick = close;

  const requestId = new URLSearchParams(location.search).get('request');
  const expired = () => uiText`이 권한 요청은 끝났어요. 작업을 맡긴 탭에서 진행 상황을 확인해 주세요.`;
  if (location.protocol !== 'chrome-extension:' || !globalThis.chrome?.runtime?.id || !requestId) {
    status.textContent = expired();
    return;
  }
  async function send(type, data = {}) {
    const reply = await chrome.runtime.sendMessage({type, requestId, ...data});
    if (!reply?.ok) throw Error(reply?.message || expired());
    return reply.value;
  }
  let stopping = false, finished = false;
  async function stopTask(event) {
    if (!event.isTrusted || stopping) return;
    if (finished) { close(); return; }
    stopping = true;
    stop.disabled = true;
    allow.disabled = onlySite.disabled = true;
    try {
      const result=await send('agentAccessCancel');
      if (result?.stopped) { close(); return; }
      finished = true;
      stopping = false;
      allow.hidden = onlySite.hidden = stop.hidden = true;
      status.textContent = uiText`이 권한 대기는 끝났어요. 현재 작업은 요기 패널에서 확인해 주세요.`;
    } catch (error) {
      status.textContent = error.message || expired();
      stop.disabled = false;
      stopping = false;
    }
  }
  stop.onclick = stopTask;
  document.querySelector('#close').onclick = stopTask;
  window.addEventListener('keydown', event => {
    if (event.key==='Escape' && event.isTrusted && !event.isComposing) {
      event.preventDefault();
      void stopTask(event);
    }
  });
  async function load() {
    const info = await send('agentAccessInfo');
    const origin = info?.origin;
    let site;
    try { site = new URL(origin); } catch { throw Error(expired()); }
    if (!['https:', 'http:'].includes(site.protocol) || origin !== site.origin || site.hostname.includes('*'))
      throw Error(expired());
    status.textContent = uiText`${origin}에서 작업을 이어가요. 한 번 허용하면 다른 사이트에서도 다시 묻지 않아요. 설정에서 언제든 끌 수 있어요.`;
    allow.hidden = onlySite.hidden = stop.hidden = false;
    async function request(event, origins, everySite) {
      if (!event.isTrusted || allow.disabled) return;
      allow.disabled = onlySite.disabled = true;
      let granted;
      try {
        // Chrome requires the permission request to start inside this click.
        granted = await chrome.permissions.request({origins});
      } catch {
        if (stopping) return;
        status.textContent = uiText`Chrome에서 권한 요청을 열지 못했어요. 다시 눌러 주세요.`;
        allow.disabled = onlySite.disabled = false;
        return;
      }
      if (stopping) return;
      if (everySite && !granted) {
        // Declining every site still leaves this one site to choose.
        status.textContent = uiText`허용하지 않았어요. 이 사이트만 허용해도 작업을 이어갈 수 있어요.`;
        allow.disabled = onlySite.disabled = false;
        return;
      }
      allow.hidden = onlySite.hidden = true;
      try {
        const result = await send('agentAccessFinish', {granted});
        finished = true;
        stop.hidden = true;
        if (granted && result?.granted === true) close();
        else if (granted) status.textContent = uiText`Chrome에서 이 사이트의 접근 권한을 확인할 수 없어요. 원래 탭에서 진행 상황을 확인해 주세요.`;
        else status.textContent = result?.stopped ? uiText`사이트 접근을 기다리던 작업을 멈췄어요.` : uiText`이 사이트 접근을 허용하지 않았어요.`;
      } catch (error) {
        status.textContent = (granted ? uiText`사이트 접근은 허용됐어요. ` : '') + (error.message || expired());
      }
    }
    allow.onclick = event => request(event, ['http://*/*','https://*/*'], true);
    onlySite.onclick = event => request(event, [origin + '/*'], false);
  }
  load().catch(error => {
    finished = true;
    status.textContent = error.message || expired();
  });
})();
