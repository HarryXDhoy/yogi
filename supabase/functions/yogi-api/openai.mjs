// 100% OpenAI Responses API client with exact pre-step token counting,
// adaptive vision detail + reasoning effort, online web_search, and atomic cost settlement.
import { problem } from '../_shared/supabase.mjs';
import {
  PRESERVED_PRICING,
  actualCostMicro,
  buildCreditLimitProblem,
  pricingSchedule,
  reserveCostMicro,
  trimEnv,
} from './billing.mjs';
import {
  AGENT_TOOLS,
  TOOL_NAMES,
  buildDynamicTurnContext,
  buildStaticAgentInstructions,
  getToolsForBucket,
  normalizePreferredTool,
  resolveToolsetBucket,
} from './tools.mjs';

const MAX_RESPONSE_BYTES = 256 * 1024;
const MAX_IMAGE_RESPONSE_BYTES = 12 * 1024 * 1024;
const MAX_SITE_MEMORY_CHARS = 600;
const MAX_PAGE_QUOTE_TEXT_CHARS = 1200;
const MAX_PAGE_QUOTE_URL_CHARS = 500;
const MAX_PAGE_QUOTE_TITLE_CHARS = 200;
const MAX_ATTACHMENTS = 3;
const MAX_ATTACHMENT_NAME_CHARS = 140;
const MAX_ATTACHMENT_TEXT_CHARS = 18_000;
const MAX_ATTACHMENT_IMAGE_B64 = 1_800_000;
const MAX_ATTACHMENT_PDF_B64 = 4_200_000;
const MAX_COMBINED_BINARY_B64 = 4_500_000;
const IMAGE_DATA_URL_RE = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+=*)$/;
const PDF_DATA_URL_RE = /^data:application\/pdf;base64,([A-Za-z0-9+/]+=*)$/;
export const MAX_CONTAINER_FILE_BYTES = 8 * 1024 * 1024;
export const MAX_WAKE_AUDIO_BYTES = 256 * 1024;
export const WAKE_TRANSCRIBE_MODEL = 'gpt-4o-mini-transcribe';
export const WAKE_TRANSCRIBE_PROMPT = '요기야, 요기, Hey Yogi';
const ALLOWED_WAKE_AUDIO_MIME = Object.freeze({
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/m4a': 'm4a',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/wav': 'wav',
  'audio/wave': 'wav',
  'audio/x-wav': 'wav',
  'audio/flac': 'flac',
});
const REASONING_MODEL_RE = /^(?:gpt-[56]|o[134])/i;
const ALLOWED_IMAGE_SIZES = new Set(['1024x1024', '1536x1024', '1024x1536']);
const ALLOWED_IMAGE_QUALITIES = new Set(['low', 'medium', 'high', 'auto']);
const ALLOWED_RICH_FORMATS = new Set(['xlsx', 'docx', 'pdf', 'png', 'csv']);
const CONTAINER_ID_RE = /^[A-Za-z0-9_.-]{1,128}$/;
const OPENAI_IMAGE_CDN_RE = /^(?:oaidalleapiprodscus\.blob\.core\.windows\.net|(?:[a-z0-9-]+\.)*openai\.com|(?:[a-z0-9-]+\.)*oaiusercontent\.com)$/i;
const MIME_BY_EXT = Object.freeze({
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pdf: 'application/pdf',
  png: 'image/png',
  webp: 'image/webp',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  csv: 'text/csv',
  json: 'application/json',
  txt: 'text/plain',
  md: 'text/markdown',
  html: 'text/html',
  svg: 'image/svg+xml',
});

async function readLimitedText(res, limit) {
  if (Number(res.headers.get('content-length')) > limit) {
    throw problem(502, 'invalid', 'AI 응답 크기가 허용 범위를 초과했어요.');
  }
  const reader = res.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let text = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw problem(502, 'invalid', 'AI 응답 크기가 허용 범위를 초과했어요.');
      }
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } finally {
    reader.releaseLock();
  }
}

function isProviderBillingError(res, detail) {
  const codes = [detail?.error?.code, detail?.error?.type];
  return res.status === 402 || codes.some((code) => typeof code === 'string' &&
    /^(?:insufficient_quota|billing_(?:not_active|hard_limit_reached|limit_exceeded)|insufficient_credits?|credit_balance_too_low|credits_exhausted)$/i.test(code));
}

function retryDelayMs(res, attempt) {
  const ms = res.headers.get('retry-after-ms');
  if (ms && /^\d+(?:\.\d+)?$/.test(ms)) return Number(ms);
  const sec = res.headers.get('retry-after');
  if (sec && /^\d+(?:\.\d+)?$/.test(sec)) return Number(sec) * 1000;
  return 450 * (attempt + 1) + Math.floor(Math.random() * 180);
}

function sleepAbortable(ms, signal) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function countAriaInteractiveRefs(ariaTree) {
  if (typeof ariaTree !== 'string' || !ariaTree) return 0;
  const matches = ariaTree.match(/\[ref=[a-z0-9_]+\]/gi);
  return matches ? matches.length : 0;
}

export function resolveVisionDetail(observation) {
  const raw = observation?.screenshotDetail;
  if (raw === 'high' || raw === 'low' || raw === 'auto') return raw;
  const interactiveCount = Number.isFinite(observation?.interactiveCount)
    ? observation.interactiveCount
    : (countAriaInteractiveRefs(observation?.ariaTree) || (observation?.elements?.length || 0));
  if (
    observation?.recoveryHint ||
    observation?.loopWarning ||
    observation?.hasCanvas ||
    Boolean(observation?.activeModal) ||
    Number(observation?.viewportElementCount) > 30 ||
    interactiveCount < 4
  ) {
    return 'auto';
  }
  return 'low';
}

const COMPLEX_GOAL_RE = /(?:비교|정리해|요약해|표로|분석|예약|결제|송금|보고서|엑셀|워드|차트|그래프|그려|compare|analyz|summariz|table|report|book|checkout|excel|chart|canvas|draw|sketch)/i;

export function resolveStepModel(env, config, observation, { turboMode = false } = {}) {
  const flagship = config?.model || PRESERVED_PRICING.DEFAULT_MODEL;
  const fastCandidate = config?.fastModel || (typeof env === 'function' ? trimEnv(env, 'OPENAI_FAST_MODEL') : '');
  if (!fastCandidate || fastCandidate === flagship) return flagship;
  if (typeof env !== 'function' || !pricingSchedule(env, fastCandidate)) return flagship;

  const stepNumber = observation?.stepNumber;
  const isFirstStep =
    stepNumber === 1 ||
    (
      !(Number.isInteger(stepNumber) && stepNumber > 1) &&
      (!Array.isArray(observation?.stepHistory) || observation.stepHistory.length === 0)
    );
  const lastStep = Array.isArray(observation?.stepHistory) && observation.stepHistory.length > 0
    ? observation.stepHistory[observation.stepHistory.length - 1]
    : null;
  const prevFailed = Boolean(
    observation?.recoveryHint ||
    observation?.loopWarning ||
    lastStep?.outcome === 'error' ||
    lastStep?.outcome === 'no_change' ||
    lastStep?.outcome === 'blocked_loop'
  );
  const hasAttachments = Array.isArray(observation?.attachments) && observation.attachments.length > 0;
  const isMultiTab = Array.isArray(observation?.openTabs) && observation.openTabs.length > 3;
  const complexFirstGoal = isFirstStep && typeof observation?.goal === 'string' && COMPLEX_GOAL_RE.test(observation.goal);

  if (
    isFirstStep ||
    complexFirstGoal ||
    prevFailed ||
    Boolean(observation?.hasCanvas) ||
    Boolean(observation?.activeModal) ||
    hasAttachments ||
    isMultiTab ||
    Boolean(turboMode && observation?.needsDeepReasoning)
  ) {
    return flagship;
  }
  return fastCandidate;
}

