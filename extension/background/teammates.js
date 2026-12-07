// Persistent Grok-Bot Teammate Registry (v2.4).
// Stored in chrome.storage.local under 'yogiTeammates', keeping Slot 0 ('tm_default')
// synced with chrome.storage.sync.yogiCharacter.

export const TEAMMATES_STORAGE_KEY = 'yogiTeammates';
export const DEFAULT_TEAMMATE_ID = 'tm_default';

const HEX_RE = /^#[0-9a-f]{6}$/i;
const FREE_COLORS = Object.freeze(['#885cf5', '#52c47c', '#4080ff', '#1b1a18']);
const PRO_COLORS = Object.freeze(['#4fbba8', '#f97316', '#ef4444', '#f59e0b', '#d9468f']);
const ALL_PALETTE_COLORS = Object.freeze([
  '#885cf5',
  '#4fbba8',
  '#4080ff',
  '#f97316',
  '#ef4444',
  '#f59e0b',
  '#52c47c',
  '#d9468f',
  '#1b1a18',
]);
const LEGACY_FREE_COLOR_MAP = Object.freeze({
  '#111110': '#1b1a18',
  '#1084fe': '#4080ff',
  '#00c853': '#52c47c',
});
const VALID_SHAPES = Object.freeze(['cursor', 'orb', 'clover', 'bean', 'squircle', 'dome']);
const VALID_SHAPE_SET = new Set(VALID_SHAPES);
export const DEFAULT_SHAPE_NAMES = Object.freeze({
  cursor: Object.freeze({ ko: '요기', en: 'Yogi' }),
  orb: Object.freeze({ ko: '여기', en: 'Yeogi' }),
  clover: Object.freeze({ ko: '거기', en: 'Geogi' }),
  bean: Object.freeze({ ko: '저기', en: 'Jeogi' }),
  squircle: Object.freeze({ ko: '조기', en: 'Jogi' }),
  dome: Object.freeze({ ko: '어디', en: 'Eodi' }),
});

export function getDefaultNameForShape(shape = 'cursor', locale = 'ko') {
  const key = shape === 'dot' ? 'orb' : (VALID_SHAPE_SET.has(shape) ? shape : 'cursor');
  const entry = DEFAULT_SHAPE_NAMES[key] || DEFAULT_SHAPE_NAMES.cursor;
  return locale === 'en' ? entry.en : entry.ko;
}
const VALID_EYES = new Set(['classic', 'happy', 'wink', 'star', 'dot']);
const FREE_ACCESSORIES = Object.freeze(['none', 'glasses', 'sprout', 'ribbon']);
const PRO_ACCESSORIES = Object.freeze(['cap', 'sparkles', 'halo', 'crown', 'headphones', 'sunglasses', 'beret', 'flower', 'wizard']);
const ALL_ACCESSORIES = new Set([...FREE_ACCESSORIES, ...PRO_ACCESSORIES]);
const VALID_PERSONAS = new Set(['warm_polite', 'friendly_casual', 'concise_pro', 'energetic_coach']);
const VALID_TAB_GROUP_COLORS = new Set(['grey', 'blue', 'red', 'yellow', 'green', 'pink', 'purple', 'cyan', 'orange']);

