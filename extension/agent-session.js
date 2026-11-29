// A checkpoint belongs to one window and one foreground navigation. Only
// objective and completed-step summaries travel to the next document.
globalThis.YogiAgentSession = (() => {
  const prefix = 'agent-navigation:';
  const key = windowId => prefix + windowId;
  const storage = chrome.storage.session;
  const read = async windowId => (await storage.get(key(windowId)))[key(windowId)];
  const returnPrefix = 'agent-return:';
  const returnKey = windowId => returnPrefix + windowId;
  const returnLifetime = 15 * 60 * 1000;
  async function returnTicket(sender,runId) {
    const k=returnKey(sender.tab.windowId), ticket=(await storage.get(k))[k];
    if (!ticket) return null;
    if (ticket.expires <= Date.now()) { await storage.remove(k); return null; }
    return ticket.ownerTab===sender.tab.id && ticket.ownerDocument===sender.documentId &&
      (runId===undefined || ticket.runId===runId) ? ticket : null;
  }
  const lifetime = 2 * 60 * 1000;
  const clickStartWindow = 5000;
  const stale = () => Error('작업을 시작한 탭이나 문서가 바뀌었어요. 현재 탭에서 다시 요청해 주세요.');
  const validId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,96}$/.test(id);
  let writes = Promise.resolve();
  let working = null;
  const lastActivation = new Map();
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
  function referenceLines(lines) {
    if (!Array.isArray(lines) || lines.length>4) throw stale();
    const result=[];
    for (const line of lines) {
      if (typeof line!=='string' || line.length>160) throw stale();
      if (!line.trim()) throw stale();
      const clean=YogiDestinations.shareableObservation(line);
      if (!clean) continue;
      if (!result.includes(clean)) result.push(clean);
    }
    return result;
  }
  function matchesDestination(record,value) {
    if (value===record.expectedURL && !record.clickTargetId) return true;
    if (record.targetTab===record.sourceTab && record.sameOriginClickRoute &&
        (record.loadingAfterClick || Date.now()<=record.clickStartUntil) && webURL(value) &&
        new URL(value).origin===new URL(record.sourceURL).origin) return true;
    if (record.returnDocument || !webURL(value)) return false;
    const initial=new URL(record.expectedURL), actual=new URL(value);
    // A different site can canonicalize the clicked article's trailing slash.
    // Preserve the exact origin, query and fragment; inspect the landing before delivery.
    if (!record.clickTargetId && initial.origin===actual.origin &&
        initial.search===actual.search && initial.hash===actual.hash &&
        (initial.pathname+'/'===actual.pathname || actual.pathname+'/'===initial.pathname)) return true;
    if (!record.allowWww) return false;
    if (initial.protocol!=='https:' || actual.protocol!=='https:' || initial.port || actual.port ||
        initial.pathname!==actual.pathname || initial.search!==actual.search || initial.hash!==actual.hash) return false;
    if (!(actual.hostname==='www.'+initial.hostname || initial.hostname==='www.'+actual.hostname)) return false;
    // Only a public page address qualifies. A login, credential or forwarded URL
    // is kept bound to exactly the origin the user specified.
    const forwarded=/(?:url|uri|redirect|return|next|continue|destination|token|secret|password|credential|session|api.?key|auth|code|signature)/iu;
    return ![...initial.searchParams,...new URLSearchParams(initial.hash.slice(1))].some(([k,v])=>
      forwarded.test(k) || /(?:https?:|\/\/)/iu.test(v));
  }
  function checkpoint(msg, sender) {
    const expectedURL = webURL(msg.expectedURL);
    const sourceURL=webURL(msg.sourceURL ?? sender.url);
    if (!sourceURL || new URL(sourceURL).origin!==new URL(sender.url).origin) throw stale();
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
      sourceTab:sender.tab.id, sourceDocument:sender.documentId, sourceURL,
      windowId:sender.tab.windowId, targetTab:null, expires:Date.now()+lifetime};
  }
  async function badge(tabId, pending) {
    if (!Number.isInteger(tabId)) return;
    await Promise.allSettled([
      chrome.action.setBadgeText({tabId, text:pending ? '▶' : ''}),
      chrome.action.setTitle({tabId, title:pending ? '요기를 눌러 이 페이지에서 작업 이어가기' : '요기 열기 · 닫기'}),
    ]);
  }
  async function report(record,state,error) {
    record.delivery={state,...(error ? {error} : {})};
    if (record.targetTab===record.sourceTab || record.targetTab===null) return;
    // A background source tab can receive messages. Pin by document as well as run so
    // a reused tab or later question never inherits status from a previous handoff.
    await chrome.tabs.sendMessage(record.sourceTab,{type:'agentDelivery',runId:record.runId,
      sourceURL:record.sourceURL,step:record.step,...record.delivery},{documentId:record.sourceDocument}).catch(()=>{});
  }
  async function clear(record,reason='interrupted') {
    await storage.remove(key(record.windowId));
    if (record.badged) await badge(record.targetTab, false);
    if (reason) await report(record,reason);
  }
  async function front(tab) {
    return tab.active && !tab.discarded && !tab.frozen && (await chrome.windows.get(tab.windowId)).focused;
  }
  async function inspectSource(record, link, newTab, keyboardKey, anchorOnly = false, forceNewTab = false) {
    const tab = await chrome.tabs.get(record.sourceTab);
    if (tab.windowId !== record.windowId || tab.pendingUrl || (tab.url && tab.url!==record.sourceURL) || !await front(tab) ||
        (await storage.get(record.sourceDocument))[record.sourceDocument] !== tab.id) throw stale();
    const [frame] = await chrome.scripting.executeScript({target:{tabId:tab.id, frameIds:[0]},
      func:(href, checkLink, opensNew, key, requireAnchor, forceNew, clickTargetId) => {
        if (document.visibilityState !== 'visible') return null;
        if (clickTargetId) return globalThis.YogiPageAgent?.canArmClick?.(clickTargetId) ? location.href : null;
        if (!checkLink) return location.href;
        for (const el of globalThis.YogiElements.controls()) {
          if (requireAnchor && !el.matches('a[href]')) continue;
          if (key ? !el.matches('input,textarea') : !el.matches('a[href],button,input[type=submit]')) continue;
          const nav = key ? globalThis.YogiAgentKeys?.navigationFor(el,key) : globalThis.YogiPageAgent.navigationFor(el);
          if (nav?.url === href && (nav.newTab === opensNew || forceNew && requireAnchor)) return location.href;
        }
        return null;
      }, args:[record.expectedURL, link, newTab, keyboardKey || '', anchorOnly, forceNewTab, record.clickTargetId || '']});
    if (frame?.documentId !== record.sourceDocument || frame.result !== record.sourceURL) throw stale();
  }
  async function originalTab(original,windowId) {
    const tab=await chrome.tabs.get(original.tabId).catch(()=>null);
    if (!tab || tab.windowId!==windowId || tab.pendingUrl || tab.status!=='complete' || tab.discarded || tab.frozen ||
        tab.url && tab.url!==original.url) return null;
    // The original page may be in the background. Read only its location,
    // pinning to its original document before activating or passing the goal.
    const [frame]=await chrome.scripting.executeScript({target:{tabId:tab.id,documentIds:[original.documentId]},
      func:()=>location.href}).catch(()=>[]);
    return frame?.documentId===original.documentId && frame.result===original.url ? tab : null;
  }
  async function resumeRecord(tab, record, invoked = false, retry = true) {
    if (record.expires <= Date.now()) { await clear(record,'expired'); return false; }
    if (record.targetTab !== tab.id || record.windowId!==tab.windowId) return false;
    if (!await front(tab)) { await clear(record); return false; }
    // A provisional URL can still change before Chrome commits the final document.
    if (tab.status!=='complete' || tab.pendingUrl) return true;
    const url=tab.url;
    if (url && !matchesDestination(record,url)) {
      if (url === 'about:blank' && tab.id !== record.sourceTab) return true;
      if (!invoked && tab.id === record.sourceTab && url === record.sourceURL) return false;
      await clear(record,webURL(url) ? 'redirected' : 'failed'); return false;
    }
    let frame;
    try {
      [frame] = await chrome.scripting.executeScript({target:{tabId:tab.id, frameIds:[0]},
        func:() => document.visibilityState === 'visible' ? location.href : null});
    } catch (error) {
      const latest=await chrome.tabs.get(tab.id);
      if (latest.pendingUrl || latest.status==='loading') return true;
      if (record.clickTargetId || /chrome-error:\/\//i.test(error.message || '')) { await clear(record,'failed'); return false; }
      if (!record.badged) {
        record.badged = true;
        await storage.set({[key(record.windowId)]:record});
        await badge(tab.id, true);
        await report(record,'permission');
      }
      return true;
    }
    // Without the tabs permission, the first observable final URL may come from
    // this granted top frame. A missing or hidden frame is never redirect evidence.
    if (frame?.result === 'about:blank' && tab.id !== record.sourceTab) return true;
    if (frame?.documentId && webURL(frame.result) && !matchesDestination(record,frame.result)) {
      await clear(record,'redirected'); return false;
    }
    // A late complete event for the old document can arrive between arming and the click.
    if (!invoked && frame?.documentId===record.sourceDocument && frame.result===record.sourceURL) return false;
    // An SPA has the same document and its live runner verifies the URL change.
    if (!frame?.documentId || !matchesDestination(record,frame.result) ||
        frame.documentId===record.sourceDocument || record.returnDocument && frame.documentId!==record.returnDocument) {
      await clear(record); return false;
    }
    const target = {tabId:tab.id, documentIds:[frame.documentId]};
    await stillAuthorized(record);
    try {
      await chrome.scripting.executeScript({target, files});
      if (record.clickTargetId || frame.result!==record.expectedURL &&
          (record.sameOriginClickRoute || new URL(frame.result).origin===new URL(record.expectedURL).origin)) {
        // A script-driven click or an HTTP redirect can reveal its URL only after commit.
        // Check the actual page before delivering the goal, history or reference data.
        const [landing]=await chrome.scripting.executeScript({target,
          func:()=>globalThis.YogiPageAgent.publicNavigationURL(location.href) ? location.href : null});
        if (landing?.documentId!==frame.documentId || landing.result!==frame.result) { await clear(record,'redirected'); return false; }
      }
    } catch (error) {
      // A client redirect can replace the frame between its probe and injection.
      // No task has been delivered; reacquire the current top frame once.
      if (!retry || record.targetTab!==record.sourceTab || !/frame|document|navigat/iu.test(error.message || '')) throw error;
      await stillAuthorized(record);
      return resumeRecord(await chrome.tabs.get(tab.id),record,invoked,false);
    }
    await YogiTabs.enroll(tab.id, frame.documentId);
    const live = await chrome.tabs.get(tab.id);
    if (live.windowId!==record.windowId || !await front(live)) { await clear(record); return false; }
    if (record.targetTab===record.sourceTab) {
      if (live.pendingUrl || live.status==='loading') return true;
      if (retry && live.url && live.url!==frame.result) return resumeRecord(live,record,invoked,false);
    }
    if (live.pendingUrl || (live.url && live.url!==frame.result)) {
      const redirected=live.status==='complete' && !live.pendingUrl && webURL(live.url) && !matchesDestination(record,live.url);
      await clear(record,redirected ? 'redirected' : 'interrupted'); return false;
    }
    // Consume before delivery: duplicate complete events or a worker restart
    // must not re-run a previous step even if the acknowledgement was lost.
    await clear(record,null);
    await stillAuthorized(record);
    const hostname = new URL(frame.result).hostname;
    const history = [...record.history,{action:'open',target:hostname,result:'목적지 주소와 활성 문서를 확인했어요.'}].slice(-32);
    // Keep a single way back to the original document. A verified navigation
    // inside the reference tab transfers the ticket to its replacement document.
    const original=record.original || (tab.id!==record.sourceTab
      ? {tabId:record.sourceTab,documentId:record.sourceDocument,url:record.sourceURL} : null);
    const canReturn=original && original.tabId!==tab.id;
    const back=returnKey(record.windowId);
    await storage.remove(back);
    await stillAuthorized(record);
    const reply = await chrome.tabs.sendMessage(tab.id, {type:'agentResume',runId:record.runId,goal:record.goal,
      history,step:record.step,expectedURL:frame.result,expectedModelRevision:record.modelRevision,
      ...(record.returnDocument===frame.documentId && record.evidence?.length
        ? {reference:{source:new URL(record.sourceURL).hostname,evidence:record.evidence}} : {}),
      ...(canReturn ? {returnTab:{name:'원래 탭 · '+new URL(original.url).hostname.slice(0,80)}} : {})}, {documentId:frame.documentId});
    if (reply?.ok===true && canReturn) {
      await stillAuthorized(record);
      await storage.set({[back]:{original,runId:record.runId,goal:record.goal,step:record.step,
        ownerTab:tab.id,ownerDocument:frame.documentId,modelRevision:record.modelRevision,
        approvalRevision:record.approvalRevision,expires:Date.now()+returnLifetime}});
    }
    const error=reply?.pageError;
    if (Number.isInteger(error?.code) && error.code>=400 && error.code<=599 && ['response','page'].includes(error.source)) {
      await report(record,'page-error',{code:error.code,source:error.source});
      return true;
    }
    await report(record,reply?.ok===true ? 'received' : 'failed');
    return reply?.ok === true;
  }
  // A site's click handler may override the link target and call window.open.
  // Bind that child only during this click, using Chrome's opener, window and
  // pre-click tab IDs. Never carry a goal simply because a new tab is active.
  async function claimChild(record, tab) {
    if (!record.beforeClick || record.claimUntil <= Date.now() || record.windowId !== tab.windowId ||
        tab.openerTabId !== record.sourceTab || record.beforeClick.includes(tab.id) || tab.discarded || tab.frozen) return false;
    const destination = tab.pendingUrl || tab.url;
    const observed = destination === record.expectedURL;
    if (!observed && (!tab.active || destination && destination !== 'about:blank')) return false;
    const activation = lastActivation.get(record.windowId);
    if (!tab.active) {
      // Only bring an independently verified destination to the foreground
      // while the original document still owns the focused window.
      await inspectSource(record,false);
      const live = await chrome.tabs.get(tab.id);
      if (live.windowId !== tab.windowId || live.openerTabId !== record.sourceTab ||
          (live.pendingUrl || live.url) !== record.expectedURL) return false;
    }
    await stillAuthorized(record);
    record.targetTab = tab.id;
    delete record.beforeClick;
    await storage.set({[key(record.windowId)]:record});
    if (!tab.active) {
      await stillAuthorized(record);
      if (activation !== lastActivation.get(record.windowId) &&
          lastActivation.get(record.windowId)?.tabId !== tab.id) throw stale();
      await chrome.tabs.update(tab.id,{active:true});
    }
    return true;
  }
  async function resume(tabId, invoked = false, loadingAt = 0) {
    return serial(async () => {
      const tab = await chrome.tabs.get(tabId);
      const record = await read(tab.windowId);
      if (!record) return false;
      if (!sameSettings(record,await revisions())) { await clear(record); return false; }
      try { return await watch(record, async () => {
        if (record.targetTab === tab.id) {
          // Preserve a slow response only if Chrome started loading during this click.
          if (loadingAt && record.clickStartUntil && !record.loadingAfterClick &&
              loadingAt<=record.clickStartUntil && loadingAt>=record.clickStartUntil-clickStartWindow) {
            record.loadingAfterClick=true;
            await storage.set({[key(record.windowId)]:record});
          }
          if (record.beforeClick && record.sourceTab === tab.id && !tab.active) return false;
          return resumeRecord(tab,record,invoked);
        }
        if (!await claimChild(record,tab)) return false;
        return resumeRecord(await chrome.tabs.get(tab.id),record,invoked);
      }); }
      catch (error) { await clear(record,'failed'); throw error; }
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
  async function start(msg, record, ticket) {
    const explicit = msg.type === 'agentOpen', following = msg.type === 'agentFollow';
    const returning = msg.type==='agentReturn';
    const opening = explicit || following || returning, newTab = msg.newTab === true;
    Object.assign(record,await revisions());
    if ((msg.approvalRevision !== undefined && msg.approvalRevision !== record.approvalRevision) ||
        (msg.expectedModelRevision !== undefined && msg.expectedModelRevision !== record.modelRevision)) throw stale();
    if (ticket && sameSettings(ticket,record) && ticket.goal===record.goal && msg.step>ticket.step)
      record.original=ticket.original;
    if (returning && !record.original) return {opened:false,staleReturn:true};
    const search = explicit && msg.searchHome === true && record.expectedURL === YogiDestinations.searchHome;
    if (explicit && !search && !YogiDestinations.explicitURLs(record.goal).includes(record.expectedURL))
      throw Error('열 웹 주소를 질문에 직접 적어 주세요.');
    if (following && !newTab) throw stale();
    if (msg.openInNewTab && !following || msg.searchHome && !search) throw stale();
    if (msg.keyboardKey != null && (opening || msg.keyboardKey !== 'Enter')) throw stale();
    if (msg.sameOriginClick!==undefined || msg.clickTargetId!==undefined) {
      if (opening || msg.sameOriginClick!==true || !validId(msg.clickTargetId) || newTab ||
          msg.keyboardKey!=null || msg.allowPageTab!==false || record.expectedURL!==record.sourceURL) throw stale();
      record.clickTargetId=msg.clickTargetId;
    }
    const verifySource = () => inspectSource(record,!explicit && !returning,newTab,msg.keyboardKey,following,msg.openInNewTab === true);
    await verifySource();
    const old = await read(record.windowId);
    if (old) await clear(old);
    await stillAuthorized(record);
    if (!opening) {
      if (msg.allowPageTab!==false) {
        record.beforeClick = (await chrome.tabs.query({windowId:record.windowId})).map(tab => tab.id);
        record.claimUntil = newTab ? record.expires : Date.now() + 5000;
      }
      record.targetTab = newTab ? null : record.sourceTab;
      if (!newTab) {
        record.clickStartUntil=Date.now()+clickStartWindow;
        record.sameOriginClickRoute=new URL(record.expectedURL).origin===new URL(record.sourceURL).origin;
      }
      await storage.set({[key(record.windowId)]:record});
      return {armed:true};
    }
    if (!returning && !(explicit && msg.freshTab===true) && record.expectedURL === record.sourceURL)
      throw Error('이미 이 주소에 있어요. 현재 화면에서 이어가 주세요.');
    const tabs = explicit && msg.freshTab!==true ? await chrome.tabs.query({windowId:record.windowId}) : [];
    const existing = returning ? await originalTab(record.original,record.windowId) :
      tabs.find(t => t.id !== record.sourceTab && !t.pendingUrl && !t.discarded && !t.frozen && t.url === record.expectedURL);
    if (returning) {
      if (!existing) { await storage.remove(returnKey(record.windowId)); return {opened:false,staleReturn:true}; }
      record.returnDocument=record.original.documentId;
    }
    await verifySource();
    await stillAuthorized(record);
    const createOptions = {windowId:record.windowId, url:'about:blank', active:false};
    if (explicit && !search) createOptions.openerTabId = record.sourceTab;
    const target = existing || await chrome.tabs.create(createOptions);
    record.targetTab = target.id;
    record.allowWww=explicit && !existing;
    await storage.set({[key(record.windowId)]:record});
    try {
      await verifySource();
      await stillAuthorized(record);
      if (returning) {
        if (!await originalTab(record.original,record.windowId)) throw stale();
      } else if (existing) {
        const live = await chrome.tabs.get(target.id);
        if (live.windowId !== record.windowId || live.pendingUrl || live.url !== record.expectedURL || live.frozen || live.discarded) throw stale();
      }
      await chrome.tabs.update(target.id, existing ? {active:true} : {active:true,url:record.expectedURL});
      const after = await chrome.tabs.get(target.id);
      if (!await front(after)) throw stale();
      // The destination's loading/complete notification normally resumes it.
      // An already-open page may not produce either event when activated.
      if (after.status==='complete' && !after.pendingUrl) await resumeRecord(after,record);
      const pending = await read(record.windowId);
      return {opened:true, awaitingAccess:!!pending?.badged, pending:!!pending,
        delivery:record.delivery || {state:pending?.badged ? 'permission' : 'loading'}};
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
  function cancel(sender, runId, closeRun=false) {
    if (working && working.sourceTab === sender.tab.id && working.sourceDocument === sender.documentId &&
        (runId === undefined || working.runId === runId)) interrupted.add(working);
    return serial(async () => {
      if (closeRun && await returnTicket(sender,runId)) await storage.remove(returnKey(sender.tab.windowId));
      return disarm(sender,runId);
    });
  }
  function handle(msg,sender) {
    if (msg.type === 'agentDisarm') return cancel(sender,msg.runId,msg.closeRun===true);
    if (msg.type === 'agentNavigationPending') return serial(async () => {
      const r=await read(sender.tab.windowId);
      if (!r || !validId(msg.runId) || r.runId!==msg.runId || r.expires<=Date.now() || sender.frameId!==0 ||
          r.sourceDocument!==sender.documentId || r.sourceTab!==sender.tab.id || r.targetTab!==r.sourceTab ||
          !sameSettings(r,await revisions())) return {pending:false};
      const tab=await chrome.tabs.get(r.sourceTab);
      if (tab.windowId!==r.windowId || !await front(tab)) return {pending:false};
      if (tab.pendingUrl) return {pending:matchesDestination(r,tab.pendingUrl)};
      return {pending:!!r.loadingAfterClick && tab.status==='loading' &&
        (!tab.url || tab.url===r.sourceURL || matchesDestination(r,tab.url))};
    });
    if (!['agentOpen','agentArm','agentFollow','agentReturn'].includes(msg.type)) throw stale();
    return serial(async () => {
      const ticket=await returnTicket(sender,msg.runId);
      const returning=msg.type==='agentReturn';
      if (returning && (msg.expectedURL!==undefined || msg.targetTab!==undefined)) throw stale();
      if (!returning && msg.referenceEvidence!==undefined) throw stale();
      if (returning && !ticket) return {opened:false,staleReturn:true};
      const record=checkpoint(returning ? {...msg,expectedURL:ticket.original.url} : msg,sender);
      if (returning && msg.referenceEvidence!==undefined) record.evidence=referenceLines(msg.referenceEvidence);
      return watch(record, () => start(msg,record,ticket));
    });
  }
  function expireOnTab(tabId) {
    void serial(async () => {
      const records = await storage.get(null);
      for (const [k,r] of Object.entries(records)) {
        if (k.startsWith(prefix) && (r.sourceTab === tabId || r.targetTab === tabId)) await clear(r);
        if (k.startsWith(returnPrefix) && (r.ownerTab===tabId || r.original.tabId===tabId)) await storage.remove(k);
      }
    }).catch(() => {});
  }
  chrome.tabs.onUpdated.addListener((id,change) => {
    if (change.status === 'loading' || change.status === 'complete' || change.url)
      void resume(id,false,change.status==='loading' ? Date.now() : 0).catch(() => {});
  });
  chrome.tabs.onCreated.addListener(tab => { void resume(tab.id).catch(() => {}); });
  chrome.tabs.onActivated.addListener(({tabId,windowId}) => {
    lastActivation.set(windowId,{tabId});
    if (working && working.windowId === windowId && working.targetTab !== null && working.targetTab !== tabId &&
        !(working.beforeClick && !working.beforeClick.includes(tabId) && Date.now()<working.claimUntil))
      interrupted.add(working);
    void serial(async () => {
      const r = await read(windowId);
      if (!r || r.targetTab === tabId) return;
      const tab = await chrome.tabs.get(tabId);
      if (r.expires <= Date.now() || !sameSettings(r,await revisions())) { await clear(r); return; }
      await watch(r,async () => {
        if (await claimChild(r,tab)) await resumeRecord(await chrome.tabs.get(tabId),r);
        else await clear(r);
      });
    }).catch(() => {});
  });
  chrome.windows.onFocusChanged.addListener(id => {
    if (working && working.windowId !== id) interrupted.add(working);
    void serial(async () => {
      for (const [k,r] of Object.entries(await storage.get(null))) if (k.startsWith(prefix) && r.windowId !== id) await clear(r);
    }).catch(() => {});
  });
  chrome.windows.onRemoved?.addListener(windowId=>lastActivation.delete(windowId));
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
  return {handle, resume, finished:(sender,runId)=>serial(async()=>{
    if (await returnTicket(sender,runId)) await storage.remove(returnKey(sender.tab.windowId));
  }),closed:sender => cancel(sender,undefined,true)};
})();
