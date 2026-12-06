// Pure-JS ChatGPT / Codex Pets v2 (.codex-pet.zip / pet.json + spritesheet / broad image formats) Loader & IndexedDB Store.
// Zero external dependencies, MV3 CSP compliant (uses standard DecompressionStream('deflate-raw')).
// Strictly stores custom pets locally on device (never uploaded to OpenAI or third-party servers).

(function initYogiPetLoader(global) {
  const DB_NAME = 'yogiCustomPetsDb';
  const DB_VERSION = 1;
  const STORE_NAME = 'pets';
  const ACTIVE_STORAGE_KEY = 'yogiActiveCustomPet';
  const MAX_SINGLE_FILE_BYTES = 12 * 1024 * 1024;
  const MAX_ZIP_BYTES = 20 * 1024 * 1024;
  const STANDALONE_RESIZE_TRIGGER_PX = 512;
  const STANDALONE_RESIZE_MAX_PX = 256;
  const DEFAULT_ALPHA_THRESHOLD = 8;

  const SUPPORTED_IMAGE_EXT_RE = /\.(?:webp|png|gif|svg|jpe?g|jfif|avif|bmp|ico|tiff?)$/i;
  const SPRITESHEET_NAME_RE = /^spritesheet\.(?:webp|png|gif|svg|jpe?g|jfif|avif|bmp|ico|tiff?)$/i;

  const DEFAULT_GRID = Object.freeze({
    cols: 8,
    rows: 11,
    frameWidth: 192,
    frameHeight: 208,
  });

  // Official ChatGPT / Codex Pets v2 default row & per-frame duration map
  const DEFAULT_STATE_ROWS = Object.freeze({
    idle: Object.freeze({
      row: 0,
      frames: 6,
      fps: 6,
      durations: Object.freeze([280, 110, 110, 140, 140, 320]),
    }),
    running: Object.freeze({
      row: 7,
      frames: 6,
      fps: 8,
      durations: Object.freeze([120, 120, 120, 120, 120, 220]),
    }),
    waiting: Object.freeze({
      row: 6,
      frames: 6,
      fps: 6,
      durations: Object.freeze([150, 150, 150, 150, 150, 260]),
    }),
    failed: Object.freeze({
      row: 5,
      frames: 8,
      fps: 7,
      durations: Object.freeze([140, 140, 140, 140, 140, 140, 140, 240]),
    }),
    review: Object.freeze({
      row: 8,
      frames: 6,
      fps: 6,
      durations: Object.freeze([150, 150, 150, 150, 150, 280]),
    }),
  });

  const STATE_ALIASES = Object.freeze({
    idle: ['idle'],
    running: ['running', 'working', 'run', 'walk'],
    waiting: ['waiting', 'wait', 'thinking', 'sleep', 'sleeping'],
    failed: ['failed', 'error', 'fail', 'sad'],
    review: ['review', 'done', 'complete', 'happy', 'celebrate'],
  });

  function createPetError(code, message) {
    const err = new Error(message || code);
    err.code = code;
    return err;
  }

  function bytesToBase64(bytes) {
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function isIgnoredSystemFilename(name) {
    const base = String(name || '').split('/').pop() || '';
    if (!base) return true;
    if (base === '.DS_Store' || base === 'Thumbs.db' || base.startsWith('._')) return true;
    return false;
  }

  function isSupportedImageFilename(name) {
    return SUPPORTED_IMAGE_EXT_RE.test(String(name || ''));
  }

  function isSupportedImageFile(file) {
    if (!file) return false;
    if (isIgnoredSystemFilename(file.name)) return false;
    const mime = String(file.type || '').toLowerCase();
    if (mime.startsWith('image/')) return true;
    return isSupportedImageFilename(file.name);
  }

  function guessMime(filename) {
    const lower = String(filename || '').toLowerCase();
    if (lower.endsWith('.webp')) return 'image/webp';
    if (lower.endsWith('.png')) return 'image/png';
    if (lower.endsWith('.gif')) return 'image/gif';
    if (lower.endsWith('.svg')) return 'image/svg+xml';
    if (lower.endsWith('.jpg') || lower.endsWith('.jpeg') || lower.endsWith('.jfif')) return 'image/jpeg';
    if (lower.endsWith('.avif')) return 'image/avif';
    if (lower.endsWith('.bmp')) return 'image/bmp';
    if (lower.endsWith('.ico')) return 'image/x-icon';
    if (lower.endsWith('.tif') || lower.endsWith('.tiff')) return 'image/tiff';
    return 'application/octet-stream';
  }

  function dataUrlToBlob(dataUrl) {
    if (typeof global.Blob !== 'function' || typeof global.atob !== 'function') return null;
    const str = String(dataUrl || '');
    const commaIdx = str.indexOf(',');
    if (commaIdx === -1) return null;
    const header = str.slice(0, commaIdx);
    const body = str.slice(commaIdx + 1);
    const mimeMatch = /^data:([^;,]+)/i.exec(header);
    const mime = mimeMatch ? mimeMatch[1] : 'application/octet-stream';
    if (/;base64/i.test(header)) {
      const bin = global.atob(body);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
      return new global.Blob([bytes], { type: mime });
    }
    return new global.Blob([decodeURIComponent(body)], { type: mime });
  }

  async function decodeImageForProcessing(bytesOrDataUrl, mime = 'image/png') {
    const hasBitmap = typeof global.createImageBitmap === 'function' && typeof global.Blob === 'function';
    if (hasBitmap) {
      try {
        const blob = typeof bytesOrDataUrl === 'string'
          ? dataUrlToBlob(bytesOrDataUrl)
          : new global.Blob([bytesOrDataUrl], { type: mime });
        if (blob) {
          const bmp = await global.createImageBitmap(blob);
          if (bmp && bmp.width > 0 && bmp.height > 0) {
            return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close?.() };
          }
        }
      } catch {}
    }

    if (typeof global.Image === 'function') {
      const dataUrl = typeof bytesOrDataUrl === 'string'
        ? bytesOrDataUrl
        : `data:${mime};base64,${bytesToBase64(bytesOrDataUrl)}`;
      try {
        const img = await new Promise((resolve, reject) => {
          const el = new global.Image();
          el.onload = () => resolve(el);
          el.onerror = (err) => reject(err);
          el.src = dataUrl;
        });
        const w = img.naturalWidth || img.width || 0;
        const h = img.naturalHeight || img.height || 0;
        if (w > 0 && h > 0) {
          return { source: img, width: w, height: h, close: () => {} };
        }
      } catch {}
    }
    return null;
  }

  function createScratchCanvas(width, height) {
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    if (typeof global.OffscreenCanvas === 'function') {
      try {
        const c = new global.OffscreenCanvas(w, h);
        const ctx = c.getContext?.('2d', { willReadFrequently: true }) || c.getContext?.('2d');
        if (ctx) return { canvas: c, ctx, isOffscreen: true };
      } catch {}
    }
    if (typeof global.document?.createElement === 'function') {
      try {
        const c = global.document.createElement('canvas');
        c.width = w;
        c.height = h;
        const ctx = c.getContext?.('2d', { willReadFrequently: true }) || c.getContext?.('2d');
        if (ctx) return { canvas: c, ctx, isOffscreen: false };
      } catch {}
    }
    return null;
  }

  async function maybeResizeStandaloneImage(bytes, mime) {
    const lowerMime = String(mime || '').toLowerCase();
    if (lowerMime === 'image/gif' || lowerMime === 'image/svg+xml') return null;

    const decoded = await decodeImageForProcessing(bytes, mime);
    if (!decoded) return null;

    try {
      const { source, width, height } = decoded;
      if (width <= STANDALONE_RESIZE_TRIGGER_PX && height <= STANDALONE_RESIZE_TRIGGER_PX) {
        return null;
      }

      const scale = STANDALONE_RESIZE_MAX_PX / Math.max(width, height);
      const outW = Math.max(1, Math.round(width * scale));
      const outH = Math.max(1, Math.round(height * scale));
      const scratch = createScratchCanvas(outW, outH);
      if (!scratch) return null;

      scratch.ctx.clearRect(0, 0, outW, outH);
      scratch.ctx.imageSmoothingEnabled = true;
      if ('imageSmoothingQuality' in scratch.ctx) {
        scratch.ctx.imageSmoothingQuality = 'high';
      }
      scratch.ctx.drawImage(source, 0, 0, width, height, 0, 0, outW, outH);

      if (!scratch.isOffscreen && typeof scratch.canvas.toDataURL === 'function') {
        let dataUrl = '';
        try {
          dataUrl = scratch.canvas.toDataURL('image/webp', 0.9);
        } catch {}
        if (!dataUrl || !dataUrl.startsWith('data:image/')) {
          dataUrl = scratch.canvas.toDataURL('image/png');
        }
        if (dataUrl && dataUrl.startsWith('data:image/')) {
          const outMime = dataUrl.startsWith('data:image/webp') ? 'image/webp' : 'image/png';
          return { dataUrl, mime: outMime };
        }
      } else if (scratch.isOffscreen && typeof scratch.canvas.convertToBlob === 'function') {
        let blob = null;
        try {
          blob = await scratch.canvas.convertToBlob({ type: 'image/webp', quality: 0.9 });
        } catch {}
        if (!blob) {
          blob = await scratch.canvas.convertToBlob({ type: 'image/png' });
        }
        if (blob) {
          const outBytes = new Uint8Array(await blob.arrayBuffer());
          const outMime = blob.type || 'image/png';
          return {
            dataUrl: `data:${outMime};base64,${bytesToBase64(outBytes)}`,
            mime: outMime,
          };
        }
      }
      return null;
    } catch {
      return null;
    } finally {
      decoded.close();
    }
  }

  async function inflateRaw(compressedBytes) {
    if (typeof global.DecompressionStream === 'function') {
      try {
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
      } catch (err) {
        throw createPetError('invalid_zip', err?.message || 'Failed to decompress ZIP entry.');
      }
    }
    throw createPetError('invalid_zip', 'ZIP decompression is not supported in this runtime.');
  }

  // Pure-JS ZIP parser supporting STORE (0) and DEFLATE (8) using End-of-Central-Directory
  async function extractZipEntries(arrayBuffer) {
    const bytes = arrayBuffer instanceof Uint8Array ? arrayBuffer : new Uint8Array(arrayBuffer);
    if (bytes.byteLength > MAX_ZIP_BYTES) {
      throw createPetError('too_large', 'ZIP archive exceeds the 20 MB limit.');
    }
    if (bytes.byteLength < 22) {
      throw createPetError('invalid_zip', 'Invalid ZIP archive.');
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

    // Locate EOCD signature 0x06054b50 from end of archive
    let eocdOffset = -1;
    const minSearch = Math.max(0, bytes.byteLength - 65557);
    for (let i = bytes.byteLength - 22; i >= minSearch; i -= 1) {
      if (view.getUint32(i, true) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset === -1) {
      throw createPetError('invalid_zip', 'Invalid ZIP archive.');
    }

    const totalEntries = view.getUint16(eocdOffset + 10, true);
    const cdOffset = view.getUint32(eocdOffset + 16, true);
    const decoder = new TextDecoder('utf-8');
    const entries = new Map();

    let pos = cdOffset;
    for (let idx = 0; idx < totalEntries && pos + 46 <= bytes.byteLength; idx += 1) {
      if (view.getUint32(pos, true) !== 0x02014b50) break;
      const compressionMethod = view.getUint16(pos + 10, true);
      const compSize = view.getUint32(pos + 20, true);
      const nameLen = view.getUint16(pos + 28, true);
      const extraLen = view.getUint16(pos + 30, true);
      const commentLen = view.getUint16(pos + 32, true);
      const localHeaderOffset = view.getUint32(pos + 42, true);

      const rawName = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
      pos += 46 + nameLen + extraLen + commentLen;

      if (!rawName || rawName.endsWith('/') || rawName.includes('__MACOSX/') || isIgnoredSystemFilename(rawName)) {
        continue;
      }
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

  function sanitizeDurations(rawDurations, targetFrames) {
    if (!Array.isArray(rawDurations) || rawDurations.length === 0) return null;
    const cleaned = rawDurations
      .map((d) => Number(d))
      .filter((d) => Number.isFinite(d) && d > 0)
      .map((d) => Math.max(40, Math.min(5000, Math.round(d))));
    if (cleaned.length === 0) return null;
    const out = cleaned.slice(0, targetFrames);
    while (out.length < targetFrames) {
      out.push(out[out.length - 1]);
    }
    return out;
  }

  function findStateSpec(rawStates, canonicalKey) {
    if (!rawStates || typeof rawStates !== 'object') return undefined;
    const aliases = STATE_ALIASES[canonicalKey] || [canonicalKey];
    for (const alias of aliases) {
      if (Object.prototype.hasOwnProperty.call(rawStates, alias) && rawStates[alias] !== undefined) {
        return rawStates[alias];
      }
    }
    return undefined;
  }

  function normalizePetStates(rawMeta, cols, rows) {
    const hasExplicitMetaFps = Number(rawMeta?.fps) > 0 && Number(rawMeta?.fps) <= 60;
    const explicitMetaFps = hasExplicitMetaFps ? Number(rawMeta.fps) : null;
    const rawStates = (rawMeta?.states && typeof rawMeta.states === 'object' && !Array.isArray(rawMeta.states))
      ? rawMeta.states
      : ((rawMeta?.animations && typeof rawMeta.animations === 'object' && !Array.isArray(rawMeta.animations))
        ? rawMeta.animations
        : (rawMeta?.rows && typeof rawMeta.rows === 'object' && !Array.isArray(rawMeta.rows) ? rawMeta.rows : {}));

    const out = {};
    for (const key of ['idle', 'running', 'waiting', 'failed', 'review']) {
      const def = DEFAULT_STATE_ROWS[key];
      const spec = findStateSpec(rawStates, key);

      if (typeof spec === 'number' && Number.isInteger(spec)) {
        const frames = Math.max(1, Math.min(cols, def.frames));
        const entry = {
          row: Math.max(0, Math.min(rows - 1, spec)),
          frames,
          fps: explicitMetaFps || def.fps,
        };
        if (!hasExplicitMetaFps) {
          entry.durations = sanitizeDurations([...def.durations], frames);
        }
        out[key] = entry;
      } else if (spec && typeof spec === 'object') {
        const row = Number.isInteger(spec.row) ? spec.row : def.row;
        const rawDurs = spec.durations || spec.frameDurations || spec.frameDurationsMs;
        let frames = def.frames;
        if (Number.isInteger(spec.frames) && spec.frames > 0) {
          frames = spec.frames;
        } else if (Number.isInteger(spec.frameCount) && spec.frameCount > 0) {
          frames = spec.frameCount;
        } else if (Array.isArray(spec.frames) && spec.frames.length > 0) {
          frames = spec.frames.length;
        } else if (Array.isArray(rawDurs) && rawDurs.length > 0) {
          frames = rawDurs.length;
        }
        frames = Math.max(1, Math.min(cols, frames));

        const hasSpecFps = Number(spec.fps) > 0 && Number(spec.fps) <= 60;
        const fps = hasSpecFps ? Number(spec.fps) : (explicitMetaFps || def.fps);
        const durations = sanitizeDurations(rawDurs, frames)
          || ((!hasSpecFps && !hasExplicitMetaFps) ? sanitizeDurations([...def.durations], frames) : null);

        const entry = {
          row: Math.max(0, Math.min(rows - 1, row)),
          frames,
          fps,
        };
        if (durations) entry.durations = durations;
        out[key] = entry;
      } else {
        const frames = Math.max(1, Math.min(cols, def.frames));
        out[key] = {
          row: Math.max(0, Math.min(rows - 1, def.row)),
          frames,
          fps: explicitMetaFps || def.fps,
          durations: sanitizeDurations([...def.durations], frames),
        };
      }
    }
    return out;
  }

  function resolvePositiveInt(candidates, fallback, maxVal = Infinity) {
    for (const val of candidates) {
      if (Number.isInteger(val) && val > 0 && val <= maxVal) return val;
    }
    return fallback;
  }

  function parsePetJson(rawJsonText, spriteDataUrl, fallbackName = 'Custom Pet') {
    let meta = {};
    try {
      meta = JSON.parse(rawJsonText);
    } catch {
      throw createPetError('invalid_json', 'Could not parse pet.json.');
    }
    if (!meta || typeof meta !== 'object' || Array.isArray(meta)) {
      throw createPetError('invalid_json', 'pet.json must be a valid JSON object.');
    }

    const gridObj = (meta.grid && typeof meta.grid === 'object' && !Array.isArray(meta.grid))
      ? meta.grid
      : ((meta.atlas && typeof meta.atlas === 'object' && !Array.isArray(meta.atlas))
        ? meta.atlas
        : ((meta.spritesheet && typeof meta.spritesheet === 'object' && !Array.isArray(meta.spritesheet))
          ? meta.spritesheet
          : null));

    const cols = resolvePositiveInt([
      gridObj?.cols,
      gridObj?.columns,
      meta.cols,
      meta.columns,
    ], DEFAULT_GRID.cols, 64);

    const rows = resolvePositiveInt([
      gridObj?.rows,
      typeof meta.rows === 'number' ? meta.rows : null,
    ], DEFAULT_GRID.rows, 64);

    const frameWidth = resolvePositiveInt([
      gridObj?.frameWidth,
      gridObj?.cellWidth,
      gridObj?.tileWidth,
      meta.frameWidth,
      meta.cellWidth,
      gridObj && gridObj.width <= 1024 ? gridObj.width : null,
    ], DEFAULT_GRID.frameWidth, 4096);

    const frameHeight = resolvePositiveInt([
      gridObj?.frameHeight,
      gridObj?.cellHeight,
      gridObj?.tileHeight,
      meta.frameHeight,
      meta.cellHeight,
      gridObj && gridObj.height <= 1024 ? gridObj.height : null,
    ], DEFAULT_GRID.frameHeight, 4096);

    const spriteVersionNumber = Number.isInteger(meta.spriteVersionNumber)
      ? meta.spriteVersionNumber
      : (Number.isInteger(meta.version) ? meta.version : 2);

    const fps = Number(meta.fps) > 0 && Number(meta.fps) <= 60 ? Number(meta.fps) : 8;
    const id = typeof meta.id === 'string' && meta.id.trim()
      ? meta.id.trim().slice(0, 64)
      : `pet_${Date.now()}`;
    const name = typeof meta.name === 'string' && meta.name.trim()
      ? meta.name.trim().slice(0, 32)
      : String(fallbackName || 'Custom Pet').slice(0, 32);

    const now = Date.now();
    return {
      id,
      name,
      mode: 'spritesheet',
      spriteVersionNumber,
      dataUrl: spriteDataUrl,
      grid: { cols, rows, frameWidth, frameHeight },
      fps,
      states: normalizePetStates(meta, cols, rows),
      statesTrimmed: false,
      createdAt: now,
      updatedAt: now,
    };
  }

  // ==================== Alpha Blank-Cell Trimmer ====================
  // Scans cells in a single spritesheet row and trims trailing fully transparent columns (alpha <= alphaThreshold).
  function countNonEmptyFramesInRow(
    rgbaData,
    sheetWidth,
    sheetHeight,
    cols,
    rows,
    rowIdx,
    maxFrames = cols,
    alphaThreshold = DEFAULT_ALPHA_THRESHOLD,
  ) {
    if (!rgbaData || !sheetWidth || !sheetHeight || !cols || !rows) {
      return Math.max(1, Number(maxFrames) || 1);
    }
    const safeCols = Math.max(1, cols);
    const safeRows = Math.max(1, rows);
    const safeRow = Math.max(0, Math.min(safeRows - 1, Number(rowIdx) || 0));
    const limit = Math.max(1, Math.min(safeCols, Number(maxFrames) || safeCols));
    const cellW = sheetWidth / safeCols;
    const cellH = sheetHeight / safeRows;
    const y0 = Math.max(0, Math.floor(safeRow * cellH));
    const y1 = Math.min(sheetHeight, Math.ceil((safeRow + 1) * cellH));

    for (let col = limit - 1; col >= 0; col -= 1) {
      const x0 = Math.max(0, Math.floor(col * cellW));
      const x1 = Math.min(sheetWidth, Math.ceil((col + 1) * cellW));
      for (let y = y0; y < y1; y += 1) {
        const rowOffset = y * sheetWidth;
        for (let x = x0; x < x1; x += 1) {
          if (rgbaData[(rowOffset + x) * 4 + 3] > alphaThreshold) {
            return col + 1;
          }
        }
      }
    }
    return 1;
  }

  function trimStatesWithImageData(
    states,
    grid,
    rgbaData,
    sheetWidth,
    sheetHeight,
    alphaThreshold = DEFAULT_ALPHA_THRESHOLD,
  ) {
    if (!states || !grid || !rgbaData || !sheetWidth || !sheetHeight) return states;
    const cols = Math.max(1, Number(grid.cols) || DEFAULT_GRID.cols);
    const rows = Math.max(1, Number(grid.rows) || DEFAULT_GRID.rows);
    const trimmed = {};
    for (const [key, st] of Object.entries(states)) {
      if (!st || typeof st !== 'object') {
        trimmed[key] = st;
        continue;
      }
      const origFrames = Math.max(1, Math.min(cols, Number(st.frames) || cols));
      const nextFrames = countNonEmptyFramesInRow(
        rgbaData,
        sheetWidth,
        sheetHeight,
        cols,
        rows,
        st.row || 0,
        origFrames,
        alphaThreshold,
      );
      const nextState = { ...st, frames: nextFrames };
      if (Array.isArray(st.durations)) {
        nextState.durations = sanitizeDurations(st.durations, nextFrames);
      }
      trimmed[key] = nextState;
    }
    return trimmed;
  }

  function trimStatesFromBitmap(states, grid, source, alphaThreshold = DEFAULT_ALPHA_THRESHOLD) {
    if (!states || !grid || !source) return null;
    const sheetWidth = source.naturalWidth || source.width || 0;
    const sheetHeight = source.naturalHeight || source.height || 0;
    const cols = Math.max(1, Number(grid.cols) || DEFAULT_GRID.cols);
    const rows = Math.max(1, Number(grid.rows) || DEFAULT_GRID.rows);
    if (!sheetWidth || !sheetHeight) return null;

    const cellH = sheetHeight / rows;
    const stripH = Math.max(1, Math.ceil(cellH));
    const scratch = createScratchCanvas(sheetWidth, stripH);
    if (!scratch) return null;

    const rowCache = new Map();
    const trimmed = {};
    for (const [key, st] of Object.entries(states)) {
      if (!st || typeof st !== 'object') {
        trimmed[key] = st;
        continue;
      }
      const rowIdx = Math.max(0, Math.min(rows - 1, Number(st.row) || 0));
      const origFrames = Math.max(1, Math.min(cols, Number(st.frames) || cols));
      const cacheKey = `${rowIdx}:${origFrames}`;
      let nextFrames = rowCache.get(cacheKey);
      if (nextFrames === undefined) {
        try {
          scratch.ctx.clearRect(0, 0, sheetWidth, stripH);
          scratch.ctx.drawImage(source, 0, rowIdx * cellH, sheetWidth, cellH, 0, 0, sheetWidth, stripH);
          const imgData = scratch.ctx.getImageData(0, 0, sheetWidth, stripH);
          nextFrames = countNonEmptyFramesInRow(
            imgData.data,
            sheetWidth,
            stripH,
            cols,
            1,
            0,
            origFrames,
            alphaThreshold,
          );
        } catch {
          nextFrames = origFrames;
        }
        rowCache.set(cacheKey, nextFrames);
      }
      const nextState = { ...st, frames: nextFrames };
      if (Array.isArray(st.durations)) {
        nextState.durations = sanitizeDurations(st.durations, nextFrames);
      }
      trimmed[key] = nextState;
    }
    return trimmed;
  }

  async function trimPetSpriteStates(pet, alphaThreshold = DEFAULT_ALPHA_THRESHOLD) {
    if (!pet || pet.mode !== 'spritesheet' || !pet.dataUrl || !pet.grid || !pet.states) {
      return pet;
    }
    const decoded = await decodeImageForProcessing(pet.dataUrl);
    if (!decoded) return pet;
    try {
      const trimmedStates = trimStatesFromBitmap(pet.states, pet.grid, decoded.source, alphaThreshold);
      if (!trimmedStates) return pet;
      return {
        ...pet,
        states: trimmedStates,
        statesTrimmed: true,
      };
    } catch {
      return pet;
    } finally {
      decoded.close();
    }
  }

  async function parsePetZipBuffer(arrayBuffer, filename = 'custom.codex-pet.zip') {
    const entries = await extractZipEntries(arrayBuffer);
    let petJsonBytes = null;
    let preferredSprite = null;
    let largestImage = null;

    for (const [entryName, data] of entries.entries()) {
      const base = entryName.split('/').pop().toLowerCase();
      if (base === 'pet.json') {
        petJsonBytes = data;
      } else if (SPRITESHEET_NAME_RE.test(base)) {
        if (!preferredSprite || data.byteLength > preferredSprite.data.byteLength) {
          preferredSprite = { name: entryName, data };
        }
      } else if (isSupportedImageFilename(base)) {
        if (!largestImage || data.byteLength > largestImage.data.byteLength) {
          largestImage = { name: entryName, data };
        }
      }
    }

    const chosen = preferredSprite || largestImage;
    if (!chosen) {
      throw createPetError('missing_sprite', 'No sprite image found inside ZIP archive.');
    }
    if (chosen.data.byteLength > MAX_SINGLE_FILE_BYTES) {
      throw createPetError('too_large', 'Sprite image exceeds the 12 MB limit.');
    }

    const mime = guessMime(chosen.name);
    const dataUrl = `data:${mime};base64,${bytesToBase64(chosen.data)}`;
    const fallbackName = String(filename || 'Custom Pet').replace(/(?:\.codex-pet)?\.zip$/i, '') || 'Custom Pet';

    const parsed = petJsonBytes
      ? parsePetJson(new TextDecoder('utf-8').decode(petJsonBytes), dataUrl, fallbackName)
      : parsePetJson(JSON.stringify({ name: fallbackName, spriteVersionNumber: 2 }), dataUrl, fallbackName);

    return trimPetSpriteStates(parsed);
  }

  async function parseUploadedFiles(fileList) {
    const files = Array.from(fileList || []).filter((f) => f && !isIgnoredSystemFilename(f.name));
    if (!files.length) {
      throw createPetError('invalid_format', 'Please select a file to upload.');
    }

    // Case 1: Single .codex-pet.zip or .zip package
    const zipFile = files.find((f) => /\.(?:codex-pet\.zip|zip)$/i.test(f.name || ''));
    if (zipFile) {
      if (typeof zipFile.size === 'number' && zipFile.size > MAX_ZIP_BYTES) {
        throw createPetError('too_large', 'ZIP archive exceeds the 20 MB limit.');
      }
      const buf = await zipFile.arrayBuffer();
      return parsePetZipBuffer(buf, zipFile.name);
    }

    // Case 2: Multi-file or folder drop (pet.json + image) or standalone image
    const jsonFile = files.find((f) => (f.name || '').split('/').pop().toLowerCase() === 'pet.json')
      || files.find((f) => (f.name || '').toLowerCase().endsWith('.json'));

    const imageFiles = files.filter((f) => isSupportedImageFile(f));
    let imgFile = imageFiles.find((f) => SPRITESHEET_NAME_RE.test((f.name || '').split('/').pop().toLowerCase()));
    if (!imgFile && imageFiles.length > 0) {
      imgFile = imageFiles.reduce((best, cur) => ((cur.size || 0) > (best.size || 0) ? cur : best), imageFiles[0]);
    }

    if (!imgFile) {
      throw createPetError('invalid_format', 'Unsupported file format.');
    }
    if (typeof imgFile.size === 'number' && imgFile.size > MAX_SINGLE_FILE_BYTES) {
      throw createPetError('too_large', 'Image file exceeds the 12 MB limit.');
    }

    const imgBytes = new Uint8Array(await imgFile.arrayBuffer());
    if (imgBytes.byteLength > MAX_SINGLE_FILE_BYTES) {
      throw createPetError('too_large', 'Image file exceeds the 12 MB limit.');
    }

    const guessedMime = guessMime(imgFile.name);
    const mime = (imgFile.type && String(imgFile.type).toLowerCase().startsWith('image/'))
      ? String(imgFile.type).toLowerCase()
      : (guessedMime !== 'application/octet-stream' ? guessedMime : 'image/png');

    let dataUrl = `data:${mime};base64,${bytesToBase64(imgBytes)}`;
    const baseName = (imgFile.name || 'Custom Pet').split('/').pop().replace(/\.[^.]+$/, '') || 'Custom Pet';

    if (jsonFile) {
      const jsonText = await jsonFile.text();
      const parsed = parsePetJson(jsonText, dataUrl, baseName);
      return trimPetSpriteStates(parsed);
    }

    // Case 3: Standalone static/animated image (PNG, JPG, WEBP, GIF, SVG, AVIF, BMP, ICO, etc.)
    let finalMime = mime;
    const resized = await maybeResizeStandaloneImage(imgBytes, mime);
    if (resized?.dataUrl) {
      dataUrl = resized.dataUrl;
      finalMime = resized.mime || mime;
    }

    const now = Date.now();
    return {
      id: `img_${now}`,
      name: baseName.slice(0, 32),
      mode: 'image',
      mime: finalMime,
      dataUrl,
      grid: null,
      fps: 0,
      states: null,
      createdAt: now,
      updatedAt: now,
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

  function stripPetPayload(pet) {
    if (!pet || typeof pet !== 'object') return null;
    return {
      id: pet.id || null,
      name: pet.name || '',
      mode: pet.mode || 'image',
      updatedAt: pet.updatedAt || Date.now(),
    };
  }

  async function ensureLegacyPetTrimmed(pet) {
    if (!pet || pet.mode !== 'spritesheet' || !pet.dataUrl || pet.statesTrimmed === true) {
      return pet;
    }
    const trimmed = await trimPetSpriteStates(pet).catch(() => pet);
    if (trimmed && trimmed.statesTrimmed === true) {
      try {
        const db = await openDb();
        await new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          tx.objectStore(STORE_NAME).put(trimmed);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
        db.close();
      } catch {}
    }
    return trimmed || pet;
  }

  async function mirrorActivePetToStorageAndBg(pet) {
    let storageErr = null;
    if (global.chrome?.storage?.local) {
      try {
        if (pet) {
          await global.chrome.storage.local.set({ [ACTIVE_STORAGE_KEY]: pet });
        } else {
          await global.chrome.storage.local.remove(ACTIVE_STORAGE_KEY);
        }
      } catch (err) {
        storageErr = err;
        console.warn?.('[YogiPetLoader] Failed to mirror active pet to chrome.storage.local:', err);
      }
    }

    if (typeof global.chrome?.runtime?.sendMessage === 'function') {
      try {
        const meta = stripPetPayload(pet);
        await Promise.race([
          Promise.resolve(global.chrome.runtime.sendMessage({
            type: 'YOGI_CUSTOM_PET_CHANGED',
            pet: meta,
            petId: meta?.id || null,
            updatedAt: Date.now(),
            cleared: !meta,
          })),
          new Promise((resolve) => setTimeout(resolve, 250)),
        ]);
      } catch (err) {
        console.warn?.('[YogiPetLoader] Failed to notify background of custom pet change:', err);
      }
    }

    if (storageErr) {
      throw createPetError('storage_failed', storageErr?.message || 'Failed to save active custom pet.');
    }
  }

  async function savePetToStore(pet) {
    const prepared = await ensureLegacyPetTrimmed(pet);
    const petToSave = {
      ...prepared,
      updatedAt: Date.now(),
    };
    try {
      const db = await openDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(petToSave);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    } catch (err) {
      if (typeof global.indexedDB !== 'undefined') {
        console.warn?.('[YogiPetLoader] IndexedDB save failed, continuing with extension storage:', err);
      }
    }
    await mirrorActivePetToStorageAndBg(petToSave);
    return petToSave;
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
      const sorted = rows.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      const trimmedRows = [];
      for (const row of sorted) {
        trimmedRows.push(await ensureLegacyPetTrimmed(row));
      }
      return trimmedRows;
    } catch {
      const res = await global.chrome?.storage?.local?.get(ACTIVE_STORAGE_KEY).catch(() => null);
      if (!res?.[ACTIVE_STORAGE_KEY]) return [];
      const row = await ensureLegacyPetTrimmed(res[ACTIVE_STORAGE_KEY]);
      return [row];
    }
  }

  async function setActivePet(pet) {
    const prepared = pet ? await ensureLegacyPetTrimmed(pet) : null;
    const nextPet = prepared ? { ...prepared, updatedAt: prepared.updatedAt || Date.now() } : null;
    await mirrorActivePetToStorageAndBg(nextPet);
    return nextPet;
  }

  async function getActivePet() {
    try {
      const res = await global.chrome?.storage?.local?.get(ACTIVE_STORAGE_KEY);
      const raw = res?.[ACTIVE_STORAGE_KEY] || null;
      if (!raw) return null;
      const trimmed = await ensureLegacyPetTrimmed(raw);
      if (trimmed && trimmed.statesTrimmed && !raw.statesTrimmed) {
        await global.chrome?.storage?.local?.set?.({ [ACTIVE_STORAGE_KEY]: trimmed }).catch(() => {});
      }
      return trimmed;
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
    } catch (err) {
      if (typeof global.indexedDB !== 'undefined') {
        console.warn?.('[YogiPetLoader] IndexedDB delete failed:', err);
      }
    }
    const active = await getActivePet();
    if (active?.id === petId) {
      await setActivePet(null);
    }
  }

  global.YogiPetLoader = Object.freeze({
    DEFAULT_GRID,
    DEFAULT_STATE_ROWS,
    MAX_SINGLE_FILE_BYTES,
    MAX_ZIP_BYTES,
    SUPPORTED_IMAGE_EXT_RE,
    isSupportedImageFile,
    countNonEmptyFramesInRow,
    trimStatesWithImageData,
    trimStatesFromBitmap,
    trimPetSpriteStates,
    extractZipEntries,
    parsePetJson,
    parsePetZipBuffer,
    parseUploadedFiles,
    stripPetPayload,
    savePetToStore,
    listStoredPets,
    setActivePet,
    getActivePet,
    deleteStoredPet,
  });
})(globalThis);