export const TEAMMATE_PRESETS = Object.freeze([
  Object.freeze({
    slot: 0,
    color: '#885cf5',
    shape: 'cursor',
    eyes: 'classic',
    accessory: 'none',
    tabGroupColor: 'purple',
    nameKo: '요기',
    nameEn: 'Yogi',
    roleKo: '기본 어시스턴트',
    roleEn: 'Primary Assistant',
  }),
  Object.freeze({
    slot: 1,
    color: '#4fbba8',
    shape: 'clover',
    eyes: 'happy',
    accessory: 'none',
    tabGroupColor: 'cyan',
    nameKo: '리서치 요기',
    nameEn: 'Research Yogi',
    roleKo: '웹 조사 및 표 정리',
    roleEn: 'Web Research & Tables',
  }),
  Object.freeze({
    slot: 2,
    color: '#4080ff',
    shape: 'squircle',
    eyes: 'classic',
    accessory: 'none',
    tabGroupColor: 'blue',
    nameKo: '정리 요기',
    nameEn: 'Docs Yogi',
    roleKo: '문서·요약·파일 정리',
    roleEn: 'Docs, Summaries & Files',
  }),
  Object.freeze({
    slot: 3,
    color: '#f97316',
    shape: 'bean',
    eyes: 'wink',
    accessory: 'none',
    tabGroupColor: 'orange',
    nameKo: '쇼핑 요기',
    nameEn: 'Shop Yogi',
    roleKo: '가격·리뷰 비교',
    roleEn: 'Price & Review Compare',
  }),
  Object.freeze({
    slot: 4,
    color: '#ef4444',
    shape: 'orb',
    eyes: 'star',
    accessory: 'none',
    tabGroupColor: 'red',
    nameKo: '크리에이터 요기',
    nameEn: 'Creative Yogi',
    roleKo: '이미지·콘텐츠 제작',
    roleEn: 'Image & Content Creation',
  }),
  Object.freeze({
    slot: 5,
    color: '#f59e0b',
    shape: 'dome',
    eyes: 'classic',
    accessory: 'none',
    tabGroupColor: 'yellow',
    nameKo: '데이터 요기',
    nameEn: 'Data Yogi',
    roleKo: '스프레드시트·차트 분석',
    roleEn: 'Spreadsheets & Charts',
  }),
]);

let writeMutex = Promise.resolve();

function serializeWrite(fn) {
  const next = writeMutex.then(fn, fn);
  writeMutex = next.catch(() => {});
  return next;
}

function detectLocale(explicitLocale) {
  if (explicitLocale === 'en' || explicitLocale === 'ko') return explicitLocale;
  const uiLang = globalThis.chrome?.i18n?.getUILanguage?.() || globalThis.navigator?.language || 'en';
  return /^ko\b/i.test(uiLang) ? 'ko' : 'en';
}

function normalizeShape(rawShape, fallback = 'cursor') {
  if (rawShape === 'dot') return 'orb';
  return VALID_SHAPE_SET.has(rawShape) ? rawShape : fallback;
}

function normalizeHexColor(rawColor, { isProOrMax = true, fallback = '#885cf5' } = {}) {
  let color = typeof rawColor === 'string' && HEX_RE.test(rawColor.trim())
    ? rawColor.trim().toLowerCase()
    : fallback;
  if (Object.hasOwn(LEGACY_FREE_COLOR_MAP, color)) {
    color = LEGACY_FREE_COLOR_MAP[color];
  }
  if (!isProOrMax && !FREE_COLORS.includes(color)) {
    color = '#885cf5';
  }
  return color;
}

function normalizeAccessory(rawAccessory, { isProOrMax = true, fallback = 'none' } = {}) {
  let accessory = ALL_ACCESSORIES.has(rawAccessory) ? rawAccessory : fallback;
  if (!isProOrMax && !FREE_ACCESSORIES.includes(accessory)) {
    accessory = 'none';
  }
  return accessory;
}

function normalizeEyes(rawEyes, fallback = 'classic') {
  return VALID_EYES.has(rawEyes) ? rawEyes : fallback;
}

function normalizePersona(rawPersona, fallback = 'warm_polite') {
  return VALID_PERSONAS.has(rawPersona) ? rawPersona : fallback;
}

export function mapHexToTabGroupColor(hex, fallback = 'purple') {
  if (typeof hex !== 'string') return fallback;
  const c = hex.toLowerCase();
  if (c === '#885cf5') return 'purple';
  if (c === '#4fbba8') return 'cyan';
  if (c === '#4080ff' || c === '#1084fe') return 'blue';
  if (c === '#52c47c' || c === '#00c853') return 'green';
  if (c === '#f97316') return 'orange';
  if (c === '#ef4444') return 'red';
  if (c === '#f59e0b') return 'yellow';
  if (c === '#d9468f') return 'pink';
  if (c === '#1b1a18' || c === '#111110') return 'grey';
  return fallback;
}

