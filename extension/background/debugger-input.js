// Trusted Chrome Debugger CDP input fallback v2.1
// Supports click (left/right/middle, single/double), hover, smooth drag, text insert, and key chords.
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

export async function cdpClick(tabId, x, y, { button = 'left', clickCount = 1 } = {}) {
  const px = Math.round(x);
  const py = Math.round(y);
  return withDebugger(tabId, async (target) => {
    await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: px,
      y: py,
      button: 'none',
    });
    for (let c = 1; c <= clickCount; c++) {
      await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', {
        type: 'mousePressed',
        x: px,
        y: py,
        button,
        clickCount: c,
      });
      await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', {
        type: 'mouseReleased',
        x: px,
        y: py,
        button,
        clickCount: c,
      });
    }
  });
}

export async function cdpHover(tabId, x, y) {
  const px = Math.round(x);
  const py = Math.round(y);
  return withDebugger(tabId, async (target) => {
    await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: px,
      y: py,
      button: 'none',
    });
  });
}

export async function cdpDrag(tabId, fromX, fromY, toX, toY, steps = 10) {
  const sx = Math.round(fromX);
  const sy = Math.round(fromY);
  const ex = Math.round(toX);
  const ey = Math.round(toY);
  return withDebugger(tabId, async (target) => {
    await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: sx,
      y: sy,
      button: 'none',
    });
    await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: sx,
      y: sy,
      button: 'left',
      clickCount: 1,
    });
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x: Math.round(sx + (ex - sx) * t),
        y: Math.round(sy + (ey - sy) * t),
        button: 'left',
      });
      await new Promise((r) => setTimeout(r, 18));
    }
    await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: ex,
      y: ey,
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
  Delete: { key: 'Delete', code: 'Delete', windowsVirtualKeyCode: 46 },
  ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 },
  ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38 },
  ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 },
  ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 },
  Space: { key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ' },
};

export async function cdpPressKey(tabId, combo) {
  const parts = String(combo || 'Enter').split('+').map((p) => p.trim()).filter(Boolean);
  const rawKey = parts[parts.length - 1] || 'Enter';
  let modifiers = 0;
  for (const m of parts.slice(0, -1).map((s) => s.toLowerCase())) {
    if (m === 'alt' || m === 'option') modifiers |= 1;
    else if (m === 'ctrl' || m === 'control') modifiers |= 2;
    else if (m === 'meta' || m === 'cmd' || m === 'command') modifiers |= 4;
    else if (m === 'shift') modifiers |= 8;
  }

  const def = KEY_DEFS[rawKey] || (rawKey.length === 1
    ? { key: rawKey, code: `Key${rawKey.toUpperCase()}`, windowsVirtualKeyCode: rawKey.toUpperCase().charCodeAt(0) }
    : { key: rawKey, code: rawKey });

  return withDebugger(tabId, async (target) => {
    await chrome.debugger.sendCommand(target, 'Input.dispatchKeyEvent', {
      type: 'keyDown',
      modifiers,
      ...def,
    });
    await chrome.debugger.sendCommand(target, 'Input.dispatchKeyEvent', {
      type: 'keyUp',
      modifiers,
      key: def.key,
      code: def.code,
      windowsVirtualKeyCode: def.windowsVirtualKeyCode,
    });
  });
}
