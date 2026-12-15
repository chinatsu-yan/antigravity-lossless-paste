#!/usr/bin/env node
/**
 * PreInvocation Lifecycle Hook for antigravity-lossless-paste.
 *
 * Responsibilities:
 * 1. Keeps the Windows foreground-aware clipboard daemon alive (non-blocking).
 * 2. On the first model call of a turn (invocationNum === 0), if a fresh lossless
 *    clipboard PNG was captured recently and has not yet been announced for this
 *    conversation, injects a concise systemMessage telling the agent where the
 *    original lossless PNG lives and whether high-res tiling is recommended.
 *
 * Output strictly follows Antigravity's PreInvocationHookResult protojson contract.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const HERE = dirname(fileURLToPath(import.meta.url));
const DAEMON_SCRIPT = join(HERE, 'clipboard-daemon.ps1');
const DATA_ROOT = process.env.LOSSLESS_CLIPBOARD_DIR || join(homedir(), '.gemini', 'lossless-clipboard');
const STATE_FILE = join(DATA_ROOT, 'state.json');
const PID_FILE = join(DATA_ROOT, 'daemon.pid');

const MAX_AGE_MS = 20 * 60 * 1000; // 20 minutes

export function ensureDaemonRunning() {
  if (process.platform !== 'win32' || process.env.LOSSLESS_SKIP_DAEMON === '1') {
    return false;
  }
  try {
    if (existsSync(PID_FILE)) {
      const pid = Number(readFileSync(PID_FILE, 'utf8').replace(/^\uFEFF/, '').trim());
      if (Number.isInteger(pid) && pid > 0) {
        try {
          process.kill(pid, 0);
          return false; // Already running
        } catch {
          // Stale PID file; fall through to respawn
        }
      }
    }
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

export function shouldRecommendTiling(width, height) {
  if (!width || !height) return false;
  const maxDim = Math.max(width, height);
  const minDim = Math.min(width, height);
  const aspect = minDim > 0 ? maxDim / minDim : 1;
  return maxDim > 1400 || aspect > 2.2;
}

export function evaluatePreInvocation(payload, options = {}) {
  const stateFile = options.stateFile || STATE_FILE;
  const nowMs = options.nowMs ?? Date.now();

  // Only fire on turn start (invocationNum === 0)
  if (typeof payload.invocationNum === 'number' && payload.invocationNum !== 0) {
    return {};
  }

  if (!existsSync(stateFile)) {
    return {};
  }

  let state;
  try {
    state = JSON.parse(readFileSync(stateFile, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return {};
  }

  const latest = state?.latest;
  if (!latest || !latest.path || !existsSync(latest.path)) {
    return {};
  }

  const updatedMs = Date.parse(latest.createdAt || state.updatedAt || '');
  if (Number.isNaN(updatedMs) || nowMs - updatedMs < 0 || nowMs - updatedMs > MAX_AGE_MS) {
    return {};
  }

  // Deduplicate per conversation + image key so we only notify once per newly copied image
  const convId = String(payload.conversationId || 'default');
  const dedupKey = `${latest.path}:${latest.sha256 || latest.size || updatedMs}`;
  const scratchDir = payload.artifactDirectoryPath
    ? join(payload.artifactDirectoryPath, 'scratch')
    : join(tmpdir(), 'antigravity-lossless-paste-hooks');
  const hookStateFile = options.hookStateFile || join(scratchDir, '.lossless_paste_hook_state.json');

  let hookState = {};
  if (existsSync(hookStateFile)) {
    try {
      hookState = JSON.parse(readFileSync(hookStateFile, 'utf8'));
    } catch {
      hookState = {};
    }
  }

  if (hookState[convId] === dedupKey) {
    return {};
  }

  try {
    mkdirSync(dirname(hookStateFile), { recursive: true });
    hookState[convId] = dedupKey;
    writeFileSync(hookStateFile, JSON.stringify(hookState), 'utf8');
  } catch {
    // Non-fatal
  }

  const dims = latest.width && latest.height ? `${latest.width}x${latest.height}px` : 'unknown resolution';
  const sizeKB = latest.size ? `${(latest.size / 1024).toFixed(1)} KB` : 'unknown size';
  const tileHint = shouldRecommendTiling(latest.width, latest.height)
    ? ' High-resolution / wide-or-tall screenshot detected: use `tile_image_lossless` or `crop_image_region` from the `img` MCP server before reading dense or small text.'
    : ' Read it directly with `view_file` for lossless original quality.';

  return {
    injectSteps: [
      {
        systemMessage: {
          systemMessage:
            `[antigravity-lossless-paste] Latest lossless clipboard image saved at \`${latest.path}\` (${dims}, ${sizeKB}). ` +
            `If this turn refers to a pasted or copied screenshot, prefer this lossless file over any 1024px downscaled attachment.${tileHint}`,
        },
      },
    ],
  };
}

async function main() {
  ensureDaemonRunning();

  let raw = '';
  for await (const chunk of process.stdin) {
    raw += chunk;
  }

  let payload = {};
  try {
    payload = JSON.parse(raw || '{}');
  } catch {
    payload = {};
  }

  const result = evaluatePreInvocation(payload);
  process.stdout.write(JSON.stringify(result));
}

import { resolve as resolvePath } from 'node:path';

if (
  process.argv[1] &&
  resolvePath(fileURLToPath(import.meta.url)).toLowerCase() === resolvePath(process.argv[1]).toLowerCase()
) {
  main().catch(() => {
    process.stdout.write('{}');
  });
}
