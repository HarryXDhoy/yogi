// Local-Only Access Log (사용 기록) & Vault Auto-Lock Controls for Yogi v2.10.0.
// Writes structured audit entries to chrome.storage.local BEFORE executing Vault fills,
// consequential sends/submits, or deletes. Rolling 365-day retention, capped at 2,000 entries.

export const ACCESS_LOG_STORAGE_KEY = 'yogiAccessLog';
export const VAULT_LOCK_STATE_KEY = 'yogiVaultLockState';

export const ALLOWED_AUTO_LOCK_DAYS = Object.freeze([1, 7, 14, 30]);
export const DEFAULT_AUTO_LOCK_DAYS = 7;
const MAX_ACCESS_LOG_ENTRIES = 2000;
const RETENTION_MS = 365 * 86_400_000;
const SEVEN_DAYS_MS = 7 * 86_400_000;
const VALID_CATEGORIES = new Set(['read', 'fill_send', 'delete']);

let logMutex = Promise.resolve();
function serializeLogOp(fn) {
  const next = logMutex.then(fn, fn);
  logMutex = next.catch(() => {});
  return next;
}

export function extractAccessDomain(rawUrlOrDomain) {
  const raw = String(rawUrlOrDomain || '').trim();
  if (!raw) return 'chrome';
  try {
    const parsed = /^https?:\/\//i.test(raw) ? new URL(raw) : new URL(`https://${raw}`);
    return parsed.hostname.toLowerCase().replace(/^www\./, '').slice(0, 120) || 'chrome';
  } catch {
    return raw.toLowerCase().replace(/^www\./, '').replace(/[^a-z0-9.-]/g, '').slice(0, 120) || 'chrome';
  }
}

function sanitizeAccessEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const ts = Number.isFinite(raw.ts) ? Math.floor(raw.ts) : Date.now();
  const category = VALID_CATEGORIES.has(raw.category) ? raw.category : 'read';
  const domain = extractAccessDomain(raw.domain || raw.tabUrl);
  const label = String(raw.label || '').replace(/[\r\n\u0000-\u001F\u007F]+/g, ' ').trim().slice(0, 160) || domain;
  const rawAction = String(raw.rawAction || '').replace(/[\r\n\u0000-\u001F\u007F]+/g, ' ').trim().slice(0, 200);
  const tabUrl = typeof raw.tabUrl === 'string' ? raw.tabUrl.trim().slice(0, 300) : '';
  const id = typeof raw.id === 'string' && raw.id.trim()
    ? raw.id.trim().slice(0, 64)
    : `alog_${ts}_${Math.random().toString(16).slice(2, 8)}`;
  return { id, ts, category, domain, label, rawAction, tabUrl };
}

function pruneEntries(entries, now = Date.now()) {
  const cutoff = now - RETENTION_MS;
  return (Array.isArray(entries) ? entries : [])
    .map(sanitizeAccessEntry)
    .filter((e) => e && e.ts >= cutoff)
    .sort((a, b) => b.ts - a.ts)
    .slice(0, MAX_ACCESS_LOG_ENTRIES);
}

// Writes an audit log entry synchronously/atomically BEFORE action execution.
// Throws if storage write fails so callers (e.g. Vault autofill) can abort safely.
export async function appendAccessLog(entry, { now = Date.now() } = {}) {
  const storage = globalThis.chrome?.storage?.local;
  if (!storage || typeof storage.get !== 'function' || typeof storage.set !== 'function') {
    throw new Error('access_log_storage_unavailable');
  }
  return serializeLogOp(async () => {
    const clean = sanitizeAccessEntry({ ...entry, ts: Number.isFinite(entry?.ts) ? entry.ts : now });
    if (!clean) throw new Error('access_log_invalid_entry');
    const existingRes = await storage.get(ACCESS_LOG_STORAGE_KEY);
    const existing = Array.isArray(existingRes?.[ACCESS_LOG_STORAGE_KEY]) ? existingRes[ACCESS_LOG_STORAGE_KEY] : [];
    const next = pruneEntries([clean, ...existing], now);
    await storage.set({ [ACCESS_LOG_STORAGE_KEY]: next });
    return clean;
  });
}

export async function listAccessLog({ days = 365, limit = 500, now = Date.now() } = {}) {
  const storage = globalThis.chrome?.storage?.local;
  if (!storage || typeof storage.get !== 'function') return [];
  try {
    const res = await storage.get(ACCESS_LOG_STORAGE_KEY);
    const pruned = pruneEntries(res?.[ACCESS_LOG_STORAGE_KEY], now);
    const windowMs = Math.max(1, Number(days) || 365) * 86_400_000;
    const cutoff = now - windowMs;
    return pruned.filter((e) => e.ts >= cutoff).slice(0, Math.max(1, Math.min(MAX_ACCESS_LOG_ENTRIES, Number(limit) || 500)));
  } catch {
    return [];
  }
}

export function summarizeAccessLog7d(entries, now = Date.now()) {
  const cutoff = now - SEVEN_DAYS_MS;
  const counts = { read: 0, fill_send: 0, delete: 0, total: 0 };
  for (const e of Array.isArray(entries) ? entries : []) {
    if (!e || !Number.isFinite(e.ts) || e.ts < cutoff) continue;
    if (e.category === 'fill_send') counts.fill_send += 1;
    else if (e.category === 'delete') counts.delete += 1;
    else counts.read += 1;
    counts.total += 1;
  }
  return counts;
}

