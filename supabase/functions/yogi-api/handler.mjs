// Yogi v2.1 Edge Function router: status, agent_step, web_search, realtime_session, checkout, start_trial.
// 100% OpenAI API + strict Google JWT + atomic KRW/task ledger + tier concurrency caps. Zero scheduled-work routes.
import { createSupabase, problem } from '../_shared/supabase.mjs';
import {
  PRESERVED_PRICING,
  buildOfferCatalog,
  pricingSchedule,
  publicOffer,
  reserveCostMicro,
  resolveOpenAIConfig,
} from './billing.mjs';
import { countAndBoundStep, runAgentStep, runWebSearch } from './openai.mjs';
import { mintRealtimeSession } from './realtime.mjs';

const EXTENSION_ORIGIN = 'chrome-extension://pkdhonmhnimkehmfdklgkgjieaeiiolc';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_REQUEST_BYTES = 1_536 * 1024;
const MAX_SCREENSHOT_B64 = 1_200_000;

async function readJsonBody(request) {
  if (Number(request.headers.get('content-length')) > MAX_REQUEST_BYTES) {
    throw problem(413, 'invalid', '요청 크기가 허용 범위를 초과했어요.');
  }
  const reader = request.body?.getReader();
  if (!reader) return {};
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let text = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_REQUEST_BYTES) {
        await reader.cancel();
        throw problem(413, 'invalid', '요청 크기가 허용 범위를 초과했어요.');
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
  } finally {
    reader.releaseLock();
  }
  if (!text.trim()) return {};
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('not object');
    }
    return parsed;
  } catch {
    throw problem(400, 'invalid', '요청 형식을 확인할 수 없어요.');
  }
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function validateScreenshot(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw !== 'string') throw problem(400, 'invalid', '화면 이미지 형식이 올바르지 않아요.');
  const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+=*)$/.exec(raw);
  if (!m || m[2].length < 44 || m[2].length > MAX_SCREENSHOT_B64) {
    throw problem(400, 'invalid', '화면 이미지 크기가 허용 범위를 초과했어요.');
  }
  return raw;
}

function validateObservation(obs) {
  if (!obs || typeof obs !== 'object' || Array.isArray(obs)) {
    throw problem(400, 'invalid', '현재 화면 정보가 누락되었어요.');
  }
  const goal = typeof obs.goal === 'string' ? obs.goal.trim() : '';
  if (!goal || goal.length > 2000) {
    throw problem(400, 'invalid', '요청 내용을 확인해 주세요.');
  }
  const locale = obs.locale === 'en' ? 'en' : 'ko';
  const mode = ['auto', 'ask', 'guide'].includes(obs.mode) ? obs.mode : 'auto';
  const elements = Array.isArray(obs.elements) ? obs.elements.slice(0, 140) : [];
  const openTabs = Array.isArray(obs.openTabs) ? obs.openTabs.slice(0, 20) : [];
  const stepHistory = Array.isArray(obs.stepHistory) ? obs.stepHistory.slice(-16) : [];
  const userAnswers = Array.isArray(obs.userAnswers) ? obs.userAnswers.slice(-8) : [];
  const plan = Array.isArray(obs.plan) ? obs.plan.slice(0, 10) : null;
  const screenshotDetail = ['low', 'auto', 'high'].includes(obs.screenshotDetail) ? obs.screenshotDetail : null;

  return {
    goal,
    locale,
    mode,
    url: typeof obs.url === 'string' ? obs.url.slice(0, 1024) : '',
    title: typeof obs.title === 'string' ? obs.title.slice(0, 300) : '',
    isRestrictedPage: Boolean(obs.isRestrictedPage),
    somActive: Boolean(obs.somActive),
    ...(screenshotDetail ? { screenshotDetail } : {}),
    viewport: obs.viewport && typeof obs.viewport === 'object'
      ? { width: Number(obs.viewport.width) || 0, height: Number(obs.viewport.height) || 0 }
      : null,
    scroll: obs.scroll && typeof obs.scroll === 'object' ? obs.scroll : null,
    activeModal: typeof obs.activeModal === 'string' ? obs.activeModal.slice(0, 300) : null,
    pageText: typeof obs.pageText === 'string' ? obs.pageText.slice(0, 6000) : '',
    elements,
    openTabs,
    stepHistory,
    userAnswers,
    ...(plan ? { plan } : {}),
    extractedData: typeof obs.extractedData === 'string' ? obs.extractedData.slice(0, 6000) : null,
    recoveryHint: typeof obs.recoveryHint === 'string' ? obs.recoveryHint.slice(0, 500) : null,
    loopWarning: typeof obs.loopWarning === 'string' ? obs.loopWarning.slice(0, 600) : null,
  };
}

