(async () => {
  const C = YogiConfig,
    $ = (id) => document.getElementById(id);
  const state = await C.read();
  for (const key of ['guideTextSize','speechRate','readAloud','showSuggestions']) {
    const field = $(key);
    const toggle = key === 'readAloud' || key === 'showSuggestions';
    function show(value) {
      if (toggle) field.checked = value === true;
      else field.value = String(value);
    }
    show(state[key]);
    field.onchange = async () => {
      const value = toggle ? field.checked : Number(field.value);
      field.disabled = true;
      try {
        await chrome.storage.local.set({[key]:value});
        $('reading-note').hidden = true;
      } catch {
        show((await C.read())[key]);
        $('reading-note').textContent = '설정을 저장하지 못했어요. 다시 선택해 주세요.';
        $('reading-note').hidden = false;
      } finally { field.disabled = false; }
    };
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes[key]) show(changes[key].newValue ?? {readAloud:false,showSuggestions:true,guideTextSize:18,speechRate:1}[key]);
    });
  }
  const allSites = {origins:['http://*/*', 'https://*/*']};
  const logoSwitch = $('logo-everywhere');
  const tabAccess = $('tab-access');
  const logoCorner = $('logo-corner');
  logoCorner.value = state.logoCorner;
  logoCorner.onchange = async () => {
    try {
      await chrome.storage.local.set({logoCorner:logoCorner.value});
    } catch {
      logoCorner.value = (await C.read()).logoCorner;
      $('logo-note').textContent = '로고 위치를 저장하지 못했어요. 다시 선택해 주세요.';
    }
  };
  let changingLogo = false, allSitesAllowed = false;
  async function syncLogo() {
    const [{logoEverywhere}, allowed] = await Promise.all([chrome.storage.local.get('logoEverywhere'),
      chrome.permissions.contains(allSites)]);
    allSitesAllowed = allowed;
    if (!tabAccess.disabled) tabAccess.checked = allowed;
    if (!changingLogo) logoSwitch.checked = !!logoEverywhere && allowed;
  }
  await syncLogo();
  tabAccess.onchange = async () => {
    if (tabAccess.disabled || changingLogo) return;
    const enable = tabAccess.checked;
    tabAccess.disabled = logoSwitch.disabled = true;
    try {
      if (enable) {
        const granted = await chrome.permissions.request(allSites);
        if (granted) await chrome.storage.local.set({logoGrantedAccess:false});
        $('tab-access-note').textContent = granted ? '요기가 작업 중에 이동하는 사이트와 새 탭에서 바로 이어갈 수 있어요.' :
          '작업 중에 필요한 사이트는 목적지 탭의 Chrome 도구 모음에서 하나씩 허용할 수 있어요.';
      } else {
        if (await chrome.permissions.remove(allSites)) {
          await chrome.storage.local.set({logoEverywhere:false,logoGrantedAccess:false});
          $('tab-access-note').textContent = '사이트별로 권한을 확인해요. 새 사이트에 로고를 자동으로 표시하는 설정도 꺼졌어요.';
        }
      }
    } catch {
      $('tab-access-note').textContent = 'Chrome의 요기 사이트 접근 설정을 확인해 주세요.';
    } finally {
      tabAccess.disabled = logoSwitch.disabled = false;
      await syncLogo();
    }
  };
  logoSwitch.onchange = async () => {
    if (changingLogo || tabAccess.disabled) return;
    changingLogo = logoSwitch.disabled = tabAccess.disabled = true;
    const enable = logoSwitch.checked, hadAccess = allSitesAllowed;
    try {
      if (enable && !(await chrome.permissions.request(allSites))) {
        $('logo-note').textContent = '권한을 허용하면 다른 사이트에도 로고를 표시할 수 있어요.';
        return;
      }
      if (enable) {
        await chrome.storage.local.set({logoEverywhere:true, logoGrantedAccess:!hadAccess});
      } else {
        const {logoGrantedAccess} = await chrome.storage.local.get('logoGrantedAccess');
        await chrome.storage.local.set({logoEverywhere:false, logoGrantedAccess:false});
        if (logoGrantedAccess) await chrome.permissions.remove(allSites);
      }
      $('logo-note').textContent = enable ? '새 페이지에서 선택한 모서리의 로고를 누르면 요기가 열려요.' :
        '요기를 직접 연 탭에서만 로고가 표시돼요.';
    } catch {
      $('logo-note').textContent = 'Chrome의 확장 프로그램 사이트 접근 설정을 확인해 주세요.';
    } finally {
      changingLogo = logoSwitch.disabled = tabAccess.disabled = false;
      await syncLogo();
    }
  };
  chrome.permissions.onAdded.addListener(syncLogo);
  chrome.permissions.onRemoved.addListener(syncLogo);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.logoCorner)
      logoCorner.value = C.logoCorners.includes(changes.logoCorner.newValue) ? changes.logoCorner.newValue : 'bottom-right';
    if (area === 'local' && changes.logoEverywhere) void syncLogo();
  });
  const preview = YogiCursor.create({
    root: document.body,
    bounds: document.querySelector('.preview'),
  });
  preview.idle($('start'));
  async function rpc(type, fields) {
    const r = await chrome.runtime.sendMessage({type, ...fields});
    if (!r?.ok) throw Object.assign(Error(r?.message || '설정을 저장하지 못했어요. 다시 시도해 주세요.'),{code:r?.code});
    return r.value;
  }
  let currentColor = '';
  function color(hex, saveIt) {
    if (!/^#[\da-f]{6}$/i.test(hex)) return;
    currentColor = hex.toUpperCase();
    preview.color(currentColor);
    $('color-error').hidden = true;
    $('hex').value = currentColor;
    $('picker').value = currentColor;
    for (const b of $('presets').children)
      b.setAttribute('aria-pressed', String(b.dataset.hex === currentColor));
    if (saveIt) void chrome.storage.local.set({ color: currentColor });
  }
  for (const [hex, name] of [
    ['#8062E8', '보라'],
    ['#54DAB8', '민트'],
    ['#FF8A72', '코랄'],
    ['#538AE3', '파랑'],
    ['#FFFFFF', '흰색'],
    ['#17151E', '먹색'],
  ]) {
    const b = document.createElement('button');
    b.title = name;
    b.setAttribute('aria-label', name);
    b.dataset.hex = hex;
    b.style.backgroundColor = hex;
    b.onclick = () => color(hex, true);
    $('presets').append(b);
  }
  $('picker').oninput = (e) => color(e.target.value, true);
  $('hex').oninput = (e) => {
    const value = e.target.value.trim().replace(/^#/, '');
    if (/^[\da-f]{6}$/i.test(value)) color('#' + value, true);
    else $('color-error').hidden = false;
  };
  $('hex').onblur = () => {
    if (!$('color-error').hidden) color(currentColor, false);
  };
  $('move').onclick = () => {
    preview.idle($('start'));
    requestAnimationFrame(() =>
      requestAnimationFrame(() => preview.guide($('sample'), { side: 'left', text: '' })),
    );
  };
  $('sample').onclick = () => preview.idle($('start'));
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') preview.idle($('start'));
  });
  const accountControls = YogiAccountUI.bind($('account-controls'), {settings:true, send:rpc, summary:$('plan-summary')});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.color?.newValue && changes.color.newValue !== currentColor)
      color(changes.color.newValue, false);
    if (changes.modelRevision || changes.accountBinding) void accountControls.check();
  });
  color(state.color, false);
  await accountControls.check();
})().catch(() => {
  const out = document.getElementById('settings-error');
  out.hidden = false;
  out.textContent = '설정을 열 수 없어요. 확장 프로그램을 다시 불러와 주세요.';
});
