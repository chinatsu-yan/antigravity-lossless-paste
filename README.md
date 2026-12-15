<div align="center">
  <img src="assets/logo.svg" width="84" height="84" alt="Antigravity Lossless Paste Logo" />
  <h1>Antigravity Lossless Paste</h1>
  <p><strong>Windows 版 Google Antigravity Desktop App 2.0 零依赖无损 <code>Ctrl+V</code> 贴图插件</strong></p>
  <p>绕过 1024px JPEG 强制压缩 · 前台感知切出自动还原 · 左侧边栏原生 MCP App + 右侧辅助面板 · 按需 1x–4x 局部无损放大</p>

  <p>
    <img src="https://img.shields.io/badge/Platform-Windows%2010%2F11-0078D6?style=flat-square&logo=windows" alt="Windows 10/11" />
    <img src="https://img.shields.io/badge/Antigravity-2.0-6366F1?style=flat-square" alt="Antigravity 2.0" />
    <img src="https://img.shields.io/badge/Node.js-%E2%89%A518-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node.js >= 18" />
    <img src="https://img.shields.io/badge/Dependencies-Zero-10B981?style=flat-square" alt="Zero Dependencies" />
    <img src="https://img.shields.io/badge/UI-MCP%20App%20%2B%20Sidecar-8B5CF6?style=flat-square" alt="MCP App + Sidecar" />
  </p>

  <p>
    <strong>简体中文</strong> ·
    <a href="README_EN.md">English</a> ·
    <a href="docs/README_ZH_TW.md">繁體中文</a> ·
    <a href="docs/README_JA.md">日本語</a>
  </p>

  <p>
    <a href="#为什么需要它">对比效果</a> ·
    <a href="#工作原理">工作原理</a> ·
    <a href="#核心特性">核心特性</a> ·
    <a href="#快速安装">快速安装</a> ·
    <a href="#打开控制面板">控制面板</a> ·
    <a href="#自定义配置">配置与工具</a> ·
    <a href="#常见问题">常见问题</a>
  </p>
</div>

---

## 为什么需要它

在 Windows 版 Google Antigravity Desktop App 中，直接 `Ctrl+V` 粘贴截图时，客户端上传链路会将图片强制缩放并转码为 **1024px JPEG**，导致表格数字、代码截图、IDE 报错堆栈和中文小字严重发糊。

| 维度 | 原生 `Ctrl+V` 贴图 | 使用 `antigravity-lossless-paste` |
| --- | --- | --- |
| **画质与分辨率** | 强制压缩为 `1024px` 有损 JPEG | **1:1 原始无损 PNG**（优先保留剪贴板原始 PNG 字节流） |
| **粘贴体验** | 直接 `Ctrl+V` | 依旧直接 `Ctrl+V`，后台无感转为原生 `@file` 胶囊 |
| **其他软件贴图** | 正常 | 切出 Antigravity 后**自动还原原图位图**，微信 / Word / Figma 零影响 |
| **表格与上下文读取** | 压缩糊字易误读 | **默认直读完整无损原图**（不自动切片，保护表格行列连贯），局部小字按需 `1x–4x` 裁剪放大 |
| **历史管理** | 无 | 左侧主导航栏全页面板 + 右侧辅助面板，支持 1:1 预览与一键还原 |

---

## 工作原理

```mermaid
flowchart LR
    A["Win+Shift+S / 复制图片"] --> B["Win32 剪贴板守护进程<br/>SHA-256 去重 · 无损 PNG 落盘"]
    B --> C{"当前前台窗口?"}
    C -- "Antigravity" --> D["自动转为原生 @file 胶囊<br/>Ctrl+V 无损附加原图"]
    C -- "微信 / Word / 浏览器等" --> E["自动还原原始无损位图<br/>正常贴图无干扰"]
    D --> F["Agent 默认直读完整无损原图<br/>局部小字按需 1x-4x 局部裁剪放大"]
```

---

## 核心特性

