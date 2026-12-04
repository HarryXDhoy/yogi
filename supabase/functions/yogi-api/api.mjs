import '../_shared/agent-model.js';
import {generateSpeech} from './speech.mjs';
import {decisionConfig, checkDecisionInput, reserveDecision, selectDecision} from './decisions.mjs';
import {planCatalog, publicSale} from './plan-catalog.mjs';
import {finalText} from './responses.mjs';
import {computerInput,computerResult} from './computer.mjs';
import {actualCost, costReady, countedSol, reserveCost, PRO_MODEL, MAX_COMPLETION_TOKENS} from './cost.mjs';
import {createSupabase, problem} from '../_shared/supabase.mjs';

const protocol = globalThis.YogiAgentModel;
const publicModelName = '요기 AI';
const monthlyPriceKrw = 4900;
const annualPriceKrw = 53900;
const monthlyBudgetKrw = 4500;
const extensionOrigin = 'chrome-extension://pkdhonmhnimkehmfdklgkgjieaeiiolc';
const invalid = () => problem(400, 'invalid', '요기에서 현재 화면을 다시 확인해 주세요.');
const setup = () => problem(503, 'setup', '운영자가 요기 서버의 모델 또는 결제 설정을 확인해야 해요.');
const missingModel = (plan) => problem(503, 'setup', plan==='pro'
  ? '요기 Pro 모델을 준비 중이에요. 잠시 뒤 다시 이용해 주세요.'
  : '요기 무료 모델을 준비 중이에요. 잠시 뒤 다시 이용해 주세요.');

const tooLarge = () => problem(413, 'invalid', '한 번에 처리할 수 있는 데이터 크기를 초과했어요.');

// Enforce byte limits on chunked requests as well as requests with Content-Length.
async function limitedText(message, limit) {
  if (Number(message.headers.get('content-length')) > limit) throw tooLarge();
  const reader = message.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder('utf-8', {fatal:true});
  let length = 0, text = '';
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > limit) { await reader.cancel(); throw tooLarge(); }
      text += decoder.decode(value, {stream:true});
    }
    return text + decoder.decode();
  } finally { reader.releaseLock(); }
}

function checkedImage(image) {
  if (image === undefined || image === null) return null;
  const prefix = 'data:image/png;base64,';
  if (typeof image !== 'string' || !image.startsWith(prefix)) throw invalid();
  const b64 = image.slice(prefix.length);
  // The extension produces small synthetic diagrams rather than page photographs.
  if (b64.length < 44 || b64.length > 262144 || b64.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) throw invalid();
  const head = atob(b64.slice(0,32));
  if (!head.startsWith('\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR')) throw invalid();
  const data = new DataView(Uint8Array.from(head,c=>c.charCodeAt(0)).buffer);
  const width = data.getUint32(16), height = data.getUint32(20);
  if (!width || !height || width>1024 || height>1024) throw invalid();
  return image;
}

function checkoutConfig(env, intervalMonths) {
  if (!env('GROBLE_WEBHOOK_SECRET')?.trim()) return null;
  const annual = intervalMonths === 12;
  const prefix = annual ? 'GROBLE_ANNUAL_' : 'GROBLE_';
  const rawPrice = env(prefix+'PRICE_KRW')?.trim() || '';
  const amount = Number(rawPrice);
  const productId = env(prefix+'PRODUCT_ID')?.trim();
  let url;
  try { url = new URL(env(prefix+'CHECKOUT_URL')); } catch { return null; }
  if (url.protocol !== 'https:' || !/^(?:[a-z0-9-]+\.)*groble\.im$/.test(url.hostname) ||
      url.port || url.username || url.password || url.hash || !productId || productId.length>200 ||
      !/^[1-9][0-9]*$/.test(rawPrice) || amount!==(annual ? annualPriceKrw : monthlyPriceKrw)) return null;
  if (annual) {
    if (productId===env('GROBLE_PRODUCT_ID')?.trim()) return null;
    const monthlyUrl=URL.canParse(env('GROBLE_CHECKOUT_URL')) ? new URL(env('GROBLE_CHECKOUT_URL')) : null;
    // A tracking parameter or a different ref does not turn a monthly checkout into an annual one.
    if (monthlyUrl && monthlyUrl.origin===url.origin &&
        monthlyUrl.pathname.replace(/\/+$/,'')===url.pathname.replace(/\/+$/,'')) return null;
  }
  return {url,productId,amount};
}

