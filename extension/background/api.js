// Typed client for Supabase Edge Function /functions/v1/yogi-api (v2.2)
import { authenticatedPost, getServiceConfig, hasSignedInSession } from './auth.js';

const API_PATH = '/functions/v1/yogi-api';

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

export function requestAgentStep({ taskId, observationId, observation, screenshot, turboMode = false, signal }) {
  return authenticatedPost(
    API_PATH,
    {
      action: 'agent_step',
      taskId,
      observationId,
      observation,
      turboMode: Boolean(turboMode),
      ...(screenshot ? { screenshot } : {}),
    },
    { signal, timeout: 75_000 }
  );
}

export function requestWebSearch({ taskId, observationId, goal, query, locale, signal }) {
  return authenticatedPost(
    API_PATH,
    {
      action: 'web_search',
      taskId,
      observationId,
      goal,
      query,
      locale,
    },
    { signal, timeout: 55_000 }
  );
}

export function requestRealtimeSession({ sessionId, locale, voice, pageContext, character, turboMode = false, signal }) {
  return authenticatedPost(
    API_PATH,
    {
      action: 'realtime_session',
      sessionId,
      locale,
      voice,
      pageContext,
      turboMode: Boolean(turboMode),
      ...(character ? { character } : {}),
    },
    { signal, timeout: 20_000 }
  );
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
  return authenticatedPost(
    API_PATH,
    {
      action: 'check_feature_quota',
      feature,
      consume: Boolean(consume),
    },
    { signal, timeout: 15_000 }
  );
}

export function requestGenerateImage({ taskId, observationId, prompt, size = '1024x1024', locale = 'ko', signal } = {}) {
  return authenticatedPost(
    API_PATH,
    {
      action: 'generate_image',
      taskId,
      observationId,
      prompt,
      ...(size ? { size } : {}),
      locale,
    },
    { signal, timeout: 90_000 }
  );
}

export function requestCodeInterpreter({
  taskId,
  observationId,
  task,
  outputFormat = 'xlsx',
  dataSummary = '',
  locale = 'ko',
  signal,
} = {}) {
  return authenticatedPost(
    API_PATH,
    {
      action: 'code_interpreter',
      taskId,
      observationId,
      task,
      ...(outputFormat ? { outputFormat } : {}),
      ...(dataSummary ? { dataSummary } : {}),
      locale,
    },
    { signal, timeout: 120_000 }
  );
}