export function getTeammateCapForPlan(plan) {
  if (plan === 'max') return 6;
  if (plan === 'pro') return 2;
  return 1;
}

export function getConcurrencyCapForPlan(plan) {
  if (plan === 'max') return 6;
  if (plan === 'pro') return 2;
  return 1;
}

export function getSavedTeammateCapForPlan(plan) {
  if (plan === 'pro' || plan === 'max') return Infinity;
  return 1;
}

export function pickDistinctAppearance(existingTeammates = [], preferred = {}) {
  const existing = Array.isArray(existingTeammates) ? existingTeammates.filter(Boolean) : [];
  const usedPairs = new Set();
  const usedColors = new Set();
  const usedShapes = new Set();

  for (const tm of existing) {
    const c = typeof tm.color === 'string' && HEX_RE.test(tm.color) ? tm.color.toLowerCase() : null;
    const s = tm.shape === 'dot' ? 'orb' : (VALID_SHAPE_SET.has(tm.shape) ? tm.shape : null);
    if (c) usedColors.add(c);
    if (s) usedShapes.add(s);
    if (c && s) usedPairs.add(`${c}|${s}`);
  }

  const pref = preferred && typeof preferred === 'object' ? preferred : {};
  const explicitColor = typeof pref.color === 'string' && HEX_RE.test(pref.color.trim())
    ? pref.color.trim().toLowerCase()
    : null;
  const explicitShape = pref.shape === 'dot'
    ? 'orb'
    : (VALID_SHAPE_SET.has(pref.shape) ? pref.shape : null);

  const rawSlot = Number.isInteger(pref.slot) && pref.slot >= 0 ? pref.slot : 1;
  const slotIdx = rawSlot === 0 ? 0 : (((rawSlot - 1) % (TEAMMATE_PRESETS.length - 1)) + 1);
  const slotPreset = TEAMMATE_PRESETS[slotIdx] || TEAMMATE_PRESETS[1];

  const eyes = normalizeEyes(pref.eyes, slotPreset.eyes);
  const accessory = normalizeAccessory(pref.accessory, { isProOrMax: true, fallback: slotPreset.accessory });

  // Build ordered preset scan starting at requested slot (preferring secondary slots 1..5 before 0)
  const orderedPresets = [];
  const seenSlots = new Set();
  const scanOrder = [slotIdx, 1, 2, 3, 4, 5, 0];
  for (const idx of scanOrder) {
    if (idx >= 0 && idx < TEAMMATE_PRESETS.length && !seenSlots.has(idx)) {
      seenSlots.add(idx);
      orderedPresets.push(TEAMMATE_PRESETS[idx]);
    }
  }

  // Case 1: Caller explicitly chose both color and shape
  if (explicitColor && explicitShape) {
    return {
      color: explicitColor,
      shape: explicitShape,
      eyes,
      accessory,
      tabGroupColor: VALID_TAB_GROUP_COLORS.has(pref.tabGroupColor)
        ? pref.tabGroupColor
        : mapHexToTabGroupColor(explicitColor, slotPreset.tabGroupColor),
    };
  }

  // Case 2: Caller explicitly chose color only -> pick a distinct shape
  if (explicitColor && !explicitShape) {
    let chosenShape = null;
    for (const p of orderedPresets) {
      if (!usedShapes.has(p.shape) && !usedPairs.has(`${explicitColor}|${p.shape}`)) {
        chosenShape = p.shape;
        break;
      }
    }
    if (!chosenShape) {
      for (const s of VALID_SHAPES) {
        if (!usedPairs.has(`${explicitColor}|${s}`)) {
          chosenShape = s;
          break;
        }
      }
    }
    chosenShape = chosenShape || slotPreset.shape;
    return {
      color: explicitColor,
      shape: chosenShape,
      eyes,
      accessory,
      tabGroupColor: VALID_TAB_GROUP_COLORS.has(pref.tabGroupColor)
        ? pref.tabGroupColor
        : mapHexToTabGroupColor(explicitColor, slotPreset.tabGroupColor),
    };
  }

  // Case 3: Caller explicitly chose shape only -> pick a distinct color
  if (!explicitColor && explicitShape) {
    let chosenColor = null;
    for (const p of orderedPresets) {
      if (!usedColors.has(p.color) && !usedPairs.has(`${p.color}|${explicitShape}`)) {
        chosenColor = p.color;
        break;
      }
    }
    if (!chosenColor) {
      for (const c of ALL_PALETTE_COLORS) {
        if (!usedPairs.has(`${c}|${explicitShape}`)) {
          chosenColor = c;
          break;
        }
      }
    }
    chosenColor = chosenColor || slotPreset.color;
    return {
      color: chosenColor,
      shape: explicitShape,
      eyes,
      accessory,
      tabGroupColor: VALID_TAB_GROUP_COLORS.has(pref.tabGroupColor)
        ? pref.tabGroupColor
        : mapHexToTabGroupColor(chosenColor, slotPreset.tabGroupColor),
    };
  }

  // Case 4: Automatic distinct selection — never duplicate Slot 0 or any existing teammate!
  // Pass A: neither color nor shape is already used
  for (const p of orderedPresets) {
    if (!usedColors.has(p.color) && !usedShapes.has(p.shape)) {
      return {
        color: p.color,
        shape: p.shape,
        eyes: VALID_EYES.has(pref.eyes) ? pref.eyes : p.eyes,
        accessory,
        tabGroupColor: p.tabGroupColor,
      };
    }
  }

  // Pass B: unused (color, shape) pair among presets, preferring unused color
  for (const p of orderedPresets) {
    if (!usedColors.has(p.color) && !usedPairs.has(`${p.color}|${p.shape}`)) {
      return {
        color: p.color,
        shape: p.shape,
        eyes: VALID_EYES.has(pref.eyes) ? pref.eyes : p.eyes,
        accessory,
        tabGroupColor: p.tabGroupColor,
      };
    }
  }

  // Pass C: any unused color paired with an unused shape
  for (const c of ALL_PALETTE_COLORS) {
    if (usedColors.has(c)) continue;
    for (const p of orderedPresets) {
      if (!usedShapes.has(p.shape) && !usedPairs.has(`${c}|${p.shape}`)) {
        return {
          color: c,
          shape: p.shape,
          eyes: VALID_EYES.has(pref.eyes) ? pref.eyes : p.eyes,
          accessory,
          tabGroupColor: mapHexToTabGroupColor(c, p.tabGroupColor),
        };
      }
    }
  }

  // Pass D: any unused (color, shape) pair across presets
  for (const p of orderedPresets) {
    if (!usedPairs.has(`${p.color}|${p.shape}`)) {
      return {
        color: p.color,
        shape: p.shape,
        eyes: VALID_EYES.has(pref.eyes) ? pref.eyes : p.eyes,
        accessory,
        tabGroupColor: p.tabGroupColor,
      };
    }
  }

  // Pass E: guaranteed fallback across full color x shape grid (cycling by slot when > 54)
  const offset = rawSlot > 0 ? rawSlot - 1 : 0;
  for (let i = 0; i < ALL_PALETTE_COLORS.length; i++) {
    const c = ALL_PALETTE_COLORS[(i + offset) % ALL_PALETTE_COLORS.length];
    for (let j = 0; j < VALID_SHAPES.length; j++) {
      const s = VALID_SHAPES[(j + offset) % VALID_SHAPES.length];
      if (!usedPairs.has(`${c}|${s}`)) {
        return {
          color: c,
          shape: s,
          eyes,
          accessory,
          tabGroupColor: mapHexToTabGroupColor(c, slotPreset.tabGroupColor),
        };
      }
    }
  }

  const cycleColor = ALL_PALETTE_COLORS[offset % ALL_PALETTE_COLORS.length];
  const cycleShape = VALID_SHAPES[offset % VALID_SHAPES.length];
  return {
    color: cycleColor,
    shape: cycleShape,
    eyes,
    accessory,
    tabGroupColor: mapHexToTabGroupColor(cycleColor, slotPreset.tabGroupColor),
  };
}