function modelConfig(env, plan) {
  const key = env('YOGI_MODEL_API_KEY')?.trim();
  const vision = env('YOGI_MODEL_VISION') ?? 'true';
  let url;
  try { url = new URL(env('YOGI_MODEL_BASE_URL') || 'https://api.openai.com/v1'); } catch { return null; }
  const official = url.origin==='https://api.openai.com' && ['/v1','/v1/chat/completions'].includes(url.pathname.replace(/\/+$/, ''));
  const model = env(plan==='pro' ? 'YOGI_PRO_MODEL' : 'YOGI_DEFAULT_MODEL')?.trim() ?? (official ? PRO_MODEL : '');
  if (!model || model.length>180 || /[\x00-\x1f\x7f]/.test(model) ||
      !key || !/^[\x21-\x7e]+$/.test(key) || !['true','false'].includes(vision) ||
      url.protocol!=='https:' || url.username || url.password || url.search || url.hash) return null;
  const basePath = url.pathname.replace(/\/+$/, '');
  url.pathname = basePath.endsWith('/chat/completions') ? basePath : basePath + '/chat/completions';
  return {model,key,url,vision:vision==='true'};
}

function integerSetting(raw) {
  const value = Number(raw);
  return /^[1-9]\d*$/.test(raw || '') && Number.isSafeInteger(value) && value <= 2147483647 ? value : 0;
}

function offeredAllowance(env) {
  const tasks = env('YOGI_PRO_MONTHLY_TASKS')?.trim(), budget = env('YOGI_PRO_MONTHLY_BUDGET_KRW')?.trim();
  const amount = integerSetting(env('GROBLE_PRICE_KRW')?.trim());
  if (tasks && budget) return {tasks:0,krw:0};
  if (tasks) return {tasks:integerSetting(tasks),krw:0};
  const won = budget ? integerSetting(budget) : monthlyBudgetKrw;
  return {tasks:0,krw:won <= amount ? won : 0};
}

function validUsage(usage, paid, daily) {
  return Number.isSafeInteger(usage?.used) && usage.used >= 0 && Number.isInteger(usage.limit) &&
    (paid ? ['tasks','krw'].includes(usage.unit) && usage.limit >= 0 && usage.limit <= 2147483647
      : usage.unit==='tasks' && (daily ? usage.limit>0 : usage.limit===10)) &&
    typeof usage.resetsAt === 'string' && Number.isFinite(Date.parse(usage.resetsAt));
}

function paidOffer(env,model,allowance) {
  if (!countedSol(model) || allowance.krw!==monthlyBudgetKrw || !costReady(env,model)) return null;
  if (reserveCost(env,model,1,512)>allowance.krw * 1_000_000) return null;
  return {unit:'krw',limit:monthlyBudgetKrw};
}

function requireMonthlyClient(body) {
  if (body.monthlyQuota !== true || body.includedAI !== true)
    throw problem(409,'update_required','월간 이용량을 확인하려면 요기를 최신 버전으로 업데이트해 주세요.');
}

async function sha256(text) {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
}

function matchesKeys(obj, allowed) {
  return obj && typeof obj==='object' && !Array.isArray(obj) &&
    Object.keys(obj).every(key=>allowed.includes(key));
}

const quotaMessages = {
  free_daily:'오늘의 무료 사용량을 다 썼어요.',
  free_exhausted:'이번 달 무료 요청 10건을 모두 사용했어요.',
  no_allowance:'이번 이용 기간에 사용할 수 있는 Pro 이용량이 없어요.',
  pro_tasks_exhausted:'이번 이용 기간의 Pro 요청을 모두 사용했어요.',
  pro_budget_exhausted:'이번 이용 기간의 Pro AI 예산을 모두 사용했어요.',
  insufficient_budget:'남은 AI 예산으로 이번 단계를 진행하기 어려워요. 추가 요금 없이 멈췄어요.',
};

