// Trusted Chrome Debugger CDP input fallback for stubborn React/SPA/Shadow controls.
const attachedTabs = new Set();

chrome.debugger?.onDetach?.addListener((source) => {
  if (source?.tabId) attachedTabs.delete(source.tabId);
});

chrome.tabs?.onRemoved?.addListener((tabId) => {
  attachedTabs.delete(tabId);
});

async function withDebugger(tabId, fn) {
  const target = { tabId };
  let didAttach = false;
  try {
    if (!attachedTabs.has(tabId)) {
      await chrome.debugger.attach(target, '1.3');
      attachedTabs.add(tabId);
      didAttach = true;
    }
    return await fn(target);
  } finally {
    if (didAttach && attachedTabs.has(tabId)) {
      attachedTabs.delete(tabId);
      await chrome.debugger.detach(target).catch(() => {});
    }
  }
}

export async function cdpClick(tabId, x, y) {
  const px = Math.round(x);
  const py = Math.round(y);
  return withDebugger(tabId, async (target) => {
    await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: px,
      y: py,
      button: 'none',
    });
    await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: px,
      y: py,
      button: 'left',
      clickCount: 1,
    });
    await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: px,
      y: py,
      button: 'left',
      clickCount: 1,
    });
  });
}

export async function cdpInsertText(tabId, text) {
  return withDebugger(tabId, async (target) => {
    await chrome.debugger.sendCommand(target, 'Input.insertText', { text: String(text) });
  });
}

const KEY_DEFS = {
  Enter: { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' },
  Escape: { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 },
  Tab: { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 },
  Backspace: { key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 },
  ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 },
  ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38 },
  Space: { key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ' },
};

export async function cdpPressKey(tabId, combo) {
  const def = KEY_DEFS[combo] || { key: combo, code: combo };
  return withDebugger(tabId, async (target) => {
    await chrome.debugger.sendCommand(target, 'Input.dispatchKeyEvent', {
      type: 'keyDown',
      ...def,
    });
    await chrome.debugger.sendCommand(target, 'Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: def.key,
      code: def.code,
      windowsVirtualKeyCode: def.windowsVirtualKeyCode,
    });
  });
}