export function buildPromptCacheKey(locale = 'ko', mode = 'auto', toolsetBucket = 'browser_full', { turboMode = false } = {}) {
  const safeLocale = locale === 'en' ? 'en' : 'ko';
  const safeMode = ['auto', 'ask', 'guide'].includes(mode) ? mode : 'auto';
  const safeBucket = ['guide', 'browser_core', 'browser_full'].includes(toolsetBucket) ? toolsetBucket : 'browser_full';
  return turboMode
    ? `yogi-agent-v210:${safeLocale}:${safeMode}:${safeBucket}:turbo`
    : `yogi-agent-v210:${safeLocale}:${safeMode}:${safeBucket}`;
}

export function resolveReasoningEffort(observation) {
  const stepNumber = observation?.stepNumber;
  const isFirstStep =
    stepNumber === 1 ||
    (
      !(Number.isInteger(stepNumber) && stepNumber > 1) &&
      (!Array.isArray(observation?.stepHistory) || observation.stepHistory.length === 0)
    );
  const interactiveCount = Number.isFinite(observation?.interactiveCount)
    ? observation.interactiveCount
    : (countAriaInteractiveRefs(observation?.ariaTree) || (observation?.elements?.length || 0));
  const needsEscalation = Boolean(
    isFirstStep ||
    observation?.recoveryHint ||
    observation?.loopWarning ||
    observation?.hasCanvas ||
    observation?.activeModal ||
    interactiveCount < 4
  );
  return needsEscalation ? 'medium' : 'low';
}

export function estimateInputTokensLocal(basePayload) {
  const inputItems = Array.isArray(basePayload?.input)
    ? basePayload.input
    : (typeof basePayload?.input === 'string'
        ? [{ role: 'user', content: [{ type: 'input_text', text: basePayload.input }] }]
        : []);
  const textInput = [];
  let imageTokens = 0;
  let fileTokens = 0;

  for (const msg of inputItems) {
    if (typeof msg?.content === 'string') {
      textInput.push({ role: msg.role || 'user', text: msg.content });
      continue;
    }
    const contentParts = Array.isArray(msg?.content) ? msg.content : [];
    for (const p of contentParts) {
      if (!p || typeof p !== 'object') continue;
      if (p.type === 'input_image') {
        // 480 only when detail === 'low', and 2200 when detail is 'auto' or 'high'.
        imageTokens += (p.detail === 'low' ? 480 : 2200);
      } else if (p.type === 'input_file') {
        const b64Len = typeof p.file_data === 'string' ? p.file_data.length : 0;
        fileTokens += Math.max(4000, Math.ceil(b64Len / 6));
        if (p.filename) textInput.push({ type: 'input_file_ref', filename: p.filename });
      } else {
        textInput.push(p);
      }
    }
  }

  const payloadText = JSON.stringify({
    instructions: basePayload?.instructions || '',
    input: textInput,
    tools: basePayload?.tools || [],
  });
  const textBytes = new TextEncoder().encode(payloadText).byteLength;
  return Math.max(1, Math.ceil(textBytes / 1.8) + imageTokens + fileTokens + 512);
}

