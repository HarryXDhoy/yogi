// Yogi v2.2 MV3 Service Worker Entrypoint
// - Chrome Side Panel opens directly on toolbar click / Alt+Shift+Y across ALL tabs
// - Dynamic persistent registration of Always-On Corner Launcher (with Dots / Custom Pet renderer)
// - Free/Pro/Max concurrency, Dual KRW/USD checkout, 7-day Pro trial, Synced Conversation History,
//   Superwall Profile Updates, and OpenAI Realtime Voice bridge (with mute & transcript events).
import { isRestrictedUrl } from './anti-loop.js';
import {
  fetchAccountStatus,
  requestCheckout,
  requestRealtimeSession,
  requestStartTrial,
  updateRemoteProfile,
} from './api.js';
import { signInWithGoogle, signOut } from './auth.js';
import {
  deleteConversationThread,
  listConversationThreads,
  renameConversationThread,
} from './history.js';
import {
  clearConversation,
  ensureMounted,
  getActiveTaskState,
  getAllTasks,
  invalidateAccountCapCache,
  pauseTask,
  readCurrentPageSummary,
  registerNavigationListeners,
  reopenConversation,
  resolveApproval,
  resumeTask,
  startTask,
  stopTask,
} from './orchestrator.js';

const OFFSCREEN_URL = 'offscreen/voice.html';
const CORNER_SCRIPT_ID = 'yogi-corner-launcher';
let voiceSessionState = 'idle'; // 'idle' | 'connecting' | 'listening' | 'speaking'
let voiceActiveTabId = null;
let voiceLastError = '';
let voiceMuted = false;
let voiceSessionSeq = 0;

