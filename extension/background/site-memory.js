// Local-Only Per-Site Pattern Memory (LRU 60 hosts, <= 800 bytes/record, zero PII/passwords).
// Stored strictly in chrome.storage.local under 'yogiSiteMemory'.

export const SITE_MEMORY_KEY = 'yogiSiteMemory';
export const USER_MEMORY_NOTES_KEY = 'yogiUserMemoryNotes';
const MAX_HOSTS = 60;
const MAX_USER_NOTES = 40;
const MAX_RECORD_BYTES = 800;
const MAX_PROMPT_CHARS = 600;
const MAX_LANDMARKS = 6;
const MAX_WORKFLOWS = 4;

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const JWT_RE = /\beyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\b/g;
const BEARER_RE = /\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi;
const SECRET_TOKEN_RE = /\b(?:sb_secret_|sk-[A-Za-z0-9_-]{8,}|ghp_[A-Za-z0-9]{10,}|GOCSPX-[A-Za-z0-9_-]{8,})[A-Za-z0-9_-]*/g;
const KV_SECRET_RE = /(?:(?:password|passwd|pwd|pw|passcode|passphrase|secret|token|api_?key|access_?key|auth_?key)\s*[:=]\s*|비밀번호\s*(?:[:=]\s*|\s+(?!입력|변경|찾기|재설정|확인|저장|보기|표시|숨기기|필드|입력칸))|암호\s*(?:[:=]\s*|\s+(?!입력|변경|재설정|확인)))(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi;
const KV_SECRET_TEST_RE = /(?:(?:password|passwd|pwd|pw|passcode|passphrase|secret|token|api_?key|access_?key|auth_?key)\s*[:=]\s*|비밀번호\s*(?:[:=]\s*|\s+(?!입력|변경|찾기|재설정|확인|저장|보기|표시|숨기기|필드|입력칸))|암호\s*(?:[:=]\s*|\s+(?!입력|변경|재설정|확인)))(?:"[^"]*"|'[^']*'|[^\s,;]+)/i;
const HASH_TOKEN_RE = /#(?:[^\s#]*&)?(?:access_token|id_token|refresh_token|token|secret|password)=[^\s&]*/gi;
const LONG_DIGITS_RE = /(?:\+?\d[\d\s.-]{6,}\d|\b\d{8,}\b)/g;
const QUERY_STRING_RE = /\?[^\s"'<>#]*/g;
const SENSITIVE_HINT_RE = /(?:pass(?:word|wd|code)?|비밀번호|암호|otp|인증번호|보안코드|vault|cvv|cvc|ssn|주민등록|카드번호)/i;

let memoryMutex = Promise.resolve();

function serializeOp(fn) {
  const next = memoryMutex.then(fn, fn);
  memoryMutex = next.catch(() => {});
  return next;
}

function utf8ByteLength(str) {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).length;
  }
  return str.length;
}

export function normalizeHost(url) {
  const raw = String(url || '').trim();
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.hostname.toLowerCase().replace(/^www\./, '').replace(/\.+$/, '');
  } catch {
    return '';
  }
}

export function scrubMemoryText(raw, maxLen = 120) {
  let s = String(raw || '');
  if (!s) return '';
  s = s
    .replace(HASH_TOKEN_RE, '')
    .replace(QUERY_STRING_RE, '')
    .replace(JWT_RE, '[token]')
    .replace(BEARER_RE, 'Bearer [token]')
    .replace(SECRET_TOKEN_RE, '[secret]')
    .replace(KV_SECRET_RE, '[redacted]')
    .replace(EMAIL_RE, '[email]')
    .replace(LONG_DIGITS_RE, '[num]')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return s.slice(0, maxLen).trim();
}

function buildPathPattern(rawUrl) {
  if (!rawUrl) return '/';
  try {
    const u = new URL(rawUrl);
    const segments = u.pathname.split('/').filter(Boolean).slice(0, 4);
    const patternSegs = segments.map((seg) => {
      if (/^\d+$/.test(seg) || /^[0-9a-f]{8,}$/i.test(seg) || /^[A-Za-z0-9_-]{18,}$/.test(seg)) {
        return '*';
      }
      return scrubMemoryText(seg, 24);
    });
    return ('/' + patternSegs.join('/')).slice(0, 48) || '/';
  } catch {
    return '/';
  }
}

