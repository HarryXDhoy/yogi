// Persistent Conversation History Store v2.2 (Local chrome.storage.local + Supabase Sync).
// Stores up to 100 recent threads with search, date grouping, rename, reopen, and delete.
import { deleteRemoteConversation, listRemoteConversations, saveRemoteConversation } from './api.js';

const LOCAL_HISTORY_KEY = 'yogiV22History';
const MAX_LOCAL_THREADS = 100;
const MAX_MESSAGES_PER_THREAD = 40;

function sanitizeStoredAttachmentMeta(rawList) {
  if (!Array.isArray(rawList) || rawList.length === 0) return [];
  return rawList
    .slice(0, 3)
    .filter((a) => a && typeof a === 'object' && typeof a.name === 'string')
    .map((a) => ({
      id: typeof a.id === 'string' ? a.id.slice(0, 64) : '',
      name: String(a.name).slice(0, 140),
      mimeType: typeof a.mimeType === 'string' ? a.mimeType.slice(0, 120) : 'application/octet-stream',
      sizeBytes: Number.isFinite(a.sizeBytes) ? Math.max(0, Math.floor(a.sizeBytes)) : 0,
      kind: ['text', 'image', 'pdf'].includes(a.kind) ? a.kind : 'text',
      ...(typeof a.summary === 'string' && a.summary
        ? { summary: a.summary.slice(0, 300) }
        : (typeof a.text === 'string' && a.text ? { summary: a.text.slice(0, 300) } : {})),
    }));
}

function normalizeWebSources(rawSources) {
  if (!Array.isArray(rawSources) || rawSources.length === 0) return null;
  const out = rawSources
    .slice(0, 8)
    .filter((s) => s && typeof s === 'object' && typeof s.url === 'string' && s.url.trim())
    .map((s) => ({
      title: String(s.title || s.url).slice(0, 160),
      url: String(s.url).slice(0, 500),
    }));
  return out.length > 0 ? out : null;
}

function normalizeThread(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : crypto.randomUUID();
  const messages = Array.isArray(raw.messages)
    ? raw.messages
      .slice(-MAX_MESSAGES_PER_THREAD)
      .filter((m) => m && typeof m.text === 'string' && m.text.trim())
      .map((m) => {
        const attachments = sanitizeStoredAttachmentMeta(m.attachments);
        return {
          role: m.role === 'user' ? 'user' : 'agent',
          text: String(m.text).slice(0, 4000),
          ...(Array.isArray(m.sources) && m.sources.length ? { sources: m.sources.slice(0, 8) } : {}),
          ...(attachments.length ? { attachments } : {}),
          ...(m.searchMode === 'direct' ? { searchMode: 'direct' } : {}),
          ...(typeof m.searchGoal === 'string' && m.searchGoal.trim() ? { searchGoal: String(m.searchGoal).slice(0, 500) } : {}),
          ts: Number.isFinite(m.ts) ? m.ts : Date.now(),
        };
      })
    : [];

  const firstUser = messages.find((m) => m.role === 'user')?.text || '';
  const lastAgent = [...messages].reverse().find((m) => m.role === 'agent')?.text || '';
  const now = Date.now();
  const lastExtractedData = typeof raw.lastExtractedData === 'string' && raw.lastExtractedData.trim()
    ? raw.lastExtractedData.slice(0, 4000)
    : null;
  const lastWebSources = normalizeWebSources(raw.lastWebSources);

  return {
    id,
    title: String(raw.title || firstUser || raw.tabTitle || '새 대화').trim().slice(0, 120),
    tabUrl: String(raw.tabUrl || '').slice(0, 500),
    tabTitle: String(raw.tabTitle || '').slice(0, 120),
    status: String(raw.status || 'done'),
    summary: String(raw.summary || lastAgent || firstUser || '').slice(0, 400),
    messages,
    plan: Array.isArray(raw.plan) ? raw.plan.slice(0, 8) : null,
    ...(lastExtractedData ? { lastExtractedData } : {}),
    ...(lastWebSources ? { lastWebSources } : {}),
    createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : now,
    updatedAt: Number.isFinite(raw.updatedAt) ? raw.updatedAt : now,
  };
}

