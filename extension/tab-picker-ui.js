(() => {
  const uiText = globalThis.YogiI18n?.message || String.raw;
  const status = document.querySelector('#status');
  const allow = document.querySelector('#allow');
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
    status.textContent = origin ? uiText`${new URL(origin).hostname}에서 같은 질문을 이어가려면 이 사이트에 접근할 권한이 필요해요.` :
      uiText`질문에 나온 탭을 찾으려면 열린 탭의 제목과 주소를 확인할 권한이 필요해요.`;
    allow.hidden = false;
    allow.onclick = async () => {
      allow.disabled = true;
      try {
        const granted = await chrome.permissions.request(permission);
        await rpc({type:'routePermissionFinish', granted});
        close();
      } catch (error) { status.textContent = error.message; allow.disabled = false; }
    };
  }).catch(error => { status.textContent = error.message; });
})();
