// Runs in the extension worker. Keep stored conversations scoped to the signed-in account.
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
    const panelRead = ['panelHistory','panelThread'].includes(msg.type);
    if (settings !== (reading || deleting)) throw Error('설정에서 대화 기록을 열어 주세요.');
    if (!reading && msg.type!=='panelHistory' && !idPattern.test(msg.runId)) throw Error('대화 기록을 확인할 수 없어요.');
    if (sender.tab?.incognito) return reading || panelRead ? {items:[], privateWindow:true} : {};
    const owner = await YogiAccount.userId();
    if (!owner) return reading || panelRead ? {items:[], signedOut:true} : {};
    const slot = prefix + owner;
    const items = (await chrome.storage.local.get(slot))[slot] || [];
    if (reading) {
      const activeOwner = await YogiAccount.userId();
      if (activeOwner !== owner) return {items:[], signedOut:!activeOwner};
      return {items};
    }
    const thread = row => row.threadId || row.id;
    if (panelRead) {
      const state = await YogiConfig.read();
      if (state.modelRevision !== msg.expectedModelRevision || state.accountBinding?.owner !== owner ||
          (await chrome.storage.session.get(sender.documentId))[sender.documentId] !== sender.tab.id ||
          owner !== await YogiAccount.userId()) throw Error('이 탭에서 대화를 다시 열어 주세요.');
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
    const existing = items.find(row => row.id === msg.runId);
    let deletedThread;
    if (deleting) {
      if (msg.wholeThread === true) {
        if (!items.some(row => thread(row) === msg.runId)) return {};
        deletedThread = msg.runId;
        for (let i=items.length-1;i>=0;i--) if (thread(items[i])===deletedThread) items.splice(i,1);
      } else {
        if (!existing) return {};
        items.splice(items.indexOf(existing),1);
      }
    } else {
      const state = await YogiConfig.read();
      if (state.accountBinding?.owner !== owner || state.modelRevision !== msg.expectedModelRevision ||
          (await chrome.storage.session.get(sender.documentId))[sender.documentId] !== sender.tab.id) return {};
      if (msg.type === 'historyStart') {
        if (existing || typeof msg.question !== 'string' || !msg.question.trim() || msg.question.length > 1000) return {};
        const parent = items.find(row => thread(row) === msg.threadId);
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
    return deletedThread ? {deletedThread} : {};
  }
  return {handle};
})();
