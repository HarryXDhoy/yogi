// Persistent, Service-Worker-resilient Agentic Task Orchestrator.
// Survives MV3 worker restarts, same-tab navigations, SPA transitions, and child tabs.
import { requestAgentStep } from './api.js';
import { cdpClick, cdpInsertText, cdpPressKey } from './debugger-input.js';
import { evaluateActionSafety } from './safety.js';

const STATE_KEY = 'yogiActiveTaskState';
const CONTENT_FILES = [
  'i18n/ko.js',
  'i18n/en.js',
  'i18n/index.js',
  'content/observer.js',
  'content/overlay-cursor.js',
  'content/executor.js',
  'content/voice-client.js',
  'content/companion-panel.js',
  'content/index.js',
];

let loopController = null;
let runningLoopTaskId = null;

async function loadState() {
  try {
    const res = await chrome.storage.session.get(STATE_KEY);
    return res?.[STATE_KEY] || null;
  } catch {
    return null;
  }
}

async function saveState(state) {
  try {
    if (!state) await chrome.storage.session.remove(STATE_KEY);
    else await chrome.storage.session.set({ [STATE_KEY]: state });
  } catch {}
  return state;
}

async function getPrefs() {
  try {
    const sync = await chrome.storage.sync.get(['actionMode', 'locale', 'theme', 'voiceStyle']);
    const uiLang = chrome.i18n?.getUILanguage?.() || 'ko';
    return {
      mode: ['auto', 'ask', 'guide'].includes(sync?.actionMode) ? sync.actionMode : 'auto',
      locale: sync?.locale === 'en' || sync?.locale === 'ko' ? sync.locale : (/^en\b/i.test(uiLang) ? 'en' : 'ko'),
      theme: sync?.theme || 'system',
      voiceStyle: sync?.voiceStyle || 'gentle',
    };
  } catch {
    return { mode: 'auto', locale: 'ko', theme: 'system', voiceStyle: 'gentle' };
  }
}

export async function ensureMounted(tabId, { expand = false, startVoice = false } = {}) {
  try {
    const ping = await chrome.tabs.sendMessage(tabId, { type: 'YOGI_PING' }).catch(() => null);
    if (!ping?.mounted) {
      await chrome.scripting.executeScript({
        target: { tabId },
        files: CONTENT_FILES,
      });
    }
    const state = await loadState();
    const prefs = await getPrefs();
    await chrome.tabs.sendMessage(tabId, {
      type: 'YOGI_SYNC_UI',
      expand,
      startVoice,
      prefs,
      taskState: state && (state.activeTabId === tabId || state.childTabIds?.includes(tabId)) ? state : null,
    }).catch(() => {});
    return true;
  } catch (err) {
    throw new Error(err?.message || '이 페이지에서는 요기를 열 수 없어요.');
  }
}

async function pushStateToTab(state) {
  if (!state?.activeTabId) return;
  const prefs = await getPrefs();
  await chrome.tabs.sendMessage(state.activeTabId, {
    type: 'YOGI_SYNC_UI',
    prefs,
    taskState: state,
  }).catch(() => {});
}

async function listOpenTabs(activeTabId) {
  try {
    const tabs = await chrome.tabs.query({ currentWindow: true });
    return tabs.slice(0, 15).map((t) => ({
      tabId: t.id,
      title: String(t.title || '').slice(0, 100),
      url: String(t.url || '').slice(0, 200),
      active: t.id === activeTabId,
    }));
  } catch {
    return [];
  }
}

async function captureViewportScreenshot(tabId) {
  try {
    const tab = await chrome.tabs.get(tabId);
    const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 62 });
    if (typeof dataUrl === 'string' && dataUrl.length < 1_100_000) return dataUrl;
  } catch {}
  return null;
}

function waitForTabSettled(tabId, timeoutMs = 8000) {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      setTimeout(resolve, 350);
    };
    const onUpdated = (id, info) => {
      if (id === tabId && info.status === 'complete') finish();
    };
    const timer = setTimeout(finish, timeoutMs);
    chrome.tabs.onUpdated.addListener(onUpdated);
  });
}

