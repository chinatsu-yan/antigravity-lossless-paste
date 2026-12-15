# Antigravity Lossless Paste (`antigravity-lossless-paste`)

为 **Windows 版 Google Antigravity Desktop App 2.0（本地会话）** 打造的零依赖原生插件，彻底解决剪贴板 `Ctrl+V` 贴图被客户端强制压缩为 **1024px JPEG** 导致文字模糊的问题。

## 核心能力

1. **原图无损落盘（优先保留原始 PNG 字节流）**
   - 后台守护进程通过 Win32 `GetClipboardSequenceNumber()` 零开销监听剪贴板变化。
   - 截图（`Win+Shift+S` / 微信 / Snipaste / 浏览器复制图片）时，优先提取剪贴板原始 `PNG` 数据流（保留透明通道与原始像素），其次回退到 `CF_BITMAP/DIB` 无损保存为 PNG，并通过 SHA-256 去重，存入 `%USERPROFILE%\.gemini\lossless-clipboard\images\`。
2. **前台窗口感知 `Ctrl+V` 无损直粘，切出自动还原**
   - 当你切入 **Antigravity Desktop App** 窗口时，后台将剪贴板切换为 Antigravity 原生 `@file` 上下文胶囊（`[clip_...png](file;file:///...)`），按 `Ctrl+V` 直接附加原图文件引用，**完全绕过客户端 1024px 有损上传通道**。
   - 当你切到微信、Word、Figma、浏览器等其他软件时，自动把**原始无损位图**还原回剪贴板，完全不影响其他软件正常贴图。
   - 当你复制新的文本/代码时，立即解除当前图片拦截会话，绝不覆盖你新复制的内容。
   - 同时支持拦截 Windows 资源管理器中 `Ctrl+C` 复制的图片文件（自动忽略 `Ctrl+X` 剪切操作）。
3. **零依赖超清大图自动切片 & 局部放大 MCP Server**
   - 内置纯 Node.js（`node:zlib`）无损 PNG 编解码、重叠网格切片与区域放大引擎（非 PNG 格式在 Windows 上自动回退 `.NET System.Drawing`）。
   - 当截图边长 `> 1400px` 或长宽比 `> 2.2`（如 4K 屏、宽表格、长网页）时，Agent 自动调用 `tile_image_lossless`（默认 12% 重叠防止文字被切半）或 `crop_image_region`（支持 `1x–4x` 像素无损放大）清晰读取每一行小字。
4. **Antigravity 2.0 左侧边栏全页面板（MCP App）+ 右侧辅助面板（Sidecar UI）+ `PreInvocation` 兜底钩子**
   - 同时在 Antigravity **左侧主导航栏**（原生 MCP App `global` 入口）和**右侧辅助面板**（Sidecar / `aux_pane`）提供“无损剪贴板”控制面板：随时一键开关拦截、切换 `@file` 胶囊/纯路径模式、查看 1:1 无损历史缩略图、一键复制无损引用、发送到对话或还原原图到剪贴板。

---

## 快速安装（Windows）

打开 PowerShell 一键克隆并安装：

```powershell
git clone https://github.com/chinatsu-yan/antigravity-lossless-paste.git "$env:USERPROFILE\.gemini\config\plugins\antigravity-lossless-paste"
powershell -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\antigravity-lossless-paste\install.ps1"

# 如希望每次开机自动启动后台守护进程，附加 -AutoStart：
powershell -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\antigravity-lossless-paste\install.ps1" -AutoStart
```

安装完成后：
1. 打开 Antigravity Desktop App 2.0，进入左侧 **Plugins（或 Customizations）→ Installed**，确认 `antigravity-lossless-paste` 已启用（首次加载本地 Sidecar / MCP 若未立即显示，重启一次 Antigravity 即可）。
2. **推荐权限设置**：在 **Settings → Non-Workspace File Access** 中设为 `allow`（或在 **Permission Grants** 中授权读取 `%USERPROFILE%\.gemini\lossless-clipboard`），避免 Agent 每次读原图时弹权限确认。
3. 正常使用 **`Win+Shift+S` 截图 → 在 Antigravity 聊天框按 `Ctrl+V` → 回车发送**，即可全程无损！

---

## 自定义配置

配置文件路径：`%USERPROFILE%\.gemini\lossless-clipboard\config.json`（也可直接在右侧 Sidecar 面板修改，1 秒内热生效）：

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

> 如果你的 Antigravity 安装版进程名不同，可在任务管理器查看详细信息里的进程名（不含 `.exe`），加入 `processNames` 数组即可。

---

## 卸载

```powershell
# 卸载插件并停止守护进程（保留历史截图缓存）
powershell -ExecutionPolicy Bypass -File .\uninstall.ps1

# 卸载并彻底清空所有缓存图片
powershell -ExecutionPolicy Bypass -File .\uninstall.ps1 -PurgeCache
```
