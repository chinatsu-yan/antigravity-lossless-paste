# Antigravity Lossless Paste (`antigravity-lossless-paste`)

为 **Windows 版 Google Antigravity Desktop App 2.0（本地会话）** 打造的零外部依赖原生插件，彻底解决剪贴板 `Ctrl+V` 贴图被客户端压缩为 **1024px JPEG** 导致文字、表格和代码截图模糊的问题。

> **运行环境**：Windows 10 / 11 · Windows PowerShell 5.1 · Node.js ≥ 18 · Google Antigravity Desktop App 2.0（无需 `npm install`，开箱即用）

---

## 工作原理

```text
Win+Shift+S / 复制图片
   └─▶ 后台守护进程无损落盘至 %USERPROFILE%\.gemini\lossless-clipboard\images\（SHA-256 去重）
         ├─▶ 切入 Antigravity 窗口 ──▶ 自动转为原生 @file 胶囊，Ctrl+V 直接引用原图（绕过 1024px 压缩）
         ├─▶ 切往微信 / Word / 浏览器 ──▶ 自动还原原始无损位图，不影响其他软件正常贴图
         └─▶ 局部小字看不清时 ──▶ 默认先完整直读原图（不自动切片），按需调用 MCP 局部裁剪 1x–4x 放大
```

---

## 核心特性

1. **原图无损落盘（优先保留原始 PNG 字节流）**
   - 后台守护进程通过 Win32 `GetClipboardSequenceNumber()` 低开销监听剪贴板变化（空闲接近 0% CPU）。
   - 优先提取剪贴板原始 `PNG` 数据流（保留透明通道与原始像素），其次无损转换 `CF_BITMAP / DIB` 为 PNG，并按 SHA-256 去重存储。
2. **前台窗口感知 `Ctrl+V` 无损直粘，切出自动还原**
   - 聚焦 **Antigravity Desktop App** 时，自动将剪贴板切换为原生 `@file` 上下文胶囊（`[clip_...png](file;file:///...)`），直接 `Ctrl+V` 即可附带无损原图。
   - 切换到其他软件时自动把**原始无损位图**还原回剪贴板；复制新的文本或代码时立即解除拦截，绝不覆盖用户新复制的内容。
   - 支持拦截资源管理器中 `Ctrl+C` 复制的图片文件（自动忽略 `Ctrl+X` 剪切操作）。
3. **左侧边栏全页面板 + 右侧辅助面板双入口**
   - **左侧主导航栏**（原生 MCP App `global` 入口）：全页响应式双列原图历史画廊，自动跟随 Antigravity 深浅主题。
   - **右侧辅助面板**（Sidecar UI / `aux_pane`）：与当前对话联动，支持直接点击 **「发送到对话」**。
   - 两个面板均支持：一键开关拦截、切换 `@file` 胶囊 / 纯路径模式、手动抓取剪贴板、1:1 原图灯箱预览、复制无损引用、还原原图位图及清理缓存。
4. **纯 Node.js 无损局部放大 MCP Server（默认不自动切片）**
   - 内置纯 `node:zlib` 无损 PNG 编解码、区域裁剪放大与按需网格切片引擎（非 PNG 格式在 Windows 上自动回退 `.NET System.Drawing`）。
   - **默认始终优先读取完整无损原图**，不再对普通截图或表格自动网格切片，避免表头断开、列对齐错乱与信息不连贯。
   - 仅当某个局部小字、数字、单元格或报错堆栈确实难以辨认时，按需调用 `crop_image_region`（支持像素/归一化坐标与 `1x–4x` 像素无损放大）；`tile_image_lossless` 仅保留作手动指定或极端超长滚屏截图备用。
5. **`PreInvocation` 兜底钩子 + 守护进程自动保活**
   - Sidecar 面板与 `PreInvocation` 钩子均会自动检测并拉起后台守护进程；即使忘记粘贴胶囊，钩子也会向 Agent 自动提示最近捕获的无损原图路径。

---

## 快速安装（Windows）

在 PowerShell 中执行克隆并运行安装脚本：

```powershell
git clone https://github.com/chinatsu-yan/antigravity-lossless-paste.git "$env:USERPROFILE\.gemini\config\plugins\antigravity-lossless-paste"
powershell -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\antigravity-lossless-paste\install.ps1"

# 可选：添加 Windows 开机自启快捷方式
powershell -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\antigravity-lossless-paste\install.ps1" -AutoStart
```

安装完成后：
1. **重启一次 Antigravity Desktop App 2.0**（或进入 **Plugins / Customizations → Installed** 确认 `antigravity-lossless-paste` 已启用），以完成左侧栏 MCP App、Sidecar 与钩子的首次加载。
2. **推荐权限设置**：在 **Settings → Non-Workspace File Access** 中设为 `allow`（或在 **Permission Grants** 中放行 `%USERPROFILE%\.gemini\lossless-clipboard`），避免 Agent 读取无损原图时反复弹窗确认。
3. **开始使用**：`Win+Shift+S` 截图 → 切入 Antigravity 聊天框按 `Ctrl+V` → 回车发送，全程无损。