function monthlyLimit(plan, usage) {
  let quotaState = 'insufficient_budget';
  if (plan==='free' && usage?.unit==='tasks') quotaState = usage.period==='day' ? 'free_daily' : 'free_exhausted';
  else if (usage?.limit===0) quotaState = 'no_allowance';
  else if (usage?.unit==='tasks') quotaState = 'pro_tasks_exhausted';
  else if (usage?.unit==='krw' && usage.used>=usage.limit) quotaState = 'pro_budget_exhausted';
  return Object.assign(problem(429,'monthly_limit',quotaMessages[quotaState]),{quotaState});
}

// Keep image data out of model text, counting requests and generation use the
// same image parts. Files have their own IDs, separate from on-page candidates.
function modelContent(payload,pageImage,responses) {
  const files = payload.attachments || [];
  const observation = {...payload};
  if (files.length) observation.attachments = files.map((file,index) => ({
    id:'file_'+(index+1),name:file.name,kind:file.kind,...(file.kind==='text' ? {text:file.text} : {}),
  }));
  if (responses) observation.responseFormat = 'JSON';
  const description = JSON.stringify(observation);
  if (!responses && !pageImage && !files.some(file=>file.kind==='image')) return description;
  const textPart = text => ({type:responses ? 'input_text' : 'text',text});
  const imagePart = url => responses ? {type:'input_image',image_url:url,detail:'auto'} : {type:'image_url',image_url:{url}};
  const content = [textPart(description)];
  if (pageImage) {
    if (files.length) content.push(textPart('현재 화면의 후보 도식'));
    content.push(imagePart(pageImage));
  }
  files.forEach((file,index) => {
    if (file.kind==='image') content.push(textPart('첨부 file_'+(index+1)),imagePart(file.dataUrl));
  });
  return content;
}
function responsesInput(config,payload,image,computer) {
  if (computer) return {model:config.model, ...computer.request};
  if (!countedSol(config)) return null;
  const content = modelContent(payload, config.vision && image, true);
  return {model:config.model,instructions:protocol.instructionsFor(payload),
    input:[{role:'user',content}],text:{format:{type:'json_object'}}};
}

function backoff(res, attempt) {
  const ms = res.headers.get('retry-after-ms');
  const after = res.headers.get('retry-after');
  if (ms && /^\d+(?:\.\d+)?$/.test(ms)) return Number(ms);
  if (after && /^\d+(?:\.\d+)?$/.test(after)) return Number(after)*1000;
  const date = after && Date.parse(after);
  if (Number.isFinite(date)) return Math.max(0,date-Date.now());
  return 450 * (attempt+1) + Math.floor(Math.random()*180);
}

function waitForProvider(ms,signal) {
  signal.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const stop=()=>{ clearTimeout(timer); reject(signal.reason); };
    const timer=setTimeout(()=>{ signal.removeEventListener('abort',stop); resolve(); },ms);
    signal.addEventListener('abort',stop,{once:true});
  });
}

function providerBilling(res,detail) {
  const codes=[detail?.error?.code,detail?.error?.type];
  return res.status===402 || codes.some(code=>typeof code==='string' &&
    /^(?:insufficient_quota|billing_(?:not_active|hard_limit_reached|limit_exceeded)|insufficient_credits?|credit_balance_too_low|credits_exhausted)$/i.test(code));
}

