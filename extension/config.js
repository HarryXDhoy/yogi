// Loaded only in extension-owned pages and the service worker.
globalThis.YogiConfig = (() => {
  const firstColor = '#8062E8';
  const logoCorners = ['top-left','top-right','bottom-left','bottom-right'];
  const themes = ['system', 'light', 'dark'];
  const theme = value => themes.includes(value) ? value : 'system';
  const approvalModes = ['ask', 'auto', 'guide', 'browser'];
  function approval(state) {
    const approvalMode = state.approvalMode === undefined ? 'auto' :
      approvalModes.includes(state.approvalMode) ? state.approvalMode : 'ask';
    return { approvalMode, approvalRevision: Number.isSafeInteger(state.approvalRevision) ? state.approvalRevision : 0 };
  }
  const restricted = chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
  async function read() {
    await restricted;
    const state = await chrome.storage.local.get(['accountBinding', 'modelRevision', 'color', 'logoCorner', 'approvalMode', 'approvalRevision', 'guideTextSize', 'speechRate', 'narrationVoice', 'readAloud', 'showSuggestions', 'computerControl', 'searchHome', 'theme', 'language']);
    return {accountBinding:state.accountBinding, searchHome:state.searchHome, modelRevision: Number.isSafeInteger(state.modelRevision) ? state.modelRevision : 0,
      language:globalThis.YogiI18n?.normalize(state.language) || 'ko', theme:theme(state.theme), readAloud:state.readAloud === true, showSuggestions:state.showSuggestions !== false, computerControl:state.computerControl===true, guideTextSize:state.guideTextSize === 22 ? 22 : 18,
      narrationVoice:typeof state.narrationVoice === 'string' ? state.narrationVoice : '',
      speechRate:[0.8, 1, 1.15].includes(state.speechRate) ? state.speechRate : 1,
      color: state.color || firstColor, logoCorner:logoCorners.includes(state.logoCorner) ? state.logoCorner : 'bottom-right', ...approval(state) };
  }
  return {logoCorners, approval, approvalModes, theme, read};
})();
