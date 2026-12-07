// Yogi v2.4 MV3 Service Worker Entrypoint
// - Chrome Side Panel opens/closes on toolbar click, Alt+Shift+Y, and Corner Pet toggle (port-tracked per window)
// - Persistent Grok-Bot Teammate Registry (Free 1 / Pro 2 / Max 6) + Dynamic Chrome Toolbar Icon Sync
// - HeyClicky-style Background Tasks, OS Desktop Notifications, Live Voice Subtitles across tab switches
// - File Creation & OpenAI Media Tools (downloads, rich files, image generation)
// - Dynamic persistent registration of Always-On Corner Launcher (with Dots / Custom Pet renderer)
// - Chrome Tab Groups, Favicon Character Badges, Context Suggestions, Dual KRW/USD checkout, 7-day Pro trial, Synced History, OpenAI Realtime Voice.
import {
  clearAccessLog,
  getVaultLockState,
  groupAccessLogByDay,
  isVaultCurrentlyLocked,
  listAccessLog,
  setVaultAutoLockDays,
  setVaultManualLocked,
  summarizeAccessLog7d,
  touchVaultOpened,
} from './access-log.js';
import { isRestrictedUrl } from './anti-loop.js';
import {
  claimOnboardingBonus,
  claimReferral,
  createTopupCheckout,
  fetchAccountStatus,
  getReferralSummary,
  requestBillingPortal,
  requestCheckout,
  requestRealtimeSession,
  requestStartTrial,
  requestVoicePreview,
  requestWakeWordCheck,
  updateRemoteProfile,
} from './api.js';
import {
  clearAllMemories,
  clearSiteMemory,
  deleteUserMemoryNote,
  listAllMemories,
  updateSiteMemoryNote,
  upsertUserMemoryNote,
} from './site-memory.js';
import { signInWithGoogle, signOut, hasSignedInSession } from './auth.js';
import {
  deleteConversationThread,
  listConversationThreads,
  renameConversationThread,
} from './history.js';
import { syncToolbarIcon } from './icon-sync.js';
import {
  broadcastSyncPrefs,
  clearConversation,
  clearNotificationTarget,
  ensureMounted,
  followUp,
  getActiveTaskState,
  getAllTasks,
  getNotificationTarget,
  hasTabOriginPermission,
  invalidateAccountCapCache,
  pauseTask,
  readCurrentPageSummary,
  registerNavigationListeners,
  reopenConversation,
  resolveApproval,
  resumeTask,
  resumeTaskAfterPermission,
  startTask,
  stopTask,
} from './orchestrator.js';
import {
  createTeammate,
  deleteTeammate,
  getConcurrencyCapForPlan,
  getTeammateCapForPlan,
  listTeammates,
  syncPrimaryTeammateFromCharacter,
  updateTeammate,
} from './teammates.js';
import {
  deleteVaultEntry,
  excludeVaultDomain,
  findMatchingVaultCredentialState,
  getVaultEntryForEdit,
  isDomainExcludedFromVault,
  listExcludedVaultDomains,
  listVaultEntries,
  normalizeVaultDomain,
  removeExcludedVaultDomain,
  saveVaultEntry,
} from './vault.js';

const OFFSCREEN_URL = 'offscreen/voice.html';
const CORNER_SCRIPT_ID = 'yogi-corner-launcher';
const VAULT_CAPTURE_SCRIPT_ID = 'yogi-vault-capture';
const UNINSTALL_SURVEY_URL = 'https://docs.google.com/forms/d/e/1FAIpQLSe7oJUaZhT3rH0RNQ01X8_Q776CA8P889arVkCNYdBq4UZE9Q/viewform';
const FIRST_USE_GUIDE_KEY = 'yogiFirstUseGuide';
const LAST_QUOTA_EXHAUSTED_KEY = 'yogiLastQuotaExhausted';
const PENDING_REF_CODE_KEY = 'yogiPendingRefCode';
const DEFAULT_UPDATE_URL = 'https://chromewebstore.google.com/detail/klhgppkgfeldolidgodhgfnchoakdbol';
const VERSION_MANIFEST_URL = 'https://yogi-yogi.vercel.app/version.json';
const UPDATE_SNOOZE_MS = 86_400_000;
const UPDATE_CACHE_TTL_MS = 30 * 60_000;
const VAULT_OFFER_TTL_MS = 60_000;
const POST_LOGIN_REDIRECT_TTL_MS = 12_000;
const TERMINAL_REFERRAL_ERROR_CODES = new Set([
  'self_referral',
  'already_claimed',
  'already_paid',
  'invalid',
  'invalid_code',
  'not_found',
]);
const sidePanelPortsByWindow = new Map(); // windowId -> Set<chrome.runtime.Port>
const activeTabSelections = new Map(); // tabId -> { text, url, title, windowId, updatedAt }
const voiceMountedTabs = new Set(); // tabId -> already attempted subtitle mount this voice session
const voicePreviewCache = new Map(); // `${voice}:${locale}` -> { voice, openaiVoice, mimeType, audioBase64 }
const pendingVaultSaveOffers = new Map(); // offerId -> { domain, origin, username, password, usernameMasked, isUpdate, matchingId, tabId, createdAt }
const postLoginTabs = new Map(); // tabId -> { offerId, expiresAt }
let cachedStatusEntry = { status: null, fetchedAt: 0 };
let cachedVersionInfo = { latestVersion: null, updateUrl: DEFAULT_UPDATE_URL, checkedAt: 0 };
let voiceSessionState = 'idle'; // 'idle' | 'connecting' | 'listening' | 'speaking'
let voiceActiveTabId = null;
let voiceActiveWindowId = null;
let voiceSurface = 'sidepanel'; // 'sidepanel' | 'bottom_bar'
let voiceBadgeActive = false;
let voiceLastError = '';
let voiceMuted = false;
let voiceSessionSeq = 0;
let wakeWordState = 'off'; // 'off' | 'listening' | 'paused_for_voice' | 'permission_required' | 'error' | 'unsupported'
let wakeWordError = '';
let wakeWordResumeTimer = null;
let offscreenCreatingPromise = null;
let wakeWordStartingPromise = null;
let wakeWordControlSeq = 0;

function ensureUninstallSurvey() {
  try {
    const res = chrome.runtime?.setUninstallURL?.(UNINSTALL_SURVEY_URL);
    if (res && typeof res.catch === 'function') {
      res.catch(() => {});
    }
  } catch {}
}

registerNavigationListeners();

function resolvePlanFromStatus(status) {
  if (status?.state !== 'signed_in') return 'free';
  if (status.plan === 'max') return 'max';
  if (status.plan === 'pro') return 'pro';
  return 'free';
}

function resolvePaidFromStatus(status) {
  const plan = resolvePlanFromStatus(status);
  return plan === 'pro' || plan === 'max';
}

async function persistPlanFlagAndSyncIcon(isPaid) {
  const paid = Boolean(isPaid);
  try {
    await chrome.storage?.local?.set?.({ yogiPlanIsPaid: paid });
  } catch {}
  await syncToolbarIcon({ isProOrMax: paid }).catch(() => {});
  return paid;
}

export function compareSemver(a, b) {
  const parse = (v) => String(v || '')
    .trim()
    .replace(/^v/i, '')
    .split('-')[0]
    .split('.')
    .map((part) => {
      const n = Number.parseInt(part, 10);
      return Number.isFinite(n) && n >= 0 ? n : 0;
    });
  const pa = parse(a);
  const pb = parse(b);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i += 1) {
    const na = pa[i] ?? 0;
    const nb = pb[i] ?? 0;
    if (na < nb) return -1;
    if (na > nb) return 1;
  }
  return 0;
}

function updateCachedVersionFromStatus(status) {
  const cv = status?.clientVersion;
  if (!cv || typeof cv !== 'object') return false;
  const latest = typeof cv.latest === 'string' && cv.latest.trim()
    ? cv.latest.trim()
    : (typeof cv.latestVersion === 'string' && cv.latestVersion.trim() ? cv.latestVersion.trim() : null);
  if (!latest) return false;
  const updateUrl = typeof cv.updateUrl === 'string' && /^https?:\/\//i.test(cv.updateUrl.trim())
    ? cv.updateUrl.trim()
    : DEFAULT_UPDATE_URL;
  cachedVersionInfo = { latestVersion: latest, updateUrl, checkedAt: Date.now() };
  return true;
}

async function resolveLatestVersionInfo({ force = false } = {}) {
  const now = Date.now();
  if (!force && cachedVersionInfo.latestVersion && now - cachedVersionInfo.checkedAt < UPDATE_CACHE_TTL_MS) {
    return cachedVersionInfo;
  }

  try {
    const signedIn = await hasSignedInSession().catch(() => false);
    if (signedIn) {
      const status = await getCachedAccountStatus({ force }).catch(() => null);
      if (status?.state === 'signed_in' && updateCachedVersionFromStatus(status)) {
        return cachedVersionInfo;
      }
    }
  } catch {}

  try {
    const res = await fetch(VERSION_MANIFEST_URL, {
      method: 'GET',
      cache: 'no-store',
      credentials: 'omit',
      signal: typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(8_000) : undefined,
    });
    if (res?.ok) {
      const data = await res.json().catch(() => null);
      const latest = typeof data?.latestVersion === 'string' && data.latestVersion.trim()
        ? data.latestVersion.trim()
        : (typeof data?.latest === 'string' && data.latest.trim() ? data.latest.trim() : null);
      const updateUrl = typeof data?.updateUrl === 'string' && /^https?:\/\//i.test(data.updateUrl.trim())
        ? data.updateUrl.trim()
        : DEFAULT_UPDATE_URL;
      if (latest) {
        cachedVersionInfo = { latestVersion: latest, updateUrl, checkedAt: Date.now() };
        return cachedVersionInfo;
      }
    }
  } catch {}

  return cachedVersionInfo;
}

function sanitizeReferralCode(raw) {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 16);
}

function isTerminalReferralError(err) {
  if (!err || typeof err !== 'object') return false;
  if (TERMINAL_REFERRAL_ERROR_CODES.has(err.code)) return true;
  if (TERMINAL_REFERRAL_ERROR_CODES.has(err.reason)) return true;
  return err.status === 400 || err.status === 404 || err.status === 409;
}

export async function tryAutoClaimPendingReferral() {
  try {
    const local = await chrome.storage?.local?.get?.([PENDING_REF_CODE_KEY]).catch(() => ({}));
    let code = sanitizeReferralCode(local?.[PENDING_REF_CODE_KEY]);

    if (!code && typeof chrome.tabs?.query === 'function' && typeof chrome.scripting?.executeScript === 'function') {
      let landingTabs = await chrome.tabs.query({ url: 'https://yogi-yogi.vercel.app/*' }).catch(() => null);
      if (!Array.isArray(landingTabs)) {
        const allTabs = await chrome.tabs.query({}).catch(() => []);
        landingTabs = (allTabs || []).filter((t) => typeof t?.url === 'string' && t.url.startsWith('https://yogi-yogi.vercel.app/'));
      }
      for (const tab of landingTabs || []) {
        if (!tab?.id || tab.discarded) continue;
        try {
          const results = await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            func: () => {
              try {
                const raw = localStorage.getItem('yogiRefCode');
                if (!raw) return null;
                try {
                  const parsed = JSON.parse(raw);
                  if (parsed && typeof parsed === 'object') {
                    if (parsed.expiresAt && Date.now() > Number(parsed.expiresAt)) return null;
                    return typeof parsed.code === 'string' ? parsed.code : null;
                  }
                } catch {}
                return raw;
              } catch {
                return null;
              }
            },
          });
          const extracted = sanitizeReferralCode(results?.[0]?.result);
          if (extracted.length >= 4) {
            code = extracted;
            break;
          }
        } catch {
          // Restricted or navigating landing tab — ignore safely
        }
      }
    }

    if (!code || code.length < 4) return null;

    try {
      const res = await claimReferral(code);
      await chrome.storage?.local?.remove?.(PENDING_REF_CODE_KEY).catch(() => {});
      return { ok: true, code, data: res };
    } catch (err) {
      if (isTerminalReferralError(err)) {
        await chrome.storage?.local?.remove?.(PENDING_REF_CODE_KEY).catch(() => {});
      }
      return { ok: false, code, error: err?.code || err?.message || 'claim_failed' };
    }
  } catch {
    return null;
  }
}

async function getCachedAccountStatus({ force = false } = {}) {
  const now = Date.now();
  if (!force && cachedStatusEntry.status && now - cachedStatusEntry.fetchedAt < 45_000) {
    return cachedStatusEntry.status;
  }
  const status = await fetchAccountStatus();
  cachedStatusEntry = { status, fetchedAt: Date.now() };
  if (status?.state === 'signed_in') {
    updateCachedVersionFromStatus(status);
    const isPaid = resolvePaidFromStatus(status);
    try {
      await chrome.storage?.local?.set?.({ yogiPlanIsPaid: isPaid });
    } catch {}
    await syncToolbarIcon({ isProOrMax: isPaid }).catch(() => {});
  }
  return status;
}

async function refreshPlanFlagAndIcon() {
  try {
    const status = await getCachedAccountStatus({ force: true });
    if (status?.state === 'signed_in') {
      const isPaid = resolvePaidFromStatus(status);
      const sync = await chrome.storage?.sync?.get?.(['yogiCharacter', 'locale']).catch(() => ({}));
      await syncPrimaryTeammateFromCharacter(sync?.yogiCharacter || null, {
        isProOrMax: isPaid,
        locale: sync?.locale,
      }).catch(() => {});
      return isPaid;
    }
  } catch {
    // Offline or transient network error — still sync toolbar icon from stored preferences
  }
  await syncToolbarIcon().catch(() => {});
  const local = await chrome.storage?.local?.get?.(['yogiPlanIsPaid']).catch(() => ({}));
  return Boolean(local?.yogiPlanIsPaid);
}

