// Persistent, Service-Worker-resilient Multi-Task Agentic Orchestrator v2.1.
// Features:
// - Pro concurrent multi-tasking (up to 4 simultaneous tabs; Free: 1 active task)
// - Restricted page support (chrome://newtab, Chrome Web Store, PDFs -> web_search / navigate)
// - Adaptive Set-of-Marks (SoM) vision capture (<80ms badge paint + capture + clear)
// - Inline same-step CDP fallback (click, double_click, hover, drag, type, key)
// - Hard Anti-Loop Breaker (Strike 1 diagnostic -> Strike 2 local block + high-detail SoM -> 3-step circuit breaker)
// - Full OpenAI v2.1 tool suite (web_search, batch_actions, annotate, update_plan, extract_content, find_in_page, etc.)

import { fetchAccountStatus, requestAgentStep, requestWebSearch, updateRemoteProfile } from './api.js';
import {
  buildActionFingerprint,
  buildDiagnosticRecoveryHint,
  checkDuplicateBeforeExecute,
  evaluateCircuitBreaker,
  evaluateConcurrencyAllowance,
  isRestrictedUrl,
} from './anti-loop.js';
import { cdpClick, cdpDrag, cdpDrawStrokes, cdpHover, cdpPressKey, cdpTypeText } from './debugger-input.js';
import { getConversationThread, saveConversationThread } from './history.js';
import { evaluateActionSafety } from './safety.js';

const STORE_KEY = 'yogiV21TasksStore';
const CONTENT_FILES = [
  'i18n/ko.js',
  'i18n/en.js',
  'i18n/index.js',
  'ui/markdown.js',
  'content/pet-renderer.js',
  'content/observer.js',
  'content/som-overlay.js',
  'content/overlay-cursor.js',
  'content/executor.js',
  'content/voice-client.js',
  'content/companion-panel.js',
  'content/index.js',
];

const loopControllers = new Map(); // taskId -> AbortController
const runningLoops = new Set(); // taskId
let storeCache = null;
let storeMutex = Promise.resolve();
let cachedConcurrencyCap = { value: 1, plan: 'free', fetchedAt: 0 };

function serializeStore(fn) {
  const next = storeMutex.then(fn, fn);
  storeMutex = next.catch(() => {});
  return next;
}

async function ensureStoreLoaded() {
  if (storeCache) return storeCache;
  try {
    const res = await chrome.storage.session.get(STORE_KEY);
    const saved = res?.[STORE_KEY];
    if (saved && typeof saved === 'object' && saved.tasksById) {
      storeCache = saved;
      return storeCache;
    }
  } catch {}
  storeCache = { tasksById: {}, tabToTaskId: {} };
  return storeCache;
}

async function persistStore() {
  if (!storeCache) return;
  try {
    await chrome.storage.session.set({ [STORE_KEY]: storeCache });
  } catch {}
}

async function getTask(taskId) {
  const store = await ensureStoreLoaded();
  return store.tasksById[taskId] || null;
}

async function getTaskForTab(tabId) {
  const store = await ensureStoreLoaded();
  const id = store.tabToTaskId[String(tabId)];
  if (id && store.tasksById[id]) return store.tasksById[id];
  return Object.values(store.tasksById).find(
    (t) => t.activeTabId === tabId || t.childTabIds?.includes(tabId)
  ) || null;
}

async function mutateStore(mutator) {
  return serializeStore(async () => {
    const store = await ensureStoreLoaded();
    const result = await mutator(store);
    await persistStore();
    return result;
  });
}

async function broadcastTasks(focusTaskId = null) {
  const store = await ensureStoreLoaded();
  chrome.runtime.sendMessage({
    type: 'YOGI_TASKS_UPDATED',
    tasksById: store.tasksById,
    focusTaskId,
  }).catch(() => {});
}

async function getPrefs() {
  try {
    const [sync, local] = await Promise.all([
      chrome.storage.sync.get(['actionMode', 'locale', 'theme', 'voiceStyle', 'subtitlesEnabled', 'yogiCharacter']),
      chrome.storage.local.get(['yogiActiveCustomPet']),
    ]);
    const uiLang = chrome.i18n?.getUILanguage?.() || 'ko';
    return {
      mode: ['auto', 'ask', 'guide'].includes(sync?.actionMode) ? sync.actionMode : 'auto',
      locale: sync?.locale === 'en' || sync?.locale === 'ko' ? sync.locale : (/^en\b/i.test(uiLang) ? 'en' : 'ko'),
      theme: sync?.theme || 'system',
      voiceStyle: sync?.voiceStyle || 'gentle',
      subtitlesEnabled: sync?.subtitlesEnabled !== false,
      character: sync?.yogiCharacter || null,
      customPet: local?.yogiActiveCustomPet || null,
      isProOrMax: cachedConcurrencyCap.plan === 'pro' || cachedConcurrencyCap.plan === 'max',
    };
  } catch {
    return { mode: 'auto', locale: 'ko', theme: 'system', voiceStyle: 'gentle', subtitlesEnabled: true, character: null, customPet: null, isProOrMax: false };
  }
}

async function resolveAccountTierCap() {
  const now = Date.now();
  if (now - cachedConcurrencyCap.fetchedAt < 45_000) {
    return cachedConcurrencyCap;
  }
  try {
    const status = await fetchAccountStatus();
    if (status?.state === 'signed_in') {
      const fallback = status.plan === 'max' ? 6 : (status.plan === 'pro' ? 2 : 1);
      const cap = Number.isInteger(status.maxConcurrentTasks)
        ? status.maxConcurrentTasks
        : fallback;
      cachedConcurrencyCap = { value: cap, plan: status.plan || 'free', fetchedAt: now };
      return cachedConcurrencyCap;
    }
  } catch {}
  return cachedConcurrencyCap;
}