async function providerRequest(send, url, body, {config, signal, counting = false, billing, useResponses = false}) {
  const options = {
    method:'POST', redirect:'error', cache:'no-store', signal,
    headers:{authorization:'Bearer '+config.key, 'content-type':'application/json'},
    body:JSON.stringify(body),
  };
  const official=config.url.origin==='https://api.openai.com';
  // Retries share this step's single reservation, body and overall deadline.
  // A network failure could be a lost generation receipt and must never be replayed.
  for (let attempt=0; ; attempt++) {
    if (signal.aborted) {
      await billing?.unused();
      signal.throwIfAborted();
    }
    let res;
    try { res=await send(url,options); }
    catch { throw problem(503,'network','요기 서버와 연결하지 못했어요. 잠시 후 다시 시도해 주세요.'); }
    if (res.ok) return res;
    let detail;
    if (res.headers.get('content-type')?.split(';')[0].trim()==='application/json') {
      try { detail=JSON.parse(await limitedText(res,192*1024)); } catch { /* keep an ambiguous reservation */ }
    }
    const rejected=official && [400,401,402,403,404,429].includes(res.status) &&
      typeof detail?.error?.type==='string' && typeof detail.error.message==='string' &&
      !['id','choices','output','usage','response'].some(key=>Object.hasOwn(detail,key));
    const billingIssue=providerBilling(res,detail);
    const retryableRejection=rejected && [detail.error.code,detail.error.type].some(code=>
      ['rate_limit_exceeded','rate_limit_error','requests','tokens'].includes(code));
    if (!billingIssue && res.status===429 && attempt<2 && (counting || retryableRejection)) {
      const delay=backoff(res,attempt);
      if (delay<=3000) {
        try { await waitForProvider(delay,signal); }
        catch (error) { await billing?.unused(); throw error; }
        continue;
      }
    }
    if (billing && detail?.model===config.model && detail.usage)
      await billing.usage(providerUsage(detail,useResponses));
    else if (billing && rejected) await billing.unused();
    // A 5xx without usage or output is returned by policy: the operator bears any cost.
    else if (billing && res.status>=500 && !detail?.usage && !detail?.choices?.length && !detail?.output?.length)
      await billing.unused();
    if (billingIssue) throw problem(503,'provider_billing','요기의 모델 공급 계정에서 결제 설정을 확인해야 해요.');
    if (res.status===429) throw problem(503,'provider_busy','AI 모델 서버가 잠시 혼잡해요. 잠시 후 다시 시도해 주세요.');
    return res;
  }
}

async function countedRequest(send,config,payload,image,signal,env,available,computer) {
  const input = responsesInput(config,payload,image,computer);
  const minimumOutput = 512;
  if (reserveCost(env,config,1,minimumOutput)>available) throw monthlyLimit();
  const address = new URL('/v1/responses/input_tokens',config.url);
  const res = await providerRequest(send, address, input, {
    config, counting:true, signal:AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
  });
  if ([401,403,404].includes(res.status)) throw setup();
  if (!res.ok) throw problem(502,'network','이번 단계의 AI 사용량을 확인하지 못했어요.');
  const receipt = JSON.parse(await limitedText(res,8192));
  if (receipt?.object!=='response.input_tokens' || !Number.isSafeInteger(receipt.input_tokens) || receipt.input_tokens<1)
    throw problem(502,'network','이번 단계의 AI 사용량을 확인하지 못했어요.');
  const tokens=receipt.input_tokens;
  const cost = output => reserveCost(env,config,tokens,output);
  if (cost(minimumOutput)>available) throw monthlyLimit();
  let lo=minimumOutput, hi=MAX_COMPLETION_TOKENS;
  while (lo<hi) {
    const mid=Math.ceil((lo+hi)/2);
    if (cost(mid)<=available) lo=mid;
    else hi=mid-1;
  }
  return {hold:cost(lo),input,maxOutput:lo};
}

function providerUsage(reply,useResponses) {
  if (!useResponses || !reply?.usage) return reply?.usage;
  const usage = reply.usage;
  return {prompt_tokens:usage.input_tokens,prompt_tokens_details:usage.input_tokens_details,
    completion_tokens:usage.output_tokens,total_tokens:usage.total_tokens};
}

