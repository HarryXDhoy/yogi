(() => {
  if (globalThis.YeopjariModelPicker) return;
  const methods = {
    chatgpt: ['subscription'], claude: ['web', 'api'], gemini: ['web', 'api'], custom: ['api'],
  };
  const names = {chatgpt:'ChatGPT', claude:'Claude', gemini:'Gemini', custom:'커스텀 API'};
  const methodNames = {subscription:'ChatGPT 구독', web:'공식 웹앱', api:'API'};
  // Same names as YeopjariConfig.effortNames, which content scripts cannot load.
  const effortNames = {none:'생각 안 함', minimal:'최소', low:'낮음', medium:'보통', high:'높음', xhigh:'매우 높음'};
  const effortLabel = id => id === 'none' ? effortNames.none : '생각 ' + effortNames[id];
  const markup = `
    <style>
      .modelPicker{display:grid;gap:8px;margin:8px 0;padding:10px;border:1px solid #ddd4e5;border-radius:12px;background:#fbf9fc;color:#403748}
      .modelPicker .modelFields{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:7px}
      .modelPicker label{display:grid;gap:3px;min-width:0;font-size:11px;font-weight:600}
      .modelPicker select,.modelPicker input{box-sizing:border-box;width:100%;min-width:0;min-height:30px;border:1px solid #cfc5d8;border-radius:7px;padding:4px 5px;background:white;color:#302735;font:12px/1.4 system-ui,sans-serif}
      .modelPicker select:focus-visible,.modelPicker input:focus-visible{outline:2px solid #8967d9!important;outline-offset:1px}
      .modelPicker .modelStatus,.modelPicker .recentModel{margin:0;font-size:11px;line-height:1.45;overflow-wrap:anywhere}
      .modelPicker .recentModel{color:#655a70}.modelPicker .modelActions{display:flex;align-items:center;flex-wrap:wrap;gap:6px}
      .modelPicker .modelSetup{margin-left:auto}.modelPicker button:disabled{cursor:default;opacity:.55}
      .modelPicker .modelID{font:12px/1.4 ui-monospace,monospace}
      @media(max-width:360px){.modelPicker .modelFields{grid-template-columns:minmax(0,1fr)}.modelPicker .modelActions button{min-height:34px}}
    </style>
    <div class="modelFields">
      <label>제공자<select class="modelProvider"></select></label>
      <label>연결 방식<select class="modelMethod"></select></label>
    </div>
    <label class="modelListField">모델<select class="modelSelect"></select></label>
    <label class="modelEffortField" hidden>생각 깊이<select class="modelEffort" title="높을수록 신중하게 답하지만 느려지고 구독 사용 한도를 더 써요."></select></label>
    <label class="modelManual" hidden>모델 ID<input class="modelInput modelID" maxlength="180" autocomplete="off" spellcheck="false" placeholder="모델 ID 입력"></label>
    <p class="modelStatus" role="status" aria-live="polite"></p>
    <p class="recentModel" hidden></p>
    <div class="modelActions">
      <button type="button" class="cta modelSave">적용</button>
      <button type="button" class="secondary modelCancel">취소</button>
      <button type="button" class="link modelRetry">다시 조회</button>
      <button type="button" class="link modelSetup">연결 설정</button>
    </div>`;

  function create({root, on, message, current, ready, beforeOpen, saving, committed}) {
    const $ = sel => root.querySelector(sel);
    const toggle = $('.modelToggle'), section = $('.modelPicker');
    section.innerHTML = markup;
    const provider = $('.modelProvider'), method = $('.modelMethod'), list = $('.modelSelect');
    const input = $('.modelInput'), apply = $('.modelSave'), notice = $('.modelStatus');
    const effort = $('.modelEffort'), effortField = $('.modelEffortField');
    let generation = 0, catalog = null, busy = false;
    for (const [id, name] of Object.entries(names)) provider.add(new Option(name, id));
    const isOpen = () => !section.hidden;
    function close(focus = false) {
      if (!isOpen()) return;
      generation++;
      catalog = null;
      section.hidden = true;
      toggle.setAttribute('aria-expanded', 'false');
      if (focus) toggle.focus({preventScroll:true});
    }
    function label(info, reported) {
      const methodName = info.provider === 'custom' ? 'OpenAI 호환 API' : info.method;
      const depth = info.mode === 'subscription' && Object.hasOwn(effortNames, info.effort) ? effortLabel(info.effort) : '';
      const text = [info.name, info.mode === 'web' ? '공식 웹앱' : info.model || methodName, depth].filter(Boolean).join(' · ');
      const full = [info.name, methodName, info.model, depth].filter(Boolean).join(' · ');
      $('.mode').textContent = text || '모델 선택';
      toggle.setAttribute('aria-label', full ? '모델 선택 · ' + full : '모델 선택');
      toggle.title = full + (reported ? '\n최근 응답 모델 · ' + reported : '');
      const recent = $('.recentModel');
      recent.textContent = reported ? '최근 응답 모델 · ' + reported : '';
      recent.hidden = !reported;
    }
    function methodOptions(p, m) {
      const apiName = {claude:'Anthropic API 키', gemini:'Gemini API 키', custom:'OpenAI 호환 API'};
      method.replaceChildren(...methods[p].map(id => new Option(id === 'api' ? apiName[p] : methodNames[id], id)));
      method.value = methods[p].includes(m) ? m : methods[p][0];
    }
    function modelValue() {
      if (method.value === 'web' || list.value === 'default') return '';
      if (list.value === 'manual') return input.value.trim();
      return list.value.startsWith('id:') ? list.value.slice(3) : '';
    }
    function validate() {
      const valid = catalog && (method.value === 'web' || list.value === 'default' || !!modelValue());
      apply.disabled = busy || !valid;
    }
    // Levels come from the model currently chosen in the list, as the worker reported it.
    function efforts(wanted = effort.value) {
      const id = list.value === 'default' ? catalog?.defaultModel : list.value.startsWith('id:') ? list.value.slice(3) : '';
      const row = catalog?.mode === 'subscription' ? catalog.models.find(model => model?.id === id) : null;
      const levels = Array.isArray(row?.efforts) ? row.efforts.filter(level => Object.hasOwn(effortNames, level)) : [];
      const auto = Object.hasOwn(effortNames, row?.defaultEffort) ? '자동 · ' + effortNames[row.defaultEffort] : '자동';
      effort.replaceChildren(new Option(auto, ''), ...levels.map(level => new Option(effortNames[level], level)));
      effort.value = levels.includes(wanted) ? wanted : '';
      effortField.hidden = !levels.length;
    }
    function effortValue() {
      return method.value === 'subscription' && !effortField.hidden ? effort.value : '';
    }
    function modelOptions(data) {
      list.replaceChildren();
      const web = data.mode === 'web', api = data.mode === 'api', saved = data.model || '';
      $('.modelListField').hidden = web;
      $('.modelManual').hidden = true;
      $('.modelRetry').hidden = web;
      input.value = '';
      if (!web) {
        if (!api && data.defaultModel)
          list.add(new Option('Codex 기본 모델 · ' + data.defaultModel, 'default'));
        for (const model of data.models)
          if (typeof model?.id === 'string' && model.id)
            list.add(new Option(model.name && model.name !== model.id ? model.name + ' · ' + model.id : model.id, 'id:' + model.id));
        if (api) list.add(new Option('모델 ID 직접 입력', 'manual'));
        const listed = data.models.some(model => model?.id === saved);
        if (saved && listed) list.value = 'id:' + saved;
        else if (api) {
          // Opening a provider with no saved ID must not silently choose its first model.
          list.value = 'manual';
          $('.modelManual').hidden = false;
          input.value = saved;
        } else if (!saved && data.defaultModel) list.value = 'default';
        else {
          const none = new Option(saved ? '저장한 모델 · ' + saved : '모델을 선택하세요', 'choose');
          none.disabled = true;
          list.add(none, 0);
          list.value = 'choose';
        }
      }
      efforts(data.effort || '');
      if (web) notice.textContent = names[data.provider] + ' 공식 웹앱에서 모델을 고르고, 받은 답변을 요기에 붙여 넣어요.';
      else if (data.message) notice.textContent = data.message;
      else if (!api && list.value === 'choose' && saved)
        notice.textContent = '저장한 모델이 이번 목록에 없어요. 사용할 모델을 선택해 주세요.';
      else if (!api && list.value === 'choose') notice.textContent = '기본 모델이 지정되지 않았어요. 사용할 모델을 선택해 주세요.';
      else if (!data.models.length && api) notice.textContent = '서버의 모델 ID를 직접 입력할 수 있어요.';
      else if (data.effort && effort.value !== data.effort)
        notice.textContent = '저장한 생각 깊이를 이 모델에서 쓸 수 없어요. 적용하면 자동으로 바뀌어요.';
      else notice.textContent = '';
      validate();
    }
    async function load(p, m) {
      const run = ++generation;
      catalog = null;
      provider.value = p;
      methodOptions(p, m);
      list.replaceChildren();
      $('.modelListField').hidden = true;
      $('.modelManual').hidden = true;
      $('.modelRetry').hidden = true;
      effortField.hidden = true;
      notice.textContent = '모델 설정을 불러오고 있어요…';
      section.dataset.loading = 'true';
      validate();
      try {
        const data = await message('modelChoices', m ? {provider:p, mode:m} : {provider:p});
        if (run !== generation || !isOpen()) return;
        if (data?.provider !== p || !methods[p].includes(data.mode) || (m && data.mode !== m) ||
            !Array.isArray(data.models) || !Number.isSafeInteger(data.modelRevision))
          throw Error('모델 목록을 확인하지 못했어요. 다시 조회해 주세요.');
        if (data.modelRevision < current().revision)
          throw Error('모델 설정이 바뀌었어요. 현재 목록을 다시 조회해 주세요.');
        catalog = data;
        method.value = data.mode;
        modelOptions(data);
      } catch (error) {
        if (run !== generation || !isOpen()) return;
        notice.textContent = error.message || '모델 목록을 불러오지 못했어요.';
        $('.modelRetry').hidden = false;
      } finally {
        if (run === generation) section.dataset.loading = 'false';
      }
    }
    async function open() {
      if (isOpen()) { if (!busy) close(true); return; }
      if (busy) return;
      beforeOpen();
      const run = ++generation;
      section.hidden = false;
      section.dataset.loading = 'true';
      section.dataset.saving = 'false';
      toggle.setAttribute('aria-expanded', 'true');
      const initial = current();
      provider.value = methods[initial.provider] ? initial.provider : 'chatgpt';
      methodOptions(provider.value, initial.mode);
      catalog = null;
      validate();
      $('.modelListField').hidden = $('.modelManual').hidden = $('.modelRetry').hidden = effortField.hidden = true;
      notice.textContent = '현재 선택을 확인하고 있어요…';
      provider.focus({preventScroll:true});
      await ready();
      if (run !== generation) return;
      const saved = current();
      const initialProvider = methods[saved.provider] ? saved.provider : 'chatgpt';
      void load(initialProvider, methods[initialProvider].includes(saved.mode) ? saved.mode : undefined);
    }
    function lock(value) {
      busy = value;
      section.dataset.saving = String(value);
      section.setAttribute('aria-busy', String(value));
      for (const el of [provider, method, list, effort, input, $('.modelRetry'), $('.modelCancel'), $('.modelSetup')]) el.disabled = value;
      validate();
      saving(value);
    }
    async function save() {
      if (!catalog || busy || apply.disabled) return;
      const run = generation;
      const choice = {provider:provider.value, mode:method.value, model:modelValue(),
        expectedRevision:catalog.modelRevision, manual:method.value === 'api' && list.value === 'manual',
        ...(method.value === 'subscription' ? {effort:effortValue()} : {})};
      lock(true);
      notice.textContent = '선택한 모델을 적용하고 있어요…';
      try {
        const result = await message('selectModel', choice);
        if (generation !== run || !isOpen()) return;
        if (!result?.info || !Number.isSafeInteger(result.modelRevision)) throw Error('저장한 모델을 확인하지 못했어요.');
        committed(result);
        close(true);
      } catch (error) {
        if (generation === run && isOpen()) {
          notice.textContent = error.message || '모델을 저장하지 못했어요. 다시 시도해 주세요.';
          if (catalog.modelRevision < current().revision || error.code === 'stale') {
            catalog = null;
            $('.modelRetry').hidden = false;
            notice.textContent = '모델 설정이 바뀌었어요. 다시 조회한 뒤 적용해 주세요.';
          }
        }
      } finally { lock(false); }
    }
    on(toggle, 'click', e => { if (e.isTrusted) void open(); });
    on(provider, 'change', e => { if (e.isTrusted && !busy) void load(provider.value); });
    on(method, 'change', e => { if (e.isTrusted && !busy) void load(provider.value, method.value); });
    on(list, 'change', e => {
      if (!e.isTrusted || busy) return;
      $('.modelManual').hidden = list.value !== 'manual';
      if (list.value === 'manual') input.focus();
      // A level the next model also supports stays selected. Otherwise it returns to automatic.
      efforts();
      validate();
    });
    on(input, 'input', validate);
    on(apply, 'click', e => { if (e.isTrusted) void save(); });
    on($('.modelCancel'), 'click', e => { if (e.isTrusted && !busy) close(true); });
    on($('.modelRetry'), 'click', e => { if (e.isTrusted && !busy) void load(provider.value, method.value); });
    on($('.modelSetup'), 'click', async e => {
      if (!e.isTrusted || busy) return;
      const run = generation;
      try {
        await message('settings', {provider:provider.value, mode:method.value});
        if (run === generation) close(false);
      } catch (error) { if (run === generation) notice.textContent = error.message; }
    });
    on(root, 'pointerdown', e => { if (!busy && !toggle.contains(e.target) && !section.contains(e.target)) close(); });
    on(root.ownerDocument, 'pointerdown', e => { if (!busy && !e.composedPath().includes(root.host)) close(); }, {capture:true});
    return { label, isOpen, close, get busy() {return busy;} };
  }
  globalThis.YeopjariModelPicker = Object.freeze({create});
})();
