// Yogi v2.4 Edge Function router:
// status, agent_step, web_search, realtime_session, check_feature_quota, generate_image, code_interpreter,
// checkout (Korea Groble KRW + Global Polar.sh USD), start_trial, history_list, history_save, history_delete, profile_update.
// 100% OpenAI API + strict Google JWT + atomic KRW/task/feature ledger + Free/Pro/Max tier limits. Zero scheduled-work routes.
import { createSupabase, problem } from '../_shared/supabase.mjs';
import {
  PRESERVED_PRICING,
  V22_PRICING,
  actualCostMicro,
  buildCreditLimitProblem,
  buildOfferCatalog,
  createPolarCheckoutSession,
  createPolarCustomerPortalSession,
  getTopupPacksCatalog,
  pricingSchedule,
  publicOffer,
  reserveCostMicro,
  resolveCodeInterpreterSessionMicro,
  resolveGroblePortalUrl,
  resolveImageGenCostMicro,
  resolveOpenAIConfig,
  resolveTopupOffer,
} from './billing.mjs';
import {
  countAndBoundStep,
  estimateWebSearchInputTokens,
  runAgentStep,
  runCodeInterpreter,
  runImageGeneration,
  runWakeWordCheck,
  runWebSearch,
  sanitizePageQuote,
} from './openai.mjs';
import { mintRealtimeSession, runVoicePreview } from './realtime.mjs';
import { normalizePreferredTool } from './tools.mjs';

const EXTENSION_ORIGIN = 'chrome-extension://pkdhonmhnimkehmfdklgkgjieaeiiolc';
const DEFAULT_LATEST_EXTENSION_VERSION = '2.10.0';
const CHROME_WEB_STORE_URL = 'https://chromewebstore.google.com/detail/klhgppkgfeldolidgodhgfnchoakdbol';
const REFERRAL_CODE_RE = /^[A-Z2-9]{6,16}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_REQUEST_BYTES = 8 * 1024 * 1024;
const MAX_SCREENSHOT_B64 = 1_200_000;
const MAX_SITE_MEMORY_CHARS = 600;
const MAX_ATTACHMENTS = 3;
const MAX_ATTACHMENT_NAME_CHARS = 140;
const MAX_ATTACHMENT_TEXT_CHARS = 18_000;
const MAX_ATTACHMENT_IMAGE_B64 = 1_800_000;
const MAX_ATTACHMENT_PDF_B64 = 4_200_000;
const MAX_COMBINED_BINARY_B64 = 4_500_000;
const ATTACHMENT_IMAGE_DATA_URL_RE = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+=*)$/;
const ATTACHMENT_PDF_DATA_URL_RE = /^data:application\/pdf;base64,([A-Za-z0-9+/]+=*)$/;
const FEATURE_QUOTA_NAMES = new Set(['background_task', 'light_file', 'rich_file', 'image_generation']);
const IMAGE_SIZES = new Set(['1024x1024', '1536x1024', '1024x1536']);
const IMAGE_QUALITIES = new Set(['low', 'medium', 'high', 'auto']);
const RICH_FILE_FORMATS = new Set(['xlsx', 'docx', 'pdf', 'png', 'csv']);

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
  if (!m || m[2].length < 16 || m[2].length > MAX_SCREENSHOT_B64) {
    throw problem(400, 'invalid', '화면 이미지 크기가 허용 범위를 초과했어요.');
  }
  return raw;
}

function sanitizeCharacter(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 20) : '';
  const persona = ['warm_polite', 'friendly_casual', 'concise_pro', 'energetic_coach'].includes(raw.persona)
    ? raw.persona
    : 'warm_polite';
  const speechStyle = raw.speechStyle === 'casual' || raw.speechStyle === 'polite' ? raw.speechStyle : null;
  const customBio = typeof raw.customBio === 'string' ? raw.customBio.trim().replace(/[\r\n]+/g, ' ').slice(0, 160) : '';
  const role = typeof raw.role === 'string' ? raw.role.trim().replace(/[\r\n]+/g, ' ').slice(0, 80) : '';
  const instructions = typeof raw.instructions === 'string' ? raw.instructions.trim().replace(/[\r\n]+/g, ' ').slice(0, 300) : '';
  if (!name && persona === 'warm_polite' && !speechStyle && !customBio && !role && !instructions) return null;
  return {
    name,
    persona,
    ...(speechStyle ? { speechStyle } : {}),
    customBio,
    ...(role ? { role } : {}),
    ...(instructions ? { instructions } : {}),
  };
}

function sanitizeBoundedNonNegativeInt(raw, max) {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) return null;
  return Math.min(max, Math.floor(raw));
}

function sanitizeAriaTree(raw) {
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trimEnd();
  if (!cleaned.trim()) return null;
  return cleaned.slice(0, 9000);
}

function sanitizeStepDeltaLines(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 64)
    .filter((line) => typeof line === 'string')
    .map((line) => line.replace(/[\r\n\u0000-\u001F\u007F]+/g, ' ').trim().slice(0, 200))
    .filter(Boolean)
    .slice(0, 24);
}

function sanitizeStepDelta(raw) {
  if (typeof raw === 'string') {
    const cleaned = raw
      .replace(/\r\n?/g, '\n')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
      .trim();
    return cleaned ? cleaned.slice(0, 2500) : null;
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const scrollNum = Number(raw.scrollDeltaY);
  const scrollDeltaY = Number.isFinite(scrollNum)
    ? Math.max(-1_000_000, Math.min(1_000_000, Math.trunc(scrollNum)))
    : 0;
  const out = {
    urlChanged: Boolean(raw.urlChanged),
    titleChanged: Boolean(raw.titleChanged),
    modalOpened: Boolean(raw.modalOpened),
    modalClosed: Boolean(raw.modalClosed),
    focusedChanged: Boolean(raw.focusedChanged),
    scrollDeltaY,
    addedLines: sanitizeStepDeltaLines(raw.addedLines),
    removedLines: sanitizeStepDeltaLines(raw.removedLines),
  };
  if (typeof raw.summary === 'string' && raw.summary.trim()) {
    out.summary = raw.summary.replace(/[\r\n\u0000-\u001F\u007F]+/g, ' ').trim().slice(0, 500);
  }
  return out;
}

function sanitizeVaultMatches(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw.slice(0, 8)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const id = typeof item.id === 'string' ? item.id.trim().slice(0, 128) : '';
    const domain = typeof item.domain === 'string' ? item.domain.trim().slice(0, 255) : '';
    if (!id || !domain) continue;
    const label = typeof item.label === 'string' ? item.label.trim().slice(0, 120) : '';
    const usernameHint = typeof item.usernameHint === 'string' ? item.usernameHint.trim().slice(0, 120) : '';
    out.push({
      id,
      label,
      domain,
      usernameHint,
    });
  }
  return out;
}

