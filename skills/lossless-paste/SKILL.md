---
name: lossless-paste
description: Extract lossless original images from the Windows clipboard, inspect native pixel dimensions, automatically slice high-resolution / wide / long screenshots into overlapping 1:1 PNG tiles, and crop specific regions for crystal-clear reading.
---

# Lossless Paste & High-Res Image Inspection Skill

Use this skill whenever the user:
- Pastes a screenshot via `Ctrl+V` (`@clip_*.png` from `~/.gemini/lossless-clipboard/`)
- Asks to inspect a copied/clipboard screenshot without pasting a path
- Shares a high-resolution (4K / Retina), wide spreadsheet, or long vertical screenshot containing dense small text or CJK characters

## Workflow

### 1. Obtain the Lossless Original Path
- If the user pasted a `@clip_*.png` pill, use that exact file path.
- Otherwise, call the MCP tool `get_clipboard_images` (with `capture_now: true` if you want to pull the live Windows clipboard immediately).

### 2. Check Resolution & Aspect Ratio
- Call `inspect_image_info` on the image path (or read `_<W>x<H>_` from the filename).
- Decide inspection strategy:
  - **Normal image** (`max(w, h) <= 1400` and aspect ratio `<= 2.2`): call `view_file` directly on the original PNG.
  - **High-res / wide / tall image** (`max(w, h) > 1400` or aspect ratio `> 2.2`):
    1. Call `view_file` on the full image once to understand the global layout.
    2. Call `tile_image_lossless` (default `max_tile_size: 1280`, `overlap_ratio: 0.12`) to split it into lossless 1:1 PNG tiles.
    3. Call `view_file` on the tiles covering the content the user asked about.

### 3. Targeted Region Zoom
- When a tiny text block, number, icon, or error stack needs pixel-perfect reading, call `crop_image_region` with either pixel coordinates (`x, y, width, height`) or normalized ratios (`norm_x, norm_y, norm_width, norm_height`) and optional `scale` (`2` or `3` for crisp nearest-neighbor pixel magnification), then inspect the output PNG with `view_file`.

### 4. Control Panel (Left Sidebar & Auxiliary Pane)
- Users can toggle `Ctrl+V` lossless interception, switch between `@file` pill mode and plain-path mode, view lossless history thumbnails, or restore any historical screenshot back to the Windows clipboard from the **Left Sidebar** (`无损剪贴板` MCP App) or the **Auxiliary Pane** sidecar (`无损剪贴板`).
