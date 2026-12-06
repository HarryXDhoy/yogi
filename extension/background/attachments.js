// Client-side Chat Attachment Parser (MV3 Side Panel + Service Worker + Node 20+ compatible).
// Uses pure-JS parsing + built-in DecompressionStream ONLY (zero Node-only imports).

export const ATTACHMENT_LIMITS = Object.freeze({
  MAX_FILES: 3,
  MAX_FILE_BYTES: 8 * 1024 * 1024,
  MAX_TOTAL_BYTES: 12 * 1024 * 1024,
  MAX_TEXT_CHARS: 18_000,
  MAX_IMAGE_EDGE: 1280,
  IMAGE_QUALITY: 0.84,
  MAX_PDF_BINARY_BYTES: 3 * 1024 * 1024,
  MAX_COMBINED_BINARY_B64_CHARS: 4_500_000,
});

const IMAGE_EXT_RE = /\.(?:png|jpe?g|webp|gif)$/i;
const SAFE_RAW_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const TEXT_EXT_RE = /\.(?:txt|md|csv|json|html?|js|mjs|cjs|ts|tsx|jsx|py|css|xml|yaml|yml|log)$/i;
const DOCX_EXT_RE = /\.docx$/i;
const PDF_EXT_RE = /\.pdf$/i;

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

function makeAttachmentId() {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `att_${globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  }
  return `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function bytesToBase64(bytes) {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function readUint16LE(bytes, offset) {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function readUint32LE(bytes, offset) {
  return (
    bytes[offset] |
    (bytes[offset + 1] << 8) |
    (bytes[offset + 2] << 16) |
    (bytes[offset + 3] << 24)
  ) >>> 0;
}

async function decompressBytes(bytes, format, maxOutputBytes = 8 * 1024 * 1024) {
  if (typeof globalThis.DecompressionStream !== 'function') {
    throw new Error('DecompressionStream is unavailable in this environment.');
  }
  const ds = new globalThis.DecompressionStream(format);
  const writer = ds.writable.getWriter();
  const reader = ds.readable.getReader();
  let writeErr = null;
  const writePromise = writer.write(bytes)
    .then(() => writer.close())
    .catch((err) => {
      writeErr = err || new Error('Compressed stream write failed');
    });

  const chunks = [];
  let total = 0;
  let completed = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength) {
        total += value.byteLength;
        if (total > maxOutputBytes) {
          await reader.cancel().catch(() => {});
          await writer.abort().catch(() => {});
          throw new Error('Compressed stream exceeds safety output limit');
        }
        chunks.push(value);
      }
    }
    await writePromise;
    if (writeErr) throw writeErr;
    completed = true;
  } finally {
    if (!completed) {
      await reader.cancel().catch(() => {});
      await writer.abort().catch(() => {});
      await writePromise;
    }
    try { reader.releaseLock?.(); } catch {}
    try { writer.releaseLock?.(); } catch {}
  }

  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.byteLength;
  }
  return out;
}

