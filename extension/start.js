(() => {
  const uiText = globalThis.YogiI18n?.message || String.raw;
  if (window.location.hash === '#permission') {
    delete document.documentElement.dataset.toolbar;
    void openPermission();
    return;
  }

  const field = document.getElementById('goal');
  const form = document.getElementById('start-form');
  const start = document.getElementById('start');
  const destination = document.getElementById('destination');
  let savedHome = '';
  const status = document.getElementById('status');
  const unsupported = () => uiText`일반 웹사이트 주소를 쓰거나, 주소 없이 할 일을 적어 주세요.`;
  const starter = document.getElementById('starter');
  const closePopup = document.getElementById('close-popup');
  let popupSource, failureKey, ready = false;
  let pending = false;
  let accountGeneration = 0;
  let requestId = '';
  const attachments = YogiAttachments.bind({
    button:document.getElementById('add-file'), input:document.getElementById('file-input'),
    list:document.getElementById('files'), note:document.getElementById('file-note'),
    onChange() { requestId = ''; update(); }
  });
  const mic = document.getElementById('mic');
  const micNote = document.getElementById('mic-note');
  let editRevision = 0;
  const voice = YogiVoice.session({win:window, active:() => !document.hidden && ready && !pending, maxLength:field.maxLength,
    update({mic:listening,note}) {
      mic.setAttribute('aria-pressed',String(listening));
      mic.setAttribute('aria-label',listening ? uiText`마이크 끄기` : uiText`말로 부탁하기`);
      mic.title = listening ? uiText`마이크 끄기` : uiText`말로 부탁하기`;
      micNote.textContent = note;
      micNote.hidden = !note;
    },
    async ask(text) {
      voice.stop();
      field.value = text;
      requestId = '';
      update();
      const url = YogiDestinations.startURL(text,savedHome);
      if (!url || attachments.busy()) return;
      const revision = ++editRevision;
      const site = new URL(url);
      // A toolbar request goes through the worker, which opens the permission page
      // if needed. Only a standalone starter must obtain the grant here.
      const granted = !popupSource && await chrome.permissions.contains({origins:[site.protocol+'//'+site.hostname+'/*']}).catch(() => false);
      if (document.hidden || pending || revision !== editRevision || field.value !== text) return;
      if ((popupSource || granted) && !attachments.files().length) void launch(granted);
      else status.textContent = uiText`부탁을 들었어요. 작업 시작을 눌러 계속하세요.`;
    }
  });
  voice.setSound(false);
  mic.addEventListener('click', event => { if (event.isTrusted && ready && !pending) voice.toggleMic(true); });
  document.addEventListener('visibilitychange',() => { if (document.hidden) { editRevision++; voice.stop(); } });
  window.addEventListener('pagehide',() => { editRevision++; voice.stop(); });

  function showHandoffFailure(record) {
    if (!requestId || record?.requestId !== requestId || !record.message) return;
    requestId = '';
    start.disabled = false;
    status.textContent = record.message;
  }
  chrome.storage.onChanged.addListener(async (changes, area) => {
    if (area === 'local' && changes.yogiCloudSession &&
        changes.yogiCloudSession.oldValue?.loginKey !== changes.yogiCloudSession.newValue?.loginKey) {
      accountGeneration++;
      editRevision++;
      voice.stop();
      attachments.clear();
    }
    if (area === 'local' && changes.searchHome) {
      savedHome = YogiDestinations.searchOrigin(changes.searchHome.newValue);
      if (ready && !pending) update();
    }
    if (area === 'session' && requestId) showHandoffFailure(changes[failureKey]?.newValue);
  });

  function userGoal() {
    return field.value.trim() || (attachments.files().length ? uiText`첨부한 파일의 내용을 요약해 줘.` : '');
  }
  function update() {
    const goal = userGoal();
    const url = goal && YogiDestinations.startURL(goal,savedHome);
    destination.textContent = url ? uiText`시작할 사이트 · ${new URL(url).hostname}` : '';
    start.disabled = !ready || pending || attachments.busy() || !url;
    status.textContent = goal && !url ? unsupported() : '';
  }
  async function launch(alreadyGranted = false) {
    const goal = userGoal();
    if (!ready || pending || attachments.busy() || !goal || goal.length > field.maxLength) return;
    const savedWork = globalThis.YogiRoutines?.parse(goal);
    if (savedWork) {
      if (savedWork.error || attachments.files().length) {
        status.textContent = savedWork.error || uiText`예약할 작업은 파일 없이 문장으로 적어 주세요.`;
        return;
      }
      pending = true;
      start.disabled = true;
      voice.stop();
      try {
        const reply=await chrome.runtime.sendMessage({type:'workCreate',...popupSource,goal});
        if (!reply?.ok) throw Error(reply?.message || uiText`작업을 저장하지 못했어요.`);
        if (field.value.trim()===goal) field.value = '';
        status.textContent=reply.value.message;
      } catch (error) { status.textContent=error.message; }
      finally { pending = false; start.disabled = !userGoal(); }
      return;
    }
    const url = YogiDestinations.startURL(goal,savedHome);
    if (!url) { update(); return; }
    const site = new URL(url);
    const session = accountGeneration;
    const files = attachments.files();
    editRevision++;
    voice.stop();
    pending = true;
    mic.disabled = true;
    start.disabled = true;
    field.readOnly = true;
    attachments.lock(true);
    status.textContent = uiText`${site.hostname} 접근 권한을 확인하고 있어요…`;
    requestId = '';
    try {
      // An action popup closes when Chrome prompts. Its worker continues on a tab-bound permission screen.
      const granted = !!popupSource || alreadyGranted || await chrome.permissions.request({origins:[site.protocol + '//' + site.hostname + '/*']})
        .catch(() => { throw Error(uiText`Chrome에서 이 사이트의 접근 권한을 확인하지 못했어요. 다시 시도해 주세요.`); });
      if (!granted) {
        status.textContent = uiText`작업을 시작하려면 이 사이트에 대한 접근을 허용해 주세요.`;
        return;
      }
      status.textContent = uiText`작업할 웹페이지를 열고 있어요…`;
      if (files.length && session !== accountGeneration) throw Error(uiText`로그인한 계정이 바뀌었어요. 보낼 파일을 다시 선택해 주세요.`);
      const reply = await chrome.runtime.sendMessage({type:'startWebGoal', ...popupSource, goal, url, ...(files.length ? {attachments:files} : {})})
        .catch(() => { throw Error(uiText`요기와 다시 연결하려면 이 탭을 새로고침해 주세요.`); });
      if (!reply?.ok || !reply.value?.opened || !reply.value.requestId) throw Error(reply?.message || uiText`작업할 웹페이지를 열지 못했어요.`);
      requestId = reply.value.requestId;
      status.textContent = uiText`작업할 웹페이지를 열었어요.`;
      // The destination can reject injection before this page receives its acknowledgement.
      showHandoffFailure((await chrome.storage.session.get(failureKey).catch(() => ({})))[failureKey]);
      if (popupSource && requestId) window.close();
    } catch (error) {
      status.textContent = error?.message || uiText`작업을 시작하지 못했어요. 다시 시도해 주세요.`;
    } finally {
      pending = false;
      mic.disabled = false;
      field.readOnly = false;
      attachments.lock(false);
      start.disabled = !!requestId;
    }
  }
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (event.isTrusted && !start.disabled) void launch();
  });
  field.addEventListener('keydown', event => {
    if (!event.isTrusted || event.key !== 'Enter' || event.shiftKey || event.altKey ||
        event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (!event.repeat && !start.disabled) void launch();
  });
  field.addEventListener('input', () => { editRevision++; voice.stop(); requestId = ''; update(); });
  closePopup.addEventListener('click', () => window.close());
  async function openSurface() {
    let note = '';
    try {
      const ownTab = await chrome.tabs.getCurrent();
      if (Number.isInteger(ownTab?.id)) {
        delete document.documentElement.dataset.toolbar;
        failureKey = 'start-failure:' + ownTab.id;
      } else {
        // A toolbar popup has no tab of its own. Bind to the tab the user invoked it on.
        const [tab] = await chrome.tabs.query({active:true, currentWindow:true});
        if (!Number.isInteger(tab?.id) || !Number.isInteger(tab.windowId)) throw Error(uiText`현재 탭을 다시 열어 주세요.`);
        popupSource = {tabId:tab.id, windowId:tab.windowId};
        failureKey = 'start-failure:' + tab.id;
        const reply = await chrome.runtime.sendMessage({type:'toolbarOpen', ...popupSource});
        if (!reply?.ok || typeof reply.value?.inline !== 'boolean') throw Error(reply?.message || uiText`도구 모음에서 요기를 다시 열어 주세요.`);
        if (reply.value.inline) { window.close(); return; }
        if (typeof reply.value.popupDocumentId !== 'string' || !reply.value.popupDocumentId)
          throw Error(uiText`현재 탭에서 요기를 다시 열어 주세요.`);
        popupSource.popupDocumentId = reply.value.popupDocumentId;
        if (typeof reply.value.failure === 'string') note = reply.value.failure;
      }
      savedHome = YogiDestinations.searchOrigin((await chrome.storage.local.get('searchHome')).searchHome);
      ready = true;
    } catch (error) {
      note = error.message || uiText`도구 모음에서 요기를 다시 열어 주세요.`;
    }
    if (!failureKey || popupSource) {
      document.documentElement.dataset.toolbar = '';
      closePopup.hidden = false;
      document.getElementById('intro').textContent = uiText`작업을 보내면 이 탭에서 목적지 사이트를 열어요.`;
      start.setAttribute('aria-label',uiText`이 탭에서 작업 시작`);
      start.title = uiText`이 탭에서 작업 시작 (Enter)`;
    }
    field.disabled = mic.disabled = !ready;
    attachments.lock(!ready);
    starter.hidden = false;
    update();
    if (note) status.textContent = note;
    if (ready) field.focus();
  }
  async function openPermission() {
    const allow = document.getElementById('permission-allow');
    const onlySite = document.getElementById('permission-site');
    const cancel = document.getElementById('permission-cancel');
    const note = document.getElementById('permission-status');
    const intro = document.getElementById('permission-intro');
    const quotedGoal = document.getElementById('permission-goal');
    let grant;
    document.getElementById('starter').hidden = false;
    document.getElementById('composer').hidden = true;
    document.getElementById('site-permission').hidden = false;

    function returnToTab() {
      if (window.history.length > 1) window.history.back();
      else window.location.replace('about:blank');
    }
    async function send(type) {
      const reply = await chrome.runtime.sendMessage({type, ...(grant ? {requestId:grant.requestId} : {})});
      if (!reply?.ok) throw Error(reply?.message || uiText`요기를 다시 열어 주세요.`);
      return reply.value;
    }
    cancel.addEventListener('click', async event => {
      if (!event.isTrusted || cancel.disabled) return;
      if (grant) {
        cancel.disabled = allow.disabled = onlySite.disabled = true;
        try { await send('cancelStartPermission'); }
        catch (error) {
          grant = undefined;
          note.textContent = error.message;
          allow.hidden = onlySite.hidden = true;
          cancel.textContent = uiText`돌아가기`;
          cancel.disabled = false;
          return;
        }
      }
      returnToTab();
    });
    async function request(event, origins, declined) {
      if (!event.isTrusted || allow.disabled || !grant) return;
      allow.disabled = onlySite.disabled = cancel.disabled = true;
      try {
        // Chrome needs a fresh user gesture in this tab to show its permission prompt.
        if (!await chrome.permissions.request({origins})) {
          note.textContent = declined;
          allow.disabled = onlySite.disabled = cancel.disabled = false;
          return;
        }
        const result = await send('finishStartPermission');
        if (!result?.opened) throw Error(uiText`작업할 웹페이지를 열지 못했어요.`);
        note.textContent = uiText`작업할 웹페이지를 열고 있어요…`;
      } catch (error) {
        note.textContent = error.message || uiText`사이트 접근 권한을 다시 확인해 주세요.`;
        allow.disabled = onlySite.disabled = cancel.disabled = false;
      }
    }
    // One approval covers every site, so later tasks are not interrupted. This site alone stays a choice.
    allow.addEventListener('click', event => request(event, ['http://*/*','https://*/*'],
      uiText`허용하지 않았어요. 이 사이트만 허용해도 작업을 이어갈 수 있어요.`));
    onlySite.addEventListener('click', event => request(event, grant?.origins,
      uiText`사이트 접근을 허용하면 이 작업을 이어갈 수 있어요.`));

    cancel.disabled = true;
    try {
      const data = await send('getStartPermission');
      if (!data?.requestId || !data.hostname || !Array.isArray(data.origins) || data.origins.length !== 1)
        throw Error(uiText`이 탭에서 이어갈 작업이 없어요.`);
      grant = data;
      intro.textContent = uiText`${data.hostname}에서 작업을 시작해요. 한 번 허용하면 다른 사이트에서도 다시 묻지 않아요. 설정에서 언제든 끌 수 있어요.`;
      quotedGoal.textContent = data.goal || '';
      quotedGoal.hidden = !data.goal;
      allow.disabled = onlySite.disabled = false;
      allow.focus();
    } catch (error) {
      note.textContent = error.message || uiText`이 탭에서 이어갈 작업이 없어요.`;
      allow.hidden = onlySite.hidden = true;
      cancel.textContent = uiText`돌아가기`;
    } finally {
      cancel.disabled = false;
    }
  }

  void openSurface();
})();
