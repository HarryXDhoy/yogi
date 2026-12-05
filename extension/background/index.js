// Yogi v2 MV3 Service Worker Entrypoint
import { fetchAccountStatus, requestCheckout, requestRealtimeSession } from './api.js';
import { signInWithGoogle, signOut } from './auth.js';
import {
  clearConversation,
  ensureMounted,
  getActiveTaskState,
  pauseTask,
  readCurrentPageSummary,
  registerNavigationListeners,
  resolveApproval,
  resumeTask,
  startTask,
  stopTask,
} from './orchestrator.js';

const OFFSCREEN_URL = 'offscreen/voice.html';
let voiceActiveTabId = null;

registerNavigationListeners();

// Rule #1: Installing Yogi ALWAYS opens the interactive Welcome Tour (never Settings).
chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') {
    chrome.tabs.create({ url: chrome.runtime.getURL('welcome.html') });
  }
});

// Keyboard shortcut for Gemini-Live-style voice toggle (Alt+Shift+V)
chrome.commands?.onCommand?.addListener(async (command) => {
  if (command !== 'toggle-voice') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || (tab.url && !/^https?:\/\//i.test(tab.url))) return;
  await ensureMounted(tab.id, { expand: true, startVoice: true }).catch(() => {});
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

async function notifyVoiceTab(payload) {
  if (!voiceActiveTabId) return;
  await chrome.tabs.sendMessage(voiceActiveTabId, { type: 'YOGI_VOICE_EVENT', ...payload }).catch(() => {});
}

// Release mic immediately if the voice tab closes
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
        return { ok: true, data: await fetchAccountStatus() };
      }

      case 'YOGI_SIGN_OUT':
        await signOut();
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

      case 'YOGI_MOUNT_TAB':
        if (!senderTabId) throw new Error('활성 탭을 찾지 못했어요.');
        await ensureMounted(senderTabId, { expand: msg.expand !== false, startVoice: Boolean(msg.startVoice) });
        return { ok: true };

      case 'YOGI_OPEN_SETTINGS':
        chrome.runtime.openOptionsPage();
        return { ok: true };

      case 'YOGI_START_TASK':
        if (!senderTabId) throw new Error('활성 탭을 찾지 못했어요.');
        return { ok: true, data: await startTask({ tabId: senderTabId, goal: msg.goal }) };

      case 'YOGI_PAUSE_TASK':
        return { ok: true, data: await pauseTask(msg.reason || 'user') };

      case 'YOGI_RESUME_TASK':
        return { ok: true, data: await resumeTask() };

      case 'YOGI_STOP_TASK':
        return { ok: true, data: await stopTask() };

      case 'YOGI_CLEAR_CHAT':
        await clearConversation(senderTabId);
        return { ok: true };

      case 'YOGI_RESOLVE_APPROVAL':
        return { ok: true, data: await resolveApproval({ decision: msg.decision, option: msg.option }) };

      case 'YOGI_GET_TASK_STATE':
        return { ok: true, data: await getActiveTaskState() };

      // ==================== OpenAI Realtime Voice Lifecycle ====================
      case 'YOGI_VOICE_START': {
        if (!senderTabId) throw new Error('활성 탭을 찾지 못했어요.');
        voiceActiveTabId = senderTabId;
        const sync = await chrome.storage.sync.get(['locale', 'voiceStyle']);
        const uiLang = chrome.i18n?.getUILanguage?.() || 'ko';
        const locale = sync?.locale === 'en' || sync?.locale === 'ko' ? sync.locale : (/^en\b/i.test(uiLang) ? 'en' : 'ko');
        const voice = sync?.voiceStyle || 'gentle';
        const tab = await chrome.tabs.get(senderTabId).catch(() => null);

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
        await notifyVoiceTab({ state: msg.state, transcript: msg.transcript, error: msg.error });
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
          if (args.command === 'pause') await pauseTask('voice');
          else if (args.command === 'stop') await stopTask();
          else if (args.command === 'resume') await resumeTask();
          else if (args.command === 'redirect' && args.instruction) await startTask({ tabId: targetTab, goal: args.instruction });
          return { ok: true, output: { ok: true, command: args.command } };
        }
        if (name === 'read_current_page') {
          return { ok: true, output: await readCurrentPageSummary(targetTab) };
        }
        if (name === 'answer_approval_card') {
          await resolveApproval({ decision: args.decision === 'select' ? 'approve' : args.decision, option: args.option });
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