function buildRecoveryHint(state, locale) {
  const recent = state.stepHistory.slice(-2);
  if (recent.length < 2) return null;
  const bothStalled = recent.every((s) => s.outcome === 'no_change' || s.outcome === 'error');
  if (!bothStalled) return null;
  return locale === 'en'
    ? 'The last 2 attempts produced no visible page change. Try a different approach: dismiss blocking popups, scroll to reveal controls, press Enter after typing, or click an alternative matching control.'
    : '직전 2번의 시도에서 화면 변화가 없었어요. 막고 있는 팝업을 닫거나, 스크롤해서 다른 요소를 찾거나, 입력 후 Enter 키를 누르는 등 다른 방법을 시도하세요.';
}

async function executeActionOnTab(state, action) {
  const tabId = state.activeTabId;
  const { tool, args = {} } = action;

  if (tool === 'wait') {
    const ms = Math.min(4000, Math.max(400, Number(args.ms) || 1000));
    await new Promise((r) => setTimeout(r, ms));
    return { outcome: 'changed', detail: `waited ${ms}ms` };
  }

  if (tool === 'navigate') {
    await chrome.tabs.update(tabId, { url: args.url });
    await waitForTabSettled(tabId);
    await ensureMounted(tabId, { expand: true }).catch(() => {});
    return { outcome: 'navigated', detail: args.url };
  }

  if (tool === 'open_tab') {
    const created = await chrome.tabs.create({ url: args.url, active: true, openerTabId: tabId });
    state.childTabIds = [...new Set([...(state.childTabIds || []), created.id])];
    state.activeTabId = created.id;
    await saveState(state);
    await waitForTabSettled(created.id);
    await ensureMounted(created.id, { expand: true }).catch(() => {});
    return { outcome: 'navigated', detail: `opened tab ${created.id}` };
  }

  if (tool === 'switch_tab') {
    const targetId = Number(args.tabId);
    await chrome.tabs.update(targetId, { active: true });
    state.activeTabId = targetId;
    await saveState(state);
    await ensureMounted(targetId, { expand: true }).catch(() => {});
    return { outcome: 'changed', detail: `switched to tab ${targetId}` };
  }

  // Delegate DOM/cursor choreography to content executor (with CDP fallback when needed)
  let navigatedDuringExec = false;
  const result = await chrome.tabs.sendMessage(tabId, {
    type: 'YOGI_EXECUTE_ACTION',
    action,
  }).catch((err) => {
    if (/message port closed|channel closed|receiving end does not exist/i.test(err?.message || '')) {
      navigatedDuringExec = true;
      return null;
    }
    return { outcome: 'error', detail: 'tab_unreachable' };
  });

  if (navigatedDuringExec) {
    await waitForTabSettled(tabId, 6000);
    await ensureMounted(tabId, { expand: true }).catch(() => {});
    return { outcome: 'navigated', detail: 'navigation_during_action' };
  }

  if (result?.needsCdp && result.point) {
    try {
      if (tool === 'click') {
        await cdpClick(tabId, result.point.x, result.point.y);
        return { outcome: 'changed', detail: 'cdp_click' };
      }
      if (tool === 'type') {
        await cdpClick(tabId, result.point.x, result.point.y);
        await cdpInsertText(tabId, args.text || '');
        if (args.submit) await cdpPressKey(tabId, 'Enter');
        return { outcome: 'changed', detail: 'cdp_type' };
      }
      if (tool === 'key') {
        await cdpPressKey(tabId, args.combo || 'Enter');
        return { outcome: 'changed', detail: 'cdp_key' };
      }
    } catch (err) {
      return { outcome: 'error', detail: 'cdp_failed: ' + (err?.message || '') };
    }
  }

  return result || { outcome: 'no_change', detail: 'no_response' };
}