function buildDefaultTeammate(existingDefault = null, character = null, { isProOrMax = false, locale = 'ko' } = {}) {
  const lang = detectLocale(locale);
  const preset = TEAMMATE_PRESETS[0];
  const now = Date.now();
  const srcChar = character && typeof character === 'object' ? character : null;

  const rawColor = srcChar?.color ?? existingDefault?.color ?? preset.color;
  const rawShape = srcChar?.shape ?? existingDefault?.shape ?? preset.shape;
  const rawEyes = srcChar?.eyes ?? existingDefault?.eyes ?? preset.eyes;
  const rawAccessory = srcChar?.accessory ?? existingDefault?.accessory ?? preset.accessory;
  const rawPersona = srcChar?.persona ?? existingDefault?.persona ?? 'warm_polite';

  const color = normalizeHexColor(rawColor, { isProOrMax, fallback: preset.color });
  const shape = normalizeShape(rawShape, preset.shape);
  const eyes = normalizeEyes(rawEyes, preset.eyes);
  const accessory = normalizeAccessory(rawAccessory, { isProOrMax, fallback: preset.accessory });
  const persona = normalizePersona(rawPersona, 'warm_polite');

  const charName = typeof srcChar?.name === 'string' ? srcChar.name.trim().slice(0, 20) : '';
  const defaultName = lang === 'en' ? preset.nameEn : preset.nameKo;
  const name = charName || (typeof existingDefault?.name === 'string' && existingDefault.name.trim()
    ? existingDefault.name.trim().slice(0, 20)
    : defaultName);

  const instructions = srcChar && Object.prototype.hasOwnProperty.call(srcChar, 'customBio')
    ? String(srcChar.customBio || '').trim().slice(0, 240)
    : String(existingDefault?.instructions || '').trim().slice(0, 240);

  const role = typeof existingDefault?.role === 'string' && existingDefault.role.trim()
    ? existingDefault.role.trim().slice(0, 60)
    : (lang === 'en' ? preset.roleEn : preset.roleKo);

  const useCustomPet = Boolean(isProOrMax && (srcChar ? srcChar.useCustomPet : existingDefault?.useCustomPet));
  const customPetId = useCustomPet
    ? (typeof (srcChar?.customPetId ?? existingDefault?.customPetId) === 'string'
      ? (srcChar?.customPetId ?? existingDefault?.customPetId)
      : null)
    : null;

  return {
    id: DEFAULT_TEAMMATE_ID,
    slot: 0,
    name,
    role,
    instructions,
    persona,
    shape,
    color,
    eyes,
    accessory,
    tabGroupColor: mapHexToTabGroupColor(color, preset.tabGroupColor),
    pinned: Boolean(existingDefault?.pinned),
    isDefault: true,
    lastTaskId: existingDefault?.lastTaskId || null,
    lastTabId: Number.isInteger(existingDefault?.lastTabId) ? existingDefault.lastTabId : null,
    ...(useCustomPet ? { useCustomPet: true, customPetId } : { useCustomPet: false, customPetId: null }),
    createdAt: Number.isFinite(existingDefault?.createdAt) ? existingDefault.createdAt : now,
    updatedAt: Number.isFinite(existingDefault?.updatedAt) ? existingDefault.updatedAt : now,
  };
}