async function persistTaskToHistory(state, { syncRemote = true } = {}) {
  if (!state || !Array.isArray(state.messages) || state.messages.length === 0) return;
  const tab = state.activeTabId ? await chrome.tabs.get(state.activeTabId).catch(() => null) : null;
  const convId = state.conversationId || state.taskId;
  const lastAgent = [...state.messages].reverse().find((m) => m.role === 'agent')?.text || '';
  const firstUser = state.messages.find((m) => m.role === 'user')?.text || state.goal || '';
  await saveConversationThread({
    id: convId,
    title: state.conversationTitle || firstUser.slice(0, 80),
    tabUrl: tab?.url || state.tabUrl || '',
    tabTitle: tab?.title || state.tabTitle || '',
    status: state.status || 'done',
    summary: lastAgent || firstUser,
    messages: state.messages,
    plan: state.plan || null,
  }, { syncRemote }).catch(() => {});
}

export function invalidateAccountCapCache() {
  cachedConcurrencyCap.fetchedAt = 0;
}

export async function ensureMounted(tabId, { expand = false, startVoice = false, hidePanel = false } = {}) {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab || isRestrictedUrl(tab.url)) {
    return false;
  }
  try {
    const ping = await chrome.tabs.sendMessage(tabId, { type: 'YOGI_PING' }).catch(() => null);
    if (!ping?.mounted) {
      await chrome.scripting.executeScript({
        target: { tabId },
        files: CONTENT_FILES,
      });
    }
    const taskState = await getTaskForTab(tabId);
    const prefs = await getPrefs();
    await chrome.tabs.sendMessage(tabId, {
      type: 'YOGI_SYNC_UI',
      expand,
      hidePanel,
      startVoice,
      prefs,
      taskState,
    }).catch(() => {});
    return true;
  } catch {
    return false;
  }
}

async function pushStateToTab(state) {
  if (!state) return;
  await broadcastTasks(state.taskId);
  if (!state.activeTabId) return;
  const tab = await chrome.tabs.get(state.activeTabId).catch(() => null);
  if (!tab || isRestrictedUrl(tab.url)) return;
  const prefs = await getPrefs();
  await chrome.tabs.sendMessage(state.activeTabId, {
    type: 'YOGI_SYNC_UI',
    hidePanel: state.hideOnPagePanel !== false,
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

function bytesToBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

// Captures viewport JPEG with crisp temporary Set-of-Marks badges (<80ms flicker-free).
// Only captures if tabId is currently active in its window (so background Pro tabs never capture the wrong tab!).
async function captureSomViewportScreenshot(tabId, { lowDetail = true } = {}) {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (!tab || !tab.active || isRestrictedUrl(tab.url)) {
      return { screenshot: null, somActive: false };
    }
    const somRes = await chrome.tabs.sendMessage(tabId, { type: 'YOGI_SOM_SHOW' }).catch(() => null);
    try {
      let dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, {
        format: 'jpeg',
        quality: lowDetail ? 55 : 68,
      });
      if (
        lowDetail &&
        typeof dataUrl === 'string' &&
        typeof createImageBitmap === 'function' &&
        typeof OffscreenCanvas === 'function'
      ) {
        let bmp = null;
        try {
          const blob = await (await fetch(dataUrl)).blob();
          bmp = await createImageBitmap(blob);
          if (bmp.width > 1024) {
            const targetW = 1024;
            const targetH = Math.max(1, Math.round(bmp.height * (targetW / bmp.width)));
            const canvas = new OffscreenCanvas(targetW, targetH);
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.drawImage(bmp, 0, 0, targetW, targetH);
              const outBlob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.55 });
              const buf = new Uint8Array(await outBlob.arrayBuffer());
              dataUrl = `data:image/jpeg;base64,${bytesToBase64(buf)}`;
            }
          }
        } catch {
          // Graceful fallback to raw captureVisibleTab JPEG
        } finally {
          bmp?.close?.();
        }
      }
      if (typeof dataUrl === 'string' && dataUrl.length < 1_150_000) {
        return { screenshot: dataUrl, somActive: Boolean(somRes?.count > 0) };
      }
      return { screenshot: null, somActive: false };
    } finally {
      await chrome.tabs.sendMessage(tabId, { type: 'YOGI_SOM_HIDE' }).catch(() => {});
    }
  } catch {
    await chrome.tabs.sendMessage(tabId, { type: 'YOGI_SOM_HIDE' }).catch(() => {});
    return { screenshot: null, somActive: false };
  }
}

function waitForTabSettled(tabId, timeoutMs = 8000) {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      setTimeout(resolve, 120);
    };
    const onUpdated = (id, info) => {
      if (id === tabId && info.status === 'complete') finish();
    };
    const timer = setTimeout(finish, timeoutMs);
    chrome.tabs.onUpdated.addListener(onUpdated);
  });
}

