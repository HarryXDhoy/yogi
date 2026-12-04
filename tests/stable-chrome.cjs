const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {existsSync} = require('node:fs');
const {join} = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');

async function until(label, observe, timeout = 20000) {
  const end = Date.now() + timeout;
  do {
    const result = await observe();
    if (result) return result;
    await delay(60);
  } while (Date.now() < end);
  throw Error('Timed out waiting for ' + label);
}

function launch(profile, flags = []) {
  const chrome = process.env.GOOGLE_CHROME_BIN || [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome-stable', '/usr/bin/google-chrome',
    ...[process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]
      .filter(Boolean).map(folder => join(folder, 'Google/Chrome/Application/chrome.exe')),
  ].find(existsSync);
  if (!chrome) throw Error('Set GOOGLE_CHROME_BIN to the installed stable Google Chrome executable.');
  const child = spawn(chrome, ['--user-data-dir=' + profile, '--remote-debugging-pipe',
    '--enable-unsafe-extension-debugging', '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--window-size=1280,900',
    ...flags, 'about:blank'],
  {stdio:['ignore','ignore','ignore','pipe','pipe']});
  const pending = new Map();
  let buffer = '', sequence = 0, onEvent = () => {};
  const stopped = once(child, 'exit').catch(() => {});
  function rejectPending(error) {
    for (const command of pending.values()) command.reject(error);
    pending.clear();
  }
  child.once('error', rejectPending);
  child.once('exit', () => rejectPending(Error('Chrome exited')));
  child.stdio[3].on('error', rejectPending);
  child.stdio[4].setEncoding('utf8').on('data', chunk => {
    buffer += chunk;
    let end;
    while ((end = buffer.indexOf('\0')) !== -1) {
      const message = JSON.parse(buffer.slice(0,end));
      buffer = buffer.slice(end + 1);
      const command = pending.get(message.id);
      if (command) {
        pending.delete(message.id);
        if (message.error) command.reject(Error(command.method + ': ' + message.error.message));
        else command.resolve(message.result);
      } else if (message.method) onEvent(message);
    }
  });
  function send(method, params = {}, sessionId) {
    if (child.exitCode !== null || child.signalCode !== null) return Promise.reject(Error('Chrome exited'));
    return new Promise((resolve, reject) => {
      const id = ++sequence;
      const timer = setTimeout(() => { pending.delete(id); reject(Error('CDP timeout: ' + method)); }, 15000);
      pending.set(id, {method, resolve:v => { clearTimeout(timer); resolve(v); }, reject:e => { clearTimeout(timer); reject(e); }});
      child.stdio[3].write(JSON.stringify({id,method,params,sessionId}) + '\0');
    });
  }
  async function evaluate(sessionId, expression) {
    const {result,exceptionDetails} = await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true},sessionId);
    if (exceptionDetails) throw Error(exceptionDetails.exception?.description || exceptionDetails.text);
    return result.value;
  }
  return {send, evaluate, listen:fn => { onEvent = fn; },
    attach:async id => (await send('Target.attachToTarget',{targetId:id,flatten:true})).sessionId,
    targets:async type => (await send('Target.getTargets',{filter:[{type}]})).targetInfos,
    async close() {
      if (child.pid && child.exitCode === null && child.signalCode === null) {
        const timeout = setTimeout(() => child.kill('SIGKILL'), 2500);
        try { child.kill(); await stopped; } finally { clearTimeout(timeout); }
      }
    },
  };
}

async function readPanel(browser, session, controls, selector='[data-yogi]') {
  let objectId;
  try {
    const {root} = await browser.send('DOM.getDocument',{depth:0},session);
    const {nodeId} = await browser.send('DOM.querySelector',{nodeId:root.nodeId,selector},session);
    if (!nodeId) return null;
    const {node} = await browser.send('DOM.describeNode',{nodeId,depth:1,pierce:true},session);
    if (!node.shadowRoots?.length) return null;
    const {object} = await browser.send('DOM.resolveNode',{backendNodeId:node.shadowRoots[0].backendNodeId},session);
    objectId = object.objectId;
    const state = await browser.send('Runtime.callFunctionOn',{objectId,functionDeclaration:controls.toString(),returnByValue:true},session);
    if (state.exceptionDetails) throw Error(state.exceptionDetails.text);
    return state.result.value;
  } catch (error) {
    if (/Could not find node with given id|No node with given id|Cannot find context with specified id|Cannot find default execution context|Execution context was destroyed|Could not find object with given id/iu.test(error.message)) return null;
    throw error;
  } finally {
    if (objectId) await browser.send('Runtime.releaseObject',{objectId},session).catch(() => {});
  }
}

async function click(browser, session, point) {
  for (const type of ['mousePressed','mouseReleased'])
    await browser.send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1},session);
}

module.exports = {launch, until, readPanel, click};