function normalizeStoredTeammate(raw, { isProOrMax = false, locale = 'ko' } = {}) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.id === DEFAULT_TEAMMATE_ID || raw.isDefault === true) {
    return buildDefaultTeammate(raw, null, { isProOrMax, locale });
  }
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : null;
  if (!id) return null;

  const slot = Number.isInteger(raw.slot) && raw.slot >= 1 ? raw.slot : 1;
  const presetIdx = ((slot - 1) % (TEAMMATE_PRESETS.length - 1)) + 1;
  const preset = TEAMMATE_PRESETS[presetIdx] || TEAMMATE_PRESETS[1];
  const lang = detectLocale(locale);
  const now = Date.now();
  // Secondary teammates belong to Pro/Max and retain their distinct palette colors
  const color = normalizeHexColor(raw.color, { isProOrMax: true, fallback: preset.color });
  const shape = normalizeShape(raw.shape, preset.shape);
  const eyes = normalizeEyes(raw.eyes, preset.eyes);
  const accessory = normalizeAccessory(raw.accessory, { isProOrMax: true, fallback: preset.accessory });
  const tabGroupColor = VALID_TAB_GROUP_COLORS.has(raw.tabGroupColor)
    ? raw.tabGroupColor
    : mapHexToTabGroupColor(color, preset.tabGroupColor);

  return {
    id,
    slot,
    name: typeof raw.name === 'string' && raw.name.trim()
      ? raw.name.trim().slice(0, 24)
      : (lang === 'en' ? preset.nameEn : preset.nameKo),
    role: typeof raw.role === 'string' ? raw.role.trim().slice(0, 60) : (lang === 'en' ? preset.roleEn : preset.roleKo),
    instructions: typeof raw.instructions === 'string' ? raw.instructions.trim().slice(0, 320) : '',
    persona: normalizePersona(raw.persona, 'warm_polite'),
    shape,
    color,
    eyes,
    accessory,
    tabGroupColor,
    pinned: Boolean(raw.pinned),
    isDefault: false,
    lastTaskId: typeof raw.lastTaskId === 'string' ? raw.lastTaskId : null,
    lastTabId: Number.isInteger(raw.lastTabId) ? raw.lastTabId : null,
    createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : now,
    updatedAt: Number.isFinite(raw.updatedAt) ? raw.updatedAt : now,
  };
}