async function executeActionOnTab(state, action, signal) {
  const tabId = state.activeTabId;
  const { tool, args = {} } = action;

  if (tool === 'wait') {
    const ms = Math.min(4000, Math.max(400, Number(args.ms) || 1000));
    await new Promise((r) => setTimeout(r, ms));
    return { outcome: 'changed', detail: `waited ${ms}ms` };
  }

  if (tool === 'web_search') {
    const res = await requestWebSearch({
      taskId: state.taskId,
      observationId: crypto.randomUUID(),
      goal: state.goal,
      query: args.query,
      locale: state.locale,
      signal,
    });
    const sourcesText = (res.sources || []).map((s) => `- ${s.title}: ${s.url}`).join('\n');
    const combined = [res.summary || '', sourcesText ? `\nSources:\n${sourcesText}` : ''].join('\n').trim();
    return {
      outcome: 'changed',
      detail: `web_search:${String(args.query || '').slice(0, 60)}`,
      extractedData: combined,
      webSources: res.sources || [],
      webSummary: res.summary || '',
    };
  }

  if (tool === 'navigate') {
    await chrome.tabs.update(tabId, { url: args.url });
    await waitForTabSettled(tabId);
    await ensureMounted(tabId, { hidePanel: state.hideOnPagePanel !== false }).catch(() => {});
    return { outcome: 'navigated', detail: args.url };
  }

  if (tool === 'go_back') {
    await chrome.tabs.goBack(tabId);
    await waitForTabSettled(tabId, 5000);
    await ensureMounted(tabId, { hidePanel: state.hideOnPagePanel !== false }).catch(() => {});
    return { outcome: 'navigated', detail: 'go_back' };
  }

  if (tool === 'open_tab') {
    const created = await chrome.tabs.create({ url: args.url, active: true, openerTabId: tabId });
    await mutateStore((store) => {
      const s = store.tasksById[state.taskId];
      if (!s) return;
      s.childTabIds = [...new Set([...(s.childTabIds || []), created.id])];
      s.activeTabId = created.id;
      store.tabToTaskId[String(created.id)] = s.taskId;
    });
    state.activeTabId = created.id;
    await waitForTabSettled(created.id);
    await ensureMounted(created.id, { hidePanel: state.hideOnPagePanel !== false }).catch(() => {});
    return { outcome: 'navigated', detail: `opened tab ${created.id}` };
  }

  if (tool === 'switch_tab') {
    const targetId = Number(args.tabId);
    await chrome.tabs.update(targetId, { active: true });
    await mutateStore((store) => {
      const s = store.tasksById[state.taskId];
      if (!s) return;
      s.activeTabId = targetId;
      store.tabToTaskId[String(targetId)] = s.taskId;
    });
    state.activeTabId = targetId;
    await ensureMounted(targetId, { hidePanel: state.hideOnPagePanel !== false }).catch(() => {});
    return { outcome: 'changed', detail: `switched to tab ${targetId}` };
  }

  if (tool === 'close_tab') {
    const targetId = Number(args.tabId) || tabId;
    await chrome.tabs.remove(targetId).catch(() => {});
    const [fallbackTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (fallbackTab?.id && targetId === state.activeTabId) {
      await mutateStore((store) => {
        const s = store.tasksById[state.taskId];
        if (!s) return;
        s.activeTabId = fallbackTab.id;
        store.tabToTaskId[String(fallbackTab.id)] = s.taskId;
      });
      state.activeTabId = fallbackTab.id;
    }
    return { outcome: 'changed', detail: `closed tab ${targetId}` };
  }

  if (tool === 'click_point') {
    const x = Number(args.x);
    const y = Number(args.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      return { outcome: 'error', detail: 'invalid_coordinates' };
    }
    await chrome.tabs.sendMessage(tabId, {
      type: 'YOGI_MOVE_CURSOR',
      x,
      y,
      label: args.reason || '',
      pulse: true,
    }).catch(() => {});
    await new Promise((r) => setTimeout(r, 120));
    const beforeTab = await chrome.tabs.get(tabId).catch(() => null);
    await cdpClick(tabId, x, y, { button: 'left', clickCount: 1 });
    await new Promise((r) => setTimeout(r, 120));
    const afterTab = await chrome.tabs.get(tabId).catch(() => null);
    if (beforeTab?.url && afterTab?.url && beforeTab.url !== afterTab.url) {
      await waitForTabSettled(tabId, 5000);
      await ensureMounted(tabId, { hidePanel: state.hideOnPagePanel !== false }).catch(() => {});
      return { outcome: 'navigated', detail: afterTab.url };
    }
    return { outcome: 'changed', detail: `click_point(${Math.round(x)},${Math.round(y)})` };
  }

  // Delegate DOM/cursor choreography to content executor (with inline same-step CDP fallback!)
  let navigatedDuringExec = false;
  const beforeTab = await chrome.tabs.get(tabId).catch(() => null);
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
    await ensureMounted(tabId, { hidePanel: state.hideOnPagePanel !== false }).catch(() => {});
    return { outcome: 'navigated', detail: 'navigation_during_action' };
  }

  // Inline Same-Step CDP Escalation (eliminates wasted LLM round-trips!)
  if (result?.needsCdp) {
    const cdpKind = result.cdpTool || tool;
    try {
      if (cdpKind === 'click' && result.point) {
        await cdpClick(tabId, result.point.x, result.point.y, { button: result.button || 'left', clickCount: 1 });
      } else if (cdpKind === 'double_click' && result.point) {
        await cdpClick(tabId, result.point.x, result.point.y, { button: 'left', clickCount: 2 });
      } else if (cdpKind === 'hover' && result.point) {
        await cdpHover(tabId, result.point.x, result.point.y);
      } else if (cdpKind === 'drag' && result.from && result.to) {
        await cdpDrag(tabId, result.from.x, result.from.y, result.to.x, result.to.y);
      } else if (cdpKind === 'draw_canvas' && Array.isArray(result.resolvedStrokes)) {
        const drawn = await cdpDrawStrokes(tabId, result.resolvedStrokes, {
          onPoint: async (x, y) => {
            await chrome.tabs.sendMessage(tabId, {
              type: 'YOGI_MOVE_CURSOR',
              x,
              y,
              label: result.reason || args.reason || '',
              pulse: false,
            }).catch(() => {});
          },
        });
        return {
          outcome: drawn.strokesDrawn > 0 ? 'changed' : 'no_change',
          detail: `cdp_draw_canvas(${drawn.strokesDrawn} strokes, ${drawn.pointsDrawn} pts)`,
        };
      } else if (cdpKind === 'type' && result.point) {
        const textToType = result.text ?? args.text ?? '';
        const clearFirst = result.clearFirst !== false && args.clearFirst !== false;
        const submit = Boolean(result.submit || args.submit);
        // Always verify inserted text BEFORE pressing Enter so SPA composers that clear on submit don't false-fail!
        await cdpTypeText(tabId, result.point.x, result.point.y, textToType, { clearFirst, submit: false });
        const verifyRes = await chrome.tabs.sendMessage(tabId, {
          type: 'YOGI_VERIFY_FIELD',
          ref: result.ref || args.ref || null,
          text: textToType,
          clearFirst,
        }).catch(() => null);
        if (!verifyRes?.verified) {
          return { outcome: 'no_change', detail: 'cdp_type_not_persisted' };
        }
        if (submit) {
          await cdpPressKey(tabId, 'Enter');
        }
      } else if (cdpKind === 'key') {
        await cdpPressKey(tabId, result.combo || args.combo || 'Enter');
      }
      await new Promise((r) => setTimeout(r, 120));
      const afterTab = await chrome.tabs.get(tabId).catch(() => null);
      if (beforeTab?.url && afterTab?.url && beforeTab.url !== afterTab.url) {
        await waitForTabSettled(tabId, 5000);
        await ensureMounted(tabId, { hidePanel: state.hideOnPagePanel !== false }).catch(() => {});
        return { outcome: 'navigated', detail: `cdp_${cdpKind}_navigated` };
      }
      if (Array.isArray(result.remainingSteps) && result.remainingSteps.length > 0) {
        const remRes = await executeActionOnTab(
          state,
          { tool: 'batch_actions', args: { ...args, steps: result.remainingSteps } },
          signal
        );
        if (remRes?.outcome === 'navigated' || remRes?.outcome === 'error') {
          return remRes;
        }
        return {
          outcome: remRes?.outcome || 'changed',
          detail: `cdp_${cdpKind}+${remRes?.detail || 'batch'}`,
        };
      }
      return { outcome: 'changed', detail: `cdp_${cdpKind}` };
    } catch (err) {
      return { outcome: 'error', detail: `cdp_failed:${err?.message || ''}` };
    }
  }

  return result || { outcome: 'no_change', detail: 'no_response' };
}