async function readZipEntries(bytes) {
  const entries = new Map();
  if (!(bytes instanceof Uint8Array) || bytes.length < 22) {
    throw new Error('Invalid archive buffer');
  }

  // Locate End of Central Directory (0x06054b50)
  const minPos = Math.max(0, bytes.length - 65558);
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= minPos; i--) {
    if (readUint32LE(bytes, i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset !== -1) {
    const cdCount = readUint16LE(bytes, eocdOffset + 10);
    let cdOffset = readUint32LE(bytes, eocdOffset + 16);
    for (let idx = 0; idx < cdCount && cdOffset + 46 <= bytes.length; idx++) {
      if (readUint32LE(bytes, cdOffset) !== 0x02014b50) break;
      const compression = readUint16LE(bytes, cdOffset + 10);
      const compSize = readUint32LE(bytes, cdOffset + 20);
      const nameLen = readUint16LE(bytes, cdOffset + 28);
      const extraLen = readUint16LE(bytes, cdOffset + 30);
      const commentLen = readUint16LE(bytes, cdOffset + 32);
      const localHeaderOffset = readUint32LE(bytes, cdOffset + 42);
      const nameBytes = bytes.subarray(cdOffset + 46, cdOffset + 46 + nameLen);
      const name = new TextDecoder('utf-8').decode(nameBytes);

      if (localHeaderOffset + 30 <= bytes.length && readUint32LE(bytes, localHeaderOffset) === 0x04034b50) {
        const lhNameLen = readUint16LE(bytes, localHeaderOffset + 26);
        const lhExtraLen = readUint16LE(bytes, localHeaderOffset + 28);
        const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
        const dataEnd = Math.min(bytes.length, dataStart + compSize);
        if (!name.endsWith('/')) {
          entries.set(name, {
            compression,
            data: bytes.subarray(dataStart, dataEnd),
          });
        }
      }
      cdOffset += 46 + nameLen + extraLen + commentLen;
    }
  } else {
    // Fallback: sequential local file header scan
    let offset = 0;
    while (offset + 30 <= bytes.length && readUint32LE(bytes, offset) === 0x04034b50) {
      const compression = readUint16LE(bytes, offset + 8);
      const compSize = readUint32LE(bytes, offset + 18);
      const nameLen = readUint16LE(bytes, offset + 26);
      const extraLen = readUint16LE(bytes, offset + 28);
      const name = new TextDecoder('utf-8').decode(bytes.subarray(offset + 30, offset + 30 + nameLen));
      const dataStart = offset + 30 + nameLen + extraLen;
      const dataEnd = Math.min(bytes.length, dataStart + compSize);
      if (!name.endsWith('/')) {
        entries.set(name, { compression, data: bytes.subarray(dataStart, dataEnd) });
      }
      if (compSize === 0 && dataStart === offset + 30) break;
      offset = dataEnd;
    }
  }

  return entries;
}

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const cp = parseInt(dec, 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    });
}

export async function parseDocxArrayBuffer(buf) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const entries = await readZipEntries(bytes);
  let docEntry = entries.get('word/document.xml') || null;
  if (!docEntry) {
    for (const [k, v] of entries.entries()) {
      if (k.toLowerCase() === 'word/document.xml') {
        docEntry = v;
        break;
      }
    }
  }
  if (!docEntry) {
    throw new Error('Could not find document content in Word file.');
  }

  let xmlBytes;
  if (docEntry.compression === 0) {
    if (docEntry.data.byteLength > 8 * 1024 * 1024) {
      throw new Error('Document content exceeds safety size limit');
    }
    xmlBytes = docEntry.data;
  } else if (docEntry.compression === 8) {
    xmlBytes = await decompressBytes(docEntry.data, 'deflate-raw', 8 * 1024 * 1024);
  } else {
    throw new Error(`Unsupported compression method: ${docEntry.compression}`);
  }

  const xml = new TextDecoder('utf-8', { fatal: false }).decode(xmlBytes);
  const paragraphs = xml.split(/<\/w:p>/i);
  const lines = [];
  for (const para of paragraphs) {
    if (!para) continue;
    const withBreaks = para
      .replace(/<w:tab[^>]*\/>/gi, '\t')
      .replace(/<w:br[^>]*\/>/gi, '\n')
      .replace(/<w:cr[^>]*\/>/gi, '\n');
    const tokens = [];
    const textRe = /<w:t(?:\s+[^>]*)?>([\s\S]*?)<\/w:t>|<w:delText[^>]*>[\s\S]*?<\/w:delText>/gi;
    let m;
    while ((m = textRe.exec(withBreaks)) !== null) {
      if (m[1] !== undefined) {
        tokens.push(decodeXmlEntities(m[1]));
      }
    }
    const line = tokens.join('').replace(/[ \t]+/g, ' ').trim();
    if (line) lines.push(line);
  }

  return lines.join('\n').slice(0, ATTACHMENT_LIMITS.MAX_TEXT_CHARS).trim();
}

function unescapePdfLiteral(raw) {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch !== '\\') {
      out += ch;
      continue;
    }
    i += 1;
    if (i >= raw.length) break;
    const esc = raw[i];
    if (esc === 'n') out += '\n';
    else if (esc === 'r') out += '\r';
    else if (esc === 't') out += '\t';
    else if (esc === 'b') out += '\b';
    else if (esc === 'f') out += '\f';
    else if (esc === '(' || esc === ')' || esc === '\\') out += esc;
    else if (esc === '\r') {
      if (raw[i + 1] === '\n') i += 1;
    } else if (esc === '\n') {
      // line continuation
    } else if (/[0-7]/.test(esc)) {
      let oct = esc;
      if (i + 1 < raw.length && /[0-7]/.test(raw[i + 1])) oct += raw[++i];
      if (i + 1 < raw.length && /[0-7]/.test(raw[i + 1])) oct += raw[++i];
      out += String.fromCharCode(parseInt(oct, 8));
    } else {
      out += esc;
    }
  }
  return out;
}

