// Service worker only. History never becomes part of a model request.
globalThis.YogiHistory = (() => {
  const prefix = 'yogiConversations/';
  const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  let pending = Promise.resolve();
  function handle(msg, sender, settings) {
    const task = pending.then(() => access(msg, sender, settings));
    pending = task.catch(() => {});
    return task;
  }
  async function access(msg, sender, settings) {
    const reading = msg.type === 'historyList', deleting = msg.type === 'historyDelete';
    if (settings !== (reading || deleting)) throw Error('설정에서 대화 기록을 열어 주세요.');
    if (!reading && !idPattern.test(msg.runId)) throw Error('대화 기록을 확인할 수 없어요.');
    if (sender.tab?.incognito) return reading ? {items:[], privateWindow:true} : {};
    const owner = await YogiAccount.userId();
    if (!owner) return reading ? {items:[], signedOut:true} : {};
    const slot = prefix + owner;
    const items = (await chrome.storage.local.get(slot))[slot] || [];
    if (reading) {
      const activeOwner = await YogiAccount.userId();
      if (activeOwner !== owner) return {items:[], signedOut:!activeOwner};
      return {items};
    }
    const existing = items.find(row => row.id === msg.runId);
    if (deleting) {
      if (!existing) return {};
      items.splice(items.indexOf(existing),1);
    } else {
      const state = await YeopjariConfig.read();
      if (state.accountBinding?.owner !== owner || state.modelRevision !== msg.expectedModelRevision ||
          (await chrome.storage.session.get(sender.documentId))[sender.documentId] !== sender.tab.id) return {};
      if (msg.type === 'historyStart') {
        if (existing || typeof msg.question !== 'string' || !msg.question.trim() || msg.question.length > 1000) return {};
        items.unshift({id:msg.runId, at:Date.now(), question:msg.question, replies:[], outcome:''});
      } else {
        // Deletion, eviction or logout may happen while a model reply is in flight.
        if (!existing) return {};
        if (msg.type === 'historyReply') {
          if (!idPattern.test(msg.replyId) || existing.replies.some(reply => reply.id === msg.replyId) ||
              existing.replies.length >= 32 || typeof msg.guide !== 'string' || typeof msg.reason !== 'string') return {};
          existing.replies.push({id:msg.replyId, guide:msg.guide.slice(0,320), reason:msg.reason.slice(0,320),
            draft:typeof msg.draft === 'string' ? msg.draft.slice(0,6000) : ''});
        } else if (msg.type === 'historyOutcome' && typeof msg.outcome === 'string') {
          existing.outcome = msg.outcome.slice(0,640);
        } else return {};
      }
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
    if (items.length) await chrome.storage.local.set({[slot]:items});
    else await chrome.storage.local.remove(slot);
    return {};
  }
  return {handle};
})();