async function runLoop(taskId) {
  if (runningLoopTaskId === taskId) return;
  runningLoopTaskId = taskId;
  loopController = new AbortController();
  const signal = loopController.signal;

  try {
    while (!signal.aborted) {
      let state = await loadState();
      if (!state || state.taskId !== taskId || state.status !== 'running') break;

      if (state.stepsUsed >= state.maxSteps) {
        state.status = 'done';
        state.liveStatus = state.locale === 'en' ? 'Reached step limit' : '최대 단계 도달';
        state.messages.push({
          role: 'agent',
          text: state.locale === 'en'
            ? 'Reached the step limit for this task. Start a new request to continue from here.'
            : '이 작업의 최대 단계에 도달했어요. 이어서 하실 일이 있으면 새 요청으로 맡겨 주세요.',
        });
        await saveState(state);
        await pushStateToTab(state);
        break;
      }

      // Ensure overlay is mounted on the active tab (survives redirects/reloads)
      await ensureMounted(state.activeTabId, { expand: true }).catch(() => {});

      state.liveStatus = state.locale === 'en' ? 'Looking at the page...' : '화면을 살펴보는 중...';
      await saveState(state);
      await pushStateToTab(state);

      // Observe grounded page DOM/ARIA
      const snapshot = await chrome.tabs.sendMessage(state.activeTabId, {
        type: 'YOGI_OBSERVE_PAGE',
      }).catch(() => null);

      if (!snapshot) {
        await new Promise((r) => setTimeout(r, 600));
        continue;
      }

      const recoveryHint = buildRecoveryHint(state, state.locale);
      const needsVisual = Boolean(recoveryHint || (snapshot.elements?.length || 0) < 3 || snapshot.hasCanvas);
      const screenshot = needsVisual ? await captureViewportScreenshot(state.activeTabId) : null;
      const openTabs = await listOpenTabs(state.activeTabId);

      const observation = {
        goal: state.goal,
        locale: state.locale,
        mode: state.mode,
        url: snapshot.url,
        title: snapshot.title,
        scroll: snapshot.scroll,
        activeModal: snapshot.activeModal,
        pageText: snapshot.pageText,
        elements: snapshot.elements,
        openTabs,
        stepHistory: state.stepHistory.slice(-12),
        userAnswers: state.userAnswers.slice(-6),
        recoveryHint,
      };

      const stepResp = await requestAgentStep({
        taskId: state.taskId,
        observationId: crypto.randomUUID(),
        observation,
        screenshot,
        signal,
      });

      // Re-check state in case user paused/stopped during network call
      state = await loadState();
      if (!state || state.taskId !== taskId || state.status !== 'running') break;

      if (stepResp.maxSteps) state.maxSteps = stepResp.maxSteps;
      let action = stepResp.action;

      // Safety & approval check
      const safety = evaluateActionSafety(action, observation, state.mode, state.locale);
      if (safety.rewrittenAction) action = safety.rewrittenAction;

      if (!safety.allowed) {
        state.status = 'awaiting_approval';
        state.pendingApproval = {
          kind: safety.kind || 'approval',
          question: safety.question,
          options: null,
          pendingAction: action,
        };
        state.liveStatus = state.locale === 'en' ? 'Needs your OK' : '확인이 필요해요';
        await saveState(state);
        await pushStateToTab(state);
        break;
      }

      // Model-initiated ask_user
      if (action.tool === 'ask_user') {
        state.status = 'awaiting_approval';
        state.pendingApproval = {
          kind: action.args.kind || 'choice',
          question: action.args.question,
          options: Array.isArray(action.args.options) ? action.args.options : null,
          pendingAction: null,
        };
        state.liveStatus = state.locale === 'en' ? 'Needs your OK' : '확인이 필요해요';
        await saveState(state);
        await pushStateToTab(state);
        break;
      }

      // Honest completion check
      if (action.tool === 'finish') {
        const evidence = String(action.args.evidence || '').trim();
        if (!evidence && state.stepsUsed < 2) {
          state.stepHistory.push({
            tool: 'finish',
            outcome: 'no_change',
            detail: 'Finish rejected: missing concrete evidence from current page observation.',
          });
          await saveState(state);
          continue;
        }
        state.status = 'done';
        state.liveStatus = state.locale === 'en' ? 'Done' : '완료';
        state.messages.push({ role: 'agent', text: action.args.summary || (state.locale === 'en' ? 'Done!' : '완료했어요!') });
        await saveState(state);
        await pushStateToTab(state);
        break;
      }

      // Execute verified action on tab
      state.liveStatus = action.args.reason || action.args.note || (state.locale === 'en' ? 'Working...' : '작업 중...');
      await saveState(state);
      await pushStateToTab(state);

      const execRes = await executeActionOnTab(state, action);
      state = (await loadState()) || state;
      if (state.taskId !== taskId || state.status !== 'running') break;

      state.stepsUsed += 1;
      const targetEl = action.args.ref ? snapshot.elements?.find((e) => e.ref === action.args.ref) : null;
      state.stepHistory.push({
        step: state.stepsUsed,
        url: snapshot.url,
        tool: action.tool,
        ref: action.args.ref || null,
        refLabel: targetEl?.label || null,
        reason: action.args.reason || action.args.note || '',
        outcome: execRes.outcome || 'changed',
        detail: execRes.detail || '',
      });

      // In guide mode, highlight points out the element and finishes cleanly
      if (action.tool === 'highlight' && state.mode === 'guide') {
        state.status = 'done';
        state.liveStatus = state.locale === 'en' ? 'Done' : '안내 완료';
        state.messages.push({ role: 'agent', text: action.args.note || state.liveStatus });
        await saveState(state);
        await pushStateToTab(state);
        break;
      }

      await saveState(state);
      await new Promise((r) => setTimeout(r, 380));
    }
  } catch (err) {
    if (!signal.aborted) {
      const state = await loadState();
      if (state && state.taskId === taskId) {
        state.status = 'error';
        state.liveStatus = state.locale === 'en' ? 'Paused' : '멈춤';
        state.error = err?.message || (state.locale === 'en' ? 'Something went wrong. Please try again.' : '작업 중 문제가 생겼어요. 다시 시도해 주세요.');
        await saveState(state);
        await pushStateToTab(state);
      }
    }
  } finally {
    if (runningLoopTaskId === taskId) {
      runningLoopTaskId = null;
      loopController = null;
    }
  }
}