function scrubSensitivePatterns(raw) {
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

function sanitizeSiteMemoryField(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw === 'string') {
    const cleaned = scrubSensitivePatterns(raw).slice(0, MAX_SITE_MEMORY_CHARS);
    return cleaned || null;
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) return null;
  const host = typeof raw.host === 'string' ? scrubSensitivePatterns(raw.host).slice(0, 120) : '';
  const landmarks = Array.isArray(raw.landmarks)
    ? raw.landmarks
      .slice(0, 6)
      .filter((l) => l && typeof l === 'object' && !Array.isArray(l))
      .map((l) => ({
        ...(typeof l.label === 'string' && l.label.trim() ? { label: scrubSensitivePatterns(l.label).slice(0, 60) } : {}),
        ...(typeof l.role === 'string' && l.role.trim() ? { role: scrubSensitivePatterns(l.role).slice(0, 30) } : {}),
        ...(typeof l.effectHint === 'string' && l.effectHint.trim() ? { effectHint: scrubSensitivePatterns(l.effectHint).slice(0, 30) } : {}),
        ...(typeof l.pathPattern === 'string' && l.pathPattern.trim() ? { pathPattern: scrubSensitivePatterns(l.pathPattern).slice(0, 80) } : {}),
      }))
      .filter((l) => Object.keys(l).length > 0)
    : [];
  const workflows = Array.isArray(raw.workflows)
    ? raw.workflows
      .slice(0, 4)
      .filter((w) => w && typeof w === 'object' && !Array.isArray(w))
      .map((w) => ({
        ...(typeof w.goalKind === 'string' && w.goalKind.trim() ? { goalKind: scrubSensitivePatterns(w.goalKind).slice(0, 40) } : {}),
        ...(typeof w.summary === 'string' && w.summary.trim() ? { summary: scrubSensitivePatterns(w.summary).slice(0, 140) } : {}),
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

function sanitizeAttachmentList(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  let totalBinaryB64 = 0;
  let pdfBinaryCount = 0;

  for (const item of raw.slice(0, MAX_ATTACHMENTS)) {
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
    if (typeof item.sizeBytes === 'number' && Number.isFinite(item.sizeBytes) && item.sizeBytes >= 0) {
      entry.sizeBytes = Math.min(50_000_000, Math.floor(item.sizeBytes));
    }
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
      if (typeof item.dataUrl === 'string' && item.dataUrl.trim()) {
        const trimmedUrl = item.dataUrl.trim();
        const m = IMAGE_DATA_URL_RE.exec(trimmedUrl);
        if (m && m[2].length >= 4 && m[2].length <= MAX_ATTACHMENT_IMAGE_B64 &&
            totalBinaryB64 + m[2].length <= MAX_COMBINED_BINARY_B64) {
          totalBinaryB64 += m[2].length;
          entry.dataUrl = trimmedUrl;
        }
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
      if (typeof item.dataUrl === 'string' && item.dataUrl.trim()) {
        const trimmedUrl = item.dataUrl.trim();
        const m = PDF_DATA_URL_RE.exec(trimmedUrl);
        if (m && m[1].length >= 4 && m[1].length <= MAX_ATTACHMENT_PDF_B64 &&
            pdfBinaryCount < 1 && totalBinaryB64 + m[1].length <= MAX_COMBINED_BINARY_B64) {
          pdfBinaryCount += 1;
          totalBinaryB64 += m[1].length;
          entry.dataUrl = trimmedUrl;
        }
      }
      if (entry.dataUrl || entry.text || entry.summary) {
        out.push(entry);
      }
    }
  }
  return out;
}

export function sanitizePageQuote(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const text = typeof raw.text === 'string'
    ? raw.text
      .replace(/\r\n?/g, '\n')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
      .trim()
      .slice(0, MAX_PAGE_QUOTE_TEXT_CHARS)
    : '';
  if (!text) return null;
  const url = typeof raw.url === 'string'
    ? raw.url.replace(/[\r\n\u0000-\u001F\u007F]+/g, '').trim().slice(0, MAX_PAGE_QUOTE_URL_CHARS)
    : '';
  const title = typeof raw.title === 'string'
    ? raw.title.replace(/[\r\n\u0000-\u001F\u007F]+/g, ' ').trim().slice(0, MAX_PAGE_QUOTE_TITLE_CHARS)
    : '';
  return {
    text,
    ...(url ? { url } : {}),
    ...(title ? { title } : {}),
  };
}

function formatPageQuoteBlock(pageQuote) {
  if (!pageQuote?.text) return '';
  const metaParts = [];
  if (pageQuote.title) metaParts.push(pageQuote.title);
  if (pageQuote.url) metaParts.push(pageQuote.url);
  const header = metaParts.length > 0
    ? `[User-highlighted webpage quote — ${metaParts.join(' | ')}]`
    : '[User-highlighted webpage quote]';
  return `${header}\n"${pageQuote.text}"`;
}

export function sanitizeObservation(observation) {
  if (!observation || typeof observation !== 'object' || Array.isArray(observation)) {
    return observation;
  }
  const hasVault = Array.isArray(observation.vaultMatches);
  const hasSiteMemory = 'siteMemory' in observation;
  const hasAttachments = 'attachments' in observation;
  const hasPreferredTool = 'preferredTool' in observation;
  const hasPageQuote = 'pageQuote' in observation;
  if (!hasVault && !hasSiteMemory && !hasAttachments && !hasPreferredTool && !hasPageQuote) {
    return observation;
  }

  const out = { ...observation };
  if (hasVault) {
    const vaultMatches = observation.vaultMatches
      .slice(0, 8)
      .filter((m) => (
        m &&
        typeof m === 'object' &&
        !Array.isArray(m) &&
        typeof m.id === 'string' &&
        m.id.trim() &&
        typeof m.domain === 'string' &&
        m.domain.trim()
      ))
      .map((m) => ({
        id: m.id.trim().slice(0, 128),
        label: typeof m.label === 'string' ? m.label.trim().slice(0, 120) : '',
        domain: m.domain.trim().slice(0, 255),
        usernameHint: typeof m.usernameHint === 'string' ? m.usernameHint.trim().slice(0, 120) : '',
      }));
    if (vaultMatches.length > 0) {
      out.vaultMatches = vaultMatches;
    } else {
      delete out.vaultMatches;
    }
  }

  if (hasSiteMemory) {
    const cleanMemory = sanitizeSiteMemoryField(observation.siteMemory);
    if (cleanMemory) {
      out.siteMemory = cleanMemory;
    } else {
      delete out.siteMemory;
    }
  }

  if (hasAttachments) {
    const cleanAttachments = sanitizeAttachmentList(observation.attachments);
    if (cleanAttachments.length > 0) {
      out.attachments = cleanAttachments;
    } else {
      delete out.attachments;
    }
  }

  if (hasPreferredTool) {
    const cleanTool = normalizePreferredTool(observation.preferredTool);
    if (cleanTool) {
      out.preferredTool = cleanTool;
    } else {
      delete out.preferredTool;
    }
  }

  if (hasPageQuote) {
    const cleanQuote = sanitizePageQuote(observation.pageQuote);
    if (cleanQuote) {
      out.pageQuote = cleanQuote;
    } else {
      delete out.pageQuote;
    }
  }
  return out;
}

function formatElementsAsSlimAria(elements) {
  if (!Array.isArray(elements) || elements.length === 0) return '';
  const lines = [];
  for (const el of elements.slice(0, 80)) {
    if (!el || typeof el !== 'object') continue;
    const ref = typeof el.ref === 'string' && el.ref.trim() ? el.ref.trim() : '';
    const role = typeof el.role === 'string' && el.role.trim() ? el.role.trim() : (el.tag || 'control');
    const name = typeof el.label === 'string'
      ? el.label.trim().slice(0, 80)
      : (typeof el.name === 'string' ? el.name.trim().slice(0, 80) : '');
    const attrs = [];
    if (ref) attrs.push(`[ref=${ref}]`);
    if (typeof el.value === 'string' && el.value.trim()) attrs.push(`value="${el.value.trim().slice(0, 40)}"`);
    if (typeof el.href === 'string' && el.href.trim()) attrs.push(`href=${el.href.trim().slice(0, 90)}`);
    if (el.newTab) attrs.push('[newTab]');
    if (el.checked) attrs.push('[checked]');
    if (el.expanded) attrs.push('[expanded]');
    if (el.disabled) attrs.push('[disabled]');
    if (el.selected) attrs.push('[selected]');
    if (el.required) attrs.push('[required]');
    const labelPart = name ? ` "${name}"` : '';
    lines.push(`- ${role}${labelPart}${attrs.length ? ' ' + attrs.join(' ') : ''}`);
  }
  return lines.join('\n').slice(0, 6500);
}

function stripEffectHintsFromText(raw) {
  if (typeof raw !== 'string') return raw;
  return raw.replace(/\s*\[effect=[a-z_]+\]/gi, '');
}

export function buildResponsesInput(observation, screenshot, config, { turboMode = false, env = null } = {}) {
  const safeObs = sanitizeObservation(observation);
  const effectiveTurbo = Boolean(turboMode || safeObs?.turboMode);
  const locale = safeObs?.locale === 'en' ? 'en' : 'ko';
  const mode = ['auto', 'ask', 'guide'].includes(safeObs?.mode) ? safeObs.mode : 'auto';
  const toolsetBucket = resolveToolsetBucket({
    mode,
    preferredTool: safeObs?.preferredTool || null,
    hasCanvas: Boolean(safeObs?.hasCanvas),
    attachments: safeObs?.attachments || null,
    goal: safeObs?.goal || '',
  });
  const effectiveModel = resolveStepModel(env, config, safeObs, { turboMode: effectiveTurbo });

  const priorTurns = [];
  if (Array.isArray(safeObs?.conversationHistory) && safeObs.conversationHistory.length > 0) {
    for (const m of safeObs.conversationHistory.slice(-16)) {
      const text = typeof m?.text === 'string' ? m.text.trim().slice(0, 1400) : '';
      if (!text) continue;
      if (m.role === 'user') {
        priorTurns.push({ role: 'user', content: [{ type: 'input_text', text }] });
      } else {
        priorTurns.push({ role: 'assistant', content: [{ type: 'output_text', text }] });
      }
    }
  }

  const obsForPayload = (safeObs && typeof safeObs === 'object' && !Array.isArray(safeObs))
    ? { ...safeObs }
    : safeObs;
  const sanitizedAttachments = Array.isArray(safeObs?.attachments) ? safeObs.attachments : [];
  if (obsForPayload && typeof obsForPayload === 'object' && !Array.isArray(obsForPayload)) {
    delete obsForPayload.conversationHistory;
    // v2.10: Never serialize redundant 140-object elements array or synthetic effectHint guesses
    if (!obsForPayload.ariaTree && Array.isArray(obsForPayload.elements) && obsForPayload.elements.length > 0) {
      const fallbackAria = formatElementsAsSlimAria(obsForPayload.elements);
      if (fallbackAria) obsForPayload.ariaTree = fallbackAria;
    }
    delete obsForPayload.elements;
    if (typeof obsForPayload.ariaTree === 'string') {
      obsForPayload.ariaTree = stripEffectHintsFromText(obsForPayload.ariaTree).slice(0, 6500);
    }
    if (obsForPayload.siteMemory && typeof obsForPayload.siteMemory === 'object' && Array.isArray(obsForPayload.siteMemory.landmarks)) {
      obsForPayload.siteMemory = {
        ...obsForPayload.siteMemory,
        landmarks: obsForPayload.siteMemory.landmarks.map(({ effectHint: _drop, ...rest }) => rest),
      };
    }
    if (sanitizedAttachments.length > 0) {
      obsForPayload.attachments = sanitizedAttachments.map((a) => ({
        ...(a.id ? { id: a.id } : {}),
        name: a.name,
        kind: a.kind,
        ...(a.mimeType ? { mimeType: a.mimeType } : {}),
        ...(Number.isFinite(a.sizeBytes) ? { sizeBytes: a.sizeBytes } : {}),
      }));
    }
  }

  const content = [{ type: 'input_text', text: JSON.stringify(obsForPayload) }];

  const dynamicContext = buildDynamicTurnContext({
    locale,
    character: safeObs?.character || null,
    speechStyle: safeObs?.speechStyle || safeObs?.character?.speechStyle || null,
    preferredTool: safeObs?.preferredTool || null,
    siteMemory: obsForPayload?.siteMemory || null,
  });
  if (dynamicContext) {
    content.push({ type: 'input_text', text: dynamicContext });
  }

  if (safeObs?.pageQuote) {
    content.push({ type: 'input_text', text: formatPageQuoteBlock(safeObs.pageQuote) });
  }

  for (const att of sanitizedAttachments) {
    if (att.kind === 'text') {
      const body = att.text || att.summary || '';
      if (body) {
        content.push({ type: 'input_text', text: `[Attached file: ${att.name}]\n${body}` });
      }
    } else if (att.kind === 'image') {
      if (att.dataUrl) {
        content.push({ type: 'input_text', text: `[Attached image: ${att.name}]` });
        content.push({
          type: 'input_image',
          image_url: att.dataUrl,
          detail: 'auto',
        });
      } else if (att.summary || att.name) {
        content.push({
          type: 'input_text',
          text: `[Previously attached image: ${att.name}${att.summary ? ` — ${att.summary}` : ''}]`,
        });
      }
    } else if (att.kind === 'pdf') {
      if (att.dataUrl) {
        content.push({
          type: 'input_file',
          filename: att.name || 'document.pdf',
          file_data: att.dataUrl,
        });
      }
      if (att.text) {
        content.push({ type: 'input_text', text: `[Attached PDF: ${att.name}]\n${att.text}` });
      } else if (!att.dataUrl && att.summary) {
        content.push({
          type: 'input_text',
          text: `[Previously attached PDF: ${att.name} — ${att.summary}]`,
        });
      }
    }
  }

  if (screenshot && config.vision) {
    content.push({
      type: 'input_image',
      image_url: screenshot,
      detail: resolveVisionDetail(safeObs),
    });
  }

  return {
    model: effectiveModel,
    instructions: buildStaticAgentInstructions(locale, mode, toolsetBucket, {
      turboMode: effectiveTurbo,
    }),
    prompt_cache_key: buildPromptCacheKey(locale, mode, toolsetBucket, { turboMode: effectiveTurbo }),
    input: [...priorTurns, { role: 'user', content }],
    tools: getToolsForBucket(toolsetBucket),
    tool_choice: 'required',
    parallel_tool_calls: false,
  };
}

async function postOpenAI(send, url, apiKey, payload, { signal, counting = false, billing, defer400Rollback = false }) {
  const options = {
    method: 'POST',
    redirect: 'error',
    cache: 'no-store',
    signal,
    headers: {
      authorization: 'Bearer ' + apiKey,
      'content-type': 'application/json',
    },
    body: JSON.stringify(payload),
  };

  for (let attempt = 0; ; attempt++) {
    if (signal.aborted) {
      await billing?.rollback?.();
      signal.throwIfAborted();
    }
    let res;
    try {
      res = await send(url, options);
    } catch {
      throw problem(503, 'network', 'AI 서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.');
    }
    if (res.ok) return res;

    let detail = null;
    if (res.headers.get('content-type')?.split(';')[0].trim() === 'application/json') {
      try {
        detail = JSON.parse(await readLimitedText(res, 192 * 1024));
      } catch {
        // Keep unknown failure safe
      }
    }

    const billingIssue = isProviderBillingError(res, detail);
    const rejectedWithoutOutput = [400, 401, 402, 403, 404, 429].includes(res.status) &&
      typeof detail?.error?.type === 'string' && !detail.output && !detail.usage;
    const retryable = !billingIssue && res.status === 429 && attempt < 2 &&
      (counting || ['rate_limit_exceeded', 'rate_limit_error', 'requests', 'tokens'].includes(detail?.error?.code || detail?.error?.type));

    if (retryable) {
      const wait = retryDelayMs(res, attempt);
      if (wait <= 3000) {
        try {
          await sleepAbortable(wait, signal);
        } catch (err) {
          await billing?.rollback?.();
          throw err;
        }
        continue;
      }
    }

    if (billing) {
      if (detail?.usage) await billing.settle(detail.usage);
      else if ((rejectedWithoutOutput && !(defer400Rollback && res.status === 400)) || (res.status >= 500 && !detail?.output?.length)) {
        await billing.rollback();
      }
    }

    if (billingIssue) throw problem(503, 'provider_billing', '요기 운영자가 OpenAI 결제 상태를 확인해야 해요.');
    if (res.status === 429) throw problem(503, 'provider_busy', 'AI 서버에 요청이 몰렸어요. 잠시 후 다시 시도해 주세요.');
    return res;
  }
}

export async function countAndBoundStep({ env, send, config, observation, screenshot, turboMode = false, availableMicroKrw, reservation = null, signal }) {
  const basePayload = buildResponsesInput(observation, screenshot, config, { turboMode, env });
  const effectiveModel = basePayload.model || config.model;
  const minCost = reserveCostMicro(env, effectiveModel, 1, PRESERVED_PRICING.MIN_OUTPUT_TOKENS);
  if (minCost > availableMicroKrw) {
    throw buildCreditLimitProblem(reservation, { locale: observation?.locale }, env);
  }

  const schedule = pricingSchedule(env, effectiveModel);
  if (!schedule) {
    throw problem(503, 'setup', 'AI 모델의 크레딧 단가 설정을 확인해 주세요.');
  }

  const hasBinaryInputFile = Array.isArray(basePayload?.input) && basePayload.input.some(
    (msg) => Array.isArray(msg?.content) && msg.content.some((p) => p?.type === 'input_file')
  );
  const estimatedInputTokens = estimateInputTokensLocal(basePayload);
  const estimatedUpperCost = reserveCostMicro(
    env,
    effectiveModel,
    Math.min(schedule.context, estimatedInputTokens),
    PRESERVED_PRICING.MAX_OUTPUT_TOKENS
  );

  if (!hasBinaryInputFile && estimatedUpperCost <= availableMicroKrw && estimatedInputTokens <= schedule.context) {
    return {
      basePayload,
      effectiveModel,
      boundMicroKrw: estimatedUpperCost,
      maxOutputTokens: PRESERVED_PRICING.MAX_OUTPUT_TOKENS,
      inputTokens: estimatedInputTokens,
      countedRemotely: false,
    };
  }

  const countRes = await postOpenAI(
    send,
    config.baseUrl + '/responses/input_tokens',
    config.apiKey,
    {
      model: basePayload.model,
      instructions: basePayload.instructions,
      input: basePayload.input,
      tools: basePayload.tools,
    },
    { signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]), counting: true }
  );

  if ([401, 403, 404].includes(countRes.status)) {
    throw problem(503, 'setup', '운영자가 OpenAI 모델 설정을 확인해야 해요.');
  }
  if (!countRes.ok) {
    throw problem(502, 'network', '이번 단계의 사용량을 확인하지 못했어요.');
  }

  const receipt = JSON.parse(await readLimitedText(countRes, 8192));
  const inputTokens = receipt?.input_tokens;
  if (receipt?.object !== 'response.input_tokens' || !Number.isSafeInteger(inputTokens) || inputTokens < 1) {
    throw problem(502, 'network', '이번 단계의 사용량을 확인하지 못했어요.');
  }

  const costFor = (outTokens) => reserveCostMicro(env, effectiveModel, inputTokens, outTokens);
  if (costFor(PRESERVED_PRICING.MIN_OUTPUT_TOKENS) > availableMicroKrw) {
    throw buildCreditLimitProblem(reservation, { locale: observation?.locale }, env);
  }

  let lo = PRESERVED_PRICING.MIN_OUTPUT_TOKENS;
  let hi = PRESERVED_PRICING.MAX_OUTPUT_TOKENS;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (costFor(mid) <= availableMicroKrw) lo = mid;
    else hi = mid - 1;
  }

  return {
    basePayload,
    effectiveModel,
    boundMicroKrw: costFor(lo),
    maxOutputTokens: lo,
    inputTokens,
    countedRemotely: true,
  };
}

export function extractToolAction(reply) {
  if (!reply || reply.status !== 'completed' || !Array.isArray(reply.output)) {
    throw problem(502, 'invalid', 'AI가 다음 행동을 결정하지 못했어요.');
  }
  const call = reply.output.find((item) => item?.type === 'function_call' && TOOL_NAMES.has(item.name));
  if (call) {
    let args;
    try {
      args = typeof call.arguments === 'string' ? JSON.parse(call.arguments) : (call.arguments || {});
    } catch {
      throw problem(502, 'invalid', 'AI 행동 인자를 해석하지 못했어요.');
    }
    if (!args || typeof args !== 'object' || Array.isArray(args)) {
      throw problem(502, 'invalid', 'AI 행동 인자가 올바르지 않아요.');
    }
    const { planStepUpdate, ...cleanArgs } = args;
    const validPlanUpdate = (
      planStepUpdate &&
      typeof planStepUpdate === 'object' &&
      !Array.isArray(planStepUpdate) &&
      Array.isArray(planStepUpdate.steps) &&
      planStepUpdate.steps.length > 0
    )
      ? planStepUpdate
      : null;
    return {
      tool: call.name,
      args: cleanArgs,
      callId: typeof call.call_id === 'string' ? call.call_id : '',
      ...(validPlanUpdate ? { planStepUpdate: validPlanUpdate } : {}),
    };
  }

  // Graceful fallback if model returned a final assistant message instead of calling finish()
  const msg = reply.output.findLast((item) => item?.type === 'message' && item.role === 'assistant');
  const text = Array.isArray(msg?.content)
    ? msg.content.filter((p) => p?.type === 'output_text' && typeof p.text === 'string').map((p) => p.text).join('').trim()
    : '';
  if (text) {
    return {
      tool: 'ask_user',
      args: { question: text.slice(0, 600), kind: 'choice' },
      callId: '',
    };
  }
  throw problem(502, 'invalid', 'AI 응답에서 실행할 행동을 찾지 못했어요.');
}

export async function runAgentStep({ env, send, config, observation, screenshot, turboMode = false, counted, billing, signal }) {
  const basePayload = counted?.basePayload || buildResponsesInput(observation, screenshot, config, { turboMode, env });
  const effectiveModel = counted?.effectiveModel || basePayload.model || config.model;
  const maxOutputTokens = counted?.maxOutputTokens || PRESERVED_PRICING.MAX_OUTPUT_TOKENS;
  const requestBody = {
    ...basePayload,
    model: effectiveModel,
    max_output_tokens: maxOutputTokens,
    service_tier: 'default',
    store: false,
    stream: false,
  };

  if (REASONING_MODEL_RE.test(effectiveModel)) {
    requestBody.reasoning = { effort: resolveReasoningEffort(observation) };
  }

  let res = await postOpenAI(
    send,
    config.baseUrl + '/responses',
    config.apiKey,
    requestBody,
    {
      signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]),
      billing,
      defer400Rollback: Boolean(requestBody.reasoning),
    }
  );

  // Clean fallback if a configured OpenAI model does not accept the reasoning parameter
  if (res.status === 400 && requestBody.reasoning) {
    const fallbackBody = { ...requestBody };
    delete fallbackBody.reasoning;
    res = await postOpenAI(
      send,
      config.baseUrl + '/responses',
      config.apiKey,
      fallbackBody,
      {
        signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]),
        billing,
      }
    );
  }

  if ([400, 401, 403, 404].includes(res.status)) {
    throw problem(503, 'setup', '운영자가 OpenAI 모델 설정을 확인해야 해요.');
  }
  if (!res.ok) {
    throw problem(502, 'network', 'AI 모델에 연결하지 못했어요.');
  }

  const raw = await readLimitedText(res, MAX_RESPONSE_BYTES);
  let reply;
  try {
    reply = JSON.parse(raw);
  } catch {
    throw problem(502, 'invalid', 'AI 응답 형식을 확인할 수 없어요.');
  }

  if (billing && reply?.usage) {
    const cost = actualCostMicro(env, effectiveModel, reply.usage);
    await billing.settle(reply.usage, cost);
  }

  const action = extractToolAction(reply);
  return {
    action,
    usedImage: Boolean(screenshot && config.vision),
    responseId: typeof reply.id === 'string' ? reply.id : '',
  };
}

