// Pure Anti-Loop Breaker, Restricted URL Detector, and Tier Concurrency Policy for Yogi v2.3.
// Imported by background/orchestrator.js and thoroughly covered by unit tests.

export function normalizeUrlKey(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  try {
    const u = new URL(rawUrl);
    return `${u.origin}${u.pathname}`.replace(/\/+$/, '') || u.origin;
  } catch {
    return rawUrl.slice(0, 200);
  }
}

export function isRestrictedUrl(url) {
  if (!url || typeof url !== 'string') return true;
  if (!/^https?:\/\//i.test(url)) return true;
  try {
    const u = new URL(url);
    if (u.hostname === 'chromewebstore.google.com') return true;
    if (u.hostname === 'chrome.google.com' && u.pathname.startsWith('/webstore')) return true;
    if (/\.pdf(?:$|[?#])/i.test(u.pathname)) return true;
  } catch {
    return true;
  }
  return false;
}

export function buildActionFingerprint(url, action) {
  const tool = action?.tool || '';
  const args = action?.args || {};
  const urlKey = normalizeUrlKey(url);
  const ref = args.ref ? String(args.ref) : '';
  const point = (tool === 'click_point' && Number.isFinite(args.x) && Number.isFinite(args.y))
    ? `${Math.round(args.x / 10) * 10},${Math.round(args.y / 10) * 10}`
    : (tool === 'draw_canvas' && Array.isArray(args.strokes))
      ? `strokes:${args.strokes.length}`
      : '';
  const text = typeof args.text === 'string'
    ? args.text.trim().toLowerCase().slice(0, 48)
    : typeof args.query === 'string'
      ? args.query.trim().toLowerCase().slice(0, 48)
      : typeof args.combo === 'string'
        ? args.combo.trim().toLowerCase()
        : typeof args.direction === 'string'
          ? args.direction.trim().toLowerCase()
          : '';
  return `${urlKey}|${tool}|${ref || point}|${text}`;
}

const NON_PROGRESS_IGNORED_TOOLS = new Set(['update_plan', 'annotate', 'highlight', 'extract_content', 'web_search']);

// Checks whether the proposed action should be blocked locally (Strike 2) before executing.
export function checkDuplicateBeforeExecute(stepHistory, currentUrl, action, locale = 'ko') {
  const tool = action?.tool || '';
  if (['finish', 'ask_user', 'update_plan', 'wait', 'web_search', 'extract_content', 'annotate', 'highlight', 'navigate', 'open_tab', 'switch_tab', 'close_tab', 'go_back'].includes(tool)) {
    return { blocked: false };
  }

  const fp = buildActionFingerprint(currentUrl, action);
  const priorFailed = (stepHistory || []).findLast(
    (s) => s.fingerprint === fp && (s.outcome === 'no_change' || s.outcome === 'error')
  );

  if (!priorFailed) return { blocked: false, fingerprint: fp };

  const isKo = locale !== 'en';
  const refLabel = priorFailed.refLabel || action?.args?.ref || tool;
  return {
    blocked: true,
    fingerprint: fp,
    forceHighDetailSom: true,
    loopWarning: isKo
      ? `반복 방지 차단: 같은 페이지에서 '${refLabel}'에 대한 ${tool} 시도가 이미 변화 없이 실패했어요. 고해상도 스크린샷과 번호 배지를 다시 보고 다른 버튼·입력칸, click_point, scroll, find_in_page, web_search, 또는 ask_user를 선택하세요.`
      : `Action blocked to prevent loop: ${tool} on "${refLabel}" already ran on this URL with no_change. Inspect the high-resolution Set-of-Marks screenshot and choose a different control, click_point, scroll, find_in_page, web_search, or ask_user.`,
  };
}

function normalizeQuestionText(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeQuestion(normalized) {
  if (!normalized) return new Set();
  return new Set(normalized.split(/\s+/).filter(Boolean));
}

export function detectDuplicateQuestion(askedQuestions, newQuestion) {
  const normNew = normalizeQuestionText(newQuestion);
  if (!normNew) {
    return { duplicate: false, isDuplicate: false, similarity: 0, matched: null, priorAnswer: '' };
  }
  const newTokens = tokenizeQuestion(normNew);
  let maxSim = 0;

  for (const item of Array.isArray(askedQuestions) ? askedQuestions : []) {
    if (!item) continue;
    const rawOld = typeof item === 'string' ? item : (item.normalized || item.question || '');
    const normOld = normalizeQuestionText(rawOld);
    if (!normOld) continue;

    if (normNew === normOld) {
      return {
        duplicate: true,
        isDuplicate: true,
        similarity: 1,
        matched: typeof item === 'object' ? item : { question: item, normalized: normOld },
        priorAnswer: typeof item === 'object' ? String(item.answer || '') : '',
      };
    }

    const oldTokens = item?.tokens instanceof Set
      ? item.tokens
      : (Array.isArray(item?.tokens) ? new Set(item.tokens) : tokenizeQuestion(normOld));
    if (newTokens.size === 0 || oldTokens.size === 0) continue;

    let intersection = 0;
    for (const tok of newTokens) {
      if (oldTokens.has(tok)) intersection += 1;
    }
    const union = newTokens.size + oldTokens.size - intersection;
    const jaccard = union > 0 ? intersection / union : 0;
    if (jaccard > maxSim) maxSim = jaccard;

    if (jaccard >= 0.72) {
      return {
        duplicate: true,
        isDuplicate: true,
        similarity: jaccard,
        matched: typeof item === 'object' ? item : { question: item, normalized: normOld },
        priorAnswer: typeof item === 'object' ? String(item.answer || '') : '',
      };
    }
  }

  return {
    duplicate: false,
    isDuplicate: false,
    similarity: maxSim,
    matched: null,
    priorAnswer: '',
  };
}

export function buildErrorSignature(step) {
  if (!step || typeof step !== 'object') return '';
  if (step.outcome !== 'error' && !step.errorCode) return '';
  const tool = String(step.tool || '').trim().toLowerCase();
  if (!tool) return '';
  const target = String(step.ref || normalizeUrlKey(step.url || '') || '').trim().toLowerCase();
  const rawErr = String(step.errorCode || step.detail || step.outcome || '')
    .toLowerCase()
    .replace(/\d+/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 64);
  return `${tool}|${target}|${rawErr}`;
}

// Identical-Error 2-Retry Circuit Breaker (v2.10, Pickle-style):
// Halts immediately when the exact same normalized (tool, targetRefOrUrl, errorCode) occurs 2 consecutive times.
export function evaluateIdenticalErrorBreaker(stepHistory, currentUrl, locale = 'ko') {
  const relevant = (stepHistory || []).filter((s) => s && !NON_PROGRESS_IGNORED_TOOLS.has(s.tool));
  if (relevant.length < 2) return { circuitOpen: false };
  const [prev, last] = relevant.slice(-2);
  const sigPrev = buildErrorSignature(prev);
  const sigLast = buildErrorSignature(last);
  if (!sigPrev || sigPrev !== sigLast) return { circuitOpen: false };

  const isKo = locale !== 'en';
  const targetName = last.refLabel || last.ref || last.tool;
  const errSummary = String(last.detail || last.errorCode || last.outcome || '').slice(0, 90);
  return {
    circuitOpen: true,
    reason: 'identical_error_2_retries',
    signature: sigLast,
    needsUserHandoff: true,
    pauseQuestion: isKo
      ? `‘${targetName}’ 단계에서 같은 문제가 2번 연속 생겨서 잠시 멈췄어요${errSummary ? ` (${errSummary})` : ''}. 직접 한 번 진행하신 뒤 ‘다 했어요’를 눌러 주시면 바로 이어갈게요.`
      : `Paused after the same error occurred twice in a row on "${targetName}"${errSummary ? ` (${errSummary})` : ''}. Take over once, then tap "I'm done" to resume.`,
  };
}

// Checks after a step whether the no-progress circuit breaker should pause and ask user.
export function evaluateCircuitBreaker(stepHistory, currentUrl, locale = 'ko') {
  const identical = evaluateIdenticalErrorBreaker(stepHistory, currentUrl, locale);
  if (identical.circuitOpen) {
    return identical;
  }

  const relevant = (stepHistory || []).filter((s) => !NON_PROGRESS_IGNORED_TOOLS.has(s.tool));
  const urlKey = normalizeUrlKey(currentUrl);
  const isNoProgressOnUrl = (s) => Boolean(
    s &&
    normalizeUrlKey(s.url) === urlKey &&
    (s.outcome === 'no_change' || s.outcome === 'error' || s.outcome === 'blocked_loop')
  );
  const isKo = locale !== 'en';

  if (relevant.length >= 2) {
    const [s1, s2] = relevant.slice(-2);
    if (
      isNoProgressOnUrl(s1) &&
      isNoProgressOnUrl(s2) &&
      Boolean(s1.fingerprint && s1.fingerprint === s2.fingerprint)
    ) {
      return {
        circuitOpen: true,
        reason: 'duplicate_fingerprint',
        pauseQuestion: isKo
          ? '같은 동작이 연속으로 두 번 변화 없이 막혀 잠시 멈췄어요. 원하시는 위치나 다음 단계를 한마디로 알려주시거나 직접 한 번 눌러 주시면 바로 이어서 할게요.'
          : 'Paused after 2 consecutive identical actions produced no visible change on this page. Give Yogi a quick hint or click the next control yourself, then tap Resume.',
      };
    }
  }

  if (relevant.length < 3) return { circuitOpen: false };

  const last3 = relevant.slice(-3);
  const allSamePageNoProgress = last3.every(isNoProgressOnUrl);

  if (!allSamePageNoProgress) return { circuitOpen: false };

  return {
    circuitOpen: true,
    reason: 'three_no_progress',
    pauseQuestion: isKo
      ? '같은 화면에서 세 번 연속으로 변화가 없어 잠시 멈췄어요. 원하시는 위치나 다음 단계를 한마디로 알려주시거나 직접 한 번 눌러 주시면 바로 이어서 할게요.'
      : 'Paused after 3 consecutive steps with no visible change on this page. Give Yogi a quick hint or click the next control yourself, then tap Resume.',
  };
}

// Builds Strike 1 diagnostic hint when the previous step failed or produced no visible change.
export function buildDiagnosticRecoveryHint(stepHistory, locale = 'ko') {
  const recent = (stepHistory || []).slice(-2);
  if (!recent.length) return null;
  const last = recent[recent.length - 1];
  if (last.outcome !== 'no_change' && last.outcome !== 'error' && last.outcome !== 'blocked_loop') {
    return null;
  }
  const isKo = locale !== 'en';
  const target = last.refLabel || last.ref || last.tool;
  if (isKo) {
    return `직전 단계(${last.tool} · ${target})에서 화면 변화가 없었어요(${last.detail || last.outcome}). 같은 동작을 반복하지 말고 팝업을 닫거나, 다른 요소·click_point·scroll·web_search로 전략을 바꾸세요.`;
  }
  return `Previous step (${last.tool} on ${target}) produced no observable change (${last.detail || last.outcome}). Do NOT repeat it—dismiss covering modals, try a different control, click_point, scroll, or web_search.`;
}

// Evaluates whether a new task can start under the account's concurrency tier limit (Free: 1, Pro: 2, Max: 6).
export function evaluateConcurrencyAllowance({ tasksById = {}, maxConcurrentTasks = 1, targetTabId }) {
  const cap = Math.max(1, Number(maxConcurrentTasks) || 1);
  const runningOtherTabs = Object.values(tasksById).filter(
    (t) => t && t.status === 'running' && t.activeTabId !== targetTabId
  );
  if (runningOtherTabs.length >= cap) {
    return {
      allowed: false,
      runningCount: runningOtherTabs.length,
      cap,
      runningTaskId: runningOtherTabs[0]?.taskId || null,
    };
  }
  return { allowed: true, runningCount: runningOtherTabs.length, cap };
}