async function runLoop(taskId) {
  if (runningLoops.has(taskId)) return;
  runningLoops.add(taskId);
  const controller = new AbortController();
  loopControllers.set(taskId, controller);
  const signal = controller.signal;

  try {
    while (!signal.aborted) {
      let state = await getTask(taskId);
      if (!state || state.status !== 'running') break;

      if (state.stepsUsed >= state.maxSteps) {
        state = await mutateStore((store) => {
          const s = store.tasksById[taskId];
          if (!s) return null;
          s.status = 'done';
          s.updatedAt = Date.now();
          s.liveStatus = s.locale === 'en' ? 'Reached step limit' : '최대 단계 도달';
          s.messages.push({
            role: 'agent',
            text: s.locale === 'en'
              ? 'Reached the step limit for this task. Start a new request to continue from here.'
              : '이 작업의 최대 단계에 도달했어요. 이어서 하실 일이 있으면 새 요청으로 맡겨 주세요.',
          });
          return s;
        });
        await pushStateToTab(state);
        break;
      }

      const activeTab = await chrome.tabs.get(state.activeTabId).catch(() => null);
      if (!activeTab) {
        state = await mutateStore((store) => {
          const s = store.tasksById[taskId];
          if (!s) return null;
          s.status = 'paused';
          s.updatedAt = Date.now();
          s.error = s.locale === 'en' ? 'The tab for this task was closed.' : '작업하던 탭이 닫혔어요.';
          return s;
        });
        await pushStateToTab(state);
        break;
      }

      const restricted = isRestrictedUrl(activeTab.url);

      state = await mutateStore((store) => {
        const s = store.tasksById[taskId];
        if (!s) return null;
        s.tabTitle = String(activeTab.title || '').slice(0, 60) || s.tabTitle;
        s.updatedAt = Date.now();
        s.liveStatus = restricted
          ? (s.locale === 'en' ? 'Planning next step...' : '어디서 찾을지 계획하는 중...')
          : (s.locale === 'en' ? 'Looking at the page...' : '화면을 살펴보는 중...');
        return s;
      });
      await pushStateToTab(state);

      let snapshot = null;
      let screenshot = null;
      let somActive = false;
      let screenshotDetail = 'low';

      if (restricted) {
        snapshot = {
          url: activeTab.url || 'chrome://newtab/',
          title: activeTab.title || 'New Tab',
          viewport: null,
          scroll: null,
          activeModal: null,
          hasCanvas: false,
          pageText: '',
          elements: [],
        };
      } else {
        snapshot = await chrome.tabs.sendMessage(state.activeTabId, {
          type: 'YOGI_OBSERVE_PAGE',
        }).catch(() => null);

        if (!snapshot) {
          const mounted = await ensureMounted(state.activeTabId, { hidePanel: state.hideOnPagePanel !== false });
          if (mounted) {
            snapshot = await chrome.tabs.sendMessage(state.activeTabId, {
              type: 'YOGI_OBSERVE_PAGE',
            }).catch(() => null);
          }
        }

        if (!snapshot) {
          await new Promise((r) => setTimeout(r, 400));
          continue;
        }

        // Adaptive Set-of-Marks Vision Grounding:
        // Step 1, after every URL navigation/tab switch, modal/canvas/sparse UI, or recovery step!
        const recoveryHintCheck = buildDiagnosticRecoveryHint(state.stepHistory, state.locale);
        const isFirstStep = state.stepsUsed === 0;
        const urlChanged = state.lastScreenshotUrl !== snapshot.url;
        const needsHighDetail = Boolean(
          state.forceHighDetailSom ||
          state.pendingLoopWarning ||
          recoveryHintCheck ||
          snapshot.hasCanvas ||
          (snapshot.elements?.length || 0) < 4
        );
        screenshotDetail = needsHighDetail ? 'high' : 'low';
        const shouldCaptureSom = isFirstStep || urlChanged || needsHighDetail || Boolean(snapshot.activeModal);

        if (shouldCaptureSom) {
          const cap = await captureSomViewportScreenshot(state.activeTabId, { lowDetail: !needsHighDetail });
          screenshot = cap.screenshot;
          somActive = cap.somActive;
          if (screenshot) {
            await mutateStore((store) => {
              const s = store.tasksById[taskId];
              if (!s) return;
              s.lastScreenshotUrl = snapshot.url;
              s.forceHighDetailSom = false;
            });
          }
        }
      }

      const recoveryHint = buildDiagnosticRecoveryHint(state.stepHistory, state.locale);
      const openTabs = await listOpenTabs(state.activeTabId);
      const currentPrefs = await getPrefs();
      const conversationHistory = (state.messages || [])
        .slice(-10)
        .filter((m) => m && typeof m.text === 'string' && m.text.trim())
        .map((m) => ({ role: m.role === 'user' ? 'user' : 'agent', text: String(m.text).slice(0, 750) }));

      const observation = {
        goal: state.goal,
        locale: state.locale,
        mode: state.mode,
        url: snapshot.url,
        title: snapshot.title,
        isRestrictedPage: restricted,
        somActive,
        hasCanvas: Boolean(snapshot.hasCanvas),
        screenshotDetail,
        viewport: snapshot.viewport || null,
        scroll: snapshot.scroll,
        activeModal: snapshot.activeModal,
        pageText: snapshot.pageText,
        elements: snapshot.elements,
        openTabs,
        plan: state.plan || null,
        extractedData: state.lastExtractedData || null,
        stepHistory: state.stepHistory.slice(-12),
        userAnswers: state.userAnswers.slice(-6),
        ...(conversationHistory.length ? { conversationHistory } : {}),
        ...(currentPrefs.character ? {
          character: {
            name: currentPrefs.character.name || '',
            persona: currentPrefs.character.persona || 'warm_polite',
            customBio: currentPrefs.character.customBio || '',
          },
        } : {}),
        recoveryHint,
        loopWarning: state.pendingLoopWarning || null,
      };

      const stepResp = await requestAgentStep({
        taskId: state.taskId,
        observationId: crypto.randomUUID(),
        observation,
        screenshot,
        signal,
      });

      state = await getTask(taskId);
      if (!state || state.status !== 'running') break;

      if (stepResp.maxSteps || stepResp.maxConcurrentTasks) {
        await mutateStore((store) => {
          const s = store.tasksById[taskId];
          if (!s) return;
          if (stepResp.maxSteps) s.maxSteps = stepResp.maxSteps;
          s.pendingLoopWarning = null;
        });
        if (stepResp.maxConcurrentTasks) {
          cachedConcurrencyCap = {
            value: stepResp.maxConcurrentTasks,
            plan: stepResp.plan || cachedConcurrencyCap.plan,
            fetchedAt: Date.now(),
          };
        }
      }

      let action = stepResp.action;

      if (Array.isArray(action?.planStepUpdate?.steps) && action.planStepUpdate.steps.length > 0) {
        state = await mutateStore((store) => {
          const s = store.tasksById[taskId];
          if (!s) return null;
          s.plan = action.planStepUpdate.steps.slice(0, 6).map((st) => ({
            title: String(st.title || '').slice(0, 60),
            status: ['pending', 'active', 'done'].includes(st.status) ? st.status : 'pending',
          }));
          s.updatedAt = Date.now();
          return s;
        });
        if (!state || state.status !== 'running') break;
      }

      // Grok Bot live plan update (does not trigger anti-loop or require DOM mutation)
      if (action.tool === 'update_plan' && Array.isArray(action.args?.steps)) {
        state = await mutateStore((store) => {
          const s = store.tasksById[taskId];
          if (!s) return null;
          s.plan = action.args.steps.slice(0, 6).map((st) => ({
            title: String(st.title || '').slice(0, 60),
            status: ['pending', 'active', 'done'].includes(st.status) ? st.status : 'pending',
          }));
          if (action.args.reason) s.liveStatus = action.args.reason;
          s.updatedAt = Date.now();
          return s;
        });
        await pushStateToTab(state);
        await new Promise((r) => setTimeout(r, 120));
        continue;
      }

      // Hard Anti-Loop Breaker (Strike 2): block identical duplicate failing call locally!
      const dupCheck = checkDuplicateBeforeExecute(state.stepHistory, snapshot.url, action, state.locale);
      if (dupCheck.blocked) {
        state = await mutateStore((store) => {
          const s = store.tasksById[taskId];
          if (!s) return null;
          s.forceHighDetailSom = true;
          s.pendingLoopWarning = dupCheck.loopWarning;
          s.stepHistory.push({
            step: s.stepsUsed,
            url: snapshot.url,
            tool: action.tool,
            ref: action.args?.ref || null,
            fingerprint: dupCheck.fingerprint,
            outcome: 'blocked_loop',
            detail: 'duplicate_blocked_locally',
          });
          s.updatedAt = Date.now();
          return s;
        });

        const breaker = evaluateCircuitBreaker(state.stepHistory, snapshot.url, state.locale);
        if (breaker.circuitOpen) {
          state = await mutateStore((store) => {
            const s = store.tasksById[taskId];
            if (!s) return null;
            s.status = 'awaiting_approval';
            s.pendingApproval = {
              kind: 'handoff',
              question: breaker.pauseQuestion,
              options: null,
              pendingAction: null,
            };
            s.liveStatus = s.locale === 'en' ? 'Needs your hint' : '도움이 필요해요';
            s.updatedAt = Date.now();
            return s;
          });
          await pushStateToTab(state);
          break;
        }
        await pushStateToTab(state);
        continue;
      }

      // Hard client-side safety & approval check (checks every sub-step of batch_actions too!)
      const safety = evaluateActionSafety(action, observation, state.mode, state.locale);
      if (safety.rewrittenAction) action = safety.rewrittenAction;

      if (!safety.allowed) {
        state = await mutateStore((store) => {
          const s = store.tasksById[taskId];
          if (!s) return null;
          s.status = 'awaiting_approval';
          s.pendingApproval = {
            kind: safety.kind || 'approval',
            question: safety.question,
            options: null,
            pendingAction: action,
          };
          s.liveStatus = s.locale === 'en' ? 'Needs your OK' : '확인이 필요해요';
          s.updatedAt = Date.now();
          return s;
        });
        await pushStateToTab(state);
        break;
      }

      if (action.tool === 'ask_user') {
        state = await mutateStore((store) => {
          const s = store.tasksById[taskId];
          if (!s) return null;
          s.status = 'awaiting_approval';
          s.pendingApproval = {
            kind: action.args.kind || 'choice',
            question: action.args.question,
            options: Array.isArray(action.args.options) ? action.args.options : null,
            pendingAction: null,
          };
          s.liveStatus = s.locale === 'en' ? 'Needs your OK' : '확인이 필요해요';
          s.updatedAt = Date.now();
          return s;
        });
        await persistTaskToHistory(state, { syncRemote: false });
        await pushStateToTab(state);
        break;
      }

      if (action.tool === 'finish') {
        const evidence = String(action.args.evidence || '').trim();
        if (!evidence && state.stepsUsed < 2 && !state.lastExtractedData) {
          await mutateStore((store) => {
            const s = store.tasksById[taskId];
            if (!s) return;
            s.stepHistory.push({
              tool: 'finish',
              url: snapshot.url,
              outcome: 'no_change',
              detail: 'Finish rejected: missing concrete evidence from observation or web_search.',
            });
          });
          continue;
        }
        state = await mutateStore((store) => {
          const s = store.tasksById[taskId];
          if (!s) return null;
          s.status = 'done';
          s.updatedAt = Date.now();
          s.liveStatus = s.locale === 'en' ? 'Done' : '완료';
          if (Array.isArray(s.plan)) {
            s.plan = s.plan.map((st) => ({ ...st, status: 'done' }));
          }
          s.messages.push({
            role: 'agent',
            text: action.args.summary || (s.locale === 'en' ? 'Done!' : '완료했어요!'),
            ts: Date.now(),
            ...(s.lastWebSources?.length ? { sources: s.lastWebSources } : {}),
          });
          return s;
        });
        await persistTaskToHistory(state, { syncRemote: true });
        updateRemoteProfile({ incrementCompleted: true }).catch(() => {});
        await pushStateToTab(state);
        break;
      }

      // Execute verified action on tab
      state = await mutateStore((store) => {
        const s = store.tasksById[taskId];
        if (!s) return null;
        s.liveStatus = action.tool === 'web_search'
          ? (action.args.reason || (s.locale === 'en' ? 'Searching the web...' : '웹에서 찾는 중...'))
          : (action.args.reason || action.args.caption || action.args.note || (s.locale === 'en' ? 'Working...' : '작업 중...'));
        s.updatedAt = Date.now();
        return s;
      });
      await pushStateToTab(state);

      const execRes = await executeActionOnTab(state, action, signal);
      state = await getTask(taskId);
      if (!state || state.status !== 'running') break;

      const targetEl = action.args?.ref ? snapshot.elements?.find((e) => e.ref === action.args.ref) : null;
      const fp = buildActionFingerprint(snapshot.url, action);

      state = await mutateStore((store) => {
        const s = store.tasksById[taskId];
        if (!s) return null;
        s.stepsUsed += 1;
        s.updatedAt = Date.now();
        if (execRes.extractedData) {
          s.lastExtractedData = String(execRes.extractedData).slice(0, 5800);
        }
        if (execRes.webSources) {
          s.lastWebSources = execRes.webSources;
        }
        if (execRes.outcome === 'no_change' || execRes.outcome === 'error') {
          s.forceHighDetailSom = true;
        }
        s.stepHistory.push({
          step: s.stepsUsed,
          url: snapshot.url,
          tool: action.tool,
          ref: action.args?.ref || null,
          refLabel: targetEl?.label || null,
          fingerprint: fp,
          reason: action.args?.reason || action.args?.caption || action.args?.note || '',
          outcome: execRes.outcome || 'changed',
          detail: execRes.detail || '',
        });
        return s;
      });

      // Global 3-step no-progress circuit breaker
      const breaker = evaluateCircuitBreaker(state.stepHistory, snapshot.url, state.locale);
      if (breaker.circuitOpen) {
        state = await mutateStore((store) => {
          const s = store.tasksById[taskId];
          if (!s) return null;
          s.status = 'awaiting_approval';
          s.pendingApproval = {
            kind: 'handoff',
            question: breaker.pauseQuestion,
            options: null,
            pendingAction: null,
          };
          s.liveStatus = s.locale === 'en' ? 'Needs your hint' : '도움이 필요해요';
          s.updatedAt = Date.now();
          return s;
        });
        await pushStateToTab(state);
        break;
      }

      // Guide mode finishes cleanly after pointing/annotating
      if ((action.tool === 'highlight' || action.tool === 'annotate') && state.mode === 'guide') {
        state = await mutateStore((store) => {
          const s = store.tasksById[taskId];
          if (!s) return null;
          s.status = 'done';
          s.liveStatus = s.locale === 'en' ? 'Done' : '안내 완료';
          s.messages.push({ role: 'agent', text: action.args.caption || action.args.note || s.liveStatus });
          s.updatedAt = Date.now();
          return s;
        });
        await pushStateToTab(state);
        break;
      }

      await pushStateToTab(state);
      if (execRes.outcome !== 'navigated') {
        await new Promise((r) => setTimeout(r, 80));
      }
    }
  } catch (err) {
    if (!signal.aborted) {
      const state = await mutateStore((store) => {
        const s = store.tasksById[taskId];
        if (!s) return null;
        s.status = 'error';
        s.liveStatus = s.locale === 'en' ? 'Paused' : '멈춤';
        s.error = err?.message || (s.locale === 'en' ? 'Something went wrong. Please try again.' : '작업 중 문제가 생겼어요. 다시 시도해 주세요.');
        s.updatedAt = Date.now();
        return s;
      });
      await pushStateToTab(state);
    }
  } finally {
    runningLoops.delete(taskId);
    if (loopControllers.get(taskId) === controller) {
      loopControllers.delete(taskId);
    }
  }
}

