(() => {
  const field = document.getElementById('goal');
  const form = document.getElementById('start-form');
  const start = document.getElementById('start');
  const destination = document.getElementById('destination');
  const status = document.getElementById('status');
  const unsupported = '일반 웹사이트 주소를 쓰거나, 주소 없이 할 일을 적어 주세요.';
  const failureKey = chrome.tabs.getCurrent().then(tab => Number.isInteger(tab?.id) ? 'start-failure:' + tab.id : '').catch(() => '');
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
  const voice = YogiVoice.session({win:window, active:() => !document.hidden && !pending, maxLength:field.maxLength,
    update({mic:listening,note}) {
      mic.setAttribute('aria-pressed',String(listening));
      mic.setAttribute('aria-label',listening ? '마이크 끄기' : '말로 부탁하기');
      mic.title = listening ? '마이크 끄기' : '말로 부탁하기';
      micNote.textContent = note;
      micNote.hidden = !note;
    },
    async ask(text) {
      voice.stop();
      field.value = text;
      requestId = '';
      update();
      const url = YogiDestinations.startURL(text);
      if (!url || attachments.busy()) return;
      const revision = ++editRevision;
      const site = new URL(url);
      // First-time host permission needs a click on Start. Preserve the spoken goal while Chrome asks.
      const granted = await chrome.permissions.contains({origins:[site.protocol+'//'+site.hostname+'/*']}).catch(() => false);
      if (document.hidden || pending || revision !== editRevision || field.value !== text) return;
      if (granted && !attachments.files().length) void launch(true);
      else status.textContent = '부탁을 들었어요. 작업 시작을 눌러 계속하세요.';
    }
  });
  voice.setSound(false);
  mic.addEventListener('click', event => { if (event.isTrusted && !pending) voice.toggleMic(true); });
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
    if (area === 'session' && requestId) showHandoffFailure(changes[await failureKey]?.newValue);
  });

  function userGoal() {
    return field.value.trim() || (attachments.files().length ? '첨부한 파일의 내용을 요약해 줘.' : '');
  }
  function update() {
    const goal = userGoal();
    const url = goal && YogiDestinations.startURL(goal);
    destination.textContent = url ? '시작할 사이트 · ' + new URL(url).hostname : '';
    start.disabled = pending || attachments.busy() || !url;
    status.textContent = goal && !url ? unsupported : '';
  }
  async function launch(alreadyGranted = false) {
    const goal = userGoal();
    if (pending || attachments.busy() || !goal || goal.length > field.maxLength) return;
    const url = YogiDestinations.startURL(goal);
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
    status.textContent = site.hostname + ' 접근 권한을 확인하고 있어요…';
    requestId = '';
    try {
      // Request from the initiating click/keypress; existing grants resolve immediately.
      const granted = alreadyGranted || await chrome.permissions.request({origins:[site.protocol + '//' + site.hostname + '/*']})
        .catch(() => { throw Error('Chrome에서 이 사이트의 접근 권한을 확인하지 못했어요. 다시 시도해 주세요.'); });
      if (!granted) {
        status.textContent = '작업을 시작하려면 이 사이트에 대한 접근을 허용해 주세요.';
        return;
      }
      status.textContent = '작업할 웹페이지를 열고 있어요…';
      if (files.length && session !== accountGeneration) throw Error('로그인한 계정이 바뀌었어요. 보낼 파일을 다시 선택해 주세요.');
      const reply = await chrome.runtime.sendMessage({type:'startWebGoal', goal, url, ...(files.length ? {attachments:files} : {})})
        .catch(() => { throw Error('요기와 다시 연결하려면 이 탭을 새로고침해 주세요.'); });
      if (!reply?.ok || !reply.value?.opened || !reply.value.requestId) throw Error(reply?.message || '작업할 웹페이지를 열지 못했어요.');
      requestId = reply.value.requestId;
      status.textContent = '작업할 웹페이지를 열었어요.';
      // The destination can reject injection before this page receives its acknowledgement.
      const key = await failureKey;
      if (key) showHandoffFailure((await chrome.storage.session.get(key).catch(() => ({})))[key]);
    } catch (error) {
      status.textContent = error?.message || '작업을 시작하지 못했어요. 다시 시도해 주세요.';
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
  update();
})();
