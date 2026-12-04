// Start a goal from the toolbar and deliver it to the verified destination document.
// Running tasks move between tabs through YogiAgentSession.
globalThis.YogiTabs = (() => {
  const uiText = globalThis.YogiI18n?.message || String.raw;
  const pendingKey = (id) => "route-arrival:" + id;
  const failureKey = (id) => "start-failure:" + id;
  const starting = new Set();
  const arrivals = new Map();
  const writes = new Map();
  const stale = () =>
    Error(uiText`탭이나 질문이 바뀌었어요. 현재 화면에서 다시 질문해 주세요.`);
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

  async function verifyPanel(tabId, documentId) {
    if (!Number.isInteger(tabId) || !documentId) throw stale();
    const tab = await chrome.tabs.get(tabId);
    if (tab.url && !/^https?:\/\//i.test(tab.url)) throw stale();
    // executeScript can finish even when a content script did not initialize.
    const reply = await send(
      { tabId, documentId },
      { type: "routeProbe" },
    ).catch(() => null);
    if (
      !/^https?:\/\//i.test(reply?.url || "") ||
      (tab.url && tab.url !== reply.url)
    )
      throw Error(
        uiText`웹페이지에서 요기를 시작하지 못했어요. 확장 관리에서 요기를 새로고침한 뒤 다시 열어 주세요.`,
      );
  }

  function send(doc, message) {
    let timer;
    return Promise.race([
      chrome.tabs.sendMessage(doc.tabId, message, {
        documentId: doc.documentId,
      }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(stale()), 2500);
      }),
    ]).finally(() => clearTimeout(timer));
  }

  async function active(tabId, windowId) {
    const [tab, win] = await Promise.all([
      chrome.tabs.get(tabId),
      chrome.windows.get(windowId),
    ]);
    return (
      tab.active && tab.windowId === windowId && !tab.discarded && win.focused
    );
  }
  function hostPermission(url) {
    const u = new URL(url);
    return { origins: [u.protocol + "//" + u.hostname + "/*"] };
  }
  async function badge(tabId, pending) {
    await Promise.allSettled([
      chrome.action.setBadgeText({ tabId, text: pending ? "▶" : "" }),
      chrome.action.setTitle({
        tabId,
        title: pending
          ? uiText`요기를 눌러 이전 질문 이어가기`
          : uiText`요기 열기 · 닫기`,
      }),
    ]);
  }
  const permissionPage = () =>
    chrome.runtime.getURL("start.html") + "#permission";
  async function starterExists(starter, windowId) {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ["TAB"],
      tabIds: [starter.tabId],
      documentIds: [starter.documentId],
      documentUrls: [chrome.runtime.getURL(starter.welcome ? "welcome.html" : "start.html")],
      windowIds: [windowId],
      frameIds: [0],
    });
    return contexts.length === 1;
  }
  async function popupSource(msg, sender) {
    const url = chrome.runtime.getURL("start.html");
    if (
      sender.id !== chrome.runtime.id ||
      sender.url !== url ||
      sender.tab ||
      (sender.frameId != null && sender.frameId !== 0) ||
      (sender.documentLifecycle && sender.documentLifecycle !== "active") ||
      !Number.isInteger(msg.tabId) ||
      msg.tabId < 0 ||
      !Number.isInteger(msg.windowId) ||
      msg.windowId < 0
    )
      throw stale();
    const [contexts, tab, win] = await Promise.all([
      chrome.runtime.getContexts({
        contextTypes: ["POPUP"],
        documentUrls: [url],
        frameIds: [0],
      }),
      chrome.tabs.get(msg.tabId),
      chrome.windows.get(msg.windowId),
    ]);
    // Toolbar popups have no sender.tab, and some Chrome versions omit sender.documentId.
    const context = contexts.length === 1 && contexts[0];
    // A macOS action popup can temporarily take focus away from its own Chrome window.
    const parentFocused =
      win.focused ||
      (
        await chrome.windows.getLastFocused({
          windowTypes: ["normal", "popup"],
        })
      ).id === msg.windowId;
    if (
      !context ||
      context.contextType !== "POPUP" ||
      context.documentUrl !== url ||
      context.frameId !== 0 ||
      !context.documentId ||
      (sender.documentId && sender.documentId !== context.documentId) ||
      (msg.popupDocumentId != null &&
        msg.popupDocumentId !== context.documentId) ||
      (context.windowId >= 0 && context.windowId !== msg.windowId) ||
      (context.tabId >= 0 && context.tabId !== msg.tabId) ||
      (typeof context.incognito === "boolean" &&
        context.incognito !== !!tab.incognito) ||
      !parentFocused ||
      tab.windowId !== msg.windowId ||
      !tab.active ||
      tab.discarded ||
      tab.frozen
    )
      throw stale();
    return { ...tab, popupDocumentId: context.documentId };
  }
  async function popupFailure(tabId) {
    return serial(tabId, async () => {
      const key = failureKey(tabId),
        failure = await get(key);
      if (!failure?.popup) return null;
      await storage.remove(key);
      await badge(tabId, false);
      return failure.expires > Date.now() ? failure : null;
    });
  }
  async function startWebGoal(msg, sender) {
    const popup = !sender.tab;
    const { id: tabId, windowId } = sender.tab || {
      id: msg.tabId,
      windowId: msg.windowId,
    };
    const welcome = !popup && sender.url === chrome.runtime.getURL("welcome.html");
    const starter = {
      ...(welcome ? { welcome: true } : {}),
      tabId,
      documentId: popup ? msg.popupDocumentId : sender.documentId,
      ...(popup ? { popup: true } : {}),
    };
    if (
      sender.id !== chrome.runtime.id ||
      (!welcome && sender.url !== chrome.runtime.getURL("start.html")) ||
      (!popup &&
        (sender.frameId !== 0 ||
          msg.popupDocumentId != null ||
          msg.tabId != null ||
          msg.windowId != null)) ||
      !Number.isInteger(tabId) ||
      !Number.isInteger(windowId) ||
      typeof starter.documentId !== "string" ||
      !starter.documentId ||
      (sender.documentLifecycle && sender.documentLifecycle !== "active")
    )
      throw stale();
    const requested = YogiDestinations.requestedURL(msg.goal);
    const url =
      requested === ""
        ? YogiDestinations.searchHomepage(
            (await chrome.storage.local.get("searchHome")).searchHome,
          )
        : requested;
    if (!url || url !== msg.url)
      throw Error(uiText`시작할 웹사이트 주소를 확인해 주세요.`);
    const attachments =
      msg.attachments === undefined
        ? []
        : YogiAgentModel.checkedAttachments(msg.attachments);
    if (starting.has(tabId))
      throw Error(uiText`앞서 요청한 페이지를 열고 있어요.`);
    const requireStarter = async () => {
      if (popup) await popupSource(msg, sender);
      else if (
        !(await starterExists(starter, windowId)) ||
        !(await active(tabId, windowId))
      )
        throw stale();
    };
    starting.add(tabId);
    let targetId, id;
    try {
      await requireStarter();
      const fileSession = attachments.length
        ? await YogiAccount.accountKey()
        : "";
      if (attachments.length && !fileSession)
        throw Error(uiText`파일을 보내려면 요기 설정에서 로그인해 주세요.`);
      const needsHost = !(await chrome.permissions.contains(
        hostPermission(url),
      ));
      if (needsHost && !popup)
        throw Error(uiText`이 사이트에서 작업하려면 접근을 허용해 주세요.`);
      targetId = popup
        ? tabId
        : (
            await chrome.tabs.create({
              windowId,
              active: false,
              openerTabId: tabId,
              url: "about:blank",
            })
          ).id;
      const key = pendingKey(targetId);
      await serial(targetId, async () => {
        if ((await get(key))?.expires > Date.now())
          throw Error(uiText`앞서 요청한 페이지를 열고 있어요.`);
        id = crypto.randomUUID();
        await storage.set({
          [key]: {
            id,
            starter,
            question: msg.goal.trim(),
            expectedURL: url,
            windowId,
            ...(fileSession ? { attachments, fileSession } : {}),
            ...(needsHost ? { needsHost: true } : {}),
            expires: Date.now() + (needsHost ? 10 : 2) * 60 * 1000,
          },
        });
      });
      await requireStarter();
      const destination = await chrome.tabs.update(
        targetId,
        popup
          ? { url: needsHost ? permissionPage() : url }
          : { active: true, url },
      );
      starting.delete(tabId);
      // An already-cached destination may be ready before the next onUpdated event.
      if (
        !needsHost &&
        (!popup ||
          (destination?.status === "complete" &&
            !destination.pendingUrl &&
            starterArrival(url, destination.url)))
      )
        void resume(targetId, true).catch(() => {});
      return { opened: true, requestId: id };
    } catch (error) {
      if (targetId != null) {
        const key = pendingKey(targetId);
        await serial(targetId, async () => {
          if (id && (await get(key))?.id === id) await storage.remove(key);
        });
        if (!popup) {
          const created = await chrome.tabs.get(targetId).catch(() => null);
          if (
            created &&
            !created.active &&
            !created.pendingUrl &&
            (!created.url || created.url === "about:blank")
          )
            await chrome.tabs.remove(targetId).catch(() => {});
        }
      }
      throw error;
    } finally {
      starting.delete(tabId);
    }
  }
  async function permissionDocument(sender) {
    const { id: tabId, windowId } = sender.tab || {};
    if (
      sender.id !== chrome.runtime.id ||
      sender.url !== permissionPage() ||
      sender.frameId !== 0 ||
      !sender.documentId ||
      (sender.documentLifecycle && sender.documentLifecycle !== "active") ||
      !Number.isInteger(tabId) ||
      !Number.isInteger(windowId)
    )
      throw stale();
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ["TAB"],
      tabIds: [tabId],
      windowIds: [windowId],
      documentIds: [sender.documentId],
      frameIds: [0],
    });
    const doc = contexts.length === 1 && contexts[0];
    if (
      !doc ||
      (doc.documentUrl !== permissionPage() &&
        doc.documentUrl !== chrome.runtime.getURL("start.html")) ||
      !(await active(tabId, windowId))
    )
      throw stale();
    return tabId;
  }
  async function permissionRecord(tabId, sender) {
    const key = pendingKey(tabId),
      record = await get(key);
    if (
      !record?.needsHost ||
      !record.starter?.popup ||
      record.windowId !== sender.tab.windowId ||
      record.starter.tabId !== tabId ||
      (record.permissionDocumentId &&
        record.permissionDocumentId !== sender.documentId)
    )
      throw stale();
    if (record.expires <= Date.now()) {
      await storage.remove(key);
      throw Error(
        uiText`접근 권한을 기다리는 시간이 지났어요. 요기를 다시 열어 주세요.`,
      );
    }
    return record;
  }
  async function getStartPermission(_msg, sender) {
    const tabId = await permissionDocument(sender);
    return serial(tabId, async () => {
      const record = await permissionRecord(tabId, sender);
      if (!record.permissionDocumentId) {
        await storage.set({
          [pendingKey(tabId)]: {
            ...record,
            permissionDocumentId: sender.documentId,
          },
        });
      }
      return {
        requestId: record.id,
        goal: record.question,
        hostname: new URL(record.expectedURL).hostname,
        ...hostPermission(record.expectedURL),
      };
    });
  }
  async function cancelStartPermission(msg, sender) {
    const tabId = await permissionDocument(sender);
    return serial(tabId, async () => {
      const record = await permissionRecord(tabId, sender);
      if (
        record.id !== msg.requestId ||
        record.permissionDocumentId !== sender.documentId
      )
        throw stale();
      await storage.remove(pendingKey(tabId));
      return {};
    });
  }
  async function finishStartPermission(msg, sender) {
    const tabId = await permissionDocument(sender);
    if (starting.has(tabId)) throw stale();
    starting.add(tabId);
    try {
      const result = await serial(tabId, async () => {
        const key = pendingKey(tabId),
          record = await permissionRecord(tabId, sender);
        if (
          record.id !== msg.requestId ||
          record.permissionDocumentId !== sender.documentId
        )
          throw stale();
        if (
          record.attachments &&
          record.fileSession !== (await YogiAccount.accountKey())
        ) {
          await storage.remove(key);
          throw Error(
            uiText`로그인한 계정이 바뀌었어요. 파일을 다시 선택해 주세요.`,
          );
        }
        if (
          !(await chrome.permissions.contains(
            hostPermission(record.expectedURL),
          ))
        )
          throw Error(uiText`이 사이트에서 작업하려면 접근을 허용해 주세요.`);
        const { needsHost, permissionDocumentId, ...arrival } = record;
        await storage.set({
          [key]: { ...arrival, expires: Date.now() + 2 * 60 * 1000 },
        });
        try {
          await permissionDocument(sender);
          const destination = await chrome.tabs.update(tabId, {
            url: record.expectedURL,
          });
          return {
            id: record.id,
            ready:
              destination?.status === "complete" &&
              !destination.pendingUrl &&
              starterArrival(record.expectedURL, destination.url),
          };
        } catch (error) {
          await storage.set({ [key]: record });
          throw error;
        }
      });
      starting.delete(tabId);
      if (result.ready) void resume(tabId, true).catch(() => {});
      return { opened: true, requestId: result.id };
    } finally {
      starting.delete(tabId);
    }
  }
  function starterArrival(expected, actual) {
    if (actual === expected) return true;
    if (!YogiDestinations.webURL(actual)) return false;
    const from = new URL(expected),
      to = new URL(actual);
    if (
      from.origin !== to.origin ||
      from.search !== to.search ||
      from.hash !== to.hash
    )
      return false;
    return (
      from.pathname.replace(/\/$/, "") === to.pathname.replace(/\/$/, "") ||
      (from.pathname === "/" &&
        /^\/[a-z]{2}(?:-[a-z]{2})?\/?$/i.test(to.pathname))
    );
  }
  async function startFailed(tabId, record, detail) {
    const { starter, windowId } = record;
    if (starter?.popup) {
      const source = await chrome.tabs.get(starter.tabId).catch(() => null);
      if (!source || source.windowId !== windowId) return;
      await serial(starter.tabId, async () => {
        await storage.set({
          [failureKey(starter.tabId)]: {
            popup: true,
            requestId: record.id,
            documentId: starter.documentId,
            message: detail,
            expires: Date.now() + 2 * 60 * 1000,
          },
        });
        await Promise.allSettled([
          chrome.action.setBadgeText({ tabId: starter.tabId, text: "!" }),
          chrome.action.setTitle({
            tabId: starter.tabId,
            title: uiText`요기를 열어 작업 상태 확인`,
          }),
        ]);
      });
      return;
    }
    if (!starter || !(await starterExists(starter, windowId))) return;
    await storage.set({
      [failureKey(starter.tabId)]: {
        requestId: record.id,
        documentId: starter.documentId,
        message: detail,
      },
    });
    if (tabId != null && (await active(tabId, windowId).catch(() => false)))
      await chrome.tabs.update(starter.tabId, { active: true });
  }
  async function resumeOnce(tabId) {
    const key = pendingKey(tabId),
      record = await get(key);
    if (!record) return false;
    if (record.starter?.popup && starting.has(tabId)) return true;
    const clear = () =>
      serial(tabId, async () => {
        const current = await get(key);
        if (
          current?.id !== record.id ||
          !!current.needsHost !== !!record.needsHost
        )
          return false;
        await storage.remove(key);
        await badge(tabId, false);
        return true;
      });
    const fail = async (detail) => {
      if (await clear()) await startFailed(tabId, record, detail);
      return false;
    };
    if (record.expires < Date.now())
      return fail(
        uiText`페이지를 기다리는 시간이 지났어요. 다시 시도해 주세요.`,
      );
    const tab = await chrome.tabs.get(tabId);
    if (tab.windowId !== record.windowId) {
      await clear();
      return false;
    }
    if (record.needsHost) {
      // An explicit grant is accepted only by finishStartPermission in the original extension tab.
      // Going back, navigating away or reloading cancels the document-bound request.
      if (tab.status === "complete" && !tab.pendingUrl) {
        const docs = await chrome.runtime.getContexts({
          contextTypes: ["TAB"],
          tabIds: [tabId],
          frameIds: [0],
          ...(record.permissionDocumentId
            ? { documentIds: [record.permissionDocumentId] }
            : {}),
          windowIds: [record.windowId],
        });
        if (
          !docs.some(
            (doc) =>
              doc.documentUrl === permissionPage() ||
              doc.documentUrl === chrome.runtime.getURL("start.html"),
          )
        ) {
          await clear();
          return false;
        }
      }
      return true;
    }
    if (!tab.active || !(await active(tabId, record.windowId))) return false;
    if (tab.status !== "complete" || tab.pendingUrl) return true;
    // Activating the provisional tab and loading the requested URL may raise
    // separate events. Its initial empty document is never a destination.
    if (record.starter && tab.url === "about:blank") return true;
    if (
      record.starter &&
      tab.url &&
      !starterArrival(record.expectedURL, tab.url)
    )
      return fail(
        uiText`다른 주소로 이동해서 작업을 시작하지 못했어요. 시작할 사이트 주소를 확인해 주세요.`,
      );
    if (
      record.starter &&
      !(await chrome.permissions.contains(hostPermission(record.expectedURL)))
    )
      return fail(
        uiText`이 사이트에 대한 접근이 해제됐어요. 다시 시작해 접근을 허용해 주세요.`,
      );
    let documentId, url;
    try {
      const [frame] = await chrome.scripting.executeScript({
        target: { tabId },
        func: () => location.href,
      });
      documentId = frame.documentId;
      url = frame.result;
    } catch {
      if (record.starter)
        return fail(
          uiText`요기가 이 페이지의 내용을 읽을 수 없어요. 다른 웹사이트에서 시작해 주세요.`,
        );
      // Invoking the action in the destination supplies activeTab on a fresh install.
      await badge(tabId, true);
      return true;
    }
    // A pending handoff saved by an older release has no starter and requires the exact URL.
    if (
      record.starter
        ? !starterArrival(record.expectedURL, url)
        : url !== record.expectedURL
    )
      return fail(
        uiText`다른 페이지가 열렸어요. 시작할 사이트 주소를 확인해 주세요.`,
      );
    if (record.deliveryDocumentId && record.deliveryDocumentId !== documentId)
      return fail(
        uiText`작업을 전달하는 동안 페이지가 바뀌었어요. 목표를 다시 확인해 주세요.`,
      );
    try {
      await chrome.scripting.executeScript({
        target: { tabId, documentIds: [documentId] },
        files,
      });
      const doc = { tabId, documentId };
      await verifyPanel(tabId, documentId);
      if (
        !(await active(tabId, record.windowId)) ||
        (await get(key))?.id !== record.id
      )
        return false;
      const instruction = {
        requestId: record.id,
        question: record.question,
        expectedURL: url,
      };
      if (record.starter) {
        if (
          !(await chrome.permissions.contains(
            hostPermission(record.expectedURL),
          ))
        )
          return fail(uiText`사이트 접근이 해제됐어요. 다시 시작해 주세요.`);
        const claimed = await serial(tabId, async () => {
          if ((await get(key))?.id !== record.id) return false;
          await storage.set({
            [key]: { ...record, deliveryDocumentId: documentId },
          });
          return true;
        });
        if (!claimed) return false;
        instruction.starter = true;
      }
      const ready = await send(doc, { type: "routeReady", ...instruction });
      if (!ready?.ok) {
        if (record.starter)
          return fail(
            uiText`이 페이지에서 작업을 시작할 수 없어요. 다른 사이트에서 다시 시도해 주세요.`,
          );
        return false;
      }
      if (
        !(await active(tabId, record.windowId)) ||
        (await get(key))?.id !== record.id
      )
        return false;
      if (
        record.attachments &&
        record.fileSession !== (await YogiAccount.accountKey())
      )
        return fail(
          uiText`로그인한 계정이 바뀌었어요. 파일을 다시 선택해 주세요.`,
        );
      const entered = await send(doc, {
        type: "routeEnter",
        ...instruction,
        ...(record.attachments ? { attachments: record.attachments } : {}),
      });
      if (!entered?.ok) {
        if (record.starter && entered?.pageError?.source === "verification")
          return fail(
            uiText`사이트에서 사람 확인을 요청했어요. 해당 탭에서 직접 확인한 뒤 요기에 다시 요청해 주세요.`,
          );
        if (
          record.starter &&
          (entered?.pageError || (await active(tabId, record.windowId)))
        )
          return fail(
            uiText`이 페이지에서 작업을 시작할 수 없어요. 다른 사이트에서 다시 시도해 주세요.`,
          );
        return false;
      }
      await clear();
      return true;
    } catch (error) {
      if (record.starter)
        return fail(
          uiText`페이지를 열었지만 요기에 연결하지 못했어요. 다시 시도해 주세요.`,
        );
      throw error;
    }
  }
  async function resume(tabId, invoked = false) {
    // A toolbar click can grant access while the first attempt is still running.
    const old = arrivals.get(tabId);
    if (old) {
      const result = await old;
      if (invoked && (await get(pendingKey(tabId)))) return resume(tabId, true);
      return result;
    }
    const work = resumeOnce(tabId).finally(() => {
      if (arrivals.get(tabId) === work) arrivals.delete(tabId);
    });
    arrivals.set(tabId, work);
    return work;
  }
  function resumeStarter(tabId) {
    return get(pendingKey(tabId)).then(
      (record) => record?.starter && resume(tabId, true),
    );
  }
  chrome.tabs.onUpdated.addListener((tabId, change) => {
    if (change.status === "complete") void resume(tabId, true).catch(() => {});
  });
  chrome.tabs.onActivated.addListener(({ tabId }) => {
    void resumeStarter(tabId).catch(() => {});
  });
  chrome.windows.onFocusChanged.addListener((windowId) => {
    if (windowId >= 0)
      void chrome.tabs
        .query({ windowId, active: true })
        .then(([tab]) => tab && resumeStarter(tab.id))
        .catch(() => {});
  });
  function forget(tabId) {
    void serial(tabId, async () => {
      const record = await get(pendingKey(tabId));
      await storage.remove([pendingKey(tabId), failureKey(tabId)]);
      if (record?.starter && !record.starter.popup)
        await startFailed(
          null,
          record,
          uiText`작업할 탭이 닫혔어요. 다시 시작해 주세요.`,
        );
    }).catch(() => {});
  }
  chrome.tabs.onRemoved.addListener(forget);
  chrome.tabs.onReplaced.addListener((_added, removed) => forget(removed));
  chrome.tabs.onDetached.addListener((tabId) => {
    void serial(tabId, () => storage.remove(pendingKey(tabId))).catch(() => {});
  });
  return {
    verifyPanel,
    resume,
    startWebGoal,
    popupSource,
    popupFailure,
    getStartPermission,
    finishStartPermission,
    cancelStartPermission,
  };
})();