export function groupAccessLogByDay(entries, locale = 'ko', now = Date.now()) {
  const isEn = locale === 'en';
  const today = new Date(now);
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const todayStart = startOfDay(today);
  const yesterdayStart = todayStart - 86_400_000;

  const groups = new Map();
  for (const e of Array.isArray(entries) ? entries : []) {
    if (!e || !Number.isFinite(e.ts)) continue;
    const d = new Date(e.ts);
    const dayStart = startOfDay(d);
    let label;
    if (dayStart === todayStart) label = isEn ? 'Today' : '오늘';
    else if (dayStart === yesterdayStart) label = isEn ? 'Yesterday' : '어제';
    else {
      label = isEn
        ? `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}`
        : `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`;
    }
    const key = String(dayStart);
    if (!groups.has(key)) groups.set(key, { key, dayStart, label, items: [] });
    groups.get(key).items.push(e);
  }
  return [...groups.values()].sort((a, b) => b.dayStart - a.dayStart);
}

export async function clearAccessLog() {
  const storage = globalThis.chrome?.storage?.local;
  if (!storage || typeof storage.remove !== 'function') return false;
  return serializeLogOp(async () => {
    await storage.remove(ACCESS_LOG_STORAGE_KEY);
    return true;
  });
}

// ==================== Vault Auto-Lock & Instant Lock Controls ====================

export function normalizeVaultLockState(raw, now = Date.now()) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const days = ALLOWED_AUTO_LOCK_DAYS.includes(Number(src.autoLockDays))
    ? Number(src.autoLockDays)
    : DEFAULT_AUTO_LOCK_DAYS;
  const lastOpenedAt = Number.isFinite(src.lastOpenedAt) && src.lastOpenedAt > 0
    ? src.lastOpenedAt
    : now;
  return {
    autoLockDays: days,
    lastOpenedAt,
    manualLocked: Boolean(src.manualLocked),
  };
}

export function isVaultCurrentlyLocked(lockState, now = Date.now()) {
  if (lockState?.storageError) {
    return { locked: true, reason: 'storage_error', state: normalizeVaultLockState(lockState, now) };
  }
  const st = normalizeVaultLockState(lockState, now);
  if (st.manualLocked) return { locked: true, reason: 'manual_locked', state: st };
  const ttlMs = st.autoLockDays * 86_400_000;
  if ((now - st.lastOpenedAt) > ttlMs) {
    return { locked: true, reason: 'auto_lock_expired', state: st };
  }
  return { locked: false, reason: null, state: st };
}

export async function getVaultLockState(now = Date.now()) {
  const storage = globalThis.chrome?.storage?.local;
  if (!storage || typeof storage.get !== 'function') {
    return { autoLockDays: DEFAULT_AUTO_LOCK_DAYS, lastOpenedAt: 0, manualLocked: true, storageError: true };
  }
  try {
    const res = await storage.get(VAULT_LOCK_STATE_KEY);
    const raw = res?.[VAULT_LOCK_STATE_KEY];
    if (!raw) {
      const init = normalizeVaultLockState(null, now);
      await storage.set({ [VAULT_LOCK_STATE_KEY]: init }).catch(() => {});
      return init;
    }
    return normalizeVaultLockState(raw, now);
  } catch {
    // Fail closed if local storage cannot be read — never unlock Vault on storage errors
    return { autoLockDays: DEFAULT_AUTO_LOCK_DAYS, lastOpenedAt: 0, manualLocked: true, storageError: true };
  }
}

export async function touchVaultOpened(now = Date.now()) {
  const storage = globalThis.chrome?.storage?.local;
  if (!storage || typeof storage.set !== 'function') {
    return { autoLockDays: DEFAULT_AUTO_LOCK_DAYS, lastOpenedAt: 0, manualLocked: true, storageError: true };
  }
  const current = await getVaultLockState(now);
  // Only refresh idle timer when currently UNLOCKED — never silently unlock manual_locked or auto_lock_expired
  const lockCheck = isVaultCurrentlyLocked(current, now);
  if (lockCheck.locked) {
    return current;
  }
  const next = { ...current, lastOpenedAt: now };
  await storage.set({ [VAULT_LOCK_STATE_KEY]: next }).catch(() => {});
  return next;
}

export async function setVaultAutoLockDays(days, now = Date.now()) {
  const safeDays = ALLOWED_AUTO_LOCK_DAYS.includes(Number(days)) ? Number(days) : DEFAULT_AUTO_LOCK_DAYS;
  const current = await getVaultLockState(now);
  const next = { ...current, autoLockDays: safeDays, lastOpenedAt: now };
  await globalThis.chrome?.storage?.local?.set?.({ [VAULT_LOCK_STATE_KEY]: next }).catch(() => {});
  return next;
}

export async function setVaultManualLocked(locked, now = Date.now()) {
  const current = await getVaultLockState(now);
  const next = {
    ...current,
    manualLocked: Boolean(locked),
    ...(locked ? {} : { lastOpenedAt: now }),
  };
  await globalThis.chrome?.storage?.local?.set?.({ [VAULT_LOCK_STATE_KEY]: next }).catch(() => {});
  return next;
}
