<div align="center">
  <img src="assets/logo.svg" width="84" height="84" alt="Antigravity Lossless Paste Logo" />
  <h1>Antigravity Lossless Paste</h1>
  <p><strong>Zero-Dependency Lossless <code>Ctrl+V</code> Clipboard Image Plugin for Windows Google Antigravity Desktop App 2.0</strong></p>
  <p>Bypass 1024px JPEG Downscaling · Foreground-Aware Auto-Restore · Left-Sidebar Native MCP App &amp; Sidecar UI · On-Demand 1x–4x ROI Zoom</p>

  <p>
    <img src="https://img.shields.io/badge/Platform-Windows%2010%2F11-0078D6?style=flat-square&logo=windows" alt="Windows 10/11" />
    <img src="https://img.shields.io/badge/Antigravity-2.0-6366F1?style=flat-square" alt="Antigravity 2.0" />
    <img src="https://img.shields.io/badge/Node.js-%E2%89%A518-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node.js >= 18" />
    <img src="https://img.shields.io/badge/Dependencies-Zero-10B981?style=flat-square" alt="Zero Dependencies" />
    <img src="https://img.shields.io/badge/UI-MCP%20App%20%2B%20Sidecar-8B5CF6?style=flat-square" alt="MCP App + Sidecar" />
  </p>

  <p>
    <a href="README.md">简体中文</a> ·
    <strong>English</strong> ·
    <a href="docs/README_ZH_TW.md">繁體中文</a> ·
    <a href="docs/README_JA.md">日本語</a>
  </p>

  <p>
    <a href="#why-this-plugin">Comparison</a> ·
    <a href="#how-it-works">How It Works</a> ·
    <a href="#key-features">Features</a> ·
    <a href="#quick-install">Quick Install</a> ·
    <a href="#control-panel">Control Panel</a> ·
    <a href="#configuration">Configuration</a> ·
    <a href="#troubleshooting">FAQ</a>
  </p>
</div>

---

## Why This Plugin

When you press `Ctrl+V` to paste a screenshot in Google Antigravity Desktop App on Windows, the native upload pipeline downscales and re-encodes the image to a **1024px JPEG**, blurring spreadsheet cells, dense code, stack traces, and small CJK/UI text.

| Aspect | Native `Ctrl+V` Paste | With `antigravity-lossless-paste` |
| --- | --- | --- |
| **Image Quality** | Downscaled `1024px` lossy JPEG | **1:1 lossless original PNG** (preserves raw clipboard PNG byte stream first) |
| **Paste Workflow** | Press `Ctrl+V` | Same `Ctrl+V` — transparently converted to a native `@file` context pill |
| **Other Apps** | Normal | **Auto-restores the original bitmap** when switching away to WeChat / Word / Figma / browsers |
| **Tables & Layout** | Blurry text & misreads | **Reads full lossless image first** (no auto-tiling, keeping headers & columns coherent); on-demand `1x–4x` region zoom |
| **History & Preview** | None | Left-sidebar full-page MCP App + right auxiliary pane with 1:1 lightbox & one-click restore |

---

## How It Works

```mermaid
flowchart LR
    A["Win+Shift+S / Copy Image"] --> B["Win32 Clipboard Daemon<br/>SHA-256 Dedup · Lossless PNG Cache"]
    B --> C{"Foreground Window?"}
    C -- "Antigravity" --> D["Switch to Native @file Pill<br/>Ctrl+V Attaches Original PNG"]
    C -- "Other Apps" --> E["Auto-Restore Original Bitmap<br/>Zero Interference Elsewhere"]
    D --> F["Read Full Lossless Original First<br/>On-Demand 1x-4x Region Crop if Needed"]
```

---

## Key Features