- **原图无损落盘（零开销监听）**：通过 Win32 `GetClipboardSequenceNumber()` 轻量轮询（空闲接近 0% CPU），优先保留剪贴板原始 `PNG` 字节流与透明通道，回退 `CF_BITMAP / DIB` 无损编码，按 SHA-256 去重存入 `%USERPROFILE%\.gemini\lossless-clipboard\images\`。
- **前台窗口感知，切出秒还原**：切入 Antigravity 时自动转为原生 `@file` 上下文胶囊；切往其他软件立刻还原无损位图；复制新文本/代码时立即释放图片会话，绝不覆盖剪贴板内容。同时支持拦截资源管理器 `Ctrl+C` 复制的图片文件（自动忽略 `Ctrl+X` 剪切）。
- **左侧主导航栏 + 右侧辅助面板双入口**：
  - **左侧边栏（原生 MCP App `global`）**：独立全页控制面板，宽屏双列历史画廊，自动跟随 Antigravity 深浅主题。
  - **右侧辅助面板（Sidecar UI / `aux_pane`）**：与当前对话联动，支持一键 **「发送到对话」**。
- **默认完整原图直读 + 按需局部放大（保护表格连贯性）**：内置纯 Node.js（`node:zlib`）无损图像引擎。默认始终优先读取完整无损原图，**不自动网格切片**，避免表格表头与行列错位；仅当某个局部小字确实看不清时按需调用 `crop_image_region`（`1x–4x` 清晰放大）。`tile_image_lossless` 保留作手动指定或极端超长滚屏备用。
- **零外部依赖 & 守护自动保活**：无需 `npm install`，Sidecar 与 `PreInvocation` 钩子自动检测并保活后台守护进程；即便忘记粘贴，钩子也会在对话开始时提示最新捕获的无损原图路径。

---

## 快速安装

> **环境要求**：Windows 10 / 11 · Windows PowerShell 5.1 · Node.js ≥ 18 · Google Antigravity Desktop App 2.0

打开 PowerShell 执行一键克隆与安装：

```powershell
git clone https://github.com/chinatsu-yan/antigravity-lossless-paste.git "$env:USERPROFILE\.gemini\config\plugins\antigravity-lossless-paste"
powershell -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\antigravity-lossless-paste\install.ps1"