function quotaErrorMessage(plan, usage, usagePeriod) {
  if (plan === 'free') {
    if (usagePeriod === 'day') return { quotaState: 'free_daily', message: '오늘의 무료 사용량을 모두 사용했어요.' };
    return { quotaState: 'free_exhausted', message: '이번 달 무료 작업 10건을 모두 사용했어요.' };
  }
  if (usage?.unit === 'krw' && usage.used >= usage.limit) {
    return { quotaState: 'pro_budget_exhausted', message: '이번 달 Pro AI 예산 4,500원을 모두 사용했어요. 추가 요금 없이 멈췄어요.' };
  }
  return { quotaState: 'insufficient_budget', message: '남은 AI 예산으로 이번 단계를 진행하기 어려워요. 추가 요금 없이 멈췄어요.' };
}

function concurrencyErrorMessage(plan, maxConcurrentTasks = 1) {
  if (plan === 'free') {
    return '무료 이용권은 한 번에 1개의 작업만 실행할 수 있어요. 현재 작업을 마치거나 Pro로 업그레이드하면 여러 탭에서 동시에 돌릴 수 있어요.';
  }
  return `동시에 최대 ${maxConcurrentTasks}개의 작업까지 실행할 수 있어요. 다른 작업이 끝난 뒤 이어서 실행해 주세요.`;
}

