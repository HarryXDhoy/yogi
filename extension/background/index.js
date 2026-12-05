// Yogi v2.1 MV3 Service Worker Entrypoint
// - Chrome Side Panel opens directly on toolbar click / Alt+Shift+Y across ALL tabs (zero gallery errors!)
// - Dynamic persistent registration of Always-On Corner Launcher on normal websites
// - Multi-task Pro concurrency message routing + OpenAI Realtime Voice bridge
import { fetchAccountStatus, requestCheckout, requestRealtimeSession } from './api.js';
import { signInWithGoogle, signOut } from './auth.js';
import {
  clearConversation,
  ensureMounted,
  getActiveTaskState,
  getAllTasks,
  invalidateAccountCapCache,
  pauseTask,
  readCurrentPageSummary,
  registerNavigationListeners,
  resolveApproval,
  resumeTask,
  startTask,
  stopTask,
} from './orchestrator.js';

const OFFSCREEN_URL = 'offscreen/voice.html';
const CORNER_SCRIPT_ID = 'yogi-corner-launcher';
let voiceActiveTabId = null;

registerNavigationListeners();

// Open Chrome Side Panel cleanly on toolbar click / Alt+Shift+Y across EVERY tab (including New Tab & Web Store)
function configureSidePanelBehavior() {
  chrome.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: true }).catch(() => {});
}

// Dynamically register/unregister the unobtrusive corner Yogi launcher on http(s):// pages
async function syncCornerLauncherRegistration() {
  if (!chrome.scripting?.registerContentScripts) return;
  try {
    const hasOriginPerm = await chrome.permissions.contains({ origins: ['https://*/*', 'http://*/*'] });
    const syncPrefs = await chrome.storage.sync.get(['cornerLauncherEnabled']);
    const enabled = hasOriginPerm && syncPrefs?.cornerLauncherEnabled !== false;

    const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [CORNER_SCRIPT_ID] }).catch(() => []);
    if (enabled && existing.length === 0) {
      await chrome.scripting.registerContentScripts([
        {
          id: CORNER_SCRIPT_ID,
          js: ['content/corner-launcher.js'],
          matches: ['https://*/*', 'http://*/*'],
          excludeMatches: ['https://chromewebstore.google.com/*', 'https://chrome.google.com/webstore*'],
          runAt: 'document_idle',
          persistAcrossSessions: true,
        },
      ]);
    } else if (!enabled && existing.length > 0) {
      await chrome.scripting.unregisterContentScripts({ ids: [CORNER_SCRIPT_ID] });
    }
  } catch {
    // Host permissions not yet granted or restricted context
  }
}

configureSidePanelBehavior();
syncCornerLauncherRegistration();

chrome.runtime.onStartup?.addListener(() => {
  configureSidePanelBehavior();
  syncCornerLauncherRegistration();
});

// Rule #1: Installing Yogi ALWAYS opens the interactive Welcome Tour (never Settings).
chrome.runtime.onInstalled.addListener((details) => {
  configureSidePanelBehavior();
  syncCornerLauncherRegistration();
  if (details.reason === 'install') {
    chrome.tabs.create({ url: chrome.runtime.getURL('welcome.html') });
  }
});

chrome.permissions?.onAdded?.addListener(() => syncCornerLauncherRegistration());
chrome.permissions?.onRemoved?.addListener(() => syncCornerLauncherRegistration());

// Keyboard shortcut for Gemini-Live-style voice toggle (Alt+Shift+V)
chrome.commands?.onCommand?.addListener(async (command) => {
  if (command !== 'toggle-voice') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (chrome.sidePanel?.open && tab?.windowId) {
    await chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
  }
  if (tab?.id) {
    await ensureMounted(tab.id, { expand: false, hidePanel: true, startVoice: true }).catch(() => {});
  }
});