async function modelStep(send, config, payload, image, signal,billing,counted,computer) {
  const official = config.url.origin === 'https://api.openai.com';
  const picture = image && config.vision;
  const input = counted?.input ?? responsesInput(config,payload,image,computer);
  // Both plans use the same Sol endpoint. Only KRW-based entitlements count
  // tokens first and lower max_output_tokens to fit the remaining balance.
  const body = input ? {...input,max_output_tokens:counted?.maxOutput ?? MAX_COMPLETION_TOKENS,
    service_tier:'default',...(computer ? {include:['reasoning.encrypted_content']} : {prompt_cache_options:{mode:'explicit'}}),store:false,stream:false} : {
    model:config.model, stream:false, response_format:{type:'json_object'},
    ...(official ? {store:false, max_completion_tokens:MAX_COMPLETION_TOKENS} : {max_tokens:MAX_COMPLETION_TOKENS}),
    messages:[
      {role:'system',content:protocol.instructionsFor(payload)},
      {role:'user',content:modelContent(payload,picture,false)},
    ],
  };
  const upstreamSignal = AbortSignal.any([signal,AbortSignal.timeout(60_000)]);
  const url = input ? new URL('/v1/responses',config.url) : config.url;
  const res = await providerRequest(send, url, body, {config, billing, signal:upstreamSignal, useResponses:Boolean(input)});
  if ([400,401,403,404].includes(res.status)) throw setup();
  if (!res.ok) throw problem(502,'network','요기 모델에 연결하지 못했어요.');
  // A dropped body or timed-out stream is a connection failure. Only a
  // complete but invalid response should trigger the planner's re-observation.
  let raw;
  try { raw = await limitedText(res, 192*1024); }
  catch (error) {
    if (error.status === 413) throw problem(502,'invalid','요기 모델 응답의 크기가 너무 커요.');
    throw problem(502,'network','요기 모델 응답을 받는 중 연결이 끊겼어요.');
  }
  let reply, answer;
  try { reply=JSON.parse(raw); }
  catch { throw problem(502,'invalid','모델 응답 형식을 확인할 수 없어요.'); }
  // A billed response can still be invalid for the planner. Keep settlement
  // separate so that a bookkeeping error cannot trigger a new model attempt.
  if (billing && reply?.model===config.model) await billing.usage(providerUsage(reply,Boolean(input)));
  if (computer) return {computer:await computerResult(reply,computer),model:publicModelName,usedImage:true};
  try {
    const output = input ? finalText(reply) : reply?.choices?.[0]?.message?.content;
    answer = protocol.parse(output,payload);
  } catch (error) {
    const code = ['target_mismatch','unverified'].includes(error.code) ? error.code : 'invalid';
    throw problem(502,code,'현재 화면에 맞는 모델 응답을 확인하지 못했어요.');
  }
  return {answer,model:publicModelName,usedImage:!!picture};
}

function catalog(env, premium, limits) {
  const allowance = paidOffer(env,premium,limits);
  const legacy = [];
  for (const months of [1,12]) {
    const sale = allowance && checkoutConfig(env,months);
    if (sale) legacy.push({...sale,tier:'pro',months,monthlyBudget:allowance.limit});
  }
  const ready=countedSol(premium) && costReady(env,premium);
  const offers=planCatalog(env,legacy,ready);
  if (ready) {
    const minimum=reserveCost(env,premium,1,512);
    offers.sales=offers.sales.filter(s=>s.monthlyBudget*1_000_000>=minimum);
  }
  return offers;
}

