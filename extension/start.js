(() => {
  const field = document.getElementById('goal');
  const form = document.getElementById('start-form');
  const start = document.getElementById('start');
  const destination = document.getElementById('destination');
  const status = document.getElementById('status');
  const unsupported = '일반 웹사이트 주소를 쓰거나, 주소 없이 할 일을 적어 주세요.';
  const failureKey = chrome.tabs.getCurrent().then(tab => Number.isInteger(tab?.id) ? 'start-failure:' + tab.id : '').catch(() => '');
  let pending = false;
  let requestId = '';

  function showHandoffFailure(record) {
    if (!requestId || record?.requestId !== requestId || !record.message) return;
    requestId = '';
    start.disabled = false;
    status.textContent = record.message;
  }
  chrome.storage.onChanged.addListener(async (changes, area) => {
    if (area === 'session' && requestId) showHandoffFailure(changes[await failureKey]?.newValue);
  });

  function update() {
    const goal = field.value.trim();
    const url = goal && YogiDestinations.startURL(goal);
    destination.textContent = url ? '시작할 사이트 · ' + new URL(url).hostname : '';
    start.disabled = pending || !url;
    status.textContent = goal && !url ? unsupported : '';
  }
  async function launch() {
    const goal = field.value.trim();
    if (pending || !goal || goal.length > field.maxLength) return;
    const url = YogiDestinations.startURL(goal);
    if (!url) { update(); return; }
    const site = new URL(url);
    pending = true;
    start.disabled = true;
    field.readOnly = true;
    status.textContent = site.hostname + ' 접근 권한을 확인하고 있어요…';
    requestId = '';
    try {
      // Request from the initiating click/keypress; existing grants resolve immediately.
      const granted = await chrome.permissions.request({origins:[site.protocol + '//' + site.hostname + '/*']})
        .catch(() => { throw Error('Chrome에서 이 사이트의 접근 권한을 확인하지 못했어요. 다시 시도해 주세요.'); });
      if (!granted) {
        status.textContent = '작업을 시작하려면 이 사이트에 대한 접근을 허용해 주세요.';
        return;
      }
      status.textContent = '작업할 웹페이지를 열고 있어요…';
      const reply = await chrome.runtime.sendMessage({type:'startWebGoal', goal, url})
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
      field.readOnly = false;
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
  field.addEventListener('input', () => { requestId = ''; update(); });
  update();
})();
