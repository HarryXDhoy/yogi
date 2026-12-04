(async () => {
  const uiText = globalThis.YogiI18n?.message || String.raw;
  const C = YogiConfig,
    $ = (id) => document.getElementById(id);
  const state = await C.read();
  const search = $('search-preference');
  if (search && globalThis.YogiDestinations) {
    search.value = YogiDestinations.searchOrigin(state.searchHome);
    $('search-home-form').onsubmit = async event => {
      event.preventDefault();
      if (!event.isTrusted) return;
      const home = YogiDestinations.searchOrigin(search.value);
      const note = $('search-saved');
      if (search.value.trim() && !home) {
        note.textContent = uiText`검색 사이트의 HTTPS 홈페이지 주소를 적어 주세요.`;
        return;
      }
      try {
        await chrome.storage.local.set({searchHome:home});
        search.value = home;
        note.textContent = uiText`저장했어요.`;
      } catch { note.textContent = uiText`설정을 저장하지 못했어요. 다시 선택해 주세요.`; }
    };
  }
  for (const key of ['guideTextSize','speechRate','readAloud','showSuggestions','computerControl']) {
    const field = $(key);
    const toggle = key === 'readAloud' || key === 'showSuggestions' || key === 'computerControl';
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
        $('reading-note').textContent = uiText`설정을 저장하지 못했어요. 다시 선택해 주세요.`;
        $('reading-note').hidden = false;
      } finally { field.disabled = false; }
    };
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes[key]) show(changes[key].newValue ?? {readAloud:false,showSuggestions:true,computerControl:false,guideTextSize:18,speechRate:1}[key]);
    });
  }
  function bindNarration() {
    const field = $('narrationVoice');
    const preview = $('narration-preview');
    const hint = $('narration-hint');
    const feedback = $('narration-feedback');
    const synth = window.speechSynthesis;
    if (!synth || !window.SpeechSynthesisUtterance) {
      hint.textContent = uiText`이 Chrome에서는 안내 음성을 재생할 수 없어요.`;
      return;
    }

    let preference = state.narrationVoice || '';
    let playback = null, saving = false, initialLoad = true;
    function finishPreview(message = '') {
      playback = null;
      preview.textContent = uiText`미리 듣기`;
      preview.disabled = !YogiNarration.select(YogiNarration.voices(synth), preference);
      feedback.textContent = message;
    }
    function stopPreview() {
      playback?.cancel();
      finishPreview();
    }
    function makeOption(value, label) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      return option;
    }
    function refreshVoices() {
      const voices = YogiNarration.voices(synth);
      if (voices.length) initialLoad = false;
      const automatic = YogiNarration.select(voices, '');
      const chosen = YogiNarration.select(voices, preference);
      const options = [makeOption('', automatic ? uiText`자동 선택 · ${automatic.name}` : uiText`자동 선택`)];
      for (const voice of voices) {
        options.push(makeOption(voice.voiceURI, voice.name + (voice.localService === false ? uiText` · 온라인` : '')));
      }
      const missing = preference && !voices.some(v => v.voiceURI === preference);
      if (missing) {
        const unavailable = makeOption(preference, uiText`이전에 선택한 목소리 · 현재 사용 불가`);
        unavailable.disabled = true;
        options.push(unavailable);
      }
      field.replaceChildren(...options);
      field.value = preference;
      field.disabled = saving || (!voices.length && !missing);
      preview.disabled = !chosen && !playback;
      const notes = [];
      if (!voices.length) notes.push(initialLoad ? uiText`한국어 목소리를 불러오고 있어요.` :
        uiText`사용할 한국어 목소리가 없어요. 기기의 음성 설정에서 한국어 음성을 추가해 주세요.`);
      else if (!chosen) notes.push(uiText`안내를 들으려면 목록에서 사용할 목소리를 골라 주세요.`);
      else if (missing) notes.push(uiText`현재는 ${chosen.name} 목소리로 읽어요.`);
      if (chosen?.localService === false) notes.push(uiText`온라인 목소리는 읽을 문장을 해당 음성 서비스로 보낼 수 있어요.`);
      hint.textContent = notes.join(' ');
    }
    field.onchange = async () => {
      stopPreview();
      const previous = preference;
      preference = field.value;
      saving = true;
      refreshVoices();
      try {
        await chrome.storage.local.set({narrationVoice:preference});
      } catch {
        try { preference = (await C.read()).narrationVoice || ''; } catch { preference = previous; }
        feedback.textContent = uiText`목소리를 저장하지 못했어요. 다시 선택해 주세요.`;
      } finally {
        saving = false;
        refreshVoices();
      }
    };
    preview.onclick = () => {
      if (playback) { stopPreview(); return; }
      feedback.textContent = uiText`목소리를 준비하고 있어요.`;
      preview.textContent = uiText`재생 멈추기`;
      playback = YogiNarration.speak(window, {
        text:uiText`안녕하세요, 요기예요. 다음 단계를 함께 살펴볼까요?`,
        voiceURI:preference, rate:Number($('speechRate').value),
        onstart() { feedback.textContent = ''; },
        onend() { finishPreview(); },
        onerror(code) {
          const message = code === 'voice-unavailable' || code === 'voice-selection-required' ?
            uiText`한국어 목소리를 확인한 뒤 다시 들어 주세요.` : uiText`미리 듣기를 재생하지 못했어요. 출력 장치를 확인하거나 다른 목소리를 골라 주세요.`;
          finishPreview(message);
          refreshVoices();
        },
      });
    };
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes.speechRate && playback) stopPreview();
      if (changes.narrationVoice && preference !== (changes.narrationVoice.newValue || '')) {
        stopPreview();
        preference = changes.narrationVoice.newValue || '';
        refreshVoices();
      }
    });
    globalThis.YogiI18n?.onChange(() => { stopPreview(); refreshVoices(); });
    synth.addEventListener('voiceschanged', refreshVoices);
    refreshVoices();
    const inventoryTimer = initialLoad && setTimeout(() => {
      if (!initialLoad) return;
      initialLoad = false;
      refreshVoices();
    }, 1200);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && playback) stopPreview();
    });
    window.addEventListener('pagehide', () => {
      clearTimeout(inventoryTimer);
      stopPreview();
    });
  }
  bindNarration();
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
      $('logo-note').textContent = uiText`로고 위치를 저장하지 못했어요. 다시 선택해 주세요.`;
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
        $('tab-access-note').textContent = granted ? uiText`요기가 작업 중에 이동하는 사이트와 새 탭에서 바로 이어갈 수 있어요.` :
          uiText`작업 중에 필요한 사이트는 목적지 탭의 Chrome 도구 모음에서 하나씩 허용할 수 있어요.`;
      } else {
        if (await chrome.permissions.remove(allSites)) {
          await chrome.storage.local.set({logoEverywhere:false,logoGrantedAccess:false});
          $('tab-access-note').textContent = uiText`사이트별로 권한을 확인해요. 새 사이트에 로고를 자동으로 표시하는 설정도 꺼졌어요.`;
        }
      }
    } catch {
      $('tab-access-note').textContent = uiText`Chrome의 요기 사이트 접근 설정을 확인해 주세요.`;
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
        $('logo-note').textContent = uiText`권한을 허용하면 다른 사이트에도 로고를 표시할 수 있어요.`;
        return;
      }
      if (enable) {
        await chrome.storage.local.set({logoEverywhere:true, logoGrantedAccess:!hadAccess});
      } else {
        const {logoGrantedAccess} = await chrome.storage.local.get('logoGrantedAccess');
        await chrome.storage.local.set({logoEverywhere:false, logoGrantedAccess:false});
        if (logoGrantedAccess) await chrome.permissions.remove(allSites);
      }
      $('logo-note').textContent = enable ? uiText`새 페이지에서 선택한 모서리의 로고를 누르면 요기가 열려요.` :
        uiText`요기를 직접 연 탭에서만 로고가 표시돼요.`;
    } catch {
      $('logo-note').textContent = uiText`Chrome의 확장 프로그램 사이트 접근 설정을 확인해 주세요.`;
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
    if (!r?.ok) throw Object.assign(Error(r?.message || uiText`설정을 저장하지 못했어요. 다시 시도해 주세요.`),{code:r?.code});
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
    ['#8062E8', () => uiText`보라`],
    ['#54DAB8', () => uiText`민트`],
    ['#FF8A72', () => uiText`코랄`],
    ['#538AE3', () => uiText`파랑`],
    ['#FFFFFF', () => uiText`흰색`],
    ['#17151E', () => uiText`먹색`],
  ]) {
    const b = document.createElement('button');
    const label = () => { b.title = name(); b.setAttribute('aria-label', name()); };
    label();
    globalThis.YogiI18n?.onChange(label);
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
  const accountControls = YogiAccountUI.bind($('account-controls'), {settings:true, send:rpc, onChange:value=>globalThis.YogiPlanSettings?.update(value), summary:$('plan-summary')});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.color?.newValue && changes.color.newValue !== currentColor)
      color(changes.color.newValue, false);
    if (changes.modelRevision || changes.accountBinding) void accountControls.check();
  });
  color(state.color, false);
  await accountControls.check();
})().catch(() => {
  const uiText = globalThis.YogiI18n?.message || String.raw;
  const out = document.getElementById('settings-error');
  out.hidden = false;
  out.textContent = uiText`설정을 열 수 없어요. 확장 프로그램을 다시 불러와 주세요.`;
});
