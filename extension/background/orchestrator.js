// Persistent, Service-Worker-resilient Multi-Task Agentic Orchestrator v2.4.
// Features:
// - Persistent Grok-Bot Teammate Registry integration (Free: 1, Pro: 2, Max: 6) + legacy TEAMMATE_ROSTER compat
// - Automatic HeyClicky-style Foreground vs Background task classification + non-intrusive background tab execution
// - Free daily background task quota + OS Desktop Notifications (chrome.notifications) on completion/approval/error
// - File Creation (create_file), OpenAI Code Interpreter (generate_rich_file), and OpenAI Image Generation (generate_image)
// - Chrome Tab Groups ("요기" / "Yogi") + live Tab Favicon Character Badge sync
// - Aside-style stepDelta perception diffing + per-step SoM vision (skipped safely on unfocused background tabs)
// - Inline same-step CDP fallback + Hard Anti-Loop Breaker

import {
  claimOnboardingBonus,
  fetchAccountStatus,
  requestAgentStep,
  requestCheckFeatureQuota,
  requestCodeInterpreter,
  requestGenerateImage,
  requestWebSearch,
  updateRemoteProfile,
} from './api.js';
import {
  appendAccessLog,
  extractAccessDomain,
} from './access-log.js';
import {
  buildActionFingerprint,
  buildDiagnosticRecoveryHint,
  checkDuplicateBeforeExecute,
  detectDuplicateQuestion,
  evaluateCircuitBreaker,
  evaluateConcurrencyAllowance,
  isRestrictedUrl,
} from './anti-loop.js';
import { cdpClick, cdpDrag, cdpDrawStrokes, cdpHover, cdpPressKey, cdpTypeText } from './debugger-input.js';
import { sanitizeAttachmentsForRequest, sanitizeAttachmentsForStorage } from './attachments.js';
import { getConversationThread, saveConversationThread } from './history.js';
import { evaluateActionSafety, extractCheckoutSnapshot, isConsequentialElement } from './safety.js';
import { distillTaskIntoSiteMemory, getSiteMemoryForUrl } from './site-memory.js';
import { syncToolbarIcon } from './icon-sync.js';
import {
  DEFAULT_TEAMMATE_ID,
  getTeammate,
  syncPrimaryTeammateFromCharacter,
  updateTeammate,
} from './teammates.js';
import { decryptVaultEntryForDomain, getMatchingVaultMetadata, scrubSecretsFromText } from './vault.js';

const STORE_KEY = 'yogiV21TasksStore';
const NOTIFICATION_STORE_KEY = 'yogiNotificationTargets';
const CONTENT_FILES = [
  'i18n/ko.js',
  'i18n/en.js',
  'i18n/index.js',
  'ui/markdown.js',
  'ui/theme-sync.js',
  'content/pet-renderer.js',
  'content/observer.js',
  'content/som-overlay.js',
  'content/overlay-cursor.js',
  'content/executor.js',
  'content/voice-client.js',
  'content/companion-panel.js',
  'content/vault-capture.js',
  'content/selection-quote.js',
  'content/index.js',
];

const LAST_QUOTA_EXHAUSTED_KEY = 'yogiLastQuotaExhausted';
const loopControllers = new Map(); // taskId -> AbortController
const runningLoops = new Set(); // taskId
const pendingLoopRestart = new Set(); // taskId -> restart queued if previous runLoop is still winding down
const yogiTabGroupIdByWindow = new Map(); // windowId -> groupId
const notificationTargets = new Map(); // notifId -> { taskId, tabId, windowId, teammateId }
let notificationClickRegistered = false;
let storeCache = null;
let storeMutex = Promise.resolve();
let cachedConcurrencyCap = { value: 1, plan: 'free', fetchedAt: 0 };
let cachedAccountStatus = {
  plan: 'free',
  isPaid: false,
  trial: false,
  trialEligible: false,
  currency: null,
  topupPacks: [],
  fetchedAt: 0,
};

const VALID_TAB_GROUP_COLORS = new Set(['grey', 'blue', 'red', 'yellow', 'green', 'pink', 'purple', 'cyan', 'orange']);
const TAB_GROUP_COLOR_CYCLE = ['purple', 'blue', 'cyan', 'green', 'orange', 'pink'];
const ACTIVE_TEAMMATE_STATUSES = new Set(['running', 'awaiting_approval', 'awaiting_permission', 'paused']);
const RUNNING_OR_WAITING_STATUSES = new Set(['running', 'awaiting_approval', 'awaiting_permission']);
const NON_VISUAL_SKIP_TOOLS = new Set(['web_search', 'wait', 'create_file', 'generate_rich_file', 'generate_image']);
const VALID_SELECTED_TOOLS = new Set(['web_search', 'browser_auto', 'draw_annotate', 'create_file', 'generate_image']);
const VALID_ANNOTATION_AUTO_FADE_MS = new Set([0, 2000, 4000, 8000]);
const QUOTA_EXHAUSTED_CODES = new Set([
  'quota_exceeded',
  'insufficient_credits',
  'free_limit_reached',
  'trial_limit_reached',
  'paywall_required',
  'weekly_limit',
  'monthly_limit',
]);
const QUOTA_EXHAUSTED_REASONS = new Set([
  'weekly_limit',
  'monthly_limit',
  'insufficient_credits',
  'free_limit_reached',
  'trial_limit_reached',
]);
const QUOTA_EXHAUSTED_STATES = new Set([
  'insufficient_credits',
  'free_exhausted',
  'free_daily',
  'weekly_limit_exhausted',
  'pro_credits_exhausted',
]);
const FEATURE_GATE_FEATURES = new Set(['background_task', 'light_file', 'rich_file', 'image_generation']);
const FEATURE_GATE_REASONS = new Set(['pro_feature_required', 'background_daily_limit', 'free_light_file_limit']);
const USER_REQUESTED_OPEN_RE = /(?:열어\s*줘|열어\s*봐|열어\s*주세요|띄워\s*줘|띄워\s*주세요|\b(?:open\s+(?:the\s+)?|launch\s+|go\s+to\s+))/i;
const PURE_EXTRACTION_OR_RESEARCH_RE = /(?:요약해|정리해|비교해|조사해|수집해|추출해|크롤링|분석해|검색해서\s*(?:알려|정리|요약|비교)|찾아서\s*(?:알려|정리|요약|비교)|파일로|엑셀|워드|보고서|표로|\b(?:summarize|summary|extract|scrape|research|compare|compile|gather|analyze|report|spreadsheet|csv|xlsx|docx|pdf)\b)/i;
const REF_TOKEN_RE = /\s*\[ref=[a-z0-9_-]+\]/gi;

function sanitizeSelectedTool(raw) {
  if (typeof raw !== 'string') return null;
  const clean = raw.trim();
  return VALID_SELECTED_TOOLS.has(clean) ? clean : null;
}

function sanitizePageQuote(raw) {
  if (!raw) return null;
  if (typeof raw === 'string') {
    const text = raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, 1200);
    return text ? { text, url: '', title: '' } : null;
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) return null;
  const text = typeof raw.text === 'string'
    ? raw.text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, 1200)
    : '';
  if (!text) return null;
  const url = typeof raw.url === 'string' ? raw.url.trim().slice(0, 1024) : '';
  const title = typeof raw.title === 'string'
    ? raw.title.replace(/[\r\n\u0000-\u001F\u007F]+/g, ' ').trim().slice(0, 300)
    : '';
  return { text, url, title };
}

export function sanitizeAnnotationAutoFadeMs(raw) {
  const n = Number(raw);
  return VALID_ANNOTATION_AUTO_FADE_MS.has(n) ? n : 4000;
}

export function isUserRequestedOpenGoal(goal) {
  const text = String(goal || '').trim();
  if (!text) return false;
  if (!USER_REQUESTED_OPEN_RE.test(text)) return false;
  if (PURE_EXTRACTION_OR_RESEARCH_RE.test(text)) return false;
  return true;
}

export function isQuotaExhaustedError(err) {
  if (!err || typeof err !== 'object') return false;
  const status = Number(err.status);
  const hasQuotaStatus = status === 402 || status === 429;
  const hasOtherHttpStatus = Number.isFinite(status) && status > 0 && !hasQuotaStatus;
  if (hasOtherHttpStatus) return false;
  if (QUOTA_EXHAUSTED_STATES.has(err.quotaState)) return true;
  if (QUOTA_EXHAUSTED_CODES.has(err.code)) return true;
  if (QUOTA_EXHAUSTED_REASONS.has(err.reason)) return true;
  return false;
}

function isPureFeatureGateError(err) {
  if (!err || typeof err !== 'object') return false;
  if (QUOTA_EXHAUSTED_STATES.has(err.quotaState)) return false;
  if (QUOTA_EXHAUSTED_REASONS.has(err.reason)) return false;
  return Boolean(
    err.code === 'paywall_required' &&
    FEATURE_GATE_FEATURES.has(err.feature) &&
    FEATURE_GATE_REASONS.has(err.reason)
  );
}

const PAGE_OR_DOM_ACTION_RE = /(?:이\s*(?:페이지|화면|사이트|웹페이지|글|기사|표|영상|동영상|버튼|링크|입력칸|폼|그래프)|현재\s*(?:페이지|화면|탭|사이트)|여기(?:를|서|에|에다가)?|클릭|눌러|누르|입력해|써\s*줘|작성해|타이핑|스크롤|그려|그리|캔버스|칠판|지오지브라|로그인|로그\s*인|비밀번호|예약|결제|구매|주문|장바구니|이메일\s*(?:전송|보내)|전송해|발송해|보내\s*줘|다운로드|파일로|엑셀|워드|스프레드시트|보고서|이미지\s*(?:만들|생성)|그림\s*(?:만들|생성)|사진\s*(?:만들|생성)|제출|삭제|새\s*탭|열어\s*줘|방문|이동해|들어가|동그라미|밑줄|강조|안내만|백그라운드|\b(?:this\s+(?:page|site|website|tab|screen|article|video|form|table)|current\s+(?:page|tab|screen)|click|tap|press|type|fill|scroll|draw|canvas|sketch|log\s*in|sign\s*in|password|vault|book|reserve|checkout|buy|purchase|pay|order|cart|send\s+(?:an?\s+)?(?:email|message)|download|create\s+(?:a\s+)?file|spreadsheet|report|generate\s+(?:an?\s+)?image|submit|delete|open\s+(?:a\s+)?tab|navigate|visit|go\s+to|highlight|annotate)\b)/i;
const ACTIVE_TAB_DOC_REF_RE = /(?:이\s*(?:pdf|피디에프|파일|문서|자료|논문|슬라이드)|현재\s*(?:pdf|파일|문서)|열린\s*(?:pdf|파일|문서)|\b(?:this|the\s+current|the\s+open)\s+(?:pdf|file|doc|document|paper|slides?)\b)/i;
const NON_DIRECT_ACTION_RE = /(?:\.(?:xlsx|docx|pdf|csv|md|html|svg)(?![a-z0-9_])|\b(?:export|save\s+as)\b|(?<!how\s+to\s+)\b(?:open|play)\s+(?!source\b)|내보내기|저장해|만들어|확인해|열어|이메일|\b(?:email|gmail|inbox)\b)/i;
const DIRECT_WEB_SEARCH_RE = /(?:날씨|기온|미세먼지|뉴스|속보|헤드라인|환율|주가|주식|코스피|나스닥|비트코인|코인|시세|가격|얼마|최저가|번역|영어로|한국어로|뜻|의미|차이|비교|추천|순위|랭킹|방법|어떻게|언제|어디|누구|무엇|뭐야|뭔가요|알려\s*줘|알려\s*주세요|검색해|찾아\s*줘|찾아\s*주세요|정의|레시피|가사|일정|시간표|경기\s*결과|스코어|요약|\b(?:what(?:'s|\s+is|\s+are|\s+was|\s+were)?|who(?:'s|\s+is|\s+are|\s+was)?|when(?:'s|\s+is|\s+was|\s+does)?|where(?:'s|\s+is|\s+are)?|why(?:\s+is|\s+are|\s+do|\s+does)?|how\s+(?:to|do|does|did|many|much|long|far|old|is|are)|weather|forecast|news|headlines|price|cost|exchange\s+rate|stock|bitcoin|crypto|translate|translation|meaning|definition|compare|comparison|vs\.?|versus|difference|recommend|best|top\s+\d+|latest|current|today|score|results|search(?:\s+for)?|look\s+up|find\s+out|who\s+won|explain)\b|\?$)/i;
const KO_SITE_TARGETED_RE = /(?:구글\s*스칼라|구글\s*독스|구글|네이버|유튜브|다음|카카오|빙|덕덕고|클래스룸|노션|쿠팡|에브리타임|위키피디아)(?:에서|에|으로|로)[\s\S]{0,80}(?:검색|찾아|찾기|열어|봐|입력|쓰|작성|정리|요약|저장|기록|적어|붙여|올려|추가|수정|편집|넣어)|(?:구글\s*스칼라|구글\s*독스|구글|네이버|유튜브|다음|카카오|빙|덕덕고|클래스룸|노션|쿠팡|에브리타임|위키피디아)\s+(?:검색|찾아|열어|작성)|(?:검색|찾아|찾기|열어|봐|입력|쓰|작성|정리|요약|저장|기록|적어|붙여|올려|추가|수정|편집|넣어)[\s\S]{0,80}(?:구글\s*스칼라|구글\s*독스|구글|네이버|유튜브|클래스룸|노션|쿠팡|에브리타임|위키피디아)(?:에서|에|으로|로)/i;
const EN_SITE_TARGETED_RE = /\b(?:search|look\s*up|find|open|write|type|summarize|organi[sz]e|save|add|append|edit|create|draft|put)\b[\s\S]{0,60}\b(?:on|in|at|into)\s+(?:google\s+scholar|google\s+docs|google|naver|youtube|bing|scholar|classroom|notion|amazon|wikipedia)\b|\b(?:on|in|at|into)\s+(?:google\s+scholar|google\s+docs|google|naver|youtube|bing|scholar|classroom|notion|amazon|wikipedia)\b[\s\S]{0,60}\b(?:search|find|open|write|type|summarize|organi[sz]e|save|add|append|edit|create|draft|put)\b|\bopen\s+(?:google|youtube|naver|docs|classroom|notion)\b/i;
const EXPLICIT_ON_PAGE_RE = /(?:브라우저에서\s*직접|화면에서\s*(?:직접\s*)?(?:검색|찾아)|탭\s*열어서|이\s*페이지에서|\bon\s+this\s+(?:site|page)\b|\bin\s+(?:chrome|the\s+browser)\b)/i;
const FILE_EDIT_INTENT_RE = /(?:구글\s*독스|클래스룸|노션|이\s*페이지|폼|입력칸|문서에\s*(?:써|작성|넣어|붙여|정리|요약)|제출|\b(?:google\s*docs|classroom|notion|fill\s+in|write\s+(?:into|on)|submit)\b)/i;

export function isDirectWebSearchGoal(goal, activeTabUrl = '', opts = {}) {
  const {
    hasAttachments = false,
    hasFileEditIntent = false,
    forceBrowserSearch = false,
    attachments = null,
    selectedTool = null,
  } = opts && typeof opts === 'object' ? opts : {};

  const cleanTool = sanitizeSelectedTool(selectedTool);
  if (cleanTool === 'web_search') return true;
  if (
    cleanTool === 'browser_auto' ||
    cleanTool === 'draw_annotate' ||
    cleanTool === 'create_file' ||
    cleanTool === 'generate_image'
  ) {
    return false;
  }

  if (forceBrowserSearch === true) return false;
  const text = String(goal || '').trim();
  if (!text) return false;
  if (extractUrlFromGoal(text)) return false;
  if (EXPLICIT_ON_PAGE_RE.test(text)) return false;
  if (KO_SITE_TARGETED_RE.test(text) || EN_SITE_TARGETED_RE.test(text)) return false;

  const inferredFileEdit = Boolean(hasFileEditIntent || FILE_EDIT_INTENT_RE.test(text));
  if (hasAttachments && inferredFileEdit) return false;
  if (!hasAttachments && ACTIVE_TAB_DOC_REF_RE.test(text)) return false;
  if (Array.isArray(attachments) && attachments.some((a) => a?.kind === 'pdf' && a?.dataUrl)) {
    return false;
  }

  if (PAGE_OR_DOM_ACTION_RE.test(text) || NON_DIRECT_ACTION_RE.test(text)) return false;
  if (BACKGROUND_EXPLICIT_RE.test(text) || FOREGROUND_ACTION_RE.test(text)) return false;
  if (hasAttachments && !inferredFileEdit) return true;
  if (DIRECT_WEB_SEARCH_RE.test(text)) return true;
  void activeTabUrl;
  return false;
}

export async function hasTabOriginPermission(url) {
  if (!url || isRestrictedUrl(url)) return true;
  if (typeof chrome.permissions?.contains !== 'function') return true;
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return true;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return true;
  const originPattern = `${parsed.origin}/*`;
  try {
    if (await chrome.permissions.contains({ origins: [originPattern] })) {
      return true;
    }
  } catch {}
  try {
    if (await chrome.permissions.contains({ origins: [`${parsed.protocol}//*/*`] })) {
      return true;
    }
  } catch {}
  try {
    if (await chrome.permissions.contains({ origins: ['https://*/*', 'http://*/*'] })) {
      return true;
    }
  } catch {}
  return false;
}

const BACKGROUND_EXPLICIT_RE = /(?:백그라운드|뒤에서|알아서\s*찾아|in\s+background|in\s+the\s+background)/i;
const FOREGROUND_ACTION_RE = /(?:여기\s*(?:눌러|클릭|입력|써|체크)|이\s*(?:버튼|화면|링크|메뉴|입력칸|폼|그래프)|그래프\s*그려|함수\s*(?:곡선\s*)?그려|칠판|캔버스|클릭해|눌러\s*줘|입력해|동그라미\s*표시|click\s+here|click\s+this|fill\s+this|draw\s+on|explain\s+this\s+page|\bguide\b)/i;
const BACKGROUND_TASK_RE = /(?:조사해|비교해|정리해서|파일로|엑셀|워드|보고서|스프레드시트|이미지\s*(?:만들|생성)|그림\s*그려\s*줘|찾아서\s*정리|크롤링|수집해|리서치|\bresearch\b|\bcompare\b|\bcompile\b|\bgather\b|find\s+across|\bspreadsheet\b|\breport\b|generate\s+(?:an?\s+)?image|create\s+(?:a\s+)?file|\.(?:xlsx|docx|pdf|csv|md)\b)/i;

const FILE_FORMAT_META = Object.freeze({
  md: { ext: 'md', mimeType: 'text/markdown' },
  markdown: { ext: 'md', mimeType: 'text/markdown' },
  csv: { ext: 'csv', mimeType: 'text/csv' },
  txt: { ext: 'txt', mimeType: 'text/plain' },
  text: { ext: 'txt', mimeType: 'text/plain' },
  json: { ext: 'json', mimeType: 'application/json' },
  html: { ext: 'html', mimeType: 'text/html' },
  htm: { ext: 'html', mimeType: 'text/html' },
  svg: { ext: 'svg', mimeType: 'image/svg+xml' },
  xlsx: { ext: 'xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  docx: { ext: 'docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  pdf: { ext: 'pdf', mimeType: 'application/pdf' },
  png: { ext: 'png', mimeType: 'image/png' },
  webp: { ext: 'webp', mimeType: 'image/webp' },
  jpg: { ext: 'jpg', mimeType: 'image/jpeg' },
  jpeg: { ext: 'jpeg', mimeType: 'image/jpeg' },
});

export const TEAMMATE_ROSTER = Object.freeze([
  Object.freeze({ slot: 0, color: '#885cf5', shape: 'cursor', eyes: 'classic', accessory: 'none', tabGroupColor: 'purple' }),
  Object.freeze({ slot: 1, color: '#4fbba8', shape: 'clover', eyes: 'classic', accessory: 'none', tabGroupColor: 'cyan' }),
  Object.freeze({ slot: 2, color: '#4080ff', shape: 'squircle', eyes: 'classic', accessory: 'none', tabGroupColor: 'blue' }),
  Object.freeze({ slot: 3, color: '#f97316', shape: 'bean', eyes: 'classic', accessory: 'none', tabGroupColor: 'orange' }),
  Object.freeze({ slot: 4, color: '#ef4444', shape: 'orb', eyes: 'classic', accessory: 'none', tabGroupColor: 'red' }),
  Object.freeze({ slot: 5, color: '#f59e0b', shape: 'dome', eyes: 'classic', accessory: 'none', tabGroupColor: 'yellow' }),
]);

function mapHexToTabGroupColor(hex, fallback = 'purple') {
  if (typeof hex !== 'string') return fallback;
  const c = hex.toLowerCase();
  if (c === '#885cf5') return 'purple';
  if (c === '#4fbba8') return 'cyan';
  if (c === '#4080ff' || c === '#1084fe') return 'blue';
  if (c === '#52c47c' || c === '#00c853') return 'green';
  if (c === '#f97316') return 'orange';
  if (c === '#ef4444') return 'red';
  if (c === '#f59e0b') return 'yellow';
  if (c === '#d9468f') return 'pink';
  if (c === '#1b1a18' || c === '#111110') return 'grey';
  return fallback;
}

export function assignTeammateSlot(tasksById = {}, userCharacter = null, { excludeTaskId = null } = {}) {
  const usedSlots = new Set();
  for (const t of Object.values(tasksById || {})) {
    if (!t || (excludeTaskId && t.taskId === excludeTaskId)) continue;
    if (t.status && !ACTIVE_TEAMMATE_STATUSES.has(t.status)) continue;
    const slot = t.teammate?.slot;
    if (Number.isInteger(slot) && slot >= 0 && slot < TEAMMATE_ROSTER.length) {
      usedSlots.add(slot);
    }
  }

  let chosenSlot = 0;
  for (let i = 0; i < TEAMMATE_ROSTER.length; i++) {
    if (!usedSlots.has(i)) {
      chosenSlot = i;
      break;
    }
    if (i === TEAMMATE_ROSTER.length - 1) {
      chosenSlot = usedSlots.size % TEAMMATE_ROSTER.length;
    }
  }

  const base = TEAMMATE_ROSTER[chosenSlot];
  if (chosenSlot === 0 && userCharacter && typeof userCharacter === 'object') {
    const color = typeof userCharacter.color === 'string' && /^#[0-9a-f]{6}$/i.test(userCharacter.color)
      ? userCharacter.color.toLowerCase()
      : base.color;
    const shape = typeof userCharacter.shape === 'string' && userCharacter.shape.trim()
      ? (userCharacter.shape === 'dot' ? 'orb' : userCharacter.shape)
      : base.shape;
    const eyes = typeof userCharacter.eyes === 'string' && userCharacter.eyes.trim()
      ? userCharacter.eyes
      : base.eyes;
    const accessory = typeof userCharacter.accessory === 'string' && userCharacter.accessory.trim()
      ? userCharacter.accessory
      : base.accessory;
    const tabGroupColor = VALID_TAB_GROUP_COLORS.has(userCharacter.tabGroupColor)
      ? userCharacter.tabGroupColor
      : mapHexToTabGroupColor(color, base.tabGroupColor);
    return {
      slot: 0,
      color,
      shape,
      eyes,
      accessory,
      tabGroupColor,
      ...(typeof userCharacter.name === 'string' && userCharacter.name.trim()
        ? { name: userCharacter.name.trim().slice(0, 20) }
        : {}),
      ...(userCharacter.useCustomPet ? { useCustomPet: true, customPetId: userCharacter.customPetId || null } : {}),
    };
  }
  return { ...base };
}

function normalizeAriaLineKey(line) {
  return String(line || '').replace(REF_TOKEN_RE, '').replace(/\s+/g, ' ').trim();
}

export function buildPerceptionDigest(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') {
    return {
      url: '',
      title: '',
      scrollY: 0,
      activeModal: null,
      focusedRef: null,
      ariaLines: [],
    };
  }
  const rawTree = typeof snapshot.ariaTree === 'string' ? snapshot.ariaTree : '';
  const ariaLines = rawTree
    ? rawTree
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(0, 160)
      .map((line) => line.slice(0, 140))
    : [];
  const focusedRef = snapshot.focusedRef
    || snapshot.elements?.find((e) => e && e.focused)?.ref
    || null;
  return {
    url: String(snapshot.url || '').slice(0, 500),
    title: String(snapshot.title || '').slice(0, 200),
    scrollY: Math.round(Number(snapshot.scroll?.y) || 0),
    activeModal: snapshot.activeModal ? String(snapshot.activeModal).slice(0, 200) : null,
    focusedRef: focusedRef ? String(focusedRef) : null,
    ariaLines,
  };
}