export async function startTask({ tabId, goal }) {
  const cleanGoal = String(goal || '').trim();
  if (!cleanGoal) throw new Error('요청 내용을 입력해 주세요.');
  loopController?.abort();

  const prefs = await getPrefs();
  const prev = await loadState();
  const priorMessages = prev && prev.activeTabId === tabId ? (prev.messages || []).slice(-10) : [];

  const state = {
    taskId: crypto.randomUUID(),
    goal: cleanGoal,
    status: 'running',
    activeTabId: tabId,
    childTabIds: [],
    mode: prefs.mode,
    locale: prefs.locale,
    liveStatus: prefs.locale === 'en' ? 'Looking at the page...' : '화면을 살펴보는 중...',
    stepsUsed: 0,
    maxSteps: 30,
    stepHistory: [],
    userAnswers: [],
    pendingApproval: null,
    error: null,
    messages: [...priorMessages, { role: 'user', text: cleanGoal }],
  };

  await saveState(state);
  await pushStateToTab(state);
  runLoop(state.taskId);
  return state;
}

export async function pauseTask(reason = 'user') {
  loopController?.abort();
  const state = await loadState();
  if (!state || !['running', 'awaiting_approval'].includes(state.status)) return state;
  state.status = 'paused';
  state.pendingApproval = null;
  state.liveStatus = state.locale === 'en' ? 'Paused' : '잠시 멈춤';
  state.pauseReason = reason;
  await saveState(state);
  await pushStateToTab(state);
  return state;
}

