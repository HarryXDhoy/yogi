// Trusted Chrome Debugger CDP input fallback v2.2
// Supports click (left/right/middle, single/double), hover, smooth drag,
// multi-stroke freehand <canvas> drawing (Catmull-Rom smoothing), text insert, and key chords.
const attachedTabs = new Set();

globalThis.chrome?.debugger?.onDetach?.addListener((source) => {
  if (source?.tabId) attachedTabs.delete(source.tabId);
});

globalThis.chrome?.tabs?.onRemoved?.addListener((tabId) => {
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
        buttons: button === 'left' ? 1 : (button === 'right' ? 2 : 4),
        clickCount: c,
      });
      await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', {
        type: 'mouseReleased',
        x: px,
        y: py,
        button,
        buttons: 0,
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
      buttons: 1,
      clickCount: 1,
    });
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x: Math.round(sx + (ex - sx) * t),
        y: Math.round(sy + (ey - sy) * t),
        button: 'left',
        buttons: 1,
      });
      await new Promise((r) => setTimeout(r, 16));
    }
    await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: ex,
      y: ey,
      button: 'left',
      buttons: 0,
      clickCount: 1,
    });
  });
}

// Smoothly interpolates polyline/curve points using Catmull-Rom splines & spacing subdivision
export function interpolateStrokePoints(rawPoints, smooth = true) {
  if (!Array.isArray(rawPoints) || rawPoints.length < 2) return [];
  const pts = rawPoints
    .filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))
    .map((p) => [Number(p[0]), Number(p[1])]);
  if (pts.length < 2) return [];

  const out = [pts[0]];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const dist = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const steps = Math.min(18, Math.max(2, Math.ceil(dist / 12)));

    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      if (smooth && pts.length >= 3) {
        const t2 = t * t;
        const t3 = t2 * t;
        const x = 0.5 * (
          (2 * p1[0]) +
          (-p0[0] + p2[0]) * t +
          (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
          (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3
        );
        const y = 0.5 * (
          (2 * p1[1]) +
          (-p0[1] + p2[1]) * t +
          (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
          (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3
        );
        out.push([x, y]);
      } else {
        out.push([p1[0] + (p2[0] - p1[0]) * t, p1[1] + (p2[1] - p1[1]) * t]);
      }
    }
  }
  return out;
}

export async function cdpDrawStrokes(tabId, strokes, { onPoint } = {}) {
  const validStrokes = (Array.isArray(strokes) ? strokes : [])
    .map((st) => ({
      points: interpolateStrokePoints(st.points || st, st.smooth !== false),
    }))
    .filter((st) => st.points.length >= 2);

  if (!validStrokes.length) return { strokesDrawn: 0, pointsDrawn: 0 };

  let totalPoints = 0;
  return withDebugger(tabId, async (target) => {
    for (const stroke of validStrokes) {
      const pts = stroke.points;
      const [sx, sy] = pts[0];
      await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x: Math.round(sx),
        y: Math.round(sy),
        button: 'none',
      });
      await onPoint?.(sx, sy);
      await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', {
        type: 'mousePressed',
        x: Math.round(sx),
        y: Math.round(sy),
        button: 'left',
        buttons: 1,
        clickCount: 1,
      });

      for (let i = 1; i < pts.length; i++) {
        const [x, y] = pts[i];
        await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', {
          type: 'mouseMoved',
          x: Math.round(x),
          y: Math.round(y),
          button: 'left',
          buttons: 1,
        });
        if (i % 4 === 0 || i === pts.length - 1) {
          await onPoint?.(x, y);
        }
        totalPoints++;
        await new Promise((r) => setTimeout(r, 9));
      }

      const [ex, ey] = pts[pts.length - 1];
      await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', {
        type: 'mouseReleased',
        x: Math.round(ex),
        y: Math.round(ey),
        button: 'left',
        buttons: 0,
        clickCount: 1,
      });
      await new Promise((r) => setTimeout(r, 35));
    }
    return { strokesDrawn: validStrokes.length, pointsDrawn: totalPoints };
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
  const isSelectAll = (modifiers === 4 || modifiers === 2) && rawKey.toLowerCase() === 'a';

  return withDebugger(tabId, async (target) => {
    await chrome.debugger.sendCommand(target, 'Input.dispatchKeyEvent', {
      type: 'keyDown',
      modifiers,
      ...def,
      ...(isSelectAll ? { commands: ['selectAll'] } : {}),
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

function detectIsMacPlatform() {
  try {
    const plat = globalThis.navigator?.userAgentData?.platform || globalThis.navigator?.platform || globalThis.navigator?.userAgent || '';
    return /mac/i.test(String(plat));
  } catch {
    return false;
  }
}

export async function cdpTypeText(tabId, x, y, text, { clearFirst = true, submit = false, isMac = detectIsMacPlatform() } = {}) {
  return withDebugger(tabId, async (target) => {
    await cdpClick(tabId, x, y, { button: 'left', clickCount: 1 });
    await new Promise((r) => setTimeout(r, 30));

    if (clearFirst) {
      await cdpPressKey(tabId, isMac ? 'Meta+a' : 'Control+a');
      await cdpPressKey(tabId, 'Backspace');
    }

    const str = String(text ?? '');
    if (str.length > 0) {
      await chrome.debugger.sendCommand(target, 'Input.insertText', { text: str });
    }

    if (submit) {
      await chrome.debugger.sendCommand(target, 'Input.dispatchKeyEvent', {
        type: 'rawKeyDown',
        windowsVirtualKeyCode: 13,
        key: 'Enter',
        code: 'Enter',
        text: '\r',
      });
      await chrome.debugger.sendCommand(target, 'Input.dispatchKeyEvent', {
        type: 'keyUp',
        windowsVirtualKeyCode: 13,
        key: 'Enter',
        code: 'Enter',
      });
    }
  });
}