function extractWebSearchOutput(reply) {
  const texts = [];
  const sources = [];
  const seenUrls = new Set();

  for (const item of reply?.output || []) {
    if (item?.type !== 'message' || !Array.isArray(item.content)) continue;
    for (const part of item.content) {
      if (part?.type === 'output_text' && typeof part.text === 'string') {
        texts.push(part.text);
        for (const ann of part.annotations || []) {
          if (ann?.type === 'url_citation' && typeof ann.url === 'string' && !seenUrls.has(ann.url)) {
            seenUrls.add(ann.url);
            sources.push({
              title: String(ann.title || ann.url).slice(0, 140),
              url: ann.url.slice(0, 500),
            });
          }
        }
      }
    }
  }

  return {
    summary: texts.join('\n').trim().slice(0, 3500),
    sources: sources.slice(0, 8),
  };
}

function normalizeSearchContextSize(raw) {
  return raw === 'medium' || raw === 'high' ? raw : 'low';
}

function webSearchInstructions(locale = 'ko') {
  return locale !== 'en'
    ? '최신 웹 검색 결과와 대화 맥락·첨부 자료·인용 텍스트를 바탕으로 핵심 사실과 정확한 공식 URL을 친근하고 간결한 한국어로 정리해 주세요.'
    : 'Using live web search results along with prior conversation context, attached materials, and any highlighted quote, concisely summarize the key facts and exact official URLs in warm, plain English.';
}

