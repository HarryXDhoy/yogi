// Google OAuth PKCE + Supabase session lifecycle (Service Worker only).
// Content scripts NEVER receive accessToken or refreshToken.
import '../account-config.js';

const SESSION_KEY = 'yogiV2Session';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const restrictedReady = chrome.storage?.local?.setAccessLevel
  ? chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }).catch(() => {})
  : Promise.resolve();

let signInPromise = null;
let refreshPromise = null;

export function getServiceConfig() {
  const cfg = globalThis.YogiAccountConfig || {};
  try {
    const u = new URL(cfg.supabaseUrl);
    if (u.protocol !== 'https:' || !cfg.publishableKey) return null;
    const googleOAuthClientId = typeof cfg.googleOAuthClientId === 'string'
      ? cfg.googleOAuthClientId.trim()
      : '';
    return {
      origin: u.origin,
      publishableKey: cfg.publishableKey,
      googleOAuthClientId,
    };
  } catch {
    return null;
  }
}

function makeError(code, message) {
  return Object.assign(new Error(message), { code });
}

function base64Url(bytes) {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text)));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function readSession() {
  const cfg = getServiceConfig();
  if (!cfg) return null;
  await restrictedReady;
  const data = await chrome.storage.local.get(SESSION_KEY);
  const row = data?.[SESSION_KEY];
  if (!row || row.origin !== cfg.origin || !UUID_RE.test(row.userId || '') ||
      typeof row.accessToken !== 'string' || typeof row.refreshToken !== 'string' ||
      !Number.isFinite(row.expiresAt)) {
    return null;
  }
  return row;
}

async function writeSession(row) {
  await restrictedReady;
  await chrome.storage.local.set({ [SESSION_KEY]: row });
  return row;
}

async function clearSession() {
  await restrictedReady;
  await chrome.storage.local.remove(SESSION_KEY);
}

async function postSupabase(path, body, { token, signal, timeout = 20_000 } = {}) {
  const cfg = getServiceConfig();
  if (!cfg) throw makeError('setup', '요기 서비스 연결 설정을 확인해 주세요.');
  const headers = {
    apikey: cfg.publishableKey,
    'content-type': 'application/json',
  };
  if (token) headers.authorization = 'Bearer ' + token;

  const combined = signal
    ? AbortSignal.any([signal, AbortSignal.timeout(timeout)])
    : AbortSignal.timeout(timeout);

  let response;
  let data = null;
  try {
    response = await fetch(cfg.origin + path, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: combined,
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
    });
    if (response.status !== 204) data = await response.json().catch(() => null);
  } catch (err) {
    if (signal?.aborted) throw err;
    throw makeError('network', '요기 서버에 연결하지 못했어요. 네트워크를 확인해 주세요.');
  }
  return { response, data };
}

function buildSessionRecord(cfg, data) {
  const userId = data?.user?.id;
  const accessToken = data?.access_token;
  const refreshToken = data?.refresh_token;
  const expiresIn = data?.expires_in;
  if (!UUID_RE.test(userId || '') || !accessToken || !refreshToken || !Number.isFinite(expiresIn)) {
    throw makeError('invalid', '로그인 응답을 확인할 수 없어요.');
  }
  return {
    origin: cfg.origin,
    userId,
    email: data.user?.email || '',
    name: data.user?.user_metadata?.full_name || data.user?.user_metadata?.name || '',
    accessToken,
    refreshToken,
    expiresAt: Date.now() + expiresIn * 1000,
  };
}

async function refreshSession(current) {
  if (refreshPromise) return refreshPromise;
  const cfg = getServiceConfig();
  refreshPromise = (async () => {
    const { response, data } = await postSupabase('/auth/v1/token?grant_type=refresh_token', {
      refresh_token: current.refreshToken,
    });
    if (!response.ok) {
      if ([400, 401, 403].includes(response.status)) {
        await clearSession();
        throw makeError('login', '다시 Google로 로그인해 주세요.');
      }
      throw makeError(response.status === 429 ? 'auth_busy' : 'network', '로그인 상태를 갱신하지 못했어요.');
    }
    const next = buildSessionRecord(cfg, data);
    return writeSession(next);
  })();
  try {
    return await refreshPromise;
  } finally {
    refreshPromise = null;
  }
}