function classifyGoalKind(goal = '') {
  const g = String(goal || '').toLowerCase();
  if (/(?:과제|assignment|homework|essay|보고서|문서|docs|study|공부|요약|정리|노트)/i.test(g)) return 'study_doc';
  if (/(?:검색|찾아|search|look\s*up|research|조사|비교)/i.test(g)) return 'research';
  if (/(?:그래프|함수|graph|plot|canvas|지오지브라|geogebra|draw|그려)/i.test(g)) return 'graph_canvas';
  if (/(?:가격|쇼핑|상품|price|shop|cart|리뷰)/i.test(g)) return 'shopping';
  return 'web_task';
}

function enforceRecordBudget(record) {
  const out = {
    host: String(record.host || ''),
    updatedAt: Number.isFinite(record.updatedAt) ? record.updatedAt : Date.now(),
    landmarks: Array.isArray(record.landmarks) ? record.landmarks.slice(0, MAX_LANDMARKS) : [],
    workflows: Array.isArray(record.workflows) ? record.workflows.slice(0, MAX_WORKFLOWS) : [],
  };

  while (utf8ByteLength(JSON.stringify(out)) > MAX_RECORD_BYTES) {
    if (out.workflows.length > 1) {
      out.workflows.pop();
    } else if (out.landmarks.length > 1) {
      out.landmarks.pop();
    } else if (out.workflows.length > 0) {
      out.workflows[0].summary = String(out.workflows[0].summary || '').slice(0, Math.max(16, Math.floor(out.workflows[0].summary.length * 0.7)));
      if (out.workflows[0].summary.length <= 20) out.workflows.pop();
    } else if (out.landmarks.length > 0) {
      out.landmarks.pop();
    } else {
      break;
    }
  }
  return out;
}

async function readAllRecords() {
  try {
    const res = await globalThis.chrome?.storage?.local?.get?.(SITE_MEMORY_KEY);
    const raw = res?.[SITE_MEMORY_KEY];
    if (!Array.isArray(raw)) return [];
    return raw.filter((r) => r && typeof r === 'object' && typeof r.host === 'string' && r.host);
  } catch {
    return [];
  }
}

async function writeAllRecords(records) {
  const bounded = (Array.isArray(records) ? records : [])
    .filter((r) => r && typeof r === 'object' && typeof r.host === 'string' && r.host)
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    .slice(0, MAX_HOSTS)
    .map(enforceRecordBudget);
  try {
    await globalThis.chrome?.storage?.local?.set?.({ [SITE_MEMORY_KEY]: bounded });
  } catch {}
  return bounded;
}

export async function getSiteMemoryForUrl(url) {
  const host = normalizeHost(url);
  if (!host) return null;
  const records = await readAllRecords();
  const match = records.find((r) => r.host === host);
  if (!match) return null;

  const compact = {
    host: match.host,
    landmarks: (Array.isArray(match.landmarks) ? match.landmarks : []).slice(0, MAX_LANDMARKS),
    workflows: (Array.isArray(match.workflows) ? match.workflows : []).slice(0, MAX_WORKFLOWS),
  };

  while (JSON.stringify(compact).length > MAX_PROMPT_CHARS) {
    if (compact.workflows.length > 1) {
      compact.workflows.pop();
    } else if (compact.landmarks.length > 1) {
      compact.landmarks.pop();
    } else if (compact.workflows.length > 0) {
      compact.workflows.pop();
    } else if (compact.landmarks.length > 0) {
      compact.landmarks.pop();
    } else {
      break;
    }
  }

  if (!compact.landmarks.length && !compact.workflows.length) return null;
  return compact;
}