export function buildWebSearchInput({
  query,
  conversationHistory = [],
  attachmentsContext = '',
  attachments = [],
  pageQuote = null,
}) {
  const cleanHistory = Array.isArray(conversationHistory)
    ? conversationHistory
      .slice(-8)
      .filter((m) => m && typeof m.text === 'string' && m.text.trim())
      .map((m) => ({
        role: m.role === 'user' ? 'user' : 'assistant',
        text: m.text.trim().slice(0, 800),
      }))
    : [];
  const cleanContext = typeof attachmentsContext === 'string'
    ? attachmentsContext.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, 3000)
    : '';
  const imageAttachments = sanitizeAttachmentList(attachments)
    .filter((a) => a.kind === 'image' && a.dataUrl)
    .slice(0, 2);
  const cleanPageQuote = sanitizePageQuote(pageQuote);

  if (cleanHistory.length === 0 && !cleanContext && imageAttachments.length === 0 && !cleanPageQuote) {
    return query;
  }

  const turns = cleanHistory.map((m) => ({
    role: m.role,
    content: [{ type: m.role === 'user' ? 'input_text' : 'output_text', text: m.text }],
  }));

  const finalContent = [];
  if (cleanPageQuote) {
    finalContent.push({ type: 'input_text', text: formatPageQuoteBlock(cleanPageQuote) });
  }
  if (cleanContext) {
    finalContent.push({ type: 'input_text', text: `[Attached context]\n${cleanContext}` });
  }
  finalContent.push({ type: 'input_text', text: query });
  for (const img of imageAttachments) {
    finalContent.push({ type: 'input_text', text: `[Attached image: ${img.name}]` });
    finalContent.push({ type: 'input_image', image_url: img.dataUrl, detail: 'auto' });
  }

  turns.push({ role: 'user', content: finalContent });
  return turns;
}

