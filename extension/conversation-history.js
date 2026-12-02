// Runs in the extension worker. Page messages never choose the storage or RPC owner.
globalThis.YogiHistory = (() => {
  const uiText = globalThis.YogiI18n?.message || String.raw;
  const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  const thread = row => row.threadId || row.id;
  // Saved with the same marker in every language. Versions 0.27–0.28.1 could save the English word.
  const completed = row => /^(?:완료|Done) · /u.test(row.outcome);
  const slot = owner => 'yogiConversations/' + owner;
  const syncSlot = owner => 'yogiHistorySync/' + owner;
  const deletedKey = (owner, id) => 'yogiDeletedRun/' + owner + '/' + id;
  const panelChanged = () => Error(uiText`이 탭에서 대화 목록을 다시 열어 주세요.`);
  const unavailable = new Set();
  const flights = new Map();
  let pending = Promise.resolve();
  function local(operation) {
    const next = pending.then(operation);
    pending = next.catch(() => {});
    return next;
  }
  async function enrolled(msg, sender, owner) {
    const state = await YogiConfig.read();
    return state.modelRevision === msg.expectedModelRevision && state.accountBinding?.owner === owner &&
      (await chrome.storage.session.get(sender.documentId))[sender.documentId] === sender.tab.id;
  }
  async function state(owner) {
    const [rows, metadata] = await Promise.all([chrome.storage.local.get(slot(owner)),chrome.storage.local.get(syncSlot(owner))]);
    const items = rows[slot(owner)] || [];
    let sync = metadata[syncSlot(owner)];
    if (!sync) {
      // Older versions promised local storage. Their turns stay on this device until imported.
      sync = {legacy:items.map(row => row.id), migrationToken:items.length ? crypto.randomUUID() : '',
        dirty:{}, deletedRuns:[], deletedThreads:[], revision:0};
      if (owner !== await YogiAccount.userId()) throw panelChanged();
      await chrome.storage.local.set({[syncSlot(owner)]:sync});
    }
    return {items,sync};
  }
  function bounded(rows) {
    let bytes = 0;
    const size = new TextEncoder();
    return rows.slice(0,30).filter(row => {
      bytes += size.encode(JSON.stringify(row)).byteLength;
      return bytes <= 1024 * 1024;
    });
  }
  function retain(items, sync) {
    // A full remote cache must not silently discard a previous local-only archive.
    const legacy = new Set(sync.legacy);
    const importing = new Set(sync.importing || []);
    const sorted = items.sort((a,b) => b.at - a.at);
    const result = [...bounded(sorted.filter(r => !legacy.has(r.id) && !importing.has(r.id))),
      ...sorted.filter(r => importing.has(r.id)),...bounded(sorted.filter(r => legacy.has(r.id)))];
    const ids = new Set(result.map(r => r.id));
    sync.legacy = sync.legacy.filter(id => ids.has(id));
    for (const id of Object.keys(sync.dirty)) if (!ids.has(id)) delete sync.dirty[id];
    return result.sort((a,b) => b.at - a.at);
  }
  async function save(owner,items,sync) {
    if (owner !== await YogiAccount.userId()) throw panelChanged();
    await chrome.storage.local.set({[slot(owner)]:items,[syncSlot(owner)]:sync});
  }
  function hasWrites(sync) { return !!(Object.keys(sync.dirty).length || sync.deletedRuns.length || sync.deletedThreads.length); }
  function markDirty(sync,id) { sync.dirty[id] = ++sync.revision; }

  async function markDeleted(owner, ids) {
    const keys = [...new Set(ids)].map(id => deletedKey(owner,id));
    if (!keys.length) return [];
    const before = await chrome.storage.session.get(keys);
    const added = keys.filter(key => !before[key]);
    if (added.length) await chrome.storage.session.set(Object.fromEntries(added.map(key => [key,true])));
    return added;
  }
  function removal(previous,kept) {
    const keepIds = new Set(kept.map(r => r.id)), threads = new Set(kept.map(thread));
    const gone = previous.filter(row => !keepIds.has(row.id));
    const deletedThreadIds = [...new Set(gone.map(thread))].filter(id => !threads.has(id));
    return {runIds:gone.map(r => r.id),deletedThreadIds,
      ...(deletedThreadIds.length === 1 ? {deletedThread:deletedThreadIds[0]} : {})};
  }
  function mergePending(remote, mine) {
    const replies = new Map(remote.replies.map(r => [r.id,r]));
    for (const r of mine.replies) if (!replies.has(r.id)) replies.set(r.id,r);
    return {...remote,replies:[...replies.values()].slice(0,32),
      outcome:completed(remote) && !completed(mine) ? remote.outcome : mine.outcome || remote.outcome};
  }
  async function exchange(owner) {
    do {
      const snapshot = await local(async () => {
        if (owner !== await YogiAccount.userId()) throw panelChanged();
        const {items,sync} = await state(owner);
        return {revision:sync.revision,payload:{items:bounded(items.filter(row => sync.dirty[row.id])),
          deletedRunIds:sync.deletedRuns.slice(0,500),deletedThreadIds:sync.deletedThreads.slice(0,500)}};
      });
      const response = await YogiAccount.syncHistory(owner,snapshot.payload);
      const again = await local(async () => {
        if (owner !== await YogiAccount.userId()) throw panelChanged();
        const {items,sync} = await state(owner);
        const previousSync = JSON.stringify(sync);
        const {deletedRunIds,deletedThreadIds} = snapshot.payload;
        sync.deletedRuns = sync.deletedRuns.filter(id => !deletedRunIds.includes(id));
        sync.deletedThreads = sync.deletedThreads.filter(id => !deletedThreadIds.includes(id));
        for (const row of snapshot.payload.items) {
          if (sync.dirty[row.id] <= snapshot.revision) delete sync.dirty[row.id];
        }
        sync.importing = (sync.importing || []).filter(id => sync.dirty[id]);
        const rows = new Map(response.items.map(row => [row.id,row]));
        for (const row of items) {
          if (sync.legacy.includes(row.id)) rows.set(row.id,row);
          else if (sync.dirty[row.id]) rows.set(row.id,rows.has(row.id) ? mergePending(rows.get(row.id),row) : row);
        }
        const visible = [...rows.values()].filter(r => !sync.deletedRuns.includes(r.id) && !sync.deletedThreads.includes(thread(r)));
        const kept = retain(visible,sync);
        const gone = removal(items,kept);
        // A settings window watches row changes. An unchanged pull should finish quietly.
        if (previousSync !== JSON.stringify(sync) || JSON.stringify(items) !== JSON.stringify(kept))
          await save(owner,kept,sync);
        if (gone.runIds.length) {
          await markDeleted(owner,[...gone.runIds,...gone.deletedThreadIds]);
          if (typeof notifyHistoryDeletion === 'function' && owner === await YogiAccount.userId())
            await notifyHistoryDeletion(gone);
        }
        return hasWrites(sync);
      });
      if (!again) return;
    } while (true);
  }
  function synchronize(owner) {
    if (!flights.has(owner)) {
      const flight = exchange(owner).then(() => { unavailable.delete(owner); }, () => { unavailable.add(owner); })
        .finally(() => flights.delete(owner));
      flights.set(owner,flight);
    }
    return flights.get(owner);
  }
  function report(owner,items,sync,settings) {
    return {items,localOnlyCount:sync.legacy.length,syncPending:unavailable.has(owner) || hasWrites(sync),
      ...(settings ? {historyOwner:owner,migrationToken:sync.legacy.length ? sync.migrationToken : ''} : {})};
  }
  async function remove(msg,sender,owner,items,sync,panel,verifyDocument) {
    if (panel) {
      await verifyDocument();
      if (!await enrolled(msg,sender,owner)) throw panelChanged();
    }
    const clear = msg.type === 'panelClearHistory', whole = clear || panel || msg.wholeThread === true;
    const wanted = new Set(clear ? msg.threadIds : [msg.runId]);
    if (clear && items.some(row => !wanted.has(thread(row)))) throw Error(uiText`대화 목록이 바뀌었어요. 다시 열어 확인해 주세요.`);
    const kept = items.filter(row => !wanted.has(whole ? thread(row) : row.id));
    const gone = removal(items,kept);
    if (!gone.runIds.length) return gone;
    const ids = new Set(gone.runIds);
    const removed = items.filter(r => ids.has(r.id));
    const add = (previous,extra) => [...new Set([...previous,...extra])];
    sync.deletedRuns = add(sync.deletedRuns,gone.runIds);
    if (whole) sync.deletedThreads = add(sync.deletedThreads,removed.map(thread));
    sync.legacy = sync.legacy.filter(id => !ids.has(id));
    sync.importing = (sync.importing || []).filter(id => !ids.has(id));
    for (const id of ids) delete sync.dirty[id];
    const markers = await markDeleted(owner,[...ids,...gone.deletedThreadIds]);
    try { await save(owner,kept,sync); }
    catch (error) {
      if (markers.length) await chrome.storage.session.remove(markers);
      throw error;
    }
    return gone;
  }
  async function write(msg,sender,owner,items,sync) {
    if (!await enrolled(msg,sender,owner)) return false;
    const existing = items.find(row => row.id === msg.runId);
    if (msg.type === 'historyStart') {
      if (existing || typeof msg.question !== 'string' || !msg.question.trim() || msg.question.length > 1000) return false;
      const parent = items.find(row => thread(row) === msg.threadId);
      const ids = [msg.runId];
      if (!parent && typeof msg.threadId === 'string' && idPattern.test(msg.threadId)) ids.push(msg.threadId);
      if (ids.some(id => sync.deletedRuns.includes(id) || sync.deletedThreads.includes(id))) return false;
      const keys = ids.map(id => deletedKey(owner,id));
      const markers = await chrome.storage.session.get(keys);
      if (keys.some(key => markers[key])) return false;
      items.unshift({id:msg.runId, threadId:parent ? thread(parent) : msg.runId, at:Date.now(), question:msg.question, replies:[], outcome:''});
    } else {
      if (!existing) return false;
      if (msg.type === 'historyReply') {
        if (!idPattern.test(msg.replyId) || existing.replies.some(reply => reply.id === msg.replyId) ||
            existing.replies.length >= 32 || typeof msg.guide !== 'string' || typeof msg.reason !== 'string') return false;
        existing.replies.push({id:msg.replyId, guide:msg.guide.slice(0,320), reason:msg.reason.slice(0,320),
          draft:typeof msg.draft === 'string' ? msg.draft.slice(0,6000) : '',
          ...(msg.action === 'blocked' ? {action:'blocked'} : {})});
      } else if (msg.type === 'historyOutcome' && typeof msg.outcome === 'string') {
        if (completed(existing) && !completed(msg)) return false;
        existing.outcome = msg.outcome.slice(0,640);
      } else return false;
    }
    if (!sync.legacy.includes(msg.runId)) markDirty(sync,msg.runId);
    await save(owner,retain(items,sync),sync);
    return true;
  }
  function display(msg,owner,items,sync,settings) {
    // The server can return an opening question before its follow-up in a newest-first
    // list when they share a millisecond. Keep the existing thread order on such ties.
    const threadRank = new Map();
    for (const row of items) if (!threadRank.has(thread(row))) threadRank.set(thread(row),threadRank.size);
    items = items.slice().sort((a,b) => b.at - a.at || threadRank.get(thread(a)) - threadRank.get(thread(b)) ||
      Number(a.id === thread(a)) - Number(b.id === thread(b)));
    if (settings) return report(owner,items,sync,true);
    if (msg.type === 'panelThread') {
      const selected = items.find(row => row.id === msg.runId || thread(row) === msg.runId);
      return report(owner,selected ? items.filter(row => thread(row) === thread(selected)).reverse() : [],sync,false);
    }
    const threads = new Map();
    for (const row of items) {
      const id = thread(row);
      if (!threads.has(id)) threads.set(id,{id,at:row.at,title:row.question,count:0});
      const summary = threads.get(id);
      summary.title = row.question;
      summary.count++;
    }
    return report(owner,[...threads.values()],sync,false);
  }
  async function handle(msg,sender,settings,verifyDocument) {
    const reading = ['historyList','panelHistory','panelThread'].includes(msg.type);
    const panelDelete = ['panelClearHistory','panelDeleteThread'].includes(msg.type);
    const deleting = panelDelete || msg.type === 'historyDelete';
    const importing = msg.type === 'historyImport';
    if (settings !== (importing || ['historyList','historyDelete'].includes(msg.type))) throw Error(uiText`설정에서 대화 기록을 열어 주세요.`);
    if (msg.type === 'panelClearHistory') {
      if (!Array.isArray(msg.threadIds) || msg.threadIds.length > 60 || new Set(msg.threadIds).size !== msg.threadIds.length || !msg.threadIds.every(id => typeof id === 'string' && idPattern.test(id)))
        throw panelChanged();
    } else if (!['historyList','panelHistory','historyImport'].includes(msg.type) && (typeof msg.runId !== 'string' || !idPattern.test(msg.runId))) {
      throw Error(uiText`대화 기록을 확인할 수 없어요.`);
    }
    if (sender.tab?.incognito || chrome.extension?.inIncognitoContext) {
      if (panelDelete || importing) throw panelChanged();
      return reading ? {items:[],privateWindow:true} : {};
    }
    const owner = await YogiAccount.userId();
    if (!owner) {
      if (panelDelete || importing) throw panelChanged();
      return reading ? {items:[],signedOut:true} : {};
    }
    if (settings && msg.expectedOwner !== undefined && owner !== msg.expectedOwner) throw panelChanged();
    if (!settings && reading && !await enrolled(msg,sender,owner)) throw panelChanged();
    if (reading) await synchronize(owner);
    const result = await local(async () => {
      if (owner !== await YogiAccount.userId()) {
        if (settings && reading) return {items:[]};
        throw panelChanged();
      }
      const {items,sync} = await state(owner);
      if (deleting) return remove(msg,sender,owner,items,sync,panelDelete,verifyDocument);
      if (importing) {
        if (!sync.legacy.length || !msg.migrationToken || msg.migrationToken !== sync.migrationToken) throw panelChanged();
        for (const id of sync.legacy) markDirty(sync,id);
        sync.importing = [...sync.legacy];
        sync.legacy = [];
        sync.migrationToken = '';
        // Keep every approved old turn until the service applies its account-wide retention limit.
        await save(owner,items,sync);
        return {};
      }
      if (reading) {
        if (owner !== await YogiAccount.userId()) {
          if (settings) return {items:[]};
          throw panelChanged();
        }
        if (!settings) {
          if (verifyDocument) await verifyDocument();
          if (!await enrolled(msg,sender,owner) || owner !== await YogiAccount.userId()) throw panelChanged();
        }
        return display(msg,owner,items,sync,settings);
      }
      return {changed:await write(msg,sender,owner,items,sync)};
    });
    if (reading) return result;
    if (importing || deleting) {
      await synchronize(owner);
      return local(async () => {
        if (owner !== await YogiAccount.userId()) throw panelChanged();
        const {items,sync} = await state(owner);
        return importing ? report(owner,items,sync,true) : {...result,syncPending:unavailable.has(owner) || hasWrites(sync)};
      });
    }
    if (result.changed) void synchronize(owner);
    return {};
  }
  // Worker-only: the reason a task ended when its page could no longer save one (the document
  // was replaced during a navigation). Queued first so a failed local write is retried later.
  const outboxSlot = owner => 'yogiOutcomeOutbox/' + owner;
  async function settle(owner, runId, outcome) {
    if (chrome.extension?.inIncognitoContext || typeof owner !== 'string' || !idPattern.test(owner) ||
        typeof runId !== 'string' || !idPattern.test(runId) || typeof outcome !== 'string' || !outcome.trim()) return false;
    await local(async () => {
      const key = outboxSlot(owner), queue = (await chrome.storage.local.get(key))[key] || [];
      if (queue.some(entry => entry.runId === runId)) return;
      await chrome.storage.local.set({[key]:[...queue,{runId,outcome:outcome.slice(0,640),at:Date.now()}].slice(-20)});
    });
    return drain(owner);
  }
  async function drain(owner) {
    const wrote = await local(async () => {
      // Another account's entries wait for that account. They never reach this one's history.
      if (owner !== await YogiAccount.userId()) return false;
      const key = outboxSlot(owner), queue = (await chrome.storage.local.get(key))[key] || [];
      if (!queue.length) return false;
      const {items,sync} = await state(owner);
      let changed = false;
      for (const entry of queue) {
        // Only an existing, undeleted run that still has no result. A page's own result always wins.
        const row = items.find(item => item.id === entry.runId);
        if (!row || row.outcome || Date.now() - entry.at > 24 * 60 * 60 * 1000) continue;
        row.outcome = entry.outcome;
        if (!sync.legacy.includes(row.id)) markDirty(sync,row.id);
        changed = true;
      }
      if (changed) await save(owner,retain(items,sync),sync);
      await chrome.storage.local.remove(key);
      return changed;
    });
    if (wrote) void synchronize(owner);
    return wrote;
  }
  async function retryPending() {
    if (chrome.extension?.inIncognitoContext) return;
    const owner = await YogiAccount.userId();
    if (!owner) return;
    await drain(owner).catch(() => {});
    const entry = (await chrome.storage.local.get(syncSlot(owner)))[syncSlot(owner)];
    if (entry && hasWrites(entry)) await synchronize(owner);
  }
  return {handle,retryPending,settle};
})();
