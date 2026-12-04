// Service worker only. Content scripts receive plan and expiry, never the session.
globalThis.YogiAccount = (() => {
  const uiText = globalThis.YogiI18n?.message || String.raw;
  const slot = 'yogiCloudSession';
  const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
  const restricted = chrome.storage.local.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'});
  const errors = Object.freeze({
    get setup() { return uiText`이 배포본의 요기 서비스 연결 설정을 확인해 주세요.`; },
    get login() { return uiText`Google로 로그인해 주세요.`; },
    get cancelled() { return uiText`Google 로그인을 취소했어요.`; },
    get stale() { return uiText`로그인 계정이 바뀌었어요. 다시 시도해 주세요.`; },
    get monthly_limit() { return uiText`남은 사용량이 이번 단계를 진행하기에 부족해요. 추가 요금 없이 멈췄어요.`; },
    get task_limit() { return uiText`이 작업의 최대 단계 수에 도달했어요. 남은 일을 새 요청으로 맡겨 주세요.`; },
    get task_mismatch() { return uiText`기존 작업의 목표가 바뀌었어요. 새로운 요청으로 시작해 주세요.`; },
    get decision_unavailable() { return uiText`현재 화면의 행동 판단을 사용할 수 없어요. 잠시 뒤 다시 시도해 주세요.`; },
    get decision_invalid() { return uiText`현재 화면의 행동 판단을 확인하지 못했어요. 새 화면에서 다시 확인해 주세요.`; },
    get decision_limit() { return uiText`화면 판단 이용 한도에 도달했어요. 잠시 뒤 다시 시도해 주세요.`; },
    get provider_busy() { return uiText`AI 서비스에 요청이 몰려 응답이 늦어지고 있어요. 잠시 후 다시 시도해 주세요.`; },
    get provider_billing() { return uiText`요기 운영자가 AI 서비스의 결제 상태를 확인해야 해요.`; },
    get auth_busy() { return uiText`로그인 확인 요청이 몰렸어요. 잠시 후 다시 시도해 주세요.`; },
    get service_busy() { return uiText`요기 서버에 요청이 몰렸어요. 잠시 후 다시 시도해 주세요.`; },
    get duplicate() { return uiText`이미 처리한 요청이에요. 현재 화면에서 다시 시도해 주세요.`; },
    get trial_used() { return uiText`이 계정은 체험을 이미 이용했어요.`; },
    get already_pro() { return uiText`이미 Pro를 사용하고 있어요. 계정 상태를 새로고침해 주세요.`; },
    get price_changed() { return uiText`구독 조건이 변경됐어요. 결제 주기와 금액, 포함된 사용량을 확인한 뒤 다시 눌러 주세요.`; },
    get update_required() { return uiText`요기를 최신 버전으로 업데이트한 뒤 다시 열어 주세요.`; },
    get store_unavailable() { return uiText`지금은 Pro 구독 판매를 준비 중이에요.`; },
    get network() { return uiText`요기 서버에 연결할 수 없어요. 네트워크를 확인하고 다시 시도해 주세요.`; },
    get invalid() { return uiText`요기 서버의 요청 또는 응답 형식을 확인할 수 없어요.`; },
    get target_mismatch() { return uiText`답변의 대상이 현재 화면과 일치하지 않아요.`; },
    get unverified() { return uiText`현재 화면에서 결과를 확인하지 못했어요.`; },
    get image_unsupported() { return uiText`현재 연결에서는 이미지를 읽을 수 없어요. 텍스트 파일로 첨부해 주세요.`; },
  });
  const problem = code => Object.assign(new Error(errors[code]), {code});
  const quotaMessages = Object.freeze({
    get free_daily() { return uiText`오늘의 무료 사용량을 다 썼어요.`; },
    get free_exhausted() { return uiText`남은 사용량 0% · 이번 달 무료 사용량을 다 썼어요.`; },
    get pro_budget_exhausted() { return uiText`남은 사용량 0% · 이번 회차의 Pro 사용량을 다 썼어요.`; },
    get pro_tasks_exhausted() { return this.pro_budget_exhausted; },
    get no_allowance() { return uiText`남은 사용량 0% · 이번 이용 기간에 쓸 수 있는 Pro 사용량이 없어요.`; },
    get insufficient_budget() { return errors.monthly_limit; },
  });
  const config = globalThis.YogiAccountConfig || {};
  let lifetime = new AbortController();
  let writes = Promise.resolve(), refreshJob = null, signInJob = null;

  function origin() {
    try {
      const u = new URL(config.supabaseUrl);
      const key = config.publishableKey;
      if (typeof key !== 'string' || u.protocol !== 'https:' || u.username || u.password || u.port ||
          u.pathname !== '/' || u.search || u.hash) return '';
      if (/^sb_publishable_[\w-]{12,}$/.test(key)) return u.origin;
      const parts = key.split('.');
      if (parts.length === 3 && parts.every(p => /^[\w-]+$/.test(p)) &&
          JSON.parse(atob(parts[1].replace(/-/g,'+').replace(/_/g,'/'))).role === 'anon') return u.origin;
    } catch { /* An unconfigured build can still open its settings. */ }
    return '';
  }
  const service = origin();
  function queue(fn) {
    const task = writes.then(async () => { await restricted; return fn(); });
    writes = task.catch(() => {});
    return task;
  }
  function check(owner) {
    if (owner !== lifetime || owner.signal.aborted) throw problem('stale');
  }
  function invalidate() {
    lifetime.abort(problem('stale'));
    lifetime = new AbortController();
    refreshJob = null;
    signInJob = null;
    return lifetime;
  }
  async function read() {
    if (!service) return null;
    await restricted;
    await writes;
    const row = (await chrome.storage.local.get(slot))[slot];
    return row?.service === service && uuid.test(row.userId) && uuid.test(row.loginKey) &&
      typeof row.accessToken === 'string' && typeof row.refreshToken === 'string' &&
      Number.isFinite(row.expiresAt) ? row : null;
  }
  function tokenRecord(data, loginKey) {
    const {user,access_token:accessToken,refresh_token:refreshToken,expires_in:seconds} = data || {};
    if (!uuid.test(user?.id) || typeof accessToken !== 'string' || !accessToken ||
        typeof refreshToken !== 'string' || !refreshToken || !Number.isFinite(seconds) || seconds <= 0)
      throw problem('invalid');
    return {service,loginKey,userId:user.id,accessToken,refreshToken,expiresAt:Date.now()+seconds*1000};
  }
  async function save(row, owner) {
    return queue(async () => {
      check(owner);
      await chrome.storage.local.set({[slot]:row});
      check(owner);
      return row;
    });
  }
  async function send(path, body, {token,signal,owner,timeout=20000} = {}) {
    const signals = [AbortSignal.timeout(timeout),owner?.signal,signal].filter(Boolean);
    const combined = AbortSignal.any(signals);
    const headers = {apikey:config.publishableKey,'Content-Type':'application/json'};
    if (token) headers.Authorization = 'Bearer '+token;
    let response, data;
    try {
      response = await fetch(service+path, {method:'POST',headers,body:JSON.stringify(body),signal:combined,
        credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer'});
      if (response.status !== 204) data = await response.json().catch(() => null);
    } catch {
      if (owner) check(owner);
      signal?.throwIfAborted();
      throw problem('network');
    }
    if (owner) check(owner);
    signal?.throwIfAborted();
    return {response,data};
  }
  async function dropIfCurrent(row, owner) {
    if (lifetime !== owner) return;
    const present = await read();
    if (lifetime === owner && present?.loginKey === row.loginKey && present.refreshToken === row.refreshToken) {
      invalidate();
      await queue(() => chrome.storage.local.remove(slot));
    }
  }
  async function refresh(row, owner) {
    check(owner);
    if (refreshJob?.loginKey === row.loginKey) return refreshJob.promise;
    const promise = (async () => {
      const current = await read();
      check(owner);
      if (current?.loginKey !== row.loginKey || current.userId !== row.userId) throw problem('stale');
      if (current.accessToken !== row.accessToken || current.refreshToken !== row.refreshToken) return current;
      const {response,data} = await send('/auth/v1/token?grant_type=refresh_token',
        {refresh_token:row.refreshToken},{owner});
      if (!response.ok) {
        if ([400,401,403].includes(response.status)) {
          await dropIfCurrent(row,owner);
          throw problem('login');
        }
        throw problem(response.status === 429 ? 'auth_busy' : 'network');
      }
      const next = tokenRecord(data,row.loginKey);
      if (next.userId !== row.userId) {
        await dropIfCurrent(row,owner);
        throw problem('login');
      }
      return save(next,owner);
    })();
    refreshJob = {loginKey:row.loginKey,promise};
    try { return await promise; }
    finally { if (refreshJob?.promise === promise) refreshJob = null; }
  }
  function apiError(response, data) {
    const code = data?.code;
    if (code==='monthly_limit' && typeof data.quotaState==='string' && Object.hasOwn(quotaMessages,data.quotaState))
      return Object.assign(new Error(quotaMessages[data.quotaState]),{code});
    if (typeof code === 'string' && Object.hasOwn(errors,code)) return problem(code);
    if (response.status === 401) return problem('login');
    // Older servers returned "limit" for several temporary failures. Only the
    // explicit monthly_limit response above identifies a plan allowance.
    if (code === 'limit' || response.status === 429) return problem('service_busy');
    return problem(response.status >= 500 ? 'network' : 'invalid');
  }
  async function authenticatedPost(path, body, {signal, timeout, expectedUserId} = {}) {
    if (!service) throw problem('setup');
    const owner = lifetime;
    let row = await read();
    check(owner);
    if (!row) throw problem('login');
    if (expectedUserId !== undefined && row.userId !== expectedUserId) throw problem('stale');
    if (row.expiresAt-Date.now() < 60000) row = await refresh(row,owner);
    const call = () => {
      check(owner);
      if (expectedUserId !== undefined && row.userId !== expectedUserId) throw problem('stale');
      return send(path,body,{token:row.accessToken,owner,signal,timeout});
    };
    let result = await call();
    if (result.response.status === 401) {
      row = await refresh(row,owner);
      result = await call();
    }
    if (!result.response.ok) {
      if (result.response.status === 401 || (result.response.status === 403 && result.data?.code === 'login'))
        await dropIfCurrent(row,owner);
      throw apiError(result.response,result.data);
    }
    if (expectedUserId !== undefined) {
      const active = await read();
      if (active?.loginKey !== row.loginKey || active.userId !== expectedUserId) throw problem('stale');
    }
    check(owner);
    return result.data;
  }
  function rpc(action, fields, signal) {
    const endpoint=fields?.payload?.phase || fields?.computer?.verifyOnly ? 'yogi-assess' : 'yogi-api';
    return authenticatedPost('/functions/v1/'+endpoint, {...fields,action}, {signal,timeout:action === 'step' ? 90000 : 20000});
  }

  // The worker shares only saved conversation fields. Page captures, observation
  // IDs, account bindings and any additional fields must stay outside this RPC.
  const historyId = value => typeof value === 'string' && uuid.test(value);
  // PostgreSQL jsonb cannot store NUL or lone UTF-16 surrogates. A draft
  // trimmed at its length limit can split the final emoji.
  const historyText = text => text.replace(/[\u0000\uD800-\uDFFF]/gu,'\uFFFD');
  function historyRows(rows) {
    if (!Array.isArray(rows) || rows.length > 30) throw problem('invalid');
    return rows.map(row => {
      if (!historyId(row?.id) || !historyId(row.threadId ?? row.id) || !Number.isSafeInteger(row.at) || row.at < 0 ||
          typeof row.question !== 'string' || !row.question.trim() || (row.outcome != null && typeof row.outcome !== 'string') ||
          !Array.isArray(row.replies ?? []) || (row.replies?.length ?? 0) > 32) throw problem('invalid');
      const replies = (row.replies ?? []).map(reply => {
        if (!historyId(reply?.id) || typeof reply.guide !== 'string' || typeof reply.reason !== 'string' ||
            (reply.draft != null && typeof reply.draft !== 'string')) throw problem('invalid');
        return {id:reply.id,guide:historyText(reply.guide),reason:historyText(reply.reason),draft:historyText(reply.draft ?? ''),
          ...(reply.action === 'blocked' ? {action:'blocked'} : {})};
      });
      return {id:row.id,threadId:row.threadId ?? row.id,at:row.at,question:historyText(row.question),replies,outcome:historyText(row.outcome ?? '')};
    });
  }
  async function syncHistory(expectedUserId, {items=[],deletedRunIds=[],deletedThreadIds=[]} = {}) {
    if (!historyId(expectedUserId)) throw problem('login');
    if (![deletedRunIds,deletedThreadIds].every(ids => Array.isArray(ids) && ids.every(historyId)))
      throw problem('invalid');
    const body = {p_items:historyRows(items), p_deleted_runs:deletedRunIds, p_deleted_threads:deletedThreadIds};
    const result = await authenticatedPost('/rest/v1/rpc/yogi_sync_history',body,{expectedUserId,timeout:7000});
    return {items:historyRows(result?.items)};
  }
  async function status({signal} = {}) {
    if (!service) return {state:'setup'};
    const owner = lifetime;
    try {
      const data = await rpc('status',{},signal);
      if (data?.monthlyQuota!==true || data.includedAI!==true) throw problem('setup');
      const {plan,usage,defaultModel,modelRevisionKey,offer,annualOffer,proUntil,billingIntervalMonths}=data;
      const unitSupported=unit=>unit==='tasks' || unit==='krw';
      if (!['free','pro','max'].includes(plan) || typeof defaultModel!=='string' ||
          (modelRevisionKey!==undefined && (typeof modelRevisionKey!=='string' ||
            (defaultModel ? !/^[a-f0-9]{64}$/.test(modelRevisionKey) : modelRevisionKey!==''))) ||
          ((plan!=='free' || proUntil!=null) && !Number.isFinite(Date.parse(proUntil))) ||
          !usage || !Number.isSafeInteger(usage.used) || usage.used<0 ||
          !Number.isSafeInteger(usage.limit) || usage.limit<0 ||
          !unitSupported(usage.unit) || (plan==='free' && ((data.usagePeriod==='day' ? usage.limit<=0 : usage.limit!==10) || usage.unit!=='tasks')) ||
          !Number.isFinite(Date.parse(usage.resetsAt)))
        throw problem('invalid');
      function offered(quote,months) {
        return quote?.currency==='KRW' && quote.intervalMonths===months &&
          Number.isSafeInteger(quote.amount) && quote.amount>0 && quote.amount<=2147483647 &&
          Number.isSafeInteger(quote.allowance?.limit) && quote.allowance.limit>0 && unitSupported(quote.allowance.unit);
      }
      const forSale=offered(offer,1);
      const yearly=offered(annualOffer,12) && annualOffer.allowanceIntervalMonths===1 && annualOffer.allowance.unit==='krw';
      const positive = n=>Number.isSafeInteger(n) && n>0 && n<=2147483647;
      const sales=Array.isArray(data.sales) && data.sales.filter(s=>['pro','max'].includes(s?.tier) && [1,12].includes(s.months) &&
        positive(s.amount) && positive(s.monthlyBudget) && s.monthlyBudget<=s.amount)
        .map(({tier,months,amount,monthlyBudget})=>({tier,months,amount,monthlyBudget}));
      const trials=Array.isArray(data.trials) && data.trials.filter(t=>['pro','max'].includes(t?.tier) && positive(t.days) && positive(t.tasks))
        .map(({tier,days,tasks})=>({tier,days,tasks}));
      return {state:plan,...(sales && trials ? {sales,trials,trial:data.trial===true} : {}),
        ...(data.usagePeriod==='day' ? {usagePeriod:'day'} : {}),proEndsAt:proUntil ?? null,defaultModel,
        billingIntervalMonths:plan!=='free' && [1,12].includes(billingIntervalMonths) ? billingIntervalMonths : null,
        annualOffer:yearly ? {priceKrw:annualOffer.amount,monthlyBudgetKrw:annualOffer.allowance.limit} : null,
        ...(modelRevisionKey!==undefined ? {modelRevisionKey} : {}),
        usage:{used:usage.used,limit:usage.limit,unit:usage.unit,resetsAt:usage.resetsAt},
        monthlyPriceKrw:forSale ? offer.amount : null,
        proAllowance:forSale ? {limit:offer.allowance.limit,unit:offer.allowance.unit} : null};
    } catch (err) {
      if (err.code === 'login') return {state:'signed_out'};
      check(owner);
      signal?.throwIfAborted();
      if (['setup','network','auth_busy','service_busy','invalid'].includes(err.code)) {
        const row = await read();
        check(owner);
        if (row) return {state:'unavailable',issue:err.code};
      }
      throw err;
    }
  }
  const base64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  async function authorize(owner, connection) {
    const callback = chrome.identity.getRedirectURL('supabase');
    const verifier = base64url(crypto.getRandomValues(new Uint8Array(48)));
    const challenge = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier))));
    const url = new URL('/auth/v1/authorize',service);
    url.search = new URLSearchParams({provider:'google',redirect_to:callback,code_challenge:challenge,
      code_challenge_method:'s256',prompt:'select_account'});
    if (connection) url.searchParams.set('scopes',connection.scope);
    let redirect;
    try {
      check(owner);
      redirect = await chrome.identity.launchWebAuthFlow({url:url.href,interactive:true});
    } catch (e) {
      check(owner);
      throw problem(/cancel|closed|did not approve/i.test(e?.message || '') ? 'cancelled' : 'login');
    }
    check(owner);
    if (!redirect) throw problem('cancelled');
    const end = new URL(redirect), expected = new URL(callback);
    const code = end.searchParams.get('code');
    if (end.origin !== expected.origin || end.pathname !== expected.pathname || end.username || end.password ||
        end.hash || end.searchParams.has('error') || end.searchParams.getAll('code').length !== 1 || !code || code.length > 2048)
      throw problem('login');
    const {response,data} = await send('/auth/v1/token?grant_type=pkce',{auth_code:code,code_verifier:verifier},{owner});
    if (response.status === 429) throw problem('auth_busy');
    if (!response.ok) throw problem(response.status >= 500 ? 'network' : 'login');
    if (connection) {
      if (data?.user?.id!==connection.userId || !data.provider_token || typeof data.provider_token!=='string' ||
          (await read())?.loginKey!==connection.session) throw problem('stale');
      return data.provider_token;
    }
    await save(tokenRecord(data,crypto.randomUUID()),owner);
    return status();
  }
  function signIn() {
    if (!service) return Promise.reject(problem('setup'));
    if (signInJob) return signInJob;
    const owner = lifetime;
    const promise = (async () => {
      const current = await read();
      check(owner);
      if (current) return status();
      return authorize(owner);
    })();
    signInJob = promise;
    return promise.finally(() => { if (signInJob === promise) signInJob = null; });
  }
  async function signOut() {
    invalidate();
    const saved = await queue(async () => {
      const row = (await chrome.storage.local.get(slot))[slot];
      await chrome.storage.local.remove(slot);
      return row;
    });
    if (service && saved?.service === service && saved.accessToken) {
      // Revoke only this device's refresh session. Offline logout still clears it locally.
      await send('/auth/v1/logout?scope=local',{}, {token:saved.accessToken,timeout:4000}).catch(() => {});
    }
    return {state:service ? 'signed_out' : 'setup'};
  }
  async function checkout(expectedPriceKrw,expectedAllowance,intervalMonths=1) {
    if (![1,12].includes(intervalMonths)) throw problem('invalid');
    const {url,intervalMonths:confirmed} = await rpc('checkout',{monthlyQuota:true,includedAI:true,expectedPriceKrw,
      expectedAllowance,...(intervalMonths===12 ? {intervalMonths} : {})}) || {};
    if ((confirmed ?? 1)!==intervalMonths) throw problem('price_changed');
    let dest;
    try { dest = new URL(url); } catch { throw problem('invalid'); }
    if (dest.protocol !== 'https:' || dest.username || dest.password || dest.port ||
        !(dest.hostname === 'groble.im' || dest.hostname.endsWith('.groble.im'))) throw problem('invalid');
    return {url:dest.href};
  }
  function decisionReceipt(data) {
    if (!data) throw problem('decision_unavailable');
    const {engine,model,selected,goalProbability,progressProbability,requestId}=data;
    if (engine!=='decisions' || model!=='gpt-6-luna' || typeof selected!=='string' || !/^[a-z0-9_]{1,160}$/u.test(selected) ||
        ![goalProbability,progressProbability].every(p=>Number.isFinite(p) && p>=0 && p<=1) ||
        requestId!==undefined && (typeof requestId!=='string' || !/^[A-Za-z0-9_.:-]{1,128}$/u.test(requestId))) throw problem('decision_invalid');
    return {engine,model,selected,goalProbability,progressProbability,...(requestId ? {requestId} : {})};
  }
  async function model(payload,{signal,image,taskId,taskGoal,requireDecisions=false} = {}) {
    const data = await rpc('step',{monthlyQuota:true,includedAI:true,taskId,taskGoal,payload,
      ...(image ? {image} : {}),...(requireDecisions ? {decisionRequired:true} : {})},signal);
    if (typeof data?.model !== 'string' || !data.model.trim() || typeof data.usedImage !== 'boolean' ||
        !data.answer) throw problem('invalid');
    const reply=YogiAgentModel.parse(JSON.stringify(data.answer),payload);
    if (requireDecisions) {
      reply.decision=decisionReceipt(data.decision);
      if (reply.action==='scroll') {
        if (![0.35,1,2].includes(data.decision.scrollPages)) throw problem('decision_invalid');
        reply.scrollPages=data.decision.scrollPages;
      } else if (data.decision.scrollPages!==undefined) throw problem('decision_invalid');
    }
    return {reply,model:data.model,usedImage:data.usedImage};
  }
  async function computer(payload,{signal,image,ticket,taskId,verifyOnly=false,surfaces}) {
    const data=await rpc('step',{monthlyQuota:true,includedAI:true,taskId,taskGoal:payload.goal,payload,image,
      ...(!verifyOnly ? {decisionRequired:true} : {}),
      computer:{...(ticket ? {ticket} : {}),...(verifyOnly ? {verifyOnly:true} : {surfaces})}},signal);
    const result=data?.computer;
    if(data?.usedImage!==true || !result || !['actions','done','blocked','handoff'].includes(result.status) ||
      (result.status==='actions' ? !Array.isArray(result.actions) || !result.actions.length || typeof result.ticket!=='string'
                                : typeof result.message!=='string')) throw problem('invalid');
    if (verifyOnly) return result;
    const decision=decisionReceipt(data.decision);
    if (result.status==='actions') {
      const [gesture]=result.actions;
      if (result.actions.length!==1 || !gesture) throw problem('decision_invalid');
      if (gesture.type==='wait') {
        if (decision.selected!=='wait_for_update' || result.targetId!==undefined) throw problem('decision_invalid');
      } else {
        const position=/^gesture_[1-8]_target_([1-9]\d{0,2})$/u.exec(decision.selected);
        const target=position && surfaces?.[Number(position[1])-1];
        const points=gesture.type==='drag' ? gesture.path : [gesture];
        if (!['click','drag','move'].includes(gesture.type) || !target || target.id!==result.targetId ||
            !Array.isArray(points) || !points.length || (gesture.type==='drag' && (points.length<2 || points.length>256 || target.kind==='button')) ||
            !points.every(p=>p && Number.isInteger(p.x) && Number.isInteger(p.y) &&
              p.x>=target.box[0] && p.y>=target.box[1] && p.x<target.box[2] && p.y<target.box[3])) throw problem('decision_invalid');
      }
    }
    return {...result,decision};
  }
  async function planAction(action,offer,owner) {
    const data=await authenticatedPost('/functions/v1/yogi-api',{action,...offer},{expectedUserId:owner});
    if (action==='agentTrial') {
      if (data?.started!==true) throw problem('invalid');
      return;
    }
    const {tier,months,amount,monthlyBudget}=offer;
    if (!data || data.tier!==tier || data.months!==months || data.amount!==amount || data.monthlyBudget!==monthlyBudget)
      throw problem('price_changed');
    const url=new URL(data.url);
    if (url.protocol!=='https:' || url.port || url.username || url.password || url.hash ||
        !/^(?:[a-z0-9-]+\.)*groble\.im$/.test(url.hostname)) throw problem('invalid');
    return url.href;
  }
  const connectGoogle = connection => authorize(lifetime,connection);
  const accountKey = async () => (await read())?.loginKey || '';
  const userId = async () => (await read())?.userId || '';
  return Object.freeze({signIn,signOut,status,checkout,model,computer,accountKey,userId,syncHistory,planAction,connectGoogle});
})();