function decodePdfHexString(hexRaw) {
  const hex = String(hexRaw || '').replace(/\s+/g, '');
  if (!hex) return '';
  const padded = hex.length % 2 === 1 ? `${hex}0` : hex;
  const bytes = new Uint8Array(padded.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(padded.slice(i * 2, i * 2 + 2), 16) || 0;
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let out = '';
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      out += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
    }
    return out;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

function extractTextFromPdfContentStream(contentStr) {
  const chunks = [];
  const btRe = /\bBT\b([\s\S]*?)\bET\b/g;
  let btMatch;
  const blocks = [];
  while ((btMatch = btRe.exec(contentStr)) !== null) {
    blocks.push(btMatch[1]);
  }
  const scanTargets = blocks.length > 0 ? blocks : [contentStr];

  for (const block of scanTargets) {
    // Scan literal strings (...) and hex strings <...> followed by Tj / TJ / ' / "
    let i = 0;
    const len = block.length;
    while (i < len) {
      const ch = block[i];
      if (ch === '(') {
        let depth = 1;
        let j = i + 1;
        while (j < len && depth > 0) {
          if (block[j] === '\\') {
            j += 2;
            continue;
          }
          if (block[j] === '(') depth += 1;
          else if (block[j] === ')') depth -= 1;
          j += 1;
        }
        const rawLit = block.slice(i + 1, Math.max(i + 1, j - 1));
        const decoded = unescapePdfLiteral(rawLit);
        if (decoded) chunks.push(decoded);
        i = j;
      } else if (ch === '<' && block[i + 1] !== '<') {
        const end = block.indexOf('>', i + 1);
        if (end !== -1) {
          const hexContent = block.slice(i + 1, end);
          if (/^[0-9a-fA-F\s]+$/.test(hexContent)) {
            const decoded = decodePdfHexString(hexContent);
            if (decoded) chunks.push(decoded);
          }
          i = end + 1;
        } else {
          i += 1;
        }
      } else if ((ch === 'T' && (block[i + 1] === 'd' || block[i + 1] === 'D' || block[i + 1] === '*')) || ch === '\n') {
        if (chunks.length > 0 && chunks[chunks.length - 1] !== '\n') {
          chunks.push(' ');
        }
        i += 1;
      } else {
        i += 1;
      }
    }
    if (chunks.length > 0 && chunks[chunks.length - 1] !== '\n') {
      chunks.push('\n');
    }
  }

  return chunks
    .join('')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function bytesToLatin1(bytes) {
  let out = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    out += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return out;
}

export async function extractPdfTextFromBuffer(buf) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (bytes.length < 8) return '';
  const latin1 = bytesToLatin1(bytes);
  const extractedParts = [];

  // 1. Scan PDF stream ... endstream sections (including FlateDecode streams)
  let searchPos = 0;
  let streamCount = 0;
  while (searchPos < latin1.length && streamCount < 120) {
    const streamKwIdx = latin1.indexOf('stream', searchPos);
    if (streamKwIdx === -1) break;
    // Check that 'stream' is followed by \r\n or \n or \r
    let dataStart = streamKwIdx + 6;
    if (latin1[dataStart] === '\r' && latin1[dataStart + 1] === '\n') dataStart += 2;
    else if (latin1[dataStart] === '\n' || latin1[dataStart] === '\r') dataStart += 1;
    else {
      searchPos = streamKwIdx + 6;
      continue;
    }
    const endStreamIdx = latin1.indexOf('endstream', dataStart);
    if (endStreamIdx === -1) break;
    streamCount += 1;

    const dictHeader = latin1.slice(Math.max(0, streamKwIdx - 400), streamKwIdx);
    let dataEnd = endStreamIdx;
    while (dataEnd > dataStart && (latin1[dataEnd - 1] === '\n' || latin1[dataEnd - 1] === '\r')) {
      dataEnd -= 1;
    }

    const rawStreamBytes = bytes.subarray(dataStart, dataEnd);
    const isFlate = /\/FlateDecode\b/i.test(dictHeader);
    let streamText = '';

    if (isFlate && rawStreamBytes.length > 0 && rawStreamBytes.length < 4 * 1024 * 1024) {
      let inflated = null;
      try {
        inflated = await decompressBytes(rawStreamBytes, 'deflate', 4 * 1024 * 1024);
      } catch {
        try {
          inflated = await decompressBytes(rawStreamBytes, 'deflate-raw', 4 * 1024 * 1024);
        } catch {
          inflated = null;
        }
      }
      if (inflated) {
        streamText = new TextDecoder('utf-8', { fatal: false }).decode(inflated);
      }
    } else if (!isFlate) {
      streamText = latin1.slice(dataStart, dataEnd);
    }

    if (streamText && (/\bBT\b/.test(streamText) || /\bTj\b|\bTJ\b/.test(streamText))) {
      const piece = extractTextFromPdfContentStream(streamText);
      if (piece) extractedParts.push(piece);
    }

    searchPos = endStreamIdx + 9;
    if (extractedParts.join('\n').length >= ATTACHMENT_LIMITS.MAX_TEXT_CHARS) break;
  }

  // 2. Fallback: direct BT ... ET blocks outside streams
  if (extractedParts.length === 0 && /\bBT\b/.test(latin1)) {
    const direct = extractTextFromPdfContentStream(latin1);
    if (direct) extractedParts.push(direct);
  }

  return extractedParts
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, ATTACHMENT_LIMITS.MAX_TEXT_CHARS);
}