async function readLocalThreads() {
  try {
    const res = await chrome.storage.local.get(LOCAL_HISTORY_KEY);
    const list = Array.isArray(res?.[LOCAL_HISTORY_KEY]) ? res[LOCAL_HISTORY_KEY] : [];
    return list.map(normalizeThread).filter(Boolean).sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

async function writeLocalThreads(threads) {
  const bounded = threads
    .map(normalizeThread)
    .filter(Boolean)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_LOCAL_THREADS);
  try {
    await chrome.storage.local.set({ [LOCAL_HISTORY_KEY]: bounded });
  } catch {}
  return bounded;
}

export function filterThreads(threads, query = '') {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return threads;
  return threads.filter((t) =>
    (t.title || '').toLowerCase().includes(q) ||
    (t.summary || '').toLowerCase().includes(q) ||
    (t.tabTitle || '').toLowerCase().includes(q) ||
    (t.messages || []).some((m) => (m.text || '').toLowerCase().includes(q))
  );
}

export async function saveConversationThread(threadInput, { syncRemote = true } = {}) {
  const thread = normalizeThread(threadInput);
  if (!thread || thread.messages.length === 0) return null;

  const existing = await readLocalThreads();
  const prev = existing.find((t) => t.id === thread.id);
  const merged = {
    ...thread,
    title: prev?.customTitle ? prev.title : thread.title,
    customTitle: Boolean(prev?.customTitle || threadInput.customTitle),
    createdAt: prev?.createdAt || thread.createdAt,
    updatedAt: Date.now(),
  };

  const nextList = [merged, ...existing.filter((t) => t.id !== merged.id)];
  await writeLocalThreads(nextList);

  if (syncRemote) {
    saveRemoteConversation(merged).catch(() => {});
  }
  return merged;
}

export async function listConversationThreads({ query = '', syncRemote = false } = {}) {
  let local = await readLocalThreads();

  if (syncRemote) {
    try {
      const remoteRes = await listRemoteConversations({ limit: 50 });
      const remoteList = Array.isArray(remoteRes?.conversations) ? remoteRes.conversations : [];
      if (remoteList.length > 0) {
        const byId = new Map();
        for (const t of local) byId.set(t.id, t);
        for (const r of remoteList) {
          const norm = normalizeThread(r);
          if (!norm) continue;
          const prev = byId.get(norm.id);
          if (!prev || norm.updatedAt > prev.updatedAt) {
            byId.set(norm.id, norm);
          }
        }
        local = await writeLocalThreads([...byId.values()]);
      }
    } catch {
      // Offline or signed out — local history works seamlessly
    }
  }

  return filterThreads(local, query);
}

export async function getConversationThread(id) {
  if (!id) return null;
  const threads = await readLocalThreads();
  return threads.find((t) => t.id === id) || null;
}

export async function renameConversationThread(id, newTitle) {
  const cleanTitle = String(newTitle || '').trim().slice(0, 120);
  if (!id || !cleanTitle) return null;
  const threads = await readLocalThreads();
  const target = threads.find((t) => t.id === id);
  if (!target) return null;
  target.title = cleanTitle;
  target.customTitle = true;
  target.updatedAt = Date.now();
  await writeLocalThreads(threads);
  saveRemoteConversation(target).catch(() => {});
  return target;
}

export async function deleteConversationThread(id) {
  if (!id) return false;
  const threads = await readLocalThreads();
  const next = threads.filter((t) => t.id !== id);
  await writeLocalThreads(next);
  deleteRemoteConversation(id).catch(() => {});
  return next.length !== threads.length;
}
