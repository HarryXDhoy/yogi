// A checkpoint belongs to one window and one foreground navigation. Only
// objective and completed-step summaries travel to the next document.
globalThis.YogiAgentSession = (() => {
  const prefix = 'agent-navigation:';
  const key = windowId => prefix + windowId;
  const storage = chrome.storage.session;
  const read = async windowId => (await storage.get(key(windowId)))[key(windowId)];
  const lifetime = 2 * 60 * 1000;
  const stale = () => Error('작업을 시작한 탭이나 문서가 바뀌었어요. 현재 탭에서 다시 요청해 주세요.');
  const validId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,96}$/.test(id);
  let writes = Promise.resolve();
  let working = null;
  const interrupted = new WeakSet();
  function serial(fn) {
    const result = writes.then(fn);
    writes = result.catch(() => {});
    return result;
  }
  async function watch(record, fn) {
    working = record;
    try { return await fn(); }
    finally { if (working === record) working = null; }
  }
  async function revisions() {
    const state = await chrome.storage.local.get(['approvalRevision','modelRevision']);
    return {approvalRevision:Number.isSafeInteger(state.approvalRevision) ? state.approvalRevision : 0,
      modelRevision:Number.isSafeInteger(state.modelRevision) ? state.modelRevision : 0};
  }
  function sameSettings(record, state) {
    return record.approvalRevision === state.approvalRevision && record.modelRevision === state.modelRevision;
  }
  async function stillAuthorized(record) {
    const state = await revisions();
    if (interrupted.has(record) || !sameSettings(record,state)) throw stale();
  }
  function webURL(value) {
    if (typeof value !== 'string' || value.length > 4096) return '';
    const url = YogiDestinations.webURL(value);
    if (!url) return '';
    const u = new URL(url);
    return u.hostname === 'chromewebstore.google.com' || (u.hostname === 'chrome.google.com' && u.pathname.startsWith('/webstore')) ? '' : url;
  }
  function checkpoint(msg, sender) {
    const expectedURL = webURL(msg.expectedURL);
    if (!expectedURL || !validId(msg.runId) || typeof msg.goal !== 'string' ||
        !msg.goal.trim() || msg.goal.length > 1000 || !Number.isInteger(msg.step) || msg.step < 0 || msg.step > 32 ||
        !Array.isArray(msg.history) || msg.history.length > 32 || !sender.documentId || sender.frameId !== 0) throw stale();
    const history = msg.history.map(row => {
      if (!row || ['action','target','result'].some(k => typeof row[k] !== 'string' || row[k].length > 360) ||
          (row.key !== undefined && (typeof row.key !== 'string' || row.key.length > 360))) throw stale();
      const {action,target,result} = row;
      return row.key ? {action,target,result,key:row.key} : {action,target,result};
    });
    return {runId:msg.runId, goal:msg.goal.trim(), history, step:msg.step, expectedURL,
      sourceTab:sender.tab.id, sourceDocument:sender.documentId, sourceURL:sender.url,
      windowId:sender.tab.windowId, targetTab:null, expires:Date.now()+lifetime};
  }
  async function badge(tabId, pending) {
    if (!Number.isInteger(tabId)) return;
    await Promise.allSettled([
      chrome.action.setBadgeText({tabId, text:pending ? '▶' : ''}),
      chrome.action.setTitle({tabId, title:pending ? '요기를 눌러 이 페이지에서 작업 이어가기' : '요기 열기 · 닫기'}),
    ]);
  }
  async function clear(record) {
    await storage.remove(key(record.windowId));
    if (record.badged) await badge(record.targetTab, false);
  }
  async function front(tab) {
    return tab.active && !tab.discarded && !tab.frozen && (await chrome.windows.get(tab.windowId)).focused;
  }
  async function inspectSource(record, link, newTab, keyboardKey, anchorOnly = false) {
    const tab = await chrome.tabs.get(record.sourceTab);
    if (tab.windowId !== record.windowId || tab.pendingUrl || !await front(tab) ||
        (await storage.get(record.sourceDocument))[record.sourceDocument] !== tab.id) throw stale();
    const [frame] = await chrome.scripting.executeScript({target:{tabId:tab.id, frameIds:[0]},
      func:(href, checkLink, opensNew, key, requireAnchor) => {
        if (document.visibilityState !== 'visible') return null;
        if (!checkLink) return location.href;
        for (const el of globalThis.YeopjariElements.controls()) {
          if (requireAnchor && !el.matches('a[href]')) continue;
          if (key ? !el.matches('input') : !el.matches('a[href],button,input[type=submit]')) continue;
          const nav = key ? globalThis.YogiAgentKeys?.navigationFor(el,key) : globalThis.YogiPageAgent.navigationFor(el);
          if (nav?.url === href && nav.newTab === opensNew) return location.href;
        }
        return null;
      }, args:[record.expectedURL, link, newTab, keyboardKey || '', anchorOnly]});
    if (frame?.documentId !== record.sourceDocument || frame.result !== record.sourceURL) throw stale();
  }
  async function resumeRecord(tab, record, invoked = false) {
    if (record.expires <= Date.now()) { await clear(record); return false; }
    if (record.targetTab !== tab.id) return false;
    if (!await front(tab)) { await clear(record); return false; }
    const url = tab.pendingUrl || tab.url;
    if (url && url !== record.expectedURL) {
      if (!invoked && (url === 'about:blank' || (tab.id === record.sourceTab && url === record.sourceURL))) return false;
      await clear(record); return false;
    }
    if (tab.status !== 'complete' || tab.pendingUrl) return true;
    let frame;
    try {
      [frame] = await chrome.scripting.executeScript({target:{tabId:tab.id, frameIds:[0]},
        func:() => document.visibilityState === 'visible' ? location.href : null});
    } catch {
      if (!record.badged) {
        record.badged = true;
        await storage.set({[key(record.windowId)]:record});
        await badge(tab.id, true);
      }
      return true;
    }
    // An SPA has the same document and its live runner verifies the URL change.
    if (!frame?.documentId || frame.result !== record.expectedURL || frame.documentId === record.sourceDocument) {
      await clear(record); return false;
    }
    const target = {tabId:tab.id, documentIds:[frame.documentId]};
    await stillAuthorized(record);
    await chrome.scripting.executeScript({target, files});
    await YeopjariTabs.enroll(tab.id, frame.documentId);
    const live = await chrome.tabs.get(tab.id);
    if (live.pendingUrl || (live.url && live.url !== record.expectedURL) || !await front(live)) { await clear(record); return false; }
    // Consume before delivery: duplicate complete events or a worker restart
    // must not re-run a previous step even if the acknowledgement was lost.
    await clear(record);
    await stillAuthorized(record);
    const hostname = new URL(record.expectedURL).hostname;
    const history = [...record.history,{action:'open',target:hostname,result:'목적지 주소와 활성 문서를 확인했어요.'}].slice(-32);
    const reply = await chrome.tabs.sendMessage(tab.id, {type:'agentResume',runId:record.runId,goal:record.goal,
      history,step:record.step,expectedURL:record.expectedURL,expectedModelRevision:record.modelRevision}, {documentId:frame.documentId});
    return reply?.ok === true;
  }
  async function resume(tabId, invoked = false) {
    return serial(async () => {
      const tab = await chrome.tabs.get(tabId);
      const record = await read(tab.windowId);
      if (!record || record.targetTab !== tab.id) return false;
      if (!sameSettings(record,await revisions())) { await clear(record); return false; }
      return watch(record, () => resumeRecord(tab, record, invoked));
    });
  }
  async function disarm(sender, runId) {
    const record = await read(sender.tab.windowId);
    if (!record || (runId !== undefined && record.runId !== runId)) return {};
    if (record.sourceTab === sender.tab.id && record.sourceDocument === sender.documentId) await clear(record);
    else if (record.targetTab === sender.tab.id && sender.frameId === 0 && sender.url === record.expectedURL) {
      const current = await chrome.tabs.get(sender.tab.id);
      if (current.active && (!current.url || current.url === sender.url) &&
          (await storage.get(sender.documentId))[sender.documentId] === current.id) await clear(record);
    }
    return {};
  }
  async function start(msg, record) {
    const explicit = msg.type === 'agentOpen', following = msg.type === 'agentFollow';
    const opening = explicit || following, newTab = msg.newTab === true;
    Object.assign(record,await revisions());
    if ((msg.approvalRevision !== undefined && msg.approvalRevision !== record.approvalRevision) ||
        (msg.expectedModelRevision !== undefined && msg.expectedModelRevision !== record.modelRevision)) throw stale();
    if (explicit && !YogiDestinations.explicitURLs(record.goal).includes(record.expectedURL))
      throw Error('열 웹 주소를 질문에 직접 적어 주세요.');
    if (following && !newTab) throw stale();
    if (msg.keyboardKey != null && (opening || msg.keyboardKey !== 'Enter')) throw stale();
    const verifySource = () => inspectSource(record,!explicit,newTab,msg.keyboardKey,following);
    await verifySource();
    const old = await read(record.windowId);
    if (old) await clear(old);
    await stillAuthorized(record);
    if (!opening) {
      record.targetTab = newTab ? null : record.sourceTab;
      await storage.set({[key(record.windowId)]:record});
      return {armed:true};
    }
    if (record.expectedURL === record.sourceURL) throw Error('이미 이 주소에 있어요. 현재 화면에서 이어가 주세요.');
    const tabs = explicit ? await chrome.tabs.query({windowId:record.windowId}) : [];
    const existing = tabs.find(t => t.id !== record.sourceTab && !t.pendingUrl && !t.discarded && !t.frozen && t.url === record.expectedURL);
    await verifySource();
    await stillAuthorized(record);
    const createOptions = {windowId:record.windowId, url:'about:blank', active:false};
    if (explicit) createOptions.openerTabId = record.sourceTab;
    const target = existing || await chrome.tabs.create(createOptions);
    record.targetTab = target.id;
    await storage.set({[key(record.windowId)]:record});
    try {
      await verifySource();
      await stillAuthorized(record);
      if (existing) {
        const live = await chrome.tabs.get(target.id);
        if (live.windowId !== record.windowId || live.pendingUrl || live.url !== record.expectedURL || live.frozen || live.discarded) throw stale();
      }
      const updated = await chrome.tabs.update(target.id, existing ? {active:true} : {active:true,url:record.expectedURL});
      if (existing && updated.url && updated.url !== record.expectedURL) throw stale();
      const after = await chrome.tabs.get(target.id);
      if (!await front(after)) throw stale();
      // The destination's loading/complete notification normally resumes it.
      // An already-open page may not produce either event when activated.
      if (after.status === 'complete' && !after.pendingUrl && after.url === record.expectedURL) await resumeRecord(after,record);
      const pending = await read(record.windowId);
      return {opened:true, awaitingAccess:!!pending?.badged, pending:!!pending};
    } catch (error) {
      await clear(record);
      if (!existing) {
        const created = await chrome.tabs.get(target.id).catch(() => null);
        if (created && !created.active && created.url === 'about:blank' && !created.pendingUrl)
          await chrome.tabs.remove(target.id).catch(() => {});
      }
      throw error;
    }
  }
  function cancel(sender, runId) {
    if (working && working.sourceTab === sender.tab.id && working.sourceDocument === sender.documentId &&
        (runId === undefined || working.runId === runId)) interrupted.add(working);
    return serial(() => disarm(sender,runId));
  }
  function handle(msg,sender) {
    if (msg.type === 'agentDisarm') return cancel(sender,msg.runId);
    if (!['agentOpen','agentArm','agentFollow'].includes(msg.type)) throw stale();
    const record = checkpoint(msg,sender);
    return serial(() => watch(record, () => start(msg,record)));
  }
  function expireOnTab(tabId) {
    void serial(async () => {
      const records = await storage.get(null);
      for (const [k,r] of Object.entries(records)) {
        if (k.startsWith(prefix) && (r.sourceTab === tabId || r.targetTab === tabId)) await clear(r);
      }
    }).catch(() => {});
  }
  chrome.tabs.onUpdated.addListener((id,change) => {
    if (change.status === 'complete' || change.url) void resume(id).catch(() => {});
  });
  chrome.tabs.onActivated.addListener(({tabId,windowId}) => {
    if (working && working.windowId === windowId && working.targetTab !== null && working.targetTab !== tabId)
      interrupted.add(working);
    void serial(async () => {
      const r = await read(windowId);
      if (!r || r.targetTab === tabId) return;
      const tab = await chrome.tabs.get(tabId);
      if (r.targetTab === null && tab.openerTabId === r.sourceTab && r.expires > Date.now() &&
          (!tab.url || tab.url === 'about:blank' || tab.url === r.expectedURL)) {
        r.targetTab = tabId;
        await storage.set({[key(windowId)]:r});
        await watch(r, () => resumeRecord(tab,r));
      } else await clear(r);
    }).catch(() => {});
  });
  chrome.windows.onFocusChanged.addListener(id => {
    if (working && working.windowId !== id) interrupted.add(working);
    void serial(async () => {
      for (const [k,r] of Object.entries(await storage.get(null))) if (k.startsWith(prefix) && r.windowId !== id) await clear(r);
    }).catch(() => {});
  });
  chrome.storage.onChanged.addListener((changes,area) => {
    if (area !== 'local' || !(changes.approvalMode || changes.approvalRevision || changes.modelRevision || changes.provider || changes.profiles)) return;
    // An older settings writer may change a value without incrementing a revision.
    const unversioned = (changes.approvalMode && !changes.approvalRevision) || ((changes.provider || changes.profiles) && !changes.modelRevision);
    if (working && (unversioned ||
        (changes.approvalRevision && working.approvalRevision !== changes.approvalRevision.newValue) ||
        (changes.modelRevision && working.modelRevision !== changes.modelRevision.newValue))) interrupted.add(working);
    void serial(async () => {
      const state = await revisions();
      for (const [k,r] of Object.entries(await storage.get(null))) {
        if (k.startsWith(prefix) && (unversioned || !sameSettings(r,state))) await clear(r);
      }
    }).catch(() => {});
  });
  chrome.tabs.onRemoved.addListener(expireOnTab);
  chrome.tabs.onDetached.addListener(expireOnTab);
  chrome.tabs.onReplaced.addListener((_added,removed) => expireOnTab(removed));
  return {handle, resume, closed:sender => cancel(sender)};
})();
