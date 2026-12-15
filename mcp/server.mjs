#!/usr/bin/env node
/**
 * Zero-dependency Stdio MCP Server for antigravity-lossless-paste.
 *
 * Exposes 4 tools:
 * - get_clipboard_images: Read recent lossless clipboard images (and optionally snapshot live Windows clipboard)
 * - inspect_image_info:   Return native resolution, format, file size, and tiling recommendation
 * - tile_image_lossless:  Losslessly slice high-res / wide / tall images into overlapping 1:1 PNG tiles
 * - crop_image_region:    Losslessly crop pixel or normalized regions with optional 1x..4x magnification
 *
 * Supports both newline-delimited JSON-RPC (MCP standard) and Content-Length framed messages.
 */

import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  cropImageRegion,
  getDataRoot,
  inspectImage,
  tileImageLossless,
} from '../scripts/image-ops.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = process.env.LOSSLESS_PLUGIN_ROOT || process.env.PLUGIN_ROOT || resolve(HERE, '..');
const GET_CLIP_SCRIPT = join(PLUGIN_ROOT, 'scripts', 'get-clipboard.ps1');
const RESTORE_SCRIPT = join(PLUGIN_ROOT, 'scripts', 'restore-bitmap.ps1');
const DAEMON_SCRIPT = join(PLUGIN_ROOT, 'scripts', 'clipboard-daemon.ps1');
const PANEL_HTML_PATH = join(HERE, 'panel-app.html');
const APP_URI = 'ui://lossless-paste/panel.html';

const DEFAULT_PANEL_CONFIG = {
  enabled: true,
  pasteMode: 'pill',
  interceptImageFiles: true,
  retentionDays: 7,
  maxFiles: 100,
  pollIntervalMs: 80,
};

const SERVER_INFO = {
  name: 'antigravity-lossless-image',
  version: '1.0.0',
};

