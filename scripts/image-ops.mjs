/**
 * Zero-dependency lossless image inspection, PNG codec, tiling, and region cropping engine.
 *
 * - Pure Node.js (`node:zlib`) lossless PNG decoder & encoder supporting 8-bit
 *   Grayscale (0), RGB (2), Indexed/PLTE+tRNS (3), Grayscale+Alpha (4), and RGBA (6),
 *   with all 5 PNG scanline filters (None, Sub, Up, Average, Paeth).
 * - Fast binary header inspection for PNG, JPEG, BMP, GIF, and WebP.
 * - Automatic Windows .NET `System.Drawing` fallback (`image-crop.ps1`) for JPEG/BMP/GIF
 *   or 16-bit/interlaced PNGs when running on Windows.
 */

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync, inflateSync } from 'node:zlib';

const HERE = dirname(fileURLToPath(import.meta.url));
const PS_CROP_SCRIPT = join(HERE, 'image-crop.ps1');

export function getDataRoot() {
  return process.env.LOSSLESS_CLIPBOARD_DIR || join(homedir(), '.gemini', 'lossless-clipboard');
}

export function formatAntigravityPill(fullPath, isDirectory = false) {
  const clean = String(fullPath).replace(/[\\/]+$/, '');
  const kind = isDirectory ? 'directory' : 'file';
  const name = clean.split(/[\\/]/).pop() || clean;
  const safeLabel = name.replace(/\[/g, '(').replace(/\]/g, ')');
  const norm = clean.replace(/\\/g, '/');
  const uriPath = /^[A-Za-z]:/.test(norm) ? '/' + norm : norm;
  const escaped = uriPath
    .replace(/%/g, '%25')
    .replace(/ /g, '%20')
    .replace(/\(/g, '%28')
    .replace(/\)/g, '%29')
    .replace(/\[/g, '%5B')
    .replace(/\]/g, '%5D')
    .replace(/;/g, '%3B')
    .replace(/#/g, '%23')
    .replace(/\?/g, '%3F');
  return `[${safeLabel}](${kind};file://${escaped})`;
}

// --- CRC32 for PNG chunk encoding ---
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/**
 * Decode an 8-bit non-interlaced PNG buffer into `{ width, height, rgba }`.
 * Throws a descriptive error for unsupported PNG variants so callers can fall back cleanly.
 */
export function decodePng(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 33 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error('Not a valid PNG buffer');
  }

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  let palette = null;
  let trns = null;
  const idatChunks = [];

  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > buffer.length) {
      throw new Error(`Truncated PNG chunk: ${type}`);
    }

    if (type === 'IHDR') {
      width = buffer.readUInt32BE(dataStart);
      height = buffer.readUInt32BE(dataStart + 4);
      bitDepth = buffer[dataStart + 8];
      colorType = buffer[dataStart + 9];
      const compression = buffer[dataStart + 10];
      const filterMethod = buffer[dataStart + 11];
      interlace = buffer[dataStart + 12];
      if (compression !== 0 || filterMethod !== 0) {
        throw new Error('Unsupported PNG compression or filter method');
      }
    } else if (type === 'PLTE') {
      palette = buffer.subarray(dataStart, dataEnd);
    } else if (type === 'tRNS') {
      trns = buffer.subarray(dataStart, dataEnd);
    } else if (type === 'IDAT') {
      idatChunks.push(buffer.subarray(dataStart, dataEnd));
    } else if (type === 'IEND') {
      break;
    }

    offset = dataEnd + 4; // skip CRC
  }

  if (!width || !height) {
    throw new Error('Missing PNG IHDR chunk');
  }
  if (interlace !== 0) {
    throw new Error('Interlaced PNG requires native fallback');
  }
  if (bitDepth !== 8) {
    throw new Error(`Unsupported PNG bit depth ${bitDepth}; requires native fallback`);
  }

  const channelsByColorType = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
  const bpp = channelsByColorType[colorType];
  if (!bpp) {
    throw new Error(`Unsupported PNG color type ${colorType}`);
  }
  if (colorType === 3 && !palette) {
    throw new Error('Indexed PNG missing PLTE chunk');
  }

  const raw = inflateSync(Buffer.concat(idatChunks));
  const stride = width * bpp;
  const expectedMinLen = height * (stride + 1);
  if (raw.length < expectedMinLen) {
    throw new Error(`Inflated PNG data too short (${raw.length} < ${expectedMinLen})`);
  }

  const recon = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const filterType = raw[y * (stride + 1)];
    const srcRow = y * (stride + 1) + 1;
    const dstRow = y * stride;
    const prevRow = (y - 1) * stride;

    for (let i = 0; i < stride; i++) {
      const x = raw[srcRow + i];
      const a = i >= bpp ? recon[dstRow + i - bpp] : 0;
      const b = y > 0 ? recon[prevRow + i] : 0;
      const c = (i >= bpp && y > 0) ? recon[prevRow + i - bpp] : 0;

      let val;
      if (filterType === 0) {
        val = x;
      } else if (filterType === 1) {
        val = (x + a) & 0xff;
      } else if (filterType === 2) {
        val = (x + b) & 0xff;
      } else if (filterType === 3) {
        val = (x + ((a + b) >> 1)) & 0xff;
      } else if (filterType === 4) {
        val = (x + paethPredictor(a, b, c)) & 0xff;
      } else {
        throw new Error(`Unknown PNG filter type ${filterType} at row ${y}`);
      }
      recon[dstRow + i] = val;
    }
  }

  const rgba = new Uint8Array(width * height * 4);
  if (colorType === 6) {
    rgba.set(recon);
  } else if (colorType === 2) {
    for (let p = 0, s = 0, d = 0; p < width * height; p++, s += 3, d += 4) {
      rgba[d] = recon[s];
      rgba[d + 1] = recon[s + 1];
      rgba[d + 2] = recon[s + 2];
      rgba[d + 3] = 255;
    }
  } else if (colorType === 0) {
    for (let p = 0, d = 0; p < width * height; p++, d += 4) {
      const g = recon[p];
      rgba[d] = g;
      rgba[d + 1] = g;
      rgba[d + 2] = g;
      rgba[d + 3] = 255;
    }
  } else if (colorType === 4) {
    for (let p = 0, s = 0, d = 0; p < width * height; p++, s += 2, d += 4) {
      const g = recon[s];
      rgba[d] = g;
      rgba[d + 1] = g;
      rgba[d + 2] = g;
      rgba[d + 3] = recon[s + 1];
    }
  } else if (colorType === 3) {
    for (let p = 0, d = 0; p < width * height; p++, d += 4) {
      const idx = recon[p];
      rgba[d] = palette[idx * 3] ?? 0;
      rgba[d + 1] = palette[idx * 3 + 1] ?? 0;
      rgba[d + 2] = palette[idx * 3 + 2] ?? 0;
      rgba[d + 3] = trns && idx < trns.length ? trns[idx] : 255;
    }
  }

  return { width, height, rgba };
}

function makePngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

/**
 * Encode RGBA pixels into a lossless 8-bit RGBA PNG Buffer (filter type 1 Sub for compact screenshots).
 */
export function encodePng(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // deflate
  ihdr[11] = 0; // standard filter
  ihdr[12] = 0; // non-interlaced

  const stride = width * 4;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    const outRow = y * (stride + 1);
    const inRow = y * stride;
    raw[outRow] = 1; // Sub filter compresses UI/text screenshots much better than None
    for (let i = 0; i < stride; i++) {
      const left = i >= 4 ? rgba[inRow + i - 4] : 0;
      raw[outRow + 1 + i] = (rgba[inRow + i] - left) & 0xff;
    }
  }

  const compressed = deflateSync(raw, { level: 6 });
  return Buffer.concat([
    PNG_SIGNATURE,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', compressed),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}

export function cropRgba(srcRgba, srcW, srcH, x, y, w, h, scale = 1) {
  const cx = Math.max(0, Math.min(Math.round(x), srcW - 1));
  const cy = Math.max(0, Math.min(Math.round(y), srcH - 1));
  const cw = Math.max(1, Math.min(Math.round(w), srcW - cx));
  const ch = Math.max(1, Math.min(Math.round(h), srcH - cy));
  const s = Math.max(1, Math.min(4, Math.round(scale || 1)));

  const outW = cw * s;
  const outH = ch * s;
  const out = new Uint8Array(outW * outH * 4);

  if (s === 1) {
    for (let row = 0; row < ch; row++) {
      const srcOff = ((cy + row) * srcW + cx) * 4;
      const dstOff = row * cw * 4;
      out.set(srcRgba.subarray(srcOff, srcOff + cw * 4), dstOff);
    }
  } else {
    for (let row = 0; row < ch; row++) {
      const srcRowOff = ((cy + row) * srcW + cx) * 4;
      for (let col = 0; col < cw; col++) {
        const sp = srcRowOff + col * 4;
        const r = srcRgba[sp];
        const g = srcRgba[sp + 1];
        const b = srcRgba[sp + 2];
        const a = srcRgba[sp + 3];
        for (let dy = 0; dy < s; dy++) {
          const dstRowOff = ((row * s + dy) * outW + col * s) * 4;
          for (let dx = 0; dx < s; dx++) {
            const dp = dstRowOff + dx * 4;
            out[dp] = r;
            out[dp + 1] = g;
            out[dp + 2] = b;
            out[dp + 3] = a;
          }
        }
      }
    }
  }

  return { x: cx, y: cy, width: cw, height: ch, outputWidth: outW, outputHeight: outH, scale: s, rgba: out };
}

/**
 * Inspect image headers (PNG, JPEG, BMP, GIF, WebP) without external dependencies.
 */
export function parseImageHeader(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;

  // PNG
  if (buf.length >= 24 && buf.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return {
      format: 'png',
      width: buf.readUInt32BE(16),
      height: buf.readUInt32BE(20),
    };
  }

  // GIF
  const head6 = buf.toString('ascii', 0, 6);
  if ((head6 === 'GIF87a' || head6 === 'GIF89a') && buf.length >= 10) {
    return {
      format: 'gif',
      width: buf.readUInt16LE(6),
      height: buf.readUInt16LE(8),
    };
  }

  // BMP
  if (buf[0] === 0x42 && buf[1] === 0x4d && buf.length >= 26) {
    return {
      format: 'bmp',
      width: Math.abs(buf.readInt32LE(18)),
      height: Math.abs(buf.readInt32LE(22)),
    };
  }

  // WebP
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP' && buf.length >= 30) {
    const chunk = buf.toString('ascii', 12, 16);
    if (chunk === 'VP8X') {
      const w = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
      const h = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
      return { format: 'webp', width: w, height: h };
    }
    if (chunk === 'VP8 ' && buf.length >= 30) {
      const w = buf.readUInt16LE(26) & 0x3fff;
      const h = buf.readUInt16LE(28) & 0x3fff;
      return { format: 'webp', width: w, height: h };
    }
    if (chunk === 'VP8L' && buf.length >= 25) {
      const bits = buf.readUInt32LE(21);
      const w = (bits & 0x3fff) + 1;
      const h = ((bits >> 14) & 0x3fff) + 1;
      return { format: 'webp', width: w, height: h };
    }
  }

  // JPEG
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const marker = buf[i + 1];
      // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        return {
          format: 'jpeg',
          height: buf.readUInt16BE(i + 5),
          width: buf.readUInt16BE(i + 7),
        };
      }
      if (marker === 0xd9 || marker === 0xda) break;
      const segLen = buf.readUInt16BE(i + 2);
      if (segLen < 2) break;
      i += 2 + segLen;
    }
  }

  return null;
}