registerNavigationListeners();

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
    const desiredFiles = ['content/pet-renderer.js', 'content/corner-launcher.js'];
    if (enabled) {
      const needsUpdate = existing.length === 0 ||
        JSON.stringify(existing[0]?.js || []) !== JSON.stringify(desiredFiles);
      if (needsUpdate) {
        if (existing.length > 0) {
          await chrome.scripting.unregisterContentScripts({ ids: [CORNER_SCRIPT_ID] }).catch(() => {});
        }
        await chrome.scripting.registerContentScripts([
          {
            id: CORNER_SCRIPT_ID,
            js: desiredFiles,
            matches: ['https://*/*', 'http://*/*'],
            excludeMatches: ['https://chromewebstore.google.com/*', 'https://chrome.google.com/webstore*'],
            runAt: 'document_idle',
            persistAcrossSessions: true,
          },
        ]);
      }
    } else if (existing.length > 0) {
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

// Keyboard shortcut for live voice toggle (Alt+Shift+V)
chrome.commands?.onCommand?.addListener((command, tab) => {
  if (command !== 'toggle-voice') return;
  if (chrome.sidePanel?.open && tab?.windowId) {
    chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
  }
  if (['connecting', 'listening', 'speaking'].includes(voiceSessionState)) {
    stopVoiceSession().catch(() => {});
  } else {
    startVoiceSessionForTab(tab?.id).catch(() => {});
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

async function notifyVoiceListeners(payload, tabIdOverride = null) {
  chrome.runtime.sendMessage({ type: 'YOGI_VOICE_EVENT', ...payload }).catch(() => {});
  const targetTabId = tabIdOverride ?? voiceActiveTabId;
  if (!targetTabId) return;
  const tab = await chrome.tabs.get(targetTabId).catch(() => null);
  if (!tab || isRestrictedUrl(tab.url)) return;
  await chrome.tabs.sendMessage(targetTabId, { type: 'YOGI_VOICE_EVENT', ...payload }).catch(() => {});
}

async function startVoiceSessionForTab(tabId) {
  const seq = ++voiceSessionSeq;
  voiceSessionState = 'connecting';
  voiceLastError = '';
  voiceMuted = false;
  if (tabId) voiceActiveTabId = tabId;
  void notifyVoiceListeners({ state: 'connecting', muted: false });

  try {
    let resolvedTabId = tabId || voiceActiveTabId;
    if (!resolvedTabId) {
      const [active] = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);
      resolvedTabId = active?.id || null;
      if (seq === voiceSessionSeq && resolvedTabId) {
        voiceActiveTabId = resolvedTabId;
      }
    }
    if (seq !== voiceSessionSeq) return { cancelled: true };

    const [sync, tab] = await Promise.all([
      chrome.storage.sync.get(['locale', 'voiceStyle', 'yogiCharacter']),
      resolvedTabId ? chrome.tabs.get(resolvedTabId).catch(() => null) : Promise.resolve(null),
    ]);
    if (seq !== voiceSessionSeq) return { cancelled: true };

    const uiLang = chrome.i18n?.getUILanguage?.() || 'ko';
    const locale = sync?.locale === 'en' || sync?.locale === 'ko' ? sync.locale : (/^en\b/i.test(uiLang) ? 'en' : 'ko');
    const voice = sync?.voiceStyle || 'gentle';

    const session = await requestRealtimeSession({
      sessionId: crypto.randomUUID(),
      locale,
      voice,
      pageContext: tab ? { title: tab.title, url: tab.url } : null,
      character: sync?.yogiCharacter || null,
    });
    if (seq !== voiceSessionSeq) return { cancelled: true };

    await ensureOffscreenVoiceDoc();
    if (seq !== voiceSessionSeq) {
      if (voiceSessionState === 'idle') await closeOffscreenVoiceDoc();
      return { cancelled: true };
    }

    const started = await chrome.runtime.sendMessage({
      target: 'offscreen',
      type: 'OFFSCREEN_VOICE_CONNECT',
      session,
      locale,
    });
    if (seq !== voiceSessionSeq) {
      if (voiceSessionState === 'idle') {
        await chrome.runtime.sendMessage({ target: 'offscreen', type: 'OFFSCREEN_VOICE_DISCONNECT' }).catch(() => {});
        await closeOffscreenVoiceDoc();
      }
      return { cancelled: true };
    }

    if (!started?.ok) {
      throw new Error(started?.error || '마이크 연결을 시작하지 못했어요.');
    }

    if (voiceSessionState === 'connecting') {
      voiceSessionState = 'listening';
    }
    if (voiceSessionState !== 'idle') {
      void notifyVoiceListeners({ state: voiceSessionState, muted: voiceMuted });
    }
    return { ok: true };
  } catch (err) {
    if (seq !== voiceSessionSeq) {
      if (voiceSessionState === 'idle') await closeOffscreenVoiceDoc();
      return { cancelled: true };
    }
    const errorMsg = err?.message || '마이크 연결을 시작하지 못했어요.';
    const prevTabId = voiceActiveTabId;
    voiceSessionState = 'idle';
    voiceMuted = false;
    voiceLastError = errorMsg;
    await notifyVoiceListeners({ state: 'error', error: errorMsg }, prevTabId);
    await closeOffscreenVoiceDoc();
    throw err;
  }
}

async function stopVoiceSession() {
  const stopSeq = ++voiceSessionSeq;
  const prevTabId = voiceActiveTabId;
  voiceSessionState = 'idle';
  voiceMuted = false;
  voiceLastError = '';
  voiceActiveTabId = null;
  void notifyVoiceListeners({ state: 'ended' }, prevTabId);
  await chrome.runtime.sendMessage({ target: 'offscreen', type: 'OFFSCREEN_VOICE_DISCONNECT' }).catch(() => {});
  if (stopSeq === voiceSessionSeq && voiceSessionState === 'idle') {
    await closeOffscreenVoiceDoc();
  }
}

chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabId === voiceActiveTabId) {
    voiceActiveTabId = null;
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
        const status = await fetchAccountStatus();
        const isPaid = status?.state === 'signed_in' && (status.plan === 'pro' || status.plan === 'max');
        chrome.storage?.local?.set({ yogiPlanIsPaid: isPaid }).catch(() => {});
        return { ok: true, data: status };
      }

      case 'YOGI_SIGN_OUT':
        await signOut();
        invalidateAccountCapCache();
        chrome.storage?.local?.set({ yogiPlanIsPaid: false }).catch(() => {});
        await stopVoiceSession();
        return { ok: true };

      case 'YOGI_START_CHECKOUT':
        return {
          ok: true,
          data: await requestCheckout({
            tier: msg.tier,
            months: msg.months,
            currency: msg.currency || 'KRW',
            expectedPriceKrw: msg.expectedPriceKrw,
            expectedPriceMinor: msg.expectedPriceMinor,
            expectedBudgetKrw: msg.expectedBudgetKrw,
            applyExitOffer: Boolean(msg.applyExitOffer),
          }),
        };

      case 'YOGI_START_TRIAL': {
        const res = await requestStartTrial({
          tier: msg.tier || 'pro',
          days: msg.days || 7,
          tasks: msg.tasks || 30,
        });
        invalidateAccountCapCache();
        return { ok: true, data: res };
      }

      case 'YOGI_PROFILE_UPDATE': {
        const res = await updateRemoteProfile({
          goalTag: msg.goalTag,
          markExitOffer: msg.markExitOffer,
          dismissTrialReminder: msg.dismissTrialReminder,
          incrementCompleted: msg.incrementCompleted,
          characterName: msg.characterName,
        }).catch(() => null);
        return { ok: true, data: res };
      }

      // ==================== Persistent Conversation History ====================
      case 'YOGI_HISTORY_LIST':
        return {
          ok: true,
          data: await listConversationThreads({
            query: msg.query || '',
            syncRemote: Boolean(msg.syncRemote),
          }),
        };

      case 'YOGI_HISTORY_REOPEN':
        return {
          ok: true,
          data: await reopenConversation({
            conversationId: msg.conversationId,
            tabId: senderTabId,
          }),
        };

      case 'YOGI_HISTORY_RENAME':
        return {
          ok: true,
          data: await renameConversationThread(msg.conversationId, msg.title),
        };

      case 'YOGI_HISTORY_DELETE':
        return {
          ok: true,
          data: { deleted: await deleteConversationThread(msg.conversationId) },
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

      case 'YOGI_OPEN_SETTINGS': {
        if (msg.section) {
          const url = chrome.runtime.getURL(`settings.html#${encodeURIComponent(msg.section)}`);
          await chrome.tabs.create({ url });
        } else {
          chrome.runtime.openOptionsPage();
        }
        return { ok: true };
      }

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
      case 'YOGI_GET_VOICE_STATE':
        return {
          ok: true,
          data: {
            state: voiceSessionState,
            muted: voiceMuted,
            error: voiceLastError,
          },
        };

      case 'YOGI_VOICE_START': {
        await startVoiceSessionForTab(senderTabId || null);
        return { ok: true };
      }

      case 'YOGI_VOICE_MUTE': {
        const res = await chrome.runtime.sendMessage({
          target: 'offscreen',
          type: 'OFFSCREEN_VOICE_MUTE',
          muted: Boolean(msg.muted),
        }).catch(() => ({ ok: false }));
        if (res?.ok) {
          voiceMuted = Boolean(res.muted);
        }
        return { ok: Boolean(res?.ok), muted: Boolean(res?.muted) };
      }

      case 'YOGI_VOICE_STOP':
        await stopVoiceSession();
        return { ok: true };

      case 'OFFSCREEN_VOICE_STATE': {
        if (msg.muted !== undefined) {
          voiceMuted = Boolean(msg.muted);
        }
        if (msg.state === 'ended') {
          if (voiceSessionState === 'idle') {
            await closeOffscreenVoiceDoc();
            return { ok: true };
          }
          const prevTabId = voiceActiveTabId;
          voiceSessionState = 'idle';
          voiceMuted = false;
          await notifyVoiceListeners({
            state: 'ended',
            muted: false,
            error: msg.error,
          }, prevTabId);
          await closeOffscreenVoiceDoc();
          return { ok: true };
        }
        if (msg.state === 'error') {
          const prevTabId = voiceActiveTabId;
          voiceSessionState = 'idle';
          voiceMuted = false;
          voiceLastError = msg.error || '';
          await notifyVoiceListeners({
            state: 'error',
            muted: false,
            error: msg.error,
          }, prevTabId);
          await closeOffscreenVoiceDoc();
          return { ok: true };
        }
        if (['connecting', 'listening', 'speaking'].includes(msg.state)) {
          voiceSessionState = msg.state;
          voiceLastError = '';
        }
        await notifyVoiceListeners({
          state: msg.state,
          transcript: msg.transcript,
          userTranscript: msg.userTranscript,
          assistantTranscriptDone: msg.assistantTranscriptDone,
          micLevel: msg.micLevel,
          muted: msg.muted,
          error: msg.error,
        });
        return { ok: true };
      }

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
            decision: args.decision === 'select' ? 'select' : args.decision,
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
