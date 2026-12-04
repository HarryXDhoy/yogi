// Browser navigation receipts attribute a document, never authorize its contents or actions.
globalThis.YogiNavigation = (() => {
  const storage = chrome.storage.session;
  const prefix = 'navigation-owner:';
  const lifetime = 120000, clickWindow = 5000, limit = 64;
  const handlers = new Set();
  let writing = Promise.resolve();
  const tabId = value => Number.isInteger(value) && value >= 0;
  const opaque = value => typeof value === 'string' && value.length > 0 && value.length <= 256;
  const key = record => prefix + record.runId;
  const stale = () => Error('Navigation ownership checkpoint is stale.');
  const phases = new Set(['armed','pending','committed','interrupted']);
  function webURL(value) {
    if (typeof value !== 'string' || value.length > 4096) return false;
    try { const url = new URL(value); return /^https?:$/.test(url.protocol) && !url.username && !url.password; }
    catch { return false; }
  }
  function serial(operation) {
    const result = writing.then(operation);
    writing = result.catch(() => {});
    return result;
  }
  function same(record, lease) {
    return lease && record.runId === lease.runId && record.step === lease.step &&
      record.windowId === lease.windowId && record.sourceTab === lease.sourceTab &&
      record.sourceDocument === lease.sourceDocument && record.expectedURL === lease.expectedURL &&
      record.expires === lease.checkpointExpires;
  }
  function validRecord(record) {
    return record && typeof record.runId === 'string' && /^[a-zA-Z0-9_-]{1,96}$/.test(record.runId) &&
      YogiTaskLimits.validStep(record.step) &&
      tabId(record.windowId) && tabId(record.sourceTab) && opaque(record.sourceDocument) &&
      (record.targetTab === null || tabId(record.targetTab)) && webURL(record.expectedURL) &&
      Number.isFinite(record.expires);
  }
  async function leases(now = Date.now()) {
    const state = await storage.get(null), found = [];
    for (const [id, lease] of Object.entries(state)) {
      if (!id.startsWith(prefix)) continue;
      if (!lease || lease.version !== 1 || id !== key(lease) || !validRecord(lease) ||
          !phases.has(lease.phase) || !Number.isFinite(lease.checkpointExpires) || lease.expires <= now) {
        await storage.remove(id);
      } else found.push(lease);
    }
    return found;
  }
  async function read(record) {
    if (!record || typeof record.runId !== 'string') return null;
    const lease = (await storage.get(key(record)))[key(record)];
    if (!same(record, lease)) return null;
    if (lease.expires <= Date.now()) { await storage.remove(key(lease)); return null; }
    return lease;
  }
  async function save(lease) { await storage.set({[key(lease)]:lease}); }
  function notify(ids, only) {
    for (const id of new Set(ids)) for (const handler of only ? [only] : handlers)
      void Promise.resolve().then(() => handler(id)).catch(() => {});
  }
  function listen(event, operation) {
    event.addListener(details => {
      const receivedAt = Date.now();
      void serial(() => operation(details, receivedAt)).then(notify).catch(() => {});
    });
  }
  function topFrame(details) {
    return details.frameId === 0 && tabId(details.tabId) && Number.isFinite(details.timeStamp);
  }
  function allowedCause(details) {
    return ['link','typed','form_submit'].includes(details.transitionType) &&
      Array.isArray(details.transitionQualifiers) &&
      details.transitionQualifiers.every(value => value === 'server_redirect' || value === 'client_redirect');
  }
  const redirected = details => details.transitionQualifiers.includes('server_redirect') ||
    details.transitionQualifiers.includes('client_redirect');
  async function fingerprint(value) {
    const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
    return Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,'0')).join('');
  }
  async function matchesForm(lease,url) {
    return !!lease.formFingerprint && webURL(url) && await fingerprint(url)===lease.formFingerprint;
  }
  function interrupt(lease) { lease.phase = 'interrupted'; delete lease.pending; }
  function pending(url, timeStamp, receivedAt) {
    return {initialURL:url, url, startedAt:timeStamp, lastAt:timeStamp, receivedAt};
  }
  async function before(details, receivedAt) {
    if (!topFrame(details)) return [];
    const changed = [];
    for (const lease of await leases(receivedAt)) {
      if (lease.targetTab !== details.tabId || lease.phase === 'interrupted' || receivedAt < lease.issuedAt) continue;
      if (!lease.receipt && details.url===lease.placeholderURL) continue;
      if (lease.receipt && details.timeStamp <= lease.receipt.committedAt) continue;
      if (lease.pending && details.timeStamp < lease.pending.lastAt) continue;
      if (details.url === 'about:blank' && lease.nativeChild && !lease.receipt) continue;
      if (lease.pending) {
        if (lease.pending.fromCreation && (lease.pending.formSubmission ? await matchesForm(lease,details.url) : details.url===lease.pending.initialURL)) {
          delete lease.pending.fromCreation;
          lease.pending.lastAt=details.timeStamp;
        } else interrupt(lease);
      } else if (lease.receipt) {
        lease.pending = pending(details.url, details.timeStamp, receivedAt);
        lease.phase = 'pending';
      } else {
        const until = lease.nativeChild ? lease.claimUntil : lease.kind === 'click' ? lease.armUntil : lease.expires;
        const formSubmission=await matchesForm(lease,details.url);
        const matchesInitial=lease.formFingerprint ? formSubmission : lease.scripted || details.url===lease.expectedURL;
        if (receivedAt > until || !webURL(details.url) || !matchesInitial) {
          interrupt(lease);
        } else {
          lease.pending = pending(formSubmission ? lease.expectedURL : details.url, details.timeStamp, receivedAt);
          if (formSubmission) lease.pending.formSubmission=true;
          lease.phase = 'pending';
        }
      }
      await save(lease);
      changed.push(details.tabId);
    }
    return changed;
  }
  async function committed(details, receivedAt) {
    if (!topFrame(details)) return [];
    const changed = [];
    for (const lease of await leases(receivedAt)) {
      if (lease.targetTab !== details.tabId || lease.phase === 'interrupted' || receivedAt < lease.issuedAt) continue;
      if (!lease.receipt && details.url===lease.placeholderURL) continue;
      const prior = lease.receipt;
      if (prior && details.timeStamp <= prior.committedAt) continue;
      if (prior && details.documentId === prior.documentId && details.url === prior.url) continue;
      if (!prior && lease.targetTab === lease.sourceTab && details.documentId === lease.sourceDocument) continue;
      if (details.url === 'about:blank' && lease.nativeChild && !prior) continue;
      const navigation = lease.pending;
      if (navigation && details.timeStamp < navigation.lastAt) continue;
      const formArrival=navigation?.formSubmission && await matchesForm(lease,details.url);
      if (!navigation || !opaque(details.documentId) || !webURL(details.url) || !allowedCause(details) ||
          navigation.formSubmission && details.transitionType!=='form_submit' && !(lease.nativeChild?.formSubmission && details.transitionType==='link') ||
          prior && (details.documentId === prior.documentId || !details.transitionQualifiers.includes('client_redirect')) ||
          (navigation.formSubmission ? !formArrival : details.url !== navigation.initialURL) && !redirected(details) ||
          details.transitionType === 'typed' && lease.kind !== 'open' && !redirected(details)) {
        interrupt(lease);
      } else {
        lease.receipt = {documentId:details.documentId, url:details.url, committedAt:details.timeStamp,
          transitionType:details.transitionType, transitionQualifiers:[...details.transitionQualifiers],
          ...(formArrival ? {formSubmission:true} : {}),
          ...(prior ? {redirectedFrom:prior.documentId} : {})};
        lease.phase = 'committed';
        delete lease.pending;
      }
      await save(lease);
      changed.push(details.tabId);
    }
    return changed;
  }
  async function created(details, receivedAt) {
    if (details.sourceFrameId !== 0 || !tabId(details.sourceTabId) || !tabId(details.tabId) ||
        !Number.isFinite(details.timeStamp)) return [];
    const all = await leases(receivedAt);
    if (all.some(lease => lease.targetTab === details.tabId && lease.phase !== 'interrupted')) return [];
    for (const lease of all) {
      if (lease.kind !== 'click' || !lease.canClaim || lease.nativeChild || lease.receipt || lease.phase === 'interrupted' ||
          lease.sourceTab !== details.sourceTabId || lease.sourceTab === details.tabId ||
          receivedAt < lease.issuedAt || receivedAt > lease.claimUntil || lease.beforeClick.includes(details.tabId)) continue;
      const formSubmission=await matchesForm(lease,details.url);
      if (lease.formFingerprint && lease.targetTab!==null) continue;
      if (details.url!=='about:blank' && (lease.formFingerprint ? !formSubmission : details.url!==lease.expectedURL)) continue;
      lease.targetTab = details.tabId;
      // Chrome reports an actual target=_blank GET as a link in the new tab.
      // Its creation must carry the exact verified submission to serve as proof.
      lease.nativeChild = {tabId:details.tabId, url:formSubmission ? lease.expectedURL : details.url, createdAt:details.timeStamp,
        ...(formSubmission ? {formSubmission:true} : {})};
      delete lease.pending;
      lease.phase = 'armed';
      // Creation itself supplies the initial URL if the child's before event ran first.
      if (formSubmission || details.url === lease.expectedURL) {
        lease.pending = {...pending(lease.expectedURL, details.timeStamp, receivedAt),fromCreation:true,
          ...(formSubmission ? {formSubmission:true} : {})};
        lease.phase = 'pending';
      }
      await save(lease);
      return [details.tabId];
    }
    return [];
  }
  async function rewritten(details, receivedAt) {
    if (!topFrame(details)) return [];
    const changed=[];
    for (const lease of await leases(receivedAt)) {
      if (lease.targetTab!==details.tabId || lease.phase==='interrupted' ||
          lease.receipt?.documentId!==details.documentId || receivedAt<lease.issuedAt) continue;
      const prior=lease.receipt;
      if (details.timeStamp<prior.committedAt || details.timeStamp<(prior.rewrittenAt || 0)) continue;
      if (details.url===prior.url) continue;
      if (!webURL(details.url) || new URL(details.url).origin!==new URL(prior.url).origin || !allowedCause(details)) interrupt(lease);
      else {
        if (prior.url!==details.url) delete prior.formSubmission;
        prior.url=details.url; prior.rewrittenAt=details.timeStamp;
      }
      await save(lease); changed.push(details.tabId);
    }
    return changed;
  }
  async function begin(record, {kind,placeholderURL='',formURL}) {
    if (!validRecord(record) || !['open','click'].includes(kind) || kind === 'open' && !tabId(record.targetTab) ||
        record.beforeClick !== undefined && (!Array.isArray(record.beforeClick) || record.beforeClick.length > 2048 ||
          !record.beforeClick.every(tabId)) || record.claimUntil !== undefined && !Number.isFinite(record.claimUntil) ||
        record.clickStartUntil !== undefined && !Number.isFinite(record.clickStartUntil) ||
        formURL!==undefined && (kind!=='click' || !webURL(formURL))) throw stale();
    return serial(async () => {
      const now = Date.now();
      if (record.expires <= now) throw stale();
      const all = await leases(now), existing = all.find(lease => lease.runId === record.runId);
      // Replaying begin for one checkpoint must not erase an observed navigation.
      if (same(record, existing)) {
        if (existing.kind !== kind) throw stale();
        return {issuedAt:existing.issuedAt, expires:existing.expires};
      }
      if (existing && record.step < existing.step) throw stale();
      if (all.some(lease => lease.runId !== record.runId && lease.phase !== 'interrupted' &&
          (lease.sourceTab === record.sourceTab || record.targetTab !== null && lease.targetTab === record.targetTab))) throw stale();
      if (!existing && all.length >= limit) throw Error('Too many navigation ownership checkpoints.');
      const expires = Math.min(record.expires, now + lifetime);
      const armUntil = Math.min(expires, now + clickWindow, record.clickStartUntil ?? now + clickWindow);
      const lease = {version:1, runId:record.runId, step:record.step, windowId:record.windowId,
        sourceTab:record.sourceTab, sourceDocument:record.sourceDocument, targetTab:record.targetTab,
        expectedURL:record.expectedURL, checkpointExpires:record.expires, issuedAt:now, expires, kind,placeholderURL,
        ...(formURL ? {formFingerprint:await fingerprint(formURL)} : {}),
        armUntil, canClaim:kind === 'click' && Array.isArray(record.beforeClick),
        beforeClick:kind === 'click' ? [...(record.beforeClick || [])] : [],
        claimUntil:Math.min(expires, record.claimUntil ?? armUntil),
        scripted:kind === 'click' && typeof record.clickTargetId === 'string' && !!record.clickTargetId,
        phase:'armed'};
      await save(lease);
      return {issuedAt:now, expires};
    });
  }
  async function finish(record) {
    return serial(async () => {
      const lease = await read(record);
      if (!lease) return false;
      await storage.remove(key(lease));
      return true;
    });
  }
  async function child(record, id) {
    return serial(async () => {
      const lease = await read(record);
      return !!lease && lease.phase !== 'interrupted' && tabId(id) && lease.targetTab === id && lease.nativeChild?.tabId === id;
    });
  }
  async function arrival(record, id) {
    return serial(async () => {
      const lease = await read(record);
      if (!lease || lease.targetTab !== id || lease.phase === 'interrupted') return {state:'interrupted'};
      if (lease.phase !== 'committed') return {state:'pending',started:!!lease.pending};
      const receipt = lease.receipt;
      return {state:'committed', documentId:receipt.documentId, url:receipt.url,
        ...(receipt.formSubmission ? {formSubmission:true} : {}),
        ...(receipt.redirectedFrom ? {redirectedFrom:receipt.redirectedFrom} : {})};
    });
  }
  function onReady(handler) {
    handlers.add(handler);
    void serial(async () => (await leases()).filter(lease => lease.targetTab !== null &&
      (lease.receipt || lease.nativeChild || lease.phase === 'interrupted')).map(lease => lease.targetTab))
      .then(ids => { if (handlers.has(handler)) notify(ids, handler); }).catch(() => {});
    return () => handlers.delete(handler);
  }
  listen(chrome.webNavigation.onBeforeNavigate, before);
  listen(chrome.webNavigation.onCommitted, committed);
  listen(chrome.webNavigation.onCreatedNavigationTarget, created);
  listen(chrome.webNavigation.onHistoryStateUpdated, rewritten);
  listen(chrome.webNavigation.onReferenceFragmentUpdated, rewritten);
  void serial(() => leases()).catch(() => {});
  return {begin, finish, child, arrival, onReady};
})();
