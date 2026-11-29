// GoTrue verifies the user's session; privileged PostgREST calls always use
// server credentials and the resulting user ID, never an ID from the client.
const userIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function problem(status, code, message) {
  return Object.assign(new Error(message), {status, code});
}

function key(env, modern, legacy) {
  const keys = env(modern);
  if (keys) {
    try {
      const active = JSON.parse(keys).default;
      if (typeof active === 'string' && active) return active;
    } catch {
      // Local CLI and older projects supply single keys.
    }
  }
  const value = env(legacy);
  if (!value) throw problem(503, 'setup', '요기 서버의 Supabase 연결 설정을 확인해 주세요.');
  return value;
}

export function createSupabase(env, send = fetch) {
  function api(path, options) {
    const base = env('SUPABASE_URL');
    if (!base) throw problem(503, 'setup', '요기 서버의 Supabase 주소를 확인해 주세요.');
    return send(base.replace(/\/+$/, '') + path, {
      ...options, redirect:'error', cache:'no-store', signal:AbortSignal.timeout(12_000),
    });
  }
  async function googleUser(authorization) {
    if (typeof authorization !== 'string' || authorization.length > 16384 ||
        !/^Bearer [A-Za-z0-9._~-]+$/i.test(authorization))
      throw problem(401, 'login', 'Google로 로그인해 주세요.');
    const res = await api('/auth/v1/user', {headers:{
      apikey:key(env, 'SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY'), authorization,
    }});
    if ([401,403].includes(res.status)) {
      // A gateway rejection of this function's API key affects every account.
      // Don't tell the extension to refresh and discard a valid user session.
      const detail = await res.json().catch(()=>null);
      const code = res.headers.get('sb-error-code') || String(detail?.code || '');
      if (/API_?KEY/i.test(code) || /^(?:invalid api key|no api key found in request)$/i.test(detail?.message || ''))
        throw problem(503, 'setup', '운영자가 요기 서버의 Supabase 키를 확인해야 해요.');
      throw problem(401, 'login', '다시 로그인해 주세요.');
    }
    if (res.status === 429) throw problem(503, 'auth_busy', '로그인 상태 확인이 지연되고 있어요. 잠시 후 다시 시도해 주세요.');
    if (!res.ok) throw problem(503, 'network', '요기 로그인 상태를 확인하지 못했어요.');
    const user = await res.json();
    if (!userIdPattern.test(user?.id || '') || user.is_anonymous ||
        !Array.isArray(user.identities) || !user.identities.some(id => id?.provider === 'google'))
      throw problem(403, 'login', 'Google 계정으로 로그인해 주세요.');
    return user.id;
  }
  async function rpc(name, args) {
    const secret = key(env, 'SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY');
    const headers = {apikey:secret, 'content-type':'application/json'};
    if (!secret.startsWith('sb_secret_')) headers.authorization = 'Bearer ' + secret;
    const res = await api('/rest/v1/rpc/' + encodeURIComponent(name), {
      method:'POST', headers, body:JSON.stringify(args),
    });
    if ([401,403,404].includes(res.status))
      throw problem(503, 'setup', '운영자가 요기 서버의 권한과 데이터베이스 설정을 확인해야 해요.');
    if (!res.ok) throw problem(503, 'network', '요기 이용 정보를 확인하지 못했어요.');
    return res.json();
  }
  return {googleUser, rpc};
}