async function resizeImageToDataUrl(bytes, mimeType) {
  const lowerMime = String(mimeType || 'image/png').toLowerCase();
  const canPassRaw = SAFE_RAW_IMAGE_MIMES.has(lowerMime);
  const hasBitmap = typeof globalThis.createImageBitmap === 'function' && typeof globalThis.Blob === 'function';
  if (!hasBitmap) {
    return canPassRaw ? `data:${lowerMime};base64,${bytesToBase64(bytes)}` : null;
  }

  let bmp = null;
  try {
    const blob = new globalThis.Blob([bytes], { type: lowerMime });
    bmp = await globalThis.createImageBitmap(blob);
    const maxEdge = ATTACHMENT_LIMITS.MAX_IMAGE_EDGE;
    const scale = Math.max(bmp.width, bmp.height) > maxEdge
      ? maxEdge / Math.max(bmp.width, bmp.height)
      : 1;
    const outW = Math.max(1, Math.round(bmp.width * scale));
    const outH = Math.max(1, Math.round(bmp.height * scale));

    let canvas = null;
    let ctx = null;
    let isOffscreen = false;
    if (typeof globalThis.OffscreenCanvas === 'function') {
      canvas = new globalThis.OffscreenCanvas(outW, outH);
      ctx = canvas.getContext?.('2d', { willReadFrequently: true }) || canvas.getContext?.('2d');
      isOffscreen = true;
    } else if (typeof globalThis.document?.createElement === 'function') {
      canvas = globalThis.document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      ctx = canvas.getContext?.('2d', { willReadFrequently: true }) || canvas.getContext?.('2d');
    }

    if (!canvas || !ctx) {
      return canPassRaw ? `data:${lowerMime};base64,${bytesToBase64(bytes)}` : null;
    }

    ctx.drawImage(bmp, 0, 0, outW, outH);

    // Check if PNG/WebP/GIF actually contains non-opaque alpha pixels
    let needsAlpha = false;
    if (lowerMime === 'image/png' || lowerMime === 'image/webp' || lowerMime === 'image/gif') {
      try {
        const imgData = ctx.getImageData?.(0, 0, outW, outH);
        const px = imgData?.data;
        if (px) {
          const step = Math.max(4, Math.floor(px.length / 4096) * 4);
          for (let i = 3; i < px.length; i += step) {
            if (px[i] < 250) {
              needsAlpha = true;
              break;
            }
          }
        }
      } catch {}
    }

    const targetMime = needsAlpha ? 'image/png' : 'image/jpeg';
    if (isOffscreen && typeof canvas.convertToBlob === 'function') {
      const outBlob = await canvas.convertToBlob({
        type: targetMime,
        ...(targetMime === 'image/jpeg' ? { quality: ATTACHMENT_LIMITS.IMAGE_QUALITY } : {}),
      });
      const outBytes = new Uint8Array(await outBlob.arrayBuffer());
      return `data:${outBlob.type || targetMime};base64,${bytesToBase64(outBytes)}`;
    }
    if (!isOffscreen && typeof canvas.toDataURL === 'function') {
      return targetMime === 'image/jpeg'
        ? canvas.toDataURL('image/jpeg', ATTACHMENT_LIMITS.IMAGE_QUALITY)
        : canvas.toDataURL('image/png');
    }
    return canPassRaw ? `data:${lowerMime};base64,${bytesToBase64(bytes)}` : null;
  } catch {
    return canPassRaw ? `data:${lowerMime};base64,${bytesToBase64(bytes)}` : null;
  } finally {
    bmp?.close?.();
  }
}

