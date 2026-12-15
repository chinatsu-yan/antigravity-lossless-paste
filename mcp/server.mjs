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

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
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
      'Inspect an image file on disk to get its exact native pixel dimensions, format, byte size, aspect ratio, and whether high-res tiling is recommended.',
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
      'Losslessly slice a high-resolution, wide spreadsheet, or long vertical screenshot into overlapping 1:1 native-resolution PNG tiles so small CJK/code text can be read with view_file at full clarity.',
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
];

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
        tilingRecommended: maxDim > 1400 || aspectRatio > 2.2,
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
          capabilities: { tools: {} },
          serverInfo: SERVER_INFO,
        },
      };
    }

    if (msg.method === 'ping') {
      return { jsonrpc: '2.0', id: msg.id, result: {} };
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
        return {
          jsonrpc: '2.0',
          id: msg.id,
          result: {
            content: [
              {
                type: 'text',
                text: JSON.stringify(data, null, 2),
              },
            ],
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