export function createHandler(env, send = fetch) {
  const db = createSupabase(env, send);
  const allowedOrigins = new Set([EXTENSION_ORIGIN]);
  const storeId = env('YOGI_WEBSTORE_EXTENSION_ID')?.trim();
  if (/^[a-p]{32}$/.test(storeId || '')) {
    allowedOrigins.add('chrome-extension://' + storeId);
  }

  return async function handle(request) {
    const origin = request.headers.get('origin');
    const headers = {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      vary: 'Origin',
    };
    const json = (value, status = 200) => Response.json(value, { status, headers });

    if (origin && !allowedOrigins.has(origin)) {
      return json({ code: 'forbidden', message: '요기 확장에서 이용해 주세요.' }, 403);
    }
    if (origin) headers['access-control-allow-origin'] = origin;
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          ...headers,
          'access-control-allow-methods': 'POST, OPTIONS',
          'access-control-allow-headers': 'authorization, apikey, content-type',
        },
      });
    }
    if (request.method !== 'POST') {
      return json({ code: 'invalid', message: 'POST 요청이 필요해요.' }, 405);
    }

    try {
      const user = await db.googleUser(request.headers.get('authorization'));
      const body = await readJsonBody(request);

      switch (body.action) {
        case 'status': {
          const status = await db.rpc('yogi_status', { p_user_id: user.userId });
          const catalog = buildOfferCatalog(env);
          const aiReady = Boolean(resolveOpenAIConfig(env, status?.plan || 'free'));
          const maxConcurrentTasks = Number.isInteger(status.maxConcurrentTasks)
            ? status.maxConcurrentTasks
            : (status.plan === 'free' ? 1 : 4);
          return json({
            account: {
              email: user.email,
              name: user.name,
              avatarUrl: user.avatarUrl,
            },
            plan: status.plan,
            isPaid: status.isPaid,
            trial: status.trial,
            trialEligible: status.trialEligible,
            billingMonths: status.billingMonths,
            proUntil: status.proUntil,
            cancelAtPeriodEnd: status.cancelAtPeriodEnd,
            usagePeriod: status.usagePeriod,
            maxSteps: status.maxSteps,
            maxModelCalls: status.maxModelCalls,
            maxConcurrentTasks,
            usage: {
              unit: status.usage.unit,
              used: status.usage.used,
              limit: status.usage.limit,
              resetsAt: status.usage.resetsAt,
            },
            offers: catalog.sales.map(publicOffer),
            trials: status.trialEligible ? catalog.trials : [],
            pricing: {
              freeMonthlyTasks: PRESERVED_PRICING.FREE_MONTHLY_TASKS,
              proMonthlyPriceKrw: PRESERVED_PRICING.PRO_MONTHLY_PRICE_KRW,
              proAnnualPriceKrw: PRESERVED_PRICING.PRO_ANNUAL_PRICE_KRW,
              proMonthlyBudgetKrw: PRESERVED_PRICING.PRO_MONTHLY_BUDGET_KRW,
            },
            aiReady,
            voiceReady: Boolean(env('YOGI_MODEL_API_KEY')?.trim()),
          });
        }

        case 'checkout': {
          const tier = body.tier === 'max' ? 'max' : 'pro';
          const months = body.months === 12 ? 12 : 1;
          const catalog = buildOfferCatalog(env);
          const sale = catalog.sales.find((s) => s.tier === tier && s.months === months);
          if (!sale) {
            throw problem(503, 'store_unavailable', '지금은 해당 구독 상품 결제를 준비 중이에요.');
          }
          if (body.expectedPriceKrw !== undefined && body.expectedPriceKrw !== sale.amount) {
            throw problem(409, 'price_changed', '구독 요금이 변경되었어요. 화면을 새로고침한 뒤 다시 시도해 주세요.');
          }
          if (body.expectedBudgetKrw !== undefined && body.expectedBudgetKrw !== sale.monthlyBudget) {
            throw problem(409, 'price_changed', '월간 AI 예산 조건이 변경되었어요. 다시 확인해 주세요.');
          }

          const quote = await db.rpc('yogi_create_checkout', {
            p_user_id: user.userId,
            p_tier: sale.tier,
            p_product_id: sale.productId,
            p_price_krw: sale.amount,
            p_monthly_budget_krw: sale.monthlyBudget,
            p_billing_months: sale.months,
          });
          if (quote?.error === 'already_pro') {
            throw problem(409, 'already_pro', '이미 유료 이용권을 사용 중이에요.');
          }
          if (!UUID_RE.test(quote?.ref || '')) {
            throw problem(503, 'setup', '결제 링크를 생성하지 못했어요.');
          }
          const checkoutUrl = new URL(sale.url.href);
          checkoutUrl.searchParams.set('ref', quote.ref);
          return json({
            url: checkoutUrl.href,
            offer: publicOffer(sale),
          });
        }

        case 'start_trial': {
          const catalog = buildOfferCatalog(env);
          const trial = catalog.trials.find((t) => t.tier === body.tier && t.days === body.days && t.tasks === body.tasks);
          if (!trial) throw problem(409, 'price_changed', '체험 조건을 다시 확인해 주세요.');
          const started = await db.rpc('yogi_start_trial', {
            p_user_id: user.userId,
            p_tier: trial.tier,
            p_days: trial.days,
            p_tasks: trial.tasks,
          });
          if (started !== true) throw problem(409, 'trial_used', '이미 체험을 이용한 계정이에요.');
          return json({ started: true });
        }

        case 'realtime_session': {
          const result = await mintRealtimeSession({
            env,
            db,
            send,
            userId: user.userId,
            body,
            signal: request.signal,
          });
          return json(result);
        }

        case 'web_search': {
          const taskId = typeof body.taskId === 'string' ? body.taskId.trim() : '';
          const observationId = typeof body.observationId === 'string' ? body.observationId.trim() : '';
          const goal = typeof body.goal === 'string' ? body.goal.trim() : '';
          const query = typeof body.query === 'string' ? body.query.trim().slice(0, 500) : '';
          const locale = body.locale === 'en' ? 'en' : 'ko';

          if (!UUID_RE.test(taskId) || !UUID_RE.test(observationId) || !query || !goal) {
            throw problem(400, 'invalid', '웹 검색 요청 형식이 올바르지 않아요.');
          }

          const proConfig = resolveOpenAIConfig(env, 'pro');
          const freeConfig = resolveOpenAIConfig(env, 'free');
          if (!freeConfig && !proConfig) {
            throw problem(503, 'setup', '운영자가 OpenAI API 설정을 확인해야 해요.');
          }

          const proPricingReady = Boolean(proConfig && pricingSchedule(env, proConfig.model));
          const upperHold = proPricingReady ? reserveCostMicro(env, proConfig.model, 8000, 1600) : 0;
          const minHold = proPricingReady ? reserveCostMicro(env, proConfig.model, 1, PRESERVED_PRICING.MIN_OUTPUT_TOKENS) : 1;

          const reservation = await db.rpc('yogi_reserve_step', {
            p_user_id: user.userId,
            p_task_id: taskId,
            p_observation_id: observationId,
            p_goal_hash: await sha256Hex(goal),
            p_reserve_micro_krw: upperHold,
            p_min_micro_krw: minHold,
          });

          if (reservation?.allowed !== true) {
            if (reservation?.reason === 'duplicate') throw problem(409, 'duplicate', '이미 처리한 검색이에요.');
            if (reservation?.reason === 'task_mismatch') throw problem(409, 'task_mismatch', '새 요청은 새 작업으로 시작해 주세요.');
            if (reservation?.reason === 'task_limit') throw problem(429, 'task_limit', '한 작업의 최대 단계 수에 도달했어요.');
            if (reservation?.reason === 'concurrency_limit') {
              throw problem(429, 'concurrency_limit', concurrencyErrorMessage(reservation.plan, reservation.maxConcurrentTasks));
            }
            if (reservation?.reason === 'monthly_limit') {
              const info = quotaErrorMessage(reservation.plan, reservation.usage, reservation.usagePeriod);
              throw problem(429, 'monthly_limit', info.message, { quotaState: info.quotaState });
            }
            throw problem(503, 'network', '이용 권한을 확인하지 못했어요.');
          }

          const activeConfig = reservation.plan === 'free' ? freeConfig : proConfig;
          if (!activeConfig) {
            await db.rpc('yogi_rollback_step', { p_user_id: user.userId, p_observation_id: observationId }).catch(() => {});
            throw problem(503, 'setup', 'AI 모델이 아직 준비되지 않았어요.');
          }

          let settledOrRolledBack = false;
          const rollback = async () => {
            if (settledOrRolledBack) return;
            settledOrRolledBack = true;
            await db.rpc('yogi_rollback_step', { p_user_id: user.userId, p_observation_id: observationId }).catch(() => {});
          };
          const settle = async (_usage, actualMicro) => {
            if (settledOrRolledBack) return;
            settledOrRolledBack = true;
            const charge = Number.isSafeInteger(actualMicro) ? actualMicro : 0;
            await db.rpc('yogi_settle_step', {
              p_user_id: user.userId,
              p_observation_id: observationId,
              p_actual_micro_krw: charge,
            }).catch(() => {});
          };

          try {
            const searchRes = await runWebSearch({
              env,
              send,
              config: activeConfig,
              query,
              locale,
              billing: { settle, rollback },
              signal: request.signal,
            });
            if (!settledOrRolledBack) await settle(null, 0);
            return json({
              summary: searchRes.summary,
              sources: searchRes.sources,
              plan: reservation.plan,
            });
          } catch (err) {
            if (!request.signal.aborted) await rollback();
            throw err;
          }
        }

        case 'agent_step': {
          const taskId = typeof body.taskId === 'string' ? body.taskId.trim() : '';
          const observationId = typeof body.observationId === 'string' ? body.observationId.trim() : '';
          if (!UUID_RE.test(taskId) || !UUID_RE.test(observationId)) {
            throw problem(400, 'invalid', '작업 식별자를 확인할 수 없어요.');
          }
          const observation = validateObservation(body.observation);
          const screenshot = validateScreenshot(body.screenshot);

          const proConfig = resolveOpenAIConfig(env, 'pro');
          const freeConfig = resolveOpenAIConfig(env, 'free');
          if (!freeConfig && !proConfig) {
            throw problem(503, 'setup', '운영자가 OpenAI API 설정을 확인해야 해요.');
          }

          const proPricingReady = Boolean(proConfig && pricingSchedule(env, proConfig.model));
          const upperHold = proPricingReady ? reserveCostMicro(env, proConfig.model) : 0;
          const minHold = proPricingReady ? reserveCostMicro(env, proConfig.model, 1, PRESERVED_PRICING.MIN_OUTPUT_TOKENS) : 1;

          const reservation = await db.rpc('yogi_reserve_step', {
            p_user_id: user.userId,
            p_task_id: taskId,
            p_observation_id: observationId,
            p_goal_hash: await sha256Hex(observation.goal),
            p_reserve_micro_krw: upperHold,
            p_min_micro_krw: minHold,
          });

          if (reservation?.allowed !== true) {
            if (reservation?.reason === 'duplicate') throw problem(409, 'duplicate', '이미 처리한 단계예요.');
            if (reservation?.reason === 'task_mismatch') throw problem(409, 'task_mismatch', '새 요청은 새 작업으로 시작해 주세요.');
            if (reservation?.reason === 'task_limit') throw problem(429, 'task_limit', '한 작업의 최대 단계 수에 도달했어요. 이어서 새 요청으로 맡겨 주세요.');
            if (reservation?.reason === 'concurrency_limit') {
              throw problem(429, 'concurrency_limit', concurrencyErrorMessage(reservation.plan, reservation.maxConcurrentTasks));
            }
            if (reservation?.reason === 'monthly_limit') {
              const info = quotaErrorMessage(reservation.plan, reservation.usage, reservation.usagePeriod);
              throw problem(429, 'monthly_limit', info.message, { quotaState: info.quotaState });
            }
            throw problem(503, 'network', '이용 권한을 확인하지 못했어요.');
          }

          const isKrwMetered = reservation.unit === 'krw';
          const activeConfig = reservation.plan === 'free' ? freeConfig : proConfig;
          if (!activeConfig) {
            await db.rpc('yogi_rollback_step', { p_user_id: user.userId, p_observation_id: observationId }).catch(() => {});
            throw problem(503, 'setup', 'AI 모델이 아직 준비되지 않았어요.');
          }

          let settledOrRolledBack = false;
          const rollback = async () => {
            if (settledOrRolledBack) return;
            settledOrRolledBack = true;
            await db.rpc('yogi_rollback_step', { p_user_id: user.userId, p_observation_id: observationId }).catch(() => {});
          };
          const settle = async (_usage, actualMicro) => {
            if (settledOrRolledBack) return;
            settledOrRolledBack = true;
            const charge = Number.isSafeInteger(actualMicro) ? actualMicro : 0;
            await db.rpc('yogi_settle_step', {
              p_user_id: user.userId,
              p_observation_id: observationId,
              p_actual_micro_krw: charge,
            }).catch(() => {});
          };

          let counted = null;
          if (isKrwMetered) {
            try {
              counted = await countAndBoundStep({
                env,
                send,
                config: activeConfig,
                observation,
                screenshot,
                availableMicroKrw: reservation.reservedMicroKrw,
                signal: request.signal,
              });
              const bounded = await db.rpc('yogi_bound_step', {
                p_user_id: user.userId,
                p_observation_id: observationId,
                p_bound_micro_krw: counted.boundMicroKrw,
              });
              if (bounded?.allowed !== true) {
                throw problem(429, 'monthly_limit', '남은 AI 예산으로 이번 단계를 진행하기 어려워요. 추가 요금 없이 멈췄어요.', {
                  quotaState: 'insufficient_budget',
                });
              }
            } catch (err) {
              await rollback();
              throw err;
            }
          }

          try {
            const stepResult = await runAgentStep({
              env,
              send,
              config: activeConfig,
              observation,
              screenshot,
              counted,
              billing: { settle, rollback },
              signal: request.signal,
            });
            if (!settledOrRolledBack) {
              await settle(null, 0);
            }
            return json({
              action: stepResult.action,
              usedImage: stepResult.usedImage,
              plan: reservation.plan,
              maxSteps: reservation.maxSteps,
              maxConcurrentTasks: reservation.maxConcurrentTasks ?? (reservation.plan === 'free' ? 1 : 4),
            });
          } catch (err) {
            if (!request.signal.aborted) {
              await rollback();
            }
            throw err;
          }
        }

        default:
          throw problem(400, 'invalid', '지원하지 않는 요청이에요.');
      }
    } catch (err) {
      if (Number.isInteger(err?.status) && err?.code) {
        const out = { code: err.code, message: err.message };
        if (err.quotaState) out.quotaState = err.quotaState;
        return json(out, err.status);
      }
      return json({ code: 'network', message: '요기 서버와 연결하지 못했어요. 잠시 후 다시 시도해 주세요.' }, 503);
    }
  };
}
