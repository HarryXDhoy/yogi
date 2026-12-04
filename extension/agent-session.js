// Each navigation checkpoint names the source document and expected destination.
// A worker-issued grant lets an automatic task use that route while its tab is hidden.
globalThis.YogiAgentSession = (() => {
  const uiText = globalThis.YogiI18n?.message || String.raw;
  const prefix = 'agent-navigation:';
  const key = windowId => prefix + windowId;
  const automaticPrefix = 'agent-navigation-runs:';
  const automaticKey = windowId => automaticPrefix + windowId;
  const storage = chrome.storage.session;
  async function records(windowId) {
    const k=key(windowId), a=automaticKey(windowId);
    const state=await storage.get([k,a]);
    return [...Object.values(state[a] || {}),...(state[k] ? [state[k]] : [])];
  }
  function navigationRecords(state) {
    return Object.entries(state).flatMap(([k,value]) =>
      k.startsWith(automaticPrefix) ? Object.values(value) : k.startsWith(prefix) ? [value] : []);
  }
  // Writes are serialized by this module. Separate run IDs let two task tabs
  // navigate independently without moving a different task's checkpoint.
  async function persist(record, remove=false) {
    if (!record.grant) {
      const k=key(record.windowId);
      if (remove) await storage.remove(k); else await storage.set({[k]:record});
      return;
    }
    const k=automaticKey(record.windowId), runs=(await storage.get(k))[k] || {};
    if (remove) delete runs[record.runId]; else runs[record.runId]=record;
    if (Object.keys(runs).length) await storage.set({[k]:runs}); else await storage.remove(k);
  }
  const returnPrefix = 'agent-return:';
  const returnKey = (windowId,runId) => returnPrefix + windowId + (runId ? ':'+runId : '');
  const returnLifetime = 15 * 60 * 1000;
  async function returnTicket(sender,runId) {
    const k=returnKey(sender.tab.windowId);
    const state=await storage.get(runId===undefined ? null : [returnKey(sender.tab.windowId,runId),k]);
    for (const [id,ticket] of Object.entries(state)) {
      if (id!==k && !id.startsWith(k+':') || !ticket) continue;
      if (ticket.expires<=Date.now()) { await storage.remove(id); continue; }
      if (ticket.ownerTab===sender.tab.id && ticket.ownerDocument===sender.documentId &&
          (runId===undefined || ticket.runId===runId)) return {ticket,key:id};
    }
    return null;
  }
  const lifetime = 2 * 60 * 1000;
  const clickStartWindow = 5000;
  const retryDelays = [180,550,1400];
  const retryTimers = new Map();
  const verifyAlarmPrefix='yogi-verify-site:';
  const verifyAlarm = r => verifyAlarmPrefix+r.windowId+':'+r.runId+':'+r.step;
  const handoffAlarmPrefix='yogi-handoff:';
  const handoffAlarm = r => handoffAlarmPrefix+r.windowId+':'+r.runId+':'+r.step;
  const stale = () => Error(uiText`작업을 시작한 탭이나 문서가 바뀌었어요. 현재 탭에서 다시 요청해 주세요.`);
  const validId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,96}$/.test(id);
  let writes = Promise.resolve();
  let working = null;
  const lastActivation = new Map();
  const interrupted = new WeakSet();
  const canceledAccess = new WeakSet();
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
  function sourceGrant(record) {
    return globalThis.YogiRunGrants?.forSource({tab:{id:record.sourceTab,windowId:record.windowId},
      documentId:record.sourceDocument,frameId:0,url:record.sourceURL},record.runId,record.goal);
  }
  function deliveredGrant(record) {
    if (!record.deliveryDocument) return null;
    return globalThis.YogiRunGrants?.forSource({tab:{id:record.targetTab,windowId:record.windowId},
      documentId:record.deliveryDocument,frameId:0,url:record.deliveryURL},record.runId,record.goal);
  }
  async function stillAuthorized(record, source = true) {
    const state = await revisions();
    if (interrupted.has(record) || !sameSettings(record,state)) throw stale();
    if (record.attachments && record.fileSession !== await YogiAccount.accountKey()) throw stale();
    if (source && record.grant && !await sourceGrant(record) && !await deliveredGrant(record)) throw stale();
  }
  function webURL(value) {
    if (typeof value !== 'string' || value.length > 4096) return '';
    return YogiDestinations.permittedURL(value);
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
  // A clicked link may answer with an HTTP redirect on its own origin (a root that forwards to a
  // versioned path). This only nominates the address; delivery still needs redirect evidence read
  // from the committed document and the public-route check.
  function redirectCandidate(record,value) {
    if (!record.allowRedirect || record.targetTab!==record.sourceTab || record.returnDocument || record.clickTargetId ||
        !(record.loadingAfterClick || Date.now()<=record.clickStartUntil) || !webURL(value)) return false;
    return new URL(value).origin===new URL(record.expectedURL).origin;
  }
  function detourCandidate(record,value) {
    if (record.returnDocument || record.reuseDocument || !webURL(value) ||
        value!==record.navigationURL || !record.navigationDocument ||
        new URL(record.expectedURL).protocol==='https:' && new URL(value).protocol!=='https:') return false;
    // Forwarding and credential-bearing addresses are not ordinary public route changes.
    const url=new URL(value);
    return ![...url.searchParams,...new URLSearchParams(url.hash.slice(1))].some(([k,v])=>
      /url|uri|redirect|return|next|continue|destination|token|secret|password|credential|session|api.?key|auth|code|signature/iu.test(k) ||
      /(?:https?:|\/\/)/iu.test(v));
  }
  async function navigationArrival(record,tabId) {
    const pinned=record.returnDocument || record.reuseDocument;
    if (pinned) return {state:'committed',documentId:pinned,url:record.expectedURL};
    return YogiNavigation.arrival(record,tabId);
  }
  const sameOrigin = (a,b) => !!webURL(a) && !!webURL(b) && new URL(a).origin===new URL(b).origin;
  async function adoptRewrite(record,url) {
    record.rewrittenURL=record.landedURL=url;
    if (record.deliveryDocument) record.deliveryURL=url;
    await persist(record);
  }
  function matchesDestination(record,value) {
    if (value===record.expectedURL && !record.clickTargetId) return true;
    // Addresses confirmed for one pinned document: its HTTP redirect, or its own history rewrite.
    if (value && (value===record.redirectURL || value===record.rewrittenURL || value===record.detourURL ||
        record.submittedSearch && value===record.navigationURL)) return true;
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
        !msg.goal.trim() || msg.goal.length > 1000 || !YogiTaskLimits.validStep(msg.step) ||
        !Array.isArray(msg.history) || msg.history.length > YogiTaskLimits.historySize || !sender.documentId || sender.frameId !== 0) throw stale();
    if (msg.priorKeys!==undefined && (!Array.isArray(msg.priorKeys) || msg.priorKeys.length>YogiTaskLimits.maxSteps ||
        !msg.priorKeys.every(YogiTaskLimits.validKey))) throw stale();
    const history = msg.history.map(row => {
      if (!row || ['action','target','result'].some(k => typeof row[k] !== 'string' || row[k].length > 360) ||
          (row.key !== undefined && (typeof row.key !== 'string' || row.key.length > 360))) throw stale();
      if (row.value !== undefined && (typeof row.value !== 'string' || row.value.length > 120)) throw stale();
      const {action,target,result} = row;
      let decision;
      if (row.decision!==undefined) {
        const d=row.decision;
        if (!d || d.engine!=='decisions' || d.model!=='gpt-6-luna' || !validId(d.observationId) ||
            typeof d.targetId!=='string' || !/^[a-zA-Z0-9_-]{0,100}$/u.test(d.targetId) ||
            typeof d.action!=='string' || !/^[a-z_]{1,30}$/u.test(d.action) ||
            typeof d.selected!=='string' || !/^[a-z0-9_]{1,160}$/u.test(d.selected) ||
            ![d.goalProbability,d.progressProbability].every(p=>Number.isFinite(p) && p>=0 && p<=1) ||
            d.requestId!==undefined && (typeof d.requestId!=='string' || !/^[A-Za-z0-9_.:-]{1,128}$/u.test(d.requestId))) throw stale();
        decision={engine:d.engine,model:d.model,observationId:d.observationId,action:d.action,targetId:d.targetId,selected:d.selected,
          goalProbability:d.goalProbability,progressProbability:d.progressProbability,...(d.requestId ? {requestId:d.requestId} : {})};
      }
      return {action,target,result,...(row.key ? {key:row.key} : {}),...(row.value ? {value:row.value} : {}),...(decision ? {decision} : {})};
    });
    const userAnswers = msg.userAnswers===undefined ? [] : YogiAgentModel.checkedAnswers(msg.userAnswers);
    const attachments = msg.attachments === undefined ? [] : YogiAgentModel.checkedAttachments(msg.attachments);
    return {runId:msg.runId, goal:msg.goal.trim(), history, step:msg.step, expectedURL,
      ...(msg.priorKeys?.length ? {priorKeys:[...new Set(msg.priorKeys)]} : {}),
      ...(userAnswers.length ? {userAnswers} : {}),
      ...(msg.stopAfterNavigation===true ? {stopAfterNavigation:true} : {}),
      ...(sender.tab.incognito ? {incognito:true} : {}),
      ...(attachments.length ? {attachments} : {}),
      sourceTab:sender.tab.id, sourceDocument:sender.documentId, sourceURL,
      windowId:sender.tab.windowId, targetTab:null, expires:Date.now()+lifetime};
  }
  async function badge(tabId, pending, origin) {
    if (!Number.isInteger(tabId)) return;
    // Put the site request on the destination itself. Chrome 116–132 can use the toolbar action.
    const request=origin && {tabId,pattern:hostPermission(origin).origins[0]};
    await Promise.allSettled([
      chrome.action.setBadgeText({tabId, text:pending ? '▶' : ''}),
      chrome.action.setTitle({tabId, title:pending ? uiText`요기를 눌러 이 페이지에서 작업 이어가기` : uiText`요기 열기 · 닫기`}),
      request && (pending ? chrome.permissions.addHostAccessRequest?.(request) : chrome.permissions.removeHostAccessRequest?.(request)),
    ]);
  }
  async function report(record,state,error) {
    record.delivery={state,...(error ? {error} : {}),
      ...(state==='permission' && record.grant && record.accessOrigin && record.targetTab!==record.sourceTab
        ? {site:new URL(record.accessOrigin).hostname} : {})};
    if (record.targetTab===record.sourceTab || record.targetTab===null) return;
    // A background source tab can receive messages. Pin by document as well as run so
    // a reused tab or later question never inherits status from a previous handoff.
    await chrome.tabs.sendMessage(record.sourceTab,{type:'agentDelivery',runId:record.runId,
      sourceURL:record.sourceURL,step:record.step,...record.delivery},{documentId:record.sourceDocument}).catch(()=>{});
  }
  async function removeAccessNotice(record) {
    if (record.badged) await badge(record.targetTab,false,record.verifySite?.origin || record.accessOrigin);
    if (record.verifySite) await chrome.alarms.clear(verifyAlarm(record));
    record.badged=false;
    delete record.accessOrigin;
    delete record.verifySite;
  }
  // The document that started a same-tab navigation is gone when the handoff fails, so nobody
  // is left to say why the task ended. The worker records the reason and shows it in the tab.
  function stopReason(state,error) {
    if (state==='page-error') return error?.source==='verification'
      ? uiText`사이트에서 사람 확인을 요청했어요. 화면의 안내에 따라 직접 확인한 뒤 요기에 다시 요청해 주세요.`
      : uiText`이동한 페이지가 오류(${String(error?.code ?? '')})를 표시해 작업을 멈췄어요.`;
    return {
      redirected:uiText`누른 링크가 요청한 주소와 다른 페이지로 연결돼 작업을 멈췄어요. 열린 페이지에서 다시 요청해 주세요.`,
      failed:uiText`이동한 페이지에 작업을 전달하지 못해 멈췄어요. 열린 페이지에서 다시 요청해 주세요.`,
      interrupted:uiText`이동하는 동안 탭이나 페이지가 바뀌어 작업을 멈췄어요. 열린 페이지에서 다시 요청해 주세요.`,
      expired:uiText`페이지가 제때 열리지 않아 작업을 멈췄어요. 열린 페이지에서 다시 요청해 주세요.`,
    }[state] || '';
  }
  async function sourceAlive(record) {
    if ((await storage.get(record.sourceDocument))[record.sourceDocument]!==record.sourceTab) return false;
    let timer;
    const silent=new Promise(resolve=>{ timer=setTimeout(()=>resolve(null),1500); });
    const reply=await Promise.race([silent,
      chrome.tabs.sendMessage(record.sourceTab,{type:'routeProbe'},{documentId:record.sourceDocument}).catch(()=>null)]);
    clearTimeout(timer);
    return !!reply;
  }
  async function announce(record,message) {
    const tab=await chrome.tabs.get(record.targetTab);
    if (tab.windowId!==record.windowId) return;
    await Promise.allSettled([chrome.action.setBadgeText({tabId:tab.id,text:'!'}),chrome.action.setTitle({tabId:tab.id,title:message})]);
    const [frame]=await chrome.scripting.executeScript({target:{tabId:tab.id,frameIds:[0]},func:()=>location.href});
    if (!frame?.documentId || frame.documentId===record.sourceDocument || !webURL(frame.result)) return;
    // Only a fixed notice reaches this document: never the goal, history or page data.
    await chrome.scripting.executeScript({target:{tabId:tab.id,documentIds:[frame.documentId]},files});
    await chrome.tabs.sendMessage(tab.id,{type:'agentStopped',runId:record.runId,message},{documentId:frame.documentId});
  }
  async function settle(record,state,error) {
    const message=stopReason(state,error);
    if (!message || record.incognito) return;
    const crossTab=record.targetTab!=null && record.targetTab!==record.sourceTab;
    // A live source document still owns its run and reports its own result. A document kept in
    // the back/forward cache may never answer, so the probe is bounded.
    if (!crossTab && await sourceAlive(record)) return;
    // Saved markers stay the same in every language; the chat translates them for display.
    if (record.owner) await globalThis.YogiHistory?.settle?.(record.owner,record.runId,'멈춤 · '+message).catch(()=>{});
    if (!crossTab && record.targetTab!=null && state!=='page-error') await announce(record,message).catch(()=>{});
  }
  async function clear(record,reason='interrupted',explain=true) {
    const timer=retryTimers.get(record.runId);
    if (timer!==undefined) { clearTimeout(timer); retryTimers.delete(record.runId); }
    await persist(record,true);
    await YogiNavigation.finish(record);
    await removeAccessNotice(record);
    if (record.timed) await chrome.alarms?.clear?.(handoffAlarm(record));
    if (reason) await report(record,reason);
    if (reason && explain) await settle(record,reason);
  }
  async function usableTab(tab,record) {
    return tab.windowId===record.windowId && !tab.discarded && !tab.frozen &&
      (!!record.grant || tab.active && (await chrome.windows.get(tab.windowId)).focused);
  }
  async function inspectSource(record, link, newTab, keyboardKey, anchorOnly = false, forceNewTab = false) {
    const tab = await chrome.tabs.get(record.sourceTab);
    if (tab.pendingUrl || (tab.url && tab.url!==record.sourceURL) || !await usableTab(tab,record) ||
        (await storage.get(record.sourceDocument))[record.sourceDocument] !== tab.id) throw stale();
    const [frame] = await chrome.scripting.executeScript({target:{tabId:tab.id, documentIds:[record.sourceDocument]},
      func:(href, checkLink, opensNew, key, requireAnchor, forceNew, clickTargetId, background) => {
        if (!background && document.visibilityState !== 'visible') return null;
        if (clickTargetId) return globalThis.YogiPageAgent?.canArmClick?.(clickTargetId) ? location.href : null;
        if (!checkLink) return location.href;
        for (const el of globalThis.YogiElements.controls()) {
          if (requireAnchor && !el.matches('a[href]')) continue;
          if (key ? !el.matches('input,textarea') : !el.matches('a[href],button,input[type=submit]')) continue;
          const nav = key ? globalThis.YogiAgentKeys?.navigationFor(el,key) : globalThis.YogiPageAgent.navigationFor(el);
          if (nav?.url === href && (nav.newTab === opensNew || forceNew && requireAnchor)) {
            if (el.form && (key || el.type==='submit')) {
              const native=globalThis.YogiPageAgent.searchNavigation(el,true);
              if (native && native.url!==href) return {sourceURL:location.href,formURL:native.url};
            }
            return location.href;
          }
        }
        return null;
      }, args:[record.expectedURL, link, newTab, keyboardKey || '', anchorOnly, forceNewTab, record.clickTargetId || '',!!record.grant]});
    if (frame?.documentId !== record.sourceDocument || (frame.result?.sourceURL ?? frame.result) !== record.sourceURL) throw stale();
    return frame.result?.formURL;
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
  function hostPermission(url) {
    const {protocol,hostname}=new URL(url);
    return {origins:[protocol+'//'+hostname+'/*']};
  }
  async function retryRecord(record,verifyAfterRetries=false) {
    if (retryTimers.has(record.runId)) return true;
    const attempt=record.retryCount || 0;
    if (attempt>=retryDelays.length) {
      if (verifyAfterRetries) return waitForSiteVerification(record);
      await clear(record,'failed'); return false;
    }
    if (record.badged) {
      await removeAccessNotice(record);
      await report(record,'retrying');
    }
    record.retryCount=attempt+1;
    await persist(record);
    const timer=setTimeout(()=>{
      retryTimers.delete(record.runId);
      void resume(record.targetTab,false,0,record).catch(()=>{});
    },retryDelays[attempt]);
    retryTimers.set(record.runId,timer);
    return true;
  }
  const deniedPageURL = text => /cannot access contents of (?:the )?url ["']([^"']+)["']/iu.exec(text)?.[1];
  async function waitForSiteVerification(record) {
    if (record.verifySite) return true;
    await stillAuthorized(record);
    // The native chip is filtered by Chrome. It grants nothing until the user
    // chooses it on a matching site. Never ask for a wildcard or reveal a goal
    // to a candidate host. The real top-frame URL is still checked at delivery.
    const candidate=new URL(record.expectedURL);
    const requestedHost=candidate.hostname;
    candidate.hostname=requestedHost.startsWith('www.') ? requestedHost.slice(4) : 'www.'+requestedHost;
    const origin=record.allowWww && candidate.hostname!==requestedHost && matchesDestination(record,candidate.href) &&
      !await chrome.permissions.contains(hostPermission(candidate.origin)) ? candidate.origin : '';
    await removeAccessNotice(record);
    record.verifySite={origin};
    record.badged=true;
    await chrome.alarms.create(verifyAlarm(record),{when:record.expires});
    await report(record,'verify-site');
    await persist(record);
    await badge(record.targetTab,true,origin);
    return true;
  }
  async function injectionFailure(tab,record,error,invoked) {
    const latest=await chrome.tabs.get(tab.id);
    if (latest.pendingUrl || latest.status==='loading') return true;
    if (tab.id!==record.sourceTab && await isReservation(latest,record)) return true;
    const text=String(error?.message || '');
    if (/chrome-error:\/\/|extensions gallery cannot be scripted|cannot access (?:a )?chrome(?:-extension)?:\/\//iu.test(text)) {
      await clear(record,'failed'); return false;
    }
    // tabs.get may hide the URL without site permission. Chrome's own denial can
    // still identify a canonical host; never follow a host supplied by page code.
    const deniedURL=deniedPageURL(text);
    const destination=latest.url || deniedURL || record.expectedURL;
    if (destination==='about:blank' && tab.id!==record.sourceTab) return true;
    const arrival=await navigationArrival(record,tab.id);
    if (arrival.state==='interrupted') { await clear(record,'interrupted'); return false; }
    if (arrival.state!=='committed') return retryRecord(record);
    if ((latest.url || deniedURL) && destination!==arrival.url) return retryRecord(record);
    Object.assign(record,{navigationDocument:arrival.documentId,navigationURL:arrival.url,
      submittedSearch:arrival.formSubmission===true});
    if (record.arrivalDocument && record.arrivalDocument!==arrival.documentId && arrival.redirectedFrom!==record.arrivalDocument) {
      await clear(record,'interrupted'); return false;
    }
    if (record.arrivalURL && destination!==record.arrivalURL && record.arrivalDocument!==arrival.documentId &&
        arrival.redirectedFrom!==record.arrivalDocument) { await clear(record,'redirected'); return false; }
    const detour=!matchesDestination(record,destination) && detourCandidate(record,latest.url || deniedURL);
    if (!matchesDestination(record,destination) && !redirectCandidate(record,destination) && !detour) {
      // Only browser tab metadata or a live frame confirms the final route.
      await clear(record,latest.url && webURL(latest.url) ? 'redirected' : 'failed'); return false;
    }
    if (deniedURL && latest.url && deniedURL!==latest.url) return retryRecord(record);
    const denied=/cannot access contents of (?:the )?(?:url|page)|manifest must request permission|missing host permission|site access/iu.test(text);
    // Always try scripting before permissions.contains: activeTab can grant
    // access to this one tab even when there is no persistent origin permission.
    if (denied && (!record.clickTargetId || detour)) {
      const granted=await chrome.permissions.contains(hostPermission(destination));
      if (granted && !invoked && !latest.url && !deniedURL && !/\b[a-z][a-z\d+.-]*:\/\//iu.test(text) &&
          tab.id!==record.sourceTab && !record.returnDocument)
        return record.verifySite ? true : retryRecord(record,true);
      if (granted && invoked && record.verifySite) { await clear(record,'failed'); return false; }
      if (granted) return retryRecord(record);
      if (invoked) { await clear(record,'failed'); return false; }
      await stillAuthorized(record);
      const origin=new URL(destination).origin;
      // Waiting for permission is not permission for a later visit in the same tab.
      if (latest.url || deniedURL) {
        record.arrivalURL=destination;
        record.arrivalDocument=arrival.documentId;
        await persist(record);
      }
      if (record.verifySite?.origin===origin) return true;
      if (!record.badged || record.accessOrigin!==origin) {
        if (record.badged) await removeAccessNotice(record);
        record.badged=true; record.accessOrigin=origin;
        await report(record,'permission');
        await persist(record);
        await badge(tab.id,true,origin);
      }
      return true;
    }
    return retryRecord(record);
  }
  async function resumeRecord(tab, record, invoked = false, retry = true) {
    if (record.expires <= Date.now()) { await clear(record,'expired'); return false; }
    if (record.targetTab !== tab.id || record.windowId!==tab.windowId) return false;
    if (!await usableTab(tab,record)) { await clear(record); return false; }
    // A provisional URL can still change before Chrome commits the final document.
    if (tab.status!=='complete' || tab.pendingUrl) return true;
    const url=tab.url;
    if (tab.id!==record.sourceTab && (url==='about:blank' || url===reservationURL(record))) return true;
    let frame;
    try {
      [frame] = await chrome.scripting.executeScript({target:{tabId:tab.id, frameIds:[0]},
        func:background => background || document.visibilityState === 'visible' ? location.href : null,args:[!!record.grant]});
    } catch (error) {
      return injectionFailure(tab,record,error,invoked);
    }
    // Without the tabs permission, the first observable final URL may come from
    // this granted top frame. A missing or hidden frame is never redirect evidence.
    if (tab.id!==record.sourceTab && (frame?.result==='about:blank' || frame?.result===reservationURL(record))) return true;
    if (!frame?.documentId) return retryRecord(record);
    if (!record.returnDocument && frame.documentId===record.sourceDocument) {
      if (frame.result!==record.sourceURL) await clear(record,'interrupted',false);
      return false;
    }
    const arrival=await navigationArrival(record,tab.id);
    if (arrival.state==='interrupted') { await clear(record,'interrupted'); return false; }
    if (arrival.state!=='committed' || arrival.documentId!==frame.documentId) return retryRecord(record);
    if (arrival.url!==frame.result && !sameOrigin(arrival.url,frame.result)) { await clear(record,'interrupted'); return false; }
    Object.assign(record,{navigationDocument:arrival.documentId,navigationURL:frame.result,
      submittedSearch:arrival.formSubmission===true && arrival.url===frame.result});
    // Only an explicit browser-attributed client redirect may replace a committed destination.
    if (!record.deliveryDocument && arrival.redirectedFrom &&
        [record.landedDocument,record.arrivalDocument,record.detourDocument].includes(arrival.redirectedFrom)) {
      for (const k of ['landedDocument','landedURL','arrivalDocument','arrivalURL','detourDocument','detourURL','rewrittenURL']) delete record[k];
    }
    if (record.arrivalDocument && record.arrivalDocument!==frame.documentId ||
        record.detourDocument && frame.documentId!==record.detourDocument) { await clear(record,'interrupted'); return false; }
    if (record.arrivalURL && frame.result!==record.arrivalURL) {
      if (!sameOrigin(record.arrivalURL,frame.result)) { await clear(record,'redirected'); return false; }
      await adoptRewrite(record,frame.result);
      record.arrivalURL=frame.result;
    }
    if (record.deliveryDocument && frame.documentId!==record.deliveryDocument) { await clear(record,'interrupted'); return false; }
    if (record.landedDocument===frame.documentId && frame.result!==record.landedURL) {
      // The document that already passed the destination check rewrote its own address
      // (history.replaceState). Follow it on the same origin; the public-route check below
      // still runs before anything is delivered.
      if (!sameOrigin(frame.result,record.landedURL)) { await clear(record,record.deliveryDocument ? 'interrupted' : 'redirected'); return false; }
      await adoptRewrite(record,frame.result);
    }
    if (frame.documentId!==record.sourceDocument && webURL(frame.result) && !matchesDestination(record,frame.result) &&
        redirectCandidate(record,frame.result)) {
      // Evidence from the committed document itself: this load was a navigation that passed
      // through an HTTP redirect. A script-driven route change or a direct load has none.
      const [proof]=await chrome.scripting.executeScript({target:{tabId:tab.id,documentIds:[frame.documentId]},func:()=>{
        const entry=globalThis.performance?.getEntriesByType?.('navigation')?.[0];
        return entry?.type==='navigate' && entry.redirectCount>0 && entry.name===location.href ? location.href : null;
      }}).catch(()=>[]);
      if (proof?.documentId===frame.documentId && proof.result===frame.result) {
        record.redirectURL=frame.result;
        await persist(record);
      }
    }
    if (frame?.documentId && webURL(frame.result) && !matchesDestination(record,frame.result)) {
      if (frame.documentId===record.sourceDocument || !detourCandidate(record,frame.result)) { await clear(record,'redirected'); return false; }
      // Pinned to the document that committed there. Nothing has been delivered yet.
      Object.assign(record,{detourURL:frame.result,detourDocument:frame.documentId});
      await persist(record);
    }
    // A late complete event for the old document can arrive between arming and the click.
    if (!invoked && frame?.documentId===record.sourceDocument && frame.result===record.sourceURL) return false;
    // An SPA has the same document and its live runner verifies the URL change.
    if (!matchesDestination(record,frame.result) ||
        frame.documentId===record.sourceDocument || record.returnDocument && frame.documentId!==record.returnDocument) {
      await clear(record); return false;
    }
    const target = {tabId:tab.id, documentIds:[frame.documentId]};
    await stillAuthorized(record);
    if (record.landedDocument!==frame.documentId) {
      // Remember which document passed the destination check, so a later address change in
      // that same document is not mistaken for a navigation somewhere else.
      Object.assign(record,{landedDocument:frame.documentId,landedURL:frame.result});
      delete record.rewrittenURL;
      await persist(record);
    }
    try {
      await chrome.scripting.executeScript({target, files});
      if (record.clickTargetId || frame.result===record.rewrittenURL || frame.result===record.detourURL || frame.result!==record.expectedURL &&
          (record.sameOriginClickRoute || new URL(frame.result).origin===new URL(record.expectedURL).origin)) {
        // A script-driven click or an HTTP redirect can reveal its URL only after commit.
        // Check the actual page before delivering the goal, history or reference data.
        const submitted=arrival.formSubmission && arrival.url===frame.result;
        const [landing]=await chrome.scripting.executeScript({target,
          func:(submittedURL,searchURL)=>globalThis.YogiPageAgent.publicNavigationURL(location.href,
            location.href===submittedURL ? searchURL : '') || null,
          args:[submitted ? frame.result : '',submitted ? record.expectedURL : '']});
        if (landing?.documentId!==frame.documentId || !landing.result ||
            landing.result!==frame.result && !sameOrigin(landing.result,frame.result)) { await clear(record,'redirected'); return false; }
        // Same document, new public address on its own origin: the page rewrote it meanwhile.
        if (landing.result!==frame.result) { frame.result=landing.result; await adoptRewrite(record,landing.result); }
      }
      await YogiTabs.verifyPanel(tab.id, frame.documentId);
    } catch (error) {
      // Both injection and the panel handshake address a document Chrome may replace.
      // No task has been delivered; reacquire the current top frame once.
      if (retry && /frame|document|navigat/iu.test(error.message || '')) {
        await stillAuthorized(record);
        return resumeRecord(await chrome.tabs.get(tab.id),record,invoked,false);
      }
      return injectionFailure(tab,record,error,invoked);
    }
    const live = await chrome.tabs.get(tab.id);
    if (!await usableTab(live,record)) { await clear(record); return false; }
    if (live.pendingUrl || live.status==='loading') return true;
    if (live.url && live.url!==frame.result) {
      if (retry) return resumeRecord(live,record,invoked,false);
      // The address is still settling on a permitted route: look again shortly instead of giving up.
      if (matchesDestination(record,live.url) || record.landedDocument===frame.documentId && sameOrigin(live.url,frame.result) ||
          detourCandidate(record,live.url)) return retryRecord(record);
      await clear(record,webURL(live.url) ? 'redirected' : 'interrupted'); return false;
    }
    if (record.grant && tab.id!==record.sourceTab &&
        !await originalTab({tabId:record.sourceTab,documentId:record.sourceDocument,url:record.sourceURL},record.windowId)) {
      await clear(record); return false;
    }
    // Pin the receiver before transferring ownership. Its acknowledgement is idempotent.
    if (canceledAccess.has(record)) throw stale();
    if (!record.deliveryDocument) {
      record.deliveryDocument=frame.documentId;
      record.deliveryURL=frame.result;
      await persist(record);
    }
    await stillAuthorized(record);
    await globalThis.YogiI18n?.connectStorage?.();
    const hostname = new URL(frame.result).hostname;
    const detoured = frame.documentId===record.detourDocument;
    // The planner reads this on the page that opened and decides whether it is the right one.
    const arrivalEvidence=detoured
      ? uiText`예상한 주소와 다른 페이지가 열렸어요. 이 화면이 작업에 맞으면 그대로 이어가고, 아니면 맞는 페이지를 찾아 이동하세요. 같은 이동을 반복하지 마세요.`
      : uiText`목적지 주소와 문서를 확인했어요.`;
    const history=record.history.slice();
    const source=history.at(-1);
    if (source?.decision) history[history.length-1]={...source,result:[source.result,hostname,arrivalEvidence].join(' · ').slice(-360)};
    history.push({action:'open',target:hostname,result:arrivalEvidence});
    if (history.length>32) history.shift();
    // Keep a single way back to the original document. A verified navigation
    // inside the reference tab transfers the ticket to its replacement document.
    const original=record.original || (tab.id!==record.sourceTab
      ? {tabId:record.sourceTab,documentId:record.sourceDocument,url:record.sourceURL} : null);
    const canReturn=original && original.tabId!==tab.id;
    const back=returnKey(record.windowId,record.grant ? record.runId : undefined);
    await storage.remove(back);
    await stillAuthorized(record);
    let recovery;
    if (detoured && record.grant) {
      const [known]=await chrome.scripting.executeScript({target,
        func:url=>globalThis.YogiPageAgent.publicNavigationURL(url),args:[record.clickTargetId ? '' : record.expectedURL]});
      const tried=record.grant.recoveryTried || [];
      const expectedURL=known?.documentId===frame.documentId && known.result!==frame.result && !tried.includes(known.result) ? known.result : '';
      const home=YogiDestinations.searchHomepage((await chrome.storage.local.get('searchHome')).searchHome);
      const searchHome=home && new URL(frame.result).origin!==new URL(home).origin && !tried.includes(home) ? home : '';
      if (expectedURL || searchHome) recovery={step:record.step,expectedURL,searchHome};
    }
    const destination = {tabId:tab.id, documentId:frame.documentId, windowId:tab.windowId,navigationRecovery:recovery || null};
    if (record.grant && !await deliveredGrant(record) && !await YogiRunGrants.transfer(record.grant,destination)) throw stale();
    let reply;
    try {
      for (let attempt=0; attempt<2; attempt++) {
        await stillAuthorized(record,false);
        reply = await chrome.tabs.sendMessage(tab.id, {type:'agentResume',runId:record.runId,goal:record.goal,
          language:globalThis.YogiI18n?.preference || 'ko',
          history,step:record.step,...(record.priorKeys ? {priorKeys:record.priorKeys} : {}),expectedURL:frame.result,expectedModelRevision:record.modelRevision,approvalRevision:record.approvalRevision,
          ...(record.userAnswers?.length ? {userAnswers:record.userAnswers} : {}),
          ...(record.stopAfterNavigation ? {stopAfterNavigation:true} : {}),
          ...(record.attachments ? {attachments:record.attachments} : {}),
          ...(record.grant ? {backgroundAuthorized:true} : {}),
          ...(recovery ? {navigationRecovery:recovery} : {}),
          ...(record.returnDocument===frame.documentId && record.evidence?.length
            ? {reference:{source:new URL(record.sourceURL).hostname,evidence:record.evidence}} : {}),
          ...(canReturn ? {returnTab:{name:uiText`원래 탭 · ${new URL(original.url).hostname.slice(0,80)}`}} : {})}, {documentId:frame.documentId});
        if (reply?.ok===true || reply?.pageError) break;
        // The receiver refuses an address it is no longer at. If this same document moved to
        // another public address on its origin after the checks above, offer that address once.
        const [now]=await chrome.scripting.executeScript({target,
          func:()=>globalThis.YogiPageAgent.publicNavigationURL(location.href) ? location.href : null}).catch(()=>[]);
        if (now?.documentId!==frame.documentId || !now.result || now.result===frame.result || !sameOrigin(now.result,frame.result)) break;
        frame.result=now.result;
        await adoptRewrite(record,now.result);
      }
    } finally {
      if (record.grant && reply?.ok!==true)
        await YogiRunGrants.end({tab:{id:tab.id,windowId:tab.windowId},documentId:frame.documentId},record.runId);
    }
    if (reply?.ok===true && canReturn) {
      await stillAuthorized(record,false);
      await storage.set({[back]:{original,runId:record.runId,goal:record.goal,step:record.step,
        ownerTab:tab.id,ownerDocument:frame.documentId,modelRevision:record.modelRevision,
        approvalRevision:record.approvalRevision,expires:Date.now()+returnLifetime}});
    }
    await clear(record,null);
    const error=reply?.pageError;
    if (error?.source==='verification') {
      await report(record,'page-error',{source:'verification'});
      await settle(record,'page-error',{source:'verification'});
      return true;
    }
    if (Number.isInteger(error?.code) && error.code>=400 && error.code<=599 && ['response','page'].includes(error.source)) {
      await report(record,'page-error',{code:error.code,source:error.source});
      await settle(record,'page-error',{code:error.code,source:error.source});
      return true;
    }
    await report(record,reply?.ok===true ? (reply.waitingForUser===true ? 'manual-verification' : 'received') : 'failed');
    if (reply?.ok!==true) await settle(record,'failed');
    return reply?.ok === true;
  }
  // This empty extension document remains identifiable even when Chrome hides
  // Tab.url. A site-created placeholder or a repurposed tab never qualifies.
  const reservationURL = record => chrome.runtime.getURL('reserved-tab.html')+'?run='+record.runId+'&step='+record.step;
  async function isReservation(tab,record) {
    if (tab.pendingUrl || tab.status!=='complete') return false;
    const url=reservationURL(record);
    if (tab.url) return tab.url===url;
    const contexts=await chrome.runtime.getContexts({contextTypes:['TAB'],tabIds:[tab.id],
      windowIds:[record.windowId],frameIds:[0],documentUrls:[url]});
    return contexts.length===1;
  }
  async function restoreReservation(tab,record) {
    const reservation=record.reservation;
    if (tab.windowId!==record.windowId || tab.discarded || tab.frozen || record.expires<=Date.now()) throw stale();
    if (tab.pendingUrl || tab.status!=='complete') return true;
    if (!await isReservation(tab,record)) return false;
    await inspectSource(record,reservation.follow,reservation.follow,'',reservation.follow,reservation.forceNew);
    await stillAuthorized(record);
    const live=await chrome.tabs.get(tab.id);
    if (live.windowId!==record.windowId || live.discarded || live.frozen) throw stale();
    if (!await isReservation(live,record)) return true;
    const source=await chrome.tabs.get(record.sourceTab);
    if (source.windowId!==record.windowId || source.pendingUrl || source.url && source.url!==record.sourceURL ||
        !source.active && !record.grant) throw stale();
    await YogiNavigation.begin(record,{kind:'open',placeholderURL:reservationURL(record)});
    await chrome.tabs.update(tab.id,{url:record.expectedURL,...(source.active ? {active:true} : {})});
    delete record.reservation;
    await persist(record);
    return true;
  }
  // A site's click handler may override the link target and call window.open.
  // Bind that child only during this click, using Chrome's opener, window and
  // pre-click tab IDs. Never carry a goal simply because a new tab is active.
  async function claimChild(record, tab) {
    if (!record.beforeClick || record.claimUntil <= Date.now() || record.windowId !== tab.windowId ||
        record.beforeClick.includes(tab.id) || tab.discarded || tab.frozen || !await YogiNavigation.child(record,tab.id)) return false;
    if (tab.url==='about:blank' && !tab.pendingUrl && !tab.active) return false;
    if (!tab.active && !record.grant) await inspectSource(record,false);
    const live = await chrome.tabs.get(tab.id);
    if (live.windowId!==record.windowId || live.discarded || live.frozen) return false;
    await stillAuthorized(record);
    record.targetTab = tab.id;
    delete record.beforeClick;
    await persist(record);
    await report(record,'loading');
    if (!tab.active) {
      await stillAuthorized(record);
      const [selected]=await chrome.tabs.query({windowId:record.windowId,active:true});
      const currentActivation=lastActivation.get(record.windowId);
      // A hidden blank child can take time to reveal the clicked URL. Respect a
      // newer selection while still delivering an automatic task to its own child.
      if (selected?.id!==tab.id) {
        const userSwitched=currentActivation!==undefined && record.activationAtClick!==undefined && currentActivation!==record.activationAtClick;
        if (selected?.id===record.sourceTab && !userSwitched)
          await chrome.tabs.update(tab.id,{active:true});
        else if (!record.grant) throw stale();
      }
    }
    return true;
  }
  async function resume(tabId, invoked = false, loadingAt = 0, expected) {
    return serial(async () => {
      const tab = await chrome.tabs.get(tabId);
      const pending = await records(tab.windowId);
      let record = pending.find(r=>r.targetTab===tabId);
      if (!record) for (const candidate of pending) {
        if (candidate.beforeClick && !candidate.beforeClick.includes(tabId) && await YogiNavigation.child(candidate,tabId)) {
          record=candidate; break;
        }
      }
      if (!record) return false;
      if (expected && (record.runId!==expected.runId || record.step!==expected.step || record.expectedURL!==expected.expectedURL ||
          record.sourceDocument!==expected.sourceDocument || record.targetTab!==expected.targetTab)) return false;
      if (!sameSettings(record,await revisions())) { await clear(record); return false; }
      try { return await watch(record, async () => {
        if (record.targetTab === tab.id) {
          if (record.reservation && await restoreReservation(tab,record)) return true;
          // The navigation receipt, not a reusable tab-loading latch, owns this arrival.
          if (record.beforeClick && record.sourceTab === tab.id && !tab.active && !record.grant) return false;
          return resumeRecord(tab,record,invoked);
        }
        if (!await claimChild(record,tab)) return false;
        return resumeRecord(await chrome.tabs.get(tab.id),record,invoked);
      }); }
      catch (error) {
        if (canceledAccess.has(record)) return false; // The queued stop owns cleanup and its notice.
        await clear(record,'failed');
        throw error;
      }
    });
  }
  async function disarm(sender, runId) {
    const record = (await records(sender.tab.windowId)).find(r=>(runId===undefined || r.runId===runId) &&
      (r.sourceTab===sender.tab.id && r.sourceDocument===sender.documentId || r.targetTab===sender.tab.id));
    if (!record) return {};
    if (record.sourceTab === sender.tab.id && record.sourceDocument === sender.documentId) await clear(record,'interrupted',false);
    else if (record.targetTab === sender.tab.id && sender.frameId === 0 && sender.url === record.expectedURL) {
      const current = await chrome.tabs.get(sender.tab.id);
      if (await usableTab(current,record) && (!current.url || current.url === sender.url) &&
          (await storage.get(sender.documentId))[sender.documentId] === current.id) await clear(record,'interrupted',false);
    }
    return {};
  }
  async function start(msg, record, ticket) {
    const explicit = msg.type === 'agentOpen', following = msg.type === 'agentFollow';
    const returning = msg.type==='agentReturn';
    const opening = explicit || following || returning, newTab = msg.newTab === true;
    if (record.step>YogiTaskLimits.windowSize) {
      const {accountBinding}=await chrome.storage.local.get('accountBinding');
      if (!YogiTaskLimits.extended(accountBinding?.state) || !(Date.parse(accountBinding.proEndsAt)>Date.now())) throw stale();
    }
    if (record.attachments) {
      record.fileSession = await YogiAccount.accountKey();
      if (!record.fileSession) throw stale();
    }
    Object.assign(record,await revisions());
    const grant = await sourceGrant(record);
    if (msg.requiresRunGrant && !grant) throw stale();
    if (grant) record.grant=grant;
    // The account that owns this run's saved conversation, for a stop reason the page can no longer save.
    const owner=grant?.owner || (await chrome.storage.local.get('accountBinding')).accountBinding?.owner;
    if (typeof owner==='string' && owner) record.owner=owner;
    if (msg.allowRedirect!==undefined) {
      // Only an ordinary link click in this tab may follow its own HTTP redirect.
      if (msg.allowRedirect!==true || opening || newTab || msg.keyboardKey!=null || msg.clickTargetId!==undefined) throw stale();
      record.allowRedirect=true;
    }
    if ((msg.approvalRevision !== undefined && msg.approvalRevision !== record.approvalRevision) ||
        (msg.expectedModelRevision !== undefined && msg.expectedModelRevision !== record.modelRevision)) throw stale();
    if (ticket && sameSettings(ticket,record) && ticket.goal===record.goal && msg.step>ticket.step)
      record.original=ticket.original;
    if (returning && !record.original) return {opened:false,staleReturn:true};
    const recovery=explicit && msg.recovery===true && grant?.navigationRecovery;
    if (msg.recovery!==undefined && (!recovery || msg.step<=recovery.step ||
        ![recovery.expectedURL,recovery.searchHome].includes(record.expectedURL))) throw stale();
    const search = explicit && msg.searchHome === true &&
      (recovery ? record.expectedURL===recovery.searchHome : !YogiDestinations.explicitURLs(record.goal).length &&
        record.expectedURL === YogiDestinations.searchHomepage((await chrome.storage.local.get('searchHome')).searchHome));
    if (explicit && !recovery && !search && !YogiDestinations.explicitURLs(record.goal).includes(record.expectedURL))
      throw Error(uiText`열 웹 주소를 질문에 직접 적어 주세요.`);
    if (following && !newTab) throw stale();
    if (msg.openInNewTab && !following || msg.searchHome && !search) throw stale();
    if (msg.keyboardKey != null && (opening || msg.keyboardKey !== 'Enter')) throw stale();
    if (msg.sameOriginClick!==undefined || msg.clickTargetId!==undefined) {
      if (opening || msg.sameOriginClick!==true || !validId(msg.clickTargetId) || newTab ||
          msg.keyboardKey!=null || msg.allowPageTab!==false || record.expectedURL!==record.sourceURL) throw stale();
      record.clickTargetId=msg.clickTargetId;
    }
    const verifySource = () => inspectSource(record,!explicit && !returning,newTab,msg.keyboardKey,following,msg.openInNewTab === true);
    const formURL=await verifySource();
    for (const old of await records(record.windowId)) {
      if (old.runId===record.runId || old.sourceTab===record.sourceTab || !old.grant && !record.grant || old.expires<=Date.now())
        await clear(old,'interrupted',old.runId!==record.runId);
    }
    await stillAuthorized(record);
    if (!opening) {
      if (msg.allowPageTab!==false) {
        const tabs=await chrome.tabs.query({windowId:record.windowId});
        record.beforeClick = tabs.map(tab => tab.id);
        record.activationAtClick = lastActivation.get(record.windowId) || 0;
        record.claimUntil = newTab ? record.expires : Date.now() + 5000;
      }
      record.targetTab = newTab ? null : record.sourceTab;
      if (!newTab) {
        record.clickStartUntil=Date.now()+clickStartWindow;
        record.sameOriginClickRoute=new URL(record.expectedURL).origin===new URL(record.sourceURL).origin;
        // A page that never finishes loading produces no further tab event. Expire it visibly.
        record.timed=true;
        await chrome.alarms?.create?.(handoffAlarm(record),{when:record.expires+1000});
      }
      await persist(record);
      await YogiNavigation.begin(record,{kind:'click',formURL});
      return {armed:true};
    }
    if (!returning && !(explicit && msg.freshTab===true) && record.expectedURL === record.sourceURL)
      throw Error(uiText`이미 이 주소에 있어요. 현재 화면에서 이어가 주세요.`);
    // A granted automatic task gets its own tab. A manually selected tab may
    // already have the same URL and can contain unrelated work.
    const tabs = explicit && !record.grant && msg.freshTab!==true ? await chrome.tabs.query({windowId:record.windowId}) : [];
    const existing = returning ? await originalTab(record.original,record.windowId) :
      tabs.find(t => t.id !== record.sourceTab && !t.pendingUrl && !t.discarded && !t.frozen && t.url === record.expectedURL);
    if (returning) {
      if (!existing) { await storage.remove(returnKey(record.windowId,record.grant ? record.runId : undefined)); return {opened:false,staleReturn:true}; }
      record.returnDocument=record.original.documentId;
    }
    await verifySource();
    await stillAuthorized(record);
    if (recovery) {
      const consumed=await YogiRunGrants.consumeNavigationRecovery(record.grant,record.expectedURL,record.step);
      if (!consumed) throw stale();
      record.grant=consumed;
    }
    const createOptions = {windowId:record.windowId, url:reservationURL(record), active:false};
    if (explicit && !search) createOptions.openerTabId = record.sourceTab;
    const target = existing || await chrome.tabs.create(createOptions);
    record.targetTab = target.id;
    record.allowWww=explicit && !existing;
    if (!existing) record.reservation={follow:following,forceNew:msg.openInNewTab===true};
    else if (!returning) {
      const [frame]=await chrome.scripting.executeScript({target:{tabId:target.id,frameIds:[0]},func:()=>location.href});
      if (!frame?.documentId || frame.result!==record.expectedURL) throw stale();
      record.reuseDocument=frame.documentId;
    }
    await persist(record);
    if (!existing) await YogiNavigation.begin(record,{kind:'open',placeholderURL:reservationURL(record)});
    try {
      await verifySource();
      await stillAuthorized(record);
      if (returning) {
        if (!await originalTab(record.original,record.windowId)) throw stale();
      } else if (existing) {
        const live = await chrome.tabs.get(target.id);
        if (live.windowId !== record.windowId || live.pendingUrl || live.url !== record.expectedURL || live.frozen || live.discarded) throw stale();
      }
      // Follow the task only while the user is watching its source tab.
      const reveal = (await chrome.tabs.get(record.sourceTab)).active;
      if (!reveal && !record.grant) throw stale();
      if (!existing) {
        await chrome.tabs.update(target.id,{url:record.expectedURL,...(reveal ? {active:true} : {})});
        delete record.reservation;
        await persist(record);
      }
      else if (reveal)
        await chrome.tabs.update(target.id,{active:true});
      const after = await chrome.tabs.get(target.id);
      if (!await usableTab(after,record)) throw stale();
      // The destination's loading/complete notification normally resumes it.
      // An already-open page may not produce either event when activated.
      if (after.status==='complete' && !after.pendingUrl) await resumeRecord(after,record);
      const pending = (await records(record.windowId)).find(r=>r.runId===record.runId);
      return {opened:true, awaitingAccess:!!pending?.badged, pending:!!pending,
        delivery:record.delivery || {state:pending?.badged ? 'permission' : 'loading'}};
    } catch (error) {
      await clear(record);
      if (!existing) {
        const created = await chrome.tabs.get(target.id).catch(() => null);
        if (created && !created.active && created.url === createOptions.url && !created.pendingUrl)
          await chrome.tabs.remove(target.id).catch(() => {});
      }
      throw error;
    }
  }
  function cancel(sender, runId, closeRun=false) {
    if (working && working.sourceTab === sender.tab.id && working.sourceDocument === sender.documentId &&
        (runId === undefined || working.runId === runId)) interrupted.add(working);
    return serial(async () => {
      const back=closeRun && await returnTicket(sender,runId);
      if (back) await storage.remove(back.key);
      return disarm(sender,runId);
    });
  }
  function waitingForAccess(r,sender,runId,step) {
    return r.grant && r.badged && r.accessOrigin && r.runId===runId && r.step===step &&
      r.windowId===sender.tab.windowId && sender.frameId===0 && r.sourceDocument===sender.documentId &&
      r.sourceTab===sender.tab.id && r.targetTab!==r.sourceTab && new URL(sender.url).origin===new URL(r.sourceURL).origin;
  }
  async function pendingAccess(sender,runId,step) {
    return serial(async()=>{
      const r=(await records(sender.tab.windowId)).find(record=>waitingForAccess(record,sender,runId,step));
      if (!r || r.expires<=Date.now()) throw stale();
      const target=await chrome.tabs.get(r.targetTab).catch(()=>null);
      if (!target || !await usableTab(target,r) || target.status!=='complete' || target.pendingUrl ||
          target.url && (r.arrivalURL && target.url!==r.arrivalURL ||
            !matchesDestination(r,target.url) && !detourCandidate(r,target.url) || new URL(target.url).origin!==r.accessOrigin)) throw stale();
      if (!await originalTab({tabId:r.sourceTab,documentId:r.sourceDocument,url:r.sourceURL},r.windowId)) throw stale();
      await stillAuthorized(r);
      return {permission:hostPermission(r.accessOrigin), targetTab:r.targetTab};
    });
  }
  function cancelAccess({source,runId,step,targetTab,permission}) {
    const matches = r => !r.deliveryDocument && waitingForAccess(r,source,runId,step) && r.targetTab===targetTab &&
      hostPermission(r.accessOrigin).origins[0]===permission.origins[0];
    if (working && matches(working)) {
      interrupted.add(working);
      canceledAccess.add(working);
    }
    return serial(async()=>{
      const record=(await records(source.tab.windowId)).find(matches);
      if (!record) return false;
      await YogiRunGrants.end(source,runId);
      const back=await returnTicket(source,runId);
      if (back) await storage.remove(back.key);
      await clear(record,'stopped');
      return true;
    });
  }
  async function retryAccess(permission) {
    if (!permission?.origins?.length) return;
    // A site can be granted while the failed probe is still persisting its checkpoint.
    const waiting=await serial(async()=>navigationRecords(await storage.get(null)).filter(r=>r.badged && r.targetTab!=null));
    for (const r of waiting) {
      const origin=r.verifySite ? r.verifySite.origin : r.accessOrigin || r.expectedURL;
      if (origin && await chrome.permissions.contains(hostPermission(origin)))
        await resume(r.targetTab,false,0,r).catch(()=>{});
    }
  }
  function handle(msg,sender) {
    if (msg.type==='agentHandoffStatus') return serial(async()=>{
      const record=(await records(sender.tab.windowId)).find(r=>r.runId===msg.runId && r.step===msg.step);
      if (!record?.grant || record.expires<=Date.now() || record.sourceTab!==sender.tab.id ||
          sender.frameId!==0 || record.sourceDocument!==sender.documentId || record.sourceURL!==msg.sourceURL ||
          record.goal!==msg.goal || (msg.expectedURL && record.expectedURL!==msg.expectedURL) ||
          record.targetTab==null || record.targetTab===record.sourceTab) return {opened:false};
      await stillAuthorized(record);
      return {opened:true,delivery:record.delivery || {state:'loading'}};
    });
    if (msg.type === 'agentDisarm') return cancel(sender,msg.runId,msg.closeRun===true);
    if (msg.type === 'agentNavigationPending') return serial(async () => {
      const r=(await records(sender.tab.windowId)).find(r=>r.runId===msg.runId);
      if (!r || !validId(msg.runId) || r.runId!==msg.runId || r.expires<=Date.now() || sender.frameId!==0 ||
          r.sourceDocument!==sender.documentId || r.sourceTab!==sender.tab.id || r.targetTab!==r.sourceTab ||
          !sameSettings(r,await revisions())) return {pending:false};
      const tab=await chrome.tabs.get(r.sourceTab);
      if (!await usableTab(tab,r)) return {pending:false};
      await stillAuthorized(r);
      const arrival=await navigationArrival(r,tab.id);
      return {pending:arrival.state==='pending' && arrival.started===true ||
        arrival.state==='committed' && arrival.documentId!==r.sourceDocument};
    });
    if (!['agentOpen','agentArm','agentFollow','agentReturn'].includes(msg.type)) throw stale();
    return serial(async () => {
      const ticket=(await returnTicket(sender,msg.runId))?.ticket;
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
    if (working && (working.sourceTab===tabId || working.targetTab===tabId)) interrupted.add(working);
    void serial(async () => {
      const state = await storage.get(null);
      for (const r of navigationRecords(state)) if (r.sourceTab===tabId || r.targetTab===tabId) await clear(r);
      for (const [k,r] of Object.entries(state)) {
        if (k.startsWith(returnPrefix) && (r.ownerTab===tabId || r.original.tabId===tabId)) await storage.remove(k);
      }
    }).catch(() => {});
  }
  YogiNavigation.onReady(tabId=>{ void resume(tabId).catch(()=>{}); });
  chrome.tabs.onUpdated.addListener((id,change) => {
    if (change.discarded || change.frozen) { expireOnTab(id); return; }
    if (change.status === 'loading' || change.status === 'complete' || change.url)
      void resume(id,false,change.status==='loading' ? Date.now() : 0).catch(() => {});
  });
  chrome.tabs.onCreated.addListener(tab => { void resume(tab.id).catch(() => {}); });
  chrome.tabs.onActivated.addListener(({tabId,windowId}) => {
    lastActivation.set(windowId,Math.max(Date.now(),(lastActivation.get(windowId) || 0)+1));
    if (working && !working.grant && working.windowId === windowId && working.targetTab !== null && working.targetTab !== tabId &&
        !(working.beforeClick && !working.beforeClick.includes(tabId) && Date.now()<working.claimUntil))
      interrupted.add(working);
    void serial(async () => {
      const pending = (await records(windowId)).filter(r=>r.targetTab!==tabId);
      if (!pending.length) return;
      const tab = await chrome.tabs.get(tabId);
      const state=await revisions();
      for (const r of pending) {
        if (r.expires<=Date.now() || !sameSettings(r,state)) { await clear(r); continue; }
        await watch(r,async () => {
          if (await claimChild(r,tab)) await resumeRecord(await chrome.tabs.get(tabId),r);
          else if (!r.grant) await clear(r);
        });
      }
    }).catch(() => {});
  });
  chrome.windows.onFocusChanged.addListener(id => {
    if (working && !working.grant && working.windowId !== id) interrupted.add(working);
    void serial(async () => {
      for (const [k,r] of Object.entries(await storage.get(null))) if (k.startsWith(prefix) && !r.grant && r.windowId !== id) await clear(r);
    }).catch(() => {});
  });
  chrome.windows.onRemoved?.addListener(windowId=>lastActivation.delete(windowId));
  chrome.permissions?.onAdded?.addListener(permission=>{ void retryAccess(permission).catch(()=>{}); });
  chrome.storage.onChanged.addListener((changes,area) => {
    if (area !== 'local' || !(changes.approvalMode || changes.approvalRevision || changes.modelRevision || changes.provider || changes.profiles)) return;
    // An older settings writer may change a value without incrementing a revision.
    const unversioned = (changes.approvalMode && !changes.approvalRevision) || ((changes.provider || changes.profiles) && !changes.modelRevision);
    if (working && (unversioned ||
        (changes.approvalRevision && working.approvalRevision !== changes.approvalRevision.newValue) ||
        (changes.modelRevision && working.modelRevision !== changes.modelRevision.newValue))) interrupted.add(working);
    void serial(async () => {
      const state = await revisions();
      for (const r of navigationRecords(await storage.get(null))) {
        if (unversioned || !sameSettings(r,state)) await clear(r);
      }
    }).catch(() => {});
  });
  chrome.tabs.onRemoved.addListener(expireOnTab);
  chrome.tabs.onDetached.addListener(expireOnTab);
  chrome.tabs.onReplaced.addListener((_added,removed) => expireOnTab(removed));
  chrome.alarms?.onAlarm.addListener(alarm=>{
    const waitingForSite=alarm.name.startsWith(verifyAlarmPrefix);
    if (!waitingForSite && !alarm.name.startsWith(handoffAlarmPrefix)) return;
    void serial(async()=>{
      const records=navigationRecords(await storage.get(null));
      const record=records.find(r=>waitingForSite ? r.verifySite && verifyAlarm(r)===alarm.name : r.timed && handoffAlarm(r)===alarm.name);
      if (record && record.expires<=Date.now()) await clear(record,'expired');
    }).catch(()=>{});
  });
  async function recover(record) {
    if (!record.grant && !record.retryCount && !record.deliveryDocument && !record.reservation && !record.verifySite) return;
    if (record.badged && !record.verifySite && (!record.accessOrigin || !await chrome.permissions.contains(hostPermission(record.accessOrigin)))) return;
    if (record.targetTab!=null) await resume(record.targetTab,false,0,record);
    // Chrome may already have committed a child while the worker was down.
    if (record.beforeClick && Date.now() < record.claimUntil) {
      const children = (await chrome.tabs.query({windowId:record.windowId})).filter(tab =>
        tab.openerTabId === record.sourceTab && !record.beforeClick.includes(tab.id));
      if (children.length===1) await resume(children[0].id,false,0,record);
    }
  }
  void storage.get(null).then(state=>Promise.allSettled(navigationRecords(state).map(recover))).catch(()=>{});
  return {handle, resume, checkpoint, pendingAccess, cancelAccess, retryAccess, finished:(sender,runId)=>serial(async()=>{
    const back=await returnTicket(sender,runId);
    if (back) await storage.remove(back.key);
  }),closed:sender => cancel(sender,undefined,true)};
})();
