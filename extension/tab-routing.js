// Navigation tickets and resumable handoffs live in this
// browser session so a service-worker suspension does not break a web handoff.
globalThis.YogiTabs = (() => {
  const uiText = globalThis.YogiI18n?.message || String.raw;
  const memberKey = (id) => 'route-member:' + id;
  const ticketKey = (id) => 'route-ticket:' + id;
  const previousKey = (id) => 'route-previous:' + id;
  const pendingKey = (id) => 'route-arrival:' + id;
  const failureKey = (id) => 'start-failure:' + id;
  const starting = new Set();
  const snapshotKey = (id) => 'route-tab-snapshot:' + id;
  const arrivals = new Map();
  const jobs = new Map();
  const writes = new Map();
  const stale = () => Error(uiText`탭이나 질문이 바뀌었어요. 현재 화면에서 다시 질문해 주세요.`);
  class SourceWindowUnfocused extends Error {}
  const requestPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
  const storage = chrome.storage.session;
  const get = async (key) => (await storage.get(key))[key];

  function serial(tabId, operation) {
    const before = writes.get(tabId) || Promise.resolve();
    const next = before.catch(() => {}).then(operation);
    writes.set(tabId, next);
    const clear = () => {
      if (writes.get(tabId) === next) writes.delete(tabId);
    };
    next.then(clear, clear);
    return next;
  }

  async function enroll(tabId, documentId) {
    if (!Number.isInteger(tabId) || !documentId) throw stale();
    const tab = await chrome.tabs.get(tabId);
    if (tab.url && !/^https?:\/\//i.test(tab.url)) throw stale();
    // executeScript can finish even when a content script did not initialize.
    const reply = await send({tabId, documentId}, {type:'routeProbe'}).catch(() => null);
    if (!/^https?:\/\//i.test(reply?.url || '') || (tab.url && tab.url !== reply.url))
      throw Error(uiText`웹페이지에서 요기를 시작하지 못했어요. 확장 관리에서 요기를 새로고침한 뒤 다시 열어 주세요.`);
    await serial(tabId, async () => {
      const key = memberKey(tabId),
        previous = await get(key);
      if (previous?.documentId !== documentId) {
        stop(tabId);
        await storage.remove([ticketKey(tabId), previousKey(tabId)]);
      }
      await storage.set({ [key]: { tabId, documentId, windowId: tab.windowId } });
    });
  }

  const hex = (bytes) => Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, '0')).join('');
  async function digest(value) {
    return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
  }
  function tabLabel(title, hostname) {
    const clean = String(title || '')
      .slice(0, 400)
      .replace(/(?:[a-z][\w+.-]*:)?\/\/\S+/gi, ' ')
      .replace(
        /(?:^|\s)(?:[^\s@]+@)?(?:[\w.-]+\.[a-z]{2,}|localhost|\d+(?:\.\d+){3}|\[[\da-f:]+\])(?::\d+)?[/?#]\S*/gi,
        ' ',
      )
      .replace(/(?:^|\s)[/?#]\S+/g, ' ')
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60);
    const domain = hostname.slice(0, 45);
    return clean && clean !== domain ? clean + ' · ' + domain : domain;
  }
  function validateInput(msg) {
    if (
      !requestPattern.test(msg.requestId) ||
      typeof msg.question !== 'string' ||
      !msg.question.trim() ||
      msg.question.length > 900
    )
      throw stale();
  }
  function send(doc, message) {
    let timer;
    return Promise.race([
      chrome.tabs.sendMessage(doc.tabId, message, { documentId: doc.documentId }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(stale()), 2500);
      }),
    ]).finally(() => clearTimeout(timer));
  }

  async function inspect(doc, windowId) {
    const tab = await chrome.tabs.get(doc.tabId);
    if (tab.windowId !== windowId || tab.discarded || tab.frozen || tab.pendingUrl) throw stale();
    const reply = await send(doc, { type: 'routeProbe' });
    if (typeof reply?.url !== 'string' || (tab.url && tab.url !== reply.url)) throw stale();
    const url = new URL(reply.url);
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password)
      throw stale();
    const urlHash = await digest(url.href);
    if (doc.urlHash && doc.urlHash !== urlHash) throw stale();
    return { url: url.href, urlHash, name: tabLabel(reply.title, url.hostname) };
  }
  async function foreground(tabId, windowId) {
    const [tab, window] = await Promise.all([chrome.tabs.get(tabId), chrome.windows.get(windowId)]);
    if (!tab.active || tab.windowId !== windowId || tab.discarded) return 'stale';
    return window.focused ? 'active' : 'unfocused';
  }
  async function active(tabId, windowId) {
    return await foreground(tabId, windowId) === 'active';
  }
  async function requireSourceWindow(job) {
    const state = await foreground(job.source.tabId, job.source.windowId);
    check(job);
    if (state === 'unfocused')
      throw new SourceWindowUnfocused(uiText`요기를 연 Chrome 창을 앞으로 가져온 뒤 다시 시도해 주세요.`);
    if (state !== 'active') throw stale();
  }
  async function sourceDoc(sender, newRequest) {
    const {id:tabId, windowId} = sender.tab;
    const key = memberKey(tabId);
    const matches = doc => !!doc && doc.documentId === sender.documentId && doc.windowId === windowId;
    const doc = await get(key);
    if (matches(doc)) return doc;
    // Back/forward can restore a live panel after another document enrolled in
    // this tab. Only a new request from an open panel may refresh membership.
    if (!newRequest || sender.frameId !== 0 || !sender.documentId ||
        (sender.documentLifecycle && sender.documentLifecycle !== 'active')) throw stale();
    return serial(tabId, async () => {
      check(newRequest);
      if ((await get(sender.documentId)) !== tabId) throw stale();
      const [frame] = await chrome.scripting.executeScript({target:{tabId, frameIds:[0]}, func:() => location.href});
      if (frame?.documentId !== sender.documentId || frame.result !== sender.url) throw stale();
      await requireSourceWindow(newRequest);
      const restored = {tabId, windowId, documentId:sender.documentId};
      if (!matches(await get(key))) {
        await storage.remove([ticketKey(tabId), previousKey(tabId)]);
        await storage.set({[key]:restored});
      }
      return restored;
    });
  }
  const compact = value => value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  function relevance(name, question) {
    const words = [...name.split(/[|·—–:»›]|\s-\s/u), ...name.split(/\s+/u)].map(compact);
    return Math.max(0, ...words.map(word => word.length >= 2 && question.includes(word) ? word.length : 0));
  }
  function accessibleURL(value) {
    const valueURL = YogiDestinations.webURL(value);
    if (!valueURL) return '';
    const u = new URL(valueURL);
    if (u.hostname === 'chromewebstore.google.com' ||
      (u.hostname === 'chrome.google.com' && u.pathname.startsWith('/webstore'))) return '';
    return valueURL;
  }
  function hostPermission(url) {
    const u = new URL(url);
    return {origins:[u.protocol + '//' + u.hostname + '/*']};
  }
  async function tabSnapshot(tabId) {
    return serial(tabId, async () => {
      const key = snapshotKey(tabId), present = await get(key);
      if (present) return present;
      const epoch = crypto.randomUUID();
      await storage.set({[key]:epoch});
      return epoch;
    });
  }
  async function discovered(tab, name) {
    return {tabId:tab.id, name, origin:new URL(tab.url).origin, urlHash:await digest(tab.url),
      epoch:await tabSnapshot(tab.id), index:tab.index};
  }
  function distinguish(rows, choices) {
    const names = rows.map(r => r.name);
    rows.forEach((row, i) => {
      if (names.indexOf(row.name) !== names.lastIndexOf(row.name)) {
        const index = choices[row.id].index;
        row.name += Number.isInteger(index) ? uiText` (왼쪽에서 ${index + 1}번째 탭)` : ' (' + (i + 1) + ')';
      }
    });
    return rows;
  }
  async function requestAccess(job, permission) {
    job.switching = false; // The extension-owned permission window takes focus.
    const result = await YogiTabPicker.open(job.source, job.id, permission);
    if (jobs.get(job.source.tabId) !== job || job.cancelled) {
      await YogiTabPicker.cancel(job.source, job.id);
      throw stale();
    }
    return result;
  }
  function stop(tabId, requestId) {
    const job = jobs.get(tabId);
    if (job && !job.committed && (!requestId || job.id === requestId)) job.cancelled = true;
  }
  function check(job) {
    if (jobs.get(job.source.tabId) !== job || job.cancelled) throw stale();
  }
  async function cancel(sender, requestId, departedRequestId) {
    const tabId = sender.tab.id;
    const job = jobs.get(tabId);
    const departure = job?.closingSource && job.id === departedRequestId;
    if (job?.source.documentId === sender.documentId && !departure) stop(tabId, requestId);
    for (const transfer of jobs.values()) {
      if (
        !transfer.committed &&
        transfer.target?.tabId === tabId &&
        transfer.target.documentId === sender.documentId &&
        (!requestId || transfer.id === requestId)
      )
        transfer.cancelled = true;
    }
    await YogiTabPicker.cancel({tabId, documentId:sender.documentId}, requestId);
    await serial(tabId, async () => {
      const key = ticketKey(tabId),
        ticket = await get(key);
      if (ticket?.source.documentId === sender.documentId && (!requestId || requestId === ticket.requestId))
        await storage.remove(key);
    });
    return {};
  }

  async function options(msg, sender) {
    validateInput(msg);
    const source = { tabId: sender.tab.id, windowId: sender.tab.windowId, documentId: sender.documentId };
    const old = jobs.get(source.tabId);
    if (old && old.source.documentId !== source.documentId && !old.cancelled) throw stale();
    // Claim before the first await: an older request or Esc can arrive while
    // async enrollment/focus checks for the next question are still running.
    stop(source.tabId);
    const job = { id: msg.requestId, source };
    jobs.set(source.tabId, job);
    try {
      await sourceDoc(sender, job);
      await serial(source.tabId, () => {
        check(job);
        return storage.remove(ticketKey(source.tabId));
      });
      const origin = await inspect(source, source.windowId);
      if (origin.url !== sender.url) throw stale();
      await requireSourceWindow(job);
      const records = await storage.get();
      const prior = records[previousKey(source.tabId)];
      const members = Object.entries(records)
        .filter(
          ([key, doc]) =>
            key.startsWith('route-member:') &&
            doc.windowId === source.windowId &&
            doc.tabId !== source.tabId,
        )
        .map(([, doc]) => doc);
      const candidates = [];
      const question = compact(msg.question);
      // Probe only opted-in documents, in small batches. Background tabs
      // provide their current title and URL without any DOM element inventory.
      for (let start = 0; start < members.length; start += 6) {
        check(job);
        const rows = await Promise.all(
          members.slice(start, start + 6).map(async (doc) => {
            try {
              const page = await inspect(doc, source.windowId);
              const previous =
                prior?.owner === source.documentId &&
                prior.tabId === doc.tabId &&
                prior.documentId === doc.documentId &&
                prior.urlHash === page.urlHash;
              return { doc: { ...doc, name: page.name, urlHash: page.urlHash }, previous,
                relevance: relevance(page.name, question), url: page.url };
            } catch {
              return null;
            }
          }),
        );
        candidates.push(...rows.filter(Boolean));
      }
      const nonce = crypto.randomUUID(),
        choices = {};
      const plan = YogiDestinations.plan(msg.question);
      const previousRequested = /(?:원래|이전|처음)\s*(?:브라우저\s*)?탭|\b(?:original|previous) tab\b/i.test(msg.question);
      const unspecified = /(?:다른|열린|기존)\s*탭|\b(?:other|open) tabs?\b/iu.test(msg.question);
      const searchByTitle = msg.explicit === true && !plan.site && !plan.blank && !plan.suggestions &&
        !previousRequested && !msg.links?.length;
      let ambiguous = false;
      if (searchByTitle || plan.site) {
        const granted = await chrome.permissions.contains({permissions:['tabs']});
        const known = new Set(candidates.map(c => c.doc.tabId));
        const open = await chrome.tabs.query({windowId:source.windowId});
        const matching = [];
        for (const tab of open) {
          const url = accessibleURL(tab.url);
          if (!url || tab.id === source.tabId || known.has(tab.id) || tab.pendingUrl || tab.discarded || tab.frozen) continue;
          const name = tabLabel(tab.title, new URL(url).hostname);
          const score = relevance(name, question);
          if (plan.site ? !YogiDestinations.matches(plan.site, url) : !score && !unspecified) continue;
          if (msg.guideOnly && !(await chrome.permissions.contains(hostPermission(url)))) continue;
          matching.push({tab, url, name, score});
        }
        // An explicit name can require tab metadata on other origins. For a
        // known URL the single destination host grant suffices to find its tabs.
        const needsTitles = searchByTitle && !granted && open.some(t => t.id !== source.tabId && !t.url) &&
          !matching.some(r => r.score) && !candidates.some(c => c.relevance);
        // Access to every site already shows the titles of every web tab.
        if (!msg.guideOnly && needsTitles && !await chrome.permissions.contains({origins:['http://*/*','https://*/*']})) {
          await requireSourceWindow(job);
          return await requestAccess(job, {permissions:['tabs']});
        }
        for (const entry of matching) {
          const doc = await discovered(entry.tab, entry.name);
          candidates.push({doc, url:entry.url, relevance:entry.score, previous:false});
        }
        let matches;
        if (plan.site) {
          const related = candidates.filter(c => YogiDestinations.matches(plan.site, c.url));
          const exact = related.filter(c => c.url === plan.site.url);
          matches = exact.length ? exact : related;
        } else {
          const best = Math.max(0, ...candidates.map(c => c.relevance));
          matches = candidates.filter(c => best ? c.relevance === best : unspecified);
        }
        if (matches.length > 1 || (searchByTitle && matches.length === 1)) {
          candidates.splice(0, candidates.length, ...matches);
          ambiguous = matches.length > 1;
          if (!ambiguous) candidates[0].preferred = true;
        } else if (searchByTitle && !matches.length) candidates.length = 0;
      }
      candidates.sort((a, b) => Number(b.previous) - Number(a.previous) || b.relevance - a.relevance);
      const destinations = [];
      if (plan.site && !YogiDestinations.matches(plan.site, origin.url)) {
        destinations.push({site:plan.site, preferred:plan.direct});
      } else if (!plan.site && /새(?:로운)?\s*탭|new tab/i.test(msg.question) && Array.isArray(msg.links)) {
        const seen = new Set();
        for (const [linkIndex, link] of msg.links.slice(0, 24).entries()) {
          if (typeof link?.url !== 'string' || link.url.length > 4096 || typeof link.name !== 'string') continue;
          const url = YogiDestinations.webURL(link.url), name = link.name.trim().slice(0,80);
          if (!url || !name || seen.has(url) || origin.url === url) continue;
          seen.add(url);
          destinations.push({site:{url,name}, linkIndex, preferred:compact(name).length > 1 && question.includes(compact(name))});
        }
        if (destinations.filter(d => d.preferred).length !== 1) destinations.forEach(d => d.preferred = false);
      }
      const tabs = candidates.slice(0, 12).map(({doc, previous, preferred}, i) => {
        const id = nonce + '_' + i;
        choices[id] = doc;
        return {id, name:doc.name, role:'browser tab', previous, preferred};
      });
      if (plan.blank) {
        const id = nonce + '_' + tabs.length;
        choices[id] = {site:{blank:true}};
        tabs.push({id, name:uiText`빈 탭 열기`, role:'browser tab', preferred:true});
      }
      for (const site of plan.suggestions || []) {
        if (!YogiDestinations.matches(site, origin.url)) destinations.push({site});
      }
      for (const {site, preferred, linkIndex} of ambiguous ? [] : destinations) {
        const existing = YogiDestinations.existing(site, candidates, c => c.url);
        const existingRow = existing && tabs.find(t => choices[t.id] === existing.doc);
        if (existingRow) {
          Object.assign(existingRow, {preferred, linkIndex});
        } else {
          const id = nonce + '_' + tabs.length;
          choices[id] = existing?.doc || {site};
          tabs.push({id, name:uiText`${site.name} 열기`, role:'browser tab', preferred, linkIndex});
        }
      }
      const questionHash = await digest(msg.question);
      await requireSourceWindow(job);
      await serial(source.tabId, () => {
        check(job);
        return storage.set({
          [ticketKey(source.tabId)]: {
            requestId: msg.requestId,
            questionHash,
            source: { ...source, name: origin.name, urlHash: origin.urlHash },
            choices,
          },
        });
      });
      check(job);
      return { tabs: ambiguous ? distinguish(tabs, choices) : tabs, ambiguous };
    } catch (error) {
      if (error instanceof SourceWindowUnfocused) throw error;
      throw stale();
    } finally {
      if (jobs.get(source.tabId) === job) jobs.delete(source.tabId);
    }
  }

  async function rollback(job) {
    if (!job.activationIssued || !job.target) return;
    // Restore only a tab change still owned by this operation. If a person
    // selected a different tab or window after our activation, leave it there.
    try {
      if (!(await active(job.target.tabId, job.source.windowId))) return;
      if (job.manual) {
        // A manual selection can land between the final check and Chromium
        // processing tabs.update. Undo our later activation only in that race.
        if (!job.overrodeManual || job.focusLost || !job.manualTabId) return;
        const intended = await chrome.tabs.get(job.manualTabId);
        if (
          intended.windowId === job.source.windowId &&
          !job.focusLost &&
          (await active(job.target.tabId, job.source.windowId)) &&
          intended.id === job.manualTabId &&
          !job.focusLost
        ) {
          await chrome.tabs.update(intended.id, { active: true });
        }
        return;
      }
      await inspect(job.source, job.source.windowId);
      if (job.manual || !(await active(job.target.tabId, job.source.windowId))) return;
      if (!job.manual) await chrome.tabs.update(job.source.tabId, { active: true });
    } catch {
      /* One of the original documents may already have closed. */
    }
  }

  async function badge(tabId, pending) {
    await Promise.allSettled([
      chrome.action.setBadgeText({tabId, text:pending ? '▶' : ''}),
      chrome.action.setTitle({tabId, title:pending ? uiText`요기를 눌러 이전 질문 이어가기` : uiText`요기 열기 · 닫기`}),
    ]);
  }
  const permissionPage = () => chrome.runtime.getURL('start.html') + '#permission';
  async function starterExists(starter, windowId) {
    const contexts = await chrome.runtime.getContexts({contextTypes:['TAB'], tabIds:[starter.tabId],
      documentIds:[starter.documentId], documentUrls:[chrome.runtime.getURL('start.html')], windowIds:[windowId], frameIds:[0]});
    return contexts.length === 1;
  }
  async function popupSource(msg, sender) {
    const url = chrome.runtime.getURL('start.html');
    if (sender.id !== chrome.runtime.id || sender.url !== url || sender.tab ||
        (sender.frameId != null && sender.frameId !== 0) ||
        (sender.documentLifecycle && sender.documentLifecycle !== 'active') ||
        !Number.isInteger(msg.tabId) || msg.tabId < 0 || !Number.isInteger(msg.windowId) || msg.windowId < 0) throw stale();
    const [contexts, tab, win] = await Promise.all([
      chrome.runtime.getContexts({contextTypes:['POPUP'], documentUrls:[url], frameIds:[0]}),
      chrome.tabs.get(msg.tabId), chrome.windows.get(msg.windowId),
    ]);
    // Toolbar popups have no sender.tab, and some Chrome versions omit sender.documentId.
    const context = contexts.length === 1 && contexts[0];
    // A macOS action popup can temporarily take focus away from its own Chrome window.
    const parentFocused = win.focused || (await chrome.windows.getLastFocused({windowTypes:['normal','popup']})).id === msg.windowId;
    if (!context || context.contextType !== 'POPUP' || context.documentUrl !== url || context.frameId !== 0 ||
        !context.documentId || (sender.documentId && sender.documentId !== context.documentId) ||
        (msg.popupDocumentId != null && msg.popupDocumentId !== context.documentId) ||
        (context.windowId >= 0 && context.windowId !== msg.windowId) ||
        (context.tabId >= 0 && context.tabId !== msg.tabId) ||
        (typeof context.incognito === 'boolean' && context.incognito !== !!tab.incognito) ||
        !parentFocused || tab.windowId !== msg.windowId || !tab.active || tab.discarded || tab.frozen) throw stale();
    return {...tab, popupDocumentId:context.documentId};
  }
  async function popupFailure(tabId) {
    return serial(tabId,async () => {
      const key = failureKey(tabId), failure = await get(key);
      if (!failure?.popup) return null;
      await storage.remove(key);
      await badge(tabId,false);
      return failure.expires > Date.now() ? failure : null;
    });
  }
  async function startWebGoal(msg, sender) {
    const popup = !sender.tab;
    const {id:tabId,windowId} = sender.tab || {id:msg.tabId,windowId:msg.windowId};
    const starter = {tabId, documentId:popup ? msg.popupDocumentId : sender.documentId, ...(popup ? {popup:true} : {})};
    if (sender.id !== chrome.runtime.id || sender.url !== chrome.runtime.getURL('start.html') ||
        (!popup && (sender.frameId !== 0 || msg.popupDocumentId != null || msg.tabId != null || msg.windowId != null)) ||
        !Number.isInteger(tabId) || !Number.isInteger(windowId) || typeof starter.documentId !== 'string' || !starter.documentId ||
        (sender.documentLifecycle && sender.documentLifecycle !== 'active')) throw stale();
    const url = YogiDestinations.startURL(msg.goal);
    if (!url || url !== msg.url) throw Error(uiText`시작할 웹사이트 주소를 확인해 주세요.`);
    const attachments = msg.attachments === undefined ? [] : YogiAgentModel.checkedAttachments(msg.attachments);
    if (starting.has(tabId)) throw Error(uiText`앞서 요청한 페이지를 열고 있어요.`);
    const requireStarter = async () => {
      if (popup) await popupSource(msg,sender);
      else if (!(await starterExists(starter,windowId)) || !(await active(tabId,windowId))) throw stale();
    };
    starting.add(tabId);
    let targetId, id;
    try {
      await requireStarter();
      const fileSession = attachments.length ? await YogiAccount.accountKey() : '';
      if (attachments.length && !fileSession) throw Error(uiText`파일을 보내려면 요기 설정에서 로그인해 주세요.`);
      const needsHost = !(await chrome.permissions.contains(hostPermission(url)));
      if (needsHost && !popup) throw Error(uiText`이 사이트에서 작업하려면 접근을 허용해 주세요.`);
      targetId = popup ? tabId : (await chrome.tabs.create({windowId, active:false, openerTabId:tabId, url:'about:blank'})).id;
      const key = pendingKey(targetId);
      await serial(targetId,async () => {
        if ((await get(key))?.expires > Date.now()) throw Error(uiText`앞서 요청한 페이지를 열고 있어요.`);
        id = crypto.randomUUID();
        await storage.set({[key]:{id, starter, question:msg.goal.trim(), expectedURL:url,
          windowId, ...(fileSession ? {attachments,fileSession} : {}), ...(needsHost ? {needsHost:true} : {}),
          expires:Date.now()+(needsHost ? 10 : 2)*60*1000}});
      });
      await requireStarter();
      const destination = await chrome.tabs.update(targetId,popup ? {url:needsHost ? permissionPage() : url} : {active:true,url});
      starting.delete(tabId);
      // An already-cached destination may be ready before the next onUpdated event.
      if (!needsHost && (!popup || (destination?.status === 'complete' && !destination.pendingUrl && starterArrival(url,destination.url))))
        void resume(targetId,true).catch(() => {});
      return {opened:true, requestId:id};
    } catch (error) {
      if (targetId != null) {
        const key = pendingKey(targetId);
        await serial(targetId,async () => { if (id && (await get(key))?.id === id) await storage.remove(key); });
        if (!popup) {
          const created = await chrome.tabs.get(targetId).catch(() => null);
          if (created && !created.active && !created.pendingUrl && (!created.url || created.url === 'about:blank'))
            await chrome.tabs.remove(targetId).catch(() => {});
        }
      }
      throw error;
    } finally { starting.delete(tabId); }
  }
  async function permissionDocument(sender) {
    const {id:tabId, windowId} = sender.tab || {};
    if (sender.id !== chrome.runtime.id || sender.url !== permissionPage() || sender.frameId !== 0 || !sender.documentId ||
        (sender.documentLifecycle && sender.documentLifecycle !== 'active') ||
        !Number.isInteger(tabId) || !Number.isInteger(windowId)) throw stale();
    const contexts = await chrome.runtime.getContexts({contextTypes:['TAB'], tabIds:[tabId], windowIds:[windowId],
      documentIds:[sender.documentId], frameIds:[0]});
    const doc = contexts.length === 1 && contexts[0];
    if (!doc || (doc.documentUrl !== permissionPage() && doc.documentUrl !== chrome.runtime.getURL('start.html')) ||
        !(await active(tabId,windowId))) throw stale();
    return tabId;
  }
  async function permissionRecord(tabId,sender) {
    const key = pendingKey(tabId), record = await get(key);
    if (!record?.needsHost || !record.starter?.popup || record.windowId !== sender.tab.windowId ||
        record.starter.tabId !== tabId || (record.permissionDocumentId && record.permissionDocumentId !== sender.documentId)) throw stale();
    if (record.expires <= Date.now()) {
      await storage.remove(key);
      throw Error(uiText`접근 권한을 기다리는 시간이 지났어요. 요기를 다시 열어 주세요.`);
    }
    return record;
  }
  async function getStartPermission(_msg,sender) {
    const tabId = await permissionDocument(sender);
    return serial(tabId,async () => {
      const record = await permissionRecord(tabId,sender);
      if (!record.permissionDocumentId) {
        await storage.set({[pendingKey(tabId)]:{...record, permissionDocumentId:sender.documentId}});
      }
      return {requestId:record.id, goal:record.question, hostname:new URL(record.expectedURL).hostname,
        ...hostPermission(record.expectedURL)};
    });
  }
  async function cancelStartPermission(msg,sender) {
    const tabId = await permissionDocument(sender);
    return serial(tabId,async () => {
      const record = await permissionRecord(tabId,sender);
      if (record.id !== msg.requestId || record.permissionDocumentId !== sender.documentId) throw stale();
      await storage.remove(pendingKey(tabId));
      return {};
    });
  }
  async function finishStartPermission(msg,sender) {
    const tabId = await permissionDocument(sender);
    if (starting.has(tabId)) throw stale();
    starting.add(tabId);
    try {
      const result = await serial(tabId,async () => {
        const key = pendingKey(tabId), record = await permissionRecord(tabId,sender);
        if (record.id !== msg.requestId || record.permissionDocumentId !== sender.documentId) throw stale();
        if (record.attachments && record.fileSession !== await YogiAccount.accountKey()) {
          await storage.remove(key);
          throw Error(uiText`로그인한 계정이 바뀌었어요. 파일을 다시 선택해 주세요.`);
        }
        if (!(await chrome.permissions.contains(hostPermission(record.expectedURL))))
          throw Error(uiText`이 사이트에서 작업하려면 접근을 허용해 주세요.`);
        const {needsHost,permissionDocumentId,...arrival} = record;
        await storage.set({[key]:{...arrival,expires:Date.now()+2*60*1000}});
        try {
          await permissionDocument(sender);
          const destination = await chrome.tabs.update(tabId,{url:record.expectedURL});
          return {id:record.id,ready:destination?.status === 'complete' && !destination.pendingUrl &&
            starterArrival(record.expectedURL,destination.url)};
        } catch (error) {
          await storage.set({[key]:record});
          throw error;
        }
      });
      starting.delete(tabId);
      if (result.ready) void resume(tabId,true).catch(() => {});
      return {opened:true, requestId:result.id};
    } finally { starting.delete(tabId); }
  }
  function starterArrival(expected, actual) {
    if (actual === expected) return true;
    if (!YogiDestinations.webURL(actual)) return false;
    const from = new URL(expected), to = new URL(actual);
    if (from.origin !== to.origin || from.search !== to.search || from.hash !== to.hash) return false;
    return from.pathname.replace(/\/$/,'') === to.pathname.replace(/\/$/,'') ||
      (from.pathname === '/' && /^\/[a-z]{2}(?:-[a-z]{2})?\/?$/i.test(to.pathname));
  }
  async function startFailed(tabId, record, detail) {
    const {starter,windowId} = record;
    if (starter?.popup) {
      const source = await chrome.tabs.get(starter.tabId).catch(() => null);
      if (!source || source.windowId !== windowId) return;
      await serial(starter.tabId,async () => {
        await storage.set({[failureKey(starter.tabId)]:{popup:true, requestId:record.id, documentId:starter.documentId,
          message:detail, expires:Date.now()+2*60*1000}});
        await Promise.allSettled([
          chrome.action.setBadgeText({tabId:starter.tabId,text:'!'}),
          chrome.action.setTitle({tabId:starter.tabId,title:uiText`요기를 열어 작업 상태 확인`}),
        ]);
      });
      return;
    }
    if (!starter || !(await starterExists(starter,windowId))) return;
    await storage.set({[failureKey(starter.tabId)]:{requestId:record.id,documentId:starter.documentId,message:detail}});
    if (tabId != null && await active(tabId,windowId).catch(() => false)) await chrome.tabs.update(starter.tabId,{active:true});
  }
  async function resumeOnce(tabId) {
    const key = pendingKey(tabId), record = await get(key);
    if (!record) return false;
    if (record.starter?.popup && starting.has(tabId)) return true;
    const clear = () => serial(tabId,async () => {
      const current = await get(key);
      if (current?.id !== record.id || !!current.needsHost !== !!record.needsHost) return false;
      await storage.remove(key);
      await badge(tabId, false);
      return true;
    });
    const fail = async detail => {
      if (await clear()) await startFailed(tabId,record,detail);
      return false;
    };
    if (record.expires < Date.now()) return fail(uiText`페이지를 기다리는 시간이 지났어요. 다시 시도해 주세요.`);
    const tab = await chrome.tabs.get(tabId);
    if (tab.windowId !== record.windowId) { await clear(); return false; }
    if (record.needsHost) {
      // An explicit grant is accepted only by finishStartPermission in the original extension tab.
      // Going back, navigating away or reloading cancels the document-bound request.
      if (tab.status === 'complete' && !tab.pendingUrl) {
        const docs = await chrome.runtime.getContexts({contextTypes:['TAB'], tabIds:[tabId], frameIds:[0],
          ...(record.permissionDocumentId ? {documentIds:[record.permissionDocumentId]} : {}), windowIds:[record.windowId]});
        if (!docs.some(doc => doc.documentUrl === permissionPage() || doc.documentUrl === chrome.runtime.getURL('start.html'))) {
          await clear();
          return false;
        }
      }
      return true;
    }
    if (!tab.active || !(await active(tabId, record.windowId))) return false;
    if (tab.status !== 'complete' || tab.pendingUrl) return true;
    // Activating the provisional tab and loading the requested URL may raise
    // separate events. Its initial empty document is never a destination.
    if (record.starter && tab.url === 'about:blank') return true;
    if (record.starter && tab.url && !starterArrival(record.expectedURL,tab.url))
      return fail(uiText`다른 주소로 이동해서 작업을 시작하지 못했어요. 시작할 사이트 주소를 확인해 주세요.`);
    if (record.starter && !(await chrome.permissions.contains(hostPermission(record.expectedURL))))
      return fail(uiText`이 사이트에 대한 접근이 해제됐어요. 다시 시작해 접근을 허용해 주세요.`);
    let documentId, url;
    try {
      const [frame] = await chrome.scripting.executeScript({target:{tabId}, func:() => location.href});
      documentId = frame.documentId;
      url = frame.result;
    } catch {
      if (record.starter) return fail(uiText`요기가 이 페이지의 내용을 읽을 수 없어요. 다른 웹사이트에서 시작해 주세요.`);
      // Invoking the action in the destination supplies activeTab on a fresh install.
      await badge(tabId, true);
      return true;
    }
    if (record.starter ? !starterArrival(record.expectedURL,url) : url !== record.expectedURL)
      return fail(uiText`다른 페이지가 열렸어요. 시작할 사이트 주소를 확인해 주세요.`);
    if (record.deliveryDocumentId && record.deliveryDocumentId !== documentId)
      return fail(uiText`작업을 전달하는 동안 페이지가 바뀌었어요. 목표를 다시 확인해 주세요.`);
    try {
      await chrome.scripting.executeScript({target:{tabId, documentIds:[documentId]}, files});
      const doc = {tabId, documentId};
      await enroll(tabId, documentId);
      if (!(await active(tabId, record.windowId)) || (await get(key))?.id !== record.id) return false;
      const instruction = {requestId:record.id, question:record.question, expectedURL:url};
      if (record.starter) {
        if (!(await chrome.permissions.contains(hostPermission(record.expectedURL)))) return fail(uiText`사이트 접근이 해제됐어요. 다시 시작해 주세요.`);
        const claimed = await serial(tabId,async () => {
          if ((await get(key))?.id !== record.id) return false;
          await storage.set({[key]:{...record,deliveryDocumentId:documentId}});
          return true;
        });
        if (!claimed) return false;
        instruction.starter = true;
      }
      const ready = await send(doc, {type:'routeReady', ...instruction});
      if (!ready?.ok) {
        if (record.starter) return fail(uiText`이 페이지에서 작업을 시작할 수 없어요. 다른 사이트에서 다시 시도해 주세요.`);
        return false;
      }
      if (!(await active(tabId, record.windowId)) || (await get(key))?.id !== record.id) return false;
      if (record.attachments && record.fileSession !== await YogiAccount.accountKey())
        return fail(uiText`로그인한 계정이 바뀌었어요. 파일을 다시 선택해 주세요.`);
      const entered = await send(doc, {type:'routeEnter', ...instruction, ...(record.attachments ? {attachments:record.attachments} : {})});
      if (!entered?.ok) {
        if (record.starter && entered?.pageError?.source==='verification')
          return fail(uiText`사이트에서 사람 확인을 요청했어요. 해당 탭에서 직접 확인한 뒤 요기에 다시 요청해 주세요.`);
        if (record.starter && (entered?.pageError || await active(tabId, record.windowId)))
          return fail(uiText`이 페이지에서 작업을 시작할 수 없어요. 다른 사이트에서 다시 시도해 주세요.`);
        return false;
      }
      if (!record.starter) await storage.set({[previousKey(tabId)]:{owner:documentId, ...record.previous}});
      await clear();
      return true;
    } catch (error) {
      if (record.starter) return fail(uiText`페이지를 열었지만 요기에 연결하지 못했어요. 다시 시도해 주세요.`);
      throw error;
    }
  }
  async function resume(tabId, invoked = false) {
    // A toolbar click can grant access while the first attempt is still running.
    const old = arrivals.get(tabId);
    if (old) {
      const result = await old;
      if (invoked && await get(pendingKey(tabId))) return resume(tabId, true);
      return result;
    }
    const work = resumeOnce(tabId).finally(() => {
      if (arrivals.get(tabId) === work) arrivals.delete(tabId);
    });
    arrivals.set(tabId, work);
    return work;
  }
  async function warnBeforeSwitch(job, originURL) {
    if (!(await active(job.source.tabId, job.source.windowId))) throw stale();
    check(job);
    const shown = await send(job.source, {
      type: 'routeControlStart',
      requestId: job.id,
      expectedURL: originURL,
    });
    if (!shown?.ok) throw stale();
    check(job);
  }
  async function openSite(job, site, sender, question) {
    const {tabId, windowId} = job.source;
    const origin = await inspect(job.source, windowId);
    if (origin.url !== sender.url || !(await active(tabId, windowId))) throw stale();
    const tabs = await chrome.tabs.query({windowId});
    const eligible = tabs.filter(t => t.id !== tabId && !t.pendingUrl && !t.discarded);
    const existing = site.blank ? null : YogiDestinations.existing(site, eligible, t => t.url);
    await warnBeforeSwitch(job, origin.url);
    let target = existing;
    if (!target) {
      target = await chrome.tabs.create({windowId, active:false, url:'about:blank', openerTabId:tabId});
      job.createdTabId = target.id;
    }
    job.target = {tabId:target.id};
    if (existing && (await chrome.tabs.get(target.id)).url !== existing.url) throw stale();
    await inspect(job.source, windowId);
    if (!(await active(tabId, windowId))) throw stale();
    check(job);
    job.activationIssued = true;
    await chrome.tabs.update(target.id, existing ? {active:true} : {active:true, url:site.blank ? 'chrome://newtab/' : site.url});
    job.activationSettled = true;
    if (!(await active(target.id, windowId))) throw stale();
    check(job);
    job.closingSource = true;
    if (!(await send(job.source, {type:'routeLeave', requestId:job.id, expectedURL:origin.url}))?.ok) throw stale();
    check(job);
    if (site.blank) { job.committed = true; return {}; }
    await storage.set({[pendingKey(target.id)]:{
      id:job.id, question, windowId, expectedURL:existing?.url || site.url,
      previous:{tabId, documentId:job.source.documentId, urlHash:origin.urlHash},
      expires:Date.now() + 10 * 60 * 1000,
    }});
    job.committed = true;
    await badge(target.id, true);
    await resume(target.id).catch(() => {});
    return {};
  }

  async function enrollDiscovered(choice, source) {
    const read = async () => {
      const tab = await chrome.tabs.get(choice.tabId);
      const epoch = await get(snapshotKey(tab.id));
      if (epoch !== choice.epoch || tab.windowId !== source.windowId || tab.pendingUrl || tab.discarded ||
        !accessibleURL(tab.url) || await digest(tab.url) !== choice.urlHash) throw stale();
      return tab;
    };
    const tab = await read();
    const [frame] = await chrome.scripting.executeScript({target:{tabId:tab.id,frameIds:[0]},
      func:expected => location.href === expected, args:[tab.url]});
    if (!frame?.documentId || !frame.result) throw stale();
    await chrome.scripting.executeScript({target:{tabId:tab.id, documentIds:[frame.documentId]}, files});
    await read();
    await enroll(tab.id, frame.documentId);
    return {...choice, documentId:frame.documentId};
  }

  async function switchTo(msg, sender) {
    validateInput(msg);
    if (typeof msg.id !== 'string' || !/^[a-f0-9-]{36}_\d{1,2}$/i.test(msg.id)) throw stale();
    const source = await sourceDoc(sender);
    if (jobs.has(source.tabId)) throw stale();
    const job = { id: msg.requestId, source, switching: true, manual: false };
    jobs.set(source.tabId, job);
    try {
      const questionHash = await digest(msg.question);
      const ticket = await serial(source.tabId, async () => {
        check(job);
        const key = ticketKey(source.tabId),
          value = await get(key);
        if (
          !value ||
          value.source.documentId !== source.documentId ||
          value.requestId !== msg.requestId ||
          value.questionHash !== questionHash ||
          !Object.hasOwn(value.choices, msg.id)
        )
          throw stale();
        return value;
      });
      job.source = ticket.source;
      const choice = ticket.choices[msg.id];
      const url = choice.site?.url || choice.origin;
      if (url) {
        if (!accessibleURL(url)) throw stale();
        const permission = hostPermission(url);
        if (!(await chrome.permissions.contains(permission))) {
          await inspect(job.source, source.windowId);
          if (!(await active(source.tabId, source.windowId))) throw stale();
          check(job);
          return await requestAccess(job, permission);
        }
        if (choice.site && !choice.site.blank) {
          const related = (await chrome.tabs.query({windowId:source.windowId})).filter(t =>
            t.id !== source.tabId && !t.pendingUrl && !t.discarded && YogiDestinations.matches(choice.site, t.url));
          const exact = related.filter(t => t.url === choice.site.url);
          const matches = exact.length ? exact : related;
          if (matches.length > 1) {
            const choices = {}, tabs = [], nonce = crypto.randomUUID();
            for (const [i, tab] of matches.slice(0, 12).entries()) {
              const id = nonce + '_' + i, name = tabLabel(tab.title, new URL(tab.url).hostname);
              choices[id] = await discovered(tab, name);
              tabs.push({id, name, role:'browser tab'});
            }
            await serial(source.tabId, () => {
              check(job);
              return storage.set({[ticketKey(source.tabId)]:{...ticket, choices}});
            });
            return {reselect:true, tabs:distinguish(tabs, choices)};
          }
        }
      }
      await serial(source.tabId, async () => {
        check(job);
        if ((await get(ticketKey(source.tabId)))?.requestId !== job.id) throw stale();
        await storage.remove(ticketKey(source.tabId));
      });
      if (choice.site) return await openSite(job, choice.site, sender, msg.question);
      job.target = choice.epoch ? await enrollDiscovered(choice, source) : choice;
      const [origin, destination, member] = await Promise.all([
        inspect(job.source, source.windowId),
        inspect(job.target, source.windowId),
        get(memberKey(job.target.tabId)),
      ]);
      check(job);
      if (
        origin.url !== sender.url ||
        member?.documentId !== job.target.documentId ||
        !(await active(source.tabId, source.windowId))
      )
        throw stale();
      const instruction = {
        requestId: msg.requestId,
        question: msg.question,
        expectedURL: destination.url,
        fromName: origin.name,
      };
      check(job);
      const ready = await send(job.target, { type: 'routeReady', ...instruction });
      if (!ready?.ok) throw stale();
      await warnBeforeSwitch(job, origin.url);
      // Either document may have changed while the source displayed the warning.
      await Promise.all([inspect(job.source, source.windowId), inspect(job.target, source.windowId)]);
      if (!(await active(source.tabId, source.windowId))) throw stale();
      check(job);
      job.activationIssued = true;
      await chrome.tabs.update(job.target.tabId, { active: true });
      job.activationSettled = true;
      if (!(await active(job.target.tabId, source.windowId))) throw stale();
      check(job);
      const entered = await send(job.target, { type: 'routeEnter', ...instruction });
      if (!entered?.ok || !(await active(job.target.tabId, source.windowId))) throw stale();
      check(job);
      job.closingSource = true;
      const left = await send(job.source, {
        type: 'routeLeave',
        requestId: msg.requestId,
        expectedURL: origin.url,
      });
      if (!left?.ok || !(await active(job.target.tabId, source.windowId))) throw stale();
      check(job);
      job.committed = true;
      await storage.set({
        [previousKey(job.target.tabId)]: {
          owner: job.target.documentId,
          tabId: source.tabId,
          documentId: source.documentId,
          urlHash: job.source.urlHash,
        },
      });
      return {};
    } catch {
      if (job.target) {
        if (job.target.documentId) await send(job.target, { type: 'routeAbort', requestId: job.id }).catch(() => {});
        await rollback(job);
        if (job.createdTabId && !job.activationIssued) await chrome.tabs.remove(job.createdTabId).catch(() => {});
      }
      throw stale();
    } finally {
      if (jobs.get(source.tabId) === job) jobs.delete(source.tabId);
    }
  }

  chrome.tabs.onUpdated.addListener((tabId, change) => {
    if (change.status === 'loading' || change.url) void serial(tabId, () => storage.remove(snapshotKey(tabId)));
    if (change.status === 'complete') void resume(tabId,true).catch(() => {});
  });
  chrome.tabs.onActivated.addListener(({ tabId, windowId }) => {
    void get(pendingKey(tabId)).then(record => record?.starter && resume(tabId,true)).catch(() => {});
    for (const job of jobs.values()) {
      if (!job.switching || job.committed || job.source.windowId !== windowId) continue;
      if (tabId === (job.activationIssued ? job.target?.tabId : job.source.tabId)) {
        if (job.activationIssued && !job.activationSettled && job.manualTabId) job.overrodeManual = true;
        continue;
      }
      job.manualTabId = tabId;
      job.manual = job.cancelled = true;
    }
  });
  chrome.windows.onFocusChanged.addListener((windowId) => {
    if (windowId >= 0) void chrome.tabs.query({windowId, active:true}).then(async ([tab]) => {
      if (tab && (await get(pendingKey(tab.id)))?.starter) await resume(tab.id,true);
    }).catch(() => {});
    for (const job of jobs.values()) {
      if (job.switching && !job.committed && job.source.windowId !== windowId)
        job.focusLost = job.manual = job.cancelled = true;
    }
  });
  function tabMovedOrClosed(tabId) {
    for (const job of jobs.values()) {
      if (!job.committed && (job.source.tabId === tabId || job.target?.tabId === tabId))
        job.cancelled = true;
    }
  }
  function forget(tabId) {
    tabMovedOrClosed(tabId);
    void serial(tabId, async () => {
      const record = await get(pendingKey(tabId));
      await storage.remove([memberKey(tabId), ticketKey(tabId), previousKey(tabId), pendingKey(tabId), snapshotKey(tabId),failureKey(tabId)]);
      if (record?.starter && !record.starter.popup) await startFailed(null, record, uiText`작업할 탭이 닫혔어요. 다시 시작해 주세요.`);
    }).catch(() => {});
  }
  chrome.tabs.onRemoved.addListener(forget);
  chrome.tabs.onReplaced.addListener((_added, removed) => forget(removed));
  chrome.tabs.onDetached.addListener((tabId) => {
    tabMovedOrClosed(tabId);
    void serial(tabId, () => storage.remove([ticketKey(tabId), previousKey(tabId), pendingKey(tabId)]));
  });
  chrome.tabs.onAttached.addListener((tabId, info) => {
    void serial(tabId, async () => {
      const key = memberKey(tabId),
        doc = await get(key);
      if (doc) await storage.set({ [key]: { ...doc, windowId: info.newWindowId } });
    });
  });
  return { enroll, options, switchTo, cancel, resume, startWebGoal, popupSource, popupFailure,
    getStartPermission, finishStartPermission, cancelStartPermission };
})();
