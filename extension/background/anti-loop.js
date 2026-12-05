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

// Checks after a step whether the global 3-step no-progress circuit breaker should pause and ask user.
export function evaluateCircuitBreaker(stepHistory, currentUrl, locale = 'ko') {
  const relevant = (stepHistory || []).filter((s) => !NON_PROGRESS_IGNORED_TOOLS.has(s.tool));
  if (relevant.length < 3) return { circuitOpen: false };

  const last3 = relevant.slice(-3);
  const urlKey = normalizeUrlKey(currentUrl);
  const allSamePageNoProgress = last3.every(
    (s) => normalizeUrlKey(s.url) === urlKey && (s.outcome === 'no_change' || s.outcome === 'error' || s.outcome === 'blocked_loop')
  );

  if (!allSamePageNoProgress) return { circuitOpen: false };

  const isKo = locale !== 'en';
  return {
    circuitOpen: true,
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
