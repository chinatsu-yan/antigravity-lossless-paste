import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Response, SidecarApp } from 'sidecar_sdk';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPTS_DIR = resolve(HERE, '..', '..', 'scripts');
const DAEMON_SCRIPT = join(SCRIPTS_DIR, 'clipboard-daemon.ps1');
const GET_CLIP_SCRIPT = join(SCRIPTS_DIR, 'get-clipboard.ps1');
const RESTORE_SCRIPT = join(SCRIPTS_DIR, 'restore-bitmap.ps1');

const DATA_ROOT = process.env.LOSSLESS_CLIPBOARD_DIR || join(homedir(), '.gemini', 'lossless-clipboard');
const IMAGES_DIR = join(DATA_ROOT, 'images');
const TILES_DIR = join(DATA_ROOT, 'tiles');
const STATE_FILE = join(DATA_ROOT, 'state.json');
const CONFIG_FILE = join(DATA_ROOT, 'config.json');
const STATUS_FILE = join(DATA_ROOT, 'daemon_status.json');
const PID_FILE = join(DATA_ROOT, 'daemon.pid');

mkdirSync(IMAGES_DIR, { recursive: true });
mkdirSync(TILES_DIR, { recursive: true });

const DEFAULT_CONFIG = {
  enabled: true,
  pasteMode: 'pill',
  interceptImageFiles: true,
  retentionDays: 7,
  maxFiles: 100,
  pollIntervalMs: 80,
};

function readJsonSafe(filePath, fallback) {
  if (!existsSync(filePath)) return fallback;
  try {
    return JSON.parse(readFileSync(filePath, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return fallback;
  }
}

function getConfig() {
  return { ...DEFAULT_CONFIG, ...readJsonSafe(CONFIG_FILE, {}) };
}

function saveConfig(patch) {
  const next = {
    ...getConfig(),
    ...(patch && typeof patch === 'object' ? patch : {}),
  };
  next.enabled = Boolean(next.enabled);
  next.pasteMode = next.pasteMode === 'path' ? 'path' : 'pill';
  next.interceptImageFiles = Boolean(next.interceptImageFiles);
  writeFileSync(CONFIG_FILE, JSON.stringify(next, null, 2), 'utf8');
  return next;
}

function isDaemonAlive() {
  if (!existsSync(PID_FILE)) return false;
  try {
    const pid = Number(readFileSync(PID_FILE, 'utf8').replace(/^\uFEFF/, '').trim());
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

function getState() {
  const raw = readJsonSafe(STATE_FILE, { version: 1, updatedAt: null, kind: 'empty', latest: null, history: [] });
  const history = (Array.isArray(raw.history) ? raw.history : []).filter((item) => item?.path && existsSync(item.path));
  return {
    ...raw,
    latest: history[0] || null,
    history,
  };
}

function getStatus() {
  const alive = isDaemonAlive();
  const status = readJsonSafe(STATUS_FILE, null);
  return {
    platform: process.platform,
    daemonAlive: alive,
    ...(status || {}),
  };
}

function isAllowedImagePath(targetPath) {
  if (!targetPath || typeof targetPath !== 'string') return false;
  const resolved = resolve(targetPath);
  const state = getState();
  const inHistory = state.history.some((item) => item.path && resolve(item.path).toLowerCase() === resolved.toLowerCase());
  const inCacheDir = resolved.toLowerCase().startsWith(resolve(IMAGES_DIR).toLowerCase());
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

ensureDaemon();
setInterval(ensureDaemon, 15000);

const app = new SidecarApp();
const readLocal = (name) => readFileSync(join(HERE, name), 'utf8');

app.page('/', () => readLocal('index.html'));
app.page('/app.js', () => readLocal('app.js'));
app.api('/styles.css', () => new Response(readLocal('styles.css'), { contentType: 'text/css' }), 'GET');

app.api('/api/state', () => ({
  config: getConfig(),
  status: getStatus(),
  state: getState(),
}), 'GET');

app.api('/api/config', (body) => {
  const config = saveConfig(body);
  ensureDaemon();
  return { ok: true, config, status: getStatus() };
}, 'POST');

app.api('/api/capture', () => {
  ensureDaemon();
  if (process.platform === 'win32' && existsSync(GET_CLIP_SCRIPT)) {
    try {
      execFileSync(
        'powershell.exe',
        ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', GET_CLIP_SCRIPT],
        { timeout: 6000, windowsHide: true }
      );
    } catch {}
  }
  return {
    ok: true,
    config: getConfig(),
    status: getStatus(),
    state: getState(),
  };
}, 'POST');

app.api('/api/clipboard-action', (body) => {
  const action = body?.action;
  const targetPath = body?.path;
  const textValue = body?.text;

  if (process.platform !== 'win32') {
    return { ok: false, error: 'Clipboard actions require Windows.' };
  }

  try {
    if (action === 'copy_text' && typeof textValue === 'string') {
      execFileSync(
        'powershell.exe',
        ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', RESTORE_SCRIPT, '-Mode', 'text', '-Value', textValue],
        { timeout: 5000, windowsHide: true }
      );
      return { ok: true };
    }
    if (action === 'restore_bitmap' && isAllowedImagePath(targetPath)) {
      execFileSync(
        'powershell.exe',
        ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', RESTORE_SCRIPT, '-Mode', 'bitmap', '-Value', resolve(targetPath)],
        { timeout: 6000, windowsHide: true }
      );
      return { ok: true };
    }
    return { ok: false, error: 'Invalid action or path' };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}, 'POST');

app.api('/api/preview', (body) => {
  const targetPath = body?.path;
  if (!isAllowedImagePath(targetPath)) {
    return { ok: false, error: 'File not allowed or missing' };
  }
  try {
    const resolved = resolve(targetPath);
    const bytes = readFileSync(resolved);
    // Cap inline preview at 15MB to keep panel snappy
    if (bytes.length > 15 * 1024 * 1024) {
      return { ok: false, error: 'Image too large for inline preview (>15MB)' };
    }
    const mime = mimeForExt(resolved);
    return {
      ok: true,
      dataUrl: `data:${mime};base64,${bytes.toString('base64')}`,
      sizeBytes: bytes.length,
    };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}, 'POST');

app.api('/api/clear-cache', () => {
  try {
    for (const f of readdirSync(IMAGES_DIR)) {
      if (f.startsWith('clip_')) {
        rmSync(join(IMAGES_DIR, f), { force: true });
      }
    }
    rmSync(TILES_DIR, { recursive: true, force: true });
    mkdirSync(TILES_DIR, { recursive: true });
    writeFileSync(
      STATE_FILE,
      JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), kind: 'empty', latest: null, history: [] }),
      'utf8'
    );
    return { ok: true, state: getState() };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}, 'POST');

app.run();
