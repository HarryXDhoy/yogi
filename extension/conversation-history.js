// Runs in the extension worker. Keep stored conversations scoped to the signed-in account.
globalThis.YogiHistory = (() => {
  const prefix = 'yogiConversations/';
  const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  const thread = row => row.threadId || row.id;
  const deletedKey = (owner, id) => 'yogiDeletedRun/' + owner + '/' + id;
  const panelChanged = () => Error('이 탭에서 대화 목록을 다시 열어 주세요.');
  let pending = Promise.resolve();
  function handle(msg, sender, settings, verifyDocument) {
    const task = pending.then(() => access(msg, sender, settings, verifyDocument));
    pending = task.catch(() => {});
    return task;
  }
  async function enrolled(msg, sender, owner) {
    const state = await YogiConfig.read();
    return state.modelRevision === msg.expectedModelRevision && state.accountBinding?.owner === owner &&
      (await chrome.storage.session.get(sender.documentId))[sender.documentId] === sender.tab.id;
  }
  async function remove(msg, sender, owner, slot, items, panel, verifyDocument) {
    if (panel) {
      // Check inside the serialized operation; the tab can navigate while earlier writes finish.
      await verifyDocument();
      if (!await enrolled(msg, sender, owner)) throw panelChanged();
    }
    const clear = msg.type === 'panelClearHistory';
    const whole = clear || panel || msg.wholeThread === true;
    const wanted = new Set(clear ? msg.threadIds : [msg.runId]);
    if (clear && items.some(row => !wanted.has(thread(row))))
      throw Error('대화 목록이 바뀌었어요. 다시 열어 확인해 주세요.');
    const matches = row => wanted.has(whole ? thread(row) : row.id);
    const removed = items.filter(matches);
    const kept = items.filter(row => !matches(row));
    const deletedThreadIds = [...new Set(removed.map(thread))].filter(id => !kept.some(row => thread(row) === id));
    if (owner !== await YogiAccount.userId()) throw panelChanged();
    if (removed.length) {
      // A delayed start or follow-up from another tab must not recreate a deleted conversation.
      // Session storage survives worker restarts, and contains only opaque IDs for this browser session.
      const deletedIds = new Set([...deletedThreadIds, ...removed.map(row => row.id)]);
      const keys = [...deletedIds].map(id => deletedKey(owner, id));
      const previous = await chrome.storage.session.get(keys);
      const added = keys.filter(key => previous[key] !== true);
      if (added.length) await chrome.storage.session.set(Object.fromEntries(added.map(key => [key, true])));
      try {
        if (owner !== await YogiAccount.userId()) throw panelChanged();
        if (kept.length) await chrome.storage.local.set({[slot]:kept});
        else await chrome.storage.local.remove(slot);
      } catch (error) {
        if (added.length) await chrome.storage.session.remove(added);
        throw error;
      }
    }
    return {deletedThreadIds, runIds:removed.map(row => row.id),
      ...(deletedThreadIds.length === 1 ? {deletedThread:deletedThreadIds[0]} : {})};
  }
  async function access(msg, sender, settings, verifyDocument) {
    const reading = msg.type === 'historyList', deleting = msg.type === 'historyDelete';
    const panelRead = ['panelHistory','panelThread'].includes(msg.type);
    const panelDelete = ['panelDeleteThread','panelClearHistory'].includes(msg.type);
    if (settings !== (reading || deleting)) throw Error('설정에서 대화 기록을 열어 주세요.');
    if (msg.type === 'panelClearHistory') {
      if (!Array.isArray(msg.threadIds) || msg.threadIds.length > 30 || !msg.threadIds.every(id => typeof id === 'string' && idPattern.test(id)))
        throw panelChanged();
    } else if (!reading && msg.type !== 'panelHistory' && (typeof msg.runId !== 'string' || !idPattern.test(msg.runId))) {
      throw Error('대화 기록을 확인할 수 없어요.');
    }
    if (sender.tab?.incognito) {
      if (panelDelete) throw panelChanged();
      return reading || panelRead ? {items:[], privateWindow:true} : {};
    }
    const owner = await YogiAccount.userId();
    if (!owner) {
      if (panelDelete) throw panelChanged();
      return reading || panelRead ? {items:[], signedOut:true} : {};
    }
    const slot = prefix + owner;
    const items = (await chrome.storage.local.get(slot))[slot] || [];
    if (deleting || panelDelete) return remove(msg, sender, owner, slot, items, panelDelete, verifyDocument);
    if (reading) {
      const activeOwner = await YogiAccount.userId();
      if (activeOwner !== owner) return {items:[], signedOut:!activeOwner};
      return {items};
    }
    if (panelRead) {
      if (!await enrolled(msg, sender, owner) || owner !== await YogiAccount.userId()) throw panelChanged();
      if (msg.type === 'panelThread') {
        const selected = items.find(row => row.id === msg.runId || thread(row) === msg.runId);
        return {items:selected ? items.filter(row => thread(row) === thread(selected)).reverse() : []};
      }
      const threads = new Map();
      for (const row of items) {
        const id = thread(row);
        if (!threads.has(id)) threads.set(id, {id, at:row.at, title:row.question, count:0});
        const summary = threads.get(id);
        summary.title = row.question;
        summary.count++;
      }
      return {items:[...threads.values()]};
    }
    if (!await enrolled(msg, sender, owner)) return {};
    const existing = items.find(row => row.id === msg.runId);
    if (msg.type === 'historyStart') {
      if (existing || typeof msg.question !== 'string' || !msg.question.trim() || msg.question.length > 1000) return {};
      const parent = items.find(row => thread(row) === msg.threadId);
      const keys = [deletedKey(owner, msg.runId)];
      if (!parent && typeof msg.threadId === 'string' && idPattern.test(msg.threadId)) keys.push(deletedKey(owner, msg.threadId));
      const markers = await chrome.storage.session.get(keys);
      if (keys.some(key => markers[key] === true)) return {};
      items.unshift({id:msg.runId, threadId:parent ? thread(parent) : msg.runId, at:Date.now(), question:msg.question, replies:[], outcome:''});
    } else {
      // Deletion, eviction or logout may happen while a model reply is in flight.
      if (!existing) return {};
      if (msg.type === 'historyReply') {
        if (!idPattern.test(msg.replyId) || existing.replies.some(reply => reply.id === msg.replyId) ||
            existing.replies.length >= 32 || typeof msg.guide !== 'string' || typeof msg.reason !== 'string') return {};
        existing.replies.push({id:msg.replyId, guide:msg.guide.slice(0,320), reason:msg.reason.slice(0,320),
          draft:typeof msg.draft === 'string' ? msg.draft.slice(0,6000) : '',
          ...(msg.action === 'blocked' ? {action:'blocked'} : {})});
      } else if (msg.type === 'historyOutcome' && typeof msg.outcome === 'string') {
        if (existing.outcome?.startsWith('완료 · ') && !msg.outcome.startsWith('완료 · ')) return {};
        existing.outcome = msg.outcome.slice(0,640);
      } else return {};
    }
    items.splice(30);
    // Bound local storage even when many replies contain long code drafts.
    const size = new TextEncoder();
    let bytes = 0;
    const keep = items.findIndex((row,index) => {
      bytes += size.encode(JSON.stringify(row)).byteLength;
      return index > 0 && bytes > 1024 * 1024;
    });
    if (keep >= 0) items.splice(keep);
    if (owner !== await YogiAccount.userId()) return {};
    await chrome.storage.local.set({[slot]:items});
    return {};
  }
  return {handle};
})();
