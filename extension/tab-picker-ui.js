(() => {
  const uiText = globalThis.YogiI18n?.message || String.raw;
  const status = document.querySelector('#status');
  const allow = document.querySelector('#allow');
  const onlySite = document.querySelector('#only-site');
  const close = () => window.close();
  document.querySelector('#close').onclick = close;
  window.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  if (location.protocol !== 'chrome-extension:' || !globalThis.chrome?.runtime?.id ||
      !new URLSearchParams(location.search).get('request')) {
    status.textContent = uiText`웹페이지에서 요기를 열고 이동하고 싶은 탭이나 사이트를 질문해 주세요.`;
    return;
  }
  async function rpc(msg) {
    const r = await chrome.runtime.sendMessage(msg);
    if (!r?.ok) throw Error(r?.message || uiText`원래 탭에서 다시 질문해 주세요.`);
    return r.value;
  }
  rpc({type:'routePermissionInfo'}).then(({permission}) => {
    const origin = permission.origins?.[0];
    status.textContent = origin ? uiText`${new URL(origin).hostname}에서 같은 질문을 이어가요. 한 번 허용하면 다른 사이트에서도 다시 묻지 않아요. 설정에서 언제든 끌 수 있어요.` :
      uiText`질문에 나온 탭을 찾으려면 열린 탭의 제목과 주소를 확인할 권한이 필요해요.`;
    if (origin) allow.textContent = uiText`허용하고 계속`;
    allow.hidden = false;
    onlySite.hidden = !origin;
    async function request(wanted, everySite) {
      allow.disabled = onlySite.disabled = true;
      try {
        const granted = await chrome.permissions.request(wanted);
        if (everySite && !granted) {
          status.textContent = uiText`허용하지 않았어요. 이 사이트만 허용해도 작업을 이어갈 수 있어요.`;
          allow.disabled = onlySite.disabled = false;
          return;
        }
        await rpc({type:'routePermissionFinish', granted});
        close();
      } catch (error) { status.textContent = error.message; allow.disabled = onlySite.disabled = false; }
    }
    allow.onclick = () => origin ? request({origins:['http://*/*','https://*/*']}, true) : request(permission, false);
    onlySite.onclick = () => request(permission, false);
  }).catch(error => { status.textContent = error.message; });
})();
