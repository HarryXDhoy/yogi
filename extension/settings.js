(async () => {
  const C = YeopjariConfig,
    P = YeopjariProviders,
    $ = (id) => document.getElementById(id);
  const state = await C.read();
  let plan='loading', personalActive=false;
  const allSites = {origins:['http://*/*', 'https://*/*']};
  const logoSwitch = $('logo-everywhere');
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
    if (!changingLogo) logoSwitch.checked = !!logoEverywhere && allowed;
  }
  await syncLogo();
  logoSwitch.onchange = async () => {
    if (changingLogo) return;
    changingLogo = logoSwitch.disabled = true;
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
      changingLogo = logoSwitch.disabled = false;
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
  const link = new URLSearchParams(location.hash.slice(1));
  let linkedProvider = Object.hasOwn(C.defaults, link.get('provider')) ? link.get('provider') : null;
  let linkedMode = link.get('mode');
  if (linkedProvider) {
    const allowed = ['claude','gemini'].includes(linkedProvider) ? ['api','web'] : [C.defaults[linkedProvider].mode];
    if (!allowed.includes(linkedMode)) linkedMode = null;
  }
  function shownProfile(saved) {
    const p = C.profile(saved, linkedProvider || saved.provider);
    return linkedProvider && linkedMode ? {...p, mode:linkedMode} : p;
  }
  let active = shownProfile(state),
    revision = 0,
    testRun = 0,
    credentialView = 0,
    write = Promise.resolve();
  // Catalogs describe the account and endpoint that were checked in this settings page.
  // Only the user's choice is written to their provider profile.
  const catalogs = new Map();
  function scope() {
    const base = active.provider === 'custom' ? (active.baseUrl || '').trim().replace(/\/+$/, '') : '';
    return JSON.stringify([active.provider, active.mode, base]);
  }
  const preview = YeopjariCursor.create({
    root: document.body,
    bounds: document.querySelector('.preview'),
  });
  preview.idle($('start'));
  function result(text, error = false) {
    $('result').textContent = text;
    $('result').hidden = !text;
    $('result').dataset.error = String(error);
  }
  async function rpc(type, fields) {
    const r = await chrome.runtime.sendMessage({type, ...fields});
    if (!r?.ok) throw Object.assign(Error(r?.message || '설정을 저장하지 못했어요. 다시 시도해 주세요.'),{code:r?.code});
    return r.value;
  }
  async function checkedProfileState(session) {
    const latest = await C.read();
    if (!session || latest.accountBinding?.session !== session || latest.accountBinding.state !== 'pro')
      throw Error('이용 계정이 바뀌었어요. 현재 계정에서 연결 설정을 다시 입력해 주세요.');
    return latest;
  }
  // Send only the fields changed here. Other panels can select a different model
  // while this page is open or while an API credential is being saved.
  function persist(patch, options = {}, session = state.accountBinding?.session) {
    const provider = active.provider;
    if (options.activate) state.provider = provider;
    state.profiles[provider] = {...state.profiles[provider], ...patch};
    write = write.catch(() => {}).then(async () => {
      const latest = await checkedProfileState(session);
      return rpc('patchProfile', {provider, patch, ...options, expectedRevision:latest.modelRevision});
    });
    write.catch(async error => {
      await syncProfiles(false).catch(() => {});
      result(error.message, true);
    });
    return write;
  }
  let loginController = null;
  function clearTest() {
    loginController?.abort();
    loginController = null;
    $('connect').disabled = false;
    $('cancel-login').hidden = true;
    $('cancel-login').textContent = '로그인 취소';
    testRun++;
    $('test').disabled = false;
    result('');
  }
  async function showKey(preserveInput = false) {
    const token = ++credentialView,
      p = { ...active };
    if (!preserveInput) $('key').value = '';
    $('erase').hidden = true;
    $('key').placeholder = '키 입력';
    if (plan !== 'pro' || p.mode !== 'api') return;
    const exists = await rpc('hasSecret', {provider:p.provider, baseUrl:p.baseUrl}).then(r => r.hasSecret).catch(() => false);
    if (token !== credentialView) return;
    $('key').placeholder = exists
      ? '저장된 키 사용 중'
      : p.provider === 'custom'
        ? '키가 없으면 비워 두세요'
        : '키 입력';
    $('erase').hidden = !exists;
  }
  function renderModels() {
    const field = $('model-fields'), select = $('model-select');
    field.hidden = active.mode === 'web';
    if (field.hidden) return;
    const account = active.mode === 'subscription';
    const catalog = catalogs.get(scope());
    const models = catalog?.models || [];
    const saved = active.model || '';
    const listed = models.some((model) => model.id === saved);
    select.replaceChildren();
    function add(value, text) { select.add(new Option(text, value)); }
    const defaultAvailable = !catalog || Boolean(catalog.defaultModel);
    if (account && defaultAvailable) {
      add('default', catalog?.defaultModel ? 'Codex 기본 모델 · ' + catalog.defaultModel : 'Codex 기본 모델');
    } else if (account || models.length) {
      add('choose', '모델을 선택하세요');
      select.options[0].disabled = true;
    }
    for (const { id, name } of models) add('id:' + id, name && name !== id ? name + ' · ' + id : id);
    if (saved && !listed && (account || active.modelEntry === 'list')) add('id:' + saved, saved + ' · 저장된 선택');
    if (!account) add('manual', '모델 ID 직접 입력');
    const manual = !account && (active.modelEntry === 'manual' ||
      (!models.length && !(saved && active.modelEntry === 'list')) ||
      (saved && !listed && active.modelEntry !== 'list'));
    select.value = manual ? 'manual' : saved ? 'id:' + saved : account && defaultAvailable ? 'default' : 'choose';
    $('manual-field').hidden = !manual;
    $('model').value = saved;
    let note = '';
    const missing = Boolean(saved && catalog && !catalog.unavailable && !listed);
    if (missing) {
      note = account
        ? '저장한 모델이 이번 Codex 목록에 없어요. Codex 기본 모델이나 목록의 모델을 선택해 주세요.'
        : '이번 조회 목록에 없는 모델이에요. 입력한 ID는 질문할 때 그대로 사용해요.';
    } else if (account && !defaultAvailable && !saved) {
      note = 'Codex에서 기본 모델을 지정하지 않았어요. 안내에 사용할 모델을 선택해 주세요.';
    } else if (!catalog) {
      note = account ? '연결 상태를 확인하면 Codex의 모델 목록이 표시돼요.'
        : '목록을 조회하거나 서버에서 제공한 모델 ID를 직접 입력하세요.';
    } else if (catalog.unavailable) {
      note = '목록을 제공하지 않는 서버예요. 서버에서 사용하는 모델 ID를 직접 지정할 수 있어요.';
    }
    $('model-note').textContent = note;
    $('model-note').dataset.warning = String(missing);
    $('model-note').hidden = !note;
    renderEffort(account, catalog);
  }
  // Levels belong to the model this connection would use: the saved one or the Codex default.
  function chosenRow(catalog) {
    const id = active.model || catalog?.defaultModel;
    return id ? catalog?.models.find((m) => m.id === id) : undefined;
  }
  function renderEffort(account, catalog) {
    const row = account ? chosenRow(catalog) : undefined;
    const levels = row?.efforts || [];
    $('effort-field').hidden = !levels.length;
    if (!levels.length) return;
    const select = $('effort-select'), saved = active.effort || '';
    select.replaceChildren(
      new Option(row.defaultEffort ? '자동 · ' + C.effortNames[row.defaultEffort] : '자동', ''),
      ...levels.map((level) => new Option(C.effortNames[level], level)),
    );
    const unsupported = Boolean(saved && !levels.includes(saved));
    if (unsupported) {
      // Keep the stored level visible so choosing any option, including automatic, replaces it.
      const stale = new Option('저장한 선택 · ' + (C.effortNames[saved] || saved), 'saved');
      stale.disabled = true;
      select.add(stale, 0);
    }
    select.value = unsupported ? 'saved' : saved;
    $('effort-note').textContent = unsupported
      ? '저장한 생각 깊이를 이 모델에서 쓸 수 없어요. 다시 선택해 주세요.'
      : '높을수록 신중하게 답하지만 느려지고 구독 사용 한도를 더 써요.';
    $('effort-note').dataset.warning = String(unsupported);
  }
  function showCatalog(data, quiet = false) {
    if (!data || !Array.isArray(data.models)) throw Error('모델 목록 응답을 확인할 수 없어요. 도우미를 업데이트한 뒤 다시 확인해 주세요.');
    const seen = new Set();
    const models = data.models.filter((m) => {
      if (!m || typeof m.id !== 'string' || !m.id || m.id.length > 180 || seen.has(m.id)) return false;
      seen.add(m.id);
      return true;
    }).map(({id, name, efforts, defaultEffort}) => {
      const row = {id, name: typeof name === 'string' ? name : id};
      // Only known reasoning levels, shallowest first. Older helpers send none.
      const levels = Array.isArray(efforts) ? C.efforts.filter((level) => efforts.includes(level)) : [];
      if (levels.length) {
        row.efforts = levels;
        if (levels.includes(defaultEffort)) row.defaultEffort = defaultEffort;
      }
      return row;
    });
    const unavailable = data.statusCode === 'catalog_unavailable';
    catalogs.set(scope(), { models, defaultModel: data.defaultModel || '', unavailable });
    renderModels();
    if (quiet) return;
    if (unavailable) {
      result(data.message || '서버가 모델 목록을 제공하지 않아 사용 가능한 모델을 확인할 수 없어요.');
    } else if (active.mode === 'subscription') {
      result('구독 연결됨 · Codex 모델 ' + models.length + '개');
    } else {
      result('API 모델 목록을 확인했어요 · ' + models.length + '개');
    }
  }
  let accountRequest;
  function readAccountCatalog() {
    if (accountRequest) return accountRequest;
    const request = chrome.runtime.sendMessage({ type: 'test', provider: 'chatgpt', mode: 'subscription' });
    accountRequest = request;
    const done = () => { if (accountRequest === request) accountRequest = null; };
    request.then(done, done);
    return request;
  }
  async function discoverAccount() {
    if (plan !== 'pro' || active.mode !== 'subscription') return;
    const view = revision, run = testRun;
    const current = () => view === revision && run === testRun && active.mode === 'subscription';
    try {
      await write;
      if (!current()) return;
      const response = await readAccountCatalog();
      if (!current()) return;
      if (!response?.ok) throw Error();
      showCatalog(response.value, true);
    } catch {
      if (current()) {
        catalogs.delete(scope());
        renderModels();
      }
    }
  }
  function render(preserveInput = false) {
    revision++;
    clearTest();
    $('linked-info').hidden = !linkedProvider;
    document
      .querySelectorAll('[data-provider]')
      .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.provider === active.provider)));
    document
      .querySelectorAll('[data-mode]')
      .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === active.mode)));
    $('methods').hidden = !['claude', 'gemini'].includes(active.provider);
    $('base-field').hidden = active.provider !== 'custom';
    $('api-fields').hidden = active.mode !== 'api';
    $('optional').textContent = active.provider === 'custom' ? '(선택)' : '';
    $('base').value = active.baseUrl || '';
    const name = C.names[active.provider];
    $('connect').hidden = active.mode !== 'subscription';
    $('open-web').hidden = active.mode !== 'web';
    $('open-web').textContent = name + ' 열기 ↗';
    $('test').hidden = active.mode === 'web';
    $('test').textContent = active.mode === 'subscription' ? '연결 상태 확인' : '모델 목록 조회';
    $('test').className = active.mode === 'subscription' ? 'light' : 'primary';
    $('explanation').textContent =
      active.mode === 'subscription'
        ? '이 컴퓨터의 Codex로 ChatGPT 계정에 연결해요. 연결하면 Codex에 표시된 모델을 고를 수 있어요.'
        : active.mode === 'web'
          ? name + ' 공식 웹앱에서 모델을 선택해요. 웹페이지에서 요기에 질문한 뒤 웹앱의 답변을 가져오세요.'
          : active.provider === 'custom'
            ? 'OpenAI 호환 서버의 Base URL을 입력하고 안내에 사용할 모델을 선택해요.'
            : name + ' API 키로 해당 계정의 모델 목록을 조회해요. 질문할 때 API 요금제가 적용돼요.';
    renderModels();
    void showKey(preserveInput);
  }
  document.querySelectorAll('[data-provider]').forEach(
    (b) =>
      (b.onclick = () => {
        if (plan !== 'pro' || (!linkedProvider && personalActive && active.provider === b.dataset.provider)) return;
        if (linkedProvider) history.replaceState(null, '', location.pathname);
        linkedProvider = linkedMode = null;
        active = C.profile(state, b.dataset.provider);
        render();
        void persist({}, {activate:true});
        void discoverAccount();
      }),
  );
  document.querySelectorAll('[data-mode]').forEach(
    (b) =>
      (b.onclick = () => {
        if (active.mode === b.dataset.mode) return;
        active = { ...active, mode: b.dataset.mode };
        render();
        if (linkedProvider) {
          linkedMode = active.mode;
          history.replaceState(null, '', '#'+new URLSearchParams({provider:linkedProvider, mode:linkedMode}));
        } else void persist({mode:active.mode});
      }),
  );
  function capture() {
    if (active.mode === 'api') {
      if (!$('manual-field').hidden) active.model = $('model').value.trim();
      if (active.provider === 'custom') active.baseUrl = $('base').value.trim();
    }
  }
  $('model-select').onchange = () => {
    const value = $('model-select').value;
    if (value === 'choose') return;
    if (value === 'manual') {
      active.modelEntry = 'manual';
    } else {
      active.model = value === 'default' ? '' : value.slice(3);
      active.modelEntry = 'list';
    }
    const patch = value === 'manual' ? {modelEntry:active.modelEntry} : {model:active.model, modelEntry:active.modelEntry};
    // As in the panel, a level the newly chosen model does not report returns to automatic.
    if (active.mode === 'subscription' && active.effort &&
        !chosenRow(catalogs.get(scope()))?.efforts?.includes(active.effort)) {
      active.effort = '';
      patch.effort = '';
    }
    revision++;
    clearTest();
    renderModels();
    void persist(patch);
    if (value === 'manual') $('model').focus();
  };
  $('effort-select').onchange = () => {
    const value = $('effort-select').value;
    if (value === 'saved') return;
    active.effort = value;
    revision++;
    clearTest();
    renderModels();
    void persist({effort:value});
  };
  $('model').oninput = () => {
    active.modelEntry = 'manual';
    capture();
    revision++;
    clearTest();
    void persist({model:active.model, modelEntry:'manual'});
  };
  $('base').oninput = () => {
    capture();
    revision++;
    clearTest();
    renderModels();
    void showKey();
    void persist({baseUrl:active.baseUrl});
  };
  $('key').oninput = () => {
    catalogs.delete(scope());
    renderModels();
    revision++;
    clearTest();
  };
  async function save() {
    capture();
    const p = { ...active },
      key = $('key').value.trim();
    if (key) {
      const options = {secret:key};
      if (p.provider === 'custom') options.secretBaseUrl = p.baseUrl;
      await persist({}, options);
      if (active.provider === p.provider && active.mode === p.mode && active.baseUrl === p.baseUrl &&
          $('key').value.trim() === key) await showKey();
    } else await write;
  }
  $('save').onclick = async () => {
    const version = revision;
    try {
      await save();
      if (revision === version) result('이 API 연결 설정을 저장했어요.');
    } catch (e) {
      if (revision === version) result(e.message, true);
    }
  };
  $('erase').onclick = async () => {
    const version = ++revision;
    const slot = scope();
    clearTest();
    try {
      await persist({}, active.provider === 'custom' ? {secret:'', secretBaseUrl:active.baseUrl} : {secret:''});
      catalogs.delete(slot);
      if (version !== revision) return;
      renderModels();
      await showKey();
      if (version === revision) result('이 연결의 키를 지웠어요.');
    } catch (err) {
      if (version === revision) result(err.message, true);
    }
  };
  function originPattern() {
    if (active.mode !== 'api') return null;
    if (active.provider === 'claude') return 'https://api.anthropic.com/*';
    if (active.provider === 'gemini') return 'https://generativelanguage.googleapis.com/*';
    const u = new URL($('base').value.trim());
    if (
      u.username ||
      u.password ||
      u.search ||
      u.hash ||
      !(
        u.protocol === 'https:' ||
        (u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname))
      )
    )
      throw Error('HTTPS 또는 이 컴퓨터의 HTTP 서버 주소를 입력해 주세요.');
    return u.protocol + '//' + u.hostname + '/*';
  }
  $('connect').onclick = async () => {
    if (plan !== 'pro' || active.mode !== 'subscription' || loginController) return;
    clearTest();
    const session = state.accountBinding?.session;
    // A status started before a fresh login belongs to the old account state.
    accountRequest = null;
    const controller = new AbortController();
    loginController = controller;
    const { signal } = controller;
    let loginTabId;
    const tabClosed = (id) => {
      if (id === loginTabId) controller.abort();
    };
    chrome.tabs.onRemoved.addListener(tabClosed);
    $('connect').disabled = true;
    $('test').disabled = true;
    $('cancel-login').hidden = false;
    result('이 컴퓨터의 ChatGPT 구독 계정을 확인하고 있어요…');
    try {
      const membership = await rpc('accountStatus');
      if (membership.account.state !== 'pro') throw Error('Pro에서 ChatGPT를 연결할 수 있어요.');
      await checkedProfileState(session);
      signal.throwIfAborted();
      const settingsTab = await chrome.tabs.getCurrent();
      const catalog = await P.connectChatGPT({
        signal,
        onAuthorize: async (url) => {
          // A login click may originate in a small settings popup. Use a normal browser window.
          const normal = await chrome.windows
            .getLastFocused({ windowTypes: ['normal'] })
            .catch(() => null);
          if (signal.aborted) return;
          const tab = normal
            ? await chrome.tabs.create({ windowId: normal.id, url, active: true })
            : (await chrome.windows.create({ type: 'normal', url, focused: true })).tabs?.[0];
          if (!tab?.id) throw Error();
          if (signal.aborted) {
            await chrome.tabs.remove(tab.id).catch(() => {});
            return;
          }
          loginTabId = tab.id;
          await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
          if (!signal.aborted)
            result('공식 ChatGPT 탭에서 로그인을 마쳐 주세요. 완료하면 자동으로 연결을 확인해요.');
        },
      });
      if (signal.aborted) return;
      chrome.tabs.onRemoved.removeListener(tabClosed);
      if (loginTabId && settingsTab?.id) {
        const authTab = await chrome.tabs.get(loginTabId).catch(() => null);
        if (authTab?.active) {
          await chrome.tabs.update(settingsTab.id, { active: true }).catch(() => {});
          await chrome.windows.update(settingsTab.windowId, { focused: true }).catch(() => {});
        }
      }
      if (signal.aborted) return;
      await persist({}, {refreshAccount:true}, session);
      if (!signal.aborted) showCatalog(catalog);
    } catch (e) {
      if (loginController === controller) {
        if (!signal.aborted) {
          catalogs.delete(scope());
          renderModels();
        }
        result(
          signal.aborted ? '연결을 취소했어요.' : e.message || '연결하지 못했어요.',
          !signal.aborted,
        );
      }
    } finally {
      chrome.tabs.onRemoved.removeListener(tabClosed);
      if (loginController === controller) {
        loginController = null;
        $('connect').disabled = false;
        $('test').disabled = false;
        $('cancel-login').hidden = true;
      }
    }
  };
  $('cancel-login').onclick = () => loginController?.abort();
  window.addEventListener('pagehide', () => loginController?.abort());
  $('test').onclick = async () => {
    clearTest();
    const version = revision,
      run = testRun;
    if (active.mode === 'web') return;
    try {
      const origin = originPattern();
      // Request from the settings button's actual user gesture.
      const permission = origin
        ? chrome.permissions.request({ origins: [origin] })
        : Promise.resolve(true);
      $('test').disabled = true;
      $('connect').disabled = true;
      result(active.mode === 'subscription' ? 'ChatGPT 계정과 Codex 모델 목록을 확인하고 있어요…' : 'API 서버에서 모델 목록을 조회하고 있어요…');
      if (!(await permission))
        throw Error('API 서버 접근 권한이 필요해요. 모델 목록 조회를 다시 눌러 허용해 주세요.');
      if (version !== revision || run !== testRun) return;
      await save();
      if (version !== revision || run !== testRun) return;
      const r = active.mode === 'subscription' ? await readAccountCatalog() : await chrome.runtime.sendMessage({
        type: 'test', provider: active.provider, mode: active.mode, baseUrl: active.baseUrl || '', model: active.model || '',
      });
      if (version !== revision || run !== testRun) return;
      if (!r?.ok) throw Error(r?.message || '연결에 실패했어요.');
      showCatalog(r.value);
    } catch (e) {
      if (version === revision && run === testRun) {
        catalogs.delete(scope());
        renderModels();
        result(e.message || '연결할 수 없어요.', true);
      }
    } finally {
      if (version === revision && run === testRun) {
        $('test').disabled = false;
        $('connect').disabled = false;
      }
    }
  };
  $('open-web').onclick = async () => {
    if (active.mode !== 'web') return;
    const version = revision;
    try {
      await write;
      if (version !== revision) return;
      const r = await chrome.runtime.sendMessage({ type: 'webOpen', provider: active.provider });
      if (!r?.ok) throw Error(r?.message || '공식 웹앱을 열 수 없어요.');
    } catch (err) {
      if (version === revision) result(err.message, true);
    }
  };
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
  let refreshTicket = 0;
  async function syncProfiles(credentialsChanged) {
    const ticket = ++refreshTicket;
    const queued = write;
    await queued.catch(() => {});
    const latest = await C.read();
    if (ticket !== refreshTicket || write !== queued) return;
    const accountChanged = state.accountBinding?.session !== latest.accountBinding?.session;
    if (accountChanged) {
      clearTest();
      $('key').value = '';
      credentialView++;
      catalogs.clear();
      accountRequest = null;
    }
    Object.assign(state, latest);
    const next = shownProfile(latest);
    const sameScope = active.provider === next.provider && active.mode === next.mode && active.baseUrl === next.baseUrl;
    const changed = !sameScope || active.model !== next.model || active.modelEntry !== next.modelEntry ||
      active.effort !== next.effort;
    active = next;
    if (credentialsChanged) {
      catalogs.clear();
      accountRequest = null;
    }
    if (changed || accountChanged) {
      render(sameScope && !accountChanged);
      if (!sameScope || accountChanged) void discoverAccount();
    } else if (credentialsChanged) {
      renderModels();
      void showKey(true);
    }
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.color?.newValue && changes.color.newValue !== currentColor)
      color(changes.color.newValue, false);
    if (changes.modelRevision || changes.provider || changes.profiles)
      void syncProfiles(!!changes.modelRevision && !changes.provider && !changes.profiles).catch(e => result(e.message, true));
  });
  const accountControls=YogiAccountUI.bind($('account-controls'),{settings:true,send:rpc,onChange(value) {
    const prior=plan;
    plan=value.account.state;
    personalActive=value.info.provider !== 'yogi';
    $('provider-settings').hidden=plan!=='pro';
    $('selected-connection').textContent='현재 사용 중 · '+[value.info.name,value.info.model].filter(Boolean).join(' · ');
    if (plan==='pro' && prior!=='pro') void syncProfiles(true).catch(e=>result(e.message,true));
    if (plan!=='pro' && prior==='pro') {clearTest();$('key').value='';credentialView++;catalogs.clear();}
  }});
  chrome.storage.onChanged.addListener((changes,area)=>{
    if (area==='local' && changes.modelRevision) void accountControls.check();
  });
  render();
  color(state.color, false);
  await accountControls.check();
})().catch(() => {
  const out = document.getElementById('result');
  out.hidden = false;
  out.textContent = '설정을 열 수 없어요. 확장 프로그램을 다시 불러와 주세요.';
});