export async function distillTaskIntoSiteMemory(taskState) {
  if (!taskState || taskState.status !== 'done') return null;
  const primaryUrl = taskState.activeUrl || taskState.lastPerceptionDigest?.url || taskState.tabUrl || '';
  const host = normalizeHost(primaryUrl);
  if (!host) return null;

  const steps = Array.isArray(taskState.stepHistory) ? taskState.stepHistory : [];
  if (steps.length === 0 && !taskState.summary) return null;

  // Extract safe landmarks & workflow summary while skipping any credential/password/vault step
  const safeSteps = steps.filter((step) => {
    if (!step || typeof step !== 'object') return false;
    if (step.tool === 'fill_vault_credential') return false;
    if (step.outcome === 'error' || step.outcome === 'blocked_loop') return false;
    const stepHost = step.url ? normalizeHost(step.url) : host;
    if (step.url && stepHost && stepHost !== host) return false;
    const hayRaw = [step.refLabel, step.label, step.detail, step.reason].filter(Boolean).join(' ');
    const hayAfterKvRedaction = hayRaw.replace(KV_SECRET_RE, '[redacted]');
    if (SENSITIVE_HINT_RE.test(hayAfterKvRedaction)) return false;
    return true;
  });

  const rawSummaryText = taskState.summary ? String(taskState.summary) : '';
  const summaryAfterKv = rawSummaryText.replace(KV_SECRET_RE, '[redacted]');
  const summaryStillSensitiveUi = Boolean(summaryAfterKv && SENSITIVE_HINT_RE.test(summaryAfterKv));
  const cleanedSummary = summaryStillSensitiveUi ? '' : scrubMemoryText(rawSummaryText, 96);
  if (safeSteps.length === 0 && !cleanedSummary) return null;

  const newLandmarks = [];
  for (const step of safeSteps) {
    const label = scrubMemoryText(step.refLabel || step.label || '', 36);
    if (!label) continue;
    const role = scrubMemoryText(
      step.role || (step.tool === 'type' ? 'textbox' : (step.tool === 'select' ? 'combobox' : 'control')),
      24
    ) || 'control';
    const effectHint = scrubMemoryText(
      step.effectHint || (step.tool === 'type' ? 'edits_text' : (step.outcome === 'navigated' ? 'navigates' : 'interacts')),
      24
    ) || 'interacts';
    const pathPattern = buildPathPattern(step.url || primaryUrl);
    newLandmarks.push({ label, role, effectHint, pathPattern });
  }

  const safeGoal = scrubMemoryText(taskState.goal || '', 120);
  const goalKind = classifyGoalKind(safeGoal);
  const actionTools = [...new Set(safeSteps.map((s) => s.tool).filter(Boolean))].slice(0, 4);
  const firstLabel = scrubMemoryText(safeSteps[0]?.refLabel || safeSteps[0]?.label || '', 36);
  const fallbackToolsSummary = actionTools.length > 0
    ? `${actionTools.join(' -> ')}${firstLabel ? ` (${firstLabel})` : ''}`
    : '';
  let summary = cleanedSummary || scrubMemoryText(fallbackToolsSummary, 96);
  if (summary && (SENSITIVE_HINT_RE.test(summary) || KV_SECRET_TEST_RE.test(summary))) {
    summary = scrubMemoryText(fallbackToolsSummary, 96);
  }

  return serializeOp(async () => {
    const records = await readAllRecords();
    const existing = records.find((r) => r.host === host) || {
      host,
      updatedAt: Date.now(),
      landmarks: [],
      workflows: [],
    };

    const landmarkMap = new Map();
    for (const lm of [...newLandmarks, ...(existing.landmarks || [])]) {
      if (!lm?.label) continue;
      const key = `${lm.label.toLowerCase()}|${lm.pathPattern || '/'}`;
      if (!landmarkMap.has(key)) landmarkMap.set(key, lm);
    }

    const mergedWorkflows = [...(existing.workflows || [])];
    if (summary) {
      const wfIdx = mergedWorkflows.findIndex((w) => w.goalKind === goalKind && w.summary === summary);
      if (wfIdx >= 0) {
        mergedWorkflows[wfIdx] = {
          ...mergedWorkflows[wfIdx],
          hits: (Number(mergedWorkflows[wfIdx].hits) || 1) + 1,
        };
      } else {
        mergedWorkflows.unshift({ goalKind, summary, hits: 1 });
      }
    }

    const updatedRecord = enforceRecordBudget({
      host,
      updatedAt: Date.now(),
      landmarks: [...landmarkMap.values()].slice(0, MAX_LANDMARKS),
      workflows: mergedWorkflows.slice(0, MAX_WORKFLOWS),
    });

    const nextRecords = [updatedRecord, ...records.filter((r) => r.host !== host)];
    await writeAllRecords(nextRecords);
    return updatedRecord;
  });
}