function sanitizeDownloadFilename(rawName) {
  let base = String(rawName || '')
    .replace(/\\/g, '/')
    .split('/')
    .pop() || '';
  base = base
    .replace(/[\u0000-\u001F\u007F<>:"|?*]/g, '')
    .replace(/^\.+/, '')
    .trim();
  return (base || `yogi-download-${Date.now()}`).slice(0, 120);
}

function getOpenSidePanelWindowIds() {
  const ids = [];
  for (const [winId, ports] of sidePanelPortsByWindow.entries()) {
    if (ports && ports.size > 0) ids.push(winId);
  }
  return ids;
}

function isSidePanelOpenForWindow(windowId) {
  return Boolean(Number.isInteger(windowId) && (sidePanelPortsByWindow.get(windowId)?.size || 0) > 0);
}

async function setVoiceToolbarBadge(active) {
  const next = Boolean(active);
  if (!next && !voiceBadgeActive) return;
  voiceBadgeActive = next;
  try {
    if (next) {
      await chrome.action?.setBadgeBackgroundColor?.({ color: '#885cf5' });
      await chrome.action?.setBadgeText?.({ text: 'LIVE' });
    } else {
      await chrome.action?.setBadgeText?.({ text: '' });
    }
  } catch {}
}

async function syncSidePanelOpenWindowsStorage() {
  try {
    await chrome.storage?.session?.set?.({
      yogiSidePanelOpenWindows: getOpenSidePanelWindowIds(),
    });
  } catch {}
}

async function broadcastSidePanelStateToWindow(windowId, open) {
  if (!Number.isInteger(windowId)) return;
  if (open) {
    void advanceFirstUseGuideStep(2);
  }
  try {
    const tabs = await chrome.tabs.query({ windowId }).catch(() => []);
    await Promise.all(
      (tabs || [])
        .filter((t) => t?.id && !isRestrictedUrl(t.url))
        .map((t) =>
          chrome.tabs.sendMessage(t.id, {
            type: 'YOGI_SIDEPANEL_STATE',
            open: Boolean(open),
            windowId,
          }).catch(() => {})
        )
    );
  } catch {}
}

chrome.runtime.onConnect?.addListener((port) => {
  if (!port || port.name !== 'yogi-sidepanel') return;
  let trackedWindowId = null;
  // v2.10: Refresh Vault auto-lock idle timer whenever Yogi opens, and advance Step 1 ('open_yogi') automatically
  void touchVaultOpened().catch(() => {});
  void (async () => {
    try {
      const sync = await chrome.storage?.sync?.get?.(['firstUseGuideDone', 'firstUseGuideState']).catch(() => ({}));
      if (sync?.firstUseGuideDone !== true && (!sync?.firstUseGuideState || sync.firstUseGuideState === 'open_yogi')) {
        const signedIn = await hasSignedInSession().catch(() => false);
        const nextState = signedIn ? 'first_task' : 'sign_in';
        await chrome.storage?.sync?.set?.({ firstUseGuideState: nextState }).catch(() => {});
      }
    } catch {}
  })();

  const registerWindow = (rawWinId) => {
    const winId = Number(rawWinId);
    if (!Number.isInteger(winId)) return;
    if (trackedWindowId === winId) return;

    if (trackedWindowId !== null) {
      const prevSet = sidePanelPortsByWindow.get(trackedWindowId);
      if (prevSet) {
        prevSet.delete(port);
        if (prevSet.size === 0) {
          sidePanelPortsByWindow.delete(trackedWindowId);
          void broadcastSidePanelStateToWindow(trackedWindowId, false);
        }
      }
    }

    trackedWindowId = winId;
    let set = sidePanelPortsByWindow.get(winId);
    const wasClosed = !set || set.size === 0;
    if (!set) {
      set = new Set();
      sidePanelPortsByWindow.set(winId, set);
    }
    set.add(port);
    void syncSidePanelOpenWindowsStorage();
    if (wasClosed) {
      void broadcastSidePanelStateToWindow(winId, true);
      if (
        voiceSessionState !== 'idle' &&
        voiceSurface === 'bottom_bar' &&
        (!Number.isInteger(voiceActiveWindowId) || voiceActiveWindowId === winId)
      ) {
        voiceSurface = 'sidepanel';
        void setVoiceToolbarBadge(false);
        void notifyVoiceListeners({
          state: voiceSessionState,
          muted: voiceMuted,
          surface: 'sidepanel',
          handoff: true,
        });
      }
    }
  };

  port.onMessage?.addListener((msg) => {
    if (msg?.type === 'YOGI_SIDEPANEL_HELLO') {
      void advanceFirstUseGuideStep(2);
      if (Number.isInteger(Number(msg.windowId))) {
        registerWindow(msg.windowId);
      } else {
        chrome.windows?.getLastFocused?.()
          .then((w) => { if (w?.id) registerWindow(w.id); })
          .catch(() => {});
      }
    }
  });

  port.onDisconnect?.addListener(() => {
    if (trackedWindowId === null) return;
    const winId = trackedWindowId;
    trackedWindowId = null;
    const set = sidePanelPortsByWindow.get(winId);
    if (set) {
      set.delete(port);
      if (set.size === 0) {
        sidePanelPortsByWindow.delete(winId);
        void syncSidePanelOpenWindowsStorage();
        void broadcastSidePanelStateToWindow(winId, false);
      }
    }
  });
});

// Lightweight inline DOM signal extractor (<15ms, zero DOM mutation) for YOGI_GET_PAGE_CONTEXT fallback
function extractLightweightPageContext() {
  const clean = (s, max = 90) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, max);
  const url = String(location.href || '');
  const title = clean(document.title || '', 160);
  const h1El = document.querySelector('h1');
  const h1 = clean(h1El?.innerText || h1El?.textContent || '', 120);
  const hasCanvas = Boolean(document.querySelector('canvas, [role="application"]'));
  const hasVideo = Boolean(
    document.querySelector('video, ytd-player, [data-testid="videoPlayer"]') ||
    /(?:youtube\.com\/watch|youtu\.be\/|vimeo\.com\/|twitch\.tv\/|naver\.com\/video)/i.test(url)
  );
  const hasSearchInput = Boolean(
    document.querySelector(
      'input[type="search"], input[role="searchbox"], [role="searchbox"], input[name*="search" i], input[name="q"], input[name="query"], input[placeholder*="검색"], input[placeholder*="search" i]'
    )
  );
  const hasTable = Boolean(document.querySelector('table tr, [role="table"], [role="grid"]'));
  const bodySample = String(document.body?.innerText || '').slice(0, 4500);
  const hasPricePattern = /(?:₩\s?\d[\d,]*|\d{1,3}(?:,\d{3})+\s*원|\$\s?\d[\d,]*(?:\.\d{2})?|USD\s?\d|KRW\s?\d|장바구니|바로구매|add to cart|buy now)/i.test(bodySample);
  const formInputs = document.querySelectorAll(
    'input:not([type="hidden"]):not([type="search"]):not([type="submit"]):not([type="button"]), textarea, select, [contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"]'
  );
  const hasFormInputs = formInputs.length >= 2;
  const topActions = [];
  const seen = new Set();
  const candidates = document.querySelectorAll('button, a[role="button"], input[type="submit"], [role="tab"], main a[href]');
  for (let i = 0; i < candidates.length && topActions.length < 6; i++) {
    const el = candidates[i];
    if (!el || el.closest('#yogi-v2-shadow-host, #yogi-corner-launcher-host')) continue;
    const label = clean(el.getAttribute('aria-label') || el.innerText || el.value || '', 40);
    if (!label || label.length < 2 || seen.has(label)) continue;
    const rect = el.getBoundingClientRect?.();
    if (!rect || rect.width < 12 || rect.height < 12) continue;
    seen.add(label);
    topActions.push(label);
  }
  return {
    url,
    title,
    h1,
    hasCanvas,
    hasVideo,
    hasSearchInput,
    hasTable,
    hasPricePattern,
    hasFormInputs,
    topActions,
    restricted: false,
  };
}

function configureSidePanelBehavior() {
  chrome.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: true }).catch(() => {});
}

async function resolveGrantedOriginSchemes() {
  // v2.10: https://*/* and http://*/* are default host_permissions in manifest.json.
  if (typeof chrome.permissions?.contains !== 'function') {
    return ['https://*/*', 'http://*/*'];
  }
  const [hasHttps, hasHttp] = await Promise.all([
    chrome.permissions.contains({ origins: ['https://*/*'] }).catch(() => true),
    chrome.permissions.contains({ origins: ['http://*/*'] }).catch(() => true),
  ]);
  const matches = [];
  if (hasHttps) matches.push('https://*/*');
  if (hasHttp) matches.push('http://*/*');
  return matches.length > 0 ? matches : ['https://*/*', 'http://*/*'];
}

function tabMatchesGrantedSchemes(rawUrl, grantedSchemes) {
  if (typeof rawUrl !== 'string' || !rawUrl || isRestrictedUrl(rawUrl)) return false;
  if (rawUrl.startsWith('https://')) return grantedSchemes.includes('https://*/*');
  if (rawUrl.startsWith('http://')) return grantedSchemes.includes('http://*/*');
  return false;
}

const CORNER_LAUNCHER_FILES = [
  'ui/theme-sync.js',
  'content/pet-renderer.js',
  'content/corner-launcher.js',
  'content/selection-quote.js',
];

async function injectCornerLauncherIntoTab(tabId, url) {
  if (!Number.isInteger(tabId) || typeof url !== 'string' || isRestrictedUrl(url)) return;
  if (!/^https?:\/\//i.test(url)) return;
  try {
    const syncPrefs = await chrome.storage?.sync?.get?.(['cornerLauncherEnabled']).catch(() => ({}));
    if (syncPrefs?.cornerLauncherEnabled === false) return;
    await chrome.scripting?.executeScript?.({
      target: { tabId },
      files: CORNER_LAUNCHER_FILES,
    }).catch(() => {});
  } catch {}
}

chrome.tabs?.onUpdated?.addListener((tabId, changeInfo, tab) => {
  if (changeInfo?.status === 'complete' && tab?.url && /^https?:\/\//i.test(tab.url) && !isRestrictedUrl(tab.url)) {
    void injectCornerLauncherIntoTab(tabId, tab.url);
  }
});

chrome.webNavigation?.onCompleted?.addListener((details) => {
  if (details && details.frameId === 0 && Number.isInteger(details.tabId) && typeof details.url === 'string') {
    void injectCornerLauncherIntoTab(details.tabId, details.url);
  }
});

// Dynamically register/unregister the unobtrusive corner Yogi launcher + selection quote detector on http(s):// pages
async function syncCornerLauncherRegistration() {
  if (!chrome.scripting?.registerContentScripts) return;
  try {
    const grantedMatches = await resolveGrantedOriginSchemes();
    const hasOriginPerm = grantedMatches.length > 0;
    const syncPrefs = await chrome.storage.sync.get(['cornerLauncherEnabled']);
    const enabled = hasOriginPerm && syncPrefs?.cornerLauncherEnabled !== false;

    const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [CORNER_SCRIPT_ID] }).catch(() => []);
    const desiredFiles = [
      'ui/theme-sync.js',
      'content/pet-renderer.js',
      'content/corner-launcher.js',
      'content/selection-quote.js',
    ];
    if (enabled) {
      const existingMatches = Array.isArray(existing[0]?.matches) ? [...existing[0].matches].sort() : [];
      const targetMatches = [...grantedMatches].sort();
      const needsUpdate = existing.length === 0 ||
        JSON.stringify(existing[0]?.js || []) !== JSON.stringify(desiredFiles) ||
        JSON.stringify(existingMatches) !== JSON.stringify(targetMatches);
      if (needsUpdate) {
        if (existing.length > 0) {
          await chrome.scripting.unregisterContentScripts({ ids: [CORNER_SCRIPT_ID] }).catch(() => {});
        }
        await chrome.scripting.registerContentScripts([
          {
            id: CORNER_SCRIPT_ID,
            js: desiredFiles,
            matches: grantedMatches,
            excludeMatches: ['https://chromewebstore.google.com/*', 'https://chrome.google.com/webstore*'],
            runAt: 'document_idle',
            persistAcrossSessions: true,
          },
        ]);
      }

      // Proactively inject into all already-open non-restricted matching tabs (guarded by idempotency flags in content scripts)
      if (typeof chrome.scripting.executeScript === 'function' && typeof chrome.tabs?.query === 'function') {
        const openTabs = await chrome.tabs.query({}).catch(() => []);
        await Promise.all(
          (openTabs || [])
            .filter((t) => t?.id && !t.discarded && tabMatchesGrantedSchemes(t.url, grantedMatches))
            .map((t) =>
              chrome.scripting.executeScript({
                target: { tabId: t.id },
                files: desiredFiles,
              }).catch(() => {})
            )
        );
      }
    } else if (existing.length > 0) {
      await chrome.scripting.unregisterContentScripts({ ids: [CORNER_SCRIPT_ID] });
    }
  } catch {
    // Host permissions not yet granted or restricted context
  }
}