export function computeStepDelta(prevDigest, snapshot) {
  if (!prevDigest || typeof prevDigest !== 'object') return null;
  const curr = Array.isArray(snapshot?.ariaLines) ? snapshot : buildPerceptionDigest(snapshot);
  const prevLines = Array.isArray(prevDigest.ariaLines) ? prevDigest.ariaLines : [];
  const currLines = Array.isArray(curr.ariaLines) ? curr.ariaLines : [];

  const prevCounts = new Map();
  for (const line of prevLines) {
    const k = normalizeAriaLineKey(line);
    if (!k) continue;
    prevCounts.set(k, (prevCounts.get(k) || 0) + 1);
  }

  const currCounts = new Map();
  for (const line of currLines) {
    const k = normalizeAriaLineKey(line);
    if (!k) continue;
    currCounts.set(k, (currCounts.get(k) || 0) + 1);
  }

  const addedLines = [];
  const remainingPrev = new Map(prevCounts);
  for (const line of currLines) {
    const k = normalizeAriaLineKey(line);
    if (!k) continue;
    const count = remainingPrev.get(k) || 0;
    if (count > 0) {
      remainingPrev.set(k, count - 1);
    } else if (addedLines.length < 24) {
      addedLines.push(line);
    }
  }

  const removedLines = [];
  const remainingCurr = new Map(currCounts);
  for (const line of prevLines) {
    const k = normalizeAriaLineKey(line);
    if (!k) continue;
    const count = remainingCurr.get(k) || 0;
    if (count > 0) {
      remainingCurr.set(k, count - 1);
    } else if (removedLines.length < 24) {
      removedLines.push(line);
    }
  }

  const prevModal = Boolean(prevDigest.activeModal);
  const currModal = Boolean(curr.activeModal);

  return {
    urlChanged: String(prevDigest.url || '') !== String(curr.url || ''),
    titleChanged: String(prevDigest.title || '') !== String(curr.title || ''),
    scrollDeltaY: (Number(curr.scrollY) || 0) - (Number(prevDigest.scrollY) || 0),
    modalOpened: !prevModal && currModal,
    modalClosed: prevModal && !currModal,
    focusedChanged: (prevDigest.focusedRef || null) !== (curr.focusedRef || null),
    addedLines,
    removedLines,
  };
}

export const BROWSER_MUTATING_TOOLS = new Set([
  'click',
  'click_point',
  'double_click',
  'hover',
  'type',
  'navigate',
  'open_tab',
  'fill_form',
  'select',
  'drag',
  'key',
  'press_key',
  'scroll',
  'batch_actions',
  'draw_canvas',
  'annotate',
  'fill_vault_credential',
  'vault_fill',
  'close_tab',
]);

export function classifyActivityKind(currentKind = 'read', toolName = '') {
  if (currentKind === 'browser') return 'browser';
  return BROWSER_MUTATING_TOOLS.has(String(toolName || '').trim()) ? 'browser' : 'read';
}

const VISUAL_INSPECT_GOAL_RE = /(?:이\s*화면|화면\s*(?:봐|보고|캡처|보여)|스크린샷|이미지\s*봐|그림\s*봐|차트\s*봐|그래프\s*봐|표시해|그려|밑줄|동그라미|화살표|look\s+at\s+(?:this\s+)?screen|see\s+this\s+page|visual|screenshot|chart|graph|canvas|annotate|draw)/i;
const CASUAL_SPEECH_DIRECTIVE_RE = /(?:반말로\s*(?:말해|해|대답|바꿔|써|해줘)|반말\s*써|편하게\s*반말|speak\s+casually|casual\s+tone)/i;
const POLITE_SPEECH_DIRECTIVE_RE = /(?:존댓말로\s*(?:말해|해|대답|바꿔|써|해줘)|존댓말\s*써|정중하게\s*말해|speak\s+politely|polite\s+tone)/i;
const DELETE_ACTION_RE = /(?:삭제|영구\s*삭제|탈퇴|해지|delete|remove|trash|erase|unsubscribe|cancel\s*subscription)/i;

export function detectSpeechStyleDirective(text) {
  const s = String(text || '').trim();
  if (!s) return null;
  if (CASUAL_SPEECH_DIRECTIVE_RE.test(s)) return 'casual';
  if (POLITE_SPEECH_DIRECTIVE_RE.test(s)) return 'polite';
  return null;
}

// Ephemeral in-memory tracker for Vault secrets filled on tabs (NEVER persisted to disk).
const activeTabSecrets = new Map(); // tabId -> { secrets: Set<string>, inFlight: boolean, updatedAt: number }
const SECRET_TTL_MS = 5 * 60 * 1000;

export function markVaultFillInFlight(tabId, active) {
  if (!Number.isInteger(tabId)) return;
  const entry = activeTabSecrets.get(tabId) || { secrets: new Set(), inFlight: false, updatedAt: Date.now() };
  entry.inFlight = Boolean(active);
  entry.updatedAt = Date.now();
  activeTabSecrets.set(tabId, entry);
}

export function registerTabVaultSecret(tabId, secret) {
  if (!Number.isInteger(tabId) || typeof secret !== 'string' || secret.length < 3) return;
  const entry = activeTabSecrets.get(tabId) || { secrets: new Set(), inFlight: false, updatedAt: Date.now() };
  entry.secrets.add(secret);
  entry.updatedAt = Date.now();
  activeTabSecrets.set(tabId, entry);
}

export function clearTabVaultSecrets(tabId) {
  if (!Number.isInteger(tabId)) return;
  activeTabSecrets.delete(tabId);
}

export function getActiveTabSecrets(tabId) {
  const entry = activeTabSecrets.get(tabId);
  if (!entry) return [];
  if ((Date.now() - entry.updatedAt) > SECRET_TTL_MS && !entry.inFlight) {
    activeTabSecrets.delete(tabId);
    return [];
  }
  return [...entry.secrets];
}

export async function isSecretExposedOnTab(tabId) {
  const entry = activeTabSecrets.get(tabId);
  if (!entry) return false;
  if (entry.inFlight) return true;
  if ((Date.now() - entry.updatedAt) > SECRET_TTL_MS) {
    activeTabSecrets.delete(tabId);
    return false;
  }
  const secrets = [...entry.secrets];
  if (secrets.length === 0) return false;
  try {
    const res = await chrome.tabs?.sendMessage?.(tabId, {
      type: 'YOGI_CHECK_SECRET_EXPOSED',
      secrets,
    });
    if (!res || typeof res.exposed !== 'boolean') {
      // Fail closed when active secrets exist on this tab and page visibility cannot be confirmed
      return true;
    }
    return res.exposed;
  } catch {
    // Fail closed on messaging/injection errors while Vault secrets are active on this tab
    return true;
  }
}

export function shouldCaptureSomForStep({
  restricted = false,
  secretExposed = false,
  interactiveCount = null,
  hasCanvas = false,
  activeModal = false,
  recoveryHint = null,
  selectedTool = null,
  goal = '',
  hasVisualAttachment = false,
  stepHistory = [],
  prevTool = null,
  stepDelta = null,
  forceHighDetailSom = false,
  pendingLoopWarning = null,
} = {}) {
  if (restricted || secretExposed) return false;
  if (forceHighDetailSom || pendingLoopWarning || recoveryHint) return true;
  if (hasCanvas || Boolean(activeModal)) return true;
  if (selectedTool === 'draw_annotate' || hasVisualAttachment) return true;
  if (typeof goal === 'string' && VISUAL_INSPECT_GOAL_RE.test(goal)) return true;

  const lastStep = Array.isArray(stepHistory) && stepHistory.length > 0
    ? stepHistory[stepHistory.length - 1]
    : null;
  if (lastStep && (lastStep.outcome === 'error' || lastStep.outcome === 'no_change' || lastStep.outcome === 'blocked_loop')) {
    return true;
  }

  // v2.10 DOM-first adaptive vision: skip screenshots on clean DOM pages with healthy interactive coverage (>= 4)
  if (Number.isFinite(interactiveCount)) {
    if (interactiveCount >= 4) return false;
    return true;
  }

  const lastTool = typeof prevTool === 'string' && prevTool
    ? prevTool
    : (lastStep?.tool || null);

  if (lastTool && NON_VISUAL_SKIP_TOOLS.has(lastTool) && stepDelta) {
    const unchanged = !stepDelta.urlChanged
      && (Number(stepDelta.scrollDeltaY) || 0) === 0
      && !stepDelta.modalOpened
      && !stepDelta.modalClosed
      && (stepDelta.addedLines?.length || 0) === 0
      && (stepDelta.removedLines?.length || 0) === 0;
    if (unchanged) return false;
  }

  return true;
}

export function classifyExecutionMode({
  goal = '',
  activeTabUrl = '',
  teammateId = null,
  activeTeammateId = null,
  explicitMode = null,
  selectedTool = null,
} = {}) {
  if (explicitMode === 'background') return 'background';
  if (explicitMode === 'foreground') return 'foreground';

  // Dispatching to a secondary teammate always runs in background so the user's current tab stays undisturbed
  if (
    (teammateId && activeTeammateId && teammateId !== activeTeammateId) ||
    (teammateId && teammateId !== DEFAULT_TEAMMATE_ID)
  ) {
    return 'background';
  }

  const cleanTool = sanitizeSelectedTool(selectedTool);
  if (cleanTool === 'draw_annotate') {
    return 'foreground';
  }

  const text = String(goal || '').trim();
  if (text && BACKGROUND_EXPLICIT_RE.test(text)) {
    return 'background';
  }
  if (text && FOREGROUND_ACTION_RE.test(text)) {
    return 'foreground';
  }
  if (text && BACKGROUND_TASK_RE.test(text)) {
    return 'background';
  }

  if (typeof activeTabUrl === 'string' && activeTabUrl.trim().length > 0 && isRestrictedUrl(activeTabUrl)) {
    return 'background';
  }

  return 'foreground';
}

function isPaywallError(err) {
  if (!err || typeof err !== 'object') return false;
  if (err.requiresUpgrade === true) return true;
  if (['paywall_required', 'background_daily_limit', 'feature_locked', 'upgrade_required'].includes(err.code)) {
    return true;
  }
  if (['background_daily_limit', 'free_feature_locked', 'free_light_file_limit'].includes(err.quotaState)) {
    return true;
  }
  return false;
}

function buildPaywallError(feature, { plan = 'free', message = '', locale = 'ko', used, limit, reason, status } = {}) {
  const isEn = locale === 'en';
  const fallbackByFeature = {
    background_task: isEn
      ? 'Free includes 1 background task per day. Upgrade to Pro or Max for unlimited background tasks.'
      : '무료 플랜은 하루 1회 백그라운드 작업을 이용할 수 있어요. Pro·Max로 업그레이드하면 제한 없이 백그라운드에서 실행해요.',
    light_file: isEn
      ? 'Free includes 1 file download. Upgrade to Pro or Max for unlimited file creation.'
      : '무료 플랜은 파일 생성 1회 체험이 가능해요. Pro·Max로 업그레이드하면 파일 생성을 무제한으로 이용할 수 있어요.',
    rich_file: isEn
      ? 'Rich spreadsheets, documents, and charts (.xlsx/.docx/.pdf) are available on Pro & Max.'
      : '엑셀(.xlsx)·워드(.docx)·PDF·차트 파일 생성은 Pro·Max 플랜에서 이용할 수 있어요.',
    image_generation: isEn
      ? 'AI image generation is available on Pro & Max.'
      : 'AI 이미지 생성은 Pro·Max 플랜에서 이용할 수 있어요.',
  };
  const err = new Error(message || fallbackByFeature[feature] || (isEn ? 'Upgrade required for this feature.' : '이 기능은 Pro·Max 업그레이드가 필요해요.'));
  err.code = 'paywall_required';
  err.feature = feature;
  err.plan = plan || 'free';
  err.requiresUpgrade = true;
  if (reason !== undefined) err.reason = reason;
  if (Number.isInteger(status)) err.status = status;
  if (used !== undefined) err.used = used;
  if (limit !== undefined) err.limit = limit;
  return err;
}

function emitPaywallRequired(err) {
  if (err && typeof err === 'object') {
    if (err._paywallEmitted) return;
    err._paywallEmitted = true;
  }
  chrome.runtime?.sendMessage?.({
    type: 'YOGI_PAYWALL_REQUIRED',
    code: 'paywall_required',
    feature: err?.feature || 'upgrade',
    plan: err?.plan || 'free',
    ...(err?.used !== undefined ? { used: err.used } : {}),
    ...(err?.limit !== undefined ? { limit: err.limit } : {}),
    requiresUpgrade: true,
    message: err?.message || '',
  }).catch?.(() => {});
}

async function clearLastQuotaExhausted() {
  try {
    await chrome.storage?.local?.remove?.(LAST_QUOTA_EXHAUSTED_KEY);
  } catch {}
}

export async function emitQuotaExhaustedEvent(err, { taskId = null } = {}) {
  const errPlan = typeof err?.plan === 'string' && err.plan.trim() ? err.plan.trim() : null;
  const cachedPlan = cachedAccountStatus.plan || cachedConcurrencyCap.plan || 'free';
  const plan = errPlan || cachedPlan;
  const planMatchesCache = !errPlan || errPlan === cachedAccountStatus.plan;
  const trial = err?.trial !== undefined
    ? Boolean(err.trial)
    : (planMatchesCache ? Boolean(cachedAccountStatus.trial) : false);
  const isPaid = err?.isPaid !== undefined
    ? Boolean(err.isPaid)
    : (planMatchesCache && cachedAccountStatus.fetchedAt > 0
      ? Boolean(cachedAccountStatus.isPaid)
      : ((plan === 'pro' || plan === 'max') && !trial));
  const trialEligible = err?.trialEligible !== undefined
    ? Boolean(err.trialEligible)
    : (plan === 'free' ? Boolean(cachedAccountStatus.trialEligible) : false);
  const currency = err?.currency || cachedAccountStatus.currency || null;
  const topupPacks = Array.isArray(err?.topupPacks) && err.topupPacks.length > 0
    ? err.topupPacks
    : (Array.isArray(cachedAccountStatus.topupPacks) ? cachedAccountStatus.topupPacks : []);
  const reason = err?.reason || err?.quotaState || err?.code || 'insufficient_credits';
  const code = err?.code || 'insufficient_credits';
  const usagePeriod = err?.usagePeriod || err?.limitingBucket || (code === 'weekly_limit' || reason === 'weekly_limit' ? 'week' : null);
  const resetsAt = err?.resetsAt || (usagePeriod === 'week' ? err?.weeklyResetsAt : err?.monthlyResetsAt) || null;
  const message = err?.message || '';

  const payload = {
    type: 'YOGI_QUOTA_EXHAUSTED',
    taskId: taskId || null,
    plan,
    isPaid,
    trial,
    trialEligible,
    currency,
    reason,
    code,
    ...(usagePeriod ? { usagePeriod, limitingBucket: usagePeriod } : {}),
    ...(err?.weeklyResetsAt ? { weeklyResetsAt: err.weeklyResetsAt } : {}),
    ...(err?.monthlyResetsAt ? { monthlyResetsAt: err.monthlyResetsAt } : {}),
    message,
    topupPacks,
    resetsAt,
    ts: Date.now(),
  };

  try {
    await chrome.storage?.local?.set?.({ [LAST_QUOTA_EXHAUSTED_KEY]: payload });
  } catch {}
  try {
    chrome.runtime?.sendMessage?.(payload)?.catch?.(() => {});
  } catch {}
  return payload;
}

async function handleQuotaExhausted(taskId, err) {
  pendingLoopRestart.delete(taskId);
  loopControllers.get(taskId)?.abort();

  const quotaEvent = await emitQuotaExhaustedEvent(err, { taskId });

  const paused = await mutateStore((store) => {
    const s = store.tasksById[taskId];
    if (!s) return null;
    s.status = 'paused';
    s.stopReason = 'quota_exhausted';
    s.pauseReason = 'quota_exhausted';
    s.pendingApproval = null;
    s.approvalBypassNextConsequential = false;
    s.approvedStepQuota = 0;
    s.liveActivity = null;
    s.liveStatus = s.locale === 'en' ? 'Credits exhausted' : '크레딧이 부족해요';
    s.error = quotaEvent.message || (s.locale === 'en'
      ? 'You have run out of credits for this task.'
      : '크레딧을 모두 사용해 작업을 멈췄어요.');
    s.quotaExhausted = {
      plan: quotaEvent.plan,
      isPaid: quotaEvent.isPaid,
      trial: quotaEvent.trial,
      trialEligible: quotaEvent.trialEligible,
      currency: quotaEvent.currency,
      reason: quotaEvent.reason,
      code: quotaEvent.code,
      ...(quotaEvent.usagePeriod ? { usagePeriod: quotaEvent.usagePeriod, limitingBucket: quotaEvent.usagePeriod } : {}),
      ...(quotaEvent.weeklyResetsAt ? { weeklyResetsAt: quotaEvent.weeklyResetsAt } : {}),
      ...(quotaEvent.monthlyResetsAt ? { monthlyResetsAt: quotaEvent.monthlyResetsAt } : {}),
      topupPacks: quotaEvent.topupPacks,
      resetsAt: quotaEvent.resetsAt,
    };
    s.updatedAt = Date.now();
    return s;
  });

  if (paused) {
    await pushStateToTab(paused);
    // Explicitly stop cursor/driving overlay on any secondary tabs this task touched
    const extraTabs = [
      ...new Set([
        ...(Array.isArray(paused.childTabIds) ? paused.childTabIds : []),
        ...(Array.isArray(paused.openedByYogiTabIds) ? paused.openedByYogiTabIds : []),
      ].filter((tid) => tid && tid !== paused.activeTabId)),
    ];
    if (extraTabs.length > 0) {
      const prefs = await getPrefs();
      await Promise.all(
        extraTabs.map(async (tid) => {
          const tab = await chrome.tabs?.get?.(tid).catch(() => null);
          if (!tab || isRestrictedUrl(tab.url)) return;
          await chrome.tabs?.sendMessage?.(tid, {
            type: 'YOGI_SYNC_UI',
            hidePanel: paused.hideOnPagePanel !== false,
            prefs,
            taskState: paused,
          })?.catch?.(() => {});
          await syncTabFaviconBadge(tid, { active: false }).catch(() => {});
        })
      );
    }
    await cleanupFinishedTaskTabs(paused);
  }
  return paused;
}

async function enforceFeatureQuota(feature, { locale = 'ko', signal } = {}) {
  let res = null;
  try {
    res = await requestCheckFeatureQuota({ feature, consume: true, signal });
  } catch (err) {
    if (isQuotaExhaustedError(err) && !isPureFeatureGateError(err)) {
      throw err;
    }
    if (isPaywallError(err)) {
      const paywallErr = buildPaywallError(feature, {
        plan: err.plan || cachedConcurrencyCap.plan || 'free',
        message: err.message,
        locale,
        used: err.used,
        limit: err.limit,
        reason: err.reason,
        status: err.status,
      });
      emitPaywallRequired(paywallErr);
      throw paywallErr;
    }
    throw err;
  }

  if (res && (res.allowed === false || res.code === 'paywall_required' || res.requiresUpgrade === true)) {
    const paywallErr = buildPaywallError(res.feature || feature, {
      plan: res.plan || cachedConcurrencyCap.plan || 'free',
      message: res.message,
      locale,
      used: res.used,
      limit: res.limit,
      reason: res.reason,
      status: 402,
    });
    emitPaywallRequired(paywallErr);
    throw paywallErr;
  }
  return res;
}