export async function startTask({ tabId, goal, hideOnPagePanel = true }) {
  const cleanGoal = String(goal || '').trim();
  if (!cleanGoal) throw new Error('요청 내용을 입력해 주세요.');

  const prefs = await getPrefs();
  const tierCap = await resolveAccountTierCap();
  const store = await ensureStoreLoaded();

  const concurrency = evaluateConcurrencyAllowance({
    tasksById: store.tasksById,
    maxConcurrentTasks: tierCap.value,
    targetTabId: tabId,
  });

  if (!concurrency.allowed) {
    const isKo = prefs.locale !== 'en';
    const msg = tierCap.plan === 'free'
      ? (isKo
        ? '현재 진행 중인 작업을 마친 뒤 실행하거나 Pro(2탭)·Max(6탭)로 업그레이드하면 여러 탭에서 동시에 돌릴 수 있어요.'
        : 'Finish the current task first, or upgrade to Pro (2 tabs) or Max (6 tabs) to run multiple tasks simultaneously.')
      : (isKo
        ? `동시에 최대 ${tierCap.value}개 작업까지 실행할 수 있어요. 다른 작업이 끝난 뒤 이어서 실행해 주세요.`
        : `Up to ${tierCap.value} tasks can run simultaneously. Wait for one to finish first.`);
    throw Object.assign(new Error(msg), { code: 'concurrency_limit' });
  }

  // Stop any existing task bound to this same tab cleanly
  const prevOnTab = await getTaskForTab(tabId);
  if (prevOnTab) {
    loopControllers.get(prevOnTab.taskId)?.abort();
  }
  const priorMessages = prevOnTab ? (prevOnTab.messages || []).slice(-16) : [];
  const tabInfo = await chrome.tabs.get(tabId).catch(() => null);

  const taskId = crypto.randomUUID();
  const conversationId = prevOnTab?.conversationId || taskId;
  const state = {
    taskId,
    conversationId,
    conversationTitle: prevOnTab?.conversationTitle || cleanGoal.slice(0, 80),
    goal: cleanGoal,
    status: 'running',
    activeTabId: tabId,
    tabUrl: String(tabInfo?.url || '').slice(0, 500),
    tabTitle: String(tabInfo?.title || cleanGoal).slice(0, 60),
    childTabIds: [],
    hideOnPagePanel,
    mode: prefs.mode,
    locale: prefs.locale,
    liveStatus: prefs.locale === 'en' ? 'Looking at the page...' : '화면을 살펴보는 중...',
    stepsUsed: 0,
    maxSteps: tierCap.plan === 'max' ? 512 : (tierCap.plan === 'pro' ? 256 : 30),
    plan: null,
    lastScreenshotUrl: null,
    lastExtractedData: null,
    lastWebSources: null,
    forceHighDetailSom: false,
    pendingLoopWarning: null,
    stepHistory: [],
    userAnswers: [],
    pendingApproval: null,
    error: null,
    updatedAt: Date.now(),
    messages: [...priorMessages, { role: 'user', text: cleanGoal, ts: Date.now() }],
  };

  await mutateStore((st) => {
    if (prevOnTab) delete st.tasksById[prevOnTab.taskId];
    st.tasksById[taskId] = state;
    st.tabToTaskId[String(tabId)] = taskId;
  });

  await persistTaskToHistory(state, { syncRemote: false });
  await pushStateToTab(state);
  runLoop(taskId);
  return state;
}

