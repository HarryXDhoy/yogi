// Local-only WebCrypto AES-GCM Encrypted Yogi Vault (v2.10.0).
// Encrypts credentials on-device with a 256-bit AES-GCM key stored in IndexedDB
// (with a local JWK fallback only when IndexedDB is unavailable, e.g. Node VM tests).
// Plaintext passwords and full usernames NEVER leave the device or enter LLM payloads/logs.
import { getVaultLockState, isVaultCurrentlyLocked } from './access-log.js';

export const VAULT_STORAGE_KEY = 'yogiVaultEntries';
export const VAULT_EXCLUDED_KEY = 'yogiVaultExcludedDomains';
const MAX_EXCLUDED_DOMAINS = 200;
const VAULT_DB_NAME = 'yogi-v2-vault-db';
const VAULT_DB_VERSION = 1;
const VAULT_KEY_STORE = 'keys';
const VAULT_KEY_ID = 'vault_aes_gcm_key';
const VAULT_FALLBACK_JWK_KEY = 'yogiVaultKeyJwk';

const PUBLIC_MULTI_SUFFIXES = new Set([
  'co.kr', 'or.kr', 'ne.kr', 'go.kr', 'ac.kr', 're.kr', 'pe.kr',
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk',
  'co.jp', 'ne.jp', 'or.jp', 'ac.jp', 'go.jp',
  'com.au', 'net.au', 'org.au', 'com.cn', 'com.tw', 'com.hk', 'com.br', 'com.sg',
]);

let writeMutex = Promise.resolve();

function serializeWrite(fn) {
  const next = writeMutex.then(fn, fn);
  writeMutex = next.catch(() => {});
  return next;
}

function isLoopbackHost(host) {
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
}

function bytesToBase64(bytes) {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(b64) {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function getWebCrypto() {
  const c = globalThis.crypto;
  if (!c?.subtle || typeof c.getRandomValues !== 'function') {
    throw new Error('WebCrypto AES-GCM is unavailable.');
  }
  return c;
}

function maskUsernameHint(username) {
  const raw = String(username || '').trim();
  if (!raw) return '';
  const atIdx = raw.indexOf('@');
  if (atIdx > 0) {
    const local = raw.slice(0, atIdx);
    const domain = raw.slice(atIdx + 1);
    const prefix = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
    return `${prefix}***@${domain}`;
  }
  const prefix = raw.length <= 2 ? raw.slice(0, 1) : raw.slice(0, 2);
  return `${prefix}***`;
}

function createVaultError(code, message) {
  const err = new Error(message || code);
  err.code = code;
  return err;
}

export function normalizeVaultDomain(input) {
  const raw = String(input || '').trim().toLowerCase();
  if (!raw) return '';

  const hasExplicitScheme =
    /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ||
    /^(?:javascript|data|vbscript|about|chrome|chrome-extension|file|blob):/i.test(raw);

  let host = '';
  if (hasExplicitScheme) {
    try {
      const parsed = new URL(raw);
      if (parsed.username || parsed.password) return '';
      const pHost = parsed.hostname.toLowerCase().replace(/\.+$/, '');
      if (parsed.protocol === 'https:') {
        host = pHost;
      } else if (parsed.protocol === 'http:' && isLoopbackHost(pHost)) {
        host = pHost;
      } else {
        return '';
      }
    } catch {
      return '';
    }
  } else {
    if (raw.includes('@')) return '';
    const stripped = raw.replace(/^\*\./, '');
    try {
      const parsed = new URL(`https://${stripped}`);
      if (parsed.username || parsed.password) return '';
      host = parsed.hostname.toLowerCase().replace(/\.+$/, '');
    } catch {
      return '';
    }
  }

  if (!host) return '';
  if (isLoopbackHost(host)) return host === '[::1]' ? 'localhost' : host;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return '';
  if (host.includes('..') || !host.includes('.')) return '';
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host)) return '';
  if (PUBLIC_MULTI_SUFFIXES.has(host)) return '';
  return host;
}

export function domainsMatch(entryDomain, pageUrl) {
  const normalizedEntry = normalizeVaultDomain(entryDomain);
  if (!normalizedEntry) return false;

  let parsed;
  try {
    parsed = new URL(String(pageUrl || '').trim());
  } catch {
    return false;
  }

  const pageHost = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  if (!pageHost) return false;

  const isHttps = parsed.protocol === 'https:';
  const isAllowedLocalHttp = parsed.protocol === 'http:' && isLoopbackHost(pageHost);
  if (!isHttps && !isAllowedLocalHttp) return false;

  const canonicalHost = pageHost === '[::1]' ? 'localhost' : pageHost;
  if (normalizedEntry === 'localhost' || normalizedEntry === '127.0.0.1') {
    return canonicalHost === normalizedEntry;
  }

  return canonicalHost === normalizedEntry || canonicalHost.endsWith(`.${normalizedEntry}`);
}