export function computeTileGrid(width, height, options = {}) {
  const maxTileSize = Math.max(256, Math.min(4096, Math.round(options.maxTileSize || 1280)));
  const overlapRatio = Math.max(0, Math.min(0.4, Number(options.overlapRatio ?? 0.12)));
  const maxTiles = Math.max(1, Math.min(36, Math.round(options.maxTiles || 16)));

  let cols = Math.max(1, Math.ceil(width / maxTileSize));
  let rows = Math.max(1, Math.ceil(height / maxTileSize));

  // If image is wide or tall enough that aspect ratio exceeds 2.2 even when <= maxTileSize,
  // still split along the long axis so small text isn't squashed.
  if (cols === 1 && rows === 1) {
    if (width / height > 2.2 && width > 1000) cols = 2;
    else if (height / width > 2.2 && height > 1000) rows = 2;
  }

  // Cap total tile count while keeping aspect proportions balanced
  while (cols * rows > maxTiles) {
    if (cols >= rows && cols > 1) cols--;
    else if (rows > 1) rows--;
    else break;
  }

  const baseTileW = width / cols;
  const baseTileH = height / rows;
  const overlapX = cols > 1 ? Math.round(baseTileW * overlapRatio) : 0;
  const overlapY = rows > 1 ? Math.round(baseTileH * overlapRatio) : 0;

  const tiles = [];
  for (let r = 0; r < rows; r++) {
    const rawY0 = Math.floor(r * baseTileH);
    const rawY1 = r === rows - 1 ? height : Math.ceil((r + 1) * baseTileH);
    const y0 = Math.max(0, rawY0 - (r > 0 ? Math.floor(overlapY / 2) : 0));
    const y1 = Math.min(height, rawY1 + (r < rows - 1 ? Math.ceil(overlapY / 2) : 0));

    for (let c = 0; c < cols; c++) {
      const rawX0 = Math.floor(c * baseTileW);
      const rawX1 = c === cols - 1 ? width : Math.ceil((c + 1) * baseTileW);
      const x0 = Math.max(0, rawX0 - (c > 0 ? Math.floor(overlapX / 2) : 0));
      const x1 = Math.min(width, rawX1 + (c < cols - 1 ? Math.ceil(overlapX / 2) : 0));

      tiles.push({
        row: r,
        col: c,
        x: x0,
        y: y0,
        width: x1 - x0,
        height: y1 - y0,
        normBox: {
          x: Number((x0 / width).toFixed(4)),
          y: Number((y0 / height).toFixed(4)),
          width: Number(((x1 - x0) / width).toFixed(4)),
          height: Number(((y1 - y0) / height).toFixed(4)),
        },
      });
    }
  }

  return { rows, cols, maxTileSize, overlapRatio, tiles };
}