function getErrMessage(locale, key, extra = '') {
  const isEn = locale === 'en';
  const namePart = extra ? ` (${extra})` : '';
  switch (key) {
    case 'too_many':
      return isEn
        ? `You can attach up to ${ATTACHMENT_LIMITS.MAX_FILES} files per message.`
        : `한 번에 최대 ${ATTACHMENT_LIMITS.MAX_FILES}개 파일까지 첨부할 수 있어요.`;
    case 'file_too_large':
      return isEn
        ? `File is too large (max 8 MB per file)${namePart}.`
        : `파일 크기가 너무 커요 (파일당 최대 8MB)${namePart}.`;
    case 'total_too_large':
      return isEn
        ? `Total attachment size exceeds 12 MB${namePart}.`
        : `첨부 파일 전체 크기가 12MB를 넘었어요${namePart}.`;
    case 'pdf_limit':
      return isEn
        ? `Scanned PDF exceeds the 3 MB limit or only 1 scanned PDF can be sent at a time${namePart}.`
        : `스캔된 PDF는 3MB 이하로 한 번에 1개만 첨부할 수 있어요${namePart}.`;
    case 'binary_budget':
      return isEn
        ? `Attached images or PDFs exceed the message size limit${namePart}.`
        : `첨부한 이미지나 PDF 용량이 한도를 넘었어요${namePart}.`;
    case 'unsupported':
    default:
      return isEn
        ? `This file format is not supported${namePart}.`
        : `지원하지 않는 파일 형식이에요${namePart}.`;
  }
}

function inferMimeType(file) {
  const rawMime = String(file?.type || '').trim().toLowerCase();
  const name = String(file?.name || '').toLowerCase();
  if (rawMime) return rawMime;
  if (name.endsWith('.png')) return 'image/png';
  if (name.endsWith('.jpg') || name.endsWith('.jpeg')) return 'image/jpeg';
  if (name.endsWith('.webp')) return 'image/webp';
  if (name.endsWith('.gif')) return 'image/gif';
  if (PDF_EXT_RE.test(name)) return 'application/pdf';
  if (DOCX_EXT_RE.test(name)) return DOCX_MIME;
  if (name.endsWith('.md')) return 'text/markdown';
  if (name.endsWith('.csv')) return 'text/csv';
  if (name.endsWith('.html') || name.endsWith('.htm')) return 'text/html';
  return 'text/plain';
}

function isImageFile(file, mime) {
  return mime.startsWith('image/') || IMAGE_EXT_RE.test(String(file?.name || ''));
}

function isPdfFile(file, mime) {
  return mime === 'application/pdf' || PDF_EXT_RE.test(String(file?.name || ''));
}

function isDocxFile(file, mime) {
  return mime === DOCX_MIME || DOCX_EXT_RE.test(String(file?.name || ''));
}

function isTextFile(file, mime) {
  return (
    mime.startsWith('text/') ||
    mime === 'application/json' ||
    mime === 'application/xml' ||
    mime === 'application/javascript' ||
    TEXT_EXT_RE.test(String(file?.name || ''))
  );
}

async function readFileBytes(file) {
  if (typeof file?.arrayBuffer === 'function') {
    return new Uint8Array(await file.arrayBuffer());
  }
  if (file?.buffer instanceof ArrayBuffer) {
    return new Uint8Array(file.buffer);
  }
  if (typeof file?.text === 'function') {
    return new TextEncoder().encode(await file.text());
  }
  throw new Error('Unreadable file object');
}