export async function reopenConversation({ conversationId, tabId } = {}) {
  const thread = await getConversationThread(conversationId);
  if (!thread) throw new Error('저장된 대화를 찾지 못했어요.');
  const targetTabId = tabId || (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id;
  if (!targetTabId) throw new Error('활성 탭을 찾지 못했어요.');

  const prefs = await getPrefs();
  const prevOnTab = await getTaskForTab(targetTabId);
  if (prevOnTab) loopControllers.get(prevOnTab.taskId)?.abort();

  const tabInfo = await chrome.tabs.get(targetTabId).catch(() => null);
  const taskId = crypto.randomUUID();
  const state = {
    taskId,
    conversationId: thread.id,
    conversationTitle: thread.title,
    goal: thread.title,
    status: 'done',
    activeTabId: targetTabId,
    tabUrl: String(tabInfo?.url || thread.tabUrl || '').slice(0, 500),
    tabTitle: String(tabInfo?.title || thread.tabTitle || thread.title).slice(0, 60),
    childTabIds: [],
    hideOnPagePanel: true,
    mode: prefs.mode,
    locale: prefs.locale,
    liveStatus: prefs.locale === 'en' ? 'Loaded conversation' : '이전 대화 불러옴',
    stepsUsed: 0,
    maxSteps: cachedConcurrencyCap.plan === 'max' ? 512 : (cachedConcurrencyCap.plan === 'pro' ? 256 : 30),
    plan: thread.plan || null,
    lastScreenshotUrl: null,
    lastExtractedData: null,
    lastWebSources: null,
    forceHighDetailSom: false,
    pendingLoopWarning: null,
    stepHistory: [],
    userAnswers: [],
    pendingApproval: null,
    error: null,
    updatedAt: Date.now(),
    messages: thread.messages || [],
  };

  await mutateStore((st) => {
    if (prevOnTab) delete st.tasksById[prevOnTab.taskId];
    st.tasksById[taskId] = state;
    st.tabToTaskId[String(targetTabId)] = taskId;
  });

  await pushStateToTab(state);
  return state;
}

async function resolveTargetTaskId(taskId, tabId) {
  if (taskId) return taskId;
  if (tabId) {
    const t = await getTaskForTab(tabId);
    if (t) return t.taskId;
  }
  const store = await ensureStoreLoaded();
  const running = Object.values(store.tasksById).find((t) => t.status === 'running' || t.status === 'awaiting_approval');
  if (running) return running.taskId;
  const latest = Object.values(store.tasksById).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0];
  return latest?.taskId || null;
}