- **Lossless Original Capture (~0% Idle CPU)**: Uses Win32 `GetClipboardSequenceNumber()` to monitor clipboard changes with negligible overhead. Preserves raw clipboard `PNG` byte streams (including transparency) when available, falls back to lossless `CF_BITMAP / DIB` encoding, and deduplicates via SHA-256 in `%USERPROFILE%\.gemini\lossless-clipboard\images\`.
- **Foreground-Aware `Ctrl+V` & Instant Restore**: Automatically switches the clipboard to Antigravity's native `@file` pill (`[clip_...png](file;file:///...)`) when Antigravity is focused, restores the lossless bitmap the instant you switch to any other app, and immediately releases the image session if you copy new text or code. Also supports `Ctrl+C` image files in File Explorer (ignoring `Ctrl+X` cut operations).
- **Dual UI Entrypoints (Left Sidebar + Right Aux Pane)**:
  - **Left Sidebar (Native MCP App `global`)**: Full-page responsive two-column gallery synced with Antigravity's light/dark theme.
  - **Right Auxiliary Pane (Sidecar UI / `aux_pane`)**: Bound to the active conversation with one-click **Send to Conversation**.
- **Whole-Image-First Reading + On-Demand ROI Zoom (No Auto-Tiling)**: Powered by a pure Node.js (`node:zlib`) lossless image engine. Always reads the complete lossless original first without automatically slicing screenshots into grids — keeping tables, headers, and row/column alignment intact. Calls `crop_image_region` (`1x–4x` crisp zoom) only when a specific small region is genuinely unreadable (`tile_image_lossless` remains available strictly on opt-in for extreme ultra-long captures).
- **Zero Dependencies & Self-Healing Daemon**: No `npm install` needed. Both the Sidecar and the `PreInvocation` hook automatically start and keep the clipboard daemon alive, while the hook also reminds the agent of the latest lossless screenshot path.

---

## Quick Install

> **Requirements**: Windows 10 / 11 · Windows PowerShell 5.1 · Node.js ≥ 18 · Google Antigravity Desktop App 2.0

Run in PowerShell:

```powershell
git clone https://github.com/chinatsu-yan/antigravity-lossless-paste.git "$env:USERPROFILE\.gemini\config\plugins\antigravity-lossless-paste"
powershell -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\antigravity-lossless-paste\install.ps1"

# Optional: auto-start the clipboard daemon on Windows login
powershell -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\antigravity-lossless-paste\install.ps1" -AutoStart
```

After installation:
1. **Restart Google Antigravity Desktop App 2.0 once** (and verify `antigravity-lossless-paste` is enabled under **Plugins / Customizations → Installed**) so the left-sidebar MCP App, Sidecar, and hook initialize cleanly.
2. **Recommended Permission Setting**: Set **Settings → Non-Workspace File Access** to `allow` (or grant read access to `%USERPROFILE%\.gemini\lossless-clipboard` under **Permission Grants**) for zero-prompt lossless image reading.
3. **Use as usual**: Take a screenshot (`Win+Shift+S`) → press `Ctrl+V` in Antigravity chat → send!

---

## Control Panel

| Location | How to Open | Capabilities |
| --- | --- | --- |
| **Left Sidebar (Recommended)** | Click **无损剪贴板** directly in Antigravity's left navigation bar | Full-page two-column history gallery, auto light/dark theme, 1:1 lightbox preview, toggles, copy lossless reference, restore original bitmap |
| **Right Auxiliary Pane** | Toggle the **Auxiliary Pane** at the top-right of a chat → switch to **无损剪贴板** | All controls above plus one-click **Send to Conversation** |

---

## Configuration

Config file: `%USERPROFILE%\.gemini\lossless-clipboard\config.json` (editable directly from either panel, hot-reloads within 1 second):

```json
{
  "enabled": true,
  "pasteMode": "pill",
  "interceptImageFiles": true,
  "retentionDays": 7,
  "maxFiles": 100,
  "pollIntervalMs": 80,
  "processNames": ["Antigravity", "AntigravityApp", "Google Antigravity", "jetski"]
}
```

| Field | Default | Description |
| --- | --- | --- |
| `enabled` | `true` | Enable or disable `Ctrl+V` lossless interception |
| `pasteMode` | `"pill"` | `"pill"` (native `@file` context pill, recommended) or `"path"` (plain file path) |
| `interceptImageFiles` | `true` | Intercept image files copied with `Ctrl+C` in File Explorer |
| `retentionDays` | `7` | Days to retain cached lossless screenshots |
| `maxFiles` | `100` | Maximum number of cached screenshots to keep |
| `pollIntervalMs` | `80` | Clipboard sequence polling interval in ms (`40–500`) |
| `processNames` | `["Antigravity", ...]` | Foreground process names (without `.exe`) that trigger lossless pill mode |

> [!TIP]
> If your Antigravity build uses a different process name, check Task Manager → Details and add it to `processNames`.

<details>
<summary><strong>Bundled Components &amp; MCP Tools (click to expand)</strong></summary>

### Architecture

| Component | Path | Purpose |
| --- | --- | --- |
| Clipboard Daemon | `scripts/clipboard-daemon.ps1` | Win32 STA clipboard listener, lossless PNG saver, foreground-aware switcher |
| Control Panels | `mcp/panel-app.html`, `sidecars/panel/` | Native MCP App (`global` + `aux_pane`) & Sidecar UI with daemon keepalive |
| `PreInvocation` Hook | `scripts/pre-invocation.mjs` | Injects latest lossless image path & whole-image-first guidance before turns |
| Rules & Skill | `rules/AGENTS.md`, `skills/lossless-paste/` | Guides the agent to read full lossless originals first and zoom on demand |
| MCP Server (`img`) | `mcp/server.mjs` | Exposes model-visible tools below plus app-only `panel_*` tools |

### Model-Visible MCP Tools (`antigravity-lossless-paste_img`)

- `get_clipboard_images`: List recent lossless clipboard screenshots (supports `capture_now: true`)
- `inspect_image_info`: Read exact native pixel dimensions, format, byte size, and aspect ratio
- `crop_image_region`: Losslessly crop a pixel or normalized (`0.0–1.0`) region with `1x–4x` crisp magnification
- `tile_image_lossless`: Opt-in lossless grid tiling for extreme ultra-long captures (not triggered automatically)
- `open_panel`: Opens the Lossless Paste MCP App (`global` left-sidebar & `aux_pane` entrypoints)

</details>

---

## Troubleshooting

<details>
<summary><strong>Left sidebar entry does not appear?</strong></summary>

1. Restart Antigravity Desktop App 2.0 once;
2. Verify `antigravity-lossless-paste` is enabled under **Plugins / Customizations → Installed**;
3. Ensure MCP server `antigravity-lossless-paste_img` is ready (all tool names stay within Antigravity's 64-char limit).

</details>

<details>
<summary><strong>Pasting still uploads a compressed image or panel shows "Daemon Stopped"?</strong></summary>

1. Open the control panel and check whether the top-right badge shows green `PID ...`;
2. Inspect `foregroundProcess` in `%USERPROFILE%\.gemini\lossless-clipboard\daemon_status.json` and ensure it matches `processNames`;
3. Re-run `install.ps1` in PowerShell to start the daemon manually.

</details>

<details>
<summary><strong>Permission prompt appears every time the agent reads a screenshot?</strong></summary>

Set **Settings → Non-Workspace File Access** to `allow`, or grant read access to `%USERPROFILE%\.gemini\lossless-clipboard` in **Permission Grants**.

</details>

---

## Update & Uninstall

```powershell
# Update to the latest version
git -C "$env:USERPROFILE\.gemini\config\plugins\antigravity-lossless-paste" pull
powershell -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\antigravity-lossless-paste\install.ps1"

# Uninstall plugin and stop daemon (keeps cached screenshots)
powershell -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\antigravity-lossless-paste\uninstall.ps1"

# Uninstall and purge all cached screenshots
powershell -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\antigravity-lossless-paste\uninstall.ps1" -PurgeCache
```