export async function signInViaSupabasePkce(cfg) {
  const redirectUri = chrome.identity.getRedirectURL('supabase');
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(48)));
  const challengeHash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const challenge = base64Url(new Uint8Array(challengeHash));

  const authUrl = new URL('/auth/v1/authorize', cfg.origin);
  authUrl.search = new URLSearchParams({
    provider: 'google',
    redirect_to: redirectUri,
    code_challenge: challenge,
    code_challenge_method: 's256',
    prompt: 'select_account',
  }).toString();

  let finalUrl;
  try {
    finalUrl = await chrome.identity.launchWebAuthFlow({
      url: authUrl.href,
      interactive: true,
    });
  } catch (err) {
    const cancelled = /cancel|closed|did not approve|access_denied/i.test(err?.message || '');
    throw makeError(cancelled ? 'cancelled' : 'login', cancelled ? 'Google 로그인을 취소했어요.' : 'Google 로그인을 완료하지 못했어요.');
  }

  if (!finalUrl) throw makeError('cancelled', 'Google 로그인을 취소했어요.');
  const parsed = new URL(finalUrl);
  const errParam = parsed.searchParams.get('error');
  if (errParam === 'access_denied') {
    throw makeError('cancelled', 'Google 로그인을 취소했어요.');
  }
  const code = parsed.searchParams.get('code');
  if (!code || errParam) {
    throw makeError('login', 'Google 로그인 코드를 확인하지 못했어요.');
  }

  const { response, data } = await postSupabase('/auth/v1/token?grant_type=pkce', {
    auth_code: code,
    code_verifier: verifier,
  });
  if (!response.ok) {
    throw makeError(response.status === 429 ? 'auth_busy' : 'login', '로그인 처리를 완료하지 못했어요.');
  }
  return writeSession(buildSessionRecord(cfg, data));
}

export async function signInWithGoogle() {
  const cfg = getServiceConfig();
  if (!cfg) throw makeError('setup', '요기 서비스 연결 설정을 확인해 주세요.');
  if (signInPromise) return signInPromise;

  signInPromise = (async () => {
    const existing = await readSession();
    if (existing) return existing;

    const clientId = String(cfg.googleOAuthClientId || '').trim();
    const useDirectOidc = Boolean(
      clientId &&
      clientId.endsWith('.apps.googleusercontent.com') &&
      !clientId.includes('PLACEHOLDER')
    );

    if (useDirectOidc) {
      try {
        const rawNonce = base64Url(crypto.getRandomValues(new Uint8Array(32)));
        const hashedNonce = await sha256Hex(rawNonce);
        const redirectUri = chrome.identity.getRedirectURL('google');

        const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
        authUrl.search = new URLSearchParams({
          client_id: clientId,
          redirect_uri: redirectUri,
          response_type: 'id_token',
          scope: 'openid email profile',
          nonce: hashedNonce,
          prompt: 'select_account',
        }).toString();

        let finalUrl;
        try {
          finalUrl = await chrome.identity.launchWebAuthFlow({
            url: authUrl.href,
            interactive: true,
          });
        } catch (err) {
          const cancelled = /cancel|closed|did not approve|user_cancelled|access_denied/i.test(err?.message || '');
          if (cancelled) {
            throw makeError('cancelled', 'Google 로그인을 취소했어요.');
          }
          throw makeError('oidc_flow_failed', err?.message || 'Direct OIDC launchWebAuthFlow failed');
        }

        if (!finalUrl) {
          throw makeError('cancelled', 'Google 로그인을 취소했어요.');
        }

        const parsed = new URL(finalUrl);
        const hashParams = new URLSearchParams(parsed.hash && parsed.hash.startsWith('#') ? parsed.hash.slice(1) : '');
        const oidcError = hashParams.get('error') || parsed.searchParams.get('error');
        if (oidcError === 'access_denied' || oidcError === 'user_cancelled') {
          throw makeError('cancelled', 'Google 로그인을 취소했어요.');
        }
        if (oidcError) {
          throw makeError('oidc_provider_error', oidcError);
        }

        const idToken = hashParams.get('id_token');
        if (!idToken) {
          throw makeError('oidc_missing_token', 'Google ID token missing in redirect');
        }

        const { response, data } = await postSupabase('/auth/v1/token?grant_type=id_token', {
          provider: 'google',
          id_token: idToken,
          nonce: rawNonce,
        });
        if (!response.ok) {
          if (response.status === 429) {
            throw makeError('auth_busy', '로그인 요청이 많아요. 잠시 후 다시 시도해 주세요.');
          }
          throw makeError('oidc_exchange_failed', data?.error_description || data?.msg || `HTTP ${response.status}`);
        }
        return await writeSession(buildSessionRecord(cfg, data));
      } catch (err) {
        if (err?.code === 'cancelled' || err?.code === 'auth_busy') {
          throw err;
        }
        console.warn('[Yogi auth] Direct OIDC failed, falling back to PKCE:', err?.code || err?.message);
        return await signInViaSupabasePkce(cfg);
      }
    }

    return await signInViaSupabasePkce(cfg);
  })();

  try {
    return await signInPromise;
  } finally {
    signInPromise = null;
  }
}

