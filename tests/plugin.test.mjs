import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

import {
  computeTileGrid,
  cropImageRegion,
  decodePng,
  encodePng,
  formatAntigravityPill,
  inspectImage,
  tileImageLossless,
} from '../scripts/image-ops.mjs';
import { evaluatePreInvocation, shouldRecommendTiling } from '../scripts/pre-invocation.mjs';
import { handleRpcMessage } from '../mcp/server.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');

function makeSyntheticRgba(width, height) {
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      rgba[i] = (x * 7 + y * 3) & 0xff;
      rgba[i + 1] = (x * 13 + y * 5) & 0xff;
      rgba[i + 2] = ((x ^ y) * 11) & 0xff;
      rgba[i + 3] = (x + y) % 17 === 0 ? 200 : 255;
    }
  }
  return rgba;
}

test('Plugin manifests and JSON files are valid and adhere to Antigravity schemas', () => {
  const pluginJson = JSON.parse(readFileSync(join(ROOT, 'plugin.json'), 'utf8'));
  assert.equal(pluginJson.name, 'antigravity-lossless-paste');

  const mcpJson = JSON.parse(readFileSync(join(ROOT, 'mcp_config.json'), 'utf8'));
  assert.equal(mcpJson.mcpServers.img.command, 'node');
  assert.deepEqual(mcpJson.mcpServers.img.args, ['${PLUGIN_ROOT}/mcp/server.mjs']);

  const hooksJson = JSON.parse(readFileSync(join(ROOT, 'hooks.json'), 'utf8'));
  const preInv = hooksJson['lossless-clipboard-context'].PreInvocation;
  assert.ok(Array.isArray(preInv) && preInv.length === 1);
  assert.equal(preInv[0].type, 'command');
  assert.equal(preInv[0].command, 'node scripts/pre-invocation.mjs');

  const sidecarJson = JSON.parse(readFileSync(join(ROOT, 'sidecars/panel/sidecar.json'), 'utf8'));
  assert.equal(sidecarJson.has_web_ui, true);
  assert.equal(sidecarJson.ui_config.views[0].entrypoint, 'SIDECAR_UI_ENTRYPOINT_AUX_PANE');

  // Verify no hardcoded personal paths leaked into any script or markdown
  for (const rel of [
    'scripts/clipboard-daemon.ps1',
    'scripts/get-clipboard.ps1',
    'scripts/restore-bitmap.ps1',
    'scripts/image-crop.ps1',
    'skills/lossless-paste/SKILL.md',
    'rules/AGENTS.md',
    'install.ps1',
  ]) {
    const content = readFileSync(join(ROOT, rel), 'utf8');
    assert.ok(!/C:\/Users\/(?!\.\.\.)[a-zA-Z0-9_-]+\//.test(content), `Unexpected hardcoded user path in ${rel}`);
  }
});

test('formatAntigravityPill encodes Windows paths and special characters properly', () => {
  const pill = formatAntigravityPill('C:\\Users\\Alice\\截图 [1] (copy) 50%.png');
  assert.equal(
    pill,
    '[截图 (1) (copy) 50%.png](file;file:///C:/Users/Alice/截图%20%5B1%5D%20%28copy%29%2050%25.png)'
  );
});

test('Pure-Node lossless PNG encode/decode is 100% bit-exact', () => {
  const w = 137;
  const h = 89;
  const src = makeSyntheticRgba(w, h);
  const png = encodePng(w, h, src);
  const decoded = decodePng(png);
  assert.equal(decoded.width, w);
  assert.equal(decoded.height, h);
  assert.equal(Buffer.compare(Buffer.from(src), Buffer.from(decoded.rgba)), 0);
});

test('Pure-Node PNG decoder handles all 5 PNG scanline filters (None/Sub/Up/Avg/Paeth) and RGB color type 2', () => {
  // Build a valid 5-row, 12-col RGB PNG where row y uses PNG filter type y (0..4)
  const w = 12;
  const h = 5;
  const bpp = 3;
  const stride = w * bpp;
  const rawPixels = new Uint8Array(h * stride);
  for (let i = 0; i < rawPixels.length; i++) rawPixels[i] = (i * 29 + 7) & 0xff;

  const filtered = Buffer.alloc(h * (stride + 1));
  const paeth = (a, b, c) => {
    const p = a + b - c;
    const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  };
  for (let y = 0; y < h; y++) {
    const ftype = y;
    filtered[y * (stride + 1)] = ftype;
    for (let i = 0; i < stride; i++) {
      const x = rawPixels[y * stride + i];
      const a = i >= bpp ? rawPixels[y * stride + i - bpp] : 0;
      const b = y > 0 ? rawPixels[(y - 1) * stride + i] : 0;
      const c = i >= bpp && y > 0 ? rawPixels[(y - 1) * stride + i - bpp] : 0;
      let pred = 0;
      if (ftype === 1) pred = a;
      else if (ftype === 2) pred = b;
      else if (ftype === 3) pred = (a + b) >> 1;
      else if (ftype === 4) pred = paeth(a, b, c);
      filtered[y * (stride + 1) + 1 + i] = (x - pred) & 0xff;
    }
  }

  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    return Buffer.concat([len, Buffer.from(type, 'ascii'), data, Buffer.alloc(4)]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2; // RGB

  const pngBuf = Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(filtered)), chunk('IEND', Buffer.alloc(0))]);
  const decoded = decodePng(pngBuf);
  assert.equal(decoded.width, w);
  assert.equal(decoded.height, h);
  for (let p = 0; p < w * h; p++) {
    assert.equal(decoded.rgba[p * 4], rawPixels[p * 3]);
    assert.equal(decoded.rgba[p * 4 + 1], rawPixels[p * 3 + 1]);
    assert.equal(decoded.rgba[p * 4 + 2], rawPixels[p * 3 + 2]);
    assert.equal(decoded.rgba[p * 4 + 3], 255);
  }
});

