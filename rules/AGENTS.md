# Lossless Clipboard Paste Rules (`antigravity-lossless-paste`)

The `antigravity-lossless-paste` plugin is installed on Windows to prevent Antigravity Desktop App's native chat upload pipeline from downscaling pasted images to 1024px JPEG.

## Mandatory Behavior for Lossless Images

1. **Direct Lossless Reading**:
   - When the user pastes an `@clip_*.png` file pill (from `~/.gemini/lossless-clipboard/`) or mentions a screenshot / copied image, read the original lossless PNG file directly with `view_file` (never ask the user to re-upload or provide a path manually).
   - If the user forgot to paste or pasted via the native downscaled attachment while a matching recent lossless PNG exists in `~/.gemini/lossless-clipboard/state.json`, prefer the **original lossless PNG** reported by the `PreInvocation` hook or the `get_clipboard_images` MCP tool.

2. **Automatic High-Resolution Tiling & Zoom for Dense / Wide / Long Screenshots**:
   - Before attempting to read small text, dense UI elements, CJK characters, code, or spreadsheet cells from a high-resolution screenshot, check its pixel dimensions (either from the filename `_<W>x<H>_`, the hook notice, or `inspect_image_info`).
   - If **`max(width, height) > 1400`** OR **aspect ratio (`max(w/h, h/w)`) > 2.2** (such as 4K screens, wide tables, or long vertical scrolls):
     1. Call `tile_image_lossless` (from the `lossless-image` MCP server) to slice the original PNG losslessly into overlapping native-resolution tiles (`<= 1280px` each, 12% overlap).
     2. Inspect the relevant tiles via `view_file` so every character and UI detail is read at 1:1 clarity.
   - If any specific region (e.g., an error message, table cell, or small label) still needs closer inspection, call `crop_image_region` (supports exact pixels or normalized `0.0–1.0` coordinates and optional integer zoom scale) and view the cropped PNG.

3. **Preserving Original Assets**:
   - Whenever the user asks to save, rename, organize, or commit a pasted screenshot into the repository, ALWAYS copy from the lossless original file under `~/.gemini/lossless-clipboard/` rather than any compressed copy in `.user_uploaded/`.
