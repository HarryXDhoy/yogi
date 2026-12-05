// Shared Supabase GoTrue auth + service-role PostgREST RPC client.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function problem(status, code, message, extra = {}) {
  return Object.assign(new Error(message), { status, code, ...extra });
}

function resolveKey(env, modernKey, legacyKey) {
  const modern = env(modernKey);
  if (modern) {
    try {
      const parsed = JSON.parse(modern);
      if (typeof parsed?.default === 'string' && parsed.default) return parsed.default;
    } catch {
      if (typeof modern === 'string' && modern.trim()) return modern.trim();
    }
  }
  const legacy = env(legacyKey)?.trim();
  if (!legacy) throw problem(503, 'setup', '서버의 Supabase 키 설정을 확인해 주세요.');
  return legacy;
}

export function createSupabase(env, send = fetch) {
  function request(path, options) {
    const base = env('SUPABASE_URL')?.trim();
    if (!base) throw problem(503, 'setup', '서버의 Supabase 주소를 확인해 주세요.');
    return send(base.replace(/\/+$/, '') + path, {
      ...options,
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(12_000),
    });
  }

  async function googleUser(authorization) {
    if (typeof authorization !== 'string' || authorization.length > 16384 || !/^Bearer [A-Za-z0-9._~-]+$/i.test(authorization)) {
      throw problem(401, 'login', 'Google로 로그인해 주세요.');
    }
    const res = await request('/auth/v1/user', {
      headers: {
        apikey: resolveKey(env, 'SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY'),
        authorization,
      },
    });
    if (res.status === 401 || res.status === 403) {
      const detail = await res.json().catch(() => null);
      const errCode = res.headers.get('sb-error-code') || String(detail?.code || '');
      if (/API_?KEY/i.test(errCode) || /^(?:invalid api key|no api key found in request)$/i.test(detail?.message || '')) {
        throw problem(503, 'setup', '운영자가 서버의 Supabase 키를 확인해야 해요.');
      }
      throw problem(401, 'login', '다시 로그인해 주세요.');
    }
    if (res.status === 429) throw problem(503, 'auth_busy', '로그인 확인이 지연되고 있어요. 잠시 후 다시 시도해 주세요.');
    if (!res.ok) throw problem(503, 'network', '로그인 상태를 확인하지 못했어요.');

    const user = await res.json();
    const hasGoogle = Array.isArray(user?.identities) && user.identities.some((id) => id?.provider === 'google');
    if (!UUID_RE.test(user?.id || '') || user.is_anonymous || !hasGoogle) {
      throw problem(403, 'login', 'Google 계정으로 로그인해 주세요.');
    }
    const meta = user.user_metadata || {};
    return {
      userId: user.id,
      email: typeof user.email === 'string' ? user.email : '',
      name: typeof meta.full_name === 'string' ? meta.full_name : (typeof meta.name === 'string' ? meta.name : ''),
      avatarUrl: typeof meta.avatar_url === 'string' ? meta.avatar_url : (typeof meta.picture === 'string' ? meta.picture : ''),
    };
  }

  async function rpc(name, args) {
    const secret = resolveKey(env, 'SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY');
    const headers = { apikey: secret, 'content-type': 'application/json' };
    if (!secret.startsWith('sb_secret_')) headers.authorization = 'Bearer ' + secret;
    const res = await request('/rest/v1/rpc/' + encodeURIComponent(name), {
      method: 'POST',
      headers,
      body: JSON.stringify(args),
    });
    if (res.status === 401 || res.status === 403 || res.status === 404) {
      throw problem(503, 'setup', '운영자가 서버의 데이터베이스 권한과 스키마를 확인해야 해요.');
    }
    if (!res.ok) throw problem(503, 'network', '요기 이용 정보를 확인하지 못했어요.');
    return res.json();
  }

  return { googleUser, rpc };
}