export async function parseAttachmentFiles(files, existing = [], { locale = 'ko' } = {}) {
  const list = Array.from(files || []).filter(Boolean);
  const current = Array.isArray(existing) ? existing.slice(0, ATTACHMENT_LIMITS.MAX_FILES) : [];
  const added = [];
  const errors = [];

  let totalBytes = current.reduce((sum, a) => sum + (Number(a?.sizeBytes) || 0), 0);
  let binaryB64Chars = current.reduce((sum, a) => sum + (typeof a?.dataUrl === 'string' ? a.dataUrl.length : 0), 0);
  let binaryPdfCount = current.filter((a) => a?.kind === 'pdf' && typeof a?.dataUrl === 'string' && a.dataUrl.length > 0).length;

  for (const file of list) {
    const name = String(file.name || 'file').slice(0, 140);
    if (current.length + added.length >= ATTACHMENT_LIMITS.MAX_FILES) {
      errors.push(getErrMessage(locale, 'too_many'));
      break;
    }

    let bytes;
    try {
      bytes = await readFileBytes(file);
    } catch {
      errors.push(getErrMessage(locale, 'unsupported', name));
      continue;
    }

    const sizeBytes = Number.isFinite(file.size) ? file.size : bytes.byteLength;
    if (sizeBytes > ATTACHMENT_LIMITS.MAX_FILE_BYTES) {
      errors.push(getErrMessage(locale, 'file_too_large', name));
      continue;
    }
    if (totalBytes + sizeBytes > ATTACHMENT_LIMITS.MAX_TOTAL_BYTES) {
      errors.push(getErrMessage(locale, 'total_too_large', name));
      continue;
    }

    const mimeType = inferMimeType(file);

    if (isImageFile(file, mimeType)) {
      const dataUrl = await resizeImageToDataUrl(bytes, mimeType);
      if (!dataUrl) {
        errors.push(getErrMessage(locale, 'unsupported', name));
        continue;
      }
      if (binaryB64Chars + dataUrl.length > ATTACHMENT_LIMITS.MAX_COMBINED_BINARY_B64_CHARS) {
        errors.push(getErrMessage(locale, 'binary_budget', name));
        continue;
      }
      const outMime = /^data:(image\/[a-z0-9.+-]+)/i.exec(dataUrl)?.[1] || mimeType;
      const item = {
        id: makeAttachmentId(),
        name,
        mimeType: outMime,
        sizeBytes,
        kind: 'image',
        dataUrl,
      };
      added.push(item);
      totalBytes += sizeBytes;
      binaryB64Chars += dataUrl.length;
      continue;
    }

    if (isDocxFile(file, mimeType)) {
      try {
        const text = await parseDocxArrayBuffer(bytes);
        const item = {
          id: makeAttachmentId(),
          name,
          mimeType: DOCX_MIME,
          sizeBytes,
          kind: 'text',
          text: text.slice(0, ATTACHMENT_LIMITS.MAX_TEXT_CHARS),
        };
        added.push(item);
        totalBytes += sizeBytes;
      } catch {
        errors.push(getErrMessage(locale, 'unsupported', name));
      }
      continue;
    }

    if (isPdfFile(file, mimeType)) {
      const extracted = await extractPdfTextFromBuffer(bytes).catch(() => '');
      if (extracted.length >= 120) {
        const item = {
          id: makeAttachmentId(),
          name,
          mimeType: 'application/pdf',
          sizeBytes,
          kind: 'text',
          text: extracted.slice(0, ATTACHMENT_LIMITS.MAX_TEXT_CHARS),
        };
        added.push(item);
        totalBytes += sizeBytes;
      } else {
        if (binaryPdfCount >= 1 || sizeBytes > ATTACHMENT_LIMITS.MAX_PDF_BINARY_BYTES) {
          errors.push(getErrMessage(locale, 'pdf_limit', name));
          continue;
        }
        const dataUrl = `data:application/pdf;base64,${bytesToBase64(bytes)}`;
        if (binaryB64Chars + dataUrl.length > ATTACHMENT_LIMITS.MAX_COMBINED_BINARY_B64_CHARS) {
          errors.push(getErrMessage(locale, 'binary_budget', name));
          continue;
        }
        const item = {
          id: makeAttachmentId(),
          name,
          mimeType: 'application/pdf',
          sizeBytes,
          kind: 'pdf',
          ...(extracted ? { text: extracted } : {}),
          dataUrl,
        };
        added.push(item);
        totalBytes += sizeBytes;
        binaryB64Chars += dataUrl.length;
        binaryPdfCount += 1;
      }
      continue;
    }

    if (isTextFile(file, mimeType)) {
      const decoded = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
      const item = {
        id: makeAttachmentId(),
        name,
        mimeType,
        sizeBytes,
        kind: 'text',
        text: decoded.slice(0, ATTACHMENT_LIMITS.MAX_TEXT_CHARS),
      };
      added.push(item);
      totalBytes += sizeBytes;
      continue;
    }

    errors.push(getErrMessage(locale, 'unsupported', name));
  }

  return {
    attachments: [...current, ...added].slice(0, ATTACHMENT_LIMITS.MAX_FILES),
    added,
    errors,
  };
}