export async function resumeTask() {
  const state = await loadState();
  if (!state || !['paused', 'error'].includes(state.status)) return state;
  state.status = 'running';
  state.error = null;
  state.pendingApproval = null;
  state.liveStatus = state.locale === 'en' ? 'Looking at the page...' : '화면을 살펴보는 중...';
  await saveState(state);
  await pushStateToTab(state);
  runLoop(state.taskId);
  return state;
}

export async function stopTask() {
  loopController?.abort();
  const state = await loadState();
  if (!state) return null;
  state.status = 'idle';
  state.pendingApproval = null;
  state.error = null;
  state.liveStatus = '';
  await saveState(state);
  await pushStateToTab(state);
  return state;
}

export async function clearConversation(tabId) {
  loopController?.abort();
  await saveState(null);
  const prefs = await getPrefs();
  if (tabId) {
    await chrome.tabs.sendMessage(tabId, { type: 'YOGI_SYNC_UI', prefs, taskState: null }).catch(() => {});
  }
}

export async function resolveApproval({ decision, option }) {
  const state = await loadState();
  if (!state || state.status !== 'awaiting_approval' || !state.pendingApproval) return state;

  const pending = state.pendingApproval;
  state.pendingApproval = null;

  if (decision === 'decline') {
    state.status = 'paused';
    state.liveStatus = state.locale === 'en' ? 'Paused' : '잠시 멈춤';
    state.userAnswers.push({ question: pending.question, answer: 'User declined / took over manually' });
    await saveState(state);
    await pushStateToTab(state);
    return state;
  }

  state.status = 'running';
  if (pending.pendingAction && decision === 'approve') {
    await saveState(state);
    await pushStateToTab(state);
    const execRes = await executeActionOnTab(state, pending.pendingAction);
    state.stepsUsed += 1;
    state.stepHistory.push({
      step: state.stepsUsed,
      tool: pending.pendingAction.tool,
      reason: pending.pendingAction.args?.reason || '',
      outcome: execRes.outcome || 'changed',
      detail: 'user_approved: ' + (execRes.detail || ''),
    });
    await saveState(state);
  } else {
    state.userAnswers.push({
      question: pending.question,
      answer: option || (decision === 'approve' ? 'Completed / approved by user' : String(decision)),
    });
    await saveState(state);
  }

  runLoop(state.taskId);
  return state;
}

export async function getActiveTaskState() {
  return loadState();
}

export async function readCurrentPageSummary(tabId) {
  await ensureMounted(tabId, { expand: true }).catch(() => {});
  const snap = await chrome.tabs.sendMessage(tabId, { type: 'YOGI_OBSERVE_PAGE' }).catch(() => null);
  if (!snap) return { error: 'Could not read current tab.' };
  return {
    title: snap.title,
    url: snap.url,
    excerpt: String(snap.pageText || '').slice(0, 1200),
    elementCount: snap.elements?.length || 0,
  };
}

// Navigation & child-tab continuity listeners (survives redirects, SPAs, target="_blank")
export function registerNavigationListeners() {
  chrome.tabs.onCreated.addListener(async (tab) => {
    const state = await loadState();
    if (!state || state.status !== 'running') return;
    if (tab.openerTabId && (tab.openerTabId === state.activeTabId || state.childTabIds?.includes(tab.openerTabId))) {
      state.childTabIds = [...new Set([...(state.childTabIds || []), tab.id])];
      state.activeTabId = tab.id;
      await saveState(state);
    }
  });

  const handleNavComplete = async (details) => {
    if (details.frameId !== 0) return;
    const state = await loadState();
    if (!state || state.activeTabId !== details.tabId) return;
    if (['running', 'awaiting_approval', 'paused'].includes(state.status)) {
      await ensureMounted(details.tabId, { expand: true }).catch(() => {});
      if (state.status === 'running' && runningLoopTaskId !== state.taskId) {
        runLoop(state.taskId);
      }
    }
  };

  chrome.webNavigation?.onCompleted?.addListener(handleNavComplete);
  chrome.webNavigation?.onHistoryStateUpdated?.addListener(handleNavComplete);
}