export async function pauseTask({ taskId, tabId, reason = 'user' } = {}) {
  const id = await resolveTargetTaskId(taskId, tabId);
  if (!id) return null;
  loopControllers.get(id)?.abort();
  const state = await mutateStore((store) => {
    const s = store.tasksById[id];
    if (!s || !['running', 'awaiting_approval'].includes(s.status)) return s || null;
    s.status = 'paused';
    s.pendingApproval = null;
    s.liveStatus = s.locale === 'en' ? 'Paused' : '잠시 멈춤';
    s.pauseReason = reason;
    s.updatedAt = Date.now();
    return s;
  });
  await pushStateToTab(state);
  return state;
}

export async function resumeTask({ taskId, tabId } = {}) {
  const id = await resolveTargetTaskId(taskId, tabId);
  if (!id) return null;
  const state = await mutateStore((store) => {
    const s = store.tasksById[id];
    if (!s || !['paused', 'error'].includes(s.status)) return s || null;
    s.status = 'running';
    s.error = null;
    s.pendingApproval = null;
    s.liveStatus = s.locale === 'en' ? 'Looking at the page...' : '화면을 살펴보는 중...';
    s.updatedAt = Date.now();
    return s;
  });
  if (state?.status === 'running') {
    await pushStateToTab(state);
    runLoop(id);
  }
  return state;
}

