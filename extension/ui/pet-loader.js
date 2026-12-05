// Pure-JS ChatGPT / Codex Pets v2 (.codex-pet.zip / pet.json + spritesheet.webp|.png) Loader & IndexedDB Store.
// Zero external dependencies, MV3 CSP compliant (uses standard DecompressionStream('deflate-raw')).
// Strictly stores custom pets locally on device (never uploaded to OpenAI or third-party servers).

(function initYogiPetLoader(global) {
  const DB_NAME = 'yogiCustomPetsDb';
  const DB_VERSION = 1;
  const STORE_NAME = 'pets';
  const ACTIVE_STORAGE_KEY = 'yogiActiveCustomPet';
  const MAX_SINGLE_FILE_BYTES = 4 * 1024 * 1024;
  const MAX_ZIP_BYTES = 8 * 1024 * 1024;

  const DEFAULT_GRID = Object.freeze({
    cols: 8,
    rows: 11,
    frameWidth: 192,
    frameHeight: 208,
  });

  const DEFAULT_STATE_ROWS = Object.freeze({
    idle: { row: 0, frames: 8, fps: 6 },
    running: { row: 1, frames: 8, fps: 10 },
    waiting: { row: 2, frames: 8, fps: 6 },
    failed: { row: 3, frames: 8, fps: 8 },
    review: { row: 4, frames: 8, fps: 8 },
  });

  function bytesToBase64(bytes) {
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function guessMime(filename) {
    const lower = String(filename || '').toLowerCase();
    if (lower.endsWith('.webp')) return 'image/webp';
    if (lower.endsWith('.png')) return 'image/png';
    if (lower.endsWith('.gif')) return 'image/gif';
    if (lower.endsWith('.svg')) return 'image/svg+xml';
    if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
    return 'application/octet-stream';
  }

  async function inflateRaw(compressedBytes) {
    if (typeof global.DecompressionStream === 'function') {
      const ds = new global.DecompressionStream('deflate-raw');
      const writer = ds.writable.getWriter();
      writer.write(compressedBytes);
      writer.close();
      const chunks = [];
      const reader = ds.readable.getReader();
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        total += value.byteLength;
      }
      const out = new Uint8Array(total);
      let off = 0;
      for (const c of chunks) {
        out.set(c, off);
        off += c.byteLength;
      }
      return out;
    }
    throw new Error('ZIP decompression is not supported in this runtime.');
  }

  // Pure-JS ZIP parser supporting STORE (0) and DEFLATE (8) using End-of-Central-Directory
  async function extractZipEntries(arrayBuffer) {
    const bytes = arrayBuffer instanceof Uint8Array ? arrayBuffer : new Uint8Array(arrayBuffer);
    if (bytes.byteLength > MAX_ZIP_BYTES) {
      throw new Error('펫 파일 크기는 8MB 이하만 지원해요.');
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

    // Locate EOCD signature 0x06054b50 from end of archive
    let eocdOffset = -1;
    const minSearch = Math.max(0, bytes.byteLength - 65557);
    for (let i = bytes.byteLength - 22; i >= minSearch; i--) {
      if (view.getUint32(i, true) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset === -1) {
      throw new Error('올바른 ZIP (.codex-pet.zip) 형식이 아니에요.');
    }

    const totalEntries = view.getUint16(eocdOffset + 10, true);
    const cdOffset = view.getUint32(eocdOffset + 16, true);
    const decoder = new TextDecoder('utf-8');
    const entries = new Map();

    let pos = cdOffset;
    for (let idx = 0; idx < totalEntries && pos + 46 <= bytes.byteLength; idx++) {
      if (view.getUint32(pos, true) !== 0x02014b50) break;
      const compressionMethod = view.getUint16(pos + 10, true);
      const compSize = view.getUint32(pos + 20, true);
      const nameLen = view.getUint16(pos + 28, true);
      const extraLen = view.getUint16(pos + 30, true);
      const commentLen = view.getUint16(pos + 32, true);
      const localHeaderOffset = view.getUint32(pos + 42, true);

      const rawName = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
      pos += 46 + nameLen + extraLen + commentLen;

      if (!rawName || rawName.endsWith('/') || rawName.includes('__MACOSX/')) continue;
      if (localHeaderOffset + 30 > bytes.byteLength) continue;
      if (view.getUint32(localHeaderOffset, true) !== 0x04034b50) continue;

      const lNameLen = view.getUint16(localHeaderOffset + 26, true);
      const lExtraLen = view.getUint16(localHeaderOffset + 28, true);
      const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
      const slice = bytes.subarray(dataStart, dataStart + compSize);

      let data;
      if (compressionMethod === 0) {
        data = new Uint8Array(slice);
      } else if (compressionMethod === 8) {
        data = await inflateRaw(slice);
      } else {
        continue;
      }
      entries.set(rawName.replace(/^\.\/+/, ''), data);
    }

    return entries;
  }

  function normalizePetStates(rawMeta, cols, rows) {
    const baseFps = Number(rawMeta?.fps) > 0 && Number(rawMeta?.fps) <= 30 ? Number(rawMeta.fps) : 8;
    const rawStates = rawMeta?.states || rawMeta?.animations || rawMeta?.rows || {};
    const out = {};

    for (const key of ['idle', 'running', 'waiting', 'failed', 'review']) {
      const def = DEFAULT_STATE_ROWS[key];
      const spec = rawStates[key];
      if (typeof spec === 'number' && Number.isInteger(spec)) {
        out[key] = {
          row: Math.max(0, Math.min(rows - 1, spec)),
          frames: cols,
          fps: baseFps,
        };
      } else if (spec && typeof spec === 'object') {
        const row = Number.isInteger(spec.row) ? spec.row : def.row;
        const frames = Number.isInteger(spec.frames) && spec.frames > 0 ? Math.min(cols, spec.frames) : cols;
        const fps = Number(spec.fps) > 0 && Number(spec.fps) <= 30 ? Number(spec.fps) : baseFps;
        out[key] = {
          row: Math.max(0, Math.min(rows - 1, row)),
          frames,
          fps,
        };
      } else {
        out[key] = {
          row: Math.min(rows - 1, def.row),
          frames: Math.min(cols, def.frames),
          fps: baseFps || def.fps,
        };
      }
    }
    return out;
  }

  function parsePetJson(rawJsonText, spriteDataUrl, fallbackName = 'Custom Pet') {
    let meta = {};
    try {
      meta = JSON.parse(rawJsonText);
    } catch {
      throw new Error('pet.json 형식을 해석하지 못했어요.');
    }
    if (!meta || typeof meta !== 'object' || Array.isArray(meta)) {
      throw new Error('pet.json이 올바른 객체가 아니에요.');
    }

    const rawGrid = meta.grid || {};
    const cols = Number.isInteger(rawGrid.cols) && rawGrid.cols > 0 && rawGrid.cols <= 64
      ? rawGrid.cols
      : DEFAULT_GRID.cols;
    const rows = Number.isInteger(rawGrid.rows) && rawGrid.rows > 0 && rawGrid.rows <= 64
      ? rawGrid.rows
      : DEFAULT_GRID.rows;
    const frameWidth = Number.isInteger(rawGrid.frameWidth) && rawGrid.frameWidth > 0
      ? rawGrid.frameWidth
      : DEFAULT_GRID.frameWidth;
    const frameHeight = Number.isInteger(rawGrid.frameHeight) && rawGrid.frameHeight > 0
      ? rawGrid.frameHeight
      : DEFAULT_GRID.frameHeight;

    const fps = Number(meta.fps) > 0 && Number(meta.fps) <= 30 ? Number(meta.fps) : 8;
    const id = typeof meta.id === 'string' && meta.id.trim()
      ? meta.id.trim().slice(0, 64)
      : `pet_${Date.now()}`;
    const name = typeof meta.name === 'string' && meta.name.trim()
      ? meta.name.trim().slice(0, 32)
      : fallbackName.slice(0, 32);

    return {
      id,
      name,
      mode: 'spritesheet',
      dataUrl: spriteDataUrl,
      grid: { cols, rows, frameWidth, frameHeight },
      fps,
      states: normalizePetStates(meta, cols, rows),
      createdAt: Date.now(),
    };
  }

  async function parsePetZipBuffer(arrayBuffer, filename = 'custom.codex-pet.zip') {
    const entries = await extractZipEntries(arrayBuffer);
    let petJsonBytes = null;
    let spriteName = null;
    let spriteBytes = null;

    for (const [entryName, data] of entries.entries()) {
      const base = entryName.split('/').pop().toLowerCase();
      if (base === 'pet.json') {
        petJsonBytes = data;
      } else if (/^spritesheet\.(?:webp|png|gif)$/i.test(base) || (!spriteBytes && /\.(?:webp|png)$/i.test(base))) {
        spriteName = entryName;
        spriteBytes = data;
      }
    }

    if (!spriteBytes) {
      throw new Error('ZIP 안에 spritesheet.webp 또는 spritesheet.png 파일이 없어요.');
    }
    if (spriteBytes.byteLength > MAX_SINGLE_FILE_BYTES) {
      throw new Error('스프라이트 이미지 크기가 4MB를 초과해요.');
    }

    const mime = guessMime(spriteName);
    const dataUrl = `data:${mime};base64,${bytesToBase64(spriteBytes)}`;
    const fallbackName = filename.replace(/(?:\.codex-pet)?\.zip$/i, '') || 'Custom Pet';

    if (petJsonBytes) {
      const jsonText = new TextDecoder('utf-8').decode(petJsonBytes);
      return parsePetJson(jsonText, dataUrl, fallbackName);
    }

    // ZIP with spritesheet only -> default 8x11 Codex Pets layout
    return parsePetJson(JSON.stringify({ name: fallbackName }), dataUrl, fallbackName);
  }

  async function parseUploadedFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) throw new Error('업로드할 파일을 선택해 주세요.');

    // Case 1: Single .codex-pet.zip or .zip package
    const zipFile = files.find((f) => /\.(?:codex-pet\.zip|zip)$/i.test(f.name || ''));
    if (zipFile) {
      const buf = await zipFile.arrayBuffer();
      return parsePetZipBuffer(buf, zipFile.name);
    }

    // Case 2: Multi-file folder drop (pet.json + spritesheet.webp/.png)
    const jsonFile = files.find((f) => (f.name || '').toLowerCase().endsWith('.json'));
    const imgFile = files.find((f) => /\.(?:webp|png|gif|svg)$/i.test(f.name || ''));

    if (!imgFile) {
      throw new Error('.codex-pet.zip 또는 pet.json + 이미지(.webp/.png/.gif/.svg) 파일을 올려 주세요.');
    }
    if (imgFile.size > MAX_SINGLE_FILE_BYTES) {
      throw new Error('이미지 파일 크기는 4MB 이하만 지원해요.');
    }

    const imgBytes = new Uint8Array(await imgFile.arrayBuffer());
    const mime = imgFile.type || guessMime(imgFile.name);
    const dataUrl = `data:${mime};base64,${bytesToBase64(imgBytes)}`;

    if (jsonFile) {
      const jsonText = await jsonFile.text();
      return parsePetJson(jsonText, dataUrl, imgFile.name.replace(/\.[^.]+$/, ''));
    }

    // Case 3: Single standalone image (.webp/.png/.gif/.svg)
    return {
      id: `img_${Date.now()}`,
      name: (imgFile.name || 'Custom Pet').replace(/\.[^.]+$/, '').slice(0, 32),
      mode: 'image',
      dataUrl,
      grid: null,
      fps: 0,
      states: null,
      createdAt: Date.now(),
    };
  }

  // ==================== IndexedDB Local Pet Gallery ====================
  function openDb() {
    return new Promise((resolve, reject) => {
      if (typeof global.indexedDB === 'undefined') {
        return reject(new Error('IndexedDB unavailable'));
      }
      const req = global.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function savePetToStore(pet) {
    try {
      const db = await openDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(pet);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    } catch {}
    // Mirror active pet into chrome.storage.local so content scripts & side panel render instantly
    try {
      await global.chrome?.storage?.local?.set({ [ACTIVE_STORAGE_KEY]: pet });
    } catch {}
    return pet;
  }

  async function listStoredPets() {
    try {
      const db = await openDb();
      const rows = await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
      db.close();
      return rows.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    } catch {
      const res = await global.chrome?.storage?.local?.get(ACTIVE_STORAGE_KEY).catch(() => null);
      return res?.[ACTIVE_STORAGE_KEY] ? [res[ACTIVE_STORAGE_KEY]] : [];
    }
  }

  async function setActivePet(pet) {
    try {
      if (pet) {
        await global.chrome?.storage?.local?.set({ [ACTIVE_STORAGE_KEY]: pet });
      } else {
        await global.chrome?.storage?.local?.remove(ACTIVE_STORAGE_KEY);
      }
    } catch {}
  }

  async function getActivePet() {
    try {
      const res = await global.chrome?.storage?.local?.get(ACTIVE_STORAGE_KEY);
      return res?.[ACTIVE_STORAGE_KEY] || null;
    } catch {
      return null;
    }
  }

  async function deleteStoredPet(petId) {
    try {
      const db = await openDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(petId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    } catch {}
    const active = await getActivePet();
    if (active?.id === petId) {
      await setActivePet(null);
    }
  }

  global.YogiPetLoader = Object.freeze({
    DEFAULT_GRID,
    DEFAULT_STATE_ROWS,
    extractZipEntries,
    parsePetJson,
    parsePetZipBuffer,
    parseUploadedFiles,
    savePetToStore,
    listStoredPets,
    setActivePet,
    getActivePet,
    deleteStoredPet,
  });
})(globalThis);
