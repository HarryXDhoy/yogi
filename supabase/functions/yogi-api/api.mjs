import '../_shared/agent-model.js';
import {createSupabase, problem} from '../_shared/supabase.mjs';

const protocol = globalThis.YogiAgentModel;
const extensionOrigin = 'chrome-extension://pkdhonmhnimkehmfdklgkgjieaeiiolc';
const invalid = () => problem(400, 'invalid', '요기에서 현재 화면을 다시 확인해 주세요.');
const setup = () => problem(503, 'setup', '운영자가 요기 서버의 모델 또는 결제 설정을 확인해야 해요.');
const missingModel = (plan) => problem(503, 'setup', plan==='pro'
  ? '요기 Pro 모델을 준비 중이에요. 잠시 뒤 다시 이용해 주세요.'
  : '요기 체험 모델을 준비 중이에요. 잠시 뒤 다시 이용해 주세요.');

// Enforce byte limits on chunked requests as well as requests with Content-Length.
async function limitedText(message, limit) {
  const tooLarge = () => problem(413, 'invalid', '한 번에 처리할 수 있는 데이터 크기를 초과했어요.');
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

function checkoutConfig(env) {
  if (!env('GROBLE_WEBHOOK_SECRET')?.trim()) return null;
  const rawPrice = env('GROBLE_PRICE_KRW')?.trim() || '';
  const amount = Number(rawPrice);
  const productId = env('GROBLE_PRODUCT_ID')?.trim();
  let url;
  try { url = new URL(env('GROBLE_CHECKOUT_URL')); } catch { return null; }
  if (url.protocol !== 'https:' || !/^(?:[a-z0-9-]+\.)*groble\.im$/.test(url.hostname) ||
      url.port || url.username || url.password || url.hash || !productId || productId.length>200 ||
      !/^[1-9][0-9]*$/.test(rawPrice) || !Number.isSafeInteger(amount) || amount>2147483647) return null;
  return {url,productId,amount};
}

function modelConfig(env, plan) {
  const trialModel = env('YOGI_DEFAULT_MODEL')?.trim();
  const model = plan==='pro' ? env('YOGI_PRO_MODEL')?.trim() : trialModel;
  const key = env('YOGI_MODEL_API_KEY')?.trim();
  const vision = env('YOGI_MODEL_VISION') ?? 'true';
  let url;
  try { url = new URL(env('YOGI_MODEL_BASE_URL') || 'https://api.openai.com/v1'); } catch { return null; }
  if (!model || (plan==='pro' && model===trialModel) || model.length>180 || /[\x00-\x1f\x7f]/.test(model) ||
      !key || !/^[\x21-\x7e]+$/.test(key) || !['true','false'].includes(vision) ||
      url.protocol!=='https:' || url.username || url.password || url.search || url.hash) return null;
  const basePath = url.pathname.replace(/\/+$/, '');
  url.pathname = basePath.endsWith('/chat/completions') ? basePath : basePath + '/chat/completions';
  return {model,key,url,vision:vision==='true'};
}

function matchesKeys(obj, allowed) {
  return obj && typeof obj==='object' && !Array.isArray(obj) &&
    Object.keys(obj).every(key=>allowed.includes(key));
}

async function modelStep(send, config, payload, image, signal) {
  const official = config.url.origin === 'https://api.openai.com';
  const content = JSON.stringify(payload);
  const picture = image && config.vision;
  const body = {
    model:config.model, stream:false, response_format:{type:'json_object'},
    ...(official ? {store:false, max_completion_tokens:4096} : {max_tokens:4096}),
    messages:[
      {role:'system',content:protocol.instructions},
      {role:'user',content:picture ? [{type:'text',text:content},{type:'image_url',image_url:{url:image}}] : content},
    ],
  };
  const upstreamSignal = AbortSignal.any([signal,AbortSignal.timeout(60_000)]);
  const res = await send(config.url, {method:'POST', redirect:'error', cache:'no-store',
    headers:{authorization:'Bearer '+config.key,'content-type':'application/json'},
    body:JSON.stringify(body),signal:upstreamSignal});
  if (res.status===429) throw problem(429,'limit','요기 모델의 사용량이 많아요. 잠시 뒤에 다시 시도해 주세요.');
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
  let answer;
  try {
    const reply = JSON.parse(raw);
    answer = protocol.parse(reply.choices?.[0]?.message?.content,payload);
  } catch (error) {
    const code = ['target_mismatch','unverified'].includes(error.code) ? error.code : 'invalid';
    throw problem(502,code,'현재 화면에 맞는 모델 응답을 확인하지 못했어요.');
  }
  return {answer,model:config.model,usedImage:!!picture};
}

export function createHandler(env, send = fetch) {
  const db = createSupabase(env,send);
  return async function handle(request) {
    const origin = request.headers.get('origin');
    const headers = {'content-type':'application/json; charset=utf-8','cache-control':'no-store',vary:'Origin'};
    const json = (value,status=200) => Response.json(value,{status,headers});
    if (origin && origin!==extensionOrigin)
      return json({code:'forbidden',message:'요기 확장에서 이용해 주세요.'},403);
    if (origin) headers['access-control-allow-origin'] = origin;
    if (request.method==='OPTIONS') return new Response(null,{status:204,headers:{...headers,
      'access-control-allow-methods':'POST, OPTIONS',
      'access-control-allow-headers':'authorization, apikey, content-type'}});
    if (request.method!=='POST') return json({code:'invalid',message:'POST 요청이 필요해요.'},405);
    try {
      const userId = await db.googleUser(request.headers.get('authorization'));
      let body;
      try { body = JSON.parse(await limitedText(request, 384*1024)); }
      catch (error) { if (error.status===413) throw error; throw invalid(); }
      switch (body?.action) {
        case 'status': {
          if (!matchesKeys(body,['action'])) throw invalid();
          const trial = modelConfig(env,'trial'), pro = modelConfig(env,'pro');
          // A status check may start the 14-day clock only when the trial is usable.
          const access = await db.rpc(trial ? 'yogi_access' : 'yogi_existing_access',{p_user_id:userId});
          if (!trial && (!access || access.plan==='trial')) throw missingModel('trial');
          if (!['trial','pro','expired'].includes(access?.plan) ||
              !Number.isFinite(Date.parse(access.trialEndsAt)) ||
              (access.plan==='pro' && !Number.isFinite(Date.parse(access.proUntil))))
            throw problem(503,'network','요기 이용 기간을 확인하지 못했어요.');
          const sale = pro && checkoutConfig(env);
          const offer = sale ? {amount:sale.amount,currency:'KRW',intervalMonths:1} : null;
          const activeModel = access.plan==='pro' ? pro : access.plan==='trial' ? trial : null;
          return json({plan:access.plan,trialEndsAt:access.trialEndsAt,proUntil:access.proUntil ?? null,
            defaultModel:activeModel?.model || '',includedAI:true,offer});
        }
        case 'checkout': {
          if (!matchesKeys(body,['action','expectedPriceKrw','includedAI'])) throw invalid();
          if (body.includedAI!==true)
            throw problem(409,'update_required','요기 AI가 포함된 구독을 시작하려면 확장 프로그램을 업데이트해 주세요.');
          const sale = checkoutConfig(env);
          if (!sale) throw problem(503,'store_unavailable','지금은 Pro 구독 판매를 준비 중이에요.');
          if (!modelConfig(env,'pro')) throw missingModel('pro');
          const {url,productId,amount} = sale;
          // A stale price displayed to the buyer cannot create a checkout.
          if (body.expectedPriceKrw !== undefined && body.expectedPriceKrw !== amount)
            throw problem(409,'price_changed','구독료가 변경됐어요. 새 월 구독료를 확인한 뒤 다시 눌러 주세요.');
          if (!modelConfig(env,'trial') && !await db.rpc('yogi_existing_access',{p_user_id:userId})) throw missingModel('trial');
          const checkout = await db.rpc('yogi_checkout',{p_user_id:userId,p_product_id:productId,p_amount:amount});
          if (checkout?.error==='already_pro') throw problem(409,'already_pro','이미 요기 Pro를 이용하고 있어요.');
          if (typeof checkout?.ref!=='string' || !/^[a-zA-Z0-9_-]{16,128}$/.test(checkout.ref)) throw setup();
          url.searchParams.set('ref',checkout.ref);
          return json({url:url.href});
        }
        case 'step': {
          if (!matchesKeys(body,['action','payload','image','includedAI']) ||
              (Object.hasOwn(body,'includedAI') && body.includedAI!==true)) throw invalid();
          let payload;
          try { payload = protocol.checked(body.payload); } catch { throw invalid(); }
          const image = checkedImage(body.image);
          const trial = modelConfig(env,'trial'), pro = modelConfig(env,'pro');
          const reservation = await db.rpc('yogi_reserve_hosted_step',{p_user_id:userId,p_observation_id:payload.observationId,
            p_trial_ready:!!trial,p_pro_ready:!!pro});
          if (reservation?.allowed!==true) {
            if (reservation?.reason==='unconfigured') throw missingModel(reservation.plan);
            if (reservation?.reason==='expired') throw problem(403,'expired','14일 무료 체험이 끝났어요. Pro로 계속 이용할 수 있어요.');
            if (reservation?.reason==='duplicate') throw problem(409,'duplicate','이미 처리한 화면이에요. 현재 화면에서 다시 요청해 주세요.');
            if (reservation?.reason==='limit') throw problem(429,'limit','요기 사용 한도에 도달했어요. 잠시 후 다시 이용해 주세요.');
            throw problem(503,'network','요기 모델 이용 권한을 확인하지 못했어요.');
          }
          const config = reservation.plan==='pro' ? pro : reservation.plan==='trial' ? trial : null;
          if (!config) throw setup();
          return json(await modelStep(send,config,payload,image,request.signal));
        }
        default: throw invalid();
      }
    } catch (error) {
      // Never pass through provider errors, SQL responses, request details or keys.
      if (Number.isInteger(error.status) && error.code)
        return json({code:error.code,message:error.message},error.status);
      return json({code:'network',message:'요기 서버와 연결하지 못했어요. 잠시 후 다시 시도해 주세요.'},503);
    }
  };
}