async function ensureOffscreenVoiceDoc() {
  const existing = await chrome.runtime.getContexts?.({
    contextTypes: ['OFFSCREEN_DOCUMENT'],
    documentUrls: [chrome.runtime.getURL(OFFSCREEN_URL)],
  }).catch(() => []);
  if (existing && existing.length > 0) return;

  await chrome.offscreen.createDocument({
    url: OFFSCREEN_URL,
    reasons: ['USER_MEDIA', 'WEB_RTC'],
    justification: 'Real-time low-latency WebRTC voice conversation with OpenAI Realtime API.',
  });
}

async function closeOffscreenVoiceDoc() {
  voiceActiveTabId = null;
  await chrome.offscreen.closeDocument().catch(() => {});
}

async function notifyVoiceListeners(payload) {
  chrome.runtime.sendMessage({ type: 'YOGI_VOICE_EVENT', ...payload }).catch(() => {});
  if (!voiceActiveTabId) return;
  await chrome.tabs.sendMessage(voiceActiveTabId, { type: 'YOGI_VOICE_EVENT', ...payload }).catch(() => {});
}

chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabId === voiceActiveTabId) {
    closeOffscreenVoiceDoc();
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg.type !== 'string') return false;

  (async () => {
    const senderTabId = msg.tabId || sender?.tab?.id;

    switch (msg.type) {
      case 'YOGI_GET_STATUS':
        return { ok: true, data: await fetchAccountStatus() };

      case 'YOGI_SIGN_IN': {
        await signInWithGoogle();
        invalidateAccountCapCache();
        return { ok: true, data: await fetchAccountStatus() };
      }

      case 'YOGI_SIGN_OUT':
        await signOut();
        invalidateAccountCapCache();
        await closeOffscreenVoiceDoc();
        return { ok: true };

      case 'YOGI_START_CHECKOUT':
        return {
          ok: true,
          data: await requestCheckout({
            tier: msg.tier,
            months: msg.months,
            expectedPriceKrw: msg.expectedPriceKrw,
            expectedBudgetKrw: msg.expectedBudgetKrw,
          }),
        };

      case 'YOGI_SYNC_CORNER_LAUNCHER':
        await syncCornerLauncherRegistration();
        return { ok: true };

      case 'YOGI_OPEN_FROM_CORNER': {
        const winId = sender?.tab?.windowId;
        if (chrome.sidePanel?.open && winId) {
          await chrome.sidePanel.open({ windowId: winId }).catch(async () => {
            if (senderTabId) await ensureMounted(senderTabId, { expand: true, hidePanel: false });
          });
          return { ok: true };
        }
        if (senderTabId) {
          await ensureMounted(senderTabId, { expand: true, hidePanel: false });
        }
        return { ok: true };
      }

      case 'YOGI_MOUNT_TAB':
        if (!senderTabId) throw new Error('활성 탭을 찾지 못했어요.');
        await ensureMounted(senderTabId, { expand: msg.expand !== false, hidePanel: Boolean(msg.hidePanel), startVoice: Boolean(msg.startVoice) });
        return { ok: true };

      case 'YOGI_OPEN_SETTINGS':
        chrome.runtime.openOptionsPage();
        return { ok: true };

      case 'YOGI_START_TASK': {
        const targetTabId = senderTabId || (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id;
        if (!targetTabId) throw new Error('활성 탭을 찾지 못했어요.');
        const fromContentPanel = Boolean(sender?.tab?.id && !msg.fromSidePanel);
        return {
          ok: true,
          data: await startTask({ tabId: targetTabId, goal: msg.goal, hideOnPagePanel: !fromContentPanel }),
        };
      }

      case 'YOGI_PAUSE_TASK':
        return { ok: true, data: await pauseTask({ taskId: msg.taskId, tabId: senderTabId, reason: msg.reason || 'user' }) };

      case 'YOGI_RESUME_TASK':
        return { ok: true, data: await resumeTask({ taskId: msg.taskId, tabId: senderTabId }) };

      case 'YOGI_STOP_TASK':
        return { ok: true, data: await stopTask({ taskId: msg.taskId, tabId: senderTabId }) };

      case 'YOGI_CLEAR_CHAT':
        await clearConversation({ taskId: msg.taskId, tabId: senderTabId });
        return { ok: true };

      case 'YOGI_RESOLVE_APPROVAL':
        return {
          ok: true,
          data: await resolveApproval({
            taskId: msg.taskId,
            tabId: senderTabId,
            decision: msg.decision,
            option: msg.option,
          }),
        };

      case 'YOGI_GET_TASK_STATE':
        return { ok: true, data: await getActiveTaskState(senderTabId) };

      case 'YOGI_GET_ALL_TASKS':
        return { ok: true, data: await getAllTasks() };

      // ==================== OpenAI Realtime Voice Lifecycle ====================
      case 'YOGI_VOICE_START': {
        const targetTabId = senderTabId || (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id;
        voiceActiveTabId = targetTabId || null;
        const sync = await chrome.storage.sync.get(['locale', 'voiceStyle']);
        const uiLang = chrome.i18n?.getUILanguage?.() || 'ko';
        const locale = sync?.locale === 'en' || sync?.locale === 'ko' ? sync.locale : (/^en\b/i.test(uiLang) ? 'en' : 'ko');
        const voice = sync?.voiceStyle || 'gentle';
        const tab = targetTabId ? await chrome.tabs.get(targetTabId).catch(() => null) : null;

        const session = await requestRealtimeSession({
          sessionId: crypto.randomUUID(),
          locale,
          voice,
          pageContext: tab ? { title: tab.title, url: tab.url } : null,
        });

        await ensureOffscreenVoiceDoc();
        const started = await chrome.runtime.sendMessage({
          target: 'offscreen',
          type: 'OFFSCREEN_VOICE_CONNECT',
          session,
          locale,
        });
        if (!started?.ok) {
          await closeOffscreenVoiceDoc();
          throw new Error(started?.error || '마이크 연결을 시작하지 못했어요.');
        }
        return { ok: true };
      }

      case 'YOGI_VOICE_STOP':
        await chrome.runtime.sendMessage({ target: 'offscreen', type: 'OFFSCREEN_VOICE_DISCONNECT' }).catch(() => {});
        await closeOffscreenVoiceDoc();
        return { ok: true };

      case 'OFFSCREEN_VOICE_STATE':
        await notifyVoiceListeners({ state: msg.state, transcript: msg.transcript, error: msg.error });
        if (msg.state === 'ended' || msg.state === 'error') {
          await closeOffscreenVoiceDoc();
        }
        return { ok: true };

      // Live tool bridge from OpenAI Realtime API -> Browser Harness
      case 'OFFSCREEN_VOICE_TOOL_CALL': {
        const targetTab = voiceActiveTabId || (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id;
        const { name, args = {} } = msg;
        if (!targetTab) return { ok: true, output: { error: 'No active web tab.' } };

        if (name === 'start_browser_task') {
          await startTask({ tabId: targetTab, goal: args.goal || '' });
          return { ok: true, output: { started: true, goal: args.goal } };
        }
        if (name === 'steer_or_stop_task') {
          if (args.command === 'pause') await pauseTask({ tabId: targetTab, reason: 'voice' });
          else if (args.command === 'stop') await stopTask({ tabId: targetTab });
          else if (args.command === 'resume') await resumeTask({ tabId: targetTab });
          else if (args.command === 'redirect' && args.instruction) await startTask({ tabId: targetTab, goal: args.instruction });
          return { ok: true, output: { ok: true, command: args.command } };
        }
        if (name === 'read_current_page') {
          return { ok: true, output: await readCurrentPageSummary(targetTab) };
        }
        if (name === 'answer_approval_card') {
          await resolveApproval({
            tabId: targetTab,
            decision: args.decision === 'select' ? 'approve' : args.decision,
            option: args.option,
          });
          return { ok: true, output: { resolved: true } };
        }
        return { ok: true, output: { error: 'Unknown tool' } };
      }

      default:
        return { ok: false, error: 'Unknown message type' };
    }
  })()
    .then((result) => sendResponse(result))
    .catch((err) => sendResponse({ ok: false, code: err?.code || 'error', error: err?.message || '오류가 발생했어요.' }));

  return true;
});
