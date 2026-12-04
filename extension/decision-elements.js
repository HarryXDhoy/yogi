// Inspect only elements issued by Yogi's content script in this observation.
// The page's main world, other extensions and child frames cannot supply handles.
(() => {
  const busy = new Set();
  const unavailable = () => Object.assign(Error(globalThis.YogiI18n?.text('Chrome에서 작업 요소를 확인하지 못했어요. 현재 탭에서 다시 시도해 주세요.') || 'Could not read the task elements in Chrome.'), {code:'debugger_unavailable'});
  const flags = ['checked','expanded','pressed','selected','readonly','required','disabled'];

  async function read(sender, observationId, ids, verifyDocument) {
    if (typeof observationId !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu.test(observationId) ||
        !Array.isArray(ids) || ids.length > 100 || new Set(ids).size !== ids.length ||
        !ids.every(id => typeof id === 'string' && /^\d{1,16}$/u.test(id))) throw unavailable();
    const target = {tabId:sender.tab.id};
    if (busy.has(target.tabId)) throw unavailable();
    busy.add(target.tabId);
    const contexts = new Map();
    const ownOrigin = 'chrome-extension://' + chrome.runtime.id;
    let attached = false, detached = false;
    function onEvent(source, method, params) {
      if (source.tabId !== target.tabId || source.sessionId) return;
      if (method === 'Runtime.executionContextCreated') {
        const ctx = params.context;
        if (ctx.origin === ownOrigin && ctx.auxData?.type === 'isolated' && ctx.auxData.isDefault === false)
          contexts.set(ctx.id, ctx);
      } else if (method === 'Runtime.executionContextDestroyed') contexts.delete(params.executionContextId);
      else if (method === 'Runtime.executionContextsCleared') contexts.clear();
    }
    function onDetach(source) { if (source.tabId === target.tabId && !source.sessionId) detached = true; }
    const command = (method, params = {}) => {
      if (detached) throw unavailable();
      return chrome.debugger.sendCommand(target, method, params);
    };
    chrome.debugger.onEvent.addListener(onEvent);
    chrome.debugger.onDetach.addListener(onDetach);
    try {
      await verifyDocument();
      // The tab lock covers attach through detach, including two overlapping runs.
      await chrome.debugger.attach(target, '1.3');
      attached = true;
      const tree = await command('Page.getFrameTree');
      const top = tree.frameTree.frame;
      if (top.url + (top.urlFragment || '') !== sender.url) throw unavailable();
      await command('Runtime.enable');
      const context = [...contexts.values()].find(ctx => ctx.auxData.frameId === top.id);
      if (!context?.uniqueId) throw unavailable();
      const expression = `globalThis.YogiPageAgent?.decisionNodes(${JSON.stringify(observationId)},${JSON.stringify(ids)})`;
      const {result, exceptionDetails} = await command('Runtime.evaluate', {expression, uniqueContextId:context.uniqueId, objectGroup:'yogi-decision'});
      if (exceptionDetails || !result?.objectId || result.subtype !== 'array') throw unavailable();
      const handles = await command('Runtime.getProperties', {objectId:result.objectId, ownProperties:true});
      const nodes = handles.result.filter(property => /^\d+$/u.test(property.name) && property.value?.subtype === 'node');
      const rows = [];
      // Limit CDP concurrency on dense pages. Values and arbitrary accessible text stay local.
      for (let start = 0; start < nodes.length; start += 8) {
        const group = await Promise.all(nodes.slice(start,start + 8).map(async property => {
          let tree;
          try {
            tree = await command('Accessibility.getPartialAXTree', {objectId:property.value.objectId, fetchRelatives:false});
          } catch (err) {
            if (/could not find node|no node with given id|node is detached/iu.test(err.message)) return null;
            throw err;
          }
          const node = tree.nodes?.[0];
          if (!Number.isSafeInteger(node?.backendDOMNodeId) || node.backendDOMNodeId <= 0) return null;
          const states = {};
          for (const {name,value} of node.properties || []) {
            if (flags.includes(name) && [true,false,'true','false','mixed'].includes(value?.value)) states[name] = String(value.value);
          }
          const role = String(node.role?.value || '');
          return {id:ids[Number(property.name)], nodeId:node.backendDOMNodeId, role:/^[a-zA-Z]{1,32}$/u.test(role) ? role : '', states};
        }));
        rows.push(...group.filter(Boolean));
      }
      await verifyDocument();
      if (detached) throw unavailable();
      return rows;
    } catch {
      throw unavailable();
    } finally {
      try { if (attached && !detached) await chrome.debugger.detach(target).catch(()=>{}); }
      finally {
        chrome.debugger.onEvent.removeListener(onEvent);
        chrome.debugger.onDetach.removeListener(onDetach);
        busy.delete(target.tabId);
      }
    }
  }
  globalThis.YogiDecisionElements = Object.freeze({read});
})();