test('Wide high-res screenshot tiling and ROI region zoom are pixel-exact and overlapping', () => {
  const workDir = mkdtempSync(join(tmpdir(), 'ag-lossless-test-'));
  try {
    const w = 2500;
    const h = 520;
    const srcRgba = makeSyntheticRgba(w, h);
    const imgPath = join(workDir, 'wide_table_2500x520.png');
    writeFileSync(imgPath, encodePng(w, h, srcRgba));

    const info = inspectImage(imgPath);
    assert.equal(info.format, 'png');
    assert.equal(info.width, w);
    assert.equal(info.height, h);
    assert.equal(info.tilingRecommended, false);

    const tiled = tileImageLossless(imgPath, { maxTileSize: 1000, overlapRatio: 0.12, outputDir: join(workDir, 'tiles') });
    assert.equal(tiled.rows, 1);
    assert.equal(tiled.cols, 3);
    assert.equal(tiled.tiles.length, 3);

    // Adjacent tiles must overlap and span the full width 0..2500
    assert.equal(tiled.tiles[0].x, 0);
    assert.ok(tiled.tiles[0].x + tiled.tiles[0].width > tiled.tiles[1].x, 'Tile 0 and 1 should overlap');
    assert.ok(tiled.tiles[1].x + tiled.tiles[1].width > tiled.tiles[2].x, 'Tile 1 and 2 should overlap');
    assert.equal(tiled.tiles[2].x + tiled.tiles[2].width, w);

    // Pixel-exact check on every generated tile
    for (const tile of tiled.tiles) {
      assert.ok(existsSync(tile.path));
      const dec = decodePng(readFileSync(tile.path));
      assert.equal(dec.width, tile.width);
      assert.equal(dec.height, tile.height);
      for (const [dx, dy] of [
        [0, 0],
        [Math.floor(tile.width / 2), Math.floor(tile.height / 2)],
        [tile.width - 1, tile.height - 1],
      ]) {
        const ti = (dy * dec.width + dx) * 4;
        const si = ((tile.y + dy) * w + (tile.x + dx)) * 4;
        assert.deepEqual(
          Array.from(dec.rgba.subarray(ti, ti + 4)),
          Array.from(srcRgba.subarray(si, si + 4)),
          `Pixel mismatch in tile r${tile.row}c${tile.col} at (${dx},${dy})`
        );
      }
    }

    // Region crop with 2x nearest-neighbor magnification
    const cropped = cropImageRegion(imgPath, {
      x: 100,
      y: 50,
      width: 40,
      height: 30,
      scale: 2,
      outputDir: join(workDir, 'crops'),
    });
    assert.equal(cropped.outputWidth, 80);
    assert.equal(cropped.outputHeight, 60);
    const decCrop = decodePng(readFileSync(cropped.path));
    // Each 2x2 block at (2*dx, 2*dy) must match original pixel (100+dx, 50+dy)
    const si = (55 * w + 110) * 4;
    const expectedPx = Array.from(srcRgba.subarray(si, si + 4));
    for (let oy = 0; oy < 2; oy++) {
      for (let ox = 0; ox < 2; ox++) {
        const ci = ((5 * 2 + oy) * 80 + (10 * 2 + ox)) * 4;
        assert.deepEqual(Array.from(decCrop.rgba.subarray(ci, ci + 4)), expectedPx);
      }
    }

    // Normalized coordinate crop
    const normCrop = cropImageRegion(imgPath, {
      normX: 0.5,
      normY: 0.25,
      normWidth: 0.2,
      normHeight: 0.5,
      outputDir: join(workDir, 'crops'),
    });
    assert.equal(normCrop.x, 1250);
    assert.equal(normCrop.y, 130);
    assert.equal(normCrop.width, 500);
    assert.equal(normCrop.height, 260);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});

test('PreInvocation hook enforces invocationNum === 0, strict protojson schema, and deduplication', () => {
  const workDir = mkdtempSync(join(tmpdir(), 'ag-hook-test-'));
  try {
    const imgPath = join(workDir, 'clip_20261215_2560x1440_abcdef12.png');
    writeFileSync(imgPath, encodePng(16, 16, makeSyntheticRgba(16, 16)));
    const stateFile = join(workDir, 'state.json');
    const hookStateFile = join(workDir, 'hook_state.json');

    writeFileSync(
      stateFile,
      JSON.stringify({
        version: 1,
        updatedAt: new Date().toISOString(),
        kind: 'bitmap',
        latest: {
          path: imgPath,
          name: 'clip_20261215_2560x1440_abcdef12.png',
          width: 2560,
          height: 1440,
          size: 512000,
          sha256: 'abcdef123456',
          createdAt: new Date().toISOString(),
        },
        history: [],
      })
    );

    assert.equal(shouldRecommendTiling(2560, 1440), false);
    assert.equal(shouldRecommendTiling(800, 600), false);

    // invocationNum === 1 must return empty object
    const skipRes = evaluatePreInvocation({ conversationId: 'c1', invocationNum: 1 }, { stateFile, hookStateFile });
    assert.deepEqual(skipRes, {});

    // invocationNum === 0 emits strict systemMessage step
    const firstRes = evaluatePreInvocation({ conversationId: 'c1', invocationNum: 0 }, { stateFile, hookStateFile });
    assert.deepEqual(Object.keys(firstRes), ['injectSteps']);
    assert.equal(firstRes.injectSteps.length, 1);
    assert.ok(firstRes.injectSteps[0].systemMessage.systemMessage.includes(imgPath));
    assert.ok(firstRes.injectSteps[0].systemMessage.systemMessage.includes('view_file'));
    assert.ok(firstRes.injectSteps[0].systemMessage.systemMessage.includes('crop_image_region'));
    assert.ok(!firstRes.injectSteps[0].systemMessage.systemMessage.includes('tile_image_lossless'));

    // Second invocation for same conversation + same image is deduplicated
    const dupRes = evaluatePreInvocation({ conversationId: 'c1', invocationNum: 0 }, { stateFile, hookStateFile });
    assert.deepEqual(dupRes, {});

    // Real CLI execution test via stdin/stdout
    const cliProc = spawnSync(process.execPath, [join(ROOT, 'scripts/pre-invocation.mjs')], {
      input: JSON.stringify({ conversationId: 'c2', invocationNum: 0, artifactDirectoryPath: workDir }),
      env: { ...process.env, LOSSLESS_CLIPBOARD_DIR: workDir, LOSSLESS_SKIP_DAEMON: '1' },
      encoding: 'utf8',
    });
    assert.equal(cliProc.status, 0);
    const parsedCli = JSON.parse(cliProc.stdout);
    assert.ok(parsedCli.injectSteps[0].systemMessage.systemMessage.includes(imgPath));
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});

test('Stdio MCP server handles JSON-RPC initialize, tools/list, and tools/call over real stdio', () => {
  const workDir = mkdtempSync(join(tmpdir(), 'ag-mcp-test-'));
  try {
    const imgPath = join(workDir, 'sample_1800x400.png');
    writeFileSync(imgPath, encodePng(1800, 400, makeSyntheticRgba(1800, 400)));

    // Direct RPC check
    const initResp = handleRpcMessage({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-03-26' },
    });
    assert.equal(initResp.result.protocolVersion, '2025-03-26');
    assert.equal(initResp.result.serverInfo.name, 'antigravity-lossless-image');

    const listResp = handleRpcMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    const toolNames = listResp.result.tools.map((t) => t.name);
    assert.deepEqual(toolNames, [
      'get_clipboard_images',
      'inspect_image_info',
      'tile_image_lossless',
      'crop_image_region',
      'open_panel',
      'panel_state',
      'panel_config',
      'panel_capture',
      'panel_clip',
      'panel_preview',
      'panel_clear',
    ]);
    for (const name of toolNames) {
      const fullName = `mcp_antigravity-lossless-paste_img_${name}`;
      assert.ok(fullName.length <= 64, `Full MCP tool name exceeds 64 chars: ${fullName}`);
    }
    const openPanel = listResp.result.tools.find((t) => t.name === 'open_panel');
    assert.equal(openPanel._meta.ui.resourceUri, 'ui://lossless-paste/panel.html');
    assert.deepEqual(
      openPanel._meta['com.google.antigravity/ui'].entrypoints.map((e) => e.type),
      ['global', 'aux_pane']
    );

    const resList = handleRpcMessage({ jsonrpc: '2.0', id: 21, method: 'resources/list' });
    assert.equal(resList.result.resources[0].uri, 'ui://lossless-paste/panel.html');
    assert.equal(resList.result.resources[0].mimeType, 'text/html;profile=mcp-app');

    const resRead = handleRpcMessage({
      jsonrpc: '2.0',
      id: 22,
      method: 'resources/read',
      params: { uri: 'ui://lossless-paste/panel.html' },
    });
    assert.ok(resRead.result.contents[0].text.includes('<!doctype html>'));

    // End-to-end stdio newline-delimited protocol test
    const requests = [
      JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } }),
      JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
      JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'inspect_image_info', arguments: { image_path: imgPath } },
      }),
      JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'tile_image_lossless', arguments: { image_path: imgPath, max_tile_size: 900 } },
      }),
    ].join('\n') + '\n';

    const proc = spawnSync(process.execPath, [join(ROOT, 'mcp/server.mjs')], {
      input: requests,
      env: { ...process.env, LOSSLESS_CLIPBOARD_DIR: workDir },
      encoding: 'utf8',
    });
    assert.equal(proc.status, 0, proc.stderr);
    const lines = proc.stdout.trim().split('\n').map((l) => JSON.parse(l));
    assert.equal(lines.length, 3); // notification produces no response
    const inspectData = JSON.parse(lines[1].result.content[0].text);
    assert.equal(inspectData.width, 1800);
    assert.equal(inspectData.height, 400);
    assert.equal(inspectData.tilingRecommended, false);

    const tileData = JSON.parse(lines[2].result.content[0].text);
    assert.equal(tileData.cols, 2);
    assert.equal(tileData.rows, 1);
    assert.ok(existsSync(tileData.tiles[0].path));
    assert.ok(existsSync(tileData.tiles[1].path));

    // Also test Content-Length framing compatibility
    const body = JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'ping' });
    const framed = `Content-Length: ${Buffer.byteLength(body, 'utf8')}\r\n\r\n${body}`;
    const procFramed = spawnSync(process.execPath, [join(ROOT, 'mcp/server.mjs')], {
      input: framed,
      env: { ...process.env, LOSSLESS_CLIPBOARD_DIR: workDir },
      encoding: 'utf8',
    });
    assert.equal(procFramed.status, 0);
    assert.ok(procFramed.stdout.startsWith('Content-Length:'));
    assert.ok(procFramed.stdout.includes('"id":9'));
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});

test('computeTileGrid caps extreme dimensions gracefully', () => {
  const grid = computeTileGrid(1000, 30000, { maxTileSize: 1280, maxTiles: 16 });
  assert.ok(grid.tiles.length <= 16);
  assert.equal(grid.tiles[0].y, 0);
  const last = grid.tiles[grid.tiles.length - 1];
  assert.equal(last.y + last.height, 30000);
});