function scrubSiteMemoryText(raw) {
  return String(raw || '')
    .replace(/[\r\n\u0000-\u001F\u007F]+/g, ' ')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [redacted]')
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}/g, '[redacted]')
    .replace(/\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{12,}/g, '[redacted]')
    .replace(/\b(?:gh[pousr]_[A-Za-z0-9_]{12,}|github_pat_[A-Za-z0-9_]{16,}|sb_secret_[A-Za-z0-9_-]{10,})/g, '[redacted]')
    .replace(/(?:["']?\b(?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?token|refresh[_-]?token)\b["']?)\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s,;}\]]+)/gi, '[redacted]')
    .trim();
}

function sanitizeSiteMemory(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw === 'string') {
    const cleaned = scrubSiteMemoryText(raw).slice(0, MAX_SITE_MEMORY_CHARS);
    return cleaned || null;
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) return null;

  const host = typeof raw.host === 'string' ? scrubSiteMemoryText(raw.host).slice(0, 120) : '';
  const landmarks = Array.isArray(raw.landmarks)
    ? raw.landmarks
      .slice(0, 6)
      .filter((l) => l && typeof l === 'object' && !Array.isArray(l))
      .map((l) => ({
        ...(typeof l.label === 'string' && l.label.trim() ? { label: scrubSiteMemoryText(l.label).slice(0, 60) } : {}),
        ...(typeof l.role === 'string' && l.role.trim() ? { role: scrubSiteMemoryText(l.role).slice(0, 30) } : {}),
        ...(typeof l.effectHint === 'string' && l.effectHint.trim() ? { effectHint: scrubSiteMemoryText(l.effectHint).slice(0, 30) } : {}),
        ...(typeof l.pathPattern === 'string' && l.pathPattern.trim() ? { pathPattern: scrubSiteMemoryText(l.pathPattern).slice(0, 80) } : {}),
      }))
      .filter((l) => Object.keys(l).length > 0)
    : [];
  const workflows = Array.isArray(raw.workflows)
    ? raw.workflows
      .slice(0, 4)
      .filter((w) => w && typeof w === 'object' && !Array.isArray(w))
      .map((w) => ({
        ...(typeof w.goalKind === 'string' && w.goalKind.trim() ? { goalKind: scrubSiteMemoryText(w.goalKind).slice(0, 40) } : {}),
        ...(typeof w.summary === 'string' && w.summary.trim() ? { summary: scrubSiteMemoryText(w.summary).slice(0, 140) } : {}),
        ...(Number.isFinite(w.hits) && w.hits >= 0 ? { hits: Math.min(9999, Math.floor(w.hits)) } : {}),
      }))
      .filter((w) => Object.keys(w).length > 0)
    : [];

  if (!host && !landmarks.length && !workflows.length) return null;
  const out = {
    ...(host ? { host } : {}),
    ...(landmarks.length ? { landmarks } : {}),
    ...(workflows.length ? { workflows } : {}),
  };
  while (JSON.stringify(out).length > MAX_SITE_MEMORY_CHARS) {
    if (Array.isArray(out.workflows) && out.workflows.length > 0) {
      out.workflows.pop();
      if (out.workflows.length === 0) delete out.workflows;
    } else if (Array.isArray(out.landmarks) && out.landmarks.length > 0) {
      out.landmarks.pop();
      if (out.landmarks.length === 0) delete out.landmarks;
    } else if (out.host && out.host.length > 64) {
      out.host = out.host.slice(0, 64);
    } else {
      return null;
    }
  }
  return out;
}

function sanitizeAttachments(raw, { allowPdfBinary = true, maxItems = MAX_ATTACHMENTS } = {}) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  let totalBinaryB64 = 0;
  let pdfBinaryCount = 0;

  for (const item of raw.slice(0, maxItems)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    if (!['text', 'image', 'pdf'].includes(item.kind)) continue;
    const kind = item.kind;
    const name = typeof item.name === 'string' && item.name.trim()
      ? item.name.replace(/[\r\n\u0000-\u001F\u007F]+/g, ' ').trim().slice(0, MAX_ATTACHMENT_NAME_CHARS)
      : (kind === 'pdf' ? 'document.pdf' : (kind === 'image' ? 'image.png' : 'attachment.txt'));

    const entry = { kind, name };
    if (typeof item.id === 'string' && item.id.trim()) {
      entry.id = item.id.trim().slice(0, 64);
    }
    if (typeof item.mimeType === 'string' && item.mimeType.trim()) {
      entry.mimeType = item.mimeType.trim().slice(0, 100);
    }
    const sizeBytes = sanitizeBoundedNonNegativeInt(item.sizeBytes, 50_000_000);
    if (sizeBytes !== null) entry.sizeBytes = sizeBytes;
    if (typeof item.summary === 'string' && item.summary.trim()) {
      entry.summary = item.summary.replace(/[\r\n\u0000-\u001F\u007F]+/g, ' ').trim().slice(0, 400);
    }

    if (kind === 'text') {
      if (typeof item.text === 'string') {
        entry.text = item.text
          .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
          .slice(0, MAX_ATTACHMENT_TEXT_CHARS);
      }
      if (entry.text !== undefined || entry.summary) {
        out.push(entry);
      }
      continue;
    }

    if (kind === 'image') {
      if (item.dataUrl !== undefined && item.dataUrl !== null && item.dataUrl !== '') {
        if (typeof item.dataUrl !== 'string') {
          throw problem(400, 'invalid', '첨부 이미지 형식이 올바르지 않아요.');
        }
        const trimmedUrl = item.dataUrl.trim();
        const m = ATTACHMENT_IMAGE_DATA_URL_RE.exec(trimmedUrl);
        if (!m || m[2].length < 4) {
          throw problem(400, 'invalid', '첨부 이미지 형식이 올바르지 않아요.');
        }
        if (m[2].length > MAX_ATTACHMENT_IMAGE_B64) {
          throw problem(413, 'invalid', '첨부 이미지 크기가 허용 범위를 초과했어요.');
        }
        totalBinaryB64 += m[2].length;
        if (totalBinaryB64 > MAX_COMBINED_BINARY_B64) {
          throw problem(413, 'invalid', '첨부 파일 전체 크기가 허용 범위를 초과했어요.');
        }
        entry.dataUrl = trimmedUrl;
      }
      if (entry.dataUrl || entry.summary || entry.name) {
        out.push(entry);
      }
      continue;
    }

    if (kind === 'pdf') {
      if (typeof item.text === 'string' && item.text.trim()) {
        entry.text = item.text
          .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
          .slice(0, MAX_ATTACHMENT_TEXT_CHARS);
      }
      if (allowPdfBinary && item.dataUrl !== undefined && item.dataUrl !== null && item.dataUrl !== '') {
        if (typeof item.dataUrl !== 'string') {
          throw problem(400, 'invalid', '첨부 PDF 형식이 올바르지 않아요.');
        }
        const trimmedUrl = item.dataUrl.trim();
        const m = ATTACHMENT_PDF_DATA_URL_RE.exec(trimmedUrl);
        if (!m || m[1].length < 4) {
          throw problem(400, 'invalid', '첨부 PDF 형식이 올바르지 않아요.');
        }
        if (m[1].length > MAX_ATTACHMENT_PDF_B64) {
          throw problem(413, 'invalid', '첨부 PDF 크기가 허용 범위를 초과했어요.');
        }
        pdfBinaryCount += 1;
        if (pdfBinaryCount > 1) {
          throw problem(413, 'invalid', 'PDF 파일은 한 번에 최대 1개까지 첨부할 수 있어요.');
        }
        totalBinaryB64 += m[1].length;
        if (totalBinaryB64 > MAX_COMBINED_BINARY_B64) {
          throw problem(413, 'invalid', '첨부 파일 전체 크기가 허용 범위를 초과했어요.');
        }
        entry.dataUrl = trimmedUrl;
      }
      if (entry.dataUrl || entry.text || entry.summary) {
        out.push(entry);
      }
    }
  }
  return out;
}

function buildAttachmentTextExcerpts(attachments, maxChars = 3000) {
  if (!Array.isArray(attachments) || attachments.length === 0) return '';
  const chunks = [];
  for (const att of attachments) {
    const body = att.text || att.summary || '';
    if (!body) continue;
    chunks.push(`[${att.name}]\n${body}`);
  }
  return chunks.join('\n\n').slice(0, maxChars);
}

function sanitizeWebSearchHistory(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(-8)
    .filter((m) => m && typeof m.text === 'string' && m.text.trim())
    .map((m) => ({
      role: m.role === 'user' ? 'user' : 'agent',
      text: String(m.text)
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
        .trim()
        .slice(0, 800),
    }));
}