export async function clearSiteMemory(host = null) {
  return serializeOp(async () => {
    if (!host) {
      try {
        await globalThis.chrome?.storage?.local?.remove?.(SITE_MEMORY_KEY);
      } catch {}
      return true;
    }
    const raw = String(host).trim().toLowerCase();
    const targetHost = raw.includes('://') ? normalizeHost(raw) : raw.replace(/^www\./, '').replace(/\.+$/, '');
    if (!targetHost) return false;
    const records = await readAllRecords();
    const next = records.filter((r) => r.host !== targetHost);
    await writeAllRecords(next);
    return next.length !== records.length;
  });
}

// ==================== v2.10 Inspectable & Editable Memory CRUD ====================

async function readUserMemoryNotes() {
  try {
    const res = await globalThis.chrome?.storage?.local?.get?.(USER_MEMORY_NOTES_KEY);
    const list = res?.[USER_MEMORY_NOTES_KEY];
    return Array.isArray(list) ? list.filter((n) => n && typeof n === 'object' && typeof n.id === 'string' && typeof n.text === 'string') : [];
  } catch {
    return [];
  }
}

export async function listAllMemories() {
  const [notes, sites] = await Promise.all([readUserMemoryNotes(), readAllRecords()]);
  return {
    notes: notes.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)),
    sites: sites.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)),
  };
}

export async function upsertUserMemoryNote({ id = null, text = '', category = 'preference' } = {}) {
  const cleaned = scrubMemoryText(text, 220);
  if (!cleaned) return null;
  return serializeOp(async () => {
    const notes = await readUserMemoryNotes();
    const now = Date.now();
    const targetId = typeof id === 'string' && id.trim() ? id.trim() : `mem_${now}_${Math.random().toString(16).slice(2, 7)}`;
    const idx = notes.findIndex((n) => n.id === targetId);
    const nextNote = {
      id: targetId,
      text: cleaned,
      category: ['preference', 'site', 'fact'].includes(category) ? category : 'preference',
      updatedAt: now,
    };
    const next = idx >= 0
      ? notes.map((n, i) => (i === idx ? nextNote : n))
      : [nextNote, ...notes].slice(0, MAX_USER_NOTES);
    await globalThis.chrome?.storage?.local?.set?.({ [USER_MEMORY_NOTES_KEY]: next });
    return nextNote;
  });
}

export async function deleteUserMemoryNote(id) {
  const targetId = typeof id === 'string' ? id.trim() : '';
  if (!targetId) return false;
  return serializeOp(async () => {
    const notes = await readUserMemoryNotes();
    const next = notes.filter((n) => n.id !== targetId);
    if (next.length === notes.length) return false;
    await globalThis.chrome?.storage?.local?.set?.({ [USER_MEMORY_NOTES_KEY]: next });
    return true;
  });
}

export async function updateSiteMemoryNote(host, summary) {
  const raw = String(host || '').trim().toLowerCase();
  const targetHost = raw.includes('://') ? normalizeHost(raw) : raw.replace(/^www\./, '').replace(/\.+$/, '');
  const cleanSummary = scrubMemoryText(summary, 140);
  if (!targetHost || !cleanSummary) return null;
  return serializeOp(async () => {
    const records = await readAllRecords();
    const existing = records.find((r) => r.host === targetHost) || {
      host: targetHost,
      updatedAt: Date.now(),
      landmarks: [],
      workflows: [],
    };
    const updatedRecord = enforceRecordBudget({
      ...existing,
      updatedAt: Date.now(),
      workflows: [{ goalKind: 'user_note', summary: cleanSummary, hits: 1 }, ...(existing.workflows || []).filter((w) => w.goalKind !== 'user_note')].slice(0, MAX_WORKFLOWS),
    });
    const next = [updatedRecord, ...records.filter((r) => r.host !== targetHost)];
    await writeAllRecords(next);
    return updatedRecord;
  });
}

export async function clearAllMemories() {
  return serializeOp(async () => {
    try {
      await globalThis.chrome?.storage?.local?.remove?.([SITE_MEMORY_KEY, USER_MEMORY_NOTES_KEY]);
    } catch {}
    return true;
  });
}