export function inspectImage(filePath) {
  const resolved = resolve(filePath);
  if (!existsSync(resolved)) {
    throw new Error(`Image file not found: ${resolved}`);
  }
  const st = statSync(resolved);
  const buf = readFileSync(resolved);
  const header = parseImageHeader(buf);
  if (!header) {
    throw new Error(`Unsupported or unrecognized image format: ${resolved}`);
  }
  const maxDim = Math.max(header.width, header.height);
  const minDim = Math.max(1, Math.min(header.width, header.height));
  const aspectRatio = Number((maxDim / minDim).toFixed(2));
  const tilingRecommended = maxDim > 1400 || aspectRatio > 2.2;
  const grid = tilingRecommended ? computeTileGrid(header.width, header.height) : null;

  return {
    path: resolved,
    name: basename(resolved),
    format: header.format,
    width: header.width,
    height: header.height,
    sizeBytes: st.size,
    aspectRatio,
    tilingRecommended,
    recommendedGrid: grid ? { rows: grid.rows, cols: grid.cols, totalTiles: grid.tiles.length } : null,
  };
}

function getOutputBucketDir(sourcePath, outputDir) {
  if (outputDir) {
    mkdirSync(outputDir, { recursive: true });
    return outputDir;
  }
  const st = statSync(sourcePath);
  const key = createHash('sha256')
    .update(`${resolve(sourcePath)}:${st.size}:${Math.floor(st.mtimeMs)}`)
    .digest('hex')
    .slice(0, 12);
  const dir = join(getDataRoot(), 'tiles', key);
  mkdirSync(dir, { recursive: true });
  return dir;
}

function cropViaWindowsFallback(inputPath, outputPath, x, y, width, height, scale) {
  if (process.platform !== 'win32') {
    throw new Error('Non-PNG / unsupported PNG crop fallback requires Windows System.Drawing');
  }
  const stdout = execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      PS_CROP_SCRIPT,
      '-InputPath',
      inputPath,
      '-OutputPath',
      outputPath,
      '-X',
      String(Math.round(x)),
      '-Y',
      String(Math.round(y)),
      '-Width',
      String(Math.round(width)),
      '-Height',
      String(Math.round(height)),
      '-Scale',
      String(Math.round(scale || 1)),
    ],
    { encoding: 'utf8', timeout: 15000, windowsHide: true }
  );
  return JSON.parse(stdout.trim());
}