export function sanitizeAttachmentsForRequest(list, { includeBinary = true } = {}) {
  if (!Array.isArray(list) || list.length === 0) return [];
  const out = [];
  let binaryChars = 0;
  let pdfBinaryCount = 0;

  for (const raw of list.slice(0, ATTACHMENT_LIMITS.MAX_FILES)) {
    if (!raw || typeof raw !== 'object') continue;
    const kind = ['text', 'image', 'pdf'].includes(raw.kind) ? raw.kind : 'text';
    const name = String(raw.name || 'file').slice(0, 140);
    const mimeType = String(raw.mimeType || 'application/octet-stream').slice(0, 120);
    const sizeBytes = Number.isFinite(raw.sizeBytes) ? Math.max(0, Math.floor(raw.sizeBytes)) : 0;
    const text = typeof raw.text === 'string' && raw.text
      ? raw.text.slice(0, ATTACHMENT_LIMITS.MAX_TEXT_CHARS)
      : '';
    const summary = typeof raw.summary === 'string' && raw.summary
      ? raw.summary.slice(0, 400)
      : '';

    const item = {
      id: typeof raw.id === 'string' && raw.id ? raw.id.slice(0, 64) : makeAttachmentId(),
      name,
      mimeType,
      sizeBytes,
      kind,
      ...(text ? { text } : {}),
      ...(!text && summary ? { summary } : {}),
    };

    if (includeBinary && (kind === 'image' || kind === 'pdf') && typeof raw.dataUrl === 'string' && raw.dataUrl.startsWith('data:')) {
      const isPdf = kind === 'pdf';
      const canIncludePdf = !isPdf || pdfBinaryCount < 1;
      if (canIncludePdf && binaryChars + raw.dataUrl.length <= ATTACHMENT_LIMITS.MAX_COMBINED_BINARY_B64_CHARS) {
        item.dataUrl = raw.dataUrl;
        binaryChars += raw.dataUrl.length;
        if (isPdf) pdfBinaryCount += 1;
      }
    }

    out.push(item);
  }
  return out;
}

export function sanitizeAttachmentsForStorage(list) {
  if (!Array.isArray(list) || list.length === 0) return [];
  const out = [];
  for (const raw of list.slice(0, ATTACHMENT_LIMITS.MAX_FILES)) {
    if (!raw || typeof raw !== 'object') continue;
    const kind = ['text', 'image', 'pdf'].includes(raw.kind) ? raw.kind : 'text';
    const summary = typeof raw.summary === 'string' && raw.summary
      ? raw.summary.slice(0, 300)
      : (typeof raw.text === 'string' && raw.text ? raw.text.slice(0, 300) : '');
    out.push({
      id: typeof raw.id === 'string' && raw.id ? raw.id.slice(0, 64) : makeAttachmentId(),
      name: String(raw.name || 'file').slice(0, 140),
      mimeType: String(raw.mimeType || 'application/octet-stream').slice(0, 120),
      sizeBytes: Number.isFinite(raw.sizeBytes) ? Math.max(0, Math.floor(raw.sizeBytes)) : 0,
      kind,
      ...(summary ? { summary } : {}),
    });
  }
  return out;
}