function stripMarkdownForNotification(text, maxLen = 160) {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_`#>~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

async function saveNotificationTarget(notifId, target) {
  notificationTargets.set(notifId, target);
  if (notificationTargets.size > 30) {
    const oldestKey = notificationTargets.keys().next().value;
    if (oldestKey) notificationTargets.delete(oldestKey);
  }
  try {
    const obj = Object.fromEntries(notificationTargets.entries());
    await chrome.storage?.session?.set?.({ [NOTIFICATION_STORE_KEY]: obj });
  } catch {}
}

export async function getNotificationTarget(notifId) {
  if (!notifId) return null;
  if (notificationTargets.has(notifId)) {
    return notificationTargets.get(notifId);
  }
  try {
    const res = await chrome.storage?.session?.get?.(NOTIFICATION_STORE_KEY);
    const saved = res?.[NOTIFICATION_STORE_KEY];
    if (saved && typeof saved === 'object' && saved[notifId]) {
      return saved[notifId];
    }
  } catch {}
  return null;
}

export async function clearNotificationTarget(notifId) {
  if (!notifId) return;
  notificationTargets.delete(notifId);
  try {
    const res = await chrome.storage?.session?.get?.(NOTIFICATION_STORE_KEY);
    const saved = res?.[NOTIFICATION_STORE_KEY];
    if (saved && typeof saved === 'object' && Object.prototype.hasOwnProperty.call(saved, notifId)) {
      const next = { ...saved };
      delete next[notifId];
      await chrome.storage?.session?.set?.({ [NOTIFICATION_STORE_KEY]: next });
    }
  } catch {}
}

export async function handleNotificationClick(notifId) {
  const target = await getNotificationTarget(notifId);
  if (target) {
    if (Number.isInteger(target.windowId)) {
      await chrome.windows?.update?.(target.windowId, { focused: true }).catch?.(() => {});
    }
    if (Number.isInteger(target.tabId)) {
      await chrome.tabs?.update?.(target.tabId, { active: true }).catch?.(() => {});
    }
    chrome.runtime?.sendMessage?.({
      type: 'YOGI_NOTIFICATION_CLICKED',
      ...target,
    }).catch?.(() => {});
  }
  await chrome.notifications?.clear?.(notifId).catch?.(() => {});
  await clearNotificationTarget(notifId);
}

export function registerNotificationClickHandler() {
  if (notificationClickRegistered) return;
  if (!chrome.notifications?.onClicked?.addListener) return;
  notificationClickRegistered = true;
  chrome.notifications.onClicked.addListener((notifId) => {
    void handleNotificationClick(notifId);
  });
}

async function maybeNotifyTaskEvent(state, kind, detailText = '') {
  if (!state || typeof chrome.notifications?.create !== 'function') return null;

  const tab = state.activeTabId ? await chrome.tabs.get(state.activeTabId).catch(() => null) : null;
  let windowFocused = true;
  if (Number.isInteger(tab?.windowId) && typeof chrome.windows?.get === 'function') {
    const win = await chrome.windows.get(tab.windowId).catch(() => null);
    if (win && win.focused === false) windowFocused = false;
  }

  const isBackground = state.executionMode === 'background';
  const isUnfocused = !tab || !tab.active || !windowFocused;
  if (!isBackground && !isUnfocused) return null;

  const isEn = state.locale === 'en';
  const tmName = String(state.teammate?.name || (isEn ? 'Yogi' : '요기')).trim();

  let title = '';
  let fallbackMsg = '';
  if (kind === 'done') {
    title = isEn ? `${tmName} finished` : `${tmName} 작업 완료`;
    fallbackMsg = isEn ? 'Your task is complete. Click to open the result tab.' : '작업이 완료되었어요. 눌러서 결과 탭을 확인하세요.';
  } else if (kind === 'awaiting_approval') {
    title = isEn ? `${tmName} · Needs your OK` : `${tmName} · 확인이 필요해요`;
    fallbackMsg = isEn ? 'Yogi needs your confirmation to continue.' : '계속 진행하려면 확인이 필요해요.';
  } else {
    title = isEn ? `${tmName} paused with an issue` : `${tmName} 작업 중 문제 발생`;
    fallbackMsg = isEn ? 'Click to view what happened.' : '눌러서 작업 상태를 확인하세요.';
  }

  const message = stripMarkdownForNotification(detailText) || fallbackMsg;
  const iconUrl = typeof chrome.runtime?.getURL === 'function'
    ? chrome.runtime.getURL('icons/icon-128.png')
    : 'icons/icon-128.png';
  const notifId = `yogi_${kind}_${state.taskId}_${Date.now()}`;

  await saveNotificationTarget(notifId, {
    taskId: state.taskId,
    tabId: state.activeTabId ?? null,
    windowId: Number.isInteger(tab?.windowId) ? tab.windowId : null,
    teammateId: state.teammateId || state.teammate?.id || DEFAULT_TEAMMATE_ID,
  });

  try {
    await chrome.notifications.create(notifId, {
      type: 'basic',
      iconUrl,
      title,
      message,
    });
    return notifId;
  } catch {
    return null;
  }
}

function sanitizeDownloadFilename(rawName, fallbackFormat = 'txt') {
  const fmtKey = String(fallbackFormat || 'txt').toLowerCase().replace(/^\./, '');
  const meta = FILE_FORMAT_META[fmtKey] || FILE_FORMAT_META.txt;
  let base = String(rawName || '')
    .replace(/\\/g, '/')
    .split('/')
    .pop() || '';
  base = base
    .replace(/[\u0000-\u001F\u007F<>:"|?*]/g, '')
    .replace(/^\.+/, '')
    .trim();
  if (!base) {
    base = `yogi-output-${Date.now()}.${meta.ext}`;
  }
  const hasExt = /\.[a-z0-9]{1,8}$/i.test(base);
  if (!hasExt) {
    base = `${base}.${meta.ext}`;
  }
  return base.slice(0, 120);
}

function inferFormatAndMime(filename, explicitFormat = '') {
  const fmtKey = String(explicitFormat || '').toLowerCase().replace(/^\./, '');
  if (fmtKey && FILE_FORMAT_META[fmtKey]) {
    return { format: FILE_FORMAT_META[fmtKey].ext, mimeType: FILE_FORMAT_META[fmtKey].mimeType };
  }
  const extMatch = /\.([a-z0-9]{1,8})$/i.exec(String(filename || ''));
  const ext = extMatch ? extMatch[1].toLowerCase() : 'txt';
  const meta = FILE_FORMAT_META[ext] || FILE_FORMAT_META.txt;
  return { format: meta.ext, mimeType: meta.mimeType };
}

function extractUrlFromGoal(goal) {
  const m = /https?:\/\/[^\s"'<>()]+/i.exec(String(goal || ''));
  if (!m) return null;
  try {
    const u = new URL(m[0]);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.href;
  } catch {}
  return null;
}

function buildConcurrencyLimitError(tierCap, locale = 'ko') {
  const isKo = locale !== 'en';
  const msg = tierCap.plan === 'free'
    ? (isKo
      ? '무료 플랜은 한 번에 1개 탭에서만 실행할 수 있어요. Pro(2탭)·Max(6탭)로 업그레이드하면 여러 탭에서 요기가 동시에 작업해요.'
      : 'Free supports 1 active tab at a time. Upgrade to Pro (2 tabs) or Max (6 tabs) to run multiple Yogi teammates in parallel.')
    : tierCap.plan === 'pro'
      ? (isKo
        ? `Pro 플랜은 동시에 최대 ${tierCap.value}개 탭까지 실행할 수 있어요. 다른 작업이 끝난 뒤 이어서 실행하거나 Max(최대 6탭)로 업그레이드해 보세요.`
        : `Pro supports up to ${tierCap.value} simultaneous tabs. Wait for one to finish or upgrade to Max (up to 6 tabs).`)
      : (isKo
        ? `동시에 최대 ${tierCap.value}개 작업까지 실행할 수 있어요. 다른 작업이 끝난 뒤 이어서 실행해 주세요.`
        : `Up to ${tierCap.value} tasks can run simultaneously. Wait for one to finish first.`);
  return Object.assign(new Error(msg), {
    code: 'concurrency_limit',
    plan: tierCap.plan,
    cap: tierCap.value,
    requiresUpgrade: tierCap.plan !== 'max',
  });
}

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
  const tasksSnapshot = {};
  for (const [k, v] of Object.entries(store.tasksById || {})) {
    if (!v) continue;
    tasksSnapshot[k] = {
      ...v,
      ...(v.liveActivity ? { liveActivity: { ...v.liveActivity } } : {}),
    };
  }
  chrome.runtime.sendMessage({
    type: 'YOGI_TASKS_UPDATED',
    tasksById: tasksSnapshot,
    focusTaskId,
  }).catch(() => {});
}

const AFFIRMATIVE_APPROVAL_RE = /^(?:네|예|응|좋아(?:요)?|진행(?:해|할게요|해주세요|해요)?|승인(?:해|할게요|합니다|해요)?|확인|보내(?:줘|세요)?|전송(?:해|해줘|해주세요)?|삭제(?:해|해줘|해주세요)?|결제(?:해|해줘|해주세요)?|yes|yep|yeah|ok(?:ay)?|sure|approve[d]?|proceed|confirm(?:ed)?|go\s*ahead|do\s*it|continue|send(?:\s*it)?|submit(?:\s*it)?|delete(?:\s*it)?)$/i;

function safeUrlOrigin(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl) return '';
  try {
    return new URL(rawUrl).origin;
  } catch {
    return '';
  }
}

function buildApprovedActionSignature(action, url = '') {
  if (!action || typeof action !== 'object') return '';
  const tool = String(action.tool || '').trim().toLowerCase();
  const ref = String(action.args?.ref || '').trim().toLowerCase();
  const reason = String(action.args?.reason || '').trim().toLowerCase().slice(0, 80);
  const origin = safeUrlOrigin(url);
  return `${origin}|${tool}|${ref}|${reason}`;
}

function findMatchingApprovedIntent(state, action, url = '', { hasActiveModal = false } = {}) {
  const intents = Array.isArray(state?.approvedIntents) ? state.approvedIntents : [];
  if (intents.length === 0 || !action) return null;
  const now = Date.now();
  const sig = buildApprovedActionSignature(action, url);
  const ref = String(action.args?.ref || '').trim().toLowerCase();
  const tool = String(action.tool || '').trim().toLowerCase();
  const origin = safeUrlOrigin(url);

  for (let i = intents.length - 1; i >= 0; i--) {
    const entry = intents[i];
    if (!entry || (now - Number(entry.approvedAt || 0)) > 90_000) continue;
    if (entry.signature && sig && entry.signature === sig) {
      return { index: i, entry, matchType: 'signature' };
    }
    if (
      entry.ref &&
      ref &&
      entry.ref === ref &&
      entry.tool === tool &&
      (!entry.origin || !origin || entry.origin === origin)
    ) {
      return { index: i, entry, matchType: 'ref' };
    }
    if (
      Number(entry.followUpBudget) > 0 &&
      entry.reasonCode === 'consequential_action' &&
      (!entry.origin || !origin || entry.origin === origin) &&
      (now - Number(entry.approvedAt || 0)) <= 30_000 &&
      (
        (Number.isInteger(entry.approvedStep) && state.stepsUsed === entry.approvedStep) ||
        (hasActiveModal && Number.isInteger(entry.approvedStep) && state.stepsUsed <= entry.approvedStep + 1)
      ) &&
      ['click', 'double_click', 'click_point'].includes(tool)
    ) {
      return { index: i, entry, matchType: 'followup' };
    }
  }
  return null;
}

export async function getPrefs() {
  try {
    const [sync, local] = await Promise.all([
      chrome.storage.sync.get([
        'actionMode',
        'locale',
        'theme',
        'voiceStyle',
        'subtitlesEnabled',
        'yogiCharacter',
        'turboMode',
        'annotationAutoFadeMs',
        'speechStyle',
        'chatBubbleColor',
        'soundEffectsEnabled',
      ]),
      chrome.storage.local.get(['yogiActiveCustomPet']),
    ]);
    const uiLang = chrome.i18n?.getUILanguage?.() || 'en';
    const speechStyle = sync?.speechStyle === 'casual' || sync?.speechStyle === 'polite'
      ? sync.speechStyle
      : (sync?.yogiCharacter?.persona === 'friendly_casual' ? 'casual' : 'polite');
    return {
      mode: ['auto', 'ask', 'guide'].includes(sync?.actionMode) ? sync.actionMode : 'auto',
      locale: sync?.locale === 'en' || sync?.locale === 'ko' ? sync.locale : (/^ko\b/i.test(uiLang) ? 'ko' : 'en'),
      theme: sync?.theme || 'system',
      voiceStyle: sync?.voiceStyle || 'gentle',
      speechStyle,
      chatBubbleColor: typeof sync?.chatBubbleColor === 'string' ? sync.chatBubbleColor : 'default',
      soundEffectsEnabled: sync?.soundEffectsEnabled !== false,
      subtitlesEnabled: sync?.subtitlesEnabled !== false,
      character: sync?.yogiCharacter || null,
      turboMode: Boolean(sync?.turboMode),
      annotationAutoFadeMs: sanitizeAnnotationAutoFadeMs(sync?.annotationAutoFadeMs),
      customPet: local?.yogiActiveCustomPet || null,
      isProOrMax: cachedConcurrencyCap.plan === 'pro' || cachedConcurrencyCap.plan === 'max',
    };
  } catch {
    return {
      mode: 'auto',
      locale: 'en',
      theme: 'system',
      voiceStyle: 'gentle',
      subtitlesEnabled: true,
      character: null,
      turboMode: false,
      annotationAutoFadeMs: 4000,
      customPet: null,
      isProOrMax: false,
    };
  }
}

export async function broadcastSyncPrefs(prefsOverride = null) {
  const prefs = prefsOverride || await getPrefs();
  try {
    const tabs = await chrome.tabs?.query?.({}).catch(() => []);
    await Promise.all(
      (tabs || [])
        .filter((t) => t?.id && !isRestrictedUrl(t.url))
        .map((t) => chrome.tabs?.sendMessage?.(t.id, { type: 'YOGI_SYNC_PREFS', prefs })?.catch?.(() => {}))
    );
  } catch {}
  return prefs;
}

async function resolveAccountTierCap() {
  const now = Date.now();
  if (now - cachedConcurrencyCap.fetchedAt < 45_000) {
    return cachedConcurrencyCap;
  }
  try {
    const status = await fetchAccountStatus();
    if (status?.state === 'signed_in') {
      const plan = status.plan === 'max' ? 'max' : (status.plan === 'pro' ? 'pro' : 'free');
      const expectedCap = plan === 'max' ? 6 : (plan === 'pro' ? 2 : 1);
      const cap = plan === 'free'
        ? 1
        : (Number.isInteger(status.maxConcurrentTasks) && status.maxConcurrentTasks > 0
          ? Math.min(expectedCap, status.maxConcurrentTasks)
          : expectedCap);
      cachedConcurrencyCap = { value: cap, plan, fetchedAt: now };
      cachedAccountStatus = {
        plan,
        isPaid: Boolean(status.isPaid ?? (plan !== 'free' && !status.trial)),
        trial: Boolean(status.trial),
        trialEligible: Boolean(status.trialEligible),
        currency: status.currency || null,
        topupPacks: Array.isArray(status.topupPacks) ? status.topupPacks : [],
        fetchedAt: now,
      };
      chrome.storage?.local?.set?.({ yogiPlanIsPaid: plan === 'pro' || plan === 'max' }).catch?.(() => {});
      return cachedConcurrencyCap;
    }
  } catch {}
  return cachedConcurrencyCap;
}

function buildLiveActivity(state, {
  kind = 'thinking',
  label = '',
  detail = '',
  filename = null,
  format = null,
  stepNumber = null,
  searchMode = null,
} = {}) {
  const act = {
    kind,
    label: String(label || state?.liveStatus || '').slice(0, 120),
    detail: String(detail || '').slice(0, 200),
    startedAt: Number.isFinite(state?.liveActivity?.startedAt) ? state.liveActivity.startedAt : Date.now(),
    executionMode: state?.executionMode || 'foreground',
  };
  if (filename) act.filename = String(filename).slice(0, 120);
  if (format) act.format = String(format).slice(0, 16);
  if (Number.isInteger(stepNumber)) act.stepNumber = stepNumber;
  if (searchMode) act.searchMode = searchMode;
  return act;
}

function formatTurnTextForContext(m, maxChars = 1400) {
  if (!m || typeof m !== 'object') return '';
  let base = String(m.text || '').trim();
  if (!base) return '';
  const extras = [];
  if (m.pageQuote && typeof m.pageQuote.text === 'string' && m.pageQuote.text.trim()) {
    extras.push(`[Quoted: "${m.pageQuote.text.trim().slice(0, 200)}"]`);
  }
  if (Array.isArray(m.attachments) && m.attachments.length > 0) {
    const names = m.attachments.map((a) => a?.name).filter(Boolean).join(', ');
    if (names) extras.push(`[Attachments: ${names}]`);
  }
  if (Array.isArray(m.artifacts) && m.artifacts.length > 0) {
    const names = m.artifacts.map((a) => a?.filename).filter(Boolean).join(', ');
    if (names) extras.push(`[Artifacts: ${names}]`);
  }
  if (Array.isArray(m.sources) && m.sources.length > 0) {
    const urls = m.sources.slice(0, 5).map((s) => s?.url).filter(Boolean).join(', ');
    if (urls) extras.push(`[Sources: ${urls}]`);
  }
  if (extras.length > 0) {
    base = `${base}\n${extras.join(' ')}`;
  }
  return base.slice(0, maxChars);
}

function buildConversationHistoryForModel(messages, limit = 16, maxCharsPerTurn = 1400) {
  return (Array.isArray(messages) ? messages : [])
    .slice(-limit)
    .filter((m) => m && typeof m.text === 'string' && m.text.trim())
    .map((m) => ({
      role: m.role === 'user' ? 'user' : 'agent',
      text: formatTurnTextForContext(m, maxCharsPerTurn),
    }))
    .filter((m) => m.text);
}

function buildAttachmentsContextString(attachments, maxChars = 3000) {
  if (!Array.isArray(attachments) || attachments.length === 0) return '';
  const parts = [];
  for (const att of attachments.slice(0, 3)) {
    if (!att || typeof att !== 'object') continue;
    const text = typeof att.text === 'string' && att.text.trim()
      ? att.text.trim()
      : (typeof att.summary === 'string' ? att.summary.trim() : '');
    if (text) {
      parts.push(`[${String(att.name || 'file').slice(0, 80)}]\n${text.slice(0, 1400)}`);
    } else {
      parts.push(`[${String(att.name || 'file').slice(0, 80)} (${att.kind || 'file'})]`);
    }
  }
  return parts.join('\n\n').slice(0, maxChars);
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
    ...(typeof state.lastExtractedData === 'string' && state.lastExtractedData
      ? { lastExtractedData: state.lastExtractedData.slice(0, 4000) }
      : {}),
    ...(Array.isArray(state.lastWebSources) && state.lastWebSources.length
      ? { lastWebSources: state.lastWebSources.slice(0, 8) }
      : {}),
  }, { syncRemote }).catch(() => {});
}

export function invalidateAccountCapCache() {
  cachedConcurrencyCap.fetchedAt = 0;
  cachedAccountStatus.fetchedAt = 0;
}

export async function syncTabFaviconBadge(tabId, { active = false, teammate = null } = {}) {
  if (!tabId) return false;
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab || isRestrictedUrl(tab.url)) return false;
  const payload = active
    ? { type: 'YOGI_SET_TAB_FAVICON', active: true, teammate: teammate || TEAMMATE_ROSTER[0] }
    : { type: 'YOGI_SET_TAB_FAVICON', active: false };
  await chrome.tabs.sendMessage(tabId, payload).catch(() => {});
  return true;
}

function formatTaskGroupTitle(goal, locale = 'ko') {
  const prefix = locale === 'en' ? 'Yogi · ' : '요기 · ';
  const cleanGoal = String(goal || '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleanGoal) {
    return locale === 'en' ? 'Yogi' : '요기';
  }
  const maxGoalLen = Math.max(4, 24 - prefix.length);
  const shortGoal = cleanGoal.length > maxGoalLen
    ? `${cleanGoal.slice(0, maxGoalLen - 1).trimEnd()}…`
    : cleanGoal;
  return `${prefix}${shortGoal}`;
}

function pickTaskTabGroupColor(store, task, teammate = null) {
  const usedColors = new Set();
  for (const t of Object.values(store?.tasksById || {})) {
    if (!t || (task && t.taskId === task.taskId)) continue;
    if (ACTIVE_TEAMMATE_STATUSES.has(t.status) && t.tabGroupColor) {
      usedColors.add(t.tabGroupColor);
    }
  }
  if (task?.tabGroupColor && VALID_TAB_GROUP_COLORS.has(task.tabGroupColor)) {
    return task.tabGroupColor;
  }
  const preferred = VALID_TAB_GROUP_COLORS.has(teammate?.tabGroupColor)
    ? teammate.tabGroupColor
    : null;
  if (preferred && !usedColors.has(preferred)) {
    return preferred;
  }
  const freeColor = TAB_GROUP_COLOR_CYCLE.find((c) => !usedColors.has(c));
  return freeColor || preferred || 'purple';
}

export async function syncYogiTabGroup({ taskId = null, tabId, plan, locale = 'ko', teammate = null, goal = '', force = false } = {}) {
  if (!tabId || !chrome.tabs?.group || !chrome.tabGroups?.update) return null;

  try {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab || tab.pinned || !Number.isInteger(tab.windowId)) return null;

    const windowId = tab.windowId;
    const store = await ensureStoreLoaded();
    const task = (taskId && store.tasksById[taskId])
      || Object.values(store.tasksById).find((t) => t && (t.activeTabId === tabId || t.childTabIds?.includes(tabId)))
      || null;

    const windowTabs = await chrome.tabs.query({ windowId }).catch(() => []);
    const windowTabMap = new Map((windowTabs || []).map((t) => [t.id, t]));

    const tabIdSet = new Set([tabId]);
    if (task) {
      for (const tid of [
        task.activeTabId,
        ...(Array.isArray(task.childTabIds) ? task.childTabIds : []),
        ...(Array.isArray(task.openedByYogiTabIds) ? task.openedByYogiTabIds : []),
      ]) {
        if (!tid) continue;
        const tabObj = windowTabMap.get(tid);
        if (!windowTabs?.length || (tabObj && !tabObj.pinned)) {
          tabIdSet.add(tid);
        }
      }
    }

    const tabIds = [...tabIdSet];
    let existingGroupId = task?.tabGroupId ?? null;
    if (existingGroupId !== null && typeof chrome.tabGroups?.query === 'function') {
      const existingGroups = await chrome.tabGroups.query({ windowId }).catch(() => null);
      if (Array.isArray(existingGroups) && !existingGroups.some((g) => g?.id === existingGroupId)) {
        existingGroupId = null;
      }
    }

    let groupId = null;
    if (existingGroupId !== null) {
      try {
        groupId = await chrome.tabs.group({ groupId: existingGroupId, tabIds });
      } catch {
        groupId = null;
      }
    }

    if (groupId === null) {
      groupId = await chrome.tabs.group({
        tabIds,
        createProperties: { windowId },
      });
    }

    if (Number.isInteger(groupId)) {
      const color = pickTaskTabGroupColor(store, task, teammate || task?.teammate);
      const title = formatTaskGroupTitle(task?.goal || goal, locale || task?.locale || 'ko');
      await chrome.tabGroups.update(groupId, {
        title,
        color,
        collapsed: false,
      }).catch(() => {});

      if (task?.taskId) {
        await mutateStore((st) => {
          const s = st.tasksById[task.taskId];
          if (!s) return;
          s.tabGroupId = groupId;
          s.tabGroupTitle = title;
          s.tabGroupColor = color;
        });
      }
      yogiTabGroupIdByWindow.set(windowId, groupId);
      return groupId;
    }
    return null;
  } catch {
    return null;
  }
}

export async function ungroupYogiTabIfIdle(tabId, expectedGroupId = null, remainingTasks = null) {
  if (!tabId || !chrome.tabs?.ungroup) return;
  try {
    const store = await ensureStoreLoaded();
    const taskPool = Array.isArray(remainingTasks)
      ? remainingTasks
      : (remainingTasks && typeof remainingTasks === 'object'
        ? Object.values(remainingTasks)
        : Object.values(store.tasksById));

    const hasActiveOnTab = taskPool.some(
      (t) =>
        t &&
        RUNNING_OR_WAITING_STATUSES.has(t.status) &&
        (
          t.activeTabId === tabId ||
          t.originTabId === tabId ||
          t.childTabIds?.includes(tabId) ||
          t.openedByYogiTabIds?.includes(tabId) ||
          t.userRequestedOpenTabIds?.includes(tabId)
        )
    );
    if (hasActiveOnTab) return;

    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab || !Number.isInteger(tab.groupId) || tab.groupId === -1) return;

    const trackedGroupId = yogiTabGroupIdByWindow.get(tab.windowId);
    let isYogiGroup = (expectedGroupId !== null && expectedGroupId === tab.groupId)
      || (trackedGroupId !== undefined && trackedGroupId === tab.groupId);
    if (!isYogiGroup && chrome.tabGroups?.get) {
      const grp = await chrome.tabGroups.get(tab.groupId).catch(() => null);
      if (grp && (
        grp.title === '요기' ||
        grp.title === 'Yogi' ||
        grp.title?.startsWith('요기 ·') ||
        grp.title?.startsWith('Yogi ·')
      )) {
        isYogiGroup = true;
      }
    }
    if (!isYogiGroup) return;

    await chrome.tabs.ungroup(tabId).catch(() => {});

    const windowTabs = await chrome.tabs.query({ windowId: tab.windowId }).catch(() => []);
    const windowTabIds = new Set((windowTabs || []).map((t) => t.id));
    const anyTaskInWindow = taskPool.some(
      (t) => t && RUNNING_OR_WAITING_STATUSES.has(t.status) && windowTabIds.has(t.activeTabId)
    );
    if (!anyTaskInWindow) {
      yogiTabGroupIdByWindow.delete(tab.windowId);
    }
  } catch {}
}

export async function cleanupFinishedTaskTabs(state, remainingTasks = null) {
  if (!state) return;

  const store = await ensureStoreLoaded();
  const taskPool = Array.isArray(remainingTasks)
    ? remainingTasks
    : (remainingTasks && typeof remainingTasks === 'object'
      ? Object.values(remainingTasks)
      : Object.values(store.tasksById));

  // 1. Collect all tab IDs still referenced by other active tasks (running / awaiting_approval / awaiting_permission)
  const otherTasks = taskPool.filter((t) => t && t.taskId !== state.taskId);
  const otherActiveTabIds = new Set();
  for (const t of otherTasks) {
    if (!RUNNING_OR_WAITING_STATUSES.has(t.status)) continue;
    const refs = [
      t.activeTabId,
      t.originTabId,
      ...(Array.isArray(t.childTabIds) ? t.childTabIds : []),
      ...(Array.isArray(t.openedByYogiTabIds) ? t.openedByYogiTabIds : []),
      ...(Array.isArray(t.userRequestedOpenTabIds) ? t.userRequestedOpenTabIds : []),
    ];
    for (const tid of refs) {
      if (tid) otherActiveTabIds.add(tid);
    }
  }

  // 2. Close every temporary tab opened by Yogi that is NOT originTabId, NOT user-requested, and NOT used by another active task
  const originTabId = state.originTabId ?? null;
  const userRequestedSet = new Set(
    Array.isArray(state.userRequestedOpenTabIds) ? state.userRequestedOpenTabIds.filter(Boolean) : []
  );
  const openedByYogi = [
    ...new Set(Array.isArray(state.openedByYogiTabIds) ? state.openedByYogiTabIds.filter(Boolean) : []),
  ];
  const closedTabIds = new Set();

  for (const tid of openedByYogi) {
    if (tid === originTabId) continue;
    if (userRequestedSet.has(tid)) continue;
    if (otherActiveTabIds.has(tid)) continue;
    await syncTabFaviconBadge(tid, { active: false }).catch(() => {});
    if (typeof chrome.tabs?.remove === 'function') {
      await chrome.tabs.remove(tid).catch(() => {});
    }
    closedTabIds.add(tid);
  }

  // 3. Ungroup any remaining tabs (originTabId, activeTabId, userRequestedOpenTabIds, childTabIds) not used by another active task
  const remainingTabIds = [
    ...new Set([
      originTabId,
      state.activeTabId,
      ...userRequestedSet,
      ...(Array.isArray(state.childTabIds) ? state.childTabIds : []),
      ...openedByYogi,
    ].filter((tid) => tid && !closedTabIds.has(tid) && !otherActiveTabIds.has(tid))),
  ];

  for (const tid of remainingTabIds) {
    await syncTabFaviconBadge(tid, { active: false }).catch(() => {});
    await ungroupYogiTabIfIdle(tid, state.tabGroupId ?? null, otherTasks).catch(() => {});
  }
}

export async function maybeTriggerTaskConfetti(state) {
  if (!state || state.status !== 'done') return false;
  try {
    const sync = await chrome.storage?.sync?.get?.(['confettiEnabled']).catch(() => ({}));
    if (sync?.confettiEnabled === false) return false;

    const payload = {
      type: 'YOGI_TASK_CONFETTI',
      taskId: state.taskId,
      color: state.teammate?.color || '#885cf5',
      ...(state.teammate?.palette ? { palette: state.teammate.palette } : {}),
    };
    chrome.runtime?.sendMessage?.(payload).catch?.(() => {});
    return true;
  } catch {
    return false;
  }
}

async function completeFirstUseGuideIfActive(state) {
  try {
    const [local, syncState] = await Promise.all([
      chrome.storage?.local?.get?.(['yogiFirstUseGuide']).catch(() => ({})),
      chrome.storage?.sync?.get?.(['firstUseGuideDone', 'firstUseGuideState', 'onboardingBonusClaimed', 'onboardingBonusPending']).catch(() => ({})),
    ]);
    const guide = local?.yogiFirstUseGuide;
    const isSyncGuidePending = syncState?.firstUseGuideDone !== true && syncState?.firstUseGuideState === 'first_task';
    const isBonusRetryPending = syncState?.onboardingBonusPending === true && syncState?.onboardingBonusClaimed !== true;
    if ((!guide || !guide.active) && !isSyncGuidePending && !isBonusRetryPending) return null;

    let bonusResult = null;
    let bonusSettled = syncState?.onboardingBonusClaimed === true;
    if (!bonusSettled) {
      try {
        bonusResult = await claimOnboardingBonus();
        if (bonusResult && (bonusResult.granted === true || bonusResult.alreadyClaimed === true)) {
          bonusSettled = true;
        }
      } catch {
        bonusResult = null;
      }
    }

    const nextGuide = {
      ...(guide || {}),
      active: false,
      step: 4,
      completedAt: Date.now(),
    };
    await Promise.all([
      chrome.storage?.local?.set?.({ yogiFirstUseGuide: nextGuide }).catch(() => {}),
      chrome.storage?.sync?.set?.({
        firstUseGuideDone: true,
        firstUseGuideState: 'complete',
        onboardingBonusClaimed: bonusSettled,
        onboardingBonusPending: !bonusSettled,
      }).catch(() => {}),
    ]);

    const prefs = await getPrefs();
    const syncPayload = {
      type: 'YOGI_FIRST_USE_GUIDE_SYNC',
      guide: nextGuide,
      locale: state?.locale || prefs.locale,
      character: prefs.character || null,
      bonusGranted: Boolean(bonusResult?.granted),
      bonusCredits: Number(bonusResult?.bonusCredits || 0),
    };
    chrome.runtime?.sendMessage?.(syncPayload).catch?.(() => {});
    chrome.runtime?.sendMessage?.({
      type: 'YOGI_ONBOARDING_COMPLETE',
      bonusGranted: Boolean(bonusResult?.granted),
      bonusCredits: Number(bonusResult?.bonusCredits || 0),
      locale: state?.locale || prefs.locale,
    }).catch?.(() => {});

    const targetTabId = state?.activeTabId || guide.targetTabId;
    if (targetTabId) {
      const tab = await chrome.tabs?.get?.(targetTabId).catch(() => null);
      if (tab && !isRestrictedUrl(tab.url)) {
        try {
          await chrome.tabs.sendMessage(targetTabId, syncPayload);
        } catch {
          const hasOriginPerm = await hasTabOriginPermission(tab.url);
          if (hasOriginPerm && chrome.scripting?.executeScript) {
            await chrome.scripting.executeScript({
              target: { tabId: targetTabId },
              files: ['ui/theme-sync.js', 'content/first-use-guide.js'],
            }).catch(() => {});
            await chrome.tabs.sendMessage(targetTabId, syncPayload).catch(() => {});
          }
        }
      }
    }
    return nextGuide;
  } catch {
    return null;
  }
}

async function syncToolbarWorkingState() {
  try {
    const store = await ensureStoreLoaded();
    const anyRunning = Object.values(store.tasksById).some((t) => t && t.status === 'running');
    await syncToolbarIcon({ state: anyRunning ? 'running' : 'idle' }).catch(() => {});
  } catch {}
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
    await chrome.tabs.sendMessage(tabId, {
      type: 'YOGI_SYNC_PREFS',
      prefs,
    }).catch(() => {});
    if (taskState?.status === 'running' && taskState.activeTabId === tabId) {
      await syncTabFaviconBadge(tabId, { active: true, teammate: taskState.teammate });
    }
    return true;
  } catch {
    return false;
  }
}

async function pushStateToTab(state) {
  if (!state) return;
  await broadcastTasks(state.taskId);
  void syncToolbarWorkingState();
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
  if (state.status === 'running') {
    await syncTabFaviconBadge(state.activeTabId, { active: true, teammate: state.teammate });
  } else {
    await syncTabFaviconBadge(state.activeTabId, { active: false });
  }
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

// Captures crisp viewport JPEG with temporary Set-of-Marks badges (<80ms flicker-free, <=1280px, JPEG 68).
// Only captures if tabId is currently active in its window (so background Pro/Max tabs never capture the wrong tab!).
async function captureSomViewportScreenshot(tabId, { showSom = true } = {}) {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (!tab || !tab.active || isRestrictedUrl(tab.url)) {
      return { screenshot: null, somActive: false };
    }
    // v2.10 Secret-Safe Screenshot Guard: refuse capture if Vault fill is in flight or secret is exposed
    if (await isSecretExposedOnTab(tabId)) {
      console.info('[Yogi security] screenshot_blocked_secret_exposed', { tabId });
      return { screenshot: null, somActive: false, blockedReason: 'screenshot_blocked_secret_exposed' };
    }
    const somRes = showSom
      ? await chrome.tabs.sendMessage(tabId, { type: 'YOGI_SOM_SHOW' }).catch(() => null)
      : null;
    try {
      let dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, {
        format: 'jpeg',
        quality: showSom ? 68 : 55,
      });
      if (
        typeof dataUrl === 'string' &&
        typeof createImageBitmap === 'function' &&
        typeof OffscreenCanvas === 'function'
      ) {
        let bmp = null;
        try {
          const blob = await (await fetch(dataUrl)).blob();
          bmp = await createImageBitmap(blob);
          const targetW = showSom ? 1280 : 640;
          if (bmp.width > targetW) {
            const targetH = Math.max(1, Math.round(bmp.height * (targetW / bmp.width)));
            const canvas = new OffscreenCanvas(targetW, targetH);
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.drawImage(bmp, 0, 0, targetW, targetH);
              const outBlob = await canvas.convertToBlob({ type: 'image/jpeg', quality: showSom ? 0.68 : 0.56 });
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
      if (showSom) {
        await chrome.tabs.sendMessage(tabId, { type: 'YOGI_SOM_HIDE' }).catch(() => {});
      }
    }
  } catch {
    if (showSom) {
      await chrome.tabs.sendMessage(tabId, { type: 'YOGI_SOM_HIDE' }).catch(() => {});
    }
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

async function executeVaultFillOnTab(state, args = {}) {
  const tabId = state.activeTabId;
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  const tabUrl = tab?.url || state.tabUrl || '';
  const domain = extractAccessDomain(tabUrl);

  // v2.10 Write-Before-Action Audit Log: MUST succeed before decrypting or autofilling Vault credentials
  await appendAccessLog({
    category: 'fill_send',
    domain,
    label: state.locale === 'en' ? `Filled saved login on ${domain}` : `${domain} 저장된 로그인 입력`,
    rawAction: `fill_vault_credential:${String(args.vaultId || '').slice(0, 48)}`,
    tabUrl,
  });

  markVaultFillInFlight(tabId, true);
  try {
    const cred = await decryptVaultEntryForDomain(args.vaultId, tabUrl);
    if (cred.password) registerTabVaultSecret(tabId, cred.password);
    const payload = {
      usernameRef: args.usernameRef || null,
      passwordRef: args.passwordRef || null,
      username: cred.username,
      password: cred.password,
      submit: Boolean(args.submit),
    };
    let navigatedDuringExec = false;
    let res = await chrome.tabs.sendMessage(tabId, {
      type: 'YOGI_FILL_VAULT',
      ...payload,
    }).catch((err) => {
      if (/message port closed|channel closed|receiving end does not exist/i.test(err?.message || '')) {
        navigatedDuringExec = true;
        return null;
      }
      return null;
    });

    if (navigatedDuringExec) {
      await waitForTabSettled(tabId, 6000);
      await ensureMounted(tabId, { hidePanel: state.hideOnPagePanel !== false }).catch(() => {});
      return { outcome: 'navigated', detail: `Filled Yogi Vault credential for ${cred.domain}` };
    }

    if (!res || res.ok === false || res.error === 'Unknown message type') {
      res = await chrome.tabs.sendMessage(tabId, {
        type: 'YOGI_EXECUTE_ACTION',
        action: { tool: 'fill_vault_credential', args: payload },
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
        return { outcome: 'navigated', detail: `Filled Yogi Vault credential for ${cred.domain}` };
      }
    }

    const outcome = res?.outcome === 'error' || res?.outcome === 'no_change' ? res.outcome : 'changed';
    return {
      outcome,
      detail: `Filled Yogi Vault credential for ${cred.domain}`,
    };
  } finally {
    markVaultFillInFlight(tabId, false);
  }
}

async function executeActionOnTab(state, action, signal) {
  const tabId = state.activeTabId;
  const { tool, args = {} } = action;

  if (tool === 'fill_vault_credential') {
    return executeVaultFillOnTab(state, args);
  }

  if (tool === 'batch_actions' && Array.isArray(args.steps) && args.steps.some((s) => s?.tool === 'fill_vault_credential')) {
    const steps = args.steps.slice(0, 6);
    const details = [];
    for (let i = 0; i < steps.length; i++) {
      const sub = steps[i];
      const subRes = await executeActionOnTab(state, { tool: sub.tool, args: { ...sub, reason: args.reason } }, signal);
      details.push(sub.tool === 'fill_vault_credential' ? (subRes.detail || 'Filled Yogi Vault credential') : `${sub.tool}:${subRes.outcome}`);
      if (subRes.outcome === 'navigated' || subRes.outcome === 'error') {
        return { outcome: subRes.outcome, detail: details.join(', ') };
      }
    }
    return { outcome: 'changed', detail: details.join(', ') };
  }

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
      conversationHistory: buildConversationHistoryForModel(state.messages, 8, 800),
      attachmentsContext: buildAttachmentsContextString(state.attachments, 3000),
      attachments: sanitizeAttachmentsForRequest(state.attachments, { includeBinary: true })
        .filter((a) => a.kind === 'image')
        .slice(0, 2),
      preferredTool: state.selectedTool || null,
      pageQuote: state.pageQuote || null,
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

  if (tool === 'create_file') {
    await enforceFeatureQuota('light_file', { locale: state.locale, signal });
    const rawContent = typeof args.content === 'string' ? args.content : JSON.stringify(args.content ?? '', null, 2);
    const { format: cleanFormat, mimeType } = inferFormatAndMime(args.filename || '', args.format || 'txt');
    const safeFilename = sanitizeDownloadFilename(args.filename || `yogi-file.${cleanFormat}`, cleanFormat);
    const bytes = new TextEncoder().encode(rawContent);
    const sizeBytes = bytes.byteLength;
    const base64 = bytesToBase64(bytes);
    const dataUrl = `data:${mimeType};charset=utf-8;base64,${base64}`;

    let downloadId = null;
    if (typeof chrome.downloads?.download === 'function') {
      downloadId = await chrome.downloads.download({
        url: dataUrl,
        filename: safeFilename,
        saveAs: false,
      }).catch(() => null);
    }

    const artifact = {
      kind: 'file',
      filename: safeFilename,
      format: cleanFormat,
      mimeType,
      sizeBytes,
      dataUrl,
      ...(downloadId !== null ? { downloadId } : {}),
    };
    return {
      outcome: 'changed',
      detail: `create_file:${safeFilename} (${sizeBytes}B)`,
      extractedData: `Created file ${safeFilename} (${sizeBytes} bytes, ${mimeType}).`,
      artifacts: [artifact],
      artifactMessageText: args.reason || (state.locale === 'en'
        ? `Created and downloaded **${safeFilename}**.`
        : `**${safeFilename}** 파일을 만들어 다운로드했어요.`),
    };
  }

  if (tool === 'generate_rich_file') {
    let res;
    try {
      res = await requestCodeInterpreter({
        taskId: state.taskId,
        observationId: crypto.randomUUID(),
        task: args.task || args.prompt || state.goal,
        outputFormat: args.outputFormat || args.format || 'xlsx',
        dataSummary: args.dataSummary || state.lastExtractedData || '',
        attachments: sanitizeAttachmentsForRequest(state.attachments, { includeBinary: false }),
        locale: state.locale,
        signal,
      });
    } catch (err) {
      if (isQuotaExhaustedError(err) && !isPureFeatureGateError(err)) {
        throw err;
      }
      if (isPaywallError(err)) {
        const paywallErr = buildPaywallError('rich_file', {
          plan: err.plan || cachedConcurrencyCap.plan || 'free',
          message: err.message,
          locale: state.locale,
          used: err.used,
          limit: err.limit,
          reason: err.reason,
          status: err.status,
        });
        emitPaywallRequired(paywallErr);
        throw paywallErr;
      }
      throw err;
    }

    if (res && (res.allowed === false || res.code === 'paywall_required' || res.requiresUpgrade === true)) {
      const paywallErr = buildPaywallError('rich_file', {
        plan: res.plan || cachedConcurrencyCap.plan || 'free',
        message: res.message,
        locale: state.locale,
      });
      emitPaywallRequired(paywallErr);
      throw paywallErr;
    }

    const rawFiles = Array.isArray(res?.files) ? res.files : [];
    const artifacts = [];
    for (const file of rawFiles) {
      if (!file || typeof file !== 'object') continue;
      const { format: resolvedFmt, mimeType: inferredMime } = inferFormatAndMime(
        file.filename || '',
        file.format || args.outputFormat || 'xlsx'
      );
      const mimeType = typeof file.mimeType === 'string' && file.mimeType.trim() ? file.mimeType.trim() : inferredMime;
      const safeFilename = sanitizeDownloadFilename(file.filename || `yogi-report.${resolvedFmt}`, resolvedFmt);
      const base64 = typeof file.base64 === 'string' ? file.base64 : '';
      const dataUrl = typeof file.dataUrl === 'string' && file.dataUrl.startsWith('data:')
        ? file.dataUrl
        : (base64 ? `data:${mimeType};base64,${base64}` : '');
      if (!dataUrl) continue;

      const sizeBytes = Number.isFinite(file.sizeBytes)
        ? file.sizeBytes
        : (base64 ? Math.floor((base64.length * 3) / 4) : 0);

      let downloadId = null;
      if (typeof chrome.downloads?.download === 'function') {
        downloadId = await chrome.downloads.download({
          url: dataUrl,
          filename: safeFilename,
          saveAs: false,
        }).catch(() => null);
      }

      artifacts.push({
        kind: 'file',
        filename: safeFilename,
        format: resolvedFmt,
        mimeType,
        sizeBytes,
        dataUrl,
        ...(downloadId !== null ? { downloadId } : {}),
      });
    }

    const names = artifacts.map((a) => a.filename).join(', ');
    return {
      outcome: 'changed',
      detail: `generate_rich_file:${names || 'completed'}`,
      extractedData: res?.summary || (names ? `Generated files: ${names}` : 'Code interpreter finished.'),
      artifacts,
      artifactMessageText: res?.summary || args.reason || (state.locale === 'en'
        ? (names ? `Generated and downloaded **${names}**.` : 'Generated your document.')
        : (names ? `**${names}** 파일을 만들어 다운로드했어요.` : '요청하신 문서를 만들었어요.')),
    };
  }

  if (tool === 'generate_image') {
    let res;
    try {
      res = await requestGenerateImage({
        taskId: state.taskId,
        observationId: crypto.randomUUID(),
        prompt: args.prompt || state.goal,
        size: args.size || '1024x1024',
        locale: state.locale,
        signal,
      });
    } catch (err) {
      if (isQuotaExhaustedError(err) && !isPureFeatureGateError(err)) {
        throw err;
      }
      if (isPaywallError(err)) {
        const paywallErr = buildPaywallError('image_generation', {
          plan: err.plan || cachedConcurrencyCap.plan || 'free',
          message: err.message,
          locale: state.locale,
          used: err.used,
          limit: err.limit,
          reason: err.reason,
          status: err.status,
        });
        emitPaywallRequired(paywallErr);
        throw paywallErr;
      }
      throw err;
    }

    if (res && (res.allowed === false || res.code === 'paywall_required' || res.requiresUpgrade === true)) {
      const paywallErr = buildPaywallError('image_generation', {
        plan: res.plan || cachedConcurrencyCap.plan || 'free',
        message: res.message,
        locale: state.locale,
      });
      emitPaywallRequired(paywallErr);
      throw paywallErr;
    }

    const mimeType = typeof res?.mimeType === 'string' && res.mimeType.trim() ? res.mimeType.trim() : 'image/png';
    const ext = mimeType.includes('webp') ? 'webp' : (mimeType.includes('jpeg') ? 'jpg' : 'png');
    const safeFilename = sanitizeDownloadFilename(res?.filename || `yogi-image-${Date.now()}.${ext}`, ext);
    const imageDataUrl = typeof res?.imageDataUrl === 'string' && res.imageDataUrl.startsWith('data:')
      ? res.imageDataUrl
      : (typeof res?.base64 === 'string' && res.base64 ? `data:${mimeType};base64,${res.base64}` : '');
    const revisedPrompt = typeof res?.revisedPrompt === 'string' ? res.revisedPrompt : '';

    const artifacts = imageDataUrl
      ? [{
          kind: 'image',
          filename: safeFilename,
          mimeType,
          imageDataUrl,
          revisedPrompt,
        }]
      : [];

    return {
      outcome: imageDataUrl ? 'changed' : 'error',
      detail: `generate_image:${safeFilename}`,
      extractedData: revisedPrompt || `Generated image ${safeFilename}.`,
      artifacts,
      artifactMessageText: args.reason || (state.locale === 'en'
        ? 'Generated your image.'
        : '요청하신 이미지를 만들었어요.'),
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
    const shouldFocus = state.executionMode !== 'background';
    const created = await chrome.tabs.create({ url: args.url, active: shouldFocus, openerTabId: tabId });
    await syncTabFaviconBadge(tabId, { active: false });
    const keepForUser = isUserRequestedOpenGoal(state.goal);
    await mutateStore((store) => {
      const s = store.tasksById[state.taskId];
      if (!s) return;
      s.childTabIds = [...new Set([...(s.childTabIds || []), created.id])];
      s.openedByYogiTabIds = [...new Set([...(s.openedByYogiTabIds || []), created.id])];
      if (keepForUser) {
        s.userRequestedOpenTabIds = [...new Set([...(s.userRequestedOpenTabIds || []), created.id])];
      }
      s.activeTabId = created.id;
      store.tabToTaskId[String(created.id)] = s.taskId;
    });
    state.childTabIds = [...new Set([...(state.childTabIds || []), created.id])];
    state.openedByYogiTabIds = [...new Set([...(state.openedByYogiTabIds || []), created.id])];
    if (keepForUser) {
      state.userRequestedOpenTabIds = [...new Set([...(state.userRequestedOpenTabIds || []), created.id])];
    }
    state.activeTabId = created.id;
    await syncYogiTabGroup({
      taskId: state.taskId,
      tabId: created.id,
      plan: cachedConcurrencyCap.plan,
      locale: state.locale,
      teammate: state.teammate,
      goal: state.goal,
      force: true,
    });
    await waitForTabSettled(created.id);
    await ensureMounted(created.id, { hidePanel: state.hideOnPagePanel !== false }).catch(() => {});
    await syncTabFaviconBadge(created.id, { active: true, teammate: state.teammate });
    return { outcome: 'navigated', detail: `opened tab ${created.id}` };
  }

  if (tool === 'switch_tab') {
    const targetId = Number(args.tabId);
    if (targetId && targetId !== tabId) {
      await syncTabFaviconBadge(tabId, { active: false });
    }
    if (state.executionMode !== 'background') {
      await chrome.tabs.update(targetId, { active: true });
    }
    await mutateStore((store) => {
      const s = store.tasksById[state.taskId];
      if (!s) return;
      s.activeTabId = targetId;
      store.tabToTaskId[String(targetId)] = s.taskId;
    });
    state.activeTabId = targetId;
    await syncYogiTabGroup({
      taskId: state.taskId,
      tabId: targetId,
      plan: cachedConcurrencyCap.plan,
      locale: state.locale,
      teammate: state.teammate,
      goal: state.goal,
      force: state.executionMode === 'background',
    });
    await ensureMounted(targetId, { hidePanel: state.hideOnPagePanel !== false }).catch(() => {});
    await syncTabFaviconBadge(targetId, { active: true, teammate: state.teammate });
    return { outcome: 'changed', detail: `switched to tab ${targetId}` };
  }

  if (tool === 'close_tab') {
    const requestedId = Number(args.tabId);
    const targetId = Number.isInteger(requestedId) && requestedId > 0 ? requestedId : tabId;
    if (!targetId) {
      return { outcome: 'error', detail: 'no_tab_to_close' };
    }

    const targetTab = await chrome.tabs.get(targetId).catch(() => null);
    const targetWindowId = Number.isInteger(targetTab?.windowId) ? targetTab.windowId : undefined;
    const isClosingActiveTaskTab = targetId === state.activeTabId;

    const pickFallbackTab = (tabsList) => {
      const candidates = (Array.isArray(tabsList) ? tabsList : []).filter((t) => t?.id && t.id !== targetId);
      if (candidates.length === 0) return null;
      if (state.originTabId) {
        const originMatch = candidates.find((t) => t.id === state.originTabId && !isRestrictedUrl(t.url));
        if (originMatch) return originMatch;
      }
      const activeNonRestricted = candidates.find((t) => t.active && !isRestrictedUrl(t.url));
      if (activeNonRestricted) return activeNonRestricted;
      const anyNonRestricted = candidates.find((t) => !isRestrictedUrl(t.url));
      if (anyNonRestricted) return anyNonRestricted;
      return candidates.find((t) => t.active) || candidates[0];
    };

    let fallbackTab = null;
    if (isClosingActiveTaskTab) {
      const sameWinTabsBefore = await chrome.tabs
        .query(targetWindowId !== undefined ? { windowId: targetWindowId } : { currentWindow: true })
        .catch(() => []);
      fallbackTab = pickFallbackTab(sameWinTabsBefore);
    }

    await syncTabFaviconBadge(targetId, { active: false }).catch(() => {});
    let removed = true;
    try {
      await chrome.tabs.remove(targetId);
    } catch {
      removed = false;
    }

    if (isClosingActiveTaskTab) {
      const sameWinTabsAfter = await chrome.tabs
        .query(targetWindowId !== undefined ? { windowId: targetWindowId } : { currentWindow: true })
        .catch(() => []);
      const verifiedAfter = pickFallbackTab(sameWinTabsAfter);
      if (verifiedAfter) {
        fallbackTab = verifiedAfter;
      } else if (fallbackTab?.id) {
        const stillOpen = await chrome.tabs.get(fallbackTab.id).catch(() => null);
        if (!stillOpen) fallbackTab = null;
      }
    }

    const closedTitle = targetTab?.title ? ` ("${String(targetTab.title).slice(0, 60)}")` : '';
    const deltaSummary = `Closed tab ${targetId}${closedTitle}${isClosingActiveTaskTab
      ? (fallbackTab?.id ? `; switched active tab to ${fallbackTab.id}` : '; no remaining tabs in window')
      : ''}`;

    await mutateStore((store) => {
      const s = store.tasksById[state.taskId];
      if (!s) return;
      s.childTabIds = (Array.isArray(s.childTabIds) ? s.childTabIds : []).filter((id) => id !== targetId);
      s.openedByYogiTabIds = (Array.isArray(s.openedByYogiTabIds) ? s.openedByYogiTabIds : []).filter((id) => id !== targetId);
      s.userRequestedOpenTabIds = (Array.isArray(s.userRequestedOpenTabIds) ? s.userRequestedOpenTabIds : []).filter((id) => id !== targetId);
      delete store.tabToTaskId[String(targetId)];
      if (isClosingActiveTaskTab) {
        s.activeTabId = fallbackTab?.id ?? null;
        if (fallbackTab?.id) {
          store.tabToTaskId[String(fallbackTab.id)] = s.taskId;
          s.tabUrl = String(fallbackTab.url || '').slice(0, 500);
          s.tabTitle = String(fallbackTab.title || s.tabTitle || '').slice(0, 60);
        }
      }
      s.lastStepDeltaSummary = deltaSummary;
      s.updatedAt = Date.now();
    });

    state.childTabIds = (Array.isArray(state.childTabIds) ? state.childTabIds : []).filter((id) => id !== targetId);
    state.openedByYogiTabIds = (Array.isArray(state.openedByYogiTabIds) ? state.openedByYogiTabIds : []).filter((id) => id !== targetId);
    state.userRequestedOpenTabIds = (Array.isArray(state.userRequestedOpenTabIds) ? state.userRequestedOpenTabIds : []).filter((id) => id !== targetId);
    if (isClosingActiveTaskTab) {
      state.activeTabId = fallbackTab?.id ?? null;
      if (fallbackTab?.id) {
        if (state.executionMode !== 'background' && !fallbackTab.active) {
          await chrome.tabs.update(fallbackTab.id, { active: true }).catch(() => {});
        }
        if (!isRestrictedUrl(fallbackTab.url)) {
          await ensureMounted(fallbackTab.id, { hidePanel: state.hideOnPagePanel !== false }).catch(() => {});
          await syncTabFaviconBadge(fallbackTab.id, { active: true, teammate: state.teammate }).catch(() => {});
        }
      }
    }

    return {
      outcome: removed ? 'changed' : 'no_change',
      detail: `closed tab ${targetId}${isClosingActiveTaskTab && fallbackTab?.id ? ` -> fallback tab ${fallbackTab.id}` : ''}`,
      stepDelta: {
        urlChanged: Boolean(isClosingActiveTaskTab),
        titleChanged: Boolean(isClosingActiveTaskTab),
        summary: deltaSummary,
      },
    };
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

function buildActionLiveActivity(state, action) {
  const tool = action?.tool || '';
  const args = action?.args || {};
  const isEn = state?.locale === 'en';
  const stepNumber = (Number(state?.stepsUsed) || 0) + 1;

  if (tool === 'web_search') {
    const label = args.reason || (isEn ? 'Searching the web...' : '웹에서 찾는 중...');
    return buildLiveActivity(state, {
      kind: 'searching_bg',
      label,
      detail: args.query || state?.goal || '',
      stepNumber,
      searchMode: 'tool',
    });
  }
  if (tool === 'create_file') {
    const { format: fmt } = inferFormatAndMime(args.filename || '', args.format || 'txt');
    const filename = sanitizeDownloadFilename(args.filename || `yogi-file.${fmt}`, fmt);
    const label = args.reason || (isEn ? `Creating ${filename}...` : `${filename} 파일 만드는 중...`);
    return buildLiveActivity(state, {
      kind: 'creating_file',
      label,
      detail: isEn ? 'Formatting file content' : '내용을 정리하고 있어요',
      filename,
      format: fmt,
      stepNumber,
    });
  }
  if (tool === 'generate_rich_file') {
    const { format: fmt } = inferFormatAndMime(args.filename || '', args.outputFormat || args.format || 'xlsx');
    const filename = sanitizeDownloadFilename(args.filename || `yogi-report.${fmt}`, fmt);
    const label = args.reason || (isEn ? `Creating ${filename}...` : `${filename} 파일 만드는 중...`);
    return buildLiveActivity(state, {
      kind: 'creating_file',
      label,
      detail: args.task || (isEn ? 'Formatting document and layout' : '서식과 내용을 정리하고 있어요'),
      filename,
      format: fmt,
      stepNumber,
    });
  }
  if (tool === 'generate_image') {
    const label = args.reason || (isEn ? 'Generating image...' : '이미지 만드는 중...');
    return buildLiveActivity(state, {
      kind: 'generating_image',
      label,
      detail: args.prompt || state?.goal || '',
      format: 'png',
      stepNumber,
    });
  }
  if (tool === 'find_in_page') {
    const label = args.reason || (isEn ? 'Searching on page...' : '페이지에서 찾는 중...');
    return buildLiveActivity(state, {
      kind: 'searching_page',
      label,
      detail: args.query || '',
      stepNumber,
    });
  }
  const label = args.reason || args.caption || args.note || (isEn ? 'Working...' : '작업 중...');
  return buildLiveActivity(state, {
    kind: state?.executionMode === 'background' ? 'background_running' : 'acting',
    label,
    detail: args.reason || tool || '',
    stepNumber,
  });
}

async function runLoop(taskId) {
  if (runningLoops.has(taskId)) {
    pendingLoopRestart.add(taskId);
    return;
  }
  pendingLoopRestart.delete(taskId);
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
          s.liveActivity = null;
          s.liveStatus = s.locale === 'en' ? 'Reached step limit' : '최대 단계 도달';
          s.messages.push({
            role: 'agent',
            text: s.locale === 'en'
              ? 'Reached the step limit for this task. Start a new request to continue from here.'
              : '이 작업의 최대 단계에 도달했어요. 이어서 하실 일이 있으면 새 요청으로 맡겨 주세요.',
          });
          return s;
        });
        await distillTaskIntoSiteMemory(state).catch(() => null);
        await pushStateToTab(state);
        await cleanupFinishedTaskTabs(state);
        await completeFirstUseGuideIfActive(state);
        await maybeTriggerTaskConfetti(state);
        await maybeNotifyTaskEvent(state, 'done', state?.messages?.at(-1)?.text || '');
        break;
      }

      const activeTab = state.activeTabId
        ? await chrome.tabs.get(state.activeTabId).catch(() => null)
        : null;
      if (!activeTab) {
        state = await mutateStore((store) => {
          const s = store.tasksById[taskId];
          if (!s) return null;
          s.status = 'paused';
          s.liveActivity = null;
          s.updatedAt = Date.now();
          s.error = s.locale === 'en' ? 'The tab for this task was closed.' : '작업하던 탭이 닫혔어요.';
          return s;
        });
        await pushStateToTab(state);
        break;
      }

      const restricted = isRestrictedUrl(activeTab.url);

      if (!restricted && !(await hasTabOriginPermission(activeTab.url))) {
        let permHost = '';
        let permOrigin = '';
        try {
          const parsedUrl = new URL(activeTab.url);
          permHost = parsedUrl.host;
          permOrigin = `${parsedUrl.origin}/*`;
        } catch {}
        state = await mutateStore((store) => {
          const s = store.tasksById[taskId];
          if (!s) return null;
          s.status = 'awaiting_permission';
          s.liveActivity = null;
          s.permissionRequest = {
            origin: permOrigin,
            host: permHost,
            tabId: state.activeTabId,
            goal: s.goal,
            teammateId: s.teammateId,
            mode: s.executionMode,
          };
          s.liveStatus = s.locale === 'en' ? 'Site access needed' : '사이트 권한이 필요해요';
          s.updatedAt = Date.now();
          return s;
        });
        await pushStateToTab(state);
        break;
      }

      state = await mutateStore((store) => {
        const s = store.tasksById[taskId];
        if (!s) return null;
        s.tabTitle = String(activeTab.title || '').slice(0, 60) || s.tabTitle;
        s.updatedAt = Date.now();
        s.liveStatus = restricted
          ? (s.locale === 'en' ? 'Planning next step...' : '어디서 찾을지 계획하는 중...')
          : (s.locale === 'en' ? 'Looking at the page...' : '화면을 살펴보는 중...');
        s.liveActivity = buildLiveActivity(s, {
          kind: s.executionMode === 'background' ? 'background_running' : (restricted ? 'thinking' : 'observing'),
          label: s.liveStatus,
          detail: s.tabTitle || s.goal,
          stepNumber: s.stepsUsed + 1,
        });
        return s;
      });
      await pushStateToTab(state);

      let snapshot = null;
      let screenshot = null;
      let somActive = false;
      let screenshotDetail = 'auto';

      if (restricted) {
        snapshot = {
          url: activeTab.url || 'chrome://newtab/',
          title: activeTab.title || 'New Tab',
          viewport: null,
          scroll: null,
          activeModal: null,
          hasCanvas: false,
          focusedRef: null,
          viewportElementCount: 0,
          ariaTree: '',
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
      }

      // v2.10 Security: Scrub Vault secrets from EVERY snapshot field BEFORE computeStepDelta,
      // buildPerceptionDigest (persisted to chrome.storage.session), activeModal, or wireObservation.
      const tabSecrets = getActiveTabSecrets(state.activeTabId);
      if (tabSecrets.length > 0 && snapshot && typeof snapshot === 'object') {
        if (typeof snapshot.ariaTree === 'string') snapshot.ariaTree = scrubSecretsFromText(snapshot.ariaTree, tabSecrets);
        if (typeof snapshot.pageText === 'string') snapshot.pageText = scrubSecretsFromText(snapshot.pageText, tabSecrets);
        if (typeof snapshot.title === 'string') snapshot.title = scrubSecretsFromText(snapshot.title, tabSecrets);
        if (typeof snapshot.activeModal === 'string') {
          snapshot.activeModal = scrubSecretsFromText(snapshot.activeModal, tabSecrets);
        } else if (snapshot.activeModal && typeof snapshot.activeModal === 'object') {
          const scrubbedModal = { ...snapshot.activeModal };
          for (const k of Object.keys(scrubbedModal)) {
            if (typeof scrubbedModal[k] === 'string') {
              scrubbedModal[k] = scrubSecretsFromText(scrubbedModal[k], tabSecrets);
            }
          }
          snapshot.activeModal = scrubbedModal;
        }
        if (Array.isArray(snapshot.elements)) {
          snapshot.elements = snapshot.elements.map((el) => {
            if (!el || typeof el !== 'object') return el;
            const copy = { ...el };
            for (const f of ['label', 'value', 'ariaLabel', 'placeholder', 'text', 'context', 'name']) {
              if (typeof copy[f] === 'string') copy[f] = scrubSecretsFromText(copy[f], tabSecrets);
            }
            return copy;
          });
        }
      }

      const computedDelta = computeStepDelta(state.lastPerceptionDigest, snapshot);
      const stepDelta = state.lastStepDeltaSummary
        ? {
            ...(computedDelta || {
              urlChanged: false,
              titleChanged: false,
              scrollDeltaY: 0,
              modalOpened: false,
              modalClosed: false,
              focusedChanged: false,
              addedLines: [],
              removedLines: [],
            }),
            summary: state.lastStepDeltaSummary,
          }
        : computedDelta;
      const nextDigest = buildPerceptionDigest(snapshot);
      const recoveryHint = buildDiagnosticRecoveryHint(state.stepHistory, state.locale);
      const viewportElementCount = Number.isFinite(snapshot.viewportElementCount)
        ? snapshot.viewportElementCount
        : (Array.isArray(snapshot.elements) ? snapshot.elements.filter((e) => e?.inViewport).length : 0);
      const focusedRef = snapshot.focusedRef
        || snapshot.elements?.find((e) => e && e.focused)?.ref
        || null;

      const interactiveCount = Array.isArray(snapshot.elements) ? snapshot.elements.length : 0;

      if (!restricted && activeTab.active) {
        const secretExposed = await isSecretExposedOnTab(state.activeTabId);
        const needsAutoDetail = Boolean(
          state.forceHighDetailSom ||
          state.pendingLoopWarning ||
          recoveryHint ||
          snapshot.hasCanvas ||
          Boolean(snapshot.activeModal) ||
          viewportElementCount > 30 ||
          interactiveCount < 4
        );
        screenshotDetail = needsAutoDetail ? 'auto' : 'low';
        const hasVisualAttachment = Array.isArray(state.attachments) && state.attachments.some((a) => a?.kind === 'image');
        const shouldCaptureSom = shouldCaptureSomForStep({
          restricted,
          secretExposed,
          interactiveCount,
          hasCanvas: Boolean(snapshot.hasCanvas),
          activeModal: Boolean(snapshot.activeModal),
          recoveryHint,
          selectedTool: state.selectedTool || null,
          goal: state.goal || '',
          hasVisualAttachment,
          stepHistory: state.stepHistory,
          stepDelta,
          forceHighDetailSom: state.forceHighDetailSom,
          pendingLoopWarning: state.pendingLoopWarning,
        });

        if (shouldCaptureSom) {
          const cap = await captureSomViewportScreenshot(state.activeTabId);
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

      const openTabs = await listOpenTabs(state.activeTabId);
      const currentPrefs = await getPrefs();
      const effectiveTurboMode = Boolean(currentPrefs.turboMode);
      if (Boolean(state.turboMode) !== effectiveTurboMode) {
        await mutateStore((store) => {
          const s = store.tasksById[taskId];
          if (s) s.turboMode = effectiveTurboMode;
        });
        state.turboMode = effectiveTurboMode;
      }
      const conversationHistory = buildConversationHistoryForModel(state.messages, 16, 1400);

      const activeTeammate = state.teammate || null;
      const effectiveCharacter = activeTeammate
        ? {
            name: activeTeammate.name || currentPrefs.character?.name || '',
            persona: activeTeammate.persona || currentPrefs.character?.persona || 'warm_polite',
            speechStyle: currentPrefs.speechStyle || 'polite',
            role: activeTeammate.role || '',
            instructions: activeTeammate.instructions || '',
            customBio: activeTeammate.instructions || currentPrefs.character?.customBio || '',
          }
        : (currentPrefs.character
          ? {
              name: currentPrefs.character.name || '',
              persona: currentPrefs.character.persona || 'warm_polite',
              speechStyle: currentPrefs.speechStyle || 'polite',
              customBio: currentPrefs.character.customBio || '',
            }
          : { name: '', persona: 'warm_polite', speechStyle: currentPrefs.speechStyle || 'polite', customBio: '' });

      const vaultMatches = !restricted && snapshot.url
        ? await getMatchingVaultMetadata(snapshot.url).catch(() => [])
        : [];
      const siteMemory = !restricted && snapshot.url
        ? await getSiteMemoryForUrl(snapshot.url).catch(() => null)
        : null;
      const includeBinaryAttachments = state.stepsUsed === 0;
      const stepAttachments = Array.isArray(state.attachments) && state.attachments.length > 0
        ? sanitizeAttachmentsForRequest(state.attachments, { includeBinary: includeBinaryAttachments })
        : [];
      const boundedStepHistory = (state.stepHistory || []).slice(-8).map((s) => ({
        step: s.step,
        url: s.url,
        tool: s.tool,
        ref: s.ref || null,
        refLabel: s.refLabel || null,
        outcome: s.outcome || 'changed',
        detail: s.detail || '',
      }));

      const observation = {
        goal: state.goal,
        locale: state.locale,
        mode: state.mode,
        speechStyle: currentPrefs.speechStyle || 'polite',
        executionMode: state.executionMode || 'foreground',
        stepNumber: state.stepsUsed + 1,
        url: snapshot.url,
        title: snapshot.title,
        isRestrictedPage: restricted,
        somActive,
        hasCanvas: Boolean(snapshot.hasCanvas),
        screenshotDetail,
        viewport: snapshot.viewport || null,
        scroll: snapshot.scroll,
        ...(typeof snapshot.scrollPercent === 'number' ? { scrollPercent: snapshot.scrollPercent } : {}),
        ...(typeof snapshot.canScrollDown === 'boolean' ? { canScrollDown: snapshot.canScrollDown } : {}),
        ...(typeof snapshot.canScrollUp === 'boolean' ? { canScrollUp: snapshot.canScrollUp } : {}),
        activeModal: snapshot.activeModal,
        focusedRef,
        viewportElementCount,
        interactiveCount,
        ariaTree: typeof snapshot.ariaTree === 'string' ? snapshot.ariaTree : '',
        stepDelta,
        pageText: snapshot.pageText,
        elements: snapshot.elements,
        ...(vaultMatches.length ? { vaultMatches } : {}),
        ...(siteMemory ? { siteMemory } : {}),
        ...(stepAttachments.length ? { attachments: stepAttachments } : {}),
        openTabs,
        plan: state.plan || null,
        extractedData: state.lastExtractedData ? scrubSecretsFromText(state.lastExtractedData, tabSecrets) : null,
        stepHistory: boundedStepHistory,
        userAnswers: state.userAnswers.slice(-6),
        ...(conversationHistory.length ? { conversationHistory } : {}),
        ...(effectiveCharacter ? { character: effectiveCharacter } : {}),
        ...(state.selectedTool ? { preferredTool: state.selectedTool } : {}),
        ...(state.pageQuote ? { pageQuote: state.pageQuote } : {}),
        recoveryHint,
        loopWarning: state.pendingLoopWarning || null,
      };

      // v2.10 Slim Wire Payload: keep snapshot.elements strictly local for safety.js/executor.js;
      // omit redundant 140-object elements array when ariaTree is present.
      const wireObservation = observation.ariaTree
        ? (() => {
            const { elements: _localOnly, ...slim } = observation;
            return slim;
          })()
        : observation;

      const stepResp = await requestAgentStep({
        taskId: state.taskId,
        observationId: crypto.randomUUID(),
        observation: wireObservation,
        screenshot,
        turboMode: effectiveTurboMode,
        preferredTool: state.selectedTool || null,
        pageQuote: state.pageQuote || null,
        signal,
      });

      state = await getTask(taskId);
      if (!state || state.status !== 'running') break;

      await mutateStore((store) => {
        const s = store.tasksById[taskId];
        if (!s) return;
        s.lastPerceptionDigest = nextDigest;
        s.lastStepDeltaSummary = null;
        if (stepResp.maxSteps) s.maxSteps = stepResp.maxSteps;
        s.pendingLoopWarning = null;
      });
      if (stepResp.maxConcurrentTasks) {
        const plan = stepResp.plan === 'max' ? 'max' : (stepResp.plan === 'pro' ? 'pro' : cachedConcurrencyCap.plan);
        const expectedCap = plan === 'max' ? 6 : (plan === 'pro' ? 2 : 1);
        cachedConcurrencyCap = {
          value: plan === 'free' ? 1 : Math.min(expectedCap, Number(stepResp.maxConcurrentTasks) || expectedCap),
          plan,
          fetchedAt: Date.now(),
        };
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
        const priorFailedStep = (state.stepHistory || []).findLast(
          (s) => s && s.fingerprint === dupCheck.fingerprint && (s.outcome === 'error' || s.outcome === 'no_change')
        );
        const carryErrorCode = priorFailedStep?.outcome === 'error' ? (priorFailedStep.errorCode || priorFailedStep.detail || 'error') : null;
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
            refLabel: priorFailedStep?.refLabel || null,
            fingerprint: dupCheck.fingerprint,
            outcome: carryErrorCode ? 'error' : 'blocked_loop',
            ...(carryErrorCode ? { errorCode: carryErrorCode } : {}),
            detail: carryErrorCode ? (priorFailedStep?.detail || carryErrorCode) : 'duplicate_blocked_locally',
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
            s.needsUserHandoff = true;
            s.pendingApproval = {
              kind: 'handoff',
              reasonCode: breaker.reason || 'duplicate_fingerprint',
              question: breaker.pauseQuestion,
              options: null,
              pendingAction: null,
            };
            s.liveStatus = s.locale === 'en' ? 'Needs your handoff' : '직접 진행이 필요해요';
            s.liveActivity = buildLiveActivity(s, {
              kind: 'awaiting_approval',
              label: s.liveStatus,
              detail: breaker.pauseQuestion,
              stepNumber: s.stepsUsed + 1,
            });
            s.updatedAt = Date.now();
            return s;
          });
          await pushStateToTab(state);
          await maybeNotifyTaskEvent(state, 'awaiting_approval', breaker.pauseQuestion);
          break;
        }
        await pushStateToTab(state);
        continue;
      }

      // Hard client-side safety & approval check (checks every sub-step of batch_actions too!)
      const matchedIntent = !effectiveTurboMode
        ? findMatchingApprovedIntent(state, action, snapshot.url, {
            hasActiveModal: Boolean(snapshot.activeModal || stepDelta?.modalOpened),
          })
        : null;
      const bypassConsequential = Boolean(
        !effectiveTurboMode && (state.approvalBypassNextConsequential || matchedIntent)
      );
      const approvedCheckoutMeta = (
        matchedIntent && Array.isArray(state.approvedIntents)
          ? state.approvedIntents[matchedIntent.index]?.checkoutMeta
          : null
      ) || state.lastApprovedCheckoutMeta || null;
      const safety = evaluateActionSafety(action, observation, state.mode, state.locale, {
        turboMode: effectiveTurboMode,
        bypassConsequential,
        approvedCheckoutMeta,
      });
      if (safety.rewrittenAction) action = safety.rewrittenAction;

      if (safety.bypassedApproval) {
        state = await mutateStore((store) => {
          const s = store.tasksById[taskId];
          if (!s) return null;
          s.approvalBypassNextConsequential = false;
          s.approvedStepQuota = 0;
          if (
            matchedIntent?.matchType === 'followup' &&
            Array.isArray(s.approvedIntents) &&
            s.approvedIntents[matchedIntent.index]
          ) {
            s.approvedIntents[matchedIntent.index] = {
              ...s.approvedIntents[matchedIntent.index],
              followUpBudget: 0,
            };
          }
          return s;
        }) || state;
      } else if (!effectiveTurboMode && state.approvalBypassNextConsequential && !['wait', 'update_plan', 'ask_user'].includes(action.tool)) {
        state = await mutateStore((store) => {
          const s = store.tasksById[taskId];
          if (!s) return null;
          const nextQuota = Math.max(0, (Number(s.approvedStepQuota) || 1) - 1);
          s.approvedStepQuota = nextQuota;
          if (nextQuota <= 0) {
            s.approvalBypassNextConsequential = false;
          }
          return s;
        }) || state;
      }

      if (!safety.allowed) {
        state = await mutateStore((store) => {
          const s = store.tasksById[taskId];
          if (!s) return null;
          s.status = 'awaiting_approval';
          s.pendingApproval = {
            kind: safety.kind || 'approval',
            reasonCode: safety.reasonCode || null,
            question: safety.question,
            options: null,
            pendingAction: action,
            checkoutMeta: safety.checkoutMeta || null,
            priceIncrease: safety.priceIncrease || null,
          };
          s.liveStatus = s.locale === 'en' ? 'Needs your OK' : '확인이 필요해요';
          s.liveActivity = buildLiveActivity(s, {
            kind: 'awaiting_approval',
            label: s.liveStatus,
            detail: safety.question,
            stepNumber: s.stepsUsed + 1,
          });
          s.updatedAt = Date.now();
          return s;
        });
        await pushStateToTab(state);
        await maybeNotifyTaskEvent(state, 'awaiting_approval', safety.question);
        break;
      }

      if (action.tool === 'ask_user') {
        const dupQuestion = detectDuplicateQuestion(state.askedQuestions || [], action.args?.question);
        if (dupQuestion?.duplicate) {
          const priorAns = dupQuestion.priorAnswer || '(already answered)';
          const sternWarning = state.locale === 'en'
            ? `DUPLICATE QUESTION BLOCKED: You already asked this question and the user answered: "${priorAns}". Do NOT ask again—act immediately with this answer or call finish().`
            : `중복 질문 차단: 이미 같은 질문을 해서 사용자가 "${priorAns}"라고 답했어요. 다시 묻지 말고 이 답변을 반영해 즉시 실행하거나 finish()를 호출하세요.`;
          state = await mutateStore((store) => {
            const s = store.tasksById[taskId];
            if (!s) return null;
            s.pendingLoopWarning = sternWarning;
            s.stepHistory.push({
              step: s.stepsUsed,
              url: snapshot.url,
              tool: 'ask_user',
              outcome: 'blocked_loop',
              detail: 'duplicate_question_blocked',
            });
            s.updatedAt = Date.now();
            return s;
          });
          let consecutiveDupQuestions = 0;
          const hist = state?.stepHistory || [];
          for (let i = hist.length - 1; i >= 0; i -= 1) {
            if (hist[i]?.detail === 'duplicate_question_blocked') consecutiveDupQuestions += 1;
            else break;
          }
          const breaker = evaluateCircuitBreaker(hist, snapshot.url, state.locale);
          if (consecutiveDupQuestions >= 2 || breaker.circuitOpen) {
            const handoffQuestion = consecutiveDupQuestions >= 2
              ? (state.locale === 'en'
                ? `Yogi paused because it attempted to repeat an already-answered question (previous answer: "${priorAns}"). Give a brief hint or tap Resume to continue.`
                : `이미 답변받은 질문을 반복하려 해 잠시 멈췄어요(이전 답변: "${priorAns}"). 간단한 힌트를 주시거나 이어서 진행을 눌러 주세요.`)
              : breaker.pauseQuestion;
            state = await mutateStore((store) => {
              const s = store.tasksById[taskId];
              if (!s) return null;
              s.status = 'awaiting_approval';
              s.pendingApproval = {
                kind: 'handoff',
                question: handoffQuestion,
                options: null,
                pendingAction: null,
              };
              s.liveStatus = s.locale === 'en' ? 'Needs your hint' : '도움이 필요해요';
              s.liveActivity = buildLiveActivity(s, {
                kind: 'awaiting_approval',
                label: s.liveStatus,
                detail: handoffQuestion,
                stepNumber: s.stepsUsed + 1,
              });
              s.updatedAt = Date.now();
              return s;
            });
            await pushStateToTab(state);
            await maybeNotifyTaskEvent(state, 'awaiting_approval', handoffQuestion);
            break;
          }
          await pushStateToTab(state);
          continue;
        }
        const isApprovalAsk = (action.args?.kind || 'choice') === 'approval';
        if (effectiveTurboMode && isApprovalAsk) {
          let consecutiveAutoApprovals = 0;
          for (let i = state.stepHistory.length - 1; i >= 0; i--) {
            if (state.stepHistory[i]?.detail === 'turbo_auto_approved') consecutiveAutoApprovals += 1;
            else break;
          }
          if (consecutiveAutoApprovals < 2) {
            state = await mutateStore((store) => {
              const s = store.tasksById[taskId];
              if (!s) return null;
              s.userAnswers.push({
                question: action.args.question,
                answer: 'Turbo Mode is ON — auto-approved. Execute the action immediately without asking again.',
              });
              s.stepHistory.push({
                step: s.stepsUsed,
                url: snapshot.url,
                tool: 'ask_user',
                outcome: 'changed',
                detail: 'turbo_auto_approved',
              });
              s.updatedAt = Date.now();
              return s;
            });
            if (!state || state.status !== 'running') break;
            continue;
          }
        }
        const askCheckoutMeta = isApprovalAsk ? extractCheckoutSnapshot(observation) : null;
        state = await mutateStore((store) => {
          const s = store.tasksById[taskId];
          if (!s) return null;
          s.status = 'awaiting_approval';
          s.pendingApproval = {
            kind: action.args.kind || 'choice',
            reasonCode: null,
            question: action.args.question,
            options: Array.isArray(action.args.options) ? action.args.options : null,
            pendingAction: null,
            checkoutMeta: askCheckoutMeta?.totalAmount ? askCheckoutMeta : null,
          };
          s.liveStatus = s.locale === 'en' ? 'Needs your OK' : '확인이 필요해요';
          s.liveActivity = buildLiveActivity(s, {
            kind: 'awaiting_approval',
            label: s.liveStatus,
            detail: action.args.question,
            stepNumber: s.stepsUsed + 1,
          });
          s.updatedAt = Date.now();
          return s;
        });
        await persistTaskToHistory(state, { syncRemote: false });
        await pushStateToTab(state);
        await maybeNotifyTaskEvent(state, 'awaiting_approval', action.args.question);
        break;
      }

      if (action.tool === 'finish') {
        const evidence = String(action.args.evidence || '').trim();
        const alreadyRejectedFinish = (state.stepHistory || []).some((h) => h?.detail?.startsWith('Finish rejected:'));
        if (!evidence && !alreadyRejectedFinish && state.stepsUsed < 2 && !state.lastExtractedData && !state.hasGeneratedArtifact) {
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
          s.liveActivity = null;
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
        await distillTaskIntoSiteMemory(state).catch(() => null);
        await persistTaskToHistory(state, { syncRemote: true });
        updateRemoteProfile({ incrementCompleted: true }).catch(() => {});
        await pushStateToTab(state);
        await cleanupFinishedTaskTabs(state);
        await completeFirstUseGuideIfActive(state);
        await maybeTriggerTaskConfetti(state);
        await maybeNotifyTaskEvent(state, 'done', action.args.summary || state?.messages?.at(-1)?.text || '');
        break;
      }

      // Execute verified action on tab
      const nextActivityKind = classifyActivityKind(state.activityKind || 'read', action.tool);
      const becameBrowserTier = nextActivityKind === 'browser' && state.activityKind !== 'browser';
      const actionDomain = extractAccessDomain(action.args?.url || snapshot.url || state.tabUrl || '');
      const traceId = `tr_${Date.now()}_${state.stepsUsed + 1}`;

      // Local Access Log (Write-Before-Action): fail-closed for consequential delete / fill_send actions!
      const actionTargetEl = action.args?.ref && Array.isArray(snapshot.elements)
        ? snapshot.elements.find((e) => e && e.ref === action.args.ref)
        : null;
      const isDeleteAct = DELETE_ACTION_RE.test(action.args?.reason || '') || DELETE_ACTION_RE.test(actionTargetEl?.label || '');
      const isConsequentialFillSend = action.tool !== 'fill_vault_credential' && (
        isConsequentialElement(actionTargetEl) ||
        (action.tool === 'type' && Boolean(action.args?.submit)) ||
        (action.tool === 'key' && /^(?:enter|return)$/i.test(String(action.args?.combo || action.args?.key || '').trim()) && isConsequentialElement(actionTargetEl))
      );
      if (action.tool === 'extract_content' || action.tool === 'find_in_page') {
        await appendAccessLog({
          category: 'read',
          domain: actionDomain,
          label: action.args?.reason || (state.locale === 'en' ? `Read content on ${actionDomain}` : `${actionDomain} 내용 확인`),
          rawAction: `${action.tool}:${action.args?.scope || action.args?.query || ''}`,
          tabUrl: snapshot.url || state.tabUrl || '',
        }).catch(() => {});
      } else if (isDeleteAct || isConsequentialFillSend) {
        try {
          await appendAccessLog({
            category: isDeleteAct ? 'delete' : 'fill_send',
            domain: actionDomain,
            label: action.args?.reason || actionTargetEl?.label || (isDeleteAct
              ? (state.locale === 'en' ? `Delete action on ${actionDomain}` : `${actionDomain} 삭제 작업`)
              : (state.locale === 'en' ? `Submit action on ${actionDomain}` : `${actionDomain} 입력·전송 작업`)),
            rawAction: `${action.tool}:${action.args?.ref || ''}`,
            tabUrl: snapshot.url || state.tabUrl || '',
          });
        } catch (logErr) {
          const failMsg = state.locale === 'en'
            ? 'Paused because the local security activity log could not be written before this action.'
            : '작업 전 보안 사용 기록을 저장하지 못해 안전을 위해 실행을 멈췄어요.';
          state = await mutateStore((store) => {
            const s = store.tasksById[taskId];
            if (!s) return null;
            s.status = 'error';
            s.error = failMsg;
            s.liveActivity = null;
            s.liveStatus = s.locale === 'en' ? 'Stopped safely' : '안전 중지';
            s.updatedAt = Date.now();
            return s;
          });
          await pushStateToTab(state);
          break;
        }
      }

      state = await mutateStore((store) => {
        const s = store.tasksById[taskId];
        if (!s) return null;
        s.activityKind = nextActivityKind;
        s.needsUserHandoff = false;
        s.liveActivity = buildActionLiveActivity(s, action);
        s.liveStatus = s.liveActivity.label;
        if (!Array.isArray(s.traceSteps)) s.traceSteps = [];
        s.traceSteps = [
          ...s.traceSteps.slice(-39),
          {
            id: traceId,
            ts: Date.now(),
            kind: nextActivityKind,
            tool: action.tool,
            label: s.liveActivity.label,
            detail: action.args?.reason || action.args?.query || action.args?.url || '',
            url: action.args?.url || snapshot.url || s.tabUrl || '',
            domain: actionDomain,
            status: 'running',
          },
        ];
        s.updatedAt = Date.now();
        return s;
      });
      if ((becameBrowserTier || nextActivityKind === 'browser') && !state.tabGroupId) {
        await syncYogiTabGroup({
          taskId,
          tabId: state.activeTabId,
          plan: cachedConcurrencyCap.plan,
          locale: state.locale,
          teammate: state.teammate,
          goal: state.goal,
          force: state.executionMode === 'background',
        }).catch(() => {});
      }
      await pushStateToTab(state);

      const execRes = await executeActionOnTab(state, action, signal);
      state = await getTask(taskId);
      if (!state || state.status !== 'running') break;

      const postSecrets = getActiveTabSecrets(state.activeTabId);
      if (postSecrets.length > 0) {
        if (typeof execRes.extractedData === 'string') {
          execRes.extractedData = scrubSecretsFromText(execRes.extractedData, postSecrets);
        }
        if (typeof execRes.detail === 'string') {
          execRes.detail = scrubSecretsFromText(execRes.detail, postSecrets);
        }
      }

      // Throttled secret-safe viewport thumbnail for Tier B Live Browser Card
      let freshBrowserThumb = null;
      if (
        (state.activityKind === 'browser') &&
        !restricted &&
        (!state.lastBrowserThumbAt || (Date.now() - state.lastBrowserThumbAt) >= 2500)
      ) {
        const thumbCap = await captureSomViewportScreenshot(state.activeTabId, { showSom: false }).catch(() => null);
        if (thumbCap?.screenshot) {
          freshBrowserThumb = thumbCap.screenshot;
        }
      }

      const targetEl = action.args?.ref ? snapshot.elements?.find((e) => e.ref === action.args.ref) : null;
      const fp = buildActionFingerprint(snapshot.url, action);

      state = await mutateStore((store) => {
        const s = store.tasksById[taskId];
        if (!s) return null;
        s.stepsUsed += 1;
        s.updatedAt = Date.now();
        if (freshBrowserThumb) {
          s.lastBrowserThumb = freshBrowserThumb;
          s.lastBrowserThumbAt = Date.now();
        }
        if (Array.isArray(s.traceSteps)) {
          const tr = s.traceSteps.find((item) => item.id === traceId);
          if (tr) tr.status = execRes.outcome === 'error' ? 'error' : 'done';
        }
        if (execRes.extractedData) {
          s.lastExtractedData = String(execRes.extractedData).slice(0, 5800);
        }
        if (execRes.webSources) {
          s.lastWebSources = execRes.webSources;
        }
        if (Array.isArray(execRes.artifacts) && execRes.artifacts.length > 0) {
          s.hasGeneratedArtifact = true;
          s.messages.push({
            role: 'agent',
            text: execRes.artifactMessageText || action.args?.reason || (s.locale === 'en' ? 'Created artifact.' : '결과물을 만들었어요.'),
            ts: Date.now(),
            artifacts: execRes.artifacts,
          });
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
          errorCode: execRes.errorCode || (execRes.outcome === 'error' ? String(execRes.detail || 'error').slice(0, 48) : ''),
        });
        return s;
      });

      // Global circuit breaker (includes v2.10 identical-error 2-retry immediate handoff)
      const breaker = evaluateCircuitBreaker(state.stepHistory, snapshot.url, state.locale);
      if (breaker.circuitOpen) {
        state = await mutateStore((store) => {
          const s = store.tasksById[taskId];
          if (!s) return null;
          s.status = 'awaiting_approval';
          s.needsUserHandoff = true;
          s.pendingApproval = {
            kind: 'handoff',
            reasonCode: breaker.reason || 'circuit_breaker',
            question: breaker.pauseQuestion,
            options: null,
            pendingAction: null,
          };
          s.liveStatus = s.locale === 'en' ? 'Needs your help' : '직접 진행이 필요한 단계예요';
          s.liveActivity = buildLiveActivity(s, {
            kind: 'awaiting_approval',
            label: s.liveStatus,
            detail: breaker.pauseQuestion,
            stepNumber: s.stepsUsed + 1,
          });
          s.updatedAt = Date.now();
          return s;
        });
        await pushStateToTab(state);
        await maybeNotifyTaskEvent(state, 'awaiting_approval', breaker.pauseQuestion);
        break;
      }

      // Guide mode finishes cleanly after pointing/annotating
      if ((action.tool === 'highlight' || action.tool === 'annotate') && state.mode === 'guide') {
        state = await mutateStore((store) => {
          const s = store.tasksById[taskId];
          if (!s) return null;
          s.status = 'done';
          s.liveActivity = null;
          s.liveStatus = s.locale === 'en' ? 'Done' : '안내 완료';
          s.messages.push({ role: 'agent', text: action.args.caption || action.args.note || s.liveStatus });
          s.updatedAt = Date.now();
          return s;
        });
        await distillTaskIntoSiteMemory(state).catch(() => null);
        await pushStateToTab(state);
        await cleanupFinishedTaskTabs(state);
        await completeFirstUseGuideIfActive(state);
        await maybeTriggerTaskConfetti(state);
        await maybeNotifyTaskEvent(state, 'done', state?.messages?.at(-1)?.text || '');
        break;
      }

      await pushStateToTab(state);
      if (execRes.outcome !== 'navigated') {
        await new Promise((r) => setTimeout(r, 80));
      }
    }
  } catch (err) {
    if (!signal.aborted) {
      if (isQuotaExhaustedError(err) && !isPureFeatureGateError(err)) {
        await handleQuotaExhausted(taskId, err);
      } else if (isPaywallError(err)) {
        const paywallErr = err.code === 'paywall_required' && err.feature
          ? err
          : buildPaywallError(err.feature || 'upgrade', {
              plan: err.plan || cachedConcurrencyCap.plan || 'free',
              message: err.message,
              used: err.used,
              limit: err.limit,
            });
        emitPaywallRequired(paywallErr);
        const state = await mutateStore((store) => {
          const s = store.tasksById[taskId];
          if (!s) return null;
          s.status = 'paused';
          s.liveActivity = null;
          s.liveStatus = s.locale === 'en' ? 'Upgrade required' : '업그레이드 필요';
          s.error = paywallErr.message;
          s.paywall = {
            code: 'paywall_required',
            feature: paywallErr.feature,
            plan: paywallErr.plan || 'free',
            requiresUpgrade: true,
          };
          s.updatedAt = Date.now();
          return s;
        });
        await pushStateToTab(state);
        await cleanupFinishedTaskTabs(state);
      } else {
        const state = await mutateStore((store) => {
          const s = store.tasksById[taskId];
          if (!s) return null;
          s.status = 'error';
          s.liveActivity = null;
          s.liveStatus = s.locale === 'en' ? 'Paused' : '멈춤';
          s.error = err?.message || (s.locale === 'en' ? 'Something went wrong. Please try again.' : '작업 중 문제가 생겼어요. 다시 시도해 주세요.');
          s.updatedAt = Date.now();
          return s;
        });
        await pushStateToTab(state);
        await cleanupFinishedTaskTabs(state);
        await maybeNotifyTaskEvent(state, 'error', state?.error || '');
      }
    }
  } finally {
    runningLoops.delete(taskId);
    if (loopControllers.get(taskId) === controller) {
      loopControllers.delete(taskId);
    }
    if (pendingLoopRestart.has(taskId)) {
      pendingLoopRestart.delete(taskId);
      queueMicrotask(() => {
        void runLoop(taskId);
      });
    }
  }
}

export async function startTask({
  tabId,
  goal,
  conversationId: explicitConversationId = null,
  hideOnPagePanel = true,
  teammateId = null,
  activeTeammateId = null,
  executionMode = null,
  attachments = null,
  forceBrowserSearch = false,
  selectedTool = null,
  pageQuote = null,
}) {
  const cleanGoal = String(goal || '').trim();
  if (!cleanGoal) throw new Error('요청 내용을 입력해 주세요.');

  const cleanSelectedTool = sanitizeSelectedTool(selectedTool);
  const cleanPageQuote = sanitizePageQuote(pageQuote);

  // Clear any prior persisted quota-exhausted notice when starting a fresh task
  await clearLastQuotaExhausted();

  const prefs = await getPrefs();
  const tierCap = await resolveAccountTierCap();
  const isProOrMax = tierCap.plan === 'pro' || tierCap.plan === 'max';
  const store = await ensureStoreLoaded();

  // Resolve persistent Grok-Bot Teammate (Slot 0 stays synced with user's yogiCharacter)
  await syncPrimaryTeammateFromCharacter(prefs.character, { isProOrMax, locale: prefs.locale }).catch(() => null);
  let persistentTeammate = (teammateId ? await getTeammate(teammateId, { isProOrMax, locale: prefs.locale }) : null)
    || await getTeammate(DEFAULT_TEAMMATE_ID, { isProOrMax, locale: prefs.locale });

  if (!persistentTeammate) {
    const fallbackSlot = assignTeammateSlot(store.tasksById, prefs.character);
    persistentTeammate = {
      id: DEFAULT_TEAMMATE_ID,
      name: prefs.locale === 'en' ? 'Yogi' : '요기',
      role: '',
      instructions: prefs.character?.customBio || '',
      persona: prefs.character?.persona || 'warm_polite',
      isDefault: true,
      ...fallbackSlot,
    };
  }

  const incomingAttachments = Array.isArray(attachments) && attachments.length > 0
    ? sanitizeAttachmentsForRequest(attachments, { includeBinary: true })
    : [];
  const hasFileEditIntent = FILE_EDIT_INTENT_RE.test(cleanGoal);

  const activeTabInfo = tabId ? await chrome.tabs.get(tabId).catch(() => null) : null;
  const directSearch = cleanSelectedTool === 'web_search'
    ? true
    : (isDirectWebSearchGoal(cleanGoal, activeTabInfo?.url || '', {
        hasAttachments: incomingAttachments.length > 0,
        hasFileEditIntent,
        forceBrowserSearch: Boolean(forceBrowserSearch),
        attachments: incomingAttachments,
        selectedTool: cleanSelectedTool,
      }) && executionMode !== 'background');

  if (directSearch) {
    const searchTabId = tabId || activeTabInfo?.id || null;
    const concurrency = evaluateConcurrencyAllowance({
      tasksById: store.tasksById,
      maxConcurrentTasks: tierCap.value,
      targetTabId: searchTabId || -1,
    });
    if (!concurrency.allowed) {
      throw buildConcurrencyLimitError(tierCap, prefs.locale);
    }

    const prevOnTab = searchTabId ? await getTaskForTab(searchTabId) : null;
    const prevForTeammate = Object.values(store.tasksById).find(
      (t) => t && (t.teammateId || t.teammate?.id) === persistentTeammate.id
    ) || null;
    let continuationSource = (explicitConversationId
      ? Object.values(store.tasksById).find((t) => t && t.conversationId === explicitConversationId)
      : null)
      || prevForTeammate
      || (prevOnTab && (!prevOnTab.teammateId || prevOnTab.teammateId === persistentTeammate.id) ? prevOnTab : null);
    if (!continuationSource && explicitConversationId) {
      continuationSource = await getConversationThread(explicitConversationId).catch(() => null);
    }

    if (prevOnTab) loopControllers.get(prevOnTab.taskId)?.abort();
    if (prevForTeammate && prevForTeammate.taskId !== prevOnTab?.taskId) {
      loopControllers.get(prevForTeammate.taskId)?.abort();
    }

    const priorMessages = continuationSource ? (continuationSource.messages || []).slice(-16) : [];
    const carriedAttachments = incomingAttachments.length > 0
      ? incomingAttachments
      : sanitizeAttachmentsForRequest(continuationSource?.attachments, { includeBinary: false });
    const storedUserAttachments = incomingAttachments.length > 0
      ? sanitizeAttachmentsForStorage(incomingAttachments)
      : [];
    const carriedExtractedData = typeof continuationSource?.lastExtractedData === 'string' && continuationSource.lastExtractedData
      ? continuationSource.lastExtractedData.slice(0, 4000)
      : null;
    const carriedWebSources = Array.isArray(continuationSource?.lastWebSources) && continuationSource.lastWebSources.length
      ? continuationSource.lastWebSources.slice(0, 8)
      : null;

    const teammate = { ...persistentTeammate };
    const taskId = crypto.randomUUID();
    const conversationId = explicitConversationId || continuationSource?.conversationId || continuationSource?.id || taskId;
    const searchLabel = prefs.locale === 'en' ? 'Quick web search' : '웹에서 빠르게 찾는 중 · 백그라운드 검색';
    const initialState = {
      taskId,
      conversationId,
      conversationTitle: continuationSource?.conversationTitle || cleanGoal.slice(0, 80),
      goal: cleanGoal,
      status: 'running',
      executionMode: 'foreground',
      originTabId: searchTabId,
      activeTabId: searchTabId,
      tabUrl: String(activeTabInfo?.url || '').slice(0, 500),
      tabTitle: String(activeTabInfo?.title || cleanGoal).slice(0, 60),
      childTabIds: [],
      openedByYogiTabIds: [],
      userRequestedOpenTabIds: [],
      tabGroupId: null,
      tabGroupTitle: '',
      tabGroupColor: null,
      teammateId: teammate.id,
      teammate,
      hideOnPagePanel,
      mode: prefs.mode,
      locale: prefs.locale,
      turboMode: Boolean(prefs.turboMode),
      selectedTool: cleanSelectedTool,
      preferredTool: cleanSelectedTool,
      pageQuote: cleanPageQuote,
      stopReason: null,
      quotaExhausted: null,
      lastStepDeltaSummary: null,
      liveStatus: searchLabel,
      liveActivity: {
        kind: 'searching_bg',
        label: searchLabel,
        detail: cleanGoal.slice(0, 120),
        stepNumber: 1,
        startedAt: Date.now(),
        executionMode: 'foreground',
        searchMode: 'direct',
      },
      stepsUsed: 0,
      maxSteps: tierCap.plan === 'max' ? 512 : (tierCap.plan === 'pro' ? 256 : 30),
      plan: null,
      lastScreenshotUrl: null,
      lastPerceptionDigest: null,
      lastExtractedData: carriedExtractedData,
      lastWebSources: carriedWebSources,
      attachments: carriedAttachments,
      hasGeneratedArtifact: false,
      forceHighDetailSom: false,
      pendingLoopWarning: null,
      stepHistory: [],
      askedQuestions: [],
      userAnswers: [],
      approvedIntents: [],
      approvalBypassNextConsequential: false,
      approvedStepQuota: 0,
      pendingApproval: null,
      permissionRequest: null,
      paywall: null,
      error: null,
      updatedAt: Date.now(),
      messages: [
        ...priorMessages,
        {
          role: 'user',
          text: cleanGoal,
          ...(storedUserAttachments.length ? { attachments: storedUserAttachments } : {}),
          ...(cleanSelectedTool ? { selectedTool: cleanSelectedTool } : {}),
          ...(cleanPageQuote ? { pageQuote: cleanPageQuote } : {}),
          ts: Date.now(),
        },
      ],
    };

    await mutateStore((st) => {
      if (prevOnTab) delete st.tasksById[prevOnTab.taskId];
      if (prevForTeammate && prevForTeammate.taskId !== prevOnTab?.taskId) {
        delete st.tasksById[prevForTeammate.taskId];
        for (const [k, v] of Object.entries(st.tabToTaskId)) {
          if (v === prevForTeammate.taskId) delete st.tabToTaskId[k];
        }
      }
      st.tasksById[taskId] = initialState;
      if (searchTabId) st.tabToTaskId[String(searchTabId)] = taskId;
    });

    await updateTeammate(teammate.id, { lastTaskId: taskId, ...(searchTabId ? { lastTabId: searchTabId } : {}) }, { isProOrMax }).catch(() => null);
    await persistTaskToHistory(initialState, { syncRemote: false });
    await pushStateToTab(initialState);

    try {
      const searchRes = await requestWebSearch({
        taskId,
        observationId: crypto.randomUUID(),
        goal: cleanGoal,
        query: cleanGoal,
        locale: prefs.locale,
        conversationHistory: buildConversationHistoryForModel(priorMessages, 8, 800),
        attachmentsContext: buildAttachmentsContextString(carriedAttachments, 3000),
        attachments: carriedAttachments.filter((a) => a.kind === 'image').slice(0, 2),
        preferredTool: cleanSelectedTool,
        pageQuote: cleanPageQuote,
      });
      const sources = Array.isArray(searchRes?.sources) ? searchRes.sources.slice(0, 8) : [];
      let answerText = String(searchRes?.summary || '').trim()
        || (prefs.locale === 'en' ? 'Here is what I found.' : '검색 결과를 정리했어요.');
      if (sources.length > 0 && !sources.some((s) => s?.url && answerText.includes(s.url))) {
        const heading = prefs.locale === 'en' ? '**Sources**' : '**출처**';
        const bullets = sources
          .filter((s) => s?.url)
          .slice(0, 5)
          .map((s) => `- [${String(s.title || s.url).replace(/[\[\]]/g, '')}](${s.url})`)
          .join('\n');
        if (bullets) {
          answerText = `${answerText}\n\n${heading}\n${bullets}`;
        }
      }

      const doneState = await mutateStore((st) => {
        const s = st.tasksById[taskId];
        if (!s) return null;
        s.status = 'done';
        s.stepsUsed = 1;
        s.liveActivity = null;
        s.liveStatus = s.locale === 'en' ? 'Done' : '완료';
        s.lastWebSources = sources;
        s.lastExtractedData = answerText.slice(0, 4000);
        s.attachments = sanitizeAttachmentsForRequest(s.attachments, { includeBinary: false });
        s.updatedAt = Date.now();
        s.messages.push({
          role: 'agent',
          text: answerText,
          searchMode: 'direct',
          searchGoal: cleanGoal,
          ts: Date.now(),
          ...(sources.length ? { sources } : {}),
        });
        return s;
      });
      await persistTaskToHistory(doneState, { syncRemote: true });
      updateRemoteProfile({ incrementCompleted: true }).catch(() => {});
      await pushStateToTab(doneState);
      await cleanupFinishedTaskTabs(doneState);
      await completeFirstUseGuideIfActive(doneState);
      await maybeTriggerTaskConfetti(doneState);
      await maybeNotifyTaskEvent(doneState, 'done', answerText);
      return doneState;
    } catch (err) {
      if (isQuotaExhaustedError(err) && !isPureFeatureGateError(err)) {
        return handleQuotaExhausted(taskId, err);
      }
      if (isPaywallError(err)) {
        const paywallErr = err.code === 'paywall_required' && err.feature
          ? err
          : buildPaywallError(err.feature || 'upgrade', {
              plan: err.plan || cachedConcurrencyCap.plan || 'free',
              message: err.message,
              locale: prefs.locale,
              used: err.used,
              limit: err.limit,
            });
        emitPaywallRequired(paywallErr);
        const paused = await mutateStore((st) => {
          const s = st.tasksById[taskId];
          if (!s) return null;
          s.status = 'paused';
          s.liveActivity = null;
          s.liveStatus = s.locale === 'en' ? 'Upgrade required' : '업그레이드 필요';
          s.error = paywallErr.message;
          s.paywall = {
            code: 'paywall_required',
            feature: paywallErr.feature,
            plan: paywallErr.plan || 'free',
            requiresUpgrade: true,
          };
          s.updatedAt = Date.now();
          return s;
        });
        await pushStateToTab(paused);
        await cleanupFinishedTaskTabs(paused);
        return paused;
      }
      const errState = await mutateStore((st) => {
        const s = st.tasksById[taskId];
        if (!s) return null;
        s.status = 'error';
        s.liveActivity = null;
        s.liveStatus = s.locale === 'en' ? 'Paused' : '멈춤';
        s.error = err?.message || (s.locale === 'en' ? 'Something went wrong. Please try again.' : '검색 중 문제가 생겼어요. 다시 시도해 주세요.');
        s.updatedAt = Date.now();
        return s;
      });
      await pushStateToTab(errState);
      await cleanupFinishedTaskTabs(errState);
      return errState;
    }
  }

  const resolvedExecutionMode = classifyExecutionMode({
    goal: cleanGoal,
    activeTabUrl: activeTabInfo?.url || '',
    teammateId: persistentTeammate.id,
    activeTeammateId,
    explicitMode: executionMode,
    selectedTool: cleanSelectedTool,
  });

  // Determine target tab & whether to spawn/reuse a non-intrusive background tab (NEVER stealing focus!)
  const originTabId = activeTabInfo?.id || tabId || null;
  let targetTabId = tabId || null;
  let spawnedBackgroundTab = false;
  let spawnedGoalUrl = null;
  let needsFreshBackgroundTab = false;

  if (resolvedExecutionMode === 'background') {
    const isSecondaryTeammate = persistentTeammate.id !== DEFAULT_TEAMMATE_ID;
    if (isSecondaryTeammate) {
      let reusableTab = null;
      if (Number.isInteger(persistentTeammate.lastTabId) && persistentTeammate.lastTabId !== tabId) {
        const candidate = await chrome.tabs.get(persistentTeammate.lastTabId).catch(() => null);
        if (candidate && !isRestrictedUrl(candidate.url)) {
          reusableTab = candidate;
        }
      }
      if (reusableTab) {
        targetTabId = reusableTab.id;
      } else {
        needsFreshBackgroundTab = true;
      }
    } else if (!activeTabInfo || isRestrictedUrl(activeTabInfo.url) || executionMode === 'background') {
      needsFreshBackgroundTab = true;
    }
  }

  // Enforce tier concurrency BEFORE spawning tabs or consuming feature quotas
  const concurrency = evaluateConcurrencyAllowance({
    tasksById: store.tasksById,
    maxConcurrentTasks: tierCap.value,
    targetTabId: needsFreshBackgroundTab ? -1 : targetTabId,
  });

  if (!concurrency.allowed) {
    throw buildConcurrencyLimitError(tierCap, prefs.locale);
  }

  // Enforce Free daily background quota (1/day on Free, unlimited on Pro/Max)
  if (resolvedExecutionMode === 'background') {
    try {
      await enforceFeatureQuota('background_task', { locale: prefs.locale });
    } catch (err) {
      if (isQuotaExhaustedError(err) && !isPureFeatureGateError(err)) {
        await emitQuotaExhaustedEvent(err);
      }
      throw err;
    }
  }

  if (needsFreshBackgroundTab) {
    spawnedGoalUrl = extractUrlFromGoal(cleanGoal);
    const initialUrl = spawnedGoalUrl || 'https://www.google.com/';
    const createOpts = {
      url: initialUrl,
      active: false,
      ...(Number.isInteger(activeTabInfo?.windowId) ? { windowId: activeTabInfo.windowId } : {}),
    };
    const created = await chrome.tabs.create(createOpts);
    targetTabId = created.id;
    spawnedBackgroundTab = true;
  }

  if (!targetTabId) throw new Error('활성 탭을 찾지 못했어요.');
  const initialOpenedByYogiTabIds = spawnedBackgroundTab ? [targetTabId] : [];
  const initialUserRequestedOpenTabIds = (
    spawnedBackgroundTab && spawnedGoalUrl && isUserRequestedOpenGoal(cleanGoal)
  ) ? [targetTabId] : [];

  // Find prior thread for this teammate or tab so teammates keep continuous conversation history
  const prevOnTab = await getTaskForTab(targetTabId);
  const prevForTeammate = Object.values(store.tasksById).find(
    (t) => t && (t.teammateId || t.teammate?.id) === persistentTeammate.id
  ) || null;
  let continuationSource = (explicitConversationId
    ? Object.values(store.tasksById).find((t) => t && t.conversationId === explicitConversationId)
    : null)
    || prevForTeammate
    || (prevOnTab && (!prevOnTab.teammateId || prevOnTab.teammateId === persistentTeammate.id) ? prevOnTab : null);
  if (!continuationSource && explicitConversationId) {
    continuationSource = await getConversationThread(explicitConversationId).catch(() => null);
  }

  if (prevOnTab) {
    loopControllers.get(prevOnTab.taskId)?.abort();
  }
  if (prevForTeammate && prevForTeammate.taskId !== prevOnTab?.taskId) {
    loopControllers.get(prevForTeammate.taskId)?.abort();
  }

  const priorMessages = continuationSource ? (continuationSource.messages || []).slice(-16) : [];
  const carriedAttachments = incomingAttachments.length > 0
    ? incomingAttachments
    : sanitizeAttachmentsForRequest(continuationSource?.attachments, { includeBinary: false });
  const storedUserAttachments = incomingAttachments.length > 0
    ? sanitizeAttachmentsForStorage(incomingAttachments)
    : [];
  const carriedExtractedData = typeof continuationSource?.lastExtractedData === 'string' && continuationSource.lastExtractedData
    ? continuationSource.lastExtractedData.slice(0, 4000)
    : null;
  const carriedWebSources = Array.isArray(continuationSource?.lastWebSources) && continuationSource.lastWebSources.length
    ? continuationSource.lastWebSources.slice(0, 8)
    : null;
  const tabInfo = await chrome.tabs.get(targetTabId).catch(() => null);
  const targetUrl = tabInfo?.url || '';
  const needsSitePermission = Boolean(
    targetUrl &&
    !isRestrictedUrl(targetUrl) &&
    !(await hasTabOriginPermission(targetUrl))
  );
  let permHost = '';
  let permOrigin = '';
  if (needsSitePermission) {
    try {
      const parsedPermUrl = new URL(targetUrl);
      permHost = parsedPermUrl.host;
      permOrigin = `${parsedPermUrl.origin}/*`;
    } catch {}
  }
  const teammate = { ...persistentTeammate };

  const taskId = crypto.randomUUID();
  const conversationId = explicitConversationId || continuationSource?.conversationId || continuationSource?.id || taskId;
  const initialLiveStatus = needsSitePermission
    ? (prefs.locale === 'en' ? 'Site access needed' : '사이트 권한이 필요해요')
    : (resolvedExecutionMode === 'background'
      ? (prefs.locale === 'en' ? 'Working in background...' : '백그라운드에서 작업 중...')
      : (prefs.locale === 'en' ? 'Looking at the page...' : '화면을 살펴보는 중...'));
  const state = {
    taskId,
    conversationId,
    conversationTitle: continuationSource?.conversationTitle || cleanGoal.slice(0, 80),
    goal: cleanGoal,
    status: needsSitePermission ? 'awaiting_permission' : 'running',
    executionMode: resolvedExecutionMode,
    originTabId: spawnedBackgroundTab ? originTabId : targetTabId,
    activeTabId: targetTabId,
    tabUrl: String(targetUrl).slice(0, 500),
    tabTitle: String(tabInfo?.title || cleanGoal).slice(0, 60),
    childTabIds: [],
    openedByYogiTabIds: initialOpenedByYogiTabIds,
    userRequestedOpenTabIds: initialUserRequestedOpenTabIds,
    tabGroupId: null,
    tabGroupTitle: '',
    tabGroupColor: null,
    teammateId: teammate.id,
    teammate,
    hideOnPagePanel,
    mode: prefs.mode,
    locale: prefs.locale,
    turboMode: Boolean(prefs.turboMode),
    selectedTool: cleanSelectedTool,
    preferredTool: cleanSelectedTool,
    pageQuote: cleanPageQuote,
    stopReason: null,
    quotaExhausted: null,
    activityKind: spawnedBackgroundTab ? 'browser' : 'read',
    traceSteps: [],
    startedAt: Date.now(),
    lastBrowserThumb: null,
    lastBrowserThumbAt: 0,
    needsUserHandoff: false,
    lastApprovedCheckoutMeta: null,
    lastStepDeltaSummary: null,
    liveStatus: initialLiveStatus,
    liveActivity: needsSitePermission
      ? null
      : {
          kind: resolvedExecutionMode === 'background' ? 'background_running' : 'observing',
          label: initialLiveStatus,
          detail: cleanGoal.slice(0, 120),
          stepNumber: 1,
          startedAt: Date.now(),
          executionMode: resolvedExecutionMode,
        },
    stepsUsed: 0,
    maxSteps: tierCap.plan === 'max' ? 512 : (tierCap.plan === 'pro' ? 256 : 30),
    plan: null,
    lastScreenshotUrl: null,
    lastPerceptionDigest: null,
    lastExtractedData: carriedExtractedData,
    lastWebSources: carriedWebSources,
    attachments: carriedAttachments,
    hasGeneratedArtifact: false,
    forceHighDetailSom: false,
    pendingLoopWarning: null,
    stepHistory: [],
    askedQuestions: [],
    userAnswers: [],
    approvedIntents: [],
    approvalBypassNextConsequential: false,
    approvedStepQuota: 0,
    pendingApproval: null,
    permissionRequest: needsSitePermission
      ? {
          origin: permOrigin,
          host: permHost,
          tabId: targetTabId,
          goal: cleanGoal,
          teammateId: teammate.id,
          mode: resolvedExecutionMode,
        }
      : null,
    paywall: null,
    error: null,
    updatedAt: Date.now(),
    messages: [
      ...priorMessages,
      {
        role: 'user',
        text: cleanGoal,
        ...(storedUserAttachments.length ? { attachments: storedUserAttachments } : {}),
        ...(cleanSelectedTool ? { selectedTool: cleanSelectedTool } : {}),
        ...(cleanPageQuote ? { pageQuote: cleanPageQuote } : {}),
        ts: Date.now(),
      },
    ],
  };

  await mutateStore((st) => {
    if (prevOnTab) delete st.tasksById[prevOnTab.taskId];
    if (prevForTeammate && prevForTeammate.taskId !== prevOnTab?.taskId) {
      delete st.tasksById[prevForTeammate.taskId];
      for (const [k, v] of Object.entries(st.tabToTaskId)) {
        if (v === prevForTeammate.taskId) delete st.tabToTaskId[k];
      }
    }
    st.tasksById[taskId] = state;
    st.tabToTaskId[String(targetTabId)] = taskId;
  });

  await updateTeammate(teammate.id, { lastTaskId: taskId, lastTabId: targetTabId }, { isProOrMax }).catch(() => null);

  if (needsSitePermission) {
    await persistTaskToHistory(state, { syncRemote: false });
    await pushStateToTab(state);
    return state;
  }

  // Detect explicit in-chat speech style switch ("반말로 말해줘" / "존댓말로 해줘")
  const speechDirective = detectSpeechStyleDirective(cleanGoal);
  if (speechDirective) {
    await chrome.storage?.sync?.set?.({ speechStyle: speechDirective }).catch(() => {});
  }

  // v2.10 Two-tier Tab Group Rule: do NOT create Chrome Tab Group for pure read/search tasks until a browser tab tool runs
  if (state.activityKind === 'browser') {
    await syncYogiTabGroup({
      taskId,
      tabId: targetTabId,
      plan: tierCap.plan,
      locale: prefs.locale,
      teammate,
      goal: cleanGoal,
      force: resolvedExecutionMode === 'background',
    });
  }

  if (spawnedBackgroundTab) {
    await waitForTabSettled(targetTabId, 3500).catch(() => {});
    await ensureMounted(targetTabId, { hidePanel: true }).catch(() => {});
    await syncTabFaviconBadge(targetTabId, { active: true, teammate });
  }

  await persistTaskToHistory(state, { syncRemote: false });
  await pushStateToTab(state);
  runLoop(taskId);
  return state;
}

export async function followUp({
  taskId = null,
  tabId = null,
  goal = '',
  text = '',
  conversationId = null,
  hideOnPagePanel = true,
  teammateId = null,
  activeTeammateId = null,
  executionMode = null,
  attachments = null,
  forceBrowserSearch = false,
  selectedTool = null,
  pageQuote = null,
} = {}) {
  const cleanGoal = String(goal || text || '').trim();
  const existingTask = taskId
    ? await getTask(taskId)
    : (tabId ? await getTaskForTab(tabId) : null);
  const resolvedTabId = tabId || existingTask?.activeTabId || null;
  const resolvedConversationId = conversationId || existingTask?.conversationId || null;
  const resolvedTeammateId = teammateId || existingTask?.teammateId || null;
  return startTask({
    tabId: resolvedTabId,
    goal: cleanGoal,
    conversationId: resolvedConversationId,
    hideOnPagePanel,
    teammateId: resolvedTeammateId,
    activeTeammateId: activeTeammateId || resolvedTeammateId,
    executionMode,
    attachments,
    forceBrowserSearch,
    selectedTool,
    pageQuote,
  });
}

export async function reopenConversation({ conversationId, tabId } = {}) {
  const thread = await getConversationThread(conversationId);
  if (!thread) throw new Error('저장된 대화를 찾지 못했어요.');
  const targetTabId = tabId || (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id;
  if (!targetTabId) throw new Error('활성 탭을 찾지 못했어요.');

  const prefs = await getPrefs();
  const store = await ensureStoreLoaded();
  const prevOnTab = await getTaskForTab(targetTabId);
  if (prevOnTab) loopControllers.get(prevOnTab.taskId)?.abort();

  const tabInfo = await chrome.tabs.get(targetTabId).catch(() => null);
  const persistentDefault = await getTeammate(DEFAULT_TEAMMATE_ID, {
    isProOrMax: cachedConcurrencyCap.plan === 'pro' || cachedConcurrencyCap.plan === 'max',
    locale: prefs.locale,
  }).catch(() => null);
  const teammate = persistentDefault
    ? { ...persistentDefault }
    : assignTeammateSlot(store.tasksById, prefs.character, { excludeTaskId: prevOnTab?.taskId });
  const taskId = crypto.randomUUID();
  const threadMessages = Array.isArray(thread.messages) ? thread.messages : [];
  const lastAttMsg = [...threadMessages].reverse().find((m) => Array.isArray(m?.attachments) && m.attachments.length > 0);
  const hydratedAttachments = lastAttMsg
    ? sanitizeAttachmentsForRequest(lastAttMsg.attachments, { includeBinary: false })
    : [];
  const state = {
    taskId,
    conversationId: thread.id,
    conversationTitle: thread.title,
    goal: thread.title,
    status: 'done',
    executionMode: 'foreground',
    originTabId: targetTabId,
    activeTabId: targetTabId,
    tabUrl: String(tabInfo?.url || thread.tabUrl || '').slice(0, 500),
    tabTitle: String(tabInfo?.title || thread.tabTitle || thread.title).slice(0, 60),
    childTabIds: [],
    openedByYogiTabIds: [],
    userRequestedOpenTabIds: [],
    tabGroupId: null,
    tabGroupTitle: '',
    tabGroupColor: null,
    teammateId: teammate.id || DEFAULT_TEAMMATE_ID,
    teammate,
    hideOnPagePanel: true,
    mode: prefs.mode,
    locale: prefs.locale,
    turboMode: Boolean(prefs.turboMode),
    selectedTool: null,
    preferredTool: null,
    pageQuote: null,
    stopReason: null,
    quotaExhausted: null,
    activityKind: thread.activityKind === 'browser' ? 'browser' : 'read',
    traceSteps: [],
    startedAt: thread.updatedAt || Date.now(),
    lastBrowserThumb: null,
    lastBrowserThumbAt: 0,
    needsUserHandoff: false,
    lastApprovedCheckoutMeta: null,
    lastStepDeltaSummary: null,
    liveStatus: prefs.locale === 'en' ? 'Loaded conversation' : '이전 대화 불러옴',
    liveActivity: null,
    stepsUsed: 0,
    maxSteps: cachedConcurrencyCap.plan === 'max' ? 512 : (cachedConcurrencyCap.plan === 'pro' ? 256 : 30),
    plan: thread.plan || null,
    lastScreenshotUrl: null,
    lastPerceptionDigest: null,
    lastExtractedData: typeof thread.lastExtractedData === 'string' ? thread.lastExtractedData.slice(0, 4000) : null,
    lastWebSources: Array.isArray(thread.lastWebSources) ? thread.lastWebSources.slice(0, 8) : null,
    attachments: hydratedAttachments,
    forceHighDetailSom: false,
    pendingLoopWarning: null,
    stepHistory: [],
    askedQuestions: [],
    userAnswers: [],
    approvedIntents: [],
    approvalBypassNextConsequential: false,
    approvedStepQuota: 0,
    pendingApproval: null,
    permissionRequest: null,
    error: null,
    updatedAt: Date.now(),
    messages: threadMessages,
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
  const running = Object.values(store.tasksById).find((t) =>
    t.status === 'running' || t.status === 'awaiting_approval' || t.status === 'awaiting_permission'
  );
  if (running) return running.taskId;
  const latest = Object.values(store.tasksById).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0];
  return latest?.taskId || null;
}

export async function pauseTask({ taskId, tabId, reason = 'user' } = {}) {
  const id = await resolveTargetTaskId(taskId, tabId);
  if (!id) return null;
  pendingLoopRestart.delete(id);
  loopControllers.get(id)?.abort();
  const state = await mutateStore((store) => {
    const s = store.tasksById[id];
    if (!s || !['running', 'awaiting_approval'].includes(s.status)) return s || null;
    s.status = 'paused';
    s.pendingApproval = null;
    s.liveActivity = null;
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
  const tierCap = await resolveAccountTierCap();
  const storeSnapshot = await ensureStoreLoaded();
  const candidate = storeSnapshot.tasksById[id];
  if (candidate && ['paused', 'error'].includes(candidate.status)) {
    const concurrency = evaluateConcurrencyAllowance({
      tasksById: storeSnapshot.tasksById,
      maxConcurrentTasks: tierCap.value,
      targetTabId: candidate.activeTabId,
    });
    if (!concurrency.allowed) {
      throw buildConcurrencyLimitError(tierCap, candidate.locale || 'ko');
    }
  }
  const state = await mutateStore((store) => {
    const s = store.tasksById[id];
    if (!s || !['paused', 'error'].includes(s.status)) return s || null;
    s.status = 'running';
    s.stopReason = null;
    s.quotaExhausted = null;
    s.error = null;
    s.pendingApproval = null;
    s.liveStatus = s.locale === 'en' ? 'Looking at the page...' : '화면을 살펴보는 중...';
    s.liveActivity = buildLiveActivity(s, {
      kind: s.executionMode === 'background' ? 'background_running' : 'observing',
      label: s.liveStatus,
      detail: s.goal || '',
      stepNumber: s.stepsUsed + 1,
    });
    s.updatedAt = Date.now();
    return s;
  });
  if (state?.status === 'running') {
    await clearLastQuotaExhausted();
    await syncYogiTabGroup({
      taskId: state.taskId,
      tabId: state.activeTabId,
      plan: tierCap.plan,
      locale: state.locale,
      teammate: state.teammate,
      goal: state.goal,
      force: state.executionMode === 'background',
    });
    await pushStateToTab(state);
    runLoop(id);
  }
  return state;
}

export async function resumeTaskAfterPermission({ taskId, tabId } = {}) {
  const storeSnapshot = await ensureStoreLoaded();
  let id = taskId;
  if (!id && tabId) {
    const byTab = await getTaskForTab(tabId);
    if (byTab) id = byTab.taskId;
  }
  if (!id) {
    const awaiting = Object.values(storeSnapshot.tasksById).find((t) => t?.status === 'awaiting_permission');
    id = awaiting?.taskId || null;
  }
  if (!id) return null;

  const candidate = storeSnapshot.tasksById[id];
  if (!candidate) return null;
  if (candidate.status !== 'awaiting_permission') {
    return resumeTask({ taskId: id, tabId });
  }

  const targetTab = candidate.activeTabId ? await chrome.tabs.get(candidate.activeTabId).catch(() => null) : null;
  const checkUrl = targetTab?.url || candidate.permissionRequest?.origin?.replace(/\/\*$/, '') || candidate.tabUrl || '';
  if (checkUrl && !isRestrictedUrl(checkUrl)) {
    const permitted = await hasTabOriginPermission(checkUrl);
    if (!permitted) {
      return candidate;
    }
  }

  const tierCap = await resolveAccountTierCap();
  const concurrency = evaluateConcurrencyAllowance({
    tasksById: storeSnapshot.tasksById,
    maxConcurrentTasks: tierCap.value,
    targetTabId: candidate.activeTabId,
  });
  if (!concurrency.allowed) {
    throw buildConcurrencyLimitError(tierCap, candidate.locale || 'ko');
  }

  const state = await mutateStore((store) => {
    const s = store.tasksById[id];
    if (!s || s.status !== 'awaiting_permission') return s || null;
    s.status = 'running';
    s.permissionRequest = null;
    s.error = null;
    s.pendingApproval = null;
    s.liveStatus = s.locale === 'en' ? 'Looking at the page...' : '화면을 살펴보는 중...';
    s.liveActivity = buildLiveActivity(s, {
      kind: s.executionMode === 'background' ? 'background_running' : 'observing',
      label: s.liveStatus,
      detail: s.goal || '',
      stepNumber: s.stepsUsed + 1,
    });
    s.updatedAt = Date.now();
    return s;
  });

  if (state?.status === 'running') {
    await syncYogiTabGroup({
      taskId: state.taskId,
      tabId: state.activeTabId,
      plan: tierCap.plan,
      locale: state.locale,
      teammate: state.teammate,
      goal: state.goal,
      force: state.executionMode === 'background',
    });
    await pushStateToTab(state);
    runLoop(id);
  }
  return state;
}

export async function stopTask({ taskId, tabId } = {}) {
  const id = await resolveTargetTaskId(taskId, tabId);
  if (!id) return null;
  pendingLoopRestart.delete(id);
  loopControllers.get(id)?.abort();
  const state = await mutateStore((store) => {
    const s = store.tasksById[id];
    if (!s) return null;
    s.status = 'idle';
    s.pendingApproval = null;
    s.approvalBypassNextConsequential = false;
    s.approvedStepQuota = 0;
    s.error = null;
    s.liveStatus = '';
    s.liveActivity = null;
    s.updatedAt = Date.now();
    return s;
  });
  await pushStateToTab(state);
  await cleanupFinishedTaskTabs(state);
  return state;
}

export async function clearConversation({ taskId, tabId } = {}) {
  const id = await resolveTargetTaskId(taskId, tabId);
  let clearedTabId = tabId;
  let clearedState = null;
  if (id) {
    pendingLoopRestart.delete(id);
    loopControllers.get(id)?.abort();
    await mutateStore((store) => {
      const s = store.tasksById[id];
      if (s) {
        clearedTabId = clearedTabId || s.activeTabId;
        clearedState = { ...s };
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
  if (clearedState) {
    await cleanupFinishedTaskTabs(clearedState);
  } else if (clearedTabId) {
    await syncTabFaviconBadge(clearedTabId, { active: false });
    await ungroupYogiTabIfIdle(clearedTabId, null);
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
      s.approvalBypassNextConsequential = false;
      s.approvedStepQuota = 0;
      s.liveActivity = null;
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
    state = await mutateStore((store) => {
      const s = store.tasksById[id];
      if (!s) return null;
      s.liveActivity = buildActionLiveActivity(s, pending.pendingAction);
      s.liveStatus = s.liveActivity.label;
      return s;
    }) || state;
    await pushStateToTab(state);
    let execRes;
    try {
      // Write-before-action fail-closed Access Log for approved consequential actions (Vault fills log inside executeVaultFillOnTab)
      if (pending.pendingAction.tool !== 'fill_vault_credential') {
        const approvedUrl = state.lastPerceptionDigest?.url || state.tabUrl || '';
        const approvedDomain = extractAccessDomain(pending.pendingAction.args?.url || approvedUrl);
        const approvedText = `${pending.pendingAction.args?.reason || ''} ${pending.question || ''}`;
        const isDel = DELETE_ACTION_RE.test(approvedText);
        await appendAccessLog({
          category: isDel ? 'delete' : 'fill_send',
          domain: approvedDomain,
          label: pending.pendingAction.args?.reason || pending.question || (isDel
            ? (state.locale === 'en' ? `Delete action on ${approvedDomain}` : `${approvedDomain} 삭제 작업`)
            : (state.locale === 'en' ? `Approved action on ${approvedDomain}` : `${approvedDomain} 확인된 작업`)),
          rawAction: `${pending.pendingAction.tool}:${pending.pendingAction.args?.ref || ''}`,
          tabUrl: approvedUrl,
        });
      }
      execRes = await executeActionOnTab(state, pending.pendingAction, new AbortController().signal);
    } catch (err) {
      if (isQuotaExhaustedError(err) && !isPureFeatureGateError(err)) {
        return handleQuotaExhausted(id, err);
      }
      if (isPaywallError(err)) {
        const paywallErr = err.code === 'paywall_required' && err.feature
          ? err
          : buildPaywallError(err.feature || 'upgrade', {
              plan: err.plan || cachedConcurrencyCap.plan || 'free',
              message: err.message,
              locale: state.locale,
            });
        emitPaywallRequired(paywallErr);
        const paused = await mutateStore((store) => {
          const s = store.tasksById[id];
          if (!s) return null;
          s.status = 'paused';
          s.liveActivity = null;
          s.liveStatus = s.locale === 'en' ? 'Upgrade required' : '업그레이드 필요';
          s.error = paywallErr.message;
          s.paywall = {
            code: 'paywall_required',
            feature: paywallErr.feature,
            plan: paywallErr.plan || 'free',
            requiresUpgrade: true,
          };
          s.updatedAt = Date.now();
          return s;
        });
        await pushStateToTab(paused);
        return paused;
      }
      const errMsg = String(err?.message || err || 'Action execution failed');
      const errored = await mutateStore((store) => {
        const s = store.tasksById[id];
        if (!s) return null;
        s.status = 'error';
        s.liveActivity = null;
        s.error = errMsg;
        s.liveStatus = s.locale === 'en' ? 'Action failed' : '실행 실패';
        s.stepHistory.push({
          step: s.stepsUsed,
          tool: pending.pendingAction.tool,
          outcome: 'error',
          detail: errMsg.slice(0, 160),
        });
        s.updatedAt = Date.now();
        return s;
      });
      await persistTaskToHistory(errored, { syncRemote: false });
      await pushStateToTab(errored);
      await maybeNotifyTaskEvent(errored, 'error', errMsg);
      return errored;
    }
    await mutateStore((store) => {
      const s = store.tasksById[id];
      if (!s) return;
      s.stepsUsed += 1;
      if (execRes.extractedData) {
        s.lastExtractedData = String(execRes.extractedData).slice(0, 5800);
      }
      if (Array.isArray(execRes.artifacts) && execRes.artifacts.length > 0) {
        s.hasGeneratedArtifact = true;
        s.messages.push({
          role: 'agent',
          text: execRes.artifactMessageText || pending.pendingAction.args?.reason || (s.locale === 'en' ? 'Created artifact.' : '결과물을 만들었어요.'),
          ts: Date.now(),
          artifacts: execRes.artifacts,
        });
      }
      const actionUrl = s.lastPerceptionDigest?.url || s.tabUrl || '';
      const isVaultFill = pending.pendingAction.tool === 'fill_vault_credential';
      const safeReason = isVaultFill
        ? (execRes.detail || 'Filled Yogi Vault credential')
        : String(pending.pendingAction.args?.reason || '').slice(0, 120);
      const approvedEntry = {
        kind: pending.kind || 'approval',
        reasonCode: pending.reasonCode || null,
        question: String(pending.question || '').slice(0, 240),
        signature: buildApprovedActionSignature(pending.pendingAction, actionUrl),
        origin: safeUrlOrigin(actionUrl),
        tool: String(pending.pendingAction.tool || '').trim().toLowerCase() || null,
        ref: String(pending.pendingAction.args?.ref || '').trim().toLowerCase() || null,
        reason: safeReason,
        checkoutMeta: pending.checkoutMeta || null,
        approvedStep: s.stepsUsed,
        followUpBudget: pending.reasonCode === 'consequential_action' ? 1 : 0,
        approvedAt: Date.now(),
      };
      if (pending.checkoutMeta) {
        s.lastApprovedCheckoutMeta = pending.checkoutMeta;
      }
      s.needsUserHandoff = false;
      s.approvedIntents = [
        ...(Array.isArray(s.approvedIntents) ? s.approvedIntents : []).slice(-11),
        approvedEntry,
      ];
      s.userAnswers.push({
        question: pending.question,
        answer: 'Approved and executed by user.',
      });
      s.stepHistory.push({
        step: s.stepsUsed,
        tool: pending.pendingAction.tool,
        reason: safeReason,
        outcome: execRes.outcome || 'changed',
        detail: isVaultFill ? (execRes.detail || 'Filled Yogi Vault credential') : ('user_approved: ' + (execRes.detail || '')),
      });
    });
  } else {
    const cleanReply = typeof option === 'string' ? option.trim() : '';
    const isExplicitApproval = (
      (decision === 'approve' && pending.kind !== 'handoff') ||
      (decision === 'select' && pending.kind === 'approval' && AFFIRMATIVE_APPROVAL_RE.test(cleanReply))
    );
    const answerText = cleanReply || (
      isExplicitApproval
        ? 'Approved by user — execute the approved action immediately and continue without asking again.'
        : (decision === 'approve' ? 'Completed / approved by user' : String(decision))
    );
    state = await mutateStore((store) => {
      const s = store.tasksById[id];
      if (!s) return null;
      if (isExplicitApproval) {
        const actionUrl = s.lastPerceptionDigest?.url || s.tabUrl || '';
        s.approvalBypassNextConsequential = true;
        s.approvedStepQuota = 3;
        if (pending.checkoutMeta?.totalAmount) {
          s.lastApprovedCheckoutMeta = pending.checkoutMeta;
        }
        s.approvedIntents = [
          ...(Array.isArray(s.approvedIntents) ? s.approvedIntents : []).slice(-11),
          {
            kind: pending.kind || 'approval',
            reasonCode: pending.reasonCode || null,
            question: String(pending.question || '').slice(0, 240),
            signature: null,
            origin: safeUrlOrigin(actionUrl),
            tool: null,
            ref: null,
            checkoutMeta: pending.checkoutMeta || null,
            approvedStep: s.stepsUsed,
            followUpBudget: 0,
            approvedAt: Date.now(),
          },
        ];
      }
      s.userAnswers.push({
        question: pending.question,
        answer: answerText,
      });
      if (pending.question) {
        if (!Array.isArray(s.askedQuestions)) s.askedQuestions = [];
        const normQ = String(pending.question).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
        s.askedQuestions.push({
          question: pending.question,
          normalized: normQ,
          tokens: normQ ? normQ.split(/\s+/).filter(Boolean) : [],
          answer: answerText,
        });
      }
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
    const prevTabId = matching.activeTabId;
    await mutateStore((st) => {
      const s = st.tasksById[matching.taskId];
      if (!s) return;
      s.childTabIds = [...new Set([...(s.childTabIds || []), tab.id])];
      if (tab.id !== s.originTabId) {
        s.openedByYogiTabIds = [...new Set([...(s.openedByYogiTabIds || []), tab.id])];
        if (isUserRequestedOpenGoal(s.goal)) {
          s.userRequestedOpenTabIds = [...new Set([...(s.userRequestedOpenTabIds || []), tab.id])];
        }
      }
      s.activeTabId = tab.id;
      st.tabToTaskId[String(tab.id)] = s.taskId;
      s.updatedAt = Date.now();
    });
    if (prevTabId && prevTabId !== tab.id) {
      await syncTabFaviconBadge(prevTabId, { active: false });
    }
    await syncYogiTabGroup({
      taskId: matching.taskId,
      tabId: tab.id,
      plan: cachedConcurrencyCap.plan,
      locale: matching.locale,
      teammate: matching.teammate,
      goal: matching.goal,
      force: matching.executionMode === 'background',
    });
    await broadcastTasks(matching.taskId);
  });

  chrome.tabs.onUpdated?.addListener(async (tabId, changeInfo, tab) => {
    if (changeInfo?.status !== 'complete') return;
    const task = await getTaskForTab(tabId);
    if (!task || task.activeTabId !== tabId || task.status !== 'running') return;
    const url = tab?.url || changeInfo?.url || '';
    if (url && isRestrictedUrl(url)) return;
    await ensureMounted(tabId, { hidePanel: task.hideOnPagePanel !== false }).catch(() => {});
    await syncTabFaviconBadge(tabId, { active: true, teammate: task.teammate });
  });

  chrome.tabGroups?.onRemoved?.addListener((group) => {
    if (!group) return;
    for (const [winId, gid] of yogiTabGroupIdByWindow.entries()) {
      if (gid === group.id) {
        yogiTabGroupIdByWindow.delete(winId);
      }
    }
    void mutateStore((st) => {
      for (const s of Object.values(st.tasksById || {})) {
        if (s && s.tabGroupId === group.id) {
          s.tabGroupId = null;
        }
      }
    }).catch(() => {});
  });

  const handleNavComplete = async (details) => {
    if (details.frameId !== 0) return;
    const task = await getTaskForTab(details.tabId);
    if (!task || task.activeTabId !== details.tabId) return;
    if (['running', 'awaiting_approval', 'paused'].includes(task.status)) {
      await ensureMounted(details.tabId, { hidePanel: task.hideOnPagePanel !== false }).catch(() => {});
      if (task.status === 'running') {
        await syncTabFaviconBadge(details.tabId, { active: true, teammate: task.teammate });
        if (!runningLoops.has(task.taskId)) {
          runLoop(task.taskId);
        }
      }
    }
  };

  chrome.webNavigation?.onCompleted?.addListener(handleNavComplete);
  chrome.webNavigation?.onHistoryStateUpdated?.addListener(handleNavComplete);
}
