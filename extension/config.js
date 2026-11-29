// Loaded only in extension-owned pages and the service worker.
globalThis.YeopjariConfig = (() => {
  const firstColor = '#8062E8';
  const logoCorners = ['top-left','top-right','bottom-left','bottom-right'];
  const approvalModes = ['ask', 'auto', 'guide', 'browser'];
  function approval(state) {
    const approvalMode = state.approvalMode === undefined ? 'auto' :
      approvalModes.includes(state.approvalMode) ? state.approvalMode : 'ask';
    return { approvalMode, approvalRevision: Number.isSafeInteger(state.approvalRevision) ? state.approvalRevision : 0 };
  }
  const defaults = {
    chatgpt: { mode: 'subscription', model: '', effort: '' },
    claude: { mode: 'web', model: '' },
    gemini: { mode: 'web', model: '' },
    custom: { mode: 'api', model: '', baseUrl: 'http://localhost:11434/v1' },
  };
  const names = { chatgpt: 'ChatGPT', claude: 'Claude', gemini: 'Gemini', custom: '커스텀 API' };
  const modes = { subscription: '구독 자동 연결', web: '공식 웹앱에서 이어가기', api: 'API 키 사용' };
  // Codex reasoning levels, shallowest first. An empty effort lets the helper choose automatically.
  // model-picker.js runs in pages without this file and repeats these names.
  const efforts = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh'];
  const effortNames = { none: '생각 안 함', minimal: '최소', low: '낮음', medium: '보통', high: '높음', xhigh: '매우 높음' };
  const restricted = chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
  async function read() {
    await restricted;
    const state = await chrome.storage.local.get(['provider', 'profiles', 'personalModel', 'accountBinding', 'modelRevision', 'color', 'logoCorner', 'approvalMode', 'approvalRevision', 'guideTextSize', 'speechRate']);
    const provider = Object.hasOwn(defaults, state.provider) ? state.provider : 'chatgpt';
    return { provider, personalModel:state.personalModel === true, accountBinding:state.accountBinding, profiles: state.profiles || {}, modelRevision: Number.isSafeInteger(state.modelRevision) ? state.modelRevision : 0,
      guideTextSize:state.guideTextSize === 22 ? 22 : 18,
      speechRate:[0.8, 1, 1.15].includes(state.speechRate) ? state.speechRate : 1,
      color: state.color || firstColor, logoCorner:logoCorners.includes(state.logoCorner) ? state.logoCorner : 'bottom-right', ...approval(state) };
  }
  function profile(state, provider = state.provider) {
    return { ...defaults[provider], ...state.profiles[provider], owner:state.accountBinding?.owner, provider };
  }
  // IndexedDB belongs to the extension origin. Content scripts run on the page's origin.
  function keySlot(p) {
    const prefix = p.owner ? 'account/' + p.owner + '/' : '';
    return prefix + (p.provider === 'custom'
      ? 'custom/' + (p.baseUrl || '').trim().replace(/\/+$/, '')
      : p.provider);
  }
  function secret(p, value) {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('yeopjari-credentials', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('keys');
      request.onerror = () => reject(new Error('키 저장소를 열 수 없어요.'));
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction('keys', value === undefined ? 'readonly' : 'readwrite');
        const store = tx.objectStore('keys');
        const slot = keySlot(p);
        const op =
          value === undefined ? store.get(slot) : value ? store.put(value, slot) : store.delete(slot);
        tx.oncomplete = () => {
          db.close();
          resolve(op.result || '');
        };
        tx.onabort = tx.onerror = () => {
          db.close();
          reject(new Error('키 저장소에 접근할 수 없어요.'));
        };
      };
    });
  }
  async function active(withSecret = false) {
    const state = await read();
    const p = profile(state);
    if (withSecret && p.mode === 'api') p.apiKey = await secret(p);
    return p;
  }
  function modelId(id) {
    return typeof id === 'string' && id.length <= 180 && id === id.trim() &&
      !/[\p{C}]/u.test(id);
  }
  function exposesBase(text, p) {
    const base = p.provider === 'custom' && p.baseUrl?.trim().replace(/\/+$/, '');
    if (!base) return false;
    try { return text.includes(new URL(base).origin); }
    catch { return text === base; }
  }
  function publicInfo(p) {
    const model = modelId(p.model) && !exposesBase(p.model,p) ? p.model : '';
    return {
      provider: p.provider,
      mode: p.mode,
      name: names[p.provider],
      method: modes[p.mode],
      model: p.mode === 'web' ? '' : model || (p.mode === 'subscription' ? 'Codex 기본 모델' : ''),
      effort: p.mode === 'subscription' && efforts.includes(p.effort) ? p.effort : '',
    };
  }
  return { firstColor, logoCorners, defaults, names, modes, efforts, effortNames, approval, approvalModes, read, profile, secret, active, publicInfo, modelId, exposesBase };
})();