function openVaultKeyDb() {
  return new Promise((resolve, reject) => {
    if (typeof globalThis.indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = globalThis.indexedDB.open(VAULT_DB_NAME, VAULT_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(VAULT_KEY_STORE)) {
        db.createObjectStore(VAULT_KEY_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  });
}

async function getOrCreateVaultKey() {
  const webCrypto = getWebCrypto();

  if (typeof globalThis.indexedDB !== 'undefined') {
    try {
      const db = await openVaultKeyDb();
      try {
        const existing = await new Promise((resolve, reject) => {
          const tx = db.transaction(VAULT_KEY_STORE, 'readonly');
          const req = tx.objectStore(VAULT_KEY_STORE).get(VAULT_KEY_ID);
          req.onsuccess = () => resolve(req.result?.key || null);
          req.onerror = () => reject(req.error);
        });
        if (existing) return existing;

        const created = await webCrypto.subtle.generateKey(
          { name: 'AES-GCM', length: 256 },
          false,
          ['encrypt', 'decrypt'],
        );
        await new Promise((resolve, reject) => {
          const tx = db.transaction(VAULT_KEY_STORE, 'readwrite');
          tx.objectStore(VAULT_KEY_STORE).put({ id: VAULT_KEY_ID, key: created, updatedAt: Date.now() });
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
        return created;
      } finally {
        db.close();
      }
    } catch {
      // Fall through to local JWK fallback only if IndexedDB fails
    }
  }

  const stored = await globalThis.chrome?.storage?.local?.get?.(VAULT_FALLBACK_JWK_KEY).catch(() => null);
  const jwk = stored?.[VAULT_FALLBACK_JWK_KEY];
  if (jwk && typeof jwk === 'object') {
    return webCrypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
  }

  const generated = await webCrypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt'],
  );
  const exportedJwk = await webCrypto.subtle.exportKey('jwk', generated);
  await globalThis.chrome?.storage?.local?.set?.({ [VAULT_FALLBACK_JWK_KEY]: exportedJwk });
  return generated;
}

async function encryptSecretPayload(payload) {
  const webCrypto = getWebCrypto();
  const key = await getOrCreateVaultKey();
  const iv = webCrypto.getRandomValues(new Uint8Array(12)); // 96-bit random IV per save
  const encoded = new TextEncoder().encode(JSON.stringify(payload));
  const cipherBuf = await webCrypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    encoded,
  );
  return {
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(cipherBuf)),
  };
}

async function decryptSecretPayload(entry) {
  if (!entry?.iv || !entry?.ciphertext) {
    throw createVaultError('corrupt_entry', 'Vault entry payload is missing.');
  }
  const webCrypto = getWebCrypto();
  const key = await getOrCreateVaultKey();
  const iv = base64ToBytes(entry.iv);
  const ciphertext = base64ToBytes(entry.ciphertext);
  const plainBuf = await webCrypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    key,
    ciphertext,
  );
  const parsed = JSON.parse(new TextDecoder().decode(plainBuf));
  return {
    username: String(parsed?.username || ''),
    password: String(parsed?.password || ''),
  };
}

async function readRawEntries() {
  try {
    const res = await globalThis.chrome?.storage?.local?.get?.(VAULT_STORAGE_KEY);
    const list = res?.[VAULT_STORAGE_KEY];
    return Array.isArray(list) ? list.filter((e) => e && typeof e === 'object' && typeof e.id === 'string') : [];
  } catch {
    return [];
  }
}

async function writeRawEntries(entries) {
  await globalThis.chrome?.storage?.local?.set?.({ [VAULT_STORAGE_KEY]: entries });
}

function toPublicMetadata(entry) {
  return {
    id: String(entry.id),
    label: String(entry.label || entry.domain || ''),
    domain: String(entry.domain || ''),
    usernameHint: String(entry.usernameHint || ''),
    updatedAt: Number.isFinite(entry.updatedAt) ? entry.updatedAt : 0,
  };
}

export async function listVaultEntries() {
  const entries = await readRawEntries();
  return entries
    .map(toPublicMetadata)
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export async function saveVaultEntry(input = {}) {
  return serializeWrite(async () => {
    const domain = normalizeVaultDomain(input.domain);
    if (!domain) {
      throw createVaultError('invalid_domain', 'Please enter a valid HTTPS domain or localhost.');
    }

    const username = String(input.username || '').trim();
    if (!username) {
      throw createVaultError('invalid_username', 'Username or email is required.');
    }

    const label = String(input.label || '').trim().slice(0, 80) || domain;
    const rawId = typeof input.id === 'string' ? input.id.trim() : '';
    const entries = await readRawEntries();
    const existingIdx = rawId ? entries.findIndex((e) => e.id === rawId) : -1;
    const existing = existingIdx >= 0 ? entries[existingIdx] : null;

    let password = typeof input.password === 'string' ? input.password : '';
    if (!password) {
      if (!existing) {
        throw createVaultError('invalid_password', 'Password is required.');
      }
      const prevSecret = await decryptSecretPayload(existing);
      password = prevSecret.password;
      if (!password) {
        throw createVaultError('invalid_password', 'Password is required.');
      }
    }

    const encrypted = await encryptSecretPayload({ username, password });
    const now = Date.now();
    const id = existing?.id || rawId || (
      typeof globalThis.crypto?.randomUUID === 'function'
        ? `vault_${globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`
        : `vault_${now}_${Math.random().toString(16).slice(2, 8)}`
    );

    const record = {
      id,
      label,
      domain,
      usernameHint: maskUsernameHint(username),
      updatedAt: now,
      iv: encrypted.iv,
      ciphertext: encrypted.ciphertext,
    };

    const nextEntries = existingIdx >= 0
      ? entries.map((e, i) => (i === existingIdx ? record : e))
      : [record, ...entries];

    await writeRawEntries(nextEntries);
    return toPublicMetadata(record);
  });
}

export async function deleteVaultEntry(id) {
  return serializeWrite(async () => {
    const targetId = typeof id === 'string' ? id.trim() : '';
    if (!targetId) return false;
    const entries = await readRawEntries();
    const nextEntries = entries.filter((e) => e.id !== targetId);
    if (nextEntries.length === entries.length) return false;
    await writeRawEntries(nextEntries);
    return true;
  });
}

export async function getMatchingVaultMetadata(url) {
  if (!url) return [];
  const entries = await readRawEntries();
  return entries
    .filter((entry) => domainsMatch(entry.domain, url))
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    .slice(0, 8)
    .map((entry) => ({
      id: String(entry.id),
      label: String(entry.label || entry.domain || ''),
      domain: String(entry.domain || ''),
      usernameHint: String(entry.usernameHint || ''),
    }));
}

export async function matchVaultEntriesForUrl(url) {
  return getMatchingVaultMetadata(url);
}

export async function decryptVaultEntryForDomain(id, tabUrl, { now = Date.now() } = {}) {
  const targetId = typeof id === 'string' ? id.trim() : '';
  if (!targetId) {
    throw createVaultError('not_found', 'Vault entry ID is required.');
  }
  const lockState = await getVaultLockState(now);
  const lockCheck = isVaultCurrentlyLocked(lockState, now);
  if (lockCheck.locked) {
    throw createVaultError(
      'vault_locked',
      lockCheck.reason === 'manual_locked'
        ? 'Vault access is turned off. Re-enable Vault access in Settings to autofill.'
        : 'Vault auto-lock expired after inactivity. Open Yogi Settings to unlock.'
    );
  }
  const entries = await readRawEntries();
  const entry = entries.find((e) => e.id === targetId);
  if (!entry) {
    throw createVaultError('not_found', 'Vault entry not found.');
  }
  if (!domainsMatch(entry.domain, tabUrl)) {
    throw createVaultError('domain_mismatch', 'Vault credential does not match the current HTTPS page.');
  }
  const secret = await decryptSecretPayload(entry);
  return {
    id: entry.id,
    label: entry.label,
    domain: entry.domain,
    username: secret.username,
    password: secret.password,
  };
}

export function scrubSecretsFromText(rawText, secrets) {
  if (typeof rawText !== 'string' || !rawText) return rawText;
  const list = Array.isArray(secrets)
    ? secrets
    : (secrets instanceof Set ? [...secrets] : []);
  let out = rawText;
  for (const s of list) {
    if (typeof s !== 'string' || s.length < 3) continue;
    if (out.includes(s)) {
      out = out.split(s).join('[vault-secret-redacted]');
    }
  }
  return out;
}

export async function getVaultEntryForEdit(id, { now = Date.now() } = {}) {
  const targetId = typeof id === 'string' ? id.trim() : '';
  if (!targetId) {
    throw createVaultError('not_found', 'Vault entry ID is required.');
  }
  const lockState = await getVaultLockState(now);
  const lockCheck = isVaultCurrentlyLocked(lockState, now);
  if (lockCheck.locked) {
    throw createVaultError(
      'vault_locked',
      lockCheck.reason === 'manual_locked'
        ? 'Vault access is turned off. Re-enable Vault access in Settings to edit credentials.'
        : 'Vault is locked. Unlock Vault in Settings first.'
    );
  }
  const entries = await readRawEntries();
  const entry = entries.find((e) => e.id === targetId);
  if (!entry) {
    throw createVaultError('not_found', 'Vault entry not found.');
  }
  const secret = await decryptSecretPayload(entry);
  return {
    id: entry.id,
    label: entry.label,
    domain: entry.domain,
    username: secret.username,
    password: secret.password,
  };
}

function normalizeExcludedVaultDomain(raw) {
  return normalizeVaultDomain(raw).replace(/^www\./, '');
}

async function readExcludedDomainsRaw() {
  try {
    const res = await globalThis.chrome?.storage?.local?.get?.(VAULT_EXCLUDED_KEY);
    const list = res?.[VAULT_EXCLUDED_KEY];
    if (!Array.isArray(list)) return [];
    const out = [];
    const seen = new Set();
    for (const item of list) {
      const norm = normalizeExcludedVaultDomain(item);
      if (norm && !seen.has(norm)) {
        seen.add(norm);
        out.push(norm);
      }
    }
    return out.slice(0, MAX_EXCLUDED_DOMAINS);
  } catch {
    return [];
  }
}

async function writeExcludedDomainsRaw(domains) {
  const bounded = domains.slice(0, MAX_EXCLUDED_DOMAINS);
  await globalThis.chrome?.storage?.local?.set?.({ [VAULT_EXCLUDED_KEY]: bounded });
  return bounded;
}

export async function listExcludedVaultDomains() {
  return readExcludedDomainsRaw();
}

export async function isDomainExcludedFromVault(domain) {
  const norm = normalizeExcludedVaultDomain(domain);
  if (!norm) return false;
  const list = await readExcludedDomainsRaw();
  return list.some((excluded) => norm === excluded || norm.endsWith(`.${excluded}`));
}

export async function excludeVaultDomain(domain) {
  const norm = normalizeExcludedVaultDomain(domain);
  if (!norm) return readExcludedDomainsRaw();
  return serializeWrite(async () => {
    const list = await readExcludedDomainsRaw();
    const next = [norm, ...list.filter((d) => d !== norm)].slice(0, MAX_EXCLUDED_DOMAINS);
    return writeExcludedDomainsRaw(next);
  });
}

export async function removeExcludedVaultDomain(domain) {
  const norm = normalizeExcludedVaultDomain(domain);
  return serializeWrite(async () => {
    const list = await readExcludedDomainsRaw();
    if (!norm) return list;
    const next = list.filter((d) => d !== norm);
    if (next.length === list.length) return list;
    return writeExcludedDomainsRaw(next);
  });
}

export async function findMatchingVaultCredentialState(domain, username, password) {
  const normDomain = normalizeVaultDomain(domain);
  if (!normDomain) return { status: 'none' };

  const probeUrl = `${isLoopbackHost(normDomain) ? 'http' : 'https'}://${normDomain}/`;
  const cleanUser = String(username || '').trim().toLowerCase();
  const rawPass = String(password || '');
  const entries = await readRawEntries();
  const candidates = entries.filter((entry) => entry.domain === normDomain || domainsMatch(entry.domain, probeUrl));

  let updateId = null;
  for (const entry of candidates) {
    try {
      const secret = await decryptSecretPayload(entry);
      const entryUser = String(secret.username || '').trim().toLowerCase();
      const entryPass = String(secret.password || '');
      const userMatches = cleanUser
        ? entryUser === cleanUser
        : (entryPass === rawPass || candidates.length === 1);
      if (userMatches && entryPass === rawPass) {
        return { status: 'exact_match', matchingId: entry.id };
      }
      if (userMatches && !updateId) {
        updateId = entry.id;
      }
    } catch {
      // Ignore corrupt entry
    }
  }

  return updateId ? { status: 'update', matchingId: updateId } : { status: 'none' };
}