export async function signOut() {
  const current = await readSession();
  await clearSession();
  if (current?.accessToken) {
    await postSupabase('/auth/v1/logout?scope=local', {}, { token: current.accessToken, timeout: 4000 }).catch(() => {});
  }
}

export async function hasSignedInSession() {
  return Boolean(await readSession());
}

export async function authenticatedPost(path, body, { signal, timeout = 30_000 } = {}) {
  let session = await readSession();
  if (!session) throw makeError('login', 'Google로 로그인해 주세요.');
  if (session.expiresAt - Date.now() < 60_000) {
    session = await refreshSession(session);
  }

  let result = await postSupabase(path, body, { token: session.accessToken, signal, timeout });
  if (result.response.status === 401) {
    session = await refreshSession(session);
    result = await postSupabase(path, body, { token: session.accessToken, signal, timeout });
  }

  if (!result.response.ok) {
    const code = result.data?.code || (result.response.status === 401 ? 'login' : 'network');
    if (result.response.status === 401) await clearSession();
    const message = result.data?.message || '요기 서버 요청을 처리하지 못했어요.';
    const err = makeError(code, message);
    if (result.data?.quotaState) err.quotaState = result.data.quotaState;
    if (result.data?.feature) err.feature = result.data.feature;
    if (result.data?.requiresUpgrade !== undefined) err.requiresUpgrade = Boolean(result.data.requiresUpgrade);
    if (result.data?.plan) err.plan = result.data.plan;
    if (result.data?.reason) err.reason = result.data.reason;
    if (result.data?.usagePeriod !== undefined) err.usagePeriod = result.data.usagePeriod;
    if (result.data?.limitingBucket !== undefined) err.limitingBucket = result.data.limitingBucket;
    if (result.data?.used !== undefined) err.used = result.data.used;
    if (result.data?.limit !== undefined) err.limit = result.data.limit;
    if (result.data?.resetsAt !== undefined) err.resetsAt = result.data.resetsAt;
    if (result.data?.weeklyResetsAt !== undefined) err.weeklyResetsAt = result.data.weeklyResetsAt;
    if (result.data?.monthlyResetsAt !== undefined) err.monthlyResetsAt = result.data.monthlyResetsAt;
    if (result.data?.weekly !== undefined) err.weekly = result.data.weekly;
    if (result.data?.monthly !== undefined) err.monthly = result.data.monthly;
    if (result.data?.extraCredits !== undefined) err.extraCredits = result.data.extraCredits;
    if (Array.isArray(result.data?.topupPacks)) err.topupPacks = result.data.topupPacks;
    err.status = result.response.status;
    if (result.response.status === 429 && (code === 'weekly_limit' || code === 'monthly_limit')) {
      try {
        chrome.runtime?.sendMessage?.({
          type: 'YOGI_QUOTA_LIMIT',
          code,
          reason: result.data?.reason || code,
          usagePeriod: result.data?.usagePeriod || (code === 'weekly_limit' ? 'week' : 'month'),
          limitingBucket: result.data?.limitingBucket || (code === 'weekly_limit' ? 'week' : 'month'),
          plan: result.data?.plan || null,
          quotaState: result.data?.quotaState || null,
          message,
          resetsAt: result.data?.resetsAt || null,
          weeklyResetsAt: result.data?.weeklyResetsAt || null,
          monthlyResetsAt: result.data?.monthlyResetsAt || null,
          weekly: result.data?.weekly || null,
          monthly: result.data?.monthly || null,
          extraCredits: result.data?.extraCredits ?? 0,
          topupPacks: Array.isArray(result.data?.topupPacks) ? result.data.topupPacks : [],
        })?.catch?.(() => {});
      } catch {}
    }
    throw err;
  }
  return result.data;
}