// Independently register Aside-style Vault Auto-Save detector whenever host origin permission is granted
async function syncVaultCaptureRegistration() {
  if (!chrome.scripting?.registerContentScripts) return;
  try {
    const grantedMatches = await resolveGrantedOriginSchemes();
    const hasOriginPerm = grantedMatches.length > 0;
    const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [VAULT_CAPTURE_SCRIPT_ID] }).catch(() => []);
    const desiredFiles = ['content/vault-capture.js'];
    if (hasOriginPerm) {
      const existingMatches = Array.isArray(existing[0]?.matches) ? [...existing[0].matches].sort() : [];
      const targetMatches = [...grantedMatches].sort();
      const needsUpdate = existing.length === 0 ||
        JSON.stringify(existing[0]?.js || []) !== JSON.stringify(desiredFiles) ||
        JSON.stringify(existingMatches) !== JSON.stringify(targetMatches);
      if (needsUpdate) {
        if (existing.length > 0) {
          await chrome.scripting.unregisterContentScripts({ ids: [VAULT_CAPTURE_SCRIPT_ID] }).catch(() => {});
        }
        await chrome.scripting.registerContentScripts([
          {
            id: VAULT_CAPTURE_SCRIPT_ID,
            js: desiredFiles,
            matches: grantedMatches,
            excludeMatches: ['https://chromewebstore.google.com/*', 'https://chrome.google.com/webstore*'],
            runAt: 'document_idle',
            persistAcrossSessions: true,
          },
        ]);
      }
    } else if (existing.length > 0) {
      await chrome.scripting.unregisterContentScripts({ ids: [VAULT_CAPTURE_SCRIPT_ID] });
    }
  } catch {
    // Host permissions not yet granted or restricted context
  }
}

function pruneExpiredVaultOffers() {
  const now = Date.now();
  for (const [id, offer] of pendingVaultSaveOffers.entries()) {
    if (!offer || (now - Number(offer.createdAt || 0)) > VAULT_OFFER_TTL_MS) {
      pendingVaultSaveOffers.delete(id);
    }
  }
  for (const [tabId, entry] of postLoginTabs.entries()) {
    if (!entry || now > Number(entry.expiresAt || 0) || !pendingVaultSaveOffers.has(entry.offerId)) {
      postLoginTabs.delete(tabId);
    }
  }
}

function clearPostLoginOffer(offerId) {
  for (const [tabId, entry] of postLoginTabs.entries()) {
    if (entry?.offerId === offerId) {
      postLoginTabs.delete(tabId);
    }
  }
}

function maskUsernameForPrompt(username) {
  const raw = String(username || '').trim();
  if (!raw) return '';
  const atIdx = raw.indexOf('@');
  if (atIdx > 0) {
    const local = raw.slice(0, atIdx);
    const dom = raw.slice(atIdx + 1);
    const prefix = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
    return `${prefix}***@${dom}`;
  }
  const prefix = raw.length <= 2 ? raw.slice(0, 1) : raw.slice(0, 2);
  return `${prefix}***`;
}

function isAllowedVaultOriginUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || '').trim());
    const h = u.hostname.toLowerCase();
    return u.protocol === 'https:' || (u.protocol === 'http:' && (h === 'localhost' || h === '127.0.0.1' || h === '[::1]'));
  } catch {
    return false;
  }
}

async function deliverVaultSavePromptToTab(tabId, offerId, offer) {
  if (!Number.isInteger(tabId) || !offer) return false;
  const payload = {
    type: 'YOGI_SHOW_VAULT_SAVE_PROMPT',
    offerId,
    domain: offer.domain,
    usernameMasked: offer.usernameMasked,
    isUpdate: Boolean(offer.isUpdate),
  };
  try {
    await chrome.tabs.sendMessage(tabId, payload);
    return true;
  } catch {
    if (chrome.scripting?.executeScript) {
      try {
        await chrome.scripting.executeScript({
          target: { tabId },
          files: ['content/vault-capture.js'],
        });
        await chrome.tabs.sendMessage(tabId, payload);
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }
}

function stripPetPayload(pet) {
  if (!pet || typeof pet !== 'object') return null;
  return {
    id: pet.id || null,
    name: pet.name || '',
    mode: pet.mode || 'image',
    updatedAt: pet.updatedAt || Date.now(),
  };
}

// v2.7: Broadcast metadata-only custom pet updates to all open tabs & extension views (NEVER dataUrl)
async function broadcastCustomPetUpdate({ customPet = null, character = null, isProOrMax } = {}) {
  const payload = {
    type: 'YOGI_CUSTOM_PET_UPDATED',
    customPet: stripPetPayload(customPet),
    character: character || null,
    ...(isProOrMax !== undefined ? { isProOrMax: Boolean(isProOrMax) } : {}),
  };
  chrome.runtime?.sendMessage?.(payload)?.catch?.(() => {});
  try {
    const tabs = await chrome.tabs?.query?.({}).catch(() => []);
    await Promise.all(
      (tabs || [])
        .filter((t) => t?.id && !isRestrictedUrl(t.url))
        .map((t) => chrome.tabs.sendMessage(t.id, payload).catch(() => {}))
    );
  } catch {}
}

ensureUninstallSurvey();
configureSidePanelBehavior();
syncCornerLauncherRegistration();
syncVaultCaptureRegistration();
void syncToolbarIcon().catch(() => {});
void refreshPlanFlagAndIcon().catch(() => {});
void maybeAutoStartWakeWord().catch(() => {});

chrome.runtime.onStartup?.addListener(() => {
  ensureUninstallSurvey();
  configureSidePanelBehavior();
  syncCornerLauncherRegistration();
  syncVaultCaptureRegistration();
  void refreshPlanFlagAndIcon().catch(() => {});
  void maybeAutoStartWakeWord().catch(() => {});
});

// Rule #1: Installing Yogi ALWAYS opens the interactive Welcome Tour (never Settings).
chrome.runtime.onInstalled.addListener((details) => {
  ensureUninstallSurvey();
  configureSidePanelBehavior();
  syncCornerLauncherRegistration();
  syncVaultCaptureRegistration();
  void refreshPlanFlagAndIcon().catch(() => {});
  void maybeAutoStartWakeWord().catch(() => {});
  if (details.reason === 'install') {
    chrome.storage?.sync?.set?.({
      firstUseGuideDone: false,
      firstUseGuideState: 'open_yogi',
      soundEffectsEnabled: true,
    }).catch(() => {});
    chrome.tabs.create({ url: chrome.runtime.getURL('welcome.html') });
  }
});

chrome.storage?.onChanged?.addListener((changes, area) => {
  if (area === 'sync') {
    if (changes.yogiCharacter) {
      void (async () => {
        const [local, sync] = await Promise.all([
          chrome.storage?.local?.get?.(['yogiPlanIsPaid']).catch(() => ({})),
          chrome.storage?.sync?.get?.(['locale']).catch(() => ({})),
        ]);
        const isProOrMax = Boolean(local?.yogiPlanIsPaid);
        const nextChar = changes.yogiCharacter.newValue || null;
        await syncPrimaryTeammateFromCharacter(nextChar, { isProOrMax, locale: sync?.locale }).catch(() => {});
        await syncToolbarIcon({ character: nextChar, isProOrMax }).catch(() => {});
        await syncCornerLauncherRegistration().catch(() => {});
      })();
    }
    if (changes.cornerLauncherEnabled) {
      void syncCornerLauncherRegistration().catch(() => {});
    }
    if (changes.annotationAutoFadeMs) {
      void broadcastSyncPrefs().catch(() => {});
    }
    if (changes.wakeWordEnabled) {
      void (async () => {
        if (changes.wakeWordEnabled.newValue === true) {
          await maybeAutoStartWakeWord();
        } else {
          await stopWakeWordListening({ closeIfIdle: true });
        }
      })();
    }
  } else if (area === 'local' && changes.yogiPlanIsPaid) {
    void (async () => {
      const sync = await chrome.storage?.sync?.get?.(['yogiCharacter', 'locale']).catch(() => ({}));
      const isProOrMax = Boolean(changes.yogiPlanIsPaid.newValue);
      await syncPrimaryTeammateFromCharacter(sync?.yogiCharacter || null, { isProOrMax, locale: sync?.locale }).catch(() => {});
      await syncToolbarIcon({ character: sync?.yogiCharacter || null, isProOrMax }).catch(() => {});
    })();
  }
});

chrome.notifications?.onClicked?.addListener(async (notifId) => {
  try {
    const target = await getNotificationTarget(notifId);
    if (target) {
      if (Number.isInteger(target.windowId)) {
        await chrome.windows?.update?.(target.windowId, { focused: true }).catch(() => {});
      }
      if (Number.isInteger(target.tabId)) {
        await chrome.tabs?.update?.(target.tabId, { active: true }).catch(() => {});
      }
      chrome.runtime?.sendMessage?.({
        type: 'YOGI_NOTIFICATION_CLICKED',
        ...target,
      }).catch(() => {});
    }
  } finally {
    await chrome.notifications?.clear?.(notifId).catch(() => {});
    await clearNotificationTarget(notifId).catch(() => {});
  }
});

chrome.permissions?.onAdded?.addListener(() => {
  syncCornerLauncherRegistration();
  syncVaultCaptureRegistration();
});
chrome.permissions?.onRemoved?.addListener(() => {
  syncCornerLauncherRegistration();
  syncVaultCaptureRegistration();
});

chrome.webNavigation?.onCompleted?.addListener((details) => {
  if (!details || details.frameId !== 0) return;
  pruneExpiredVaultOffers();
  const pending = postLoginTabs.get(details.tabId);
  if (!pending) return;
  const offer = pendingVaultSaveOffers.get(pending.offerId);
  if (!offer || !isAllowedVaultOriginUrl(details.url)) return;
  void deliverVaultSavePromptToTab(details.tabId, pending.offerId, offer);
});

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

  if (offscreenCreatingPromise) {
    return offscreenCreatingPromise;
  }

  offscreenCreatingPromise = (async () => {
    try {
      const recheck = await chrome.runtime.getContexts?.({
        contextTypes: ['OFFSCREEN_DOCUMENT'],
        documentUrls: [chrome.runtime.getURL(OFFSCREEN_URL)],
      }).catch(() => []);
      if (recheck && recheck.length > 0) return;

      await chrome.offscreen.createDocument({
        url: OFFSCREEN_URL,
        reasons: ['USER_MEDIA', 'WEB_RTC'],
        justification: 'Real-time low-latency WebRTC voice conversation with OpenAI Realtime API.',
      });
    } finally {
      offscreenCreatingPromise = null;
    }
  })();

  return offscreenCreatingPromise;
}

async function closeOffscreenVoiceDoc() {
  voiceActiveTabId = null;
  voiceMountedTabs.clear();
  await chrome.offscreen.closeDocument().catch(() => {});
}

async function notifyVoiceListeners(payload, tabIdOverride = null) {
  const eventPayload = {
    ...payload,
    surface: payload?.surface ?? voiceSurface,
  };
  chrome.runtime.sendMessage({ type: 'YOGI_VOICE_EVENT', ...eventPayload }).catch(() => {});

  const targetTabIds = new Set();
  const primaryTabId = tabIdOverride ?? voiceActiveTabId;
  if (Number.isInteger(primaryTabId)) {
    targetTabIds.add(primaryTabId);
  }

  // Also broadcast to the currently active non-restricted http(s) tab in the focused window
  // so live voice dock / subtitles follow the user across tab switches mid-call.
  try {
    const activeTabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true }).catch(() => []);
    const focusedActive = activeTabs?.[0];
    if (focusedActive?.id && !isRestrictedUrl(focusedActive.url)) {
      targetTabIds.add(focusedActive.id);
    }
  } catch {}

  if (targetTabIds.size === 0) return;

  const isBottomBarActive = eventPayload.surface === 'bottom_bar' &&
    ['connecting', 'listening', 'speaking', 'thinking'].includes(eventPayload.state);
  const shouldMountForSubtitles = Boolean(
    eventPayload.transcript || eventPayload.state === 'speaking' || isBottomBarActive
  );
  await Promise.all(
    [...targetTabIds].map(async (tid) => {
      const tab = await chrome.tabs.get(tid).catch(() => null);
      if (!tab || isRestrictedUrl(tab.url)) return;
      try {
        await chrome.tabs.sendMessage(tid, { type: 'YOGI_VOICE_EVENT', ...eventPayload });
      } catch {
        if (shouldMountForSubtitles && !voiceMountedTabs.has(tid)) {
          voiceMountedTabs.add(tid);
          const mounted = await ensureMounted(tid, { expand: false, hidePanel: true }).catch(() => false);
          if (mounted) {
            await chrome.tabs.sendMessage(tid, { type: 'YOGI_VOICE_EVENT', ...eventPayload }).catch(() => {});
          }
        }
      }
    })
  );
}

function clearWakeWordResumeTimer() {
  if (wakeWordResumeTimer !== null) {
    clearTimeout(wakeWordResumeTimer);
    wakeWordResumeTimer = null;
  }
}

async function broadcastWakeWordEvent(enabledOverride = undefined) {
  let enabled = enabledOverride;
  if (enabled === undefined) {
    const sync = await chrome.storage?.sync?.get?.(['wakeWordEnabled']).catch(() => ({}));
    enabled = Boolean(sync?.wakeWordEnabled);
  }
  chrome.runtime?.sendMessage?.({
    type: 'YOGI_WAKEWORD_EVENT',
    enabled: Boolean(enabled),
    state: wakeWordState,
    ...(wakeWordError ? { error: wakeWordError } : {}),
  })?.catch?.(() => {});
}

async function resolveLocalePref(explicitLocale) {
  if (explicitLocale === 'en' || explicitLocale === 'ko') return explicitLocale;
  const sync = await chrome.storage?.sync?.get?.(['locale']).catch(() => ({}));
  if (sync?.locale === 'en' || sync?.locale === 'ko') return sync.locale;
  const uiLang = chrome.i18n?.getUILanguage?.() || 'en';
  return /^ko\b/i.test(uiLang) ? 'ko' : 'en';
}

