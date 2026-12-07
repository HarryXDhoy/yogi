// Typed client for Supabase Edge Function /functions/v1/yogi-api (v2.9)
import { authenticatedPost, getServiceConfig, hasSignedInSession } from './auth.js';

const API_PATH = '/functions/v1/yogi-api';
const SESSION_KEY = 'yogiV2Session';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_PREFERRED_TOOLS = new Set([
  'web_search',
  'browser_auto',
  'draw_annotate',
  'create_file',
  'generate_image',
]);

function sanitizePreferredTool(raw) {
  if (typeof raw !== 'string') return null;
  const clean = raw.trim();
  return VALID_PREFERRED_TOOLS.has(clean) ? clean : null;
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

function makeApiError(code, message, status = null, data = null) {
  const err = new Error(message || '요기 서버 요청을 처리하지 못했어요.');
  err.code = code || (status === 401 ? 'login' : (status === 402 ? 'paywall_required' : (status === 429 ? 'quota_exceeded' : 'network')));
  if (Number.isInteger(status)) err.status = status;
  if (data && typeof data === 'object') {
    if (data.quotaState !== undefined) err.quotaState = data.quotaState;
    if (data.reason !== undefined) err.reason = data.reason;
    if (data.usagePeriod !== undefined) err.usagePeriod = data.usagePeriod;
    if (data.limitingBucket !== undefined) err.limitingBucket = data.limitingBucket;
    if (data.plan !== undefined) err.plan = data.plan;
    if (data.isPaid !== undefined) err.isPaid = Boolean(data.isPaid);
    if (data.trial !== undefined) err.trial = Boolean(data.trial);
    if (data.trialEligible !== undefined) err.trialEligible = Boolean(data.trialEligible);
    if (data.currency !== undefined) err.currency = data.currency;
    if (data.feature !== undefined) err.feature = data.feature;
    if (data.requiresUpgrade !== undefined) err.requiresUpgrade = Boolean(data.requiresUpgrade);
    if (data.used !== undefined) err.used = data.used;
    if (data.limit !== undefined) err.limit = data.limit;
    if (data.resetsAt !== undefined) err.resetsAt = data.resetsAt;
    if (data.weeklyResetsAt !== undefined) err.weeklyResetsAt = data.weeklyResetsAt;
    if (data.monthlyResetsAt !== undefined) err.monthlyResetsAt = data.monthlyResetsAt;
    if (data.weekly !== undefined) err.weekly = data.weekly;
    if (data.monthly !== undefined) err.monthly = data.monthly;
    if (data.extraCredits !== undefined) err.extraCredits = data.extraCredits;
    if (Array.isArray(data.topupPacks)) err.topupPacks = data.topupPacks;
  }
  return err;
}

async function readLocalSession(cfg) {
  if (!cfg) return null;
  const stored = await chrome.storage?.local?.get?.(SESSION_KEY).catch(() => null);
  const row = stored?.[SESSION_KEY];
  if (
    !row ||
    row.origin !== cfg.origin ||
    !UUID_RE.test(row.userId || '') ||
    typeof row.accessToken !== 'string' ||
    typeof row.refreshToken !== 'string' ||
    !Number.isFinite(row.expiresAt)
  ) {
    return null;
  }
  return row;
}

async function authenticatedApiRequest(path, { method = 'POST', body = undefined, signal, timeout = 30_000 } = {}) {
  const cfg = getServiceConfig();
  if (!cfg) throw makeApiError('setup', '요기 서비스 연결 설정을 확인해 주세요.');

  let session = await readLocalSession(cfg);
  if (!session) throw makeApiError('login', 'Google로 로그인해 주세요.', 401);

  if (session.expiresAt - Date.now() < 60_000) {
    await authenticatedPost(API_PATH, { action: 'status' }, { signal, timeout: 15_000 });
    session = await readLocalSession(cfg);
    if (!session) throw makeApiError('login', 'Google로 로그인해 주세요.', 401);
  }

  const execFetch = async (accessToken) => {
    const headers = {
      apikey: cfg.publishableKey,
      authorization: 'Bearer ' + accessToken,
    };
    if (method !== 'GET' && method !== 'HEAD') {
      headers['content-type'] = 'application/json';
    }
    const combined = signal
      ? AbortSignal.any([signal, AbortSignal.timeout(timeout)])
      : AbortSignal.timeout(timeout);

    let response;
    let data = null;
    try {
      response = await fetch(cfg.origin + path, {
        method,
        headers,
        ...(method !== 'GET' && method !== 'HEAD' ? { body: JSON.stringify(body ?? {}) } : {}),
        signal: combined,
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
      });
      if (response.status !== 204) data = await response.json().catch(() => null);
    } catch (err) {
      if (signal?.aborted) throw err;
      throw makeApiError('network', '요기 서버에 연결하지 못했어요. 네트워크를 확인해 주세요.');
    }
    return { response, data };
  };

  let result = await execFetch(session.accessToken);
  if (result.response.status === 401) {
    const prevToken = session.accessToken;
    await authenticatedPost(API_PATH, { action: 'status' }, { signal, timeout: 15_000 });
    session = await readLocalSession(cfg);
    if (!session) throw makeApiError('login', '다시 Google로 로그인해 주세요.', 401);
    if (session.accessToken !== prevToken) {
      result = await execFetch(session.accessToken);
    }
  }

  if (!result.response.ok) {
    const status = result.response.status;
    const data = result.data && typeof result.data === 'object' ? result.data : null;
    const code = data?.code || (status === 401 ? 'login' : (status === 402 ? 'paywall_required' : (status === 429 ? 'quota_exceeded' : 'network')));
    if (status === 401) {
      await chrome.storage?.local?.remove?.(SESSION_KEY).catch(() => {});
    }
    const message = data?.message || '요기 서버 요청을 처리하지 못했어요.';
    const err = makeApiError(code, message, status, data);
    if (status === 429 && (code === 'weekly_limit' || code === 'monthly_limit')) {
      try {
        chrome.runtime?.sendMessage?.({
          type: 'YOGI_QUOTA_LIMIT',
          code,
          reason: data?.reason || code,
          usagePeriod: data?.usagePeriod || (code === 'weekly_limit' ? 'week' : 'month'),
          limitingBucket: data?.limitingBucket || (code === 'weekly_limit' ? 'week' : 'month'),
          plan: data?.plan || null,
          quotaState: data?.quotaState || null,
          message,
          resetsAt: data?.resetsAt || null,
          weeklyResetsAt: data?.weeklyResetsAt || null,
          monthlyResetsAt: data?.monthlyResetsAt || null,
          weekly: data?.weekly || null,
          monthly: data?.monthly || null,
          extraCredits: data?.extraCredits ?? 0,
          topupPacks: Array.isArray(data?.topupPacks) ? data.topupPacks : [],
        })?.catch?.(() => {});
      } catch {}
    }
    throw err;
  }

  return result.data;
}

export async function fetchAccountStatus({ signal } = {}) {
  if (!getServiceConfig()) return { state: 'setup' };
  if (!(await hasSignedInSession())) return { state: 'signed_out' };
  try {
    const data = await authenticatedPost(API_PATH, { action: 'status' }, { signal, timeout: 15_000 });
    return { state: 'signed_in', ...data };
  } catch (err) {
    if (err?.code === 'login') return { state: 'signed_out' };
    throw err;
  }
}

export function requestAgentStep({
  taskId,
  observationId,
  observation,
  screenshot,
  turboMode = false,
  preferredTool = null,
  pageQuote = null,
  signal,
}) {
  const cleanPreferredTool = sanitizePreferredTool(preferredTool ?? observation?.preferredTool);
  const cleanPageQuote = sanitizePageQuote(pageQuote ?? observation?.pageQuote);
  const nextObservation = observation && typeof observation === 'object'
    ? {
        ...observation,
        ...(cleanPreferredTool ? { preferredTool: cleanPreferredTool } : {}),
        ...(cleanPageQuote ? { pageQuote: cleanPageQuote } : {}),
      }
    : observation;

  return authenticatedApiRequest(API_PATH, {
    method: 'POST',
    body: {
      action: 'agent_step',
      taskId,
      observationId,
      observation: nextObservation,
      turboMode: Boolean(turboMode),
      ...(cleanPreferredTool ? { preferredTool: cleanPreferredTool } : {}),
      ...(cleanPageQuote ? { pageQuote: cleanPageQuote } : {}),
      ...(screenshot ? { screenshot } : {}),
    },
    signal,
    timeout: 75_000,
  });
}

export const agentStep = requestAgentStep;

export function requestWebSearch({
  taskId,
  observationId,
  goal,
  query,
  locale,
  conversationHistory,
  attachmentsContext,
  attachments,
  preferredTool = null,
  pageQuote = null,
  signal,
}) {
  const cleanHistory = Array.isArray(conversationHistory)
    ? conversationHistory
      .slice(-8)
      .filter((m) => m && typeof m.text === 'string' && m.text.trim())
      .map((m) => ({
        role: m.role === 'user' ? 'user' : 'agent',
        text: String(m.text).slice(0, 800),
      }))
    : [];
  const cleanAttachmentsContext = typeof attachmentsContext === 'string' && attachmentsContext.trim()
    ? attachmentsContext.trim().slice(0, 3000)
    : '';
  const cleanAttachments = Array.isArray(attachments) && attachments.length > 0
    ? attachments.slice(0, 3)
    : null;
  const cleanPreferredTool = sanitizePreferredTool(preferredTool);
  const cleanPageQuote = sanitizePageQuote(pageQuote);

  return authenticatedApiRequest(API_PATH, {
    method: 'POST',
    body: {
      action: 'web_search',
      taskId,
      observationId,
      goal,
      query,
      locale,
      ...(cleanHistory.length ? { conversationHistory: cleanHistory } : {}),
      ...(cleanAttachmentsContext ? { attachmentsContext: cleanAttachmentsContext } : {}),
      ...(cleanAttachments ? { attachments: cleanAttachments } : {}),
      ...(cleanPreferredTool ? { preferredTool: cleanPreferredTool } : {}),
      ...(cleanPageQuote ? { pageQuote: cleanPageQuote } : {}),
    },
    signal,
    timeout: 55_000,
  });
}

export const webSearch = requestWebSearch;

export function requestRealtimeSession({ sessionId, locale, voice, pageContext, character, turboMode = false, signal }) {
  return authenticatedApiRequest(API_PATH, {
    method: 'POST',
    body: {
      action: 'realtime_session',
      sessionId,
      locale,
      voice,
      pageContext,
      turboMode: Boolean(turboMode),
      ...(character ? { character } : {}),
    },
    signal,
    timeout: 20_000,
  });
}

export function requestWakeWordCheck({ audioBase64, mimeType = 'audio/webm', locale = 'ko', signal } = {}) {
  return authenticatedPost(
    API_PATH,
    {
      action: 'wake_check',
      audioBase64,
      mimeType,
      locale,
    },
    { signal, timeout: 12_000 }
  );
}

export function requestVoicePreview({ voice = 'gentle', locale = 'ko', signal } = {}) {
  return authenticatedPost(
    API_PATH,
    {
      action: 'voice_preview',
      voice,
      locale,
    },
    { signal, timeout: 15_000 }
  );
}

export function requestCheckout({
  tier = 'pro',
  months = 1,
  currency = 'KRW',
  expectedPriceKrw,
  expectedPriceMinor,
  expectedBudgetKrw,
  applyExitOffer = false,
  allowCycleSwitch = false,
}) {
  return authenticatedPost(
    API_PATH,
    {
      action: 'checkout',
      tier,
      months,
      currency,
      ...(expectedPriceKrw !== undefined ? { expectedPriceKrw } : {}),
      ...(expectedPriceMinor !== undefined ? { expectedPriceMinor } : {}),
      ...(expectedBudgetKrw !== undefined ? { expectedBudgetKrw } : {}),
      ...(applyExitOffer ? { applyExitOffer: true } : {}),
      ...(allowCycleSwitch ? { allowCycleSwitch: true } : {}),
    },
    { timeout: 20_000 }
  );
}

export function createTopupCheckout({ packSize = 'small', currency = 'KRW' } = {}) {
  return authenticatedPost(
    API_PATH,
    {
      action: 'topup_checkout',
      packSize: packSize === 'large' ? 'large' : 'small',
      currency: currency === 'USD' ? 'USD' : 'KRW',
    },
    { timeout: 20_000 }
  );
}

export const requestTopupCheckout = createTopupCheckout;

export function requestStartTrial({ tier = 'pro', days = 7, tasks = 30 } = {}) {
  return authenticatedPost(
    API_PATH,
    {
      action: 'start_trial',
      tier,
      days,
      tasks,
    },
    { timeout: 15_000 }
  );
}

export function requestBillingPortal() {
  return authenticatedPost(
    API_PATH,
    {
      action: 'billing_portal',
    },
    { timeout: 20_000 }
  );
}

export async function listRemoteConversations({ limit = 50, query = '' } = {}) {
  if (!getServiceConfig() || !(await hasSignedInSession())) return { conversations: [] };
  return authenticatedPost(
    API_PATH,
    { action: 'history_list', limit, ...(query ? { query } : {}) },
    { timeout: 15_000 }
  );
}

export async function saveRemoteConversation(thread) {
  if (!getServiceConfig() || !(await hasSignedInSession())) return null;
  return authenticatedPost(
    API_PATH,
    {
      action: 'history_save',
      id: thread.id,
      title: thread.title,
      tabUrl: thread.tabUrl,
      tabTitle: thread.tabTitle,
      status: thread.status,
      summary: thread.summary,
      messages: thread.messages,
      plan: thread.plan,
    },
    { timeout: 15_000 }
  );
}

export async function deleteRemoteConversation(id) {
  if (!getServiceConfig() || !(await hasSignedInSession())) return null;
  return authenticatedPost(
    API_PATH,
    { action: 'history_delete', id },
    { timeout: 15_000 }
  );
}

export async function updateRemoteProfile(payload) {
  if (!getServiceConfig() || !(await hasSignedInSession())) return null;
  return authenticatedPost(
    API_PATH,
    { action: 'profile_update', ...payload },
    { timeout: 15_000 }
  );
}

export function requestCheckFeatureQuota({ feature, consume = true, signal } = {}) {
  return authenticatedApiRequest(API_PATH, {
    method: 'POST',
    body: {
      action: 'check_feature_quota',
      feature,
      consume: Boolean(consume),
    },
    signal,
    timeout: 15_000,
  });
}

export function requestGenerateImage({ taskId, observationId, prompt, size = '1024x1024', locale = 'ko', signal } = {}) {
  return authenticatedApiRequest(API_PATH, {
    method: 'POST',
    body: {
      action: 'generate_image',
      taskId,
      observationId,
      prompt,
      ...(size ? { size } : {}),
      locale,
    },
    signal,
    timeout: 90_000,
  });
}

export function requestCodeInterpreter({
  taskId,
  observationId,
  task,
  outputFormat = 'xlsx',
  dataSummary = '',
  attachments = null,
  locale = 'ko',
  signal,
} = {}) {
  let mergedSummary = typeof dataSummary === 'string' ? dataSummary : '';
  if (Array.isArray(attachments) && attachments.length > 0) {
    const attSnippets = attachments
      .slice(0, 3)
      .map((a) => {
        if (!a || typeof a !== 'object') return '';
        const txt = typeof a.text === 'string' ? a.text : (typeof a.summary === 'string' ? a.summary : '');
        return txt ? `[Attachment: ${String(a.name || 'file').slice(0, 80)}]\n${txt.slice(0, 3500)}` : '';
      })
      .filter(Boolean)
      .join('\n\n');
    if (attSnippets) {
      mergedSummary = [mergedSummary, attSnippets].filter(Boolean).join('\n\n').slice(0, 12_000);
    }
  }
  const cleanAttachments = Array.isArray(attachments) && attachments.length > 0
    ? attachments.slice(0, 3).map((a) => ({
        id: a.id,
        name: a.name,
        mimeType: a.mimeType,
        sizeBytes: a.sizeBytes,
        kind: a.kind,
        ...(typeof a.text === 'string' && a.text ? { text: a.text.slice(0, 6000) } : {}),
        ...(typeof a.summary === 'string' && a.summary ? { summary: a.summary.slice(0, 400) } : {}),
      }))
    : null;

  return authenticatedApiRequest(API_PATH, {
    method: 'POST',
    body: {
      action: 'code_interpreter',
      taskId,
      observationId,
      task,
      ...(outputFormat ? { outputFormat } : {}),
      ...(mergedSummary ? { dataSummary: mergedSummary } : {}),
      ...(cleanAttachments ? { attachments: cleanAttachments } : {}),
      locale,
    },
    signal,
    timeout: 120_000,
  });
}

export async function getReferralSummary({ signal } = {}) {
  try {
    return await authenticatedApiRequest(`${API_PATH}/v1/referral`, {
      method: 'GET',
      signal,
      timeout: 15_000,
    });
  } catch (err) {
    if (err?.status === 405 || err?.status === 404 || (err?.status === 400 && err?.code === 'invalid')) {
      return authenticatedApiRequest(API_PATH, {
        method: 'POST',
        body: { action: 'referral_summary' },
        signal,
        timeout: 15_000,
      });
    }
    throw err;
  }
}

export async function claimReferral(codeOrOpts, { signal } = {}) {
  const rawCode = (codeOrOpts && typeof codeOrOpts === 'object') ? codeOrOpts.code : codeOrOpts;
  const resolvedSignal = signal || (codeOrOpts && typeof codeOrOpts === 'object' ? codeOrOpts.signal : undefined);
  const cleanCode = String(rawCode || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 16);
  if (!cleanCode) {
    throw makeApiError('invalid', '초대 코드를 확인해 주세요.', 400);
  }
  try {
    return await authenticatedApiRequest(`${API_PATH}/v1/referral/claim`, {
      method: 'POST',
      body: { action: 'referral_claim', code: cleanCode },
      signal: resolvedSignal,
      timeout: 15_000,
    });
  } catch (err) {
    if (err?.status === 404) {
      return authenticatedApiRequest(API_PATH, {
        method: 'POST',
        body: { action: 'referral_claim', code: cleanCode },
        signal: resolvedSignal,
        timeout: 15_000,
      });
    }
    throw err;
  }
}

export async function claimOnboardingBonus({ signal } = {}) {
  try {
    return await authenticatedApiRequest(`${API_PATH}/v1/onboarding/bonus`, {
      method: 'POST',
      body: { action: 'onboarding_bonus' },
      signal,
      timeout: 15_000,
    });
  } catch (err) {
    if (err?.status === 404) {
      return authenticatedApiRequest(API_PATH, {
        method: 'POST',
        body: { action: 'onboarding_bonus' },
        signal,
        timeout: 15_000,
      });
    }
    throw err;
  }
}