function sortTeammates(list) {
  return [...list].sort((a, b) => {
    if (a.isDefault && !b.isDefault) return -1;
    if (!a.isDefault && b.isDefault) return 1;
    if (a.pinned && !b.pinned) return -1;
    if (!a.pinned && b.pinned) return 1;
    return (a.slot ?? 99) - (b.slot ?? 99);
  });
}

async function readStorageDefaults({ primaryCharacter, isProOrMax, locale } = {}) {
  let resolvedCharacter = primaryCharacter;
  let resolvedPaid = isProOrMax;
  let resolvedLocale = locale;

  if (resolvedCharacter === undefined || resolvedLocale === undefined) {
    try {
      const sync = await chrome.storage?.sync?.get?.(['yogiCharacter', 'locale']);
      if (resolvedCharacter === undefined) resolvedCharacter = sync?.yogiCharacter || null;
      if (resolvedLocale === undefined && (sync?.locale === 'en' || sync?.locale === 'ko')) {
        resolvedLocale = sync.locale;
      }
    } catch {}
  }

  if (resolvedPaid === undefined) {
    try {
      const local = await chrome.storage?.local?.get?.(['yogiPlanIsPaid']);
      resolvedPaid = Boolean(local?.yogiPlanIsPaid);
    } catch {
      resolvedPaid = false;
    }
  }

  return {
    primaryCharacter: resolvedCharacter || null,
    isProOrMax: Boolean(resolvedPaid),
    locale: detectLocale(resolvedLocale),
  };
}

async function readRawStoredList() {
  try {
    const res = await chrome.storage?.local?.get?.(TEAMMATES_STORAGE_KEY);
    return Array.isArray(res?.[TEAMMATES_STORAGE_KEY]) ? res[TEAMMATES_STORAGE_KEY] : null;
  } catch {
    return null;
  }
}

async function writeStoredList(list) {
  const sorted = sortTeammates(list);
  try {
    await chrome.storage?.local?.set?.({ [TEAMMATES_STORAGE_KEY]: sorted });
  } catch {}
  return sorted;
}

export async function listTeammates({ primaryCharacter, isProOrMax, locale } = {}) {
  const opts = await readStorageDefaults({ primaryCharacter, isProOrMax, locale });
  const rawList = await readRawStoredList();

  const byId = new Map();
  let existingDefault = null;

  if (Array.isArray(rawList)) {
    for (const item of rawList) {
      if (!item || typeof item !== 'object') continue;
      if (item.id === DEFAULT_TEAMMATE_ID || item.isDefault === true) {
        existingDefault = item;
        continue;
      }
      const norm = normalizeStoredTeammate(item, opts);
      if (norm && !byId.has(norm.id)) {
        byId.set(norm.id, norm);
      }
    }
  }

  const slot0 = buildDefaultTeammate(existingDefault, opts.primaryCharacter, opts);
  const merged = sortTeammates([slot0, ...byId.values()]);

  if (!rawList || !existingDefault) {
    await writeStoredList(merged);
  }
  return merged;
}