export async function stopTask({ taskId, tabId } = {}) {
  const id = await resolveTargetTaskId(taskId, tabId);
  if (!id) return null;
  loopControllers.get(id)?.abort();
  const state = await mutateStore((store) => {
    const s = store.tasksById[id];
    if (!s) return null;
    s.status = 'idle';
    s.pendingApproval = null;
    s.error = null;
    s.liveStatus = '';
    s.updatedAt = Date.now();
    return s;
  });
  await pushStateToTab(state);
  return state;
}

export async function clearConversation({ taskId, tabId } = {}) {
  const id = await resolveTargetTaskId(taskId, tabId);
  let clearedTabId = tabId;
  if (id) {
    loopControllers.get(id)?.abort();
    await mutateStore((store) => {
      const s = store.tasksById[id];
      if (s) {
        clearedTabId = clearedTabId || s.activeTabId;
        delete store.tasksById[id];
      }
      for (const [k, v] of Object.entries(store.tabToTaskId)) {
        if (v === id) delete store.tabToTaskId[k];
      }
    });
  }
  await broadcastTasks(null);
  if (clearedTabId) {
    const prefs = await getPrefs();
    await chrome.tabs.sendMessage(clearedTabId, { type: 'YOGI_CLEAR_ANNOTATIONS' }).catch(() => {});
    await chrome.tabs.sendMessage(clearedTabId, { type: 'YOGI_SYNC_UI', prefs, taskState: null }).catch(() => {});
  }
}

export async function resolveApproval({ taskId, tabId, decision, option } = {}) {
  const id = await resolveTargetTaskId(taskId, tabId);
  if (!id) return null;
  let pending = null;
  let state = await mutateStore((store) => {
    const s = store.tasksById[id];
    if (!s || s.status !== 'awaiting_approval' || !s.pendingApproval) return null;
    pending = s.pendingApproval;
    s.pendingApproval = null;
    s.updatedAt = Date.now();
    if (decision === 'decline') {
      s.status = 'paused';
      s.liveStatus = s.locale === 'en' ? 'Paused' : '잠시 멈춤';
      s.userAnswers.push({ question: pending.question, answer: 'User declined / took over manually' });
    } else {
      s.status = 'running';
    }
    return s;
  });

  if (!state) return null;
  if (decision === 'decline') {
    await pushStateToTab(state);
    return state;
  }

  if (pending.pendingAction && decision === 'approve') {
    await pushStateToTab(state);
    const execRes = await executeActionOnTab(state, pending.pendingAction, new AbortController().signal);
    await mutateStore((store) => {
      const s = store.tasksById[id];
      if (!s) return;
      s.stepsUsed += 1;
      s.stepHistory.push({
        step: s.stepsUsed,
        tool: pending.pendingAction.tool,
        reason: pending.pendingAction.args?.reason || '',
        outcome: execRes.outcome || 'changed',
        detail: 'user_approved: ' + (execRes.detail || ''),
      });
    });
  } else {
    const cleanReply = typeof option === 'string' ? option.trim() : '';
    const answerText = cleanReply || (decision === 'approve' ? 'Completed / approved by user' : String(decision));
    state = await mutateStore((store) => {
      const s = store.tasksById[id];
      if (!s) return null;
      s.userAnswers.push({
        question: pending.question,
        answer: answerText,
      });
      if (cleanReply) {
        s.messages.push({ role: 'user', text: cleanReply, ts: Date.now() });
      }
      s.liveStatus = s.locale === 'en' ? 'Continuing with your reply...' : '답변을 반영해 이어서 진행하는 중...';
      s.updatedAt = Date.now();
      return s;
    });
    await persistTaskToHistory(state, { syncRemote: false });
    await pushStateToTab(state);
  }

  runLoop(id);
  return getTask(id);
}

export async function getActiveTaskState(tabId) {
  if (tabId) return getTaskForTab(tabId);
  const store = await ensureStoreLoaded();
  return Object.values(store.tasksById).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0] || null;
}

export async function getAllTasks() {
  const store = await ensureStoreLoaded();
  return store.tasksById;
}

export async function readCurrentPageSummary(tabId) {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab || isRestrictedUrl(tab.url)) {
    return {
      title: tab?.title || 'Chrome page',
      url: tab?.url || '',
      excerpt: 'Internal Chrome or restricted page. Use web_search or navigate to open a website.',
      elementCount: 0,
    };
  }
  await ensureMounted(tabId, { hidePanel: true }).catch(() => {});
  const snap = await chrome.tabs.sendMessage(tabId, { type: 'YOGI_OBSERVE_PAGE' }).catch(() => null);
  if (!snap) return { error: 'Could not read current tab.' };
  return {
    title: snap.title,
    url: snap.url,
    excerpt: String(snap.pageText || '').slice(0, 1400),
    elementCount: snap.elements?.length || 0,
  };
}

export function registerNavigationListeners() {
  chrome.tabs.onCreated.addListener(async (tab) => {
    if (!tab.openerTabId) return;
    const store = await ensureStoreLoaded();
    const matching = Object.values(store.tasksById).find(
      (s) => s.status === 'running' && (s.activeTabId === tab.openerTabId || s.childTabIds?.includes(tab.openerTabId))
    );
    if (!matching) return;
    await mutateStore((st) => {
      const s = st.tasksById[matching.taskId];
      if (!s) return;
      s.childTabIds = [...new Set([...(s.childTabIds || []), tab.id])];
      s.activeTabId = tab.id;
      st.tabToTaskId[String(tab.id)] = s.taskId;
      s.updatedAt = Date.now();
    });
    await broadcastTasks(matching.taskId);
  });

  const handleNavComplete = async (details) => {
    if (details.frameId !== 0) return;
    const task = await getTaskForTab(details.tabId);
    if (!task || task.activeTabId !== details.tabId) return;
    if (['running', 'awaiting_approval', 'paused'].includes(task.status)) {
      await ensureMounted(details.tabId, { hidePanel: task.hideOnPagePanel !== false }).catch(() => {});
      if (task.status === 'running' && !runningLoops.has(task.taskId)) {
        runLoop(task.taskId);
      }
    }
  };

  chrome.webNavigation?.onCompleted?.addListener(handleNavComplete);
  chrome.webNavigation?.onHistoryStateUpdated?.addListener(handleNavComplete);
}