export function estimateWebSearchInputTokens({
  query,
  locale = 'ko',
  conversationHistory = [],
  attachmentsContext = '',
  attachments = [],
  pageQuote = null,
}) {
  const cleanPageQuote = sanitizePageQuote(pageQuote);
  const input = buildWebSearchInput({
    query,
    conversationHistory,
    attachmentsContext,
    attachments,
    pageQuote: cleanPageQuote,
  });
  return estimateInputTokensLocal({
    instructions: webSearchInstructions(locale, { hasPageQuote: Boolean(cleanPageQuote) }),
    input,
    tools: [{ type: 'web_search' }],
  });
}

export async function runWebSearch({
  env,
  send,
  config,
  query,
  locale = 'ko',
  searchContextSize = 'low',
  maxOutputTokens = 1600,
  conversationHistory = [],
  attachmentsContext = '',
  attachments = [],
  pageQuote = null,
  preferredTool = null,
  billing,
  signal,
}) {
  const effectiveModel = config.searchModel || trimEnv(env, 'YOGI_SEARCH_MODEL') || config.model;
  const searchConfig = { ...config, model: effectiveModel };
  const normalizedContextSize = normalizeSearchContextSize(searchContextSize);
  const cleanPageQuote = sanitizePageQuote(pageQuote);
  const safeLocale = locale === 'en' ? 'en' : 'ko';
  const instructions = webSearchInstructions(safeLocale);
  const searchInput = buildWebSearchInput({
    query,
    conversationHistory,
    attachmentsContext,
    attachments,
    pageQuote: cleanPageQuote,
  });

  const makePayload = (toolType, includeContextSize = true, includeReasoning = true) => {
    const tool = includeContextSize
      ? { type: toolType, search_context_size: normalizedContextSize }
      : { type: toolType };
    const payload = {
      model: searchConfig.model,
      instructions,
      prompt_cache_key: `yogi-search-v210:${safeLocale}`,
      input: searchInput,
      tools: [tool],
      max_output_tokens: Math.min(Math.max(1, Math.floor(maxOutputTokens)), PRESERVED_PRICING.MAX_OUTPUT_TOKENS),
      service_tier: 'default',
      store: false,
      stream: false,
    };
    if (includeReasoning && REASONING_MODEL_RE.test(searchConfig.model)) {
      payload.reasoning = { effort: 'low' };
    }
    return payload;
  };

  const makeTimeoutSignal = () => (signal
    ? AbortSignal.any([signal, AbortSignal.timeout(45_000)])
    : AbortSignal.timeout(45_000));

  let res;
  try {
    // Do NOT pass billing on the first retryable attempt so a 400 does not trigger premature rollback before fallback.
    res = await postOpenAI(
      send,
      searchConfig.baseUrl + '/responses',
      searchConfig.apiKey,
      makePayload('web_search', true, true),
      { signal: makeTimeoutSignal() }
    );
  } catch (err) {
    await billing?.rollback?.();
    throw err;
  }

  // Clean 400 fallback to web_search_preview without search_context_size or reasoning
  if (res.status === 400) {
    res = await postOpenAI(
      send,
      searchConfig.baseUrl + '/responses',
      searchConfig.apiKey,
      makePayload('web_search_preview', false, false),
      {
        signal: makeTimeoutSignal(),
        billing,
      }
    );
  } else if (!res.ok) {
    await billing?.rollback?.();
  }

  if ([400, 401, 403, 404].includes(res.status)) {
    throw problem(503, 'setup', '온라인 웹 검색 설정을 확인해야 해요.');
  }
  if (!res.ok) {
    throw problem(502, 'network', '온라인 웹 검색에 연결하지 못했어요.');
  }

  const raw = await readLimitedText(res, MAX_RESPONSE_BYTES);
  let reply;
  try {
    reply = JSON.parse(raw);
  } catch {
    throw problem(502, 'invalid', '웹 검색 결과를 해석하지 못했어요.');
  }

  if (billing && reply?.usage) {
    const cost = actualCostMicro(env, searchConfig.model, reply.usage);
    await billing.settle(reply.usage, cost);
  }

  return extractWebSearchOutput(reply);
}

function assertOpenAIConfig(config) {
  if (!config?.apiKey || typeof config?.baseUrl !== 'string') {
    throw problem(503, 'setup', '운영자가 OpenAI API 설정을 확인해야 해요.');
  }
  let parsed;
  try {
    parsed = new URL(config.baseUrl);
  } catch {
    throw problem(503, 'setup', '운영자가 OpenAI API 주소를 확인해야 해요.');
  }
  if (parsed.origin !== 'https://api.openai.com') {
    throw problem(503, 'setup', 'OpenAI 공식 API 주소만 사용할 수 있어요.');
  }
}