export async function getTeammate(id, opts = {}) {
  if (!id || typeof id !== 'string') return null;
  const list = await listTeammates(opts);
  return list.find((t) => t.id === id) || null;
}

export async function syncPrimaryTeammateFromCharacter(character, { isProOrMax, locale } = {}) {
  return serializeWrite(async () => {
    const opts = await readStorageDefaults({ primaryCharacter: character, isProOrMax, locale });
    const rawList = (await readRawStoredList()) || [];
    const existingDefault = rawList.find((t) => t && (t.id === DEFAULT_TEAMMATE_ID || t.isDefault === true)) || null;
    const others = rawList
      .filter((t) => t && t.id !== DEFAULT_TEAMMATE_ID && t.isDefault !== true)
      .map((t) => normalizeStoredTeammate(t, opts))
      .filter(Boolean);

    const updatedDefault = buildDefaultTeammate(existingDefault, character || null, opts);
    updatedDefault.updatedAt = Date.now();

    await writeStoredList([updatedDefault, ...others]);
    return updatedDefault;
  });
}

export async function createTeammate(input = {}, { plan = 'free', isProOrMax, locale } = {}) {
  return serializeWrite(async () => {
    const normalizedPlan = plan === 'max' ? 'max' : (plan === 'pro' ? 'pro' : 'free');
    const savedCap = getSavedTeammateCapForPlan(normalizedPlan);
    const concurrencyCap = getConcurrencyCapForPlan(normalizedPlan);
    const effectivePaid = Boolean(isProOrMax ?? (normalizedPlan === 'pro' || normalizedPlan === 'max'));
    const lang = detectLocale(locale);

    const existing = await listTeammates({ isProOrMax: effectivePaid, locale: lang });
    if (existing.length >= savedCap) {
      const msg = lang === 'en'
        ? 'Free includes 1 Yogi teammate. Upgrade to Pro or Max to create unlimited saved teammates.'
        : '무료 플랜은 기본 요기 1명까지 이용할 수 있어요. Pro·Max로 업그레이드하면 나만의 팀메이트를 무제한으로 추가할 수 있어요.';
      const err = new Error(msg);
      err.code = 'paywall_required';
      err.feature = 'teammates';
      err.plan = normalizedPlan;
      err.cap = savedCap;
      err.savedCap = savedCap;
      err.concurrencyCap = concurrencyCap;
      err.requiresUpgrade = true;
      throw err;
    }

    const usedSlots = new Set(existing.map((t) => t.slot));
    let nextSlot = 1;
    while (usedSlots.has(nextSlot)) {
      nextSlot += 1;
    }

    const presetIdx = ((nextSlot - 1) % (TEAMMATE_PRESETS.length - 1)) + 1;
    const preset = TEAMMATE_PRESETS[presetIdx] || TEAMMATE_PRESETS[1];
    const src = input && typeof input === 'object' ? input : {};
    const appearance = pickDistinctAppearance(existing, {
      slot: nextSlot,
      color: src.color,
      shape: src.shape,
      eyes: src.eyes,
      accessory: src.accessory,
      tabGroupColor: src.tabGroupColor,
    });

    const now = Date.now();
    const rawId = typeof crypto?.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 8)
      : Math.random().toString(16).slice(2, 10);

    const baseDefaultName = lang === 'en' ? preset.nameEn : preset.nameKo;
    const fallbackName = nextSlot < TEAMMATE_PRESETS.length
      ? baseDefaultName
      : `${baseDefaultName} ${nextSlot}`.slice(0, 24);

    const teammate = {
      id: `tm_${rawId}`,
      slot: nextSlot,
      name: typeof src.name === 'string' && src.name.trim()
        ? src.name.trim().slice(0, 24)
        : fallbackName,
      role: typeof src.role === 'string' && src.role.trim()
        ? src.role.trim().slice(0, 60)
        : (lang === 'en' ? preset.roleEn : preset.roleKo),
      instructions: typeof src.instructions === 'string' ? src.instructions.trim().slice(0, 320) : '',
      persona: normalizePersona(src.persona, 'warm_polite'),
      shape: appearance.shape,
      color: appearance.color,
      eyes: appearance.eyes,
      accessory: appearance.accessory,
      tabGroupColor: appearance.tabGroupColor,
      pinned: Boolean(src.pinned),
      isDefault: false,
      lastTaskId: null,
      lastTabId: null,
      createdAt: now,
      updatedAt: now,
    };

    await writeStoredList([...existing, teammate]);
    return teammate;
  });
}