async function startWakeWordListening({ locale } = {}) {
  clearWakeWordResumeTimer();
  if (voiceSessionState !== 'idle') {
    wakeWordState = 'paused_for_voice';
    wakeWordError = '';
    await broadcastWakeWordEvent(true);
    return { ok: true, state: wakeWordState };
  }
  if (wakeWordState === 'listening') {
    return { ok: true, state: 'listening' };
  }
  if (wakeWordStartingPromise) {
    return wakeWordStartingPromise;
  }

  const seq = ++wakeWordControlSeq;
  wakeWordStartingPromise = (async () => {
    const resolvedLocale = await resolveLocalePref(locale);
    if (seq !== wakeWordControlSeq || voiceSessionState !== 'idle') {
      return { ok: true, state: wakeWordState };
    }
    try {
      await ensureOffscreenVoiceDoc();
      if (seq !== wakeWordControlSeq || voiceSessionState !== 'idle') {
        return { ok: true, state: wakeWordState };
      }
      const res = await chrome.runtime.sendMessage({
        target: 'offscreen',
        type: 'OFFSCREEN_WAKEWORD_START',
        locale: resolvedLocale,
      }).catch((err) => ({ ok: false, state: 'error', error: err?.message || 'Wake-word start failed' }));
      if (seq !== wakeWordControlSeq) {
        return { ok: true, state: wakeWordState };
      }
      wakeWordState = res?.state || (res?.ok ? 'listening' : 'error');
      wakeWordError = res?.error || '';
      await broadcastWakeWordEvent(true);
      return {
        ok: true,
        state: wakeWordState,
        ...(wakeWordError ? { error: wakeWordError } : {}),
      };
    } catch (err) {
      if (seq !== wakeWordControlSeq) {
        return { ok: true, state: wakeWordState };
      }
      wakeWordState = 'error';
      wakeWordError = err?.message || 'Wake-word initialization failed';
      await broadcastWakeWordEvent(true);
      return { ok: true, state: 'error', error: wakeWordError };
    } finally {
      wakeWordStartingPromise = null;
    }
  })();

  return wakeWordStartingPromise;
}

async function stopWakeWordListening({ closeIfIdle = true } = {}) {
  wakeWordControlSeq += 1;
  clearWakeWordResumeTimer();
  wakeWordState = 'off';
  wakeWordError = '';
  await chrome.runtime?.sendMessage?.({
    target: 'offscreen',
    type: 'OFFSCREEN_WAKEWORD_STOP',
  })?.catch?.(() => {});
  if (closeIfIdle && voiceSessionState === 'idle') {
    await closeOffscreenVoiceDoc();
  }
  await broadcastWakeWordEvent(false);
}

function scheduleWakeWordResume(delayMs = 800) {
  clearWakeWordResumeTimer();
  wakeWordResumeTimer = setTimeout(async () => {
    wakeWordResumeTimer = null;
    if (voiceSessionState !== 'idle') return;
    const sync = await chrome.storage?.sync?.get?.(['wakeWordEnabled', 'locale']).catch(() => ({}));
    if (!sync?.wakeWordEnabled) {
      wakeWordState = 'off';
      wakeWordError = '';
      await closeOffscreenVoiceDoc();
      await broadcastWakeWordEvent(false);
      return;
    }
    const signedIn = await hasSignedInSession().catch(() => false);
    if (!signedIn) {
      wakeWordState = 'permission_required';
      wakeWordError = 'sign_in_required';
      await broadcastWakeWordEvent(true);
      return;
    }
    await startWakeWordListening({ locale: sync.locale }).catch(() => {});
  }, delayMs);
  wakeWordResumeTimer?.unref?.();
}

async function maybeAutoStartWakeWord() {
  if (wakeWordState === 'listening' || wakeWordStartingPromise || voiceSessionState !== 'idle') return;
  const sync = await chrome.storage?.sync?.get?.(['wakeWordEnabled', 'locale']).catch(() => ({}));
  if (!sync?.wakeWordEnabled || voiceSessionState !== 'idle') return;
  const signedIn = await hasSignedInSession().catch(() => false);
  if (!signedIn) return;
  await startWakeWordListening({ locale: sync.locale }).catch(() => {});
}

async function closeOrResumeOffscreenAfterVoice() {
  const sync = await chrome.storage?.sync?.get?.(['wakeWordEnabled']).catch(() => ({}));
  if (sync?.wakeWordEnabled) {
    scheduleWakeWordResume(800);
    return;
  }
  await closeOffscreenVoiceDoc();
}

async function syncFirstUseGuide(guide, { tabIdOverride = null, injectIfNeeded = true } = {}) {
  if (!guide) return;
  const sync = await chrome.storage?.sync?.get?.(['locale', 'yogiCharacter']).catch(() => ({}));
  const uiLang = chrome.i18n?.getUILanguage?.() || 'en';
  const locale = sync?.locale === 'en' || sync?.locale === 'ko' ? sync.locale : (/^ko\b/i.test(uiLang) ? 'ko' : 'en');
  const payload = {
    type: 'YOGI_FIRST_USE_GUIDE_SYNC',
    guide,
    locale,
    character: sync?.yogiCharacter || null,
  };
  chrome.runtime?.sendMessage?.(payload)?.catch?.(() => {});

  const targetTabId = tabIdOverride ?? guide.targetTabId;
  if (!targetTabId) return;
  const tab = await chrome.tabs?.get?.(targetTabId).catch(() => null);
  if (!tab || isRestrictedUrl(tab.url)) return;
  try {
    await chrome.tabs.sendMessage(targetTabId, payload);
  } catch {
    if (!injectIfNeeded) return;
    const hasOriginPerm = await hasTabOriginPermission(tab.url);
    if (hasOriginPerm && chrome.scripting?.executeScript) {
      await chrome.scripting.executeScript({
        target: { tabId: targetTabId },
        files: ['ui/theme-sync.js', 'ui/sound-effects.js', 'content/first-use-guide.js'],
      }).catch(() => {});
      await chrome.tabs.sendMessage(targetTabId, payload).catch(() => {});
    }
  }
}

async function advanceFirstUseGuideStep(nextStep) {
  try {
    const local = await chrome.storage?.local?.get?.([FIRST_USE_GUIDE_KEY]).catch(() => ({}));
    const guide = local?.[FIRST_USE_GUIDE_KEY];
    if (!guide || !guide.active || guide.dismissed || guide.step >= nextStep) return null;
    const updated = { ...guide, step: nextStep };
    await chrome.storage?.local?.set?.({ [FIRST_USE_GUIDE_KEY]: updated }).catch(() => {});
    await syncFirstUseGuide(updated, { injectIfNeeded: [1, 3, 4].includes(nextStep) });
    return updated;
  } catch {
    return null;
  }
}

function waitForTabComplete(tabId, timeoutMs = 8000) {
  return new Promise((resolve) => {
    if (!tabId || !chrome.tabs?.onUpdated?.addListener) {
      resolve(false);
      return;
    }
    let settled = false;
    const done = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener?.(onUpdated);
      resolve(ok);
    };
    const onUpdated = (id, info) => {
      if (id === tabId && info?.status === 'complete') done(true);
    };
    const timer = setTimeout(() => done(false), timeoutMs);
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.get?.(tabId)
      .then((t) => {
        if (t?.status === 'complete') done(true);
      })
      .catch(() => {});
  });
}

async function resolveGuideTargetTab({ tabId, url, locale, openNewTab = false } = {}) {
  const defaultLandingUrl = typeof url === 'string' && /^https?:\/\//i.test(url)
    ? url
    : (locale === 'en' ? 'https://yogi-yogi.vercel.app/?lang=en' : 'https://yogi-yogi.vercel.app/?lang=ko');

  if (openNewTab === true) {
    const focusedWin = await chrome.windows?.getLastFocused?.({ windowTypes: ['normal'] }).catch(() => null);
    const createOpts = {
      url: defaultLandingUrl,
      active: true,
      ...(Number.isInteger(focusedWin?.id) ? { windowId: focusedWin.id } : {}),
    };
    const created = await chrome.tabs?.create?.(createOpts).catch(() => null);
    if (created?.id) {
      if (created.status !== 'complete') {
        await waitForTabComplete(created.id, 8000);
      }
      const refreshed = await chrome.tabs?.get?.(created.id).catch(() => created) || created;
      if (Number.isInteger(refreshed?.windowId)) {
        await chrome.windows?.update?.(refreshed.windowId, { focused: true }).catch(() => {});
      }
      if (chrome.scripting?.executeScript && (await hasTabOriginPermission(refreshed?.url || defaultLandingUrl))) {
        await chrome.scripting.executeScript({
          target: { tabId: created.id },
          files: ['ui/theme-sync.js', 'content/pet-renderer.js', 'content/corner-launcher.js', 'content/selection-quote.js'],
        }).catch(() => {});
        await chrome.scripting.executeScript({
          target: { tabId: created.id },
          files: ['content/vault-capture.js'],
        }).catch(() => {});
        await chrome.scripting.executeScript({
          target: { tabId: created.id },
          files: ['ui/theme-sync.js', 'ui/sound-effects.js', 'content/first-use-guide.js'],
        }).catch(() => {});
      }
      return refreshed;
    }
    return created;
  }

  if (Number.isInteger(Number(tabId))) {
    const candidate = await chrome.tabs?.get?.(Number(tabId)).catch(() => null);
    if (candidate && !isRestrictedUrl(candidate.url)) {
      if (Number.isInteger(candidate.windowId)) {
        await chrome.windows?.update?.(candidate.windowId, { focused: true }).catch?.(() => {});
      }
      await chrome.tabs?.update?.(candidate.id, { active: true }).catch?.(() => {});
      return candidate;
    }
  }

  const normalTabs = await chrome.tabs?.query?.({ windowType: 'normal' }).catch(() => []);
  const activeCandidate = (normalTabs || []).find((t) => t?.active && t?.id && !isRestrictedUrl(t.url));
  const anyCandidate = activeCandidate || (normalTabs || []).find((t) => t?.id && !isRestrictedUrl(t.url));
  if (anyCandidate) {
    if (Number.isInteger(anyCandidate.windowId)) {
      await chrome.windows?.update?.(anyCandidate.windowId, { focused: true }).catch?.(() => {});
    }
    await chrome.tabs?.update?.(anyCandidate.id, { active: true }).catch?.(() => {});
    return anyCandidate;
  }

  const created = await chrome.tabs?.create?.({ url: defaultLandingUrl, active: true }).catch(() => null);
  return created;
}

async function startVoiceSessionForTab(tabId, { surface = 'sidepanel', windowId = null } = {}) {
  const seq = ++voiceSessionSeq;
  clearWakeWordResumeTimer();
  if (wakeWordState === 'listening') {
    wakeWordState = 'paused_for_voice';
    chrome.runtime?.sendMessage?.({ target: 'offscreen', type: 'OFFSCREEN_WAKEWORD_STOP' })?.catch?.(() => {});
    void broadcastWakeWordEvent(true);
  }
  voiceSessionState = 'connecting';
  voiceSurface = surface === 'bottom_bar' ? 'bottom_bar' : 'sidepanel';
  voiceLastError = '';
  voiceMuted = false;
  if (tabId) voiceActiveTabId = tabId;
  if (Number.isInteger(windowId)) voiceActiveWindowId = windowId;

  try {
    let resolvedTabId = tabId || voiceActiveTabId;
    if (!resolvedTabId) {
      let activeList = await chrome.tabs.query({ active: true, lastFocusedWindow: true }).catch(() => []);
      if (!activeList?.length) {
        activeList = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);
      }
      const active = activeList?.[0];
      resolvedTabId = active?.id || null;
      if (seq === voiceSessionSeq && resolvedTabId) {
        voiceActiveTabId = resolvedTabId;
      }
    }
    if (seq !== voiceSessionSeq) return { cancelled: true };

    const [sync, tab] = await Promise.all([
      chrome.storage.sync.get(['locale', 'voiceStyle', 'yogiCharacter', 'turboMode']),
      resolvedTabId ? chrome.tabs.get(resolvedTabId).catch(() => null) : Promise.resolve(null),
    ]);
    if (seq !== voiceSessionSeq) return { cancelled: true };

    if (Number.isInteger(tab?.windowId)) {
      voiceActiveWindowId = tab.windowId;
    }

    // For bottom_bar surface: mount content overlay on non-restricted tabs (keeping companion panel hidden),
    // or display the active toolbar voice badge on restricted pages / tabs without host permission.
    if (voiceSurface === 'bottom_bar') {
      if (tab && !isRestrictedUrl(tab.url)) {
        let mounted = false;
        const ping = await chrome.tabs.sendMessage(tab.id, { type: 'YOGI_PING' }).catch(() => null);
        if (ping?.mounted) {
          mounted = true;
          await chrome.tabs.sendMessage(tab.id, { type: 'YOGI_SYNC_UI', hidePanel: true }).catch(() => {});
        } else {
          const hasOriginPerm = await chrome.permissions?.contains?.({ origins: ['https://*/*', 'http://*/*'] }).catch(() => false);
          if (hasOriginPerm) {
            voiceMountedTabs.add(tab.id);
            mounted = await ensureMounted(tab.id, { expand: false, hidePanel: true }).catch(() => false);
          }
        }
        await setVoiceToolbarBadge(!mounted);
      } else {
        await setVoiceToolbarBadge(true);
      }
    } else {
      await setVoiceToolbarBadge(false);
    }

    void notifyVoiceListeners({ state: 'connecting', muted: false, surface: voiceSurface });

    const uiLang = chrome.i18n?.getUILanguage?.() || 'en';
    const locale = sync?.locale === 'en' || sync?.locale === 'ko' ? sync.locale : (/^ko\b/i.test(uiLang) ? 'ko' : 'en');
    const voice = sync?.voiceStyle || 'gentle';

    const session = await requestRealtimeSession({
      sessionId: crypto.randomUUID(),
      locale,
      voice,
      pageContext: tab ? { title: tab.title, url: tab.url } : null,
      character: sync?.yogiCharacter || null,
      turboMode: Boolean(sync?.turboMode),
    });
    if (seq !== voiceSessionSeq) return { cancelled: true };

    await ensureOffscreenVoiceDoc();
    if (seq !== voiceSessionSeq) {
      if (voiceSessionState === 'idle') await closeOrResumeOffscreenAfterVoice();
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
        await closeOrResumeOffscreenAfterVoice();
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
      void notifyVoiceListeners({ state: voiceSessionState, muted: voiceMuted, surface: voiceSurface });
    }
    return { ok: true, surface: voiceSurface };
  } catch (err) {
    if (seq !== voiceSessionSeq) {
      if (voiceSessionState === 'idle') await closeOrResumeOffscreenAfterVoice();
      return { cancelled: true };
    }
    const errorMsg = err?.message || '마이크 연결을 시작하지 못했어요.';
    const prevTabId = voiceActiveTabId;
    const prevSurface = voiceSurface;
    voiceSessionState = 'idle';
    voiceSurface = 'sidepanel';
    voiceActiveWindowId = null;
    voiceMuted = false;
    voiceLastError = errorMsg;
    await setVoiceToolbarBadge(false);
    await notifyVoiceListeners({ state: 'error', error: errorMsg, surface: prevSurface }, prevTabId);
    await closeOrResumeOffscreenAfterVoice();
    throw err;
  }
}

