// Typed client for Supabase Edge Function /functions/v1/yogi-api (v2.1)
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

export function requestAgentStep({ taskId, observationId, observation, screenshot, signal }) {
  return authenticatedPost(
    API_PATH,
    {
      action: 'agent_step',
      taskId,
      observationId,
      observation,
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

export function requestRealtimeSession({ sessionId, locale, voice, pageContext, signal }) {
  return authenticatedPost(
    API_PATH,
    {
      action: 'realtime_session',
      sessionId,
      locale,
      voice,
      pageContext,
    },
    { signal, timeout: 20_000 }
  );
}

export function requestCheckout({ tier = 'pro', months = 1, expectedPriceKrw, expectedBudgetKrw }) {
  return authenticatedPost(
    API_PATH,
    {
      action: 'checkout',
      tier,
      months,
      expectedPriceKrw,
      expectedBudgetKrw,
    },
    { timeout: 15_000 }
  );
}