export function createHandler(env, send = fetch, assessmentOnly = false, connectSpeech) {
  const db = createSupabase(env,send);
  const allowedOrigins = new Set([extensionOrigin]);
  const storeId = env('YOGI_WEBSTORE_EXTENSION_ID')?.trim();
  if (/^[a-p]{32}$/.test(storeId || '')) allowedOrigins.add('chrome-extension://'+storeId);
  return async function handle(request) {
    const origin = request.headers.get('origin');
    const headers = {'content-type':'application/json; charset=utf-8','cache-control':'no-store',vary:'Origin'};
    const json = (value,status=200) => Response.json(value,{status,headers});
    if (origin && !allowedOrigins.has(origin))
      return json({code:'forbidden',message:'요기 확장에서 이용해 주세요.'},403);
    if (origin) headers['access-control-allow-origin'] = origin;
    if (request.method==='OPTIONS') return new Response(null,{status:204,headers:{...headers,
      'access-control-allow-methods':'POST, OPTIONS',
      'access-control-allow-headers':'authorization, apikey, content-type'}});
    if (request.method!=='POST') return json({code:'invalid',message:'POST 요청이 필요해요.'},405);
    try {
      const userId = await db.googleUser(request.headers.get('authorization'));
      let body;
      const raw = await limitedText(request,1536*1024);
      const large = raw.length > 96*1024 && new TextEncoder().encode(raw).byteLength > 384*1024;
      try { body = JSON.parse(raw); } catch { throw large ? tooLarge() : invalid(); }
      if (large && !(body?.action==='step' && Array.isArray(body.payload?.attachments) && body.payload.attachments.length)) throw tooLarge();
      if (assessmentOnly && (body?.action!=='step' || !(body.payload?.phase || body.computer?.verifyOnly===true))) throw invalid();
      switch (body?.action) {
        case 'speech':
          return json(await generateSpeech({env,db,userId,body,signal:request.signal,connect:connectSpeech}));
        case 'status': {
          if (!matchesKeys(body,['action'])) throw invalid();
          const limits = offeredAllowance(env);
          const access = await db.rpc('yogi_monthly_access',{p_user_id:userId,p_pro_limit:limits.tasks,p_pro_budget_krw:limits.krw});
          const paid = access?.plan==='pro';
          if ((!paid && access?.plan!=='free') || !validUsage(access.usage,paid,access.usagePeriod==='day') ||
              (paid && !Number.isFinite(Date.parse(access.proUntil)))) throw problem(503,'network','요기 이용량을 확인하지 못했어요.');
          const premium = modelConfig(env,'pro');
          const ready = premium && (access.usage.unit==='tasks' || costReady(env,premium));
          const model = paid ? (access.usage.limit > 0 && ready && premium) : modelConfig(env,'free');
          const allowance = paidOffer(env,premium,limits), sale = allowance && checkoutConfig(env,1);
          const offer = sale ? {amount:sale.amount,currency:'KRW',intervalMonths:1,allowance} : null;
          // An older database can serve monthly customers during deployment, but cannot deliver an annual order.
          const annual = allowance && Object.hasOwn(access,'billingMonths') && checkoutConfig(env,12);
          const annualOffer = annual ? {amount:annual.amount,currency:'KRW',intervalMonths:12,allowanceIntervalMonths:1,allowance} : null;
          const {used,limit,unit,resetsAt} = access.usage;
          // Older clients display defaultModel verbatim. Expose availability and
          // changes to the configured model without including its name in the UI.
          const modelRevisionKey = model ? await sha256('yogi-model/'+model.model) : '';
          const modern=access.tier===access.plan || (access.plan==='pro' && access.tier==='max');
          const offers=modern && catalog(env,premium,limits);
          return json({plan:modern ? access.tier : access.plan,...(modern ? {
            sales:offers.sales.map(publicSale),trials:access.trialEligible ? offers.trials : [],
            trial:access.trial===true,usagePeriod:access.usagePeriod || null} : {}),proUntil:paid ? access.proUntil : null,usage:{used,limit,unit,resetsAt},
            defaultModel:model ? publicModelName : '',modelRevisionKey,includedAI:true,monthlyQuota:true,offer,annualOffer,
            billingIntervalMonths:paid ? access.billingMonths ?? 1 : null});
        }
        case 'agentTrial':
        case 'agentCheckout': {
          const trial=body.action==='agentTrial';
          if (!matchesKeys(body,trial ? ['action','tier','days','tasks'] : ['action','tier','months','amount','monthlyBudget'])) throw invalid();
          const offers=catalog(env,modelConfig(env,'pro'),offeredAllowance(env));
          if (trial) {
            const offer=offers.trials.find(x=>x.tier===body.tier && x.days===body.days && x.tasks===body.tasks);
            if (!offer) throw problem(409,'price_changed','체험 조건을 다시 확인해 주세요.');
            if (await db.rpc('yogi_start_agent_trial',{p_user_id:userId,p_tier:offer.tier,p_days:offer.days,p_tasks:offer.tasks})!==true)
              throw problem(409,'trial_used','이 계정은 체험을 이미 이용했어요.');
            return json({started:true});
          }
          const sale=offers.sales.find(x=>x.tier===body.tier && x.months===body.months &&
            x.amount===body.amount && x.monthlyBudget===body.monthlyBudget);
          if (!sale) throw problem(409,'price_changed','새 구독 조건을 확인해 주세요.');
          const quote=await db.rpc('yogi_agent_checkout',{p_user_id:userId,p_tier:sale.tier,p_product_id:sale.productId,
            p_amount:sale.amount,p_budget:sale.monthlyBudget,p_months:sale.months});
          if (quote?.error==='already_pro') throw problem(409,'already_pro','현재 유료 구독을 이용하고 있어요.');
          if (!/^[a-zA-Z0-9_-]{16,128}$/.test(quote?.ref || '')) throw setup();
          sale.url.searchParams.set('ref',quote.ref);
          return json({url:sale.url.href,...publicSale(sale)});
        }
        case 'checkout': {
          if (!matchesKeys(body,['action','expectedPriceKrw','expectedAllowance','includedAI','monthlyQuota','intervalMonths'])) throw invalid();
          requireMonthlyClient(body);
          const intervalMonths = body.intervalMonths===undefined ? 1 : body.intervalMonths;
          if (intervalMonths!==1 && intervalMonths!==12) throw invalid();
          const sale = checkoutConfig(env,intervalMonths);
          if (!sale) throw problem(503,'store_unavailable','지금은 Pro 구독 판매를 준비 중이에요.');
          const limits = offeredAllowance(env), allowance = paidOffer(env,modelConfig(env,'pro'),limits);
          if (!allowance) throw problem(503,'store_unavailable','지금은 Pro 구독 판매를 준비 중이에요.');
          const {url,productId,amount} = sale;
          if (body.expectedPriceKrw !== amount || body.expectedAllowance?.unit !== allowance.unit ||
              body.expectedAllowance?.limit !== allowance.limit)
            throw problem(409,'price_changed','Pro 구독료와 포함된 이용량을 확인하고 다시 눌러 주세요.');
          const checkout = await db.rpc('yogi_monthly_checkout',{p_user_id:userId,p_product_id:productId,p_amount:amount,
            p_pro_limit:limits.tasks,p_pro_budget_krw:limits.krw,...(intervalMonths===12 ? {p_billing_months:12} : {})});
          if (checkout?.error==='already_pro') throw problem(409,'already_pro','이미 요기 Pro를 이용하고 있어요.');
          if (typeof checkout?.ref!=='string' || !/^[a-zA-Z0-9_-]{16,128}$/.test(checkout.ref)) throw setup();
          url.searchParams.set('ref',checkout.ref);
          return json(intervalMonths===12 ? {url:url.href,intervalMonths} : {url:url.href});
        }
        case 'step': {
          if (!matchesKeys(body,['action','payload','image','includedAI','monthlyQuota','taskId','taskGoal','decisionRequired','computer'])) throw invalid();
          requireMonthlyClient(body);
          let payload;
          try { payload = protocol.checked(body.payload); } catch { throw invalid(); }
          if (typeof body.taskId!=='string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(body.taskId) ||
              body.taskGoal!==payload.goal) throw invalid();
          const image = checkedImage(body.image);
          // Decisions selects the next page action. Intent, verification and computer
          // calls use different reply contracts and must not reserve decision quota.
          if (body.decisionRequired!==undefined && (payload.phase || body.computer!==undefined)) throw invalid();
          let computer;
          if (body.computer!==undefined) {
            if (env('YOGI_MODEL_VISION')==='false') throw invalid();
            const context={secret:env('YOGI_MODEL_API_KEY')?.trim(),user:userId,task:body.taskId,goal:payload.goal};
            computer={...context,...await computerInput({...context,part:body.computer,image,payload})};
          }

          // Required automatic loops fail before any generative charge when the
          // operator has not enabled Decisions. Old clients keep the old path.
          const decisions = decisionConfig(env,body.decisionRequired);
          if (decisions) checkDecisionInput(payload);
          // Both plans share this operator setting. Reject before quota reservation.
          if (env('YOGI_MODEL_VISION') === 'false' && payload.attachments?.some(file=>file.kind==='image'))
            throw problem(400,'image_unsupported','현재 연결에서는 이미지를 읽을 수 없어요. 텍스트 파일로 첨부해 주세요.');
          const limits = offeredAllowance(env), free = modelConfig(env,'free'), pro = modelConfig(env,'pro');
          // The ledger chooses the purchased unit under the same lock as the
          // entitlement. A free request cannot grant itself the Pro budget.
          let hold = pro && costReady(env,pro) ? reserveCost(env,pro) : 0;
          const useCounter = hold>0 && countedSol(pro);
          const args={p_user_id:userId,p_task_id:body.taskId,p_observation_id:payload.observationId,
            p_goal_hash:await sha256(payload.goal),p_free_ready:computer ? countedSol(free) : !!free,p_pro_ready:computer ? countedSol(pro) : !!pro,
            p_pro_limit:limits.tasks,p_pro_budget_krw:limits.krw,p_reserve_micro_krw:hold};
          if (useCounter) args.p_minimum_micro_krw = reserveCost(env,pro,1,512);
          const reservation = await db.rpc(useCounter ? 'yogi_begin_counted_step' : 'yogi_reserve_monthly_step',args);
          if (reservation?.allowed!==true) {
            if (reservation?.reason==='unconfigured') throw missingModel(reservation.plan);
            if (reservation?.reason==='duplicate') throw problem(409,'duplicate','이미 처리한 화면이에요. 현재 화면에서 다시 요청해 주세요.');
            if (reservation?.reason==='task_mismatch') throw problem(409,'task_mismatch','새 목표는 새 요청으로 시작해 주세요.');
            if (reservation?.reason==='task_limit') throw problem(429,'task_limit','이 작업의 최대 단계 수에 도달했어요.');
            if (reservation?.reason==='monthly_limit') throw monthlyLimit(reservation.plan,reservation.usage);
            if (reservation?.reason==='limit') throw problem(503,'service_busy','요기 서버에서 잠시 요청을 받기 어려워요. 잠시 후 다시 시도해 주세요.');
            throw problem(503,'network','요기 모델 이용 권한을 확인하지 못했어요.');
          }
          const paidByCost = reservation.plan==='pro' && reservation.usage?.unit==='krw';
          // Both reports are idempotent for the same observation. Keep the original
          // charge if neither acknowledgement arrives. Never repeat model generation.
          const report = async (name, fields = {}) => {
            const args = {p_user_id:userId, p_observation_id:payload.observationId, ...fields};
            try { await db.rpc(name, args); }
            catch { await db.rpc(name, args).catch(()=>{}); }
          };
          const release = () => paidByCost ? undefined : report('yogi_fail_monthly_step');
          const config = reservation.plan==='pro' ? pro : reservation.plan==='free' ? free : null;
          if (!config) { await release(); throw setup(); }
          if (paidByCost && !hold) throw setup();
          const settle = charge => {
            if (Number.isSafeInteger(charge) && charge >= 0 && charge <= hold)
              return report('yogi_settle_monthly_step', {p_actual_micro_krw:charge});
          };
          if (decisions) {
            try { await reserveDecision(db,userId,payload.observationId,request.signal); }
            catch (error) {
              // Neither generation nor token counting has started. Keep the
              // separate Decisions attempt counted, but release the Sol hold.
              if (paidByCost) await settle(0);
              else await release();
              throw error;
            }
          }
          let counted;
          if (paidByCost && useCounter) {
            const available=reservation.reservedMicroKrw;
            if (!Number.isSafeInteger(available) || available<=0 || available>hold) throw setup();
            try {
              counted=await countedRequest(send,config,payload,image,request.signal,env,available,computer);
              const bounded=await db.rpc('yogi_bound_counted_step',{p_user_id:userId,p_observation_id:payload.observationId,
                p_bound_micro_krw:counted.hold});
              if (bounded?.allowed!==true) {
                if (bounded?.reason==='monthly_limit') throw monthlyLimit();
                throw problem(503,'network','이번 단계의 사용량을 확정하지 못했어요. 잠시 뒤 다시 시도해 주세요.');
              }
              hold=counted.hold;
            } catch (error) {
              // No generation request has been dispatched, even if the DB acknowledgement was lost.
              await settle(0);
              throw error;
            }
          }
          const billing = paidByCost ? {unused:()=>settle(0),usage:value=>settle(actualCost(env,config,value))} : null;
          // Distinguish a user's own stop from a failure: once the model is
          // running, dropping the connection must not make the request free.
          const stoppedEarly = request.signal.aborted;
          let step;
          try { step = await modelStep(send,config,payload,image,request.signal,billing,paidByCost ? counted : null,computer); }
          catch (error) {
            if (stoppedEarly || !request.signal.aborted) await release();
            throw error;
          }
          // Generation usage has already been settled. A failed Decisions call
          // must NOT undo a paid generation or fall back to its proposed action.
          if (decisions) {
            try { step=await selectDecision({config:decisions,send,payload,
              image:config.vision ? image : null,step,signal:request.signal}); }
            catch (error) {
              if (!request.signal.aborted) await release();
              throw error;
            }
          }
          return json(step);
        }
        default: throw invalid();
      }
    } catch (error) {
      // Never pass through provider errors, SQL responses, request details or keys.
      if (Number.isInteger(error.status) && error.code) {
        const body = {code:error.code,message:error.message};
        if (error.code==='monthly_limit') body.quotaState = error.quotaState;
        return json(body,error.status);
      }
      return json({code:'network',message:'요기 서버와 연결하지 못했어요. 잠시 후 다시 시도해 주세요.'},503);
    }
  };
}