/**
 * Losslessly slice an image into overlapping 1:1 PNG tiles.
 */
export function tileImageLossless(filePath, options = {}) {
  const resolved = resolve(filePath);
  const info = inspectImage(resolved);
  const grid = computeTileGrid(info.width, info.height, options);
  const outDir = getOutputBucketDir(resolved, options.outputDir);

  let decoded = null;
  if (info.format === 'png') {
    try {
      decoded = decodePng(readFileSync(resolved));
    } catch {
      decoded = null;
    }
  }

  const results = [];
  for (const t of grid.tiles) {
    const tileName = `tile_r${t.row}_c${t.col}_x${t.x}_y${t.y}_${t.width}x${t.height}.png`;
    const tilePath = join(outDir, tileName);

    if (decoded) {
      const cropped = cropRgba(decoded.rgba, decoded.width, decoded.height, t.x, t.y, t.width, t.height, 1);
      writeFileSync(tilePath, encodePng(cropped.outputWidth, cropped.outputHeight, cropped.rgba));
    } else {
      cropViaWindowsFallback(resolved, tilePath, t.x, t.y, t.width, t.height, 1);
    }

    results.push({
      ...t,
      path: tilePath,
      sizeBytes: statSync(tilePath).size,
    });
  }

  return {
    source: info,
    rows: grid.rows,
    cols: grid.cols,
    outputDir: outDir,
    tiles: results,
  };
}

/**
 * Losslessly crop a specific region (pixel or normalized 0..1 coordinates) with optional 1x..4x magnification.
 */
export function cropImageRegion(filePath, options = {}) {
  const resolved = resolve(filePath);
  const info = inspectImage(resolved);
  const outDir = getOutputBucketDir(resolved, options.outputDir);
  const scale = Math.max(1, Math.min(4, Math.round(options.scale || 1)));

  let x, y, width, height;
  if (
    options.normX !== undefined ||
    options.normY !== undefined ||
    options.normWidth !== undefined ||
    options.normHeight !== undefined
  ) {
    const nx = Math.max(0, Math.min(1, Number(options.normX ?? 0)));
    const ny = Math.max(0, Math.min(1, Number(options.normY ?? 0)));
    const nw = Math.max(0.01, Math.min(1 - nx, Number(options.normWidth ?? 1 - nx)));
    const nh = Math.max(0.01, Math.min(1 - ny, Number(options.normHeight ?? 1 - ny)));
    x = Math.floor(nx * info.width);
    y = Math.floor(ny * info.height);
    width = Math.max(1, Math.ceil(nw * info.width));
    height = Math.max(1, Math.ceil(nh * info.height));
  } else {
    x = Math.max(0, Math.min(info.width - 1, Math.round(Number(options.x ?? 0))));
    y = Math.max(0, Math.min(info.height - 1, Math.round(Number(options.y ?? 0))));
    width = Math.max(1, Math.min(info.width - x, Math.round(Number(options.width ?? info.width - x))));
    height = Math.max(1, Math.min(info.height - y, Math.round(Number(options.height ?? info.height - y))));
  }

  const outName = `crop_x${x}_y${y}_${width}x${height}_${scale}x.png`;
  const outPath = join(outDir, outName);

  let decoded = null;
  if (info.format === 'png') {
    try {
      decoded = decodePng(readFileSync(resolved));
    } catch {
      decoded = null;
    }
  }

  let meta;
  if (decoded) {
    const cropped = cropRgba(decoded.rgba, decoded.width, decoded.height, x, y, width, height, scale);
    writeFileSync(outPath, encodePng(cropped.outputWidth, cropped.outputHeight, cropped.rgba));
    meta = {
      path: outPath,
      x: cropped.x,
      y: cropped.y,
      width: cropped.width,
      height: cropped.height,
      outputWidth: cropped.outputWidth,
      outputHeight: cropped.outputHeight,
      scale: cropped.scale,
    };
  } else {
    meta = cropViaWindowsFallback(resolved, outPath, x, y, width, height, scale);
  }

  return {
    source: info,
    ...meta,
    sizeBytes: statSync(outPath).size,
  };
}
