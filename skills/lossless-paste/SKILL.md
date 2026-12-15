---
name: lossless-paste
description: Extract lossless original images from the Windows clipboard, read complete lossless screenshots first without auto-tiling, inspect native pixel dimensions, and crop specific regions on demand for crystal-clear reading.
---

# Lossless Paste & High-Res Image Inspection Skill

Use this skill whenever the user:
- Pastes a screenshot via `Ctrl+V` (`@clip_*.png` from `~/.gemini/lossless-clipboard/`)
- Asks to inspect a copied/clipboard screenshot without pasting a path
- Shares a high-resolution (4K / Retina), wide spreadsheet, table, or long screenshot containing small text or CJK characters

## Workflow

### 1. Obtain the Lossless Original Path
- If the user pasted a `@clip_*.png` pill, use that exact file path.
- Otherwise, call the MCP tool `get_clipboard_images` (with `capture_now: true` if you want to pull the live Windows clipboard immediately).

### 2. Read the Complete Lossless Original First (Do Not Auto-Tile)
- Call `view_file` directly on the full lossless original PNG first so tables, column headers, row alignment, and overall layout remain coherent.
- **Avoid automatic grid slicing** (`tile_image_lossless`), especially for tables, spreadsheets, forms, or UIs where splitting disconnects headers from rows or keys from values.
- Use `inspect_image_info` if you need exact pixel dimensions or format details.

### 3. On-Demand Targeted Region Zoom
- Only if a specific tiny text block, table cell, number, icon, or error stack is genuinely hard to read after inspecting the full lossless image, call `crop_image_region` with either pixel coordinates (`x, y, width, height`) or normalized ratios (`norm_x, norm_y, norm_width, norm_height`) and optional `scale` (`2` or `3` for crisp nearest-neighbor pixel magnification), then inspect the cropped PNG with `view_file`.
- Reserve `tile_image_lossless` strictly for explicit user requests or extreme ultra-long vertical captures where the full image cannot be read coherently.

### 4. Control Panel (Left Sidebar & Auxiliary Pane)
- Users can toggle `Ctrl+V` lossless interception, switch between `@file` pill mode and plain-path mode, view lossless history thumbnails, or restore any historical screenshot back to the Windows clipboard from the **Left Sidebar** (`无损剪贴板` MCP App) or the **Auxiliary Pane** sidecar (`无损剪贴板`).