function extractReferralCode(raw) {
  if (typeof raw !== 'string') return null;
  let candidate = raw.trim();
  if (!candidate || candidate.length > 500) return null;

  if (/^https?:\/\//i.test(candidate)) {
    try {
      const parsed = new URL(candidate);
      candidate = parsed.searchParams.get('ref') || '';
    } catch {
      return null;
    }
  } else if (/[?&]?ref=/i.test(candidate)) {
    const match = /(?:^|[?&])ref=([^&#\s]+)/i.exec(candidate);
    if (!match) return null;
    try {
      candidate = decodeURIComponent(match[1]);
    } catch {
      candidate = match[1];
    }
  }

  const normalized = candidate.trim().toUpperCase();
  return REFERRAL_CODE_RE.test(normalized) ? normalized : null;
}

function resolveReservationAccountState(reservation) {
  const plan = reservation?.plan || 'free';
  const trial = Boolean(
    reservation?.trial ?? (reservation?.usagePeriod === 'trial' || reservation?.usage?.period === 'trial')
  );
  const isPaid = Boolean(reservation?.isPaid ?? ((plan === 'pro' || plan === 'max') && !trial));
  return { plan, isPaid, trial };
}

function referralClaimRejection(errorCode) {
  switch (errorCode) {
    case 'invalid_code':
      return { status: 400, error: 'invalid_code', code: 'invalid_code', message: '유효하지 않은 초대 코드예요.' };
    case 'self_referral':
      return { status: 400, error: 'self_referral', code: 'self_referral', message: '본인의 초대 코드는 등록할 수 없어요.' };
    case 'already_claimed':
      return { status: 409, error: 'already_claimed', code: 'already_claimed', message: '이미 초대 코드가 등록된 계정이에요.' };
    case 'already_paid':
      return { status: 409, error: 'already_paid', code: 'already_paid', message: '이미 유료 구독 이력이 있는 계정은 초대 코드를 등록할 수 없어요.' };
    default: {
      const safeCode = typeof errorCode === 'string' && errorCode.trim() ? errorCode.trim() : 'invalid_code';
      return { status: 400, error: safeCode, code: safeCode, message: '초대 코드를 등록하지 못했어요.' };
    }
  }
}

function sanitizeAttachmentsContext(raw) {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, 3000);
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
  const conversationHistory = Array.isArray(obs.conversationHistory)
    ? obs.conversationHistory
      .slice(-16)
      .filter((m) => m && typeof m.text === 'string' && m.text.trim())
      .map((m) => ({
        role: m.role === 'user' ? 'user' : 'agent',
        text: String(m.text).trim().slice(0, 1400),
      }))
    : [];
  const plan = Array.isArray(obs.plan) ? obs.plan.slice(0, 10) : null;
  const screenshotDetail = ['low', 'auto', 'high'].includes(obs.screenshotDetail) ? obs.screenshotDetail : null;
  const character = sanitizeCharacter(obs.character);
  const ariaTree = sanitizeAriaTree(obs.ariaTree);
  const stepDelta = sanitizeStepDelta(obs.stepDelta);
  const focusedRef = typeof obs.focusedRef === 'string'
    ? obs.focusedRef.trim().replace(/[\r\n\u0000-\u001F\u007F]+/g, '').slice(0, 32) || null
    : null;
  const viewportElementCount = sanitizeBoundedNonNegativeInt(obs.viewportElementCount, 1000);
  const stepNumber = sanitizeBoundedNonNegativeInt(obs.stepNumber, 2000);
  const vaultMatches = sanitizeVaultMatches(obs.vaultMatches);
  const siteMemory = sanitizeSiteMemory(obs.siteMemory);
  const attachments = sanitizeAttachments(obs.attachments, { allowPdfBinary: true, maxItems: MAX_ATTACHMENTS });
  const preferredTool = normalizePreferredTool(obs.preferredTool);
  const pageQuote = sanitizePageQuote(obs.pageQuote);
  const speechStyle = obs.speechStyle === 'casual' || obs.speechStyle === 'polite' ? obs.speechStyle : null;
  const interactiveCount = sanitizeBoundedNonNegativeInt(obs.interactiveCount, 1000);
  const scrollPercent = (typeof obs.scrollPercent === 'number' && Number.isFinite(obs.scrollPercent))
    ? Math.max(0, Math.min(100, Math.round(obs.scrollPercent)))
    : null;

  return {
    goal,
    locale,
    mode,
    ...(speechStyle ? { speechStyle } : {}),
    ...(interactiveCount !== null ? { interactiveCount } : {}),
    url: typeof obs.url === 'string' ? obs.url.slice(0, 1024) : '',
    title: typeof obs.title === 'string' ? obs.title.slice(0, 300) : '',
    isRestrictedPage: Boolean(obs.isRestrictedPage),
    somActive: Boolean(obs.somActive),
    hasCanvas: Boolean(obs.hasCanvas),
    ...(screenshotDetail ? { screenshotDetail } : {}),
    viewport: obs.viewport && typeof obs.viewport === 'object'
      ? { width: Number(obs.viewport.width) || 0, height: Number(obs.viewport.height) || 0 }
      : null,
    scroll: obs.scroll && typeof obs.scroll === 'object' ? obs.scroll : null,
    ...(scrollPercent !== null ? { scrollPercent } : {}),
    ...(typeof obs.canScrollDown === 'boolean' ? { canScrollDown: obs.canScrollDown } : {}),
    ...(typeof obs.canScrollUp === 'boolean' ? { canScrollUp: obs.canScrollUp } : {}),
    activeModal: typeof obs.activeModal === 'string' ? obs.activeModal.slice(0, 300) : null,
    pageText: typeof obs.pageText === 'string' ? obs.pageText.slice(0, 6000) : '',
    ...(ariaTree ? { ariaTree } : {}),
    ...(stepDelta ? { stepDelta } : {}),
    ...(obs.focusedRef !== undefined ? { focusedRef } : {}),
    ...(viewportElementCount !== null ? { viewportElementCount } : {}),
    ...(stepNumber !== null ? { stepNumber } : {}),
    ...(vaultMatches.length ? { vaultMatches } : {}),
    ...(siteMemory ? { siteMemory } : {}),
    ...(attachments.length ? { attachments } : {}),
    ...(preferredTool ? { preferredTool } : {}),
    ...(pageQuote ? { pageQuote } : {}),
    elements,
    openTabs,
    stepHistory,
    userAnswers,
    ...(conversationHistory.length ? { conversationHistory } : {}),
    ...(character ? { character } : {}),
    ...(plan ? { plan } : {}),
    extractedData: typeof obs.extractedData === 'string' ? obs.extractedData.slice(0, 6000) : null,
    recoveryHint: typeof obs.recoveryHint === 'string' ? obs.recoveryHint.slice(0, 500) : null,
    loopWarning: typeof obs.loopWarning === 'string' ? obs.loopWarning.slice(0, 600) : null,
  };
}

function quotaErrorMessage(plan, usage, usagePeriod, reason = 'monthly_limit') {
  if (plan === 'free') {
    if (usagePeriod === 'day') return { quotaState: 'quota_exceeded', message: '오늘의 무료 사용량을 모두 사용했어요.' };
    return {
      quotaState: 'quota_exceeded',
      message: '이번 달 무료 작업 10건을 모두 사용했어요. Pro로 업그레이드하거나 추가 크레딧 팩으로 바로 이어갈 수 있어요.',
    };
  }
  if (usagePeriod === 'trial' || usage?.period === 'trial') {
    return {
      quotaState: 'quota_exceeded',
      message: '7일 무료 체험 사용량을 모두 사용했어요. Pro 또는 Max를 시작해 계속 이어갈 수 있어요.',
    };
  }
  const tierLabel = plan === 'max' ? 'Max' : 'Pro';
  if (reason === 'weekly_limit') {
    const weekLimit = usage?.weekly?.limit ?? usage?.limit;
    const limitText = Number.isFinite(weekLimit) ? `${Number(weekLimit).toLocaleString('ko-KR')} 크레딧` : '주간 크레딧';
    return {
      quotaState: 'insufficient_credits',
      message: `이번 주 ${tierLabel} 크레딧(${limitText})을 모두 사용했어요. 자동 초과 과금 없이 멈췄으며, 추가 크레딧 팩으로 바로 이어갈 수 있어요.`,
    };
  }
  const monthLimit = usage?.monthly?.limit ?? usage?.limit;
  const monthUsed = usage?.monthly?.used ?? usage?.used ?? 0;
  const limitText = Number.isFinite(monthLimit) ? `${Number(monthLimit).toLocaleString('ko-KR')} 크레딧` : '월간 크레딧';
  if ((usage?.unit === 'credits' || usage?.unit === 'krw') && Number.isFinite(monthLimit) && monthUsed >= monthLimit) {
    return {
      quotaState: 'insufficient_credits',
      message: `이번 달 ${tierLabel} 크레딧(${limitText})을 모두 사용했어요. 자동 초과 과금 없이 멈췄으며, 추가 크레딧 팩으로 바로 이어갈 수 있어요.`,
    };
  }
  return {
    quotaState: 'insufficient_credits',
    message: '남은 크레딧으로 이번 단계를 진행하기 어려워요. 추가 요금 없이 멈췄어요.',
  };
}

function concurrencyErrorMessage(plan, maxConcurrentTasks = 1) {
  if (plan === 'free') {
    return '무료 이용권은 한 번에 1개의 작업만 실행할 수 있어요. 현재 작업을 마치거나 Pro(2탭)·Max(6탭)로 업그레이드하면 여러 탭에서 동시에 돌릴 수 있어요.';
  }
  if (plan === 'pro') {
    return `Pro 이용권은 동시에 최대 ${maxConcurrentTasks}개 탭까지 실행할 수 있어요. 다른 작업이 끝난 뒤 이어서 실행하거나 Max(최대 6개 탭)로 업그레이드해 보세요.`;
  }
  return `동시에 최대 ${maxConcurrentTasks}개의 작업까지 실행할 수 있어요. 다른 작업이 끝난 뒤 이어서 실행해 주세요.`;
}

function featurePaywallMessage(feature, locale = 'ko') {
  const isEn = locale === 'en';
  if (feature === 'background_task') {
    return isEn
      ? 'Free includes 1 background task per day. Upgrade to Pro or Max for unlimited background tasks.'
      : '무료 이용권은 하루 1건의 백그라운드 작업을 사용할 수 있어요. Pro/Max로 업그레이드하면 무제한으로 실행할 수 있어요.';
  }
  if (feature === 'light_file') {
    return isEn
      ? 'You have used your 1 free file download. Upgrade to Pro or Max for unlimited file creation.'
      : '무료 체험 파일 생성(1회)을 이미 사용했어요. Pro/Max로 업그레이드하면 파일을 무제한으로 만들 수 있어요.';
  }
  if (feature === 'rich_file') {
    return isEn
      ? 'Excel, Word, PDF, and chart generation requires Pro or Max. Start your 7-day free trial or upgrade to unlock it.'
      : '엑셀·워드·PDF·차트 파일 생성은 Pro/Max 전용 기능이에요. 7일 무료 체험 또는 Pro 업그레이드로 바로 사용해 보세요.';
  }
  return isEn
    ? 'AI image generation requires Pro or Max. Start your 7-day free trial or upgrade to unlock it.'
    : 'AI 이미지 생성은 Pro/Max 전용 기능이에요. 7일 무료 체험 또는 Pro 업그레이드로 바로 사용해 보세요.';
}

function defaultFeatureDenyReason(feature) {
  if (feature === 'background_task') return 'background_daily_limit';
  if (feature === 'light_file') return 'free_light_file_limit';
  return 'pro_feature_required';
}

function paywallRequiredResponse(json, feature, quotaRes, locale = 'ko') {
  const { plan, isPaid, trial } = resolveReservationAccountState(quotaRes);
  return json({
    code: 'paywall_required',
    quotaState: 'quota_exceeded',
    feature,
    plan,
    isPaid,
    trial,
    requiresUpgrade: true,
    reason: quotaRes?.reason || defaultFeatureDenyReason(feature),
    used: quotaRes?.used ?? 0,
    limit: quotaRes?.limit ?? 0,
    message: featurePaywallMessage(feature, locale),
  }, 402);
}

function throwReservationError(reservation, duplicateMessage = '이미 처리한 요청이에요.', env = null) {
  if (reservation?.reason === 'duplicate') throw problem(409, 'duplicate', duplicateMessage);
  if (reservation?.reason === 'task_mismatch') throw problem(409, 'task_mismatch', '새 요청은 새 작업으로 시작해 주세요.');
  if (reservation?.reason === 'task_limit') throw problem(429, 'task_limit', '한 작업의 최대 단계 수에 도달했어요.');
  if (reservation?.reason === 'concurrency_limit') {
    throw problem(429, 'concurrency_limit', concurrencyErrorMessage(reservation.plan, reservation.maxConcurrentTasks));
  }
  if (reservation?.reason === 'weekly_limit' || reservation?.reason === 'monthly_limit') {
    const reason = reservation.reason;
    const { plan, isPaid, trial } = resolveReservationAccountState(reservation);
    const info = quotaErrorMessage(plan, reservation.usage, reservation.usagePeriod, reason);
    const resetsAt = reservation.resetsAt
      || (reason === 'monthly_limit' ? reservation.monthlyResetsAt : reservation.weeklyResetsAt)
      || reservation.usage?.resetsAt
      || null;
    const extraCredits = Number.isFinite(reservation.extraCredits)
      ? reservation.extraCredits
      : (Number.isFinite(reservation.usage?.extraCredits) ? reservation.usage.extraCredits : 0);
    const topupPacks = typeof env === 'function'
      ? getTopupPacksCatalog({ plan, isPaid, trial }, env)
      : [];
    throw problem(429, reason, info.message, {
      quotaState: info.quotaState,
      reason,
      usagePeriod: reason === 'weekly_limit' ? 'week' : (reservation.usagePeriod || 'month'),
      limitingBucket: reason === 'weekly_limit' ? 'week' : (reservation.limitingBucket || 'month'),
      plan,
      isPaid,
      trial,
      resetsAt,
      ...(reservation.weeklyResetsAt ? { weeklyResetsAt: reservation.weeklyResetsAt } : {}),
      ...(reservation.monthlyResetsAt ? { monthlyResetsAt: reservation.monthlyResetsAt } : {}),
      weekly: reservation.usage?.weekly || null,
      monthly: reservation.usage?.monthly || null,
      extraCredits,
      topupPacks,
      ...(plan === 'free' || trial ? { requiresUpgrade: true, feature: trial ? 'trial_limit' : 'free_limit' } : {}),
    });
  }
  throw problem(503, 'network', '이용 권한을 확인하지 못했어요.');
}

function sanitizeConversationMessages(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(-40)
    .filter((m) => m && typeof m.text === 'string' && m.text.trim())
    .map((m) => ({
      role: m.role === 'user' ? 'user' : 'agent',
      text: String(m.text).slice(0, 4000),
      ...(Array.isArray(m.sources) ? { sources: m.sources.slice(0, 6) } : {}),
      ...(Number.isFinite(m.ts) ? { ts: m.ts } : {}),
    }));
}

export function createHandler(env, send = fetch) {
  const db = createSupabase(env, send);
  const allowedOrigins = new Set([EXTENSION_ORIGIN]);
  const storeId = env('YOGI_WEBSTORE_EXTENSION_ID')?.trim();
  if (/^[a-p]{32}$/.test(storeId || '')) {
    allowedOrigins.add('chrome-extension://' + storeId);
  }
  const wakeCheckHitsByUser = new Map();
  const voicePreviewHitsByUser = new Map();
  const rawWakeCap = Number(env('YOGI_WAKE_CHECK_PER_MIN'));
  const wakeCheckPerMinuteCap = Number.isInteger(rawWakeCap) && rawWakeCap > 0 ? rawWakeCap : 20;

  function enforceWakeCheckRateLimit(userId) {
    const now = Date.now();
    const cutoff = now - 60_000;
    if (wakeCheckHitsByUser.size > 1000) {
      for (const [uid, times] of wakeCheckHitsByUser.entries()) {
        const active = times.filter((ts) => ts > cutoff);
        if (active.length) wakeCheckHitsByUser.set(uid, active);
        else wakeCheckHitsByUser.delete(uid);
      }
    }
    const existing = (wakeCheckHitsByUser.get(userId) || []).filter((ts) => ts > cutoff);
    if (existing.length >= wakeCheckPerMinuteCap) {
      wakeCheckHitsByUser.set(userId, existing);
      throw problem(429, 'rate_limited', '음성 호출 확인 요청이 잠시 너무 많아요. 잠시 후 다시 시도해 주세요.');
    }
    existing.push(now);
    wakeCheckHitsByUser.set(userId, existing);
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
          'access-control-allow-methods': 'GET, POST, OPTIONS',
          'access-control-allow-headers': 'authorization, apikey, content-type',
        },
      });
    }

    let pathname = '';
    try {
      pathname = new URL(request.url).pathname.replace(/\/+$/, '');
    } catch {
      pathname = '';
    }

    let routeAction = null;
    if (request.method === 'GET') {
      if (/(?:^|\/)v1\/status$/.test(pathname)) routeAction = 'status';
      else if (/(?:^|\/)v1\/referral$/.test(pathname)) routeAction = 'referral';
      else return json({ code: 'invalid', message: 'POST 요청이 필요해요.' }, 405);
    } else if (request.method === 'POST') {
      if (/(?:^|\/)v1\/referral\/claim$/.test(pathname)) routeAction = 'referral_claim';
      else if (/(?:^|\/)v1\/referral$/.test(pathname)) routeAction = 'referral';
      else if (/(?:^|\/)v1\/onboarding\/bonus$/.test(pathname)) routeAction = 'onboarding_bonus';
      else if (/(?:^|\/)v1\/status$/.test(pathname)) routeAction = 'status';
    } else {
      return json({ code: 'invalid', message: 'POST 요청이 필요해요.' }, 405);
    }

    try {
      const user = await db.googleUser(request.headers.get('authorization'));
      const body = request.method === 'POST' ? await readJsonBody(request) : {};
      const action = (routeAction === 'referral_claim' || routeAction === 'onboarding_bonus')
        ? routeAction
        : (body.action || routeAction);

      switch (action) {
        case 'status': {
          const status = await db.rpc('yogi_status', { p_user_id: user.userId });
          const catalog = buildOfferCatalog(env);
          const aiReady = Boolean(resolveOpenAIConfig(env, status?.plan || 'free'));
          const fallbackConcurrent = status.plan === 'max' ? 6 : (status.plan === 'pro' ? 2 : 1);
          const maxConcurrentTasks = Number.isInteger(status.maxConcurrentTasks)
            ? status.maxConcurrentTasks
            : fallbackConcurrent;
          const isPaidActive = Boolean(status.isPaid ?? (status.plan !== 'free' && !status.trial));
          const isProOrMaxOrTrial = Boolean(status.plan === 'pro' || status.plan === 'max' || status.trial);
          const monthlyBudgetKrw = Number.isInteger(status.monthlyBudgetKrw)
            ? status.monthlyBudgetKrw
            : (isPaidActive && (status.usage?.unit === 'krw' || status.usage?.unit === 'credits') && Number.isFinite(status.usage?.monthly?.limit ?? status.usage?.limit)
                ? Number(status.usage?.monthly?.limit ?? status.usage?.limit)
                : 0);
          const legacyProUpgradeAvailable = typeof status.legacyProUpgradeAvailable === 'boolean'
            ? status.legacyProUpgradeAvailable
            : Boolean(
                status.plan === 'pro' &&
                !status.trial &&
                monthlyBudgetKrw > 0 &&
                monthlyBudgetKrw < V22_PRICING.PRO.monthlyBudgetKrw
              );
          const extraCredits = Number.isFinite(status.usage?.extraCredits)
            ? status.usage.extraCredits
            : (Number.isFinite(status.extraCredits) ? status.extraCredits : 0);
          const extraCreditMicro = Number.isFinite(status.usage?.extraCreditMicro)
            ? status.usage.extraCreditMicro
            : (Number.isFinite(status.extraCreditMicro) ? status.extraCreditMicro : extraCredits * 1_000_000);
          const topupPacks = getTopupPacksCatalog(
            { plan: status.plan, isPaid: isPaidActive, trial: Boolean(status.trial) },
            env
          );
          const rawQuotas = status.quotas && typeof status.quotas === 'object' ? status.quotas : null;
          const quotas = {
            backgroundUsedToday: Number.isInteger(rawQuotas?.backgroundUsedToday) ? rawQuotas.backgroundUsedToday : 0,
            backgroundDailyLimit: rawQuotas && 'backgroundDailyLimit' in rawQuotas
              ? rawQuotas.backgroundDailyLimit
              : (isProOrMaxOrTrial ? null : 1),
            lightFilesUsed: Number.isInteger(rawQuotas?.lightFilesUsed) ? rawQuotas.lightFilesUsed : 0,
            lightFilesLimit: rawQuotas && 'lightFilesLimit' in rawQuotas
              ? rawQuotas.lightFilesLimit
              : (isProOrMaxOrTrial ? null : 1),
            imageGenAllowed: typeof rawQuotas?.imageGenAllowed === 'boolean'
              ? rawQuotas.imageGenAllowed
              : isProOrMaxOrTrial,
            codeInterpreterAllowed: typeof rawQuotas?.codeInterpreterAllowed === 'boolean'
              ? rawQuotas.codeInterpreterAllowed
              : isProOrMaxOrTrial,
          };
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
            billingMonths: status.billingMonths ?? null,
            provider: status.provider || null,
            currency: status.currency || null,
            proUntil: status.proUntil,
            cancelAtPeriodEnd: Boolean(status.cancelAtPeriodEnd),
            customPetsEnabled: Boolean(status.customPetsEnabled ?? (status.plan === 'pro' || status.plan === 'max')),
            monthlyBudgetKrw,
            legacyProUpgradeAvailable,
            quotas,
            usagePeriod: status.usagePeriod,
            maxSteps: status.maxSteps,
            maxModelCalls: status.maxModelCalls,
            maxConcurrentTasks,
            voiceCaps: status.voiceCaps || (
              status.plan === 'max'
                ? V22_PRICING.MAX.voiceCaps
                : (status.plan === 'pro' ? V22_PRICING.PRO.voiceCaps : V22_PRICING.FREE.voiceCaps)
            ),
            profile: status.profile || {
              goalTag: null,
              completedTasksCount: 0,
              exitOfferShownAt: null,
              trialReminderDismissedAt: null,
              characterName: null,
              savedConversationsCount: 0,
            },
            usage: {
              unit: status.usage.unit,
              used: status.usage.used,
              limit: status.usage.limit,
              resetsAt: status.usage.resetsAt,
              ...(status.usage.period ? { period: status.usage.period } : {}),
              ...(status.usage.weekly ? { weekly: status.usage.weekly } : {}),
              ...(status.usage.monthly ? { monthly: status.usage.monthly } : {}),
              extraCredits,
              extraCreditMicro,
              ...(status.usage.usedMicroKrw !== undefined ? { usedMicroKrw: status.usage.usedMicroKrw } : {}),
              ...(status.usage.limitMicroKrw !== undefined ? { limitMicroKrw: status.usage.limitMicroKrw } : {}),
            },
            extraCredits,
            extraCreditMicro,
            topupPacks,
            offers: catalog.sales.map(publicOffer),
            trials: status.trialEligible ? catalog.trials : [],
            pricing: {
              freeMonthlyTasks: PRESERVED_PRICING.FREE_MONTHLY_TASKS,
              proMonthlyPriceKrw: V22_PRICING.PRO.monthlyPriceKrw,
              proAnnualPriceKrw: V22_PRICING.PRO.annualPriceKrw,
              proMonthlyBudgetKrw: V22_PRICING.PRO.monthlyBudgetKrw,
              proMonthlyCredits: V22_PRICING.PRO.monthlyBudgetKrw,
              proWeeklyCredits: Math.floor(V22_PRICING.PRO.monthlyBudgetKrw / 4),
              proMonthlyPriceUsdCents: V22_PRICING.PRO.monthlyPriceUsdCents,
              proAnnualPriceUsdCents: V22_PRICING.PRO.annualPriceUsdCents,
              maxMonthlyPriceKrw: V22_PRICING.MAX.monthlyPriceKrw,
              maxAnnualPriceKrw: V22_PRICING.MAX.annualPriceKrw,
              maxMonthlyBudgetKrw: V22_PRICING.MAX.monthlyBudgetKrw,
              maxMonthlyCredits: V22_PRICING.MAX.monthlyBudgetKrw,
              maxWeeklyCredits: Math.floor(V22_PRICING.MAX.monthlyBudgetKrw / 4),
              maxMonthlyPriceUsdCents: V22_PRICING.MAX.monthlyPriceUsdCents,
              maxAnnualPriceUsdCents: V22_PRICING.MAX.annualPriceUsdCents,
            },
            clientVersion: {
              latest: env('YOGI_LATEST_EXTENSION_VERSION')?.trim() || DEFAULT_LATEST_EXTENSION_VERSION,
              updateUrl: CHROME_WEB_STORE_URL,
            },
            aiReady,
            voiceReady: Boolean(env('YOGI_MODEL_API_KEY')?.trim()),
          });
        }

        case 'onboarding_bonus': {
          const result = await db.rpc('yogi_claim_onboarding_bonus', { p_user_id: user.userId });
          if (result?.reason === 'first_task_required') {
            throw problem(409, 'first_task_required', '첫 작업을 마친 뒤에 환영 보너스를 받을 수 있어요.');
          }
          const granted = Boolean(result?.granted);
          const bonusCredits = Number.isFinite(result?.bonusCredits) ? Number(result.bonusCredits) : (granted ? 300 : 0);
          return json({
            ok: true,
            granted,
            bonusCredits,
            ...(result?.alreadyClaimed ? { alreadyClaimed: true } : {}),
          });
        }

        case 'referral':
        case 'referral_summary':
        case 'get_referral': {
          const summary = await db.rpc('yogi_get_or_create_referral_summary', { p_user_id: user.userId });
          const code = typeof summary?.code === 'string' ? summary.code : '';
          const inviteUrl = typeof summary?.inviteUrl === 'string' && summary.inviteUrl
            ? summary.inviteUrl
            : (code ? `https://yogi-yogi.vercel.app/?ref=${encodeURIComponent(code)}` : '');
          const qualifiedCount = Number.isInteger(summary?.qualifiedCount) ? summary.qualifiedCount : 0;
          const pendingCount = Number.isInteger(summary?.pendingCount) ? summary.pendingCount : 0;
          const totalEarnedCredits = Number.isFinite(summary?.totalEarnedCredits) ? Number(summary.totalEarnedCredits) : 0;
          const nextMilestone = summary?.nextMilestone !== undefined
            ? summary.nextMilestone
            : (qualifiedCount < 5
                ? { target: 5, rewardCredits: 18900, remaining: 5 - qualifiedCount }
                : (qualifiedCount < 10
                    ? { target: 10, rewardCredits: 226800, remaining: 10 - qualifiedCount }
                    : null));
          const milestones = summary?.milestones && typeof summary.milestones === 'object'
            ? {
                fiveReached: Boolean(summary.milestones.fiveReached),
                tenReached: Boolean(summary.milestones.tenReached),
              }
            : {
                fiveReached: qualifiedCount >= 5,
                tenReached: qualifiedCount >= 10,
              };
          return json({
            code,
            inviteUrl,
            qualifiedCount,
            pendingCount,
            totalEarnedCredits,
            nextMilestone,
            milestones,
            referredByCode: typeof summary?.referredByCode === 'string' && summary.referredByCode
              ? summary.referredByCode
              : null,
          });
        }

        case 'referral_claim':
        case 'claim_referral': {
          const extractedCode = extractReferralCode(body.code ?? body.inviteUrl ?? body.url);
          if (!extractedCode) {
            return json({
              ok: false,
              error: 'invalid_code',
              code: 'invalid_code',
              message: '유효한 초대 코드를 입력해 주세요.',
            }, 400);
          }
          const claimed = await db.rpc('yogi_claim_referral', {
            p_referred_user_id: user.userId,
            p_code: extractedCode,
          });
          if (claimed?.ok === true) {
            return json({
              ok: true,
              claimed: true,
              code: typeof claimed.code === 'string' && claimed.code ? claimed.code : extractedCode,
            }, 200);
          }
          const rej = referralClaimRejection(claimed?.error);
          return json({
            ok: false,
            error: rej.error,
            code: rej.code,
            message: rej.message,
          }, rej.status);
        }

        case 'check_feature_quota': {
          const feature = typeof body.feature === 'string' ? body.feature.trim() : '';
          if (!FEATURE_QUOTA_NAMES.has(feature)) {
            throw problem(400, 'invalid', '지원하지 않는 기능이에요.');
          }
          const locale = body.locale === 'en' ? 'en' : 'ko';
          const quota = await db.rpc('yogi_consume_feature_quota', {
            p_user_id: user.userId,
            p_feature: feature,
            p_consume: body.consume !== false,
          });
          if (quota?.allowed !== true) {
            return paywallRequiredResponse(json, feature, quota, locale);
          }
          return json({
            allowed: true,
            feature,
            plan: quota.plan || 'free',
            used: quota.used ?? 0,
            limit: quota.limit ?? null,
          });
        }

        case 'generate_image': {
          const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
          if (!prompt || prompt.length > 2000) {
            throw problem(400, 'invalid', '이미지 생성 프롬프트를 확인해 주세요.');
          }
          const size = body.size === undefined ? '1024x1024' : String(body.size).trim();
          if (!IMAGE_SIZES.has(size)) {
            throw problem(400, 'invalid', '지원하지 않는 이미지 크기예요.');
          }
          const quality = body.quality === undefined ? 'medium' : String(body.quality).trim();
          if (!IMAGE_QUALITIES.has(quality)) {
            throw problem(400, 'invalid', '지원하지 않는 이미지 품질 설정이에요.');
          }
          const locale = body.locale === 'en' ? 'en' : 'ko';

          const quota = await db.rpc('yogi_consume_feature_quota', {
            p_user_id: user.userId,
            p_feature: 'image_generation',
            p_consume: true,
          });
          if (quota?.allowed !== true) {
            return paywallRequiredResponse(json, 'image_generation', quota, locale);
          }

          const activeConfig = resolveOpenAIConfig(env, quota.plan || 'pro');
          if (!activeConfig) {
            throw problem(503, 'setup', '운영자가 OpenAI API 설정을 확인해야 해요.');
          }

          const imageCostMicro = resolveImageGenCostMicro(env);
          const taskId = typeof body.taskId === 'string' && UUID_RE.test(body.taskId.trim())
            ? body.taskId.trim()
            : crypto.randomUUID();
          const observationId = typeof body.observationId === 'string' && UUID_RE.test(body.observationId.trim())
            ? body.observationId.trim()
            : crypto.randomUUID();
          const goal = typeof body.goal === 'string' && body.goal.trim()
            ? body.goal.trim().slice(0, 2000)
            : prompt;

          const reservation = await db.rpc('yogi_reserve_step', {
            p_user_id: user.userId,
            p_task_id: taskId,
            p_observation_id: observationId,
            p_goal_hash: await sha256Hex(goal),
            p_reserve_micro_krw: imageCostMicro,
            p_min_micro_krw: imageCostMicro,
          });
          if (reservation?.allowed !== true) {
            throwReservationError(reservation, '이미 처리한 이미지 생성 요청이에요.', env);
          }

          let settledOrRolledBack = false;
          const rollback = async () => {
            if (settledOrRolledBack) return;
            settledOrRolledBack = true;
            await db.rpc('yogi_rollback_step', { p_user_id: user.userId, p_observation_id: observationId }).catch(() => {});
          };
          const settle = async (_usage, actualMicro = imageCostMicro) => {
            if (settledOrRolledBack) return;
            settledOrRolledBack = true;
            const rawCharge = Number.isSafeInteger(actualMicro) && actualMicro >= 0 ? actualMicro : imageCostMicro;
            const isCreditMetered = reservation.unit === 'krw' || reservation.unit === 'credits';
            const capped = isCreditMetered
              ? Math.min(rawCharge, Number.isSafeInteger(reservation.reservedMicroKrw) ? reservation.reservedMicroKrw : rawCharge)
              : 0;
            await db.rpc('yogi_settle_step', {
              p_user_id: user.userId,
              p_observation_id: observationId,
              p_actual_micro_krw: capped,
            }).catch(() => {});
          };

          try {
            const imgRes = await runImageGeneration({
              config: activeConfig,
              prompt,
              size,
              quality,
              send,
              signal: request.signal,
              billing: { settle, rollback },
            });
            if (!settledOrRolledBack) {
              await settle(imgRes.usage, imageCostMicro);
            }
            return json({
              imageDataUrl: imgRes.imageDataUrl,
              revisedPrompt: imgRes.revisedPrompt,
              mimeType: imgRes.mimeType,
              filename: imgRes.filename,
              usage: imgRes.usage,
              plan: reservation.plan,
            });
          } catch (err) {
            if (!request.signal.aborted) {
              await rollback();
            }
            throw err;
          }
        }

        case 'code_interpreter': {
          const task = typeof body.task === 'string' ? body.task.trim() : '';
          if (!task || task.length > 4000) {
            throw problem(400, 'invalid', '파일 생성 요청 내용을 확인해 주세요.');
          }
          const outputFormat = body.outputFormat === undefined ? 'xlsx' : String(body.outputFormat).trim().toLowerCase();
          if (!RICH_FILE_FORMATS.has(outputFormat)) {
            throw problem(400, 'invalid', '지원하지 않는 파일 형식이에요.');
          }
          const rawDataSummary = typeof body.dataSummary === 'string' ? body.dataSummary.trim() : '';
          const ciAttachments = sanitizeAttachments(body.attachments, { allowPdfBinary: false, maxItems: MAX_ATTACHMENTS });
          const attachmentExcerpts = buildAttachmentTextExcerpts(ciAttachments, 12_000);
          const dataSummary = [rawDataSummary, attachmentExcerpts].filter(Boolean).join('\n\n').slice(0, 12_000);
          const locale = body.locale === 'en' ? 'en' : 'ko';

          const quota = await db.rpc('yogi_consume_feature_quota', {
            p_user_id: user.userId,
            p_feature: 'rich_file',
            p_consume: true,
          });
          if (quota?.allowed !== true) {
            return paywallRequiredResponse(json, 'rich_file', quota, locale);
          }

          const activeConfig = resolveOpenAIConfig(env, quota.plan || 'pro');
          if (!activeConfig) {
            throw problem(503, 'setup', '운영자가 OpenAI API 설정을 확인해야 해요.');
          }

          const sessionFeeMicro = resolveCodeInterpreterSessionMicro(env);
          const proPricingReady = Boolean(pricingSchedule(env, activeConfig.model));
          const tokenUpperHold = proPricingReady ? reserveCostMicro(env, activeConfig.model, 12_000, 2400) : 0;
          const tokenMinHold = proPricingReady ? reserveCostMicro(env, activeConfig.model, 1, PRESERVED_PRICING.MIN_OUTPUT_TOKENS) : 1;
          const upperHold = tokenUpperHold + sessionFeeMicro;
          const minHold = tokenMinHold + sessionFeeMicro;

          const taskId = typeof body.taskId === 'string' && UUID_RE.test(body.taskId.trim())
            ? body.taskId.trim()
            : crypto.randomUUID();
          const observationId = typeof body.observationId === 'string' && UUID_RE.test(body.observationId.trim())
            ? body.observationId.trim()
            : crypto.randomUUID();
          const goal = typeof body.goal === 'string' && body.goal.trim()
            ? body.goal.trim().slice(0, 2000)
            : task;

          const reservation = await db.rpc('yogi_reserve_step', {
            p_user_id: user.userId,
            p_task_id: taskId,
            p_observation_id: observationId,
            p_goal_hash: await sha256Hex(goal),
            p_reserve_micro_krw: upperHold,
            p_min_micro_krw: minHold,
          });
          if (reservation?.allowed !== true) {
            throwReservationError(reservation, '이미 처리한 파일 생성 요청이에요.', env);
          }

          let settledOrRolledBack = false;
          const rollback = async () => {
            if (settledOrRolledBack) return;
            settledOrRolledBack = true;
            await db.rpc('yogi_rollback_step', { p_user_id: user.userId, p_observation_id: observationId }).catch(() => {});
          };
          const settle = async (usage) => {
            if (settledOrRolledBack) return;
            settledOrRolledBack = true;
            const tokenMicro = usage ? (actualCostMicro(env, activeConfig.model, usage) ?? 0) : 0;
            const rawCharge = tokenMicro + sessionFeeMicro;
            const isCreditMetered = reservation.unit === 'krw' || reservation.unit === 'credits';
            const capped = isCreditMetered
              ? Math.min(rawCharge, Number.isSafeInteger(reservation.reservedMicroKrw) ? reservation.reservedMicroKrw : rawCharge)
              : 0;
            await db.rpc('yogi_settle_step', {
              p_user_id: user.userId,
              p_observation_id: observationId,
              p_actual_micro_krw: capped,
            }).catch(() => {});
          };

          try {
            const ciRes = await runCodeInterpreter({
              config: activeConfig,
              task,
              outputFormat,
              dataSummary,
              locale,
              send,
              signal: request.signal,
              billing: { settle, rollback },
            });
            if (!settledOrRolledBack) {
              await settle(ciRes.usage);
            }
            return json({
              summary: ciRes.summary,
              files: ciRes.files,
              usage: ciRes.usage,
              plan: reservation.plan,
            });
          } catch (err) {
            if (!request.signal.aborted) {
              await rollback();
            }
            throw err;
          }
        }

        case 'checkout': {
          const tier = body.tier === 'max' ? 'max' : 'pro';
          const months = body.months === 12 ? 12 : 1;
          const currency = body.currency === 'USD' ? 'USD' : 'KRW';
          const applyExitOffer = Boolean(body.applyExitOffer);
          const catalog = buildOfferCatalog(env);
          const sale = catalog.sales.find((s) => s.tier === tier && s.months === months && s.currency === currency);
          if (!sale) {
            throw problem(503, 'store_unavailable', currency === 'USD'
              ? 'Global USD checkout is being prepared. Please try again shortly.'
              : '지금은 해당 구독 상품 결제를 준비 중이에요.');
          }
          if (currency === 'KRW' && body.expectedPriceKrw !== undefined && body.expectedPriceKrw !== sale.amount) {
            throw problem(409, 'price_changed', '구독 요금이 변경되었어요. 화면을 새로고침한 뒤 다시 시도해 주세요.');
          }
          if (body.expectedPriceMinor !== undefined && body.expectedPriceMinor !== sale.priceMinor) {
            throw problem(409, 'price_changed', '구독 요금이 변경되었어요. 화면을 새로고침한 뒤 다시 시도해 주세요.');
          }
          if (body.expectedBudgetKrw !== undefined && body.expectedBudgetKrw !== sale.monthlyBudget) {
            throw problem(409, 'price_changed', '월간 크레딧 한도 조건이 변경되었어요. 다시 확인해 주세요.');
          }

          const quote = await db.rpc('yogi_create_checkout', {
            p_user_id: user.userId,
            p_tier: sale.tier,
            p_product_id: sale.productId,
            p_price_krw: sale.priceKrw,
            p_monthly_budget_krw: sale.monthlyBudget,
            p_billing_months: sale.months,
            p_provider: sale.provider,
            p_currency: sale.currency,
            p_price_minor: sale.priceMinor,
            p_allow_cycle_switch: Boolean(body.allowCycleSwitch),
          });
          if (quote?.error === 'already_pro') {
            throw problem(409, 'already_pro', '이미 해당 유료 이용권을 사용 중이에요.');
          }
          if (!UUID_RE.test(quote?.ref || '')) {
            throw problem(503, 'setup', '결제 링크를 생성하지 못했어요.');
          }

          if (sale.provider === 'polar') {
            const checkoutUrl = await createPolarCheckoutSession({
              env,
              send,
              sale,
              orderRef: quote.ref,
              user,
              applyExitOffer,
              signal: request.signal,
            });
            return json({
              url: checkoutUrl,
              offer: publicOffer(sale),
            });
          }

          const baseCheckout = (applyExitOffer && sale.discountUrl) ? sale.discountUrl : sale.url;
          const checkoutUrl = new URL(baseCheckout.href);
          checkoutUrl.searchParams.set('ref', quote.ref);
          return json({
            url: checkoutUrl.href,
            offer: publicOffer(sale),
          });
        }

        case 'topup_checkout': {
          const packSize = body.packSize === 'large' ? 'large' : (body.packSize === 'small' ? 'small' : '');
          if (!packSize) {
            throw problem(400, 'invalid', '추가 크레딧 팩 크기를 확인해 주세요.');
          }
          const currency = body.currency === 'USD' ? 'USD' : 'KRW';
          // Always resolve user's authoritative plan on the server (never trust client-supplied plan/packId)
          const status = await db.rpc('yogi_status', { p_user_id: user.userId });
          const isPaidActive = Boolean(status?.isPaid && !status?.trial && (status.plan === 'pro' || status.plan === 'max'));
          const offer = resolveTopupOffer(
            { plan: status?.plan || 'free', isPaid: isPaidActive, trial: Boolean(status?.trial) },
            packSize,
            currency,
            env
          );
          if (!offer) {
            throw problem(503, 'store_unavailable', currency === 'USD'
              ? 'Global USD credit pack checkout is being prepared. Please try again shortly.'
              : '지금은 추가 크레딧 팩 결제를 준비 중이에요.');
          }

          const quote = await db.rpc('yogi_create_topup_checkout', {
            p_user_id: user.userId,
            p_pack_id: offer.packId,
            p_product_id: offer.productId,
            p_price_krw: offer.priceKrw,
            p_credit_grant_micro: offer.creditGrantMicro,
            p_provider: offer.provider,
            p_currency: offer.currency,
            p_price_minor: offer.priceMinor,
          });
          if (!UUID_RE.test(quote?.ref || '')) {
            throw problem(503, 'setup', '추가 크레딧 결제 링크를 생성하지 못했어요.');
          }

          const packSummary = {
            packId: offer.packId,
            size: offer.size,
            tierGroup: offer.tierGroup,
            credits: offer.credits,
            creditGrantMicro: offer.creditGrantMicro,
            currency: offer.currency,
            provider: offer.provider,
            priceMinor: offer.priceMinor,
            priceKrw: offer.priceKrw,
          };

          if (offer.provider === 'polar') {
            const checkoutUrl = await createPolarCheckoutSession({
              env,
              send,
              sale: offer,
              orderRef: quote.ref,
              user,
              applyExitOffer: false,
              signal: request.signal,
            });
            return json({ url: checkoutUrl, pack: packSummary });
          }

          const checkoutUrl = new URL(offer.url.href);
          checkoutUrl.searchParams.set('ref', quote.ref);
          return json({ url: checkoutUrl.href, pack: packSummary });
        }

        case 'start_trial': {
          const catalog = buildOfferCatalog(env);
          const reqTier = body.tier === 'max' ? 'max' : 'pro';
          const trial = catalog.trials.find((t) =>
            t.tier === reqTier &&
            (body.days === undefined || t.days === body.days) &&
            (body.tasks === undefined || t.tasks === body.tasks)
          );
          if (!trial) throw problem(409, 'price_changed', '체험 조건을 다시 확인해 주세요.');
          const started = await db.rpc('yogi_start_trial', {
            p_user_id: user.userId,
            p_tier: trial.tier,
            p_days: trial.days,
            p_tasks: trial.tasks,
          });
          if (started !== true) throw problem(409, 'trial_used', '이미 체험을 이용한 계정이에요.');
          return json({ started: true, trial });
        }

        case 'billing_portal': {
          const status = await db.rpc('yogi_status', { p_user_id: user.userId });
          if (!status?.isPaid) {
            throw problem(404, 'no_subscription', '활성화된 유료 구독이 없어요.');
          }
          if (status.provider === 'polar') {
            let subscriptionId = typeof status.externalSubscriptionId === 'string'
              ? status.externalSubscriptionId.trim() || null
              : null;
            if (!subscriptionId) {
              try {
                const supabaseUrl = env('SUPABASE_URL')?.trim()?.replace(/\/+$/, '');
                const rawModern = env('SUPABASE_SECRET_KEYS');
                let secret = '';
                if (rawModern) {
                  try {
                    const parsed = JSON.parse(rawModern);
                    if (typeof parsed?.default === 'string' && parsed.default) secret = parsed.default;
                  } catch {
                    if (typeof rawModern === 'string' && rawModern.trim()) secret = rawModern.trim();
                  }
                }
                if (!secret) secret = env('SUPABASE_SERVICE_ROLE_KEY')?.trim() || '';
                if (supabaseUrl && secret) {
                  const restHeaders = {
                    apikey: secret,
                    'Accept-Profile': 'yogi',
                  };
                  if (!secret.startsWith('sb_secret_')) restHeaders.authorization = 'Bearer ' + secret;
                  const entRes = await send(
                    `${supabaseUrl}/rest/v1/entitlements?user_id=eq.${encodeURIComponent(user.userId)}&select=external_subscription_id`,
                    {
                      method: 'GET',
                      headers: restHeaders,
                      redirect: 'error',
                      cache: 'no-store',
                      signal: request.signal
                        ? AbortSignal.any([request.signal, AbortSignal.timeout(8_000)])
                        : AbortSignal.timeout(8_000),
                    }
                  );
                  if (entRes.ok) {
                    const rows = await entRes.json().catch(() => null);
                    const row = Array.isArray(rows) ? rows[0] : rows;
                    if (typeof row?.external_subscription_id === 'string' && row.external_subscription_id.trim()) {
                      subscriptionId = row.external_subscription_id.trim();
                    }
                  }
                }
              } catch {
                // Best-effort lookup; Polar portal helper falls back to external_customer_id / email
              }
            }
            const portal = await createPolarCustomerPortalSession({
              env,
              send,
              user,
              subscriptionId,
              signal: request.signal,
            });
            return json(portal);
          }
          return json({
            url: resolveGroblePortalUrl(env),
            provider: 'groble',
          });
        }

        case 'history_list': {
          const limit = Number.isInteger(body.limit) ? Math.min(100, Math.max(1, body.limit)) : 50;
          const query = typeof body.query === 'string' ? body.query.trim().slice(0, 120) : null;
          const items = await db.rpc('yogi_list_conversations', {
            p_user_id: user.userId,
            p_limit: limit,
            p_query: query,
          });
          return json({ conversations: Array.isArray(items) ? items : [] });
        }

        case 'history_save': {
          const id = typeof body.id === 'string' ? body.id.trim() : '';
          if (!UUID_RE.test(id)) throw problem(400, 'invalid', '대화 식별자가 올바르지 않아요.');
          const saved = await db.rpc('yogi_upsert_conversation', {
            p_user_id: user.userId,
            p_conversation_id: id,
            p_title: typeof body.title === 'string' ? body.title.trim().slice(0, 140) : '',
            p_tab_url: typeof body.tabUrl === 'string' ? body.tabUrl.slice(0, 500) : '',
            p_tab_title: typeof body.tabTitle === 'string' ? body.tabTitle.slice(0, 140) : '',
            p_status: typeof body.status === 'string' ? body.status.slice(0, 32) : 'done',
            p_summary: typeof body.summary === 'string' ? body.summary.slice(0, 600) : '',
            p_messages: sanitizeConversationMessages(body.messages),
            p_plan: Array.isArray(body.plan) ? body.plan.slice(0, 8) : null,
          });
          return json(saved || { ok: true, id });
        }

        case 'history_delete': {
          const id = typeof body.id === 'string' ? body.id.trim() : '';
          if (!UUID_RE.test(id)) throw problem(400, 'invalid', '대화 식별자가 올바르지 않아요.');
          const deleted = await db.rpc('yogi_delete_conversation', {
            p_user_id: user.userId,
            p_conversation_id: id,
          });
          return json({ deleted: Boolean(deleted) });
        }

        case 'profile_update': {
          const goalTag = ['automation', 'research', 'study', 'guide'].includes(body.goalTag) ? body.goalTag : null;
          const profile = await db.rpc('yogi_update_profile', {
            p_user_id: user.userId,
            p_goal_tag: goalTag,
            p_mark_exit_offer: Boolean(body.markExitOffer),
            p_dismiss_trial_reminder: Boolean(body.dismissTrialReminder),
            p_increment_completed: Boolean(body.incrementCompleted),
            p_character_name: typeof body.characterName === 'string' ? body.characterName.trim().slice(0, 24) : null,
          });
          return json({ profile });
        }

        case 'realtime_session': {
          const turboMode = Boolean(body.turboMode);
          const result = await mintRealtimeSession({
            env,
            db,
            send,
            userId: user.userId,
            body: { ...body, turboMode },
            signal: request.signal,
          });
          return json(result);
        }

        case 'voice_preview': {
          const result = await runVoicePreview({
            env,
            send,
            userId: user.userId,
            voice: body.voice,
            locale: body.locale,
            signal: request.signal,
            hitsByUser: voicePreviewHitsByUser,
          });
          return json(result);
        }

        case 'wake_check': {
          enforceWakeCheckRateLimit(user.userId);
          const activeConfig = resolveOpenAIConfig(env, 'free') || resolveOpenAIConfig(env, 'pro');
          if (!activeConfig) {
            throw problem(503, 'setup', '운영자가 OpenAI API 설정을 확인해야 해요.');
          }
          const locale = body.locale === 'en' ? 'en' : 'ko';
          const result = await runWakeWordCheck({
            config: activeConfig,
            audioBase64: body.audioBase64,
            mimeType: body.mimeType,
            locale,
            send,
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

          const conversationHistory = sanitizeWebSearchHistory(body.conversationHistory);
          const rawSearchAttachments = sanitizeAttachments(body.attachments, { allowPdfBinary: false, maxItems: MAX_ATTACHMENTS });
          const imageAttachments = rawSearchAttachments.filter((a) => a.kind === 'image' && a.dataUrl).slice(0, 2);
          let attachmentsContext = sanitizeAttachmentsContext(body.attachmentsContext);
          if (!attachmentsContext && rawSearchAttachments.length > 0) {
            attachmentsContext = buildAttachmentTextExcerpts(rawSearchAttachments, 3000);
          }
          const preferredTool = normalizePreferredTool(body.preferredTool);
          const pageQuote = sanitizePageQuote(body.pageQuote);

          const proConfig = resolveOpenAIConfig(env, 'pro');
          const freeConfig = resolveOpenAIConfig(env, 'free');
          if (!freeConfig && !proConfig) {
            throw problem(503, 'setup', '운영자가 OpenAI API 설정을 확인해야 해요.');
          }

          const estInputTokens = estimateWebSearchInputTokens({
            query,
            locale,
            conversationHistory,
            attachmentsContext,
            attachments: imageAttachments,
            pageQuote,
          });
          const proSearchModel = proConfig ? (proConfig.searchModel || proConfig.model) : null;
          const proSchedule = proConfig ? pricingSchedule(env, proSearchModel) : null;
          const proPricingReady = Boolean(proSchedule);
          const upperHold = proPricingReady
            ? reserveCostMicro(env, proSearchModel, Math.min(proSchedule.context, Math.max(1, estInputTokens)), 1600)
            : 0;
          const minHold = proPricingReady ? reserveCostMicro(env, proSearchModel, 1, PRESERVED_PRICING.MIN_OUTPUT_TOKENS) : 1;

          const reservation = await db.rpc('yogi_reserve_step', {
            p_user_id: user.userId,
            p_task_id: taskId,
            p_observation_id: observationId,
            p_goal_hash: await sha256Hex(goal),
            p_reserve_micro_krw: upperHold,
            p_min_micro_krw: minHold,
          });

          if (reservation?.allowed !== true) {
            throwReservationError(reservation, '이미 처리한 검색이에요.', env);
          }

          const activeConfig = reservation.plan === 'free' ? freeConfig : proConfig;
          if (!activeConfig) {
            await db.rpc('yogi_rollback_step', { p_user_id: user.userId, p_observation_id: observationId }).catch(() => {});
            throw problem(503, 'setup', 'AI 모델이 아직 준비되지 않았어요.');
          }

          const isCreditMetered = reservation.unit === 'krw' || reservation.unit === 'credits';
          const activeSearchModel = activeConfig.searchModel || activeConfig.model;
          const activeSchedule = pricingSchedule(env, activeSearchModel);
          let searchMaxOutputTokens = 1600;
          if (isCreditMetered && activeSchedule && Number.isFinite(reservation.reservedMicroKrw)) {
            const boundedInputTokens = Math.min(activeSchedule.context, Math.max(1, estInputTokens));
            const costFor = (outTokens) => reserveCostMicro(env, activeSearchModel, boundedInputTokens, outTokens);
            if (costFor(searchMaxOutputTokens) > reservation.reservedMicroKrw) {
              if (costFor(PRESERVED_PRICING.MIN_OUTPUT_TOKENS) > reservation.reservedMicroKrw) {
                await db.rpc('yogi_rollback_step', { p_user_id: user.userId, p_observation_id: observationId }).catch(() => {});
                const { plan, isPaid, trial } = resolveReservationAccountState(reservation);
                throw buildCreditLimitProblem(reservation, { plan, isPaid, trial, locale }, env);
              }
              let lo = PRESERVED_PRICING.MIN_OUTPUT_TOKENS;
              let hi = searchMaxOutputTokens;
              while (lo < hi) {
                const mid = Math.ceil((lo + hi) / 2);
                if (costFor(mid) <= reservation.reservedMicroKrw) lo = mid;
                else hi = mid - 1;
              }
              searchMaxOutputTokens = lo;
            }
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
            const rawCharge = Number.isSafeInteger(actualMicro) && actualMicro >= 0 ? actualMicro : 0;
            const charge = isCreditMetered && Number.isSafeInteger(reservation.reservedMicroKrw)
              ? Math.min(rawCharge, reservation.reservedMicroKrw)
              : rawCharge;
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
              searchContextSize: body.searchContextSize,
              maxOutputTokens: searchMaxOutputTokens,
              conversationHistory,
              attachmentsContext,
              attachments: imageAttachments,
              pageQuote,
              preferredTool,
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
          if (!observation.preferredTool) {
            const topTool = normalizePreferredTool(body.preferredTool);
            if (topTool) observation.preferredTool = topTool;
          }
          if (!observation.pageQuote) {
            const topQuote = sanitizePageQuote(body.pageQuote);
            if (topQuote) observation.pageQuote = topQuote;
          }
          const screenshot = validateScreenshot(body.screenshot);
          const turboMode = Boolean(body.turboMode ?? body.observation?.turboMode);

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
            if (reservation?.reason === 'task_limit') {
              throw problem(429, 'task_limit', '한 작업의 최대 단계 수에 도달했어요. 이어서 새 요청으로 맡겨 주세요.');
            }
            throwReservationError(reservation, '이미 처리한 단계예요.', env);
          }

          const isKrwMetered = reservation.unit === 'krw' || reservation.unit === 'credits';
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
                turboMode,
                availableMicroKrw: reservation.reservedMicroKrw,
                reservation,
                signal: request.signal,
              });
              const bounded = await db.rpc('yogi_bound_step', {
                p_user_id: user.userId,
                p_observation_id: observationId,
                p_bound_micro_krw: counted.boundMicroKrw,
              });
              if (bounded?.allowed !== true) {
                if (bounded?.reason === 'invalid') {
                  throw problem(409, 'reservation_invalid', '요청 예약을 확인할 수 없어 다시 시도해 주세요.');
                }
                const { plan, isPaid, trial } = resolveReservationAccountState(reservation);
                throw buildCreditLimitProblem(
                  { ...reservation, ...bounded },
                  { plan, isPaid, trial, locale: observation.locale },
                  env
                );
              }
            } catch (err) {
              await rollback();
              if (err?.status === 429 && (err?.quotaState === 'insufficient_credits' || err?.code === 'weekly_limit' || err?.code === 'monthly_limit')) {
                const { plan, isPaid, trial } = resolveReservationAccountState(reservation);
                if (!err.plan) err.plan = plan;
                if (err.isPaid === undefined) err.isPaid = isPaid;
                if (err.trial === undefined) err.trial = trial;
                if (!err.reason) err.reason = err.code || (reservation.limitingBucket === 'week' ? 'weekly_limit' : 'monthly_limit');
                if (!err.usagePeriod) err.usagePeriod = reservation.usagePeriod || (err.code === 'weekly_limit' ? 'week' : 'month');
                if (!err.resetsAt) err.resetsAt = err.code === 'weekly_limit' ? (reservation.weeklyResetsAt || reservation.resetsAt || null) : (reservation.monthlyResetsAt || reservation.resetsAt || null);
                if (!err.quotaState) err.quotaState = 'insufficient_credits';
                if (!Array.isArray(err.topupPacks)) err.topupPacks = getTopupPacksCatalog({ plan, isPaid, trial }, env);
              }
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
              turboMode,
              counted,
              billing: { settle, rollback },
              signal: request.signal,
            });
            if (!settledOrRolledBack) {
              await settle(null, 0);
            }
            const defaultConcurrent = reservation.plan === 'max' ? 6 : (reservation.plan === 'pro' ? 2 : 1);
            return json({
              action: stepResult.action,
              usedImage: stepResult.usedImage,
              plan: reservation.plan,
              maxSteps: reservation.maxSteps,
              maxConcurrentTasks: reservation.maxConcurrentTasks ?? defaultConcurrent,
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
        if (err.error) out.error = err.error;
        if (err.quotaState) out.quotaState = err.quotaState;
        if (err.reason) out.reason = err.reason;
        if (err.usagePeriod) out.usagePeriod = err.usagePeriod;
        if (err.limitingBucket) out.limitingBucket = err.limitingBucket;
        if (err.plan) out.plan = err.plan;
        if (err.isPaid !== undefined) out.isPaid = Boolean(err.isPaid);
        if (err.trial !== undefined) out.trial = Boolean(err.trial);
        if (err.resetsAt !== undefined) out.resetsAt = err.resetsAt;
        if (err.weeklyResetsAt !== undefined) out.weeklyResetsAt = err.weeklyResetsAt;
        if (err.monthlyResetsAt !== undefined) out.monthlyResetsAt = err.monthlyResetsAt;
        if (err.weekly !== undefined) out.weekly = err.weekly;
        if (err.monthly !== undefined) out.monthly = err.monthly;
        if (err.extraCredits !== undefined) out.extraCredits = err.extraCredits;
        if (Array.isArray(err.topupPacks)) out.topupPacks = err.topupPacks;
        if (err.requiresUpgrade !== undefined) out.requiresUpgrade = Boolean(err.requiresUpgrade);
        if (err.feature) out.feature = err.feature;
        return json(out, err.status);
      }
      return json({ code: 'network', message: '요기 서버와 연결하지 못했어요. 잠시 후 다시 시도해 주세요.' }, 503);
    }
  };
}
