// First-run tour: Yogi performs a small task on a practice page, then takes the first real request.
(() => {
  const ui = globalThis.YogiI18n;
  const uiText = ui?.message || String.raw;
  ui?.bindMarkup(document.documentElement);
  void ui?.connectStorage();
  const $ = id => document.getElementById(id);
  const tour = document.querySelector('.tour');
  const pages = [...document.querySelectorAll('.page')];
  const marks = [...$('progress').children];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let searchHome = '', requestId = '', failureKey = '', opening = false;
  const startingContext = Promise.all([
    chrome.storage.local.get('searchHome'), chrome.tabs.getCurrent(),
  ]).then(([prefs, tab]) => {
    searchHome = prefs.searchHome;
    failureKey = 'start-failure:' + tab.id;
    return true;
  }).catch(() => false);
  function showFailure(record) {
    if (requestId && record?.requestId === requestId) {
      requestId = '';
      $('launch-status').textContent = record.message;
      $('first-start').disabled = false;
    }
  }
  let step = 0, demo = null, signedIn = false, busy = false;

  // Opening the tour is what counts as having seen it. The panel's short text tour stays off.
  void chrome.storage.local.set({firstUseShown:true}).catch(() => {});

  const cursor = YogiCursor.create({root:document.body, bounds:$('stage')});
  const expression = YogiControlIndicator.attachFace($('demo-face'));
  void chrome.storage.local.get('color').then(({color}) => {
    if (/^#[\da-f]{6}$/i.test(color || '')) { cursor.color(color); tour.style.setProperty('--accent',color); }
  }).catch(() => {});

  function show(index) {
    stopDemo();
    step = Math.max(0, Math.min(index, pages.length - 1));
    tour.dataset.step = String(step);
    pages.forEach((page, i) => { page.hidden = i !== step; });
    marks.forEach((mark, i) => { if (i === step) mark.setAttribute('aria-current','step'); else mark.removeAttribute('aria-current'); });
    $('back').hidden = step === 0;
    $('next').hidden = step === 0 || step === pages.length - 1 || step === 1;
    $('skip').hidden = step === pages.length - 1;
    pages[step].querySelector('h1').focus?.({preventScroll:true});
    if (step === 1) void playDemo();
    else cursor.hide();
    if (step === pages.length - 1) void account('accountStatus');
  }

  function stopDemo() {
    demo?.abort();
    demo = null;
  }
  const wait = (ms, signal) => new Promise((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return; }
    const timer = setTimeout(() => { signal.removeEventListener('abort', stop); resolve(); }, reduced.matches ? Math.min(ms, 250) : ms);
    const stop = () => { clearTimeout(timer); reject(signal.reason); };
    signal.addEventListener('abort', stop, {once:true});
  });
  const reach = (el, signal) => new Promise((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return; }
    const finish = error => {
      signal.removeEventListener('abort', stop);
      if (error) reject(error); else resolve();
    };
    const stop = () => finish(signal.reason);
    signal.addEventListener('abort', stop, {once:true});
    el.scrollIntoView({block:'nearest', inline:'nearest', behavior:'instant'});
    cursor.guide(el, {onArrive:() => finish(), onLost:() => finish(Error())});
  });
  function chooseDrink(signal) {
    const choices = $('demo-choice');
    return new Promise((resolve, reject) => {
      signal.throwIfAborted();
      const close = () => {
        choices.hidden = true;
        choices.removeEventListener('click', choose);
        signal.removeEventListener('abort', cancel);
      };
      const cancel = () => { close(); reject(signal.reason); };
      const choose = event => {
        const button = event.target.closest('button');
        if (!event.isTrusted || !button || !choices.contains(button)) return;
        close();
        resolve(button.textContent);
      };
      choices.hidden = false;
      choices.addEventListener('click', choose);
      signal.addEventListener('abort', cancel, {once:true});
      choices.querySelector('button').focus({preventScroll:true});
    });
  }
  async function playDemo() {
    stopDemo();
    const run = demo = new AbortController(), signal = run.signal;
    const input = $('demo-input'), list = $('demo-list'), pill = $('demo-pill'), status = $('demo-status');
    const beats = [...$('beats').children];
    const beat = index => beats.forEach((li, i) => { if (i === index) li.dataset.on = ''; else delete li.dataset.on; });
    const say = (text, mood) => {
      status.textContent = text;
      pill.hidden = false;
      expression(mood);
    };
    const think = async (text, ms) => { say(text, 'reading'); cursor.idle($('demo-rest')); await wait(ms, signal); };
    input.value = '';
    list.replaceChildren();
    $('demo-ask').textContent = '';
    $('demo-done').textContent = '';
    $('replay').hidden = true;
    $('next').hidden = true;
    pill.hidden = true;
    beat(-1);
    cursor.idle($('demo-rest'));
    try {
      await wait(350, signal);
      const request = uiText`장보기 목록에 음료를 추가하고 체크해 줘`;
      for (let i = 1; i <= request.length; i++) { $('demo-ask').textContent = request.slice(0, i); await wait(28, signal); }
      await wait(250, signal);
      beat(0);
      await think(uiText`화면을 읽고 있어요`, 1100);
      beat(1);
      say(uiText`답변을 기다리고 있어요.`, 'waiting');
      const word = await chooseDrink(signal);
      say(uiText`입력하고 있어요`, 'acting');
      await reach(input, signal);
      for (let i = 1; i <= word.length; i++) { input.value = word.slice(0, i); await wait(110, signal); }
      await think(uiText`다음 행동을 고르고 있어요`, 700);
      say(uiText`추가를 누르고 있어요`, 'acting');
      await reach($('demo-add'), signal);
      await wait(120, signal);
      const item = document.createElement('li'), box = document.createElement('span'), name = document.createElement('span');
      box.className = 'box';
      name.textContent = input.value;
      item.append(box, name);
      list.append(item);
      input.value = '';
      await think(uiText`다음 행동을 고르고 있어요`, 700);
      say(uiText`체크하고 있어요`, 'acting');
      await reach(box, signal);
      await wait(120, signal);
      item.dataset.done = '';
      beat(2);
      await think(uiText`결과를 확인하고 있어요`, 900);
      say(uiText`확인을 마쳤어요`, 'done');
      cursor.idle($('demo-rest'));
      $('demo-done').textContent = uiText`장보기 목록에 추가하고 체크했어요 · ${word}`;
    } catch {
      if (demo !== run) return;
      pill.hidden = true;
      cursor.idle($('demo-rest'));
      $('demo-done').textContent = uiText`멈췄어요. 실제 작업도 Esc로 이렇게 멈출 수 있어요.`;
    }
    if (demo !== run) return;
    demo = null;
    $('replay').hidden = false;
    $('next').hidden = false;
    $('next').focus({preventScroll:true});
  }

  async function account(type) {
    const line = $('account-line'), login = $('login');
    if (busy) return;
    busy = true;
    login.disabled = true;
    try {
      const reply = await chrome.runtime.sendMessage({type});
      if (!reply?.ok) throw Error(reply?.message || '');
      signedIn = ['free','pro','max'].includes(reply.value?.account?.state);
      line.textContent = signedIn ? uiText`준비됐어요. 해 보고 싶은 일을 적거나 예시를 골라 주세요.`
        : uiText`요기를 쓰려면 Google 계정으로 로그인해 주세요. 무료로 시작할 수 있어요.`;
    } catch (error) {
      signedIn = false;
      line.textContent = error.message || uiText`로그인 상태를 확인하지 못했어요. 다시 시도해 주세요.`;
    } finally {
      busy = false;
      login.disabled = false;
      login.hidden = signedIn;
      $('first').hidden = !signedIn;
      $('first-start').disabled = !(await startingContext) || opening || !!requestId;
      if (signedIn && step === pages.length - 1) $('first-goal').focus({preventScroll:true});
    }
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'session' && failureKey) showFailure(changes[failureKey]?.newValue);
    if (area === 'local' && changes.searchHome) searchHome = changes.searchHome.newValue;
    if (area === 'local' && changes.accountBinding && step === pages.length - 1) void account('accountStatus');
  });

  const examples = [
    "세종대왕이 태어난 해를 찾아줘",
    "python.org에서 최신 Python 버전이 몇인지 찾아줘",
    "github.com/trending에서 오늘 1위 저장소가 뭔지 알려줘",
  ];
  function drawExamples() {
    $('chips').replaceChildren(...examples.map(example => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.textContent = ui?.text(example) ?? example;
      chip.addEventListener('click', () => { $('first-goal').value = chip.textContent; edited(); $('first-goal').focus(); });
      return chip;
    }));
  }
  drawExamples();
  ui?.onChange(drawExamples);

  async function begin() {
    if (opening || requestId || !signedIn || !failureKey) return;
    const field = $('first-goal');
    const goal = field.value.trim() || field.placeholder;
    const url = YogiDestinations.startURL(goal, searchHome);
    const status = $('launch-status');
    const saved = YogiRoutines.parse(goal);
    if (saved?.error) { status.textContent = saved.error; return; }
    if (!url) { status.textContent = uiText`일반 웹사이트 주소를 쓰거나, 주소 없이 할 일을 적어 주세요.`; return; }
    opening = true;
    $('first-start').disabled = true;
    try {
      if (saved) {
        const reply = await chrome.runtime.sendMessage({type:'workCreate',goal});
        if (!reply?.ok) throw Error(reply?.message || uiText`작업을 저장하지 못했어요.`);
        status.textContent = reply.value.message;
        field.value = '';
        return;
      }
      const site = new URL(url);
      if (!await chrome.permissions.request({origins:[site.protocol + '//' + site.hostname + '/*']})) {
        status.textContent = uiText`작업을 시작하려면 이 사이트에 대한 접근을 허용해 주세요.`;
        return;
      }
      const reply = await chrome.runtime.sendMessage({type:'startWebGoal', goal, url});
      if (!reply?.ok || !reply.value?.requestId) throw Error(reply?.message || uiText`작업할 웹페이지를 열지 못했어요.`);
      requestId = reply.value.requestId;
      status.textContent = uiText`작업할 웹페이지를 열었어요.`;
      showFailure((await chrome.storage.session.get(failureKey))[failureKey]);
    } catch (err) {
      status.textContent = err.message || uiText`작업을 시작하지 못했어요. 다시 시도해 주세요.`;
    } finally {
      opening = false;
      $('first-start').disabled = !!requestId;
    }
  }
  function edited() {
    requestId = '';
    $('first-start').disabled = opening;
  }
  $('first-goal').addEventListener('input', edited);
  $('first').addEventListener('submit', event => { event.preventDefault(); if (event.isTrusted && signedIn) void begin(); });
  $('first-goal').addEventListener('keydown', event => {
    if (!event.isTrusted || event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (signedIn) void begin();
  });
  $('login').addEventListener('click', event => { if (event.isTrusted) void account('accountSignIn'); });
  $('skip').addEventListener('click', event => { if (event.isTrusted) show(pages.length - 1); });
  $('try-first').addEventListener('click', event => { if (event.isTrusted) show(pages.length - 1); });
  $('back').addEventListener('click', event => { if (event.isTrusted) show(step - 1); });
  $('next').addEventListener('click', event => { if (event.isTrusted) show(step + 1); });
  $('replay').addEventListener('click', event => { if (event.isTrusted) void playDemo(); });
  document.querySelector('[data-next]').addEventListener('click', event => { if (event.isTrusted) show(1); });
  addEventListener('keydown', event => { if (event.key === 'Escape' && demo) demo.abort(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && demo) demo.abort(); });
  for (const title of document.querySelectorAll('.page h1')) title.tabIndex = -1;
  show(0);
})();