export async function updateTeammate(id, patch = {}, { isProOrMax = false, locale } = {}) {
  return serializeWrite(async () => {
    if (!id || typeof id !== 'string') {
      throw Object.assign(new Error('Teammate ID is required.'), { code: 'invalid' });
    }
    const existing = await listTeammates({ isProOrMax, locale });
    const idx = existing.findIndex((t) => t.id === id);
    if (idx === -1) {
      throw Object.assign(new Error('Teammate not found.'), { code: 'not_found' });
    }

    const current = existing[idx];
    const p = patch && typeof patch === 'object' ? patch : {};
    const allowProStyle = Boolean(isProOrMax || !current.isDefault);

    const nextColor = p.color !== undefined
      ? normalizeHexColor(p.color, { isProOrMax: allowProStyle, fallback: current.color })
      : current.color;
    const nextShape = p.shape !== undefined ? normalizeShape(p.shape, current.shape) : current.shape;
    const nextEyes = p.eyes !== undefined ? normalizeEyes(p.eyes, current.eyes) : current.eyes;
    const nextAccessory = p.accessory !== undefined
      ? normalizeAccessory(p.accessory, { isProOrMax: allowProStyle, fallback: current.accessory })
      : current.accessory;
    const nextTabGroupColor = p.tabGroupColor !== undefined && VALID_TAB_GROUP_COLORS.has(p.tabGroupColor)
      ? p.tabGroupColor
      : (p.color !== undefined ? mapHexToTabGroupColor(nextColor, current.tabGroupColor) : current.tabGroupColor);

    const updated = {
      ...current,
      ...(typeof p.name === 'string' && p.name.trim() ? { name: p.name.trim().slice(0, 24) } : {}),
      ...(typeof p.role === 'string' ? { role: p.role.trim().slice(0, 60) } : {}),
      ...(typeof p.instructions === 'string' ? { instructions: p.instructions.trim().slice(0, 320) } : {}),
      ...(p.persona !== undefined ? { persona: normalizePersona(p.persona, current.persona) } : {}),
      shape: nextShape,
      color: nextColor,
      eyes: nextEyes,
      accessory: nextAccessory,
      tabGroupColor: nextTabGroupColor,
      ...(p.pinned !== undefined ? { pinned: Boolean(p.pinned) } : {}),
      ...(p.lastTaskId !== undefined ? { lastTaskId: typeof p.lastTaskId === 'string' ? p.lastTaskId : null } : {}),
      ...(p.lastTabId !== undefined ? { lastTabId: Number.isInteger(p.lastTabId) ? p.lastTabId : null } : {}),
      updatedAt: Date.now(),
    };

    const nextList = [...existing];
    nextList[idx] = updated;
    await writeStoredList(nextList);
    return updated;
  });
}

export async function deleteTeammate(id) {
  return serializeWrite(async () => {
    if (!id || typeof id !== 'string' || id === DEFAULT_TEAMMATE_ID) {
      return false;
    }
    const existing = await listTeammates();
    const target = existing.find((t) => t.id === id);
    if (!target || target.isDefault) {
      return false;
    }
    const nextList = existing.filter((t) => t.id !== id);
    await writeStoredList(nextList);
    return nextList.length !== existing.length;
  });
}