async function stopVoiceSession() {
  const stopSeq = ++voiceSessionSeq;
  const prevTabId = voiceActiveTabId;
  const prevSurface = voiceSurface;
  voiceSessionState = 'idle';
  voiceSurface = 'sidepanel';
  voiceActiveWindowId = null;
  voiceMuted = false;
  voiceLastError = '';
  voiceActiveTabId = null;
  await setVoiceToolbarBadge(false);
  void notifyVoiceListeners({ state: 'ended', surface: prevSurface }, prevTabId);
  await chrome.runtime.sendMessage({ target: 'offscreen', type: 'OFFSCREEN_VOICE_DISCONNECT' }).catch(() => {});
  if (stopSeq === voiceSessionSeq && voiceSessionState === 'idle') {
    await closeOrResumeOffscreenAfterVoice();
  }
}

chrome.tabs.onRemoved.addListener((tabId) => {
  voiceMountedTabs.delete(tabId);
  postLoginTabs.delete(tabId);
  activeTabSelections.delete(tabId);
  if (tabId === voiceActiveTabId) {
    voiceActiveTabId = null;
  }
});

chrome.tabs?.onActivated?.addListener((activeInfo) => {
  if (!activeInfo || !Number.isInteger(activeInfo.tabId)) return;
  const sel = activeTabSelections.get(activeInfo.tabId) || null;
  chrome.runtime?.sendMessage?.({
    type: 'YOGI_PAGE_SELECTION_CHANGED',
    tabId: activeInfo.tabId,
    windowId: Number.isInteger(activeInfo.windowId) ? activeInfo.windowId : (sel?.windowId ?? null),
    text: sel?.text || '',
    url: sel?.url || '',
    title: sel?.title || '',
  })?.catch?.(() => {});
});

