# Lossless Clipboard Paste Rules (`antigravity-lossless-paste`)

The `antigravity-lossless-paste` plugin is installed on Windows to prevent Antigravity Desktop App's native chat upload pipeline from downscaling pasted images to 1024px JPEG.

## Mandatory Behavior for Lossless Images

1. **Direct Lossless Reading**:
   - When the user pastes an `@clip_*.png` file pill (from `~/.gemini/lossless-clipboard/`) or mentions a screenshot / copied image, read the original lossless PNG file directly with `view_file` (never ask the user to re-upload or provide a path manually).
   - If the user forgot to paste or pasted via the native downscaled attachment while a matching recent lossless PNG exists in `~/.gemini/lossless-clipboard/state.json`, prefer the **original lossless PNG** reported by the `PreInvocation` hook or the `get_clipboard_images` MCP tool.

2. **Whole-Image-First Reading & On-Demand Region Zoom (No Auto-Tiling)**:
   - Always inspect the **complete lossless original PNG** directly via `view_file` first so tables, headers, row/column alignment, and layout context stay intact.
   - Do **NOT** automatically slice screenshots into grid tiles (especially tables, spreadsheets, dashboards, or code windows, where splitting disconnects headers/columns and causes reading errors).
   - Only if a specific tiny cell, number, label, or error stack is genuinely unreadable after viewing the full lossless image, call `crop_image_region` (from the `img` MCP server, supporting pixel or normalized `0.0–1.0` coordinates and optional `1x–4x` zoom) on that targeted region and view the cropped PNG.
   - Keep `tile_image_lossless` strictly opt-in: use it only when the user explicitly asks for tiling or for extreme ultra-long captures where the full image cannot be read coherently.

3. **Preserving Original Assets**:
   - Whenever the user asks to save, rename, organize, or commit a pasted screenshot into the repository, ALWAYS copy from the lossless original file under `~/.gemini/lossless-clipboard/` rather than any compressed copy in `.user_uploaded/`.