const TOOLS = [
  {
    name: 'get_clipboard_images',
    description:
      'List recently captured lossless PNG images from the Windows clipboard cache (~/.gemini/lossless-clipboard/). Set capture_now=true to immediately extract the current Windows clipboard image.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: {
          type: 'integer',
          description: 'Maximum number of recent lossless images to return (default: 5, max: 30).',
          minimum: 1,
          maximum: 30,
        },
        capture_now: {
          type: 'boolean',
          description: 'If true on Windows, run an immediate STA clipboard snapshot before reading history.',
        },
      },
    },
  },
  {
    name: 'inspect_image_info',
    description:
      'Inspect an image file on disk to get its exact native pixel dimensions, format, byte size, and aspect ratio.',
    inputSchema: {
      type: 'object',
      required: ['image_path'],
      properties: {
        image_path: {
          type: 'string',
          description: 'Absolute path to the local image file.',
        },
      },
    },
  },
  {
    name: 'tile_image_lossless',
    description:
      'Opt-in lossless grid tiling into overlapping 1:1 PNG tiles. Do NOT call automatically on normal screenshots or tables (grid slicing breaks table/row continuity); prefer reading the full lossless original first and using crop_image_region on demand, and reserve tiling for explicit requests or extreme ultra-long captures.',
    inputSchema: {
      type: 'object',
      required: ['image_path'],
      properties: {
        image_path: {
          type: 'string',
          description: 'Absolute path to the original lossless image.',
        },
        max_tile_size: {
          type: 'integer',
          description: 'Target maximum width/height per tile in pixels (default: 1280).',
          minimum: 256,
          maximum: 4096,
        },
        overlap_ratio: {
          type: 'number',
          description: 'Overlap fraction between adjacent tiles so text is never cut across borders (default: 0.12).',
          minimum: 0,
          maximum: 0.4,
        },
        max_tiles: {
          type: 'integer',
          description: 'Maximum number of tiles to generate (default: 16, max: 36).',
          minimum: 1,
          maximum: 36,
        },
      },
    },
  },
  {
    name: 'crop_image_region',
    description:
      'Losslessly crop a region of interest (ROI) from an image using pixel coordinates (x, y, width, height) OR normalized 0..1 coordinates (norm_x, norm_y, norm_width, norm_height), with optional 1x-4x crisp nearest-neighbor zoom.',
    inputSchema: {
      type: 'object',
      required: ['image_path'],
      properties: {
        image_path: {
          type: 'string',
          description: 'Absolute path to the source image.',
        },
        x: { type: 'integer', description: 'Left X pixel coordinate (0-based).' },
        y: { type: 'integer', description: 'Top Y pixel coordinate (0-based).' },
        width: { type: 'integer', description: 'Crop width in pixels.' },
        height: { type: 'integer', description: 'Crop height in pixels.' },
        norm_x: { type: 'number', description: 'Normalized left X (0.0 to 1.0).' },
        norm_y: { type: 'number', description: 'Normalized top Y (0.0 to 1.0).' },
        norm_width: { type: 'number', description: 'Normalized width (0.0 to 1.0).' },
        norm_height: { type: 'number', description: 'Normalized height (0.0 to 1.0).' },
        scale: {
          type: 'integer',
          description: 'Optional integer pixel magnification (1 to 4, default: 1).',
          minimum: 1,
          maximum: 4,
        },
      },
    },
  },
  {
    name: 'open_panel',
    title: '无损剪贴板',
    description:
      'Open the Windows lossless clipboard control panel and original screenshot history gallery.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
    _meta: {
      ui: { resourceUri: APP_URI },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'global', title: '无损剪贴板' },
          { type: 'aux_pane', title: '无损剪贴板' },
        ],
      },
    },
  },
  {
    name: 'panel_state',
    description: 'App-only: read panel config, daemon status, and clipboard history.',
    inputSchema: { type: 'object', properties: {} },
    _meta: { ui: { visibility: ['app'] } },
  },
  {
    name: 'panel_config',
    description: 'App-only: update lossless clipboard daemon config.',
    inputSchema: {
      type: 'object',
      properties: {
        enabled: { type: 'boolean' },
        pasteMode: { type: 'string', enum: ['pill', 'path'] },
        interceptImageFiles: { type: 'boolean' },
      },
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  {
    name: 'panel_capture',
    description: 'App-only: snapshot current Windows clipboard image.',
    inputSchema: { type: 'object', properties: {} },
    _meta: { ui: { visibility: ['app'] } },
  },
  {
    name: 'panel_clip',
    description: 'App-only: copy pill/path text or restore original bitmap to Windows clipboard.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['copy_text', 'restore_bitmap'] },
        path: { type: 'string' },
        text: { type: 'string' },
      },
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  {
    name: 'panel_preview',
    description: 'App-only: read an allowed cached lossless image as a data URL.',
    inputSchema: {
      type: 'object',
      required: ['path'],
      properties: {
        path: { type: 'string' },
      },
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  {
    name: 'panel_clear',
    description: 'App-only: clear cached lossless clipboard images and tiles.',
    inputSchema: { type: 'object', properties: {} },
    _meta: { ui: { visibility: ['app'] } },
  },
];

function getPanelPaths() {
  const dataRoot = getDataRoot();
  return {
    dataRoot,
    imagesDir: join(dataRoot, 'images'),
    tilesDir: join(dataRoot, 'tiles'),
    stateFile: join(dataRoot, 'state.json'),
    configFile: join(dataRoot, 'config.json'),
    statusFile: join(dataRoot, 'daemon_status.json'),
    pidFile: join(dataRoot, 'daemon.pid'),
  };
}

function readJsonSafe(filePath, fallback) {
  if (!existsSync(filePath)) return fallback;
  try {
    return JSON.parse(readFileSync(filePath, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return fallback;
  }
}

function getPanelConfig() {
  const { configFile } = getPanelPaths();
  return { ...DEFAULT_PANEL_CONFIG, ...readJsonSafe(configFile, {}) };
}

function savePanelConfig(patch) {
  const { dataRoot, configFile } = getPanelPaths();
  mkdirSync(dataRoot, { recursive: true });
  const next = {
    ...getPanelConfig(),
    ...(patch && typeof patch === 'object' ? patch : {}),
  };
  next.enabled = Boolean(next.enabled);
  next.pasteMode = next.pasteMode === 'path' ? 'path' : 'pill';
  next.interceptImageFiles = Boolean(next.interceptImageFiles);
  writeFileSync(configFile, JSON.stringify(next, null, 2), 'utf8');
  return next;
}

function isDaemonAlive() {
  const { pidFile } = getPanelPaths();
  if (!existsSync(pidFile)) return false;
  try {
    const pid = Number(readFileSync(pidFile, 'utf8').replace(/^\uFEFF/, '').trim());
    if (!Number.isInteger(pid) || pid <= 0) return false;
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function ensureDaemon() {
  if (process.platform !== 'win32') return false;
  if (isDaemonAlive()) return true;
  if (!existsSync(DAEMON_SCRIPT)) return false;
  try {
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-STA', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', DAEMON_SCRIPT],
      { detached: false, stdio: 'ignore', windowsHide: true }
    );
    child.on('error', () => {});
    child.unref();
    return true;
  } catch {
    return false;
  }
}

function getPanelState() {
  const { stateFile } = getPanelPaths();
  const raw = readJsonSafe(stateFile, { version: 1, updatedAt: null, kind: 'empty', latest: null, history: [] });
  const history = (Array.isArray(raw.history) ? raw.history : []).filter((item) => item?.path && existsSync(item.path));
  return {
    ...raw,
    latest: history[0] || null,
    history,
  };
}

function getPanelStatus() {
  const { statusFile } = getPanelPaths();
  const alive = isDaemonAlive();
  const status = readJsonSafe(statusFile, null);
  return {
    platform: process.platform,
    daemonAlive: alive,
    ...(status || {}),
  };
}

function isAllowedPanelImagePath(targetPath) {
  if (!targetPath || typeof targetPath !== 'string') return false;
  const resolved = resolve(targetPath);
  const { imagesDir } = getPanelPaths();
  const state = getPanelState();
  const inHistory = state.history.some(
    (item) => item.path && resolve(item.path).toLowerCase() === resolved.toLowerCase()
  );
  const inCacheDir = resolved.toLowerCase().startsWith(resolve(imagesDir).toLowerCase());
  return (inHistory || inCacheDir) && existsSync(resolved);
}

function mimeForExt(filePath) {
  const ext = extname(filePath).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.gif') return 'image/gif';
  if (ext === '.bmp') return 'image/bmp';
  return 'application/octet-stream';
}

function handlePanelClipboardAction(args) {
  if (process.platform !== 'win32') {
    return { ok: false, error: 'Clipboard actions require Windows.' };
  }
  const action = args?.action;
  if (action === 'copy_text' && typeof args?.text === 'string') {
    execFileSync(
      'powershell.exe',
      ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', RESTORE_SCRIPT, '-Mode', 'text', '-Value', args.text],
      { timeout: 5000, windowsHide: true }
    );
    return { ok: true };
  }
  if (action === 'restore_bitmap' && isAllowedPanelImagePath(args?.path)) {
    execFileSync(
      'powershell.exe',
      ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', RESTORE_SCRIPT, '-Mode', 'bitmap', '-Value', resolve(args.path)],
      { timeout: 6000, windowsHide: true }
    );
    return { ok: true };
  }
  return { ok: false, error: 'Invalid action or path' };
}

function handlePanelPreview(targetPath) {
  if (!isAllowedPanelImagePath(targetPath)) {
    return { ok: false, error: 'File not allowed or missing' };
  }
  const resolved = resolve(targetPath);
  const bytes = readFileSync(resolved);
  if (bytes.length > 15 * 1024 * 1024) {
    return { ok: false, error: 'Image too large for inline preview (>15MB)' };
  }
  const mime = mimeForExt(resolved);
  return {
    ok: true,
    dataUrl: `data:${mime};base64,${bytes.toString('base64')}`,
    sizeBytes: bytes.length,
  };
}

function handlePanelClearCache() {
  const { imagesDir, tilesDir, stateFile } = getPanelPaths();
  mkdirSync(imagesDir, { recursive: true });
  mkdirSync(tilesDir, { recursive: true });
  for (const f of readdirSync(imagesDir)) {
    if (f.startsWith('clip_')) {
      rmSync(join(imagesDir, f), { force: true });
    }
  }
  rmSync(tilesDir, { recursive: true, force: true });
  mkdirSync(tilesDir, { recursive: true });
  writeFileSync(
    stateFile,
    JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), kind: 'empty', latest: null, history: [] }),
    'utf8'
  );
  return { ok: true, state: getPanelState() };
}

function readClipboardHistory(limit = 5, captureNow = false) {
  if (captureNow && process.platform === 'win32' && existsSync(GET_CLIP_SCRIPT)) {
    try {
      execFileSync(
        'powershell.exe',
        ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', GET_CLIP_SCRIPT],
        { timeout: 6000, windowsHide: true, stdio: 'ignore' }
      );
    } catch {
      // Fall through to read existing state
    }
  }

  const stateFile = join(getDataRoot(), 'state.json');
  if (!existsSync(stateFile)) {
    return {
      dataRoot: getDataRoot(),
      count: 0,
      latest: null,
      images: [],
      note: 'No lossless clipboard images captured yet. Copy a screenshot or run install.ps1 to start the Windows clipboard daemon.',
    };
  }

  const state = JSON.parse(readFileSync(stateFile, 'utf8').replace(/^\uFEFF/, ''));
  const rawList = Array.isArray(state.history) ? state.history : state.latest ? [state.latest] : [];
  const valid = rawList
    .filter((item) => item && item.path && existsSync(item.path))
    .slice(0, Math.max(1, Math.min(30, Number(limit || 5))))
    .map((item) => {
      const maxDim = Math.max(item.width || 0, item.height || 0);
      const minDim = Math.max(1, Math.min(item.width || 1, item.height || 1));
      const aspectRatio = item.width && item.height ? Number((maxDim / minDim).toFixed(2)) : 1;
      return {
        ...item,
        aspectRatio,
        tilingRecommended: false,
      };
    });

  return {
    dataRoot: getDataRoot(),
    updatedAt: state.updatedAt || null,
    count: valid.length,
    latest: valid[0] || null,
    images: valid,
  };
}

export function handleToolCall(name, args = {}) {
  switch (name) {
    case 'get_clipboard_images':
      return readClipboardHistory(args.limit, Boolean(args.capture_now));

    case 'inspect_image_info':
      if (!args.image_path) throw new Error('image_path is required');
      return inspectImage(args.image_path);

    case 'tile_image_lossless':
      if (!args.image_path) throw new Error('image_path is required');
      return tileImageLossless(args.image_path, {
        maxTileSize: args.max_tile_size,
        overlapRatio: args.overlap_ratio,
        maxTiles: args.max_tiles,
      });

    case 'crop_image_region':
      if (!args.image_path) throw new Error('image_path is required');
      return cropImageRegion(args.image_path, {
        x: args.x,
        y: args.y,
        width: args.width,
        height: args.height,
        normX: args.norm_x,
        normY: args.norm_y,
        normWidth: args.norm_width,
        normHeight: args.norm_height,
        scale: args.scale,
      });

    case 'open_panel':
    case 'panel_state':
      ensureDaemon();
      return {
        config: getPanelConfig(),
        status: getPanelStatus(),
        state: getPanelState(),
      };

    case 'panel_config': {
      const config = savePanelConfig(args);
      ensureDaemon();
      return { ok: true, config, status: getPanelStatus() };
    }

    case 'panel_capture':
      ensureDaemon();
      if (process.platform === 'win32' && existsSync(GET_CLIP_SCRIPT)) {
        try {
          execFileSync(
            'powershell.exe',
            ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', GET_CLIP_SCRIPT],
            { timeout: 6000, windowsHide: true, stdio: 'ignore' }
          );
        } catch {}
      }
      return {
        ok: true,
        config: getPanelConfig(),
        status: getPanelStatus(),
        state: getPanelState(),
      };

    case 'panel_clip':
      return handlePanelClipboardAction(args);

    case 'panel_preview':
      return handlePanelPreview(args.path);

    case 'panel_clear':
      return handlePanelClearCache();

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

export function handleRpcMessage(msg) {
  if (!msg || typeof msg !== 'object') return null;

  // Notifications have no id and require no response
  if (msg.id === undefined || msg.id === null) {
    return null;
  }

  try {
    if (msg.method === 'initialize') {
      const protocolVersion = msg.params?.protocolVersion || '2025-03-26';
      return {
        jsonrpc: '2.0',
        id: msg.id,
        result: {
          protocolVersion,
          capabilities: { tools: {}, resources: {} },
          serverInfo: SERVER_INFO,
        },
      };
    }

    if (msg.method === 'ping') {
      return { jsonrpc: '2.0', id: msg.id, result: {} };
    }

    if (msg.method === 'resources/list') {
      return {
        jsonrpc: '2.0',
        id: msg.id,
        result: {
          resources: [
            {
              uri: APP_URI,
              name: '无损剪贴板',
              description: 'Windows Ctrl+V 无损图片直粘控制面板与原图历史画廊',
              mimeType: 'text/html;profile=mcp-app',
              _meta: { ui: { prefersBorder: false } },
            },
          ],
        },
      };
    }

    if (msg.method === 'resources/read') {
      const uri = msg.params?.uri;
      if (uri !== APP_URI) {
        return {
          jsonrpc: '2.0',
          id: msg.id,
          error: { code: -32602, message: `Unknown resource URI: ${uri}` },
        };
      }
      if (!existsSync(PANEL_HTML_PATH)) {
        return {
          jsonrpc: '2.0',
          id: msg.id,
          error: { code: -32603, message: 'panel-app.html not found' },
        };
      }
      const html = readFileSync(PANEL_HTML_PATH, 'utf8');
      return {
        jsonrpc: '2.0',
        id: msg.id,
        result: {
          contents: [
            {
              uri: APP_URI,
              mimeType: 'text/html;profile=mcp-app',
              text: html,
            },
          ],
        },
      };
    }

    if (msg.method === 'tools/list') {
      return {
        jsonrpc: '2.0',
        id: msg.id,
        result: { tools: TOOLS },
      };
    }

    if (msg.method === 'tools/call') {
      const toolName = msg.params?.name;
      const toolArgs = msg.params?.arguments || {};
      try {
        const data = handleToolCall(toolName, toolArgs);
        const isPreview = toolName === 'panel_preview';
        const text = isPreview
          ? JSON.stringify({ ok: data.ok, sizeBytes: data.sizeBytes, error: data.error })
          : JSON.stringify(data, null, 2);
        return {
          jsonrpc: '2.0',
          id: msg.id,
          result: {
            content: [
              {
                type: 'text',
                text,
              },
            ],
            ...(data && typeof data === 'object' ? { structuredContent: data } : {}),
          },
        };
      } catch (toolErr) {
        return {
          jsonrpc: '2.0',
          id: msg.id,
          result: {
            isError: true,
            content: [
              {
                type: 'text',
                text: `Error executing ${toolName}: ${toolErr.message}`,
              },
            ],
          },
        };
      }
    }

    return {
      jsonrpc: '2.0',
      id: msg.id,
      error: {
        code: -32601,
        message: `Method not found: ${msg.method}`,
      },
    };
  } catch (err) {
    return {
      jsonrpc: '2.0',
      id: msg.id,
      error: {
        code: -32603,
        message: err.message || 'Internal error',
      },
    };
  }
}

function startStdioTransport() {
  let buffer = Buffer.alloc(0);
  let useContentLength = false;

  function writeMessage(obj) {
    const json = JSON.stringify(obj);
    if (useContentLength) {
      const byteLen = Buffer.byteLength(json, 'utf8');
      process.stdout.write(`Content-Length: ${byteLen}\r\n\r\n${json}`);
    } else {
      process.stdout.write(`${json}\n`);
    }
  }

  function processBuffer() {
    while (buffer.length > 0) {
      // Skip leading whitespace/newlines for line-delimited mode
      const headStr = buffer.subarray(0, Math.min(buffer.length, 64)).toString('ascii');
      if (/^Content-Length:/i.test(headStr)) {
        useContentLength = true;
        const headerEnd = buffer.indexOf('\r\n\r\n');
        if (headerEnd === -1) return;
        const headerText = buffer.subarray(0, headerEnd).toString('ascii');
        const match = headerText.match(/Content-Length:\s*(\d+)/i);
        if (!match) {
          buffer = buffer.subarray(headerEnd + 4);
          continue;
        }
        const contentLen = Number(match[1]);
        const bodyStart = headerEnd + 4;
        if (buffer.length < bodyStart + contentLen) return;
        const body = buffer.subarray(bodyStart, bodyStart + contentLen).toString('utf8');
        buffer = buffer.subarray(bodyStart + contentLen);
        try {
          const resp = handleRpcMessage(JSON.parse(body));
          if (resp) writeMessage(resp);
        } catch {}
      } else {
        const nlIdx = buffer.indexOf('\n');
        if (nlIdx === -1) return;
        const line = buffer.subarray(0, nlIdx).toString('utf8').trim();
        buffer = buffer.subarray(nlIdx + 1);
        if (!line) continue;
        try {
          const resp = handleRpcMessage(JSON.parse(line));
          if (resp) writeMessage(resp);
        } catch {}
      }
    }
  }

  process.stdin.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    processBuffer();
  });
}

if (
  process.argv[1] &&
  resolve(fileURLToPath(import.meta.url)).toLowerCase() === resolve(process.argv[1]).toLowerCase()
) {
  startStdioTransport();
}