---

## 打开控制面板

- **左侧边栏（推荐）**：直接点击 Antigravity 左侧主导航栏中的 **「无损剪贴板」**，以全页视图管理配置与浏览原图历史。
- **右侧辅助面板**：在对话窗口右上角展开**右侧辅助面板（Auxiliary Pane）**，在顶部标签栏切换到 **「无损剪贴板」**（支持将任意历史原图直接发送到当前对话）。

---

## 内置组件与 MCP 工具

| 组件 | 位置 | 说明 |
| --- | --- | --- |
| 剪贴板守护进程 | `scripts/clipboard-daemon.ps1` | Win32 STA 后台监听、无损保存与前台窗口感知切换 |
| 左侧栏 / 侧栏面板 | `mcp/panel-app.html`、`sidecars/panel/` | MCP App（`global` + `aux_pane`）与 Sidecar 控制面板，并自动保活守护进程 |
| `PreInvocation` 钩子 | `scripts/pre-invocation.mjs` | 对话开始前兜底注入最新无损原图路径与直读原图提示 |
| Agent 规则与技能 | `rules/AGENTS.md`、`skills/lossless-paste/` | 指导 Agent 优先完整直读无损原图，仅在局部看不清时按需裁剪放大 |
| MCP Server (`img`) | `mcp/server.mjs` | 提供以下模型可见工具（以及对模型隐藏的面板专用工具） |

**模型可见 MCP 工具**（服务名：`antigravity-lossless-paste_img`）：
- `get_clipboard_images`：读取最近捕获的无损截图历史（支持 `capture_now: true` 立即抓取当前剪贴板）
- `inspect_image_info`：检测本地图片真实像素尺寸、格式与长宽比
- `crop_image_region`：按像素坐标或归一化坐标（`0.0–1.0`）无损裁剪局部区域，支持 `1x–4x` 清晰放大
- `tile_image_lossless`：按需将极端超长截图无损切分为带重叠区域的 1:1 PNG 瓦片（默认不自动触发，仅在明确要求时使用）
- `open_panel`：打开「无损剪贴板」MCP App 面板（注册 `global` 与 `aux_pane` 入口）

---

## 自定义配置

配置文件路径：`%USERPROFILE%\.gemini\lossless-clipboard\config.json`（也可直接在左侧栏或右侧辅助面板的「无损剪贴板」界面中修改，1 秒内热生效）：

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

| 配置项 | 默认值 | 说明 |
| --- | --- | --- |
| `enabled` | `true` | 是否启用 `Ctrl+V` 无损拦截 |
| `pasteMode` | `"pill"` | `"pill"`（原生 `@file` 胶囊，推荐）或 `"path"`（纯本地文件路径） |
| `interceptImageFiles` | `true` | 是否拦截资源管理器 `Ctrl+C` 复制的图片文件 |
| `retentionDays` | `7` | 本地无损缓存自动保留天数 |
| `maxFiles` | `100` | 最多保留的历史原图数量 |
| `pollIntervalMs` | `80` | 剪贴板序列号轮询间隔（毫秒，范围 `40–500`） |
| `processNames` | `["Antigravity", ...]` | 触发无损胶囊模式的前台进程名列表（不含 `.exe`） |

> 如果你的 Antigravity 客户端进程名不在默认列表中，可在任务管理器「详细信息」查看实际进程名并加入 `processNames`。

---

## 常见问题排查

- **左侧边栏未显示「无损剪贴板」**：请先重启一次 Antigravity Desktop App 2.0，并在 **Plugins → Installed** 确认插件已启用、MCP 服务 `antigravity-lossless-paste_img` 处于就绪状态。
- **粘贴仍是压缩图或面板提示“守护未启动”**：确认面板右上角是否显示 `守护运行中 · PID ...`；也可检查 `%USERPROFILE%\.gemini\lossless-clipboard\daemon_status.json` 中的 `foregroundProcess` 是否在 `processNames` 内，或重新执行一次 `install.ps1`。
- **读取原图时频繁弹出权限确认**：在 Antigravity 的 **Settings → Non-Workspace File Access** 设为 `allow`，或在 **Permission Grants** 中授权 `%USERPROFILE%\.gemini\lossless-clipboard`。

---

## 更新与卸载

### 更新到最新版本

```powershell
git -C "$env:USERPROFILE\.gemini\config\plugins\antigravity-lossless-paste" pull
powershell -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\antigravity-lossless-paste\install.ps1"
```

### 卸载

```powershell
# 卸载插件并停止守护进程（保留历史截图缓存）
powershell -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\antigravity-lossless-paste\uninstall.ps1"

# 卸载并彻底清空所有缓存图片
powershell -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\antigravity-lossless-paste\uninstall.ps1" -PurgeCache
```
