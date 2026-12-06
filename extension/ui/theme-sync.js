// Dynamic Character-Color Theme Engine for Yogi v2.5 (WCAG AA + Obsidian Dark Mode Lifting).
// Works in browser <script>, chrome.scripting.executeScript, and Node vm/ESM test sandboxes.
(function initYogiThemeSync(global) {
  const DEFAULT_HEX = '#885cf5';
  const HEX_RE = /^#[0-9a-f]{6}$/i;

  function normalizeHex(hexColor) {
    if (typeof hexColor !== 'string') return DEFAULT_HEX;
    const trimmed = hexColor.trim();
    return HEX_RE.test(trimmed) ? trimmed.toLowerCase() : DEFAULT_HEX;
  }

  function hexToRgb(hexColor) {
    const clean = normalizeHex(hexColor);
    return {
      r: parseInt(clean.slice(1, 3), 16),
      g: parseInt(clean.slice(3, 5), 16),
      b: parseInt(clean.slice(5, 7), 16),
    };
  }

  function hexLuminance(hexColor) {
    const { r, g, b } = hexToRgb(hexColor);
    const toLin = (v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
  }

  function mixHex(hexColor, targetHex, ratio) {
    const a = hexToRgb(hexColor);
    const b = hexToRgb(targetHex);
    const clamp = (n) => Math.max(0, Math.min(255, Math.round(n)));
    const r = clamp(a.r + (b.r - a.r) * ratio);
    const g = clamp(a.g + (b.g - a.g) * ratio);
    const bl = clamp(a.b + (b.b - a.b) * ratio);
    return `#${[r, g, bl].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  }

  function computeAccentPalette(hexColor, { darkMode = false } = {}) {
    const baseHex = normalizeHex(hexColor);
    const isDark = Boolean(darkMode);
    const lum = hexLuminance(baseHex);
    const isObsidian = lum < 0.05;

    if (isObsidian) {
      if (isDark) {
        return {
          accent: '#d6d3ce',
          hover: '#eceae5',
          soft: 'rgba(214, 211, 206, 0.16)',
          border: 'rgba(214, 211, 206, 0.38)',
          glow: 'rgba(214, 211, 206, 0.24)',
          onAccent: '#131211',
          isObsidian: true,
        };
      }
      const { r, g, b } = hexToRgb(baseHex);
      return {
        accent: '#1b1a18',
        hover: '#33312e',
        soft: `rgba(${r}, ${g}, ${b}, 0.12)`,
        border: `rgba(${r}, ${g}, ${b}, 0.34)`,
        glow: `rgba(${r}, ${g}, ${b}, 0.28)`,
        onAccent: '#ffffff',
        isObsidian: true,
      };
    }

    const accent = baseHex;
    const hover = isDark ? mixHex(accent, '#ffffff', 0.16) : mixHex(accent, '#131211', 0.14);
    const { r, g, b } = hexToRgb(accent);
    const soft = `rgba(${r}, ${g}, ${b}, ${isDark ? 0.16 : 0.12})`;
    const border = `rgba(${r}, ${g}, ${b}, ${isDark ? 0.42 : 0.34})`;
    const glow = `rgba(${r}, ${g}, ${b}, ${isDark ? 0.34 : 0.28})`;
    const onAccent = hexLuminance(accent) >= 0.32 ? '#131211' : '#ffffff';

    return {
      accent,
      hover,
      soft,
      border,
      glow,
      onAccent,
      isObsidian: false,
    };
  }

  function resolveThemeIsDark(themePref) {
    if (themePref === 'dark') return true;
    if (themePref === 'light') return false;
    try {
      return Boolean(global.matchMedia?.('(prefers-color-scheme: dark)')?.matches);
    } catch {
      return false;
    }
  }

  function applyAccentTheme(rootEl, hexColor, { darkMode } = {}) {
    let themePref = 'system';
    if (darkMode === undefined) {
      try {
        themePref = rootEl?.getAttribute?.('data-theme') || 'system';
      } catch {
        themePref = 'system';
      }
    }
    const resolvedDark = darkMode !== undefined
      ? Boolean(darkMode)
      : resolveThemeIsDark(themePref);
    const palette = computeAccentPalette(hexColor, { darkMode: resolvedDark });

    try {
      const styleObj = rootEl?.style;
      if (styleObj && typeof styleObj.setProperty === 'function') {
        styleObj.setProperty('--gb-accent-yogi', palette.accent);
        styleObj.setProperty('--gb-accent-yogi-hover', palette.hover);
        styleObj.setProperty('--gb-accent-yogi-soft', palette.soft);
        styleObj.setProperty('--gb-accent-yogi-border', palette.border);
        styleObj.setProperty('--gb-accent-yogi-glow', palette.glow);
        styleObj.setProperty('--gb-accent-on-yogi', palette.onAccent);
      }
    } catch {}

    return palette;
  }

  global.YogiThemeSync = Object.freeze({
    computeAccentPalette,
    resolveThemeIsDark,
    applyAccentTheme,
  });
})(globalThis);