async function readLimitedBytes(res, limit) {
  const cl = Number(res.headers.get('content-length'));
  if (Number.isFinite(cl) && cl > limit) {
    throw problem(413, 'file_too_large', '생성된 파일 크기가 허용 범위(8MB)를 초과했어요.');
  }
  const reader = res.body?.getReader();
  if (!reader) return new Uint8Array(0);
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel();
        throw problem(413, 'file_too_large', '생성된 파일 크기가 허용 범위(8MB)를 초과했어요.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function bytesToBase64(bytes) {
  let binary = '';
  const chunkSize = 0x4000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function sanitizeOutputFilename(raw, fallbackExt = 'bin') {
  const base = typeof raw === 'string'
    ? raw.replace(/\\/g, '/').split('/').pop().replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '').trim()
    : '';
  if (base && base !== '.' && base !== '..') {
    return base.slice(0, 120);
  }
  return `yogi-output.${fallbackExt}`;
}

function guessMimeType(filename, contentTypeHeader) {
  const extMatch = /\.([a-z0-9]{1,8})$/i.exec(filename || '');
  if (extMatch) {
    const mapped = MIME_BY_EXT[extMatch[1].toLowerCase()];
    if (mapped) return mapped;
  }
  const ct = typeof contentTypeHeader === 'string' ? contentTypeHeader.split(';')[0].trim().toLowerCase() : '';
  return ct || 'application/octet-stream';
}

export async function runImageGeneration({
  config,
  prompt,
  size = '1024x1024',
  quality = 'medium',
  send = fetch,
  signal,
  billing,
}) {
  assertOpenAIConfig(config);
  const cleanPrompt = typeof prompt === 'string' ? prompt.trim() : '';
  if (!cleanPrompt || cleanPrompt.length > 2000) {
    throw problem(400, 'invalid', '이미지 생성 프롬프트를 확인해 주세요.');
  }

  const safeSize = ALLOWED_IMAGE_SIZES.has(size) ? size : '1024x1024';
  const safeQuality = ALLOWED_IMAGE_QUALITIES.has(quality) ? quality : 'medium';
  const effectiveSignal = signal
    ? AbortSignal.any([signal, AbortSignal.timeout(90_000)])
    : AbortSignal.timeout(90_000);

  const res = await postOpenAI(
    send,
    config.baseUrl + '/images/generations',
    config.apiKey,
    {
      model: config.imageModel || 'gpt-image-1',
      prompt: cleanPrompt,
      size: safeSize,
      quality: safeQuality,
      n: 1,
    },
    { signal: effectiveSignal, billing }
  );

  if ([401, 403, 404].includes(res.status)) {
    throw problem(503, 'setup', '운영자가 OpenAI 이미지 모델 설정을 확인해야 해요.');
  }
  if (res.status === 400) {
    throw problem(400, 'invalid', '요청한 이미지를 생성할 수 없어요. 표현을 바꿔 다시 시도해 주세요.');
  }
  if (!res.ok) {
    throw problem(502, 'network', '이미지 생성 서버에 연결하지 못했어요.');
  }

  const raw = await readLimitedText(res, MAX_IMAGE_RESPONSE_BYTES);
  let reply;
  try {
    reply = JSON.parse(raw);
  } catch {
    throw problem(502, 'invalid', '이미지 생성 응답을 해석하지 못했어요.');
  }

  const item = Array.isArray(reply?.data) ? reply.data[0] : null;
  let mimeType = 'image/png';
  let imageDataUrl = '';

  if (typeof item?.b64_json === 'string' && item.b64_json.trim()) {
    const cleanB64 = item.b64_json.replace(/\s+/g, '');
    if (Math.floor((cleanB64.length * 3) / 4) > MAX_CONTAINER_FILE_BYTES) {
      throw problem(413, 'file_too_large', '생성된 이미지 크기가 허용 범위를 초과했어요.');
    }
    imageDataUrl = `data:image/png;base64,${cleanB64}`;
  } else if (typeof item?.url === 'string' && item.url.trim()) {
    let imgUrl;
    try {
      imgUrl = new URL(item.url.trim());
    } catch {
      throw problem(502, 'invalid', '생성된 이미지 주소를 확인할 수 없어요.');
    }
    if (imgUrl.protocol !== 'https:' || !OPENAI_IMAGE_CDN_RE.test(imgUrl.hostname)) {
      throw problem(502, 'invalid', '허용되지 않은 이미지 저장소 응답이에요.');
    }
    let imgRes;
    try {
      imgRes = await send(imgUrl.href, {
        method: 'GET',
        redirect: 'error',
        cache: 'no-store',
        signal: effectiveSignal,
      });
    } catch {
      throw problem(502, 'network', '생성된 이미지를 불러오지 못했어요.');
    }
    if (!imgRes.ok) {
      throw problem(502, 'network', '생성된 이미지를 불러오지 못했어요.');
    }
    const bytes = await readLimitedBytes(imgRes, MAX_CONTAINER_FILE_BYTES);
    const ct = imgRes.headers.get('content-type')?.split(';')[0].trim().toLowerCase() || '';
    mimeType = ['image/png', 'image/webp', 'image/jpeg'].includes(ct) ? ct : 'image/png';
    imageDataUrl = `data:${mimeType};base64,${bytesToBase64(bytes)}`;
  } else {
    throw problem(502, 'invalid', '생성된 이미지 데이터를 확인하지 못했어요.');
  }

  const ext = mimeType === 'image/webp' ? 'webp' : (mimeType === 'image/jpeg' ? 'jpg' : 'png');
  const filename = `yogi-image-${Date.now()}.${ext}`;
  const revisedPrompt = typeof item?.revised_prompt === 'string' && item.revised_prompt.trim()
    ? item.revised_prompt.trim()
    : cleanPrompt;

  return {
    imageDataUrl,
    revisedPrompt,
    mimeType,
    filename,
    usage: reply?.usage || null,
  };
}

function extractCodeInterpreterResult(reply) {
  const texts = [];
  const citations = [];
  const seen = new Set();
  let defaultContainerId = '';

  for (const item of reply?.output || []) {
    if (item?.type === 'code_interpreter_call' && typeof item.container_id === 'string' && item.container_id.trim()) {
      defaultContainerId = item.container_id.trim();
    }
  }

  for (const item of reply?.output || []) {
    if (item?.type !== 'message' || !Array.isArray(item.content)) continue;
    for (const part of item.content) {
      if (part?.type !== 'output_text' || typeof part.text !== 'string') continue;
      texts.push(part.text);
      for (const ann of part.annotations || []) {
        if (ann?.type !== 'container_file_citation') continue;
        const containerId = String(ann.container_id || defaultContainerId || '').trim();
        const fileId = String(ann.file_id || '').trim();
        if (!containerId || !fileId) continue;
        const key = `${containerId}:${fileId}`;
        if (seen.has(key)) continue;
        seen.add(key);
        citations.push({
          containerId,
          fileId,
          filename: typeof ann.filename === 'string' ? ann.filename : '',
        });
      }
    }
  }

  return {
    summary: texts.join('\n').trim().slice(0, 4000),
    citations: citations.slice(0, 5),
  };
}

export async function runCodeInterpreter({
  config,
  task,
  outputFormat = 'xlsx',
  dataSummary = '',
  locale = 'ko',
  maxOutputTokens = 2400,
  send = fetch,
  signal,
  billing,
}) {
  assertOpenAIConfig(config);
  const cleanTask = typeof task === 'string' ? task.trim() : '';
  if (!cleanTask || cleanTask.length > 4000) {
    throw problem(400, 'invalid', '파일 생성 요청 내용을 확인해 주세요.');
  }
  const fmt = ALLOWED_RICH_FORMATS.has(outputFormat) ? outputFormat : 'xlsx';
  const cleanData = typeof dataSummary === 'string' ? dataSummary.trim().slice(0, 12_000) : '';
  const isKo = locale !== 'en';

  const instructions = isKo
    ? `Python Code Interpreter를 사용해 요청된 .${fmt} 파일을 깔끔하고 전문적인 형식으로 생성해 /mnt/data/ 경로에 저장하세요. 생성한 파일을 결과에 첨부하고, 완료 후 사용자에게 전문 용어 없이 핵심 내용을 간결한 한국어로 요약해 주세요.`
    : `Use the Python Code Interpreter to generate a clean, polished .${fmt} artifact saved under /mnt/data/. Cite/attach the generated file in your response and summarize what was created concisely in plain English without developer jargon.`;

  const input = [
    `Requested output format: .${fmt}`,
    `Task: ${cleanTask}`,
    ...(cleanData ? [`Data / source material:\n${cleanData}`] : []),
  ].join('\n\n');

  const effectiveSignal = signal
    ? AbortSignal.any([signal, AbortSignal.timeout(90_000)])
    : AbortSignal.timeout(90_000);

  const res = await postOpenAI(
    send,
    config.baseUrl + '/responses',
    config.apiKey,
    {
      model: config.model,
      instructions,
      input,
      tools: [{ type: 'code_interpreter', container: { type: 'auto' } }],
      max_output_tokens: Math.min(maxOutputTokens, PRESERVED_PRICING.MAX_OUTPUT_TOKENS),
      service_tier: 'default',
      store: false,
      stream: false,
    },
    { signal: effectiveSignal, billing }
  );

  if ([400, 401, 403, 404].includes(res.status)) {
    throw problem(503, 'setup', '운영자가 OpenAI 코드 인터프리터 설정을 확인해야 해요.');
  }
  if (!res.ok) {
    throw problem(502, 'network', '파일 생성 서버에 연결하지 못했어요.');
  }

  const raw = await readLimitedText(res, MAX_RESPONSE_BYTES);
  let reply;
  try {
    reply = JSON.parse(raw);
  } catch {
    throw problem(502, 'invalid', '파일 생성 응답을 해석하지 못했어요.');
  }

  const { summary, citations } = extractCodeInterpreterResult(reply);
  const files = [];

  for (const cite of citations) {
    if (!CONTAINER_ID_RE.test(cite.containerId) || !CONTAINER_ID_RE.test(cite.fileId)) {
      continue;
    }
    const fileUrl = `${config.baseUrl}/containers/${encodeURIComponent(cite.containerId)}/files/${encodeURIComponent(cite.fileId)}/content`;
    let fileRes;
    try {
      fileRes = await send(fileUrl, {
        method: 'GET',
        headers: { authorization: 'Bearer ' + config.apiKey },
        redirect: 'error',
        cache: 'no-store',
        signal: effectiveSignal,
      });
    } catch {
      throw problem(502, 'network', '생성된 파일을 다운로드하지 못했어요.');
    }
    if (!fileRes.ok) {
      throw problem(502, 'network', '생성된 파일을 다운로드하지 못했어요.');
    }
    const bytes = await readLimitedBytes(fileRes, MAX_CONTAINER_FILE_BYTES);
    const filename = sanitizeOutputFilename(cite.filename, fmt);
    const mimeType = guessMimeType(filename, fileRes.headers.get('content-type'));
    files.push({
      filename,
      mimeType,
      base64: bytesToBase64(bytes),
      sizeBytes: bytes.byteLength,
    });
  }

  return {
    summary,
    files,
    usage: reply?.usage || null,
  };
}

function decodeWakeAudioBase64(rawAudio) {
  if (typeof rawAudio !== 'string' || !rawAudio.trim()) {
    throw problem(400, 'invalid', '음성 데이터가 비어 있어요.');
  }
  let raw = rawAudio.trim();
  let detectedMime = '';
  const dataUriMatch = /^data:([^;,\s]+)(?:;[^,]*)?;base64,(.+)$/i.exec(raw);
  if (dataUriMatch) {
    detectedMime = dataUriMatch[1].toLowerCase();
    raw = dataUriMatch[2];
  }
  const cleanB64 = raw.replace(/\s+/g, '');
  if (!cleanB64 || cleanB64.length % 4 === 1 || !/^[A-Za-z0-9+/]*={0,2}$/.test(cleanB64)) {
    throw problem(400, 'invalid', '음성 데이터 형식이 올바르지 않아요.');
  }
  const padding = cleanB64.endsWith('==') ? 2 : (cleanB64.endsWith('=') ? 1 : 0);
  const estimatedBytes = Math.floor((cleanB64.length * 3) / 4) - padding;
  if (estimatedBytes <= 0) {
    throw problem(400, 'invalid', '음성 데이터가 비어 있어요.');
  }
  if (estimatedBytes > MAX_WAKE_AUDIO_BYTES) {
    throw problem(413, 'audio_too_large', '호출 확인용 음성 크기가 허용 범위(256KB)를 초과했어요.');
  }
  let binary;
  try {
    binary = atob(cleanB64);
  } catch {
    throw problem(400, 'invalid', '음성 데이터 형식이 올바르지 않아요.');
  }
  if (binary.length === 0 || binary.length > MAX_WAKE_AUDIO_BYTES) {
    throw problem(413, 'audio_too_large', '호출 확인용 음성 크기가 허용 범위(256KB)를 초과했어요.');
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return { bytes, detectedMime };
}

export async function runWakeWordCheck({
  config,
  audioBase64,
  mimeType = 'audio/webm',
  locale = 'ko',
  send = fetch,
  signal,
}) {
  assertOpenAIConfig(config);
  const { bytes, detectedMime } = decodeWakeAudioBase64(audioBase64);
  const rawMime = typeof mimeType === 'string' && mimeType.trim()
    ? mimeType.split(';')[0].trim().toLowerCase()
    : (detectedMime || 'audio/webm');
  const safeMime = Object.hasOwn(ALLOWED_WAKE_AUDIO_MIME, rawMime) ? rawMime : 'audio/webm';
  const ext = ALLOWED_WAKE_AUDIO_MIME[safeMime] || 'webm';

  const form = new FormData();
  form.append('file', new Blob([bytes], { type: safeMime }), `wake.${ext}`);
  form.append('model', WAKE_TRANSCRIBE_MODEL);
  form.append('prompt', WAKE_TRANSCRIBE_PROMPT);
  form.append('language', locale === 'en' ? 'en' : 'ko');
  form.append('response_format', 'json');

  const effectiveSignal = signal
    ? AbortSignal.any([signal, AbortSignal.timeout(12_000)])
    : AbortSignal.timeout(12_000);

  let res;
  try {
    res = await send(config.baseUrl + '/audio/transcriptions', {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + config.apiKey,
      },
      body: form,
      redirect: 'error',
      cache: 'no-store',
      signal: effectiveSignal,
    });
  } catch {
    throw problem(503, 'network', '음성 호출 확인 서버에 연결하지 못했어요.');
  }

  if (res.status === 402) {
    throw problem(503, 'provider_billing', '요기 운영자가 OpenAI 결제 상태를 확인해야 해요.');
  }
  if (res.status === 429) {
    throw problem(503, 'provider_busy', '음성 호출 확인 요청이 몰렸어요. 잠시 후 다시 시도해 주세요.');
  }
  if ([401, 403, 404].includes(res.status)) {
    throw problem(503, 'setup', '운영자가 OpenAI 음성 인식 설정을 확인해야 해요.');
  }
  if (!res.ok) {
    throw problem(502, 'network', '음성 호출 확인 응답을 받지 못했어요.');
  }

  const rawText = await readLimitedText(res, 32 * 1024);
  let reply;
  try {
    reply = JSON.parse(rawText);
  } catch {
    throw problem(502, 'invalid', '음성 호출 확인 응답을 해석하지 못했어요.');
  }
  const transcript = typeof reply?.text === 'string' ? reply.text.trim().slice(0, 300) : '';
  return {
    transcript,
    model: WAKE_TRANSCRIBE_MODEL,
  };
}