# 可选：添加 Windows 开机自启快捷方式
powershell -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\antigravity-lossless-paste\install.ps1" -AutoStart
```

安装完成后：
1. **重启一次 Antigravity Desktop App 2.0**（或进入 **Plugins / Customizations → Installed** 确认 `antigravity-lossless-paste` 已启用），以加载左侧栏 MCP App、Sidecar 与钩子。
2. **推荐权限设置**：在 **Settings → Non-Workspace File Access** 中设为 `allow`（或在 **Permission Grants** 中授权读取 `%USERPROFILE%\.gemini\lossless-clipboard`），避免读取无损原图时反复弹出权限确认。
3. **正常使用**：`Win+Shift+S` 截图 → 在 Antigravity 聊天框按 `Ctrl+V` → 回车发送，即刻享受 1:1 无损读图。

---

## 打开控制面板

| 入口位置 | 打开方式 | 特色能力 |
| --- | --- | --- |
| **左侧边栏（推荐）** | 点击 Antigravity 左侧主导航栏中的 **「无损剪贴板」** | 全页宽屏双列原图画廊、深浅主题自适应、1:1 灯箱预览、配置开关、复制无损引用、还原原图位图 |
| **右侧辅助面板** | 点击对话右上角展开**右侧辅助面板** → 切换至 **「无损剪贴板」** | 除全部控制功能外，支持一键将任意历史原图 **「发送到对话」** |

---

## 自定义配置

配置文件位于 `%USERPROFILE%\.gemini\lossless-clipboard\config.json`（推荐直接在左侧栏或右侧辅助面板中修改，1 秒内热生效）：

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
| `maxFiles` | `100` | 最多保留的历史原图张数 |
| `pollIntervalMs` | `80` | 剪贴板序列号轮询间隔（毫秒，范围 `40–500`） |
| `processNames` | `["Antigravity", ...]` | 触发无损胶囊模式的前台进程名列表（不含 `.exe`） |

> [!TIP]
> 如果你的 Antigravity 安装版进程名不在默认列表中，可在任务管理器「详细信息」查看进程名并加入 `processNames` 数组。

<details>
<summary><strong>查看内置组件与 MCP 工具清单（点击展开）</strong></summary>

### 插件目录组成

| 组件 | 路径 | 说明 |
| --- | --- | --- |
| 剪贴板守护进程 | `scripts/clipboard-daemon.ps1` | Win32 STA 后台监听、无损保存与前台窗口感知切换 |
| 左侧栏 / 右侧栏面板 | `mcp/panel-app.html`、`sidecars/panel/` | 原生 MCP App（`global` + `aux_pane`）与 Sidecar 面板，自动保活守护进程 |
| `PreInvocation` 钩子 | `scripts/pre-invocation.mjs` | 对话开始前兜底注入最新无损原图路径与完整直读提示 |
| 规则与技能 | `rules/AGENTS.md`、`skills/lossless-paste/` | 指导 Agent 优先完整直读无损原图，仅在局部看不清时按需裁剪放大 |
| MCP Server (`img`) | `mcp/server.mjs` | 提供以下模型可见工具（以及对模型隐藏的面板专用 `panel_*` 工具） |

### 模型可见 MCP 工具（服务名：`antigravity-lossless-paste_img`）

- `get_clipboard_images`：读取最近捕获的无损截图历史（支持 `capture_now: true` 立即抓取当前剪贴板）
- `inspect_image_info`：检测本地图片真实像素尺寸、格式与长宽比
- `crop_image_region`：按像素坐标或归一化坐标（`0.0–1.0`）无损裁剪局部区域，支持 `1x–4x` 像素清晰放大
- `tile_image_lossless`：按需将极端超长截图无损切分为带重叠区域的 1:1 PNG 瓦片（默认不自动触发，仅在明确要求时使用）
- `open_panel`：打开「无损剪贴板」MCP App 面板（注册 `global` 与 `aux_pane` 入口）

</details>

---

## 常见问题

<details>
<summary><strong>左侧边栏没有看到「无损剪贴板」入口？</strong></summary>

1. 请先重启一次 Antigravity Desktop App 2.0；
2. 进入 **Plugins / Customizations → Installed** 确认 `antigravity-lossless-paste` 已启用；
3. 确认 MCP 服务 `antigravity-lossless-paste_img` 处于就绪状态（全部工具名已适配 Antigravity 64 字符上限）。

</details>

<details>
<summary><strong>粘贴时仍然是压缩图，或面板提示「守护未启动」？</strong></summary>

1. 打开「无损剪贴板」面板，查看右上角状态徽章是否为绿色 `守护运行中 · PID ...`；
2. 查看 `%USERPROFILE%\.gemini\lossless-clipboard\daemon_status.json` 中的 `foregroundProcess` 是否已包含在 `config.json` 的 `processNames` 中；
3. 可在 PowerShell 中重新执行一次 `install.ps1` 手动启动守护进程。

</details>

<details>
<summary><strong>每次让 Agent 读原图都弹出权限确认？</strong></summary>

在 Antigravity 的 **Settings → Non-Workspace File Access** 中设为 `allow`，或在 **Permission Grants** 中单独放行 `%USERPROFILE%\.gemini\lossless-clipboard`。

</details>

---

## 更新与卸载

```powershell
# 更新到最新版本
git -C "$env:USERPROFILE\.gemini\config\plugins\antigravity-lossless-paste" pull
powershell -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\antigravity-lossless-paste\install.ps1"

# 卸载插件并停止守护进程（保留历史截图缓存）
powershell -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\antigravity-lossless-paste\uninstall.ps1"

# 卸载并彻底清空所有缓存图片
powershell -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\antigravity-lossless-paste\uninstall.ps1" -PurgeCache
```