chrome.tabs?.onUpdated?.addListener((tabId, changeInfo, tab) => {
  if (changeInfo?.url) {
    const prev = activeTabSelections.get(tabId);
    if (prev && prev.url !== changeInfo.url) {
      activeTabSelections.delete(tabId);
      if (tab?.active) {
        chrome.runtime?.sendMessage?.({
          type: 'YOGI_PAGE_SELECTION_CHANGED',
          tabId,
          windowId: Number.isInteger(tab?.windowId) ? tab.windowId : (prev.windowId ?? null),
          text: '',
          url: changeInfo.url,
          title: tab?.title || '',
        })?.catch?.(() => {});
      }
    }
  }
  if (changeInfo?.status !== 'complete') return;
  void (async () => {
    const local = await chrome.storage?.local?.get?.([FIRST_USE_GUIDE_KEY]).catch(() => ({}));
    const guide = local?.[FIRST_USE_GUIDE_KEY];
    if (!guide || !guide.active || guide.dismissed) return;
    if (tabId !== guide.targetTabId || ![1, 3, 4].includes(guide.step)) return;
    const url = tab?.url || changeInfo?.url || '';
    if (url && isRestrictedUrl(url)) return;
    const hasOriginPerm = await hasTabOriginPermission(url);
    if (!hasOriginPerm) return;
    await syncFirstUseGuide(guide, { tabIdOverride: tabId, injectIfNeeded: true });
  })();
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg.type !== 'string') return false;

  (async () => {
    const senderTabId = msg.tabId || sender?.tab?.id;

    switch (msg.type) {
      case 'YOGI_GET_STATUS': {
        const status = await getCachedAccountStatus({ force: true });
        return { ok: true, data: status };
      }

      case 'YOGI_GET_PLAN_FLAGS': {
        const local = await chrome.storage?.local?.get?.(['yogiPlanIsPaid']).catch(() => ({}));
        try {
          const status = await getCachedAccountStatus({ force: Boolean(msg.refresh) });
          if (status?.state === 'signed_in') {
            const isProOrMax = resolvePaidFromStatus(status);
            await persistPlanFlagAndSyncIcon(isProOrMax);
            return { ok: true, isProOrMax, plan: resolvePlanFromStatus(status) };
          }
        } catch {}
        const fallbackPaid = Boolean(local?.yogiPlanIsPaid);
        if (local?.yogiPlanIsPaid === undefined) {
          chrome.storage?.local?.set?.({ yogiPlanIsPaid: false }).catch(() => {});
        }
        return { ok: true, isProOrMax: fallbackPaid, plan: fallbackPaid ? 'pro' : 'free' };
      }

      case 'YOGI_SIGN_IN': {
        await signInWithGoogle();
        invalidateAccountCapCache();
        cachedStatusEntry.fetchedAt = 0;
        const status = await getCachedAccountStatus({ force: true });
        await persistPlanFlagAndSyncIcon(resolvePaidFromStatus(status));
        void tryAutoClaimPendingReferral().catch(() => null);
        return { ok: true, data: status };
      }

      case 'YOGI_SIGN_OUT':
        clearWakeWordResumeTimer();
        await signOut();
        invalidateAccountCapCache();
        cachedStatusEntry = { status: { state: 'signed_out' }, fetchedAt: Date.now() };
        await persistPlanFlagAndSyncIcon(false);
        await stopWakeWordListening({ closeIfIdle: false });
        await stopVoiceSession();
        await closeOffscreenVoiceDoc();
        return { ok: true };

      case 'YOGI_OPEN_BILLING_PORTAL':
        return {
          ok: true,
          data: await requestBillingPortal(),
        };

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
            allowCycleSwitch: Boolean(msg.allowCycleSwitch),
          }),
        };

      case 'YOGI_START_TOPUP_CHECKOUT':
        return {
          ok: true,
          data: await createTopupCheckout({
            packSize: msg.packSize === 'large' ? 'large' : 'small',
            currency: msg.currency === 'USD' ? 'USD' : 'KRW',
          }),
        };

      case 'YOGI_START_TRIAL': {
        const res = await requestStartTrial({
          tier: msg.tier || 'pro',
          days: msg.days || 7,
          tasks: msg.tasks || 30,
        });
        invalidateAccountCapCache();
        cachedStatusEntry.fetchedAt = 0;
        await persistPlanFlagAndSyncIcon(true);
        return { ok: true, data: res };
      }

      // ==================== Persistent Grok-Bot Teammates ====================
      case 'YOGI_TEAMMATES_LIST': {
        const [sync, local] = await Promise.all([
          chrome.storage?.sync?.get?.(['yogiCharacter', 'locale']).catch(() => ({})),
          chrome.storage?.local?.get?.(['yogiPlanIsPaid']).catch(() => ({})),
        ]);
        let status = null;
        try {
          status = await getCachedAccountStatus();
        } catch {}
        const plan = status?.state === 'signed_in'
          ? resolvePlanFromStatus(status)
          : (local?.yogiPlanIsPaid ? 'pro' : 'free');
        const isProOrMax = plan === 'pro' || plan === 'max';
        await syncPrimaryTeammateFromCharacter(sync?.yogiCharacter || null, {
          isProOrMax,
          locale: sync?.locale,
        });
        const teammates = await listTeammates({
          primaryCharacter: sync?.yogiCharacter || null,
          isProOrMax,
          locale: sync?.locale,
        });
        return {
          ok: true,
          data: {
            teammates,
            cap: getTeammateCapForPlan(plan),
            savedCap: plan === 'free' ? 1 : null,
            concurrencyCap: getConcurrencyCapForPlan(plan),
            plan,
          },
        };
      }

      case 'YOGI_TEAMMATES_CREATE': {
        const [sync, local] = await Promise.all([
          chrome.storage?.sync?.get?.(['locale']).catch(() => ({})),
          chrome.storage?.local?.get?.(['yogiPlanIsPaid']).catch(() => ({})),
        ]);
        let status = null;
        try {
          status = await getCachedAccountStatus();
        } catch {}
        const plan = status?.state === 'signed_in'
          ? resolvePlanFromStatus(status)
          : (local?.yogiPlanIsPaid ? 'pro' : 'free');
        const isProOrMax = plan === 'pro' || plan === 'max';
        const input = msg.teammate || msg.input || {
          name: msg.name,
          role: msg.role,
          instructions: msg.instructions,
          persona: msg.persona,
          shape: msg.shape,
          color: msg.color,
          eyes: msg.eyes,
          accessory: msg.accessory,
          tabGroupColor: msg.tabGroupColor,
          pinned: msg.pinned,
        };
        const teammate = await createTeammate(input, {
          plan,
          isProOrMax,
          locale: sync?.locale,
        });
        const all = await listTeammates({ isProOrMax, locale: sync?.locale }).catch(() => null);
        if (all) {
          chrome.runtime.sendMessage({
            type: 'YOGI_TEAMMATES_UPDATED',
            teammates: all,
            cap: getTeammateCapForPlan(plan),
            savedCap: plan === 'free' ? 1 : null,
            concurrencyCap: getConcurrencyCapForPlan(plan),
            plan,
          }).catch(() => {});
        }
        return { ok: true, data: teammate };
      }

      case 'YOGI_TEAMMATES_UPDATE': {
        const [sync, local] = await Promise.all([
          chrome.storage?.sync?.get?.(['locale']).catch(() => ({})),
          chrome.storage?.local?.get?.(['yogiPlanIsPaid']).catch(() => ({})),
        ]);
        const patch = msg.patch || msg.updates || {};
        const teammate = await updateTeammate(msg.id, patch, {
          isProOrMax: Boolean(local?.yogiPlanIsPaid),
          locale: sync?.locale,
        });
        const all = await listTeammates({ isProOrMax: Boolean(local?.yogiPlanIsPaid), locale: sync?.locale }).catch(() => null);
        if (all) {
          chrome.runtime.sendMessage({
            type: 'YOGI_TEAMMATES_UPDATED',
            teammates: all,
          }).catch(() => {});
        }
        return { ok: true, data: teammate };
      }

      case 'YOGI_TEAMMATES_DELETE': {
        const deleted = await deleteTeammate(msg.id);
        const all = await listTeammates().catch(() => null);
        if (all) {
          chrome.runtime.sendMessage({
            type: 'YOGI_TEAMMATES_UPDATED',
            teammates: all,
          }).catch(() => {});
        }
        return { ok: true, data: { deleted } };
      }

      case 'YOGI_DOWNLOAD_DATA_URL': {
        const rawUrl = typeof msg.dataUrl === 'string' ? msg.dataUrl.trim() : '';
        if (!rawUrl || !/^(?:data:|https?:\/\/|blob:)/i.test(rawUrl)) {
          throw new Error('다운로드할 파일 데이터가 올바르지 않아요.');
        }
        if (typeof chrome.downloads?.download !== 'function') {
          throw new Error('다운로드 권한을 사용할 수 없어요.');
        }
        const filename = sanitizeDownloadFilename(msg.filename);
        const downloadId = await chrome.downloads.download({
          url: rawUrl,
          filename,
          saveAs: Boolean(msg.saveAs),
        });
        return { ok: true, downloadId };
      }

      case 'YOGI_FOCUS_TAB': {
        const targetTabId = Number.isInteger(Number(msg.tabId)) ? Number(msg.tabId) : null;
        let targetWindowId = Number.isInteger(Number(msg.windowId)) ? Number(msg.windowId) : null;
        if (targetTabId !== null && targetWindowId === null) {
          const tab = await chrome.tabs.get(targetTabId).catch(() => null);
          if (Number.isInteger(tab?.windowId)) targetWindowId = tab.windowId;
        }
        if (targetWindowId !== null) {
          await chrome.windows?.update?.(targetWindowId, { focused: true }).catch(() => {});
        }
        if (targetTabId !== null) {
          await chrome.tabs?.update?.(targetTabId, { active: true }).catch(() => {});
        }
        return { ok: true, tabId: targetTabId, windowId: targetWindowId };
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

      // v2.7: Metadata-only Custom Pet IPC (ONLY write yogiActiveCustomPet when msg.pet?.dataUrl is present)
      case 'YOGI_CUSTOM_PET_CHANGED': {
        if (!msg.preserveLocalPet) {
          try {
            if (msg.pet?.dataUrl) {
              await chrome.storage?.local?.set?.({ yogiActiveCustomPet: msg.pet });
            } else if (msg.cleared === true || msg.pet === null) {
              await chrome.storage?.local?.remove?.('yogiActiveCustomPet');
            }
          } catch {}
        }
        const [local, sync] = await Promise.all([
          chrome.storage?.local?.get?.(['yogiActiveCustomPet', 'yogiPlanIsPaid']).catch(() => ({})),
          chrome.storage?.sync?.get?.(['yogiCharacter']).catch(() => ({})),
        ]);
        const resolvedPet = msg.cleared === true || msg.pet === null
          ? null
          : (msg.pet?.dataUrl ? msg.pet : (local?.yogiActiveCustomPet || msg.pet || null));
        const character = msg.character !== undefined ? (msg.character || null) : (sync?.yogiCharacter || null);
        const isProOrMax = msg.isProOrMax !== undefined ? Boolean(msg.isProOrMax) : Boolean(local?.yogiPlanIsPaid);
        await broadcastCustomPetUpdate({ customPet: resolvedPet, character, isProOrMax });
        return {
          ok: true,
          customPet: stripPetPayload(resolvedPet),
          character,
          isProOrMax,
        };
      }

      case 'YOGI_GET_ACTIVE_CUSTOM_PET': {
        const [local, sync] = await Promise.all([
          chrome.storage?.local?.get?.(['yogiActiveCustomPet', 'yogiPlanIsPaid']).catch(() => ({})),
          chrome.storage?.sync?.get?.(['yogiCharacter']).catch(() => ({})),
        ]);
        let isProOrMax = Boolean(local?.yogiPlanIsPaid);
        if (local?.yogiPlanIsPaid === undefined) {
          try {
            const status = await getCachedAccountStatus({ force: false });
            if (status?.state === 'signed_in') {
              isProOrMax = resolvePaidFromStatus(status);
            }
          } catch {}
        }
        return {
          ok: true,
          customPet: local?.yogiActiveCustomPet || null,
          character: sync?.yogiCharacter || null,
          isProOrMax,
        };
      }

      case 'YOGI_GET_CORNER_STATE': {
        let winId = sender?.tab?.windowId ?? msg.windowId;
        if (!Number.isInteger(winId) && senderTabId) {
          const tab = await chrome.tabs?.get?.(senderTabId).catch(() => null);
          winId = tab?.windowId;
        }
        const [local, sync] = await Promise.all([
          chrome.storage?.local?.get?.(['yogiActiveCustomPet', 'yogiPlanIsPaid', 'yogiCornerBottom']).catch(() => ({})),
          chrome.storage?.sync?.get?.(['cornerLauncherEnabled', 'locale', 'theme', 'yogiCharacter']).catch(() => ({})),
        ]);
        let isProOrMax = Boolean(local?.yogiPlanIsPaid);
        if (local?.yogiPlanIsPaid === undefined) {
          try {
            const status = await getCachedAccountStatus({ force: false });
            if (status?.state === 'signed_in') {
              isProOrMax = resolvePaidFromStatus(status);
            }
          } catch {}
        }
        const locale = await resolveLocalePref(sync?.locale);
        const rawBottom = Number(local?.yogiCornerBottom);
        const cornerBottom = Number.isFinite(rawBottom)
          ? Math.round(Math.max(16, Math.min(2000, rawBottom)))
          : 20;
        return {
          ok: true,
          enabled: sync?.cornerLauncherEnabled !== false,
          locale,
          theme: sync?.theme || 'system',
          cornerBottom,
          character: sync?.yogiCharacter || null,
          customPet: local?.yogiActiveCustomPet || null,
          isProOrMax,
          sidePanelOpen: isSidePanelOpenForWindow(winId),
        };
      }

      case 'YOGI_SET_CORNER_BOTTOM': {
        const raw = Number(msg.bottom);
        if (!Number.isFinite(raw)) {
          return { ok: false, code: 'invalid', error: 'Invalid corner bottom position' };
        }
        const clamped = Math.round(Math.max(16, Math.min(2000, raw)));
        await chrome.storage?.local?.set?.({ yogiCornerBottom: clamped }).catch(() => {});
        return { ok: true, bottom: clamped };
      }

      case 'YOGI_PAGE_SELECTION_CHANGED': {
        const tabId = Number.isInteger(sender?.tab?.id)
          ? sender.tab.id
          : (Number.isInteger(Number(msg.tabId)) ? Number(msg.tabId) : null);
        const windowId = Number.isInteger(sender?.tab?.windowId)
          ? sender.tab.windowId
          : (Number.isInteger(Number(msg.windowId)) ? Number(msg.windowId) : null);
        const text = typeof msg.text === 'string'
          ? msg.text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, 1200)
          : '';
        const url = typeof msg.url === 'string'
          ? msg.url.trim().slice(0, 1024)
          : String(sender?.tab?.url || '').slice(0, 1024);
        const title = typeof msg.title === 'string'
          ? msg.title.replace(/[\r\n\u0000-\u001F\u007F]+/g, ' ').trim().slice(0, 300)
          : String(sender?.tab?.title || '').slice(0, 300);

        if (tabId !== null) {
          if (!text) {
            activeTabSelections.delete(tabId);
          } else {
            activeTabSelections.set(tabId, {
              text,
              url,
              title,
              windowId,
              updatedAt: Date.now(),
            });
          }
        }

        const isActiveSender = sender?.tab ? Boolean(sender.tab.active) : Boolean(msg.active);
        if (isActiveSender) {
          chrome.runtime?.sendMessage?.({
            type: 'YOGI_PAGE_SELECTION_CHANGED',
            tabId,
            windowId,
            text,
            url,
            title,
          })?.catch?.(() => {});
        }
        return { ok: true };
      }

      case 'YOGI_GET_ACTIVE_PAGE_SELECTION': {
        let targetTabId = Number.isInteger(Number(msg.tabId)) ? Number(msg.tabId) : null;
        if (targetTabId === null) {
          let tabs = [];
          if (Number.isInteger(Number(msg.windowId))) {
            tabs = await chrome.tabs?.query?.({ active: true, windowId: Number(msg.windowId) }).catch(() => []) || [];
          } else {
            tabs = await chrome.tabs?.query?.({ active: true, lastFocusedWindow: true }).catch(() => []) || [];
            if (!tabs.length) {
              tabs = await chrome.tabs?.query?.({ active: true, currentWindow: true }).catch(() => []) || [];
            }
          }
          targetTabId = tabs?.[0]?.id ?? null;
        }
        const selection = targetTabId !== null ? (activeTabSelections.get(targetTabId) || null) : null;
        return { ok: true, selection };
      }

      case 'YOGI_GET_UPDATE_STATUS': {
        const currentVersion = String(chrome.runtime?.getManifest?.()?.version || '0.0.0').trim();
        const info = await resolveLatestVersionInfo({ force: Boolean(msg.force) });
        const latestVersion = info.latestVersion || currentVersion;
        const updateUrl = info.updateUrl || DEFAULT_UPDATE_URL;
        const updateAvailable = Boolean(info.latestVersion && compareSemver(currentVersion, info.latestVersion) < 0);
        const local = await chrome.storage?.local?.get?.(['yogiUpdateDismissedVersion', 'yogiUpdateDismissedAt']).catch(() => ({}));
        const dismissedAt = Number(local?.yogiUpdateDismissedAt);
        const snoozed = Boolean(
          updateAvailable &&
          local?.yogiUpdateDismissedVersion === latestVersion &&
          Number.isFinite(dismissedAt) &&
          (Date.now() - dismissedAt) < UPDATE_SNOOZE_MS
        );
        return {
          ok: true,
          currentVersion,
          latestVersion,
          updateUrl,
          updateAvailable,
          snoozed,
        };
      }

      case 'YOGI_DISMISS_UPDATE': {
        const version = String(msg.version || cachedVersionInfo.latestVersion || '').trim();
        await chrome.storage?.local?.set?.({
          yogiUpdateDismissedVersion: version,
          yogiUpdateDismissedAt: Date.now(),
        }).catch(() => {});
        return { ok: true, version };
      }

      case 'YOGI_GET_REFERRAL_SUMMARY': {
        const data = await getReferralSummary();
        return { ok: true, data };
      }

      case 'YOGI_CLAIM_REFERRAL': {
        const cleanCode = sanitizeReferralCode(msg.code);
        try {
          const data = await claimReferral(cleanCode);
          await chrome.storage?.local?.remove?.(PENDING_REF_CODE_KEY).catch(() => {});
          return { ok: true, data };
        } catch (err) {
          if (isTerminalReferralError(err)) {
            await chrome.storage?.local?.remove?.(PENDING_REF_CODE_KEY).catch(() => {});
          }
          throw err;
        }
      }

      case 'YOGI_SAVE_PENDING_REF_CODE': {
        const cleanCode = sanitizeReferralCode(msg.code);
        if (cleanCode) {
          await chrome.storage?.local?.set?.({ [PENDING_REF_CODE_KEY]: cleanCode }).catch(() => {});
        } else {
          await chrome.storage?.local?.remove?.(PENDING_REF_CODE_KEY).catch(() => {});
        }
        return { ok: true, code: cleanCode || null };
      }

      case 'YOGI_GET_QUOTA_EXHAUSTED': {
        const local = await chrome.storage?.local?.get?.([LAST_QUOTA_EXHAUSTED_KEY]).catch(() => ({}));
        return { ok: true, data: local?.[LAST_QUOTA_EXHAUSTED_KEY] || null };
      }

      case 'YOGI_DISMISS_QUOTA_EXHAUSTED': {
        await chrome.storage?.local?.remove?.(LAST_QUOTA_EXHAUSTED_KEY).catch(() => {});
        return { ok: true };
      }

      case 'YOGI_GET_SIDEPANEL_STATE': {
        let winId = sender?.tab?.windowId ?? msg.windowId;
        if (!Number.isInteger(winId) && senderTabId) {
          const tab = await chrome.tabs.get(senderTabId).catch(() => null);
          winId = tab?.windowId;
        }
        const open = Boolean(Number.isInteger(winId) && (sidePanelPortsByWindow.get(winId)?.size || 0) > 0);
        return { ok: true, open, windowId: Number.isInteger(winId) ? winId : null };
      }

      case 'YOGI_OPEN_FROM_CORNER': {
        let winId = sender?.tab?.windowId ?? msg.windowId;
        if (!Number.isInteger(winId) && senderTabId) {
          const tab = await chrome.tabs.get(senderTabId).catch(() => null);
          winId = tab?.windowId;
        }
        const trackedPorts = Number.isInteger(winId) ? sidePanelPortsByWindow.get(winId) : null;
        if (trackedPorts && trackedPorts.size > 0) {
          await Promise.resolve(chrome.sidePanel?.close?.({ windowId: winId })).catch(() => {});
          for (const port of [...trackedPorts]) {
            try {
              port.postMessage({ type: 'YOGI_CLOSE_SIDEPANEL', windowId: winId });
            } catch {}
          }
          return { ok: true, action: 'closed' };
        }
        if (chrome.sidePanel?.open && Number.isInteger(winId)) {
          await chrome.sidePanel.open({ windowId: winId }).catch(async () => {
            if (senderTabId) await ensureMounted(senderTabId, { expand: true, hidePanel: false });
          });
          return { ok: true, action: 'opened' };
        }
        if (senderTabId) {
          await ensureMounted(senderTabId, { expand: true, hidePanel: false });
        }
        return { ok: true, action: 'opened' };
      }

      case 'YOGI_GET_PAGE_CONTEXT': {
        const targetTabId = msg.tabId
          || sender?.tab?.id
          || (await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []))[0]?.id;
        const tab = targetTabId ? await chrome.tabs.get(targetTabId).catch(() => null) : null;
        if (!tab || isRestrictedUrl(tab.url)) {
          return {
            ok: true,
            data: {
              url: tab?.url || '',
              title: tab?.title || '',
              restricted: true,
            },
          };
        }

        const fromContent = await chrome.tabs.sendMessage(targetTabId, {
          type: 'YOGI_GET_PAGE_CONTEXT',
        }).catch(() => null);
        const rawCtx = fromContent?.data && typeof fromContent.data === 'object'
          ? fromContent.data
          : fromContent;
        if (rawCtx && typeof rawCtx === 'object' && !rawCtx.error && (rawCtx.url || rawCtx.title || Array.isArray(rawCtx.topActions))) {
          return {
            ok: true,
            data: {
              ...rawCtx,
              url: rawCtx.url || tab.url || '',
              title: rawCtx.title || tab.title || '',
              restricted: Boolean(rawCtx.restricted),
            },
          };
        }

        if (chrome.scripting?.executeScript) {
          try {
            const results = await chrome.scripting.executeScript({
              target: { tabId: targetTabId },
              func: extractLightweightPageContext,
            });
            const extracted = results?.[0]?.result;
            if (extracted && typeof extracted === 'object') {
              return {
                ok: true,
                data: {
                  ...extracted,
                  url: extracted.url || tab.url || '',
                  title: extracted.title || tab.title || '',
                  restricted: false,
                },
              };
            }
          } catch {
            // Host permission not granted or transient navigation error -> graceful fallback below
          }
        }

        return {
          ok: true,
          data: {
            url: tab.url || '',
            title: tab.title || '',
            restricted: false,
          },
        };
      }

      case 'YOGI_LIST_OPEN_TABS': {
        const queryFilter = Number.isInteger(msg.windowId)
          ? { windowId: msg.windowId }
          : { currentWindow: true };
        const rawTabs = await chrome.tabs.query(queryFilter).catch(() => []);
        const tabs = (rawTabs || []).map((t) => ({
          id: t.id,
          title: String(t.title || '').slice(0, 120),
          url: String(t.url || '').slice(0, 500),
          favIconUrl: typeof t.favIconUrl === 'string' ? t.favIconUrl : '',
          active: Boolean(t.active),
          restricted: isRestrictedUrl(t.url),
        }));
        return { ok: true, data: tabs };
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
        const targetTabId = senderTabId || (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id || null;
        const canSpawnWithoutTab = msg.executionMode === 'background'
          || msg.selectedTool === 'web_search'
          || (msg.teammateId && msg.teammateId !== 'tm_default');
        if (!targetTabId && !canSpawnWithoutTab) throw new Error('활성 탭을 찾지 못했어요.');
        const fromContentPanel = Boolean(sender?.tab?.id && !msg.fromSidePanel);
        void advanceFirstUseGuideStep(3);
        return {
          ok: true,
          data: await startTask({
            tabId: targetTabId,
            goal: msg.goal,
            conversationId: msg.conversationId || null,
            hideOnPagePanel: !fromContentPanel,
            teammateId: msg.teammateId || null,
            activeTeammateId: msg.activeTeammateId || null,
            executionMode: msg.executionMode || null,
            attachments: msg.attachments || null,
            forceBrowserSearch: Boolean(msg.forceBrowserSearch),
            selectedTool: msg.selectedTool || null,
            pageQuote: msg.pageQuote || null,
          }),
        };
      }

      case 'YOGI_FOLLOW_UP': {
        const targetTabId = senderTabId || (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id || null;
        const fromContentPanel = Boolean(sender?.tab?.id && !msg.fromSidePanel);
        return {
          ok: true,
          data: await followUp({
            taskId: msg.taskId || null,
            tabId: targetTabId,
            goal: msg.goal || msg.text || '',
            conversationId: msg.conversationId || null,
            hideOnPagePanel: !fromContentPanel,
            teammateId: msg.teammateId || null,
            activeTeammateId: msg.activeTeammateId || null,
            executionMode: msg.executionMode || null,
            attachments: msg.attachments || null,
            forceBrowserSearch: Boolean(msg.forceBrowserSearch),
            selectedTool: msg.selectedTool || null,
            pageQuote: msg.pageQuote || null,
          }),
        };
      }

      case 'YOGI_PAUSE_TASK':
        return { ok: true, data: await pauseTask({ taskId: msg.taskId, tabId: senderTabId, reason: msg.reason || 'user' }) };

      case 'YOGI_RESUME_TASK':
        return { ok: true, data: await resumeTask({ taskId: msg.taskId, tabId: senderTabId }) };

      case 'YOGI_RESUME_AFTER_PERMISSION': {
        await syncCornerLauncherRegistration().catch(() => {});
        await syncVaultCaptureRegistration().catch(() => {});
        return {
          ok: true,
          data: await resumeTaskAfterPermission({
            taskId: msg.taskId,
            tabId: msg.tabId || senderTabId,
          }),
        };
      }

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
            surface: voiceSurface,
            muted: voiceMuted,
            error: voiceLastError,
          },
        };

      case 'YOGI_VOICE_START': {
        void advanceFirstUseGuideStep(3);
        const requestedSurface = msg.surface === 'bottom_bar' ? 'bottom_bar' : 'sidepanel';
        await startVoiceSessionForTab(senderTabId || null, { surface: requestedSurface });
        return { ok: true, surface: voiceSurface };
      }

      case 'YOGI_OPEN_SIDEPANEL_FROM_VOICE': {
        let winId = sender?.tab?.windowId ?? msg.windowId ?? voiceActiveWindowId;
        if (!Number.isInteger(winId) && senderTabId) {
          const tab = await chrome.tabs.get(senderTabId).catch(() => null);
          winId = tab?.windowId;
        }
        voiceSurface = 'sidepanel';
        await setVoiceToolbarBadge(false);
        if (voiceSessionState !== 'idle') {
          void notifyVoiceListeners({
            state: voiceSessionState,
            muted: voiceMuted,
            surface: 'sidepanel',
            handoff: true,
          });
        }
        if (chrome.sidePanel?.open && Number.isInteger(winId)) {
          await chrome.sidePanel.open({ windowId: winId }).catch(async () => {
            if (senderTabId) await ensureMounted(senderTabId, { expand: true, hidePanel: false });
          });
          return { ok: true, action: 'opened', surface: 'sidepanel' };
        }
        if (senderTabId) {
          await ensureMounted(senderTabId, { expand: true, hidePanel: false });
        }
        return { ok: true, action: 'opened', surface: 'sidepanel' };
      }

      case 'YOGI_WAKEWORD_ENABLE': {
        clearWakeWordResumeTimer();
        await chrome.storage?.sync?.set?.({ wakeWordEnabled: true }).catch(() => {});
        return await startWakeWordListening({ locale: msg.locale });
      }

      case 'YOGI_WAKEWORD_DISABLE': {
        clearWakeWordResumeTimer();
        await chrome.storage?.sync?.set?.({ wakeWordEnabled: false }).catch(() => {});
        await stopWakeWordListening({ closeIfIdle: true });
        return { ok: true, state: 'off' };
      }

      case 'YOGI_GET_WAKEWORD_STATE': {
        const sync = await chrome.storage?.sync?.get?.(['wakeWordEnabled']).catch(() => ({}));
        return {
          ok: true,
          data: {
            enabled: Boolean(sync?.wakeWordEnabled),
            state: wakeWordState,
            ...(wakeWordError ? { error: wakeWordError } : {}),
          },
        };
      }

      case 'OFFSCREEN_WAKEWORD_STATE': {
        if (typeof msg.state === 'string') {
          wakeWordState = msg.state;
        }
        wakeWordError = msg.error || '';
        void broadcastWakeWordEvent();
        return { ok: true };
      }

      case 'OFFSCREEN_WAKEWORD_AUDIO_BURST':
      case 'YOGI_WAKEWORD_CHECK': {
        const signedIn = await hasSignedInSession().catch(() => false);
        if (!signedIn) {
          return { ok: false, code: 'login', transcript: '' };
        }
        const resolvedLocale = await resolveLocalePref(msg.locale);
        const res = await requestWakeWordCheck({
          audioBase64: msg.audioBase64,
          mimeType: msg.mimeType || 'audio/webm',
          locale: resolvedLocale,
        });
        return { ok: true, transcript: res?.transcript || '' };
      }

      case 'OFFSCREEN_WAKEWORD_DETECTED': {
        clearWakeWordResumeTimer();
        wakeWordState = 'paused_for_voice';
        wakeWordError = '';

        let status = null;
        try {
          status = await getCachedAccountStatus();
        } catch {}

        if (status?.state !== 'signed_in') {
          wakeWordState = 'permission_required';
          wakeWordError = 'sign_in_required';
          await broadcastWakeWordEvent();
          return { ok: false, code: 'login', state: wakeWordState };
        }

        await broadcastWakeWordEvent(true);
        const [activeTab] = await chrome.tabs?.query?.({ active: true, lastFocusedWindow: true }).catch(() => []);
        const activeWindowId = Number.isInteger(activeTab?.windowId) ? activeTab.windowId : null;
        const sidePanelOpen = isSidePanelOpenForWindow(activeWindowId);
        const targetSurface = sidePanelOpen ? 'sidepanel' : 'bottom_bar';

        // Never call chrome.sidePanel.open() from an async wake-word message.
        // Route to 'sidepanel' when already open, or 'bottom_bar' when closed.
        await startVoiceSessionForTab(activeTab?.id || null, {
          surface: targetSurface,
          windowId: activeWindowId,
        });
        return { ok: true, surface: targetSurface };
      }

      case 'YOGI_VOICE_PREVIEW': {
        const voice = typeof msg.voice === 'string' && msg.voice.trim() ? msg.voice.trim() : 'gentle';
        const resolvedLocale = await resolveLocalePref(msg.locale);
        const cacheKey = `${voice}:${resolvedLocale}`;
        if (voicePreviewCache.has(cacheKey)) {
          return { ok: true, ...voicePreviewCache.get(cacheKey), cached: true };
        }
        try {
          const signedIn = await hasSignedInSession().catch(() => false);
          if (!signedIn) {
            return { ok: false, offlineFallback: true, code: 'login' };
          }
          const preview = await requestVoicePreview({ voice, locale: resolvedLocale });
          if (!preview?.audioBase64) {
            return { ok: false, offlineFallback: true, code: 'empty_audio' };
          }
          const entry = {
            voice: preview.voice || voice,
            openaiVoice: preview.openaiVoice || '',
            mimeType: preview.mimeType || 'audio/mpeg',
            audioBase64: preview.audioBase64,
          };
          if (voicePreviewCache.size >= 32) {
            const oldest = voicePreviewCache.keys().next().value;
            if (oldest) voicePreviewCache.delete(oldest);
          }
          voicePreviewCache.set(cacheKey, entry);
          return { ok: true, ...entry, cached: false };
        } catch (err) {
          return {
            ok: false,
            offlineFallback: true,
            code: err?.code || 'network',
            error: err?.message || '',
          };
        }
      }

      case 'YOGI_VAULT_LIST': {
        if (typeof sender?.url !== 'string' || !sender.url.startsWith('chrome-extension://')) {
          return { ok: false, code: 'forbidden', error: 'Unauthorized sender' };
        }
        return { ok: true, entries: await listVaultEntries() };
      }

      case 'YOGI_VAULT_SAVE': {
        if (typeof sender?.url !== 'string' || !sender.url.startsWith('chrome-extension://')) {
          return { ok: false, code: 'forbidden', error: 'Unauthorized sender' };
        }
        const entry = await saveVaultEntry(msg.entry || msg);
        return { ok: true, entry };
      }

      case 'YOGI_VAULT_DELETE': {
        if (typeof sender?.url !== 'string' || !sender.url.startsWith('chrome-extension://')) {
          return { ok: false, code: 'forbidden', error: 'Unauthorized sender' };
        }
        return { ok: true, deleted: await deleteVaultEntry(msg.id) };
      }

      case 'YOGI_VAULT_GET_FOR_EDIT': {
        if (typeof sender?.url !== 'string' || !sender.url.startsWith('chrome-extension://')) {
          return { ok: false, code: 'forbidden', error: 'Unauthorized sender' };
        }
        const entry = await getVaultEntryForEdit(msg.id);
        return { ok: true, entry };
      }

      case 'YOGI_VAULT_OFFER_SAVE': {
        pruneExpiredVaultOffers();
        if (sender?.tab?.url && !isAllowedVaultOriginUrl(sender?.tab?.url)) {
          return { ok: false, code: 'forbidden', message: 'HTTPS 환경에서만 안전하게 저장할 수 있어요.' };
        }
        if (sender?.url && !sender.url.startsWith('chrome-extension://') && !isAllowedVaultOriginUrl(sender.url)) {
          return { ok: false, code: 'forbidden', message: 'HTTPS 환경에서만 안전하게 저장할 수 있어요.' };
        }
        const originUrl = sender?.tab?.url || msg.origin || sender?.url || '';
        const tabId = Number.isInteger(sender?.tab?.id) ? sender.tab.id : (Number.isInteger(msg.tabId) ? msg.tabId : null);
        if (!isAllowedVaultOriginUrl(originUrl) || !tabId) {
          return { ok: false, code: 'forbidden', error: 'Invalid Vault capture origin or tab' };
        }
        const domain = normalizeVaultDomain(sender?.tab?.url || msg.domain || originUrl);
        const username = String(msg.username || '').trim();
        const password = typeof msg.password === 'string' ? msg.password : '';
        if (!domain || !username || !password) {
          return { ok: true, skipped: 'incomplete' };
        }
        if (await isDomainExcludedFromVault(domain)) {
          return { ok: true, skipped: 'excluded' };
        }
        const matchState = await findMatchingVaultCredentialState(domain, username, password);
        if (matchState.status === 'exact_match') {
          return { ok: true, skipped: 'exact_match' };
        }
        const offerId = typeof crypto?.randomUUID === 'function'
          ? `voffer_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`
          : `voffer_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const isUpdate = matchState.status === 'update';
        const usernameMasked = maskUsernameForPrompt(username);
        const offer = {
          domain,
          origin: originUrl,
          username,
          password,
          usernameMasked,
          isUpdate,
          matchingId: matchState.matchingId || null,
          tabId,
          createdAt: Date.now(),
        };
        pendingVaultSaveOffers.set(offerId, offer);
        postLoginTabs.set(tabId, { offerId, expiresAt: Date.now() + POST_LOGIN_REDIRECT_TTL_MS });
        await deliverVaultSavePromptToTab(tabId, offerId, offer);
        return { ok: true, offerId, isUpdate, domain, usernameMasked };
      }

      case 'YOGI_VAULT_CONFIRM_SAVE': {
        pruneExpiredVaultOffers();
        const isValidSender = Boolean(sender?.tab?.id) ||
          (typeof sender?.url === 'string' && sender.url.startsWith('chrome-extension://'));
        if (!isValidSender) {
          return { ok: false, code: 'forbidden', error: 'Unauthorized sender' };
        }
        const offerId = typeof msg.offerId === 'string' ? msg.offerId.trim() : '';
        const offer = offerId ? pendingVaultSaveOffers.get(offerId) : null;
        if (!offer) {
          return { ok: false, expired: true };
        }
        pendingVaultSaveOffers.delete(offerId);
        clearPostLoginOffer(offerId);
        const entry = await saveVaultEntry({
          ...(offer.isUpdate && offer.matchingId ? { id: offer.matchingId } : {}),
          label: offer.domain,
          domain: offer.domain,
          username: offer.username,
          password: offer.password,
        });
        return { ok: true, entry };
      }

      case 'YOGI_VAULT_DISMISS_SAVE': {
        const isValidSender = Boolean(sender?.tab?.id) ||
          (typeof sender?.url === 'string' && sender.url.startsWith('chrome-extension://'));
        if (!isValidSender) {
          return { ok: false, code: 'forbidden', error: 'Unauthorized sender' };
        }
        const offerId = typeof msg.offerId === 'string' ? msg.offerId.trim() : '';
        if (offerId) {
          pendingVaultSaveOffers.delete(offerId);
          clearPostLoginOffer(offerId);
        }
        return { ok: true };
      }

      case 'YOGI_VAULT_EXCLUDE_DOMAIN': {
        const isValidSender = Boolean(sender?.tab?.id) ||
          (typeof sender?.url === 'string' && sender.url.startsWith('chrome-extension://'));
        if (!isValidSender) {
          return { ok: false, code: 'forbidden', error: 'Unauthorized sender' };
        }
        const offerId = typeof msg.offerId === 'string' ? msg.offerId.trim() : '';
        const offer = offerId ? pendingVaultSaveOffers.get(offerId) : null;
        const targetDomain = msg.domain || offer?.domain || sender?.tab?.url || '';
        if (offerId) {
          pendingVaultSaveOffers.delete(offerId);
          clearPostLoginOffer(offerId);
        }
        const domains = await excludeVaultDomain(targetDomain);
        return { ok: true, domains };
      }

      case 'YOGI_VAULT_LIST_EXCLUDED': {
        if (typeof sender?.url !== 'string' || !sender.url.startsWith('chrome-extension://')) {
          return { ok: false, code: 'forbidden', error: 'Unauthorized sender' };
        }
        return { ok: true, domains: await listExcludedVaultDomains() };
      }

      case 'YOGI_VAULT_REMOVE_EXCLUDED': {
        if (typeof sender?.url !== 'string' || !sender.url.startsWith('chrome-extension://')) {
          return { ok: false, code: 'forbidden', error: 'Unauthorized sender' };
        }
        const domains = await removeExcludedVaultDomain(msg.domain);
        return { ok: true, domains };
      }

      case 'YOGI_ACCESS_LOG_LIST': {
        if (typeof sender?.url !== 'string' || !sender.url.startsWith('chrome-extension://')) {
          return { ok: false, code: 'forbidden', error: 'Unauthorized sender' };
        }
        const entries = await listAccessLog({ days: msg.days || 365, limit: msg.limit || 500 });
        const locale = msg.locale === 'en' ? 'en' : 'ko';
        const lockState = await getVaultLockState();
        const lockCheck = isVaultCurrentlyLocked(lockState);
        const summary7d = summarizeAccessLog7d(entries);
        const grouped = groupAccessLogByDay(entries, locale);
        return {
          ok: true,
          entries,
          summary7d,
          grouped,
          lockState: { ...lockState, locked: lockCheck.locked, reason: lockCheck.reason },
          data: {
            entries,
            summary7d,
            days: grouped,
            grouped,
            lockState: { ...lockState, locked: lockCheck.locked, reason: lockCheck.reason },
          },
        };
      }

      case 'YOGI_ACCESS_LOG_CLEAR': {
        if (typeof sender?.url !== 'string' || !sender.url.startsWith('chrome-extension://')) {
          return { ok: false, code: 'forbidden', error: 'Unauthorized sender' };
        }
        await clearAccessLog();
        return { ok: true };
      }

      case 'YOGI_VAULT_LOCK_GET': {
        if (typeof sender?.url !== 'string' || !sender.url.startsWith('chrome-extension://')) {
          return { ok: false, code: 'forbidden', error: 'Unauthorized sender' };
        }
        const lockState = await getVaultLockState();
        const lockCheck = isVaultCurrentlyLocked(lockState);
        const payload = { ...lockState, locked: lockCheck.locked, reason: lockCheck.reason };
        return { ok: true, lockState: payload, data: payload };
      }

      case 'YOGI_VAULT_LOCK_SET_DAYS': {
        if (typeof sender?.url !== 'string' || !sender.url.startsWith('chrome-extension://')) {
          return { ok: false, code: 'forbidden', error: 'Unauthorized sender' };
        }
        const lockState = await setVaultAutoLockDays(msg.days);
        const lockCheck = isVaultCurrentlyLocked(lockState);
        const payload = { ...lockState, locked: lockCheck.locked, reason: lockCheck.reason };
        return { ok: true, lockState: payload, data: payload };
      }

      case 'YOGI_VAULT_LOCK_SET_MANUAL': {
        if (typeof sender?.url !== 'string' || !sender.url.startsWith('chrome-extension://')) {
          return { ok: false, code: 'forbidden', error: 'Unauthorized sender' };
        }
        const lockState = await setVaultManualLocked(Boolean(msg.locked));
        const lockCheck = isVaultCurrentlyLocked(lockState);
        const payload = { ...lockState, locked: lockCheck.locked, reason: lockCheck.reason };
        return { ok: true, lockState: payload, data: payload };
      }

      case 'YOGI_MEMORY_LIST': {
        if (typeof sender?.url !== 'string' || !sender.url.startsWith('chrome-extension://')) {
          return { ok: false, code: 'forbidden', error: 'Unauthorized sender' };
        }
        const raw = await listAllMemories();
        const notes = Array.isArray(raw?.notes) ? raw.notes : [];
        const sites = Array.isArray(raw?.sites) ? raw.sites : [];
        return {
          ok: true,
          notes,
          sites,
          data: { userNotes: notes, notes, siteMemories: sites, sites },
        };
      }

      case 'YOGI_MEMORY_UPSERT':
      case 'YOGI_MEMORY_UPSERT_NOTE': {
        if (typeof sender?.url !== 'string' || !sender.url.startsWith('chrome-extension://')) {
          return { ok: false, code: 'forbidden', error: 'Unauthorized sender' };
        }
        const note = await upsertUserMemoryNote({ id: msg.id || null, text: msg.text || '', category: msg.category || 'preference' });
        return { ok: Boolean(note), note };
      }

      case 'YOGI_MEMORY_DELETE':
      case 'YOGI_MEMORY_DELETE_NOTE': {
        if (typeof sender?.url !== 'string' || !sender.url.startsWith('chrome-extension://')) {
          return { ok: false, code: 'forbidden', error: 'Unauthorized sender' };
        }
        const removed = await deleteUserMemoryNote(msg.id);
        return { ok: true, removed };
      }

      case 'YOGI_MEMORY_UPDATE_SITE': {
        if (typeof sender?.url !== 'string' || !sender.url.startsWith('chrome-extension://')) {
          return { ok: false, code: 'forbidden', error: 'Unauthorized sender' };
        }
        const record = await updateSiteMemoryNote(msg.host || msg.domain, msg.summary || msg.notes);
        return { ok: Boolean(record), record };
      }

      case 'YOGI_MEMORY_SITE_DELETE':
      case 'YOGI_MEMORY_DELETE_SITE': {
        if (typeof sender?.url !== 'string' || !sender.url.startsWith('chrome-extension://')) {
          return { ok: false, code: 'forbidden', error: 'Unauthorized sender' };
        }
        const removed = await clearSiteMemory(msg.host || msg.domain);
        return { ok: true, removed };
      }

      case 'YOGI_MEMORY_CLEAR_ALL': {
        if (typeof sender?.url !== 'string' || !sender.url.startsWith('chrome-extension://')) {
          return { ok: false, code: 'forbidden', error: 'Unauthorized sender' };
        }
        await clearAllMemories();
        return { ok: true };
      }

      case 'YOGI_CLAIM_ONBOARDING_BONUS': {
        if (typeof sender?.url !== 'string' || !sender.url.startsWith('chrome-extension://')) {
          return { ok: false, code: 'forbidden', error: 'Unauthorized sender' };
        }
        try {
          const bonus = await claimOnboardingBonus();
          return { ok: true, ...bonus };
        } catch (err) {
          return { ok: false, error: err?.message || 'bonus_failed' };
        }
      }

      case 'YOGI_START_FIRST_USE_GUIDE': {
        const locale = await resolveLocalePref();
        const targetTab = await resolveGuideTargetTab({
          tabId: msg.tabId,
          url: msg.url,
          locale,
          openNewTab: Boolean(msg.openNewTab),
        });
        const hasOriginPerm = await hasTabOriginPermission(targetTab?.url || msg.url);
        const initialStep = hasOriginPerm ? 1 : 2;
        const guide = {
          active: true,
          step: initialStep,
          targetTabId: targetTab?.id ?? null,
          completedAt: null,
          dismissed: false,
        };
        await chrome.storage?.local?.set?.({ [FIRST_USE_GUIDE_KEY]: guide }).catch(() => {});
        if (!hasOriginPerm && targetTab?.windowId && chrome.sidePanel?.open) {
          chrome.sidePanel.open({ windowId: targetTab.windowId }).catch(() => {});
        }
        await syncFirstUseGuide(guide, {
          tabIdOverride: targetTab?.id ?? null,
          injectIfNeeded: hasOriginPerm,
        });
        return { ok: true, data: guide };
      }

      case 'YOGI_FIRST_USE_GUIDE_UPDATE': {
        const local = await chrome.storage?.local?.get?.([FIRST_USE_GUIDE_KEY]).catch(() => ({}));
        const current = local?.[FIRST_USE_GUIDE_KEY] || {
          active: false,
          step: 1,
          targetTabId: null,
          completedAt: null,
          dismissed: false,
        };
        let nextGuide = { ...current };
        if (msg.dismissed) {
          nextGuide = {
            ...current,
            active: false,
            dismissed: true,
          };
        } else if (msg.completed) {
          nextGuide = {
            ...current,
            active: false,
            step: 4,
            completedAt: Date.now(),
            dismissed: false,
          };
        } else if (Number.isInteger(Number(msg.step))) {
          nextGuide = {
            ...current,
            active: true,
            step: Number(msg.step),
          };
        }
        await chrome.storage?.local?.set?.({ [FIRST_USE_GUIDE_KEY]: nextGuide }).catch(() => {});
        await syncFirstUseGuide(nextGuide, { injectIfNeeded: Boolean(nextGuide.active && [1, 3, 4].includes(nextGuide.step)) });
        return { ok: true, data: nextGuide };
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
            await setVoiceToolbarBadge(false);
            await closeOrResumeOffscreenAfterVoice();
            return { ok: true };
          }
          const prevTabId = voiceActiveTabId;
          const prevSurface = voiceSurface;
          voiceSessionState = 'idle';
          voiceSurface = 'sidepanel';
          voiceActiveWindowId = null;
          voiceMuted = false;
          await setVoiceToolbarBadge(false);
          await notifyVoiceListeners({
            state: 'ended',
            surface: prevSurface,
            muted: false,
            error: msg.error,
          }, prevTabId);
          await closeOrResumeOffscreenAfterVoice();
          return { ok: true };
        }
        if (msg.state === 'error') {
          const prevTabId = voiceActiveTabId;
          const prevSurface = voiceSurface;
          voiceSessionState = 'idle';
          voiceSurface = 'sidepanel';
          voiceActiveWindowId = null;
          voiceMuted = false;
          voiceLastError = msg.error || '';
          await setVoiceToolbarBadge(false);
          await notifyVoiceListeners({
            state: 'error',
            surface: prevSurface,
            muted: false,
            error: msg.error,
          }, prevTabId);
          await closeOrResumeOffscreenAfterVoice();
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
    .catch((err) => sendResponse({
      ok: false,
      code: err?.code || 'error',
      error: err?.message || '오류가 발생했어요.',
      ...(Number.isInteger(err?.status) ? { status: err.status } : {}),
      ...(err?.quotaState !== undefined ? { quotaState: err.quotaState } : {}),
      ...(err?.reason !== undefined ? { reason: err.reason } : {}),
      ...(err?.usagePeriod !== undefined ? { usagePeriod: err.usagePeriod } : {}),
      ...(err?.limitingBucket !== undefined ? { limitingBucket: err.limitingBucket } : {}),
      ...(err?.feature !== undefined ? { feature: err.feature } : {}),
      ...(err?.plan !== undefined ? { plan: err.plan } : {}),
      ...(err?.isPaid !== undefined ? { isPaid: Boolean(err.isPaid) } : {}),
      ...(err?.trial !== undefined ? { trial: Boolean(err.trial) } : {}),
      ...(err?.resetsAt !== undefined ? { resetsAt: err.resetsAt } : {}),
      ...(err?.weeklyResetsAt !== undefined ? { weeklyResetsAt: err.weeklyResetsAt } : {}),
      ...(err?.monthlyResetsAt !== undefined ? { monthlyResetsAt: err.monthlyResetsAt } : {}),
      ...(Array.isArray(err?.topupPacks) ? { topupPacks: err.topupPacks } : {}),
      ...(err?.cap !== undefined ? { cap: err.cap } : {}),
      ...(err?.used !== undefined ? { used: err.used } : {}),
      ...(err?.limit !== undefined ? { limit: err.limit } : {}),
      ...(err?.requiresUpgrade !== undefined ? { requiresUpgrade: Boolean(err.requiresUpgrade) } : {}),
    }));

  return true;
});
