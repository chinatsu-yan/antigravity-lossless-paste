<div align="center">
  <img src="../assets/logo.svg" width="84" height="84" alt="Antigravity Lossless Paste Logo" />
  <h1>Antigravity Lossless Paste</h1>
  <p><strong>Windows 版 Google Antigravity Desktop App 2.0 零相依無損 <code>Ctrl+V</code> 貼圖外掛</strong></p>
  <p>繞過 1024px JPEG 強制壓縮 · 前景感知切出自動還原 · 左側邊欄原生 MCP App + 右側輔助面板 · 按需 1x–4x 局部無損放大</p>

  <p>
    <img src="https://img.shields.io/badge/Platform-Windows%2010%2F11-0078D6?style=flat-square&logo=windows" alt="Windows 10/11" />
    <img src="https://img.shields.io/badge/Antigravity-2.0-6366F1?style=flat-square" alt="Antigravity 2.0" />
    <img src="https://img.shields.io/badge/Node.js-%E2%89%A518-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node.js >= 18" />
    <img src="https://img.shields.io/badge/Dependencies-Zero-10B981?style=flat-square" alt="Zero Dependencies" />
    <img src="https://img.shields.io/badge/UI-MCP%20App%20%2B%20Sidecar-8B5CF6?style=flat-square" alt="MCP App + Sidecar" />
  </p>

  <p>
    <a href="../README.md">简体中文</a> ·
    <a href="../README_EN.md">English</a> ·
    <strong>繁體中文</strong> ·
    <a href="README_JA.md">日本語</a>
  </p>

  <p>
    <a href="#為什麼需要它">效果對比</a> ·
    <a href="#運作原理">運作原理</a> ·
    <a href="#核心特色">核心特色</a> ·
    <a href="#快速安裝">快速安裝</a> ·
    <a href="#開啟控制面板">控制面板</a> ·
    <a href="#自訂設定">設定與工具</a> ·
    <a href="#常見問題">常見問題</a>
  </p>
</div>

---

## 為什麼需要它

在 Windows 版 Google Antigravity Desktop App 中，直接按 `Ctrl+V` 貼上截圖時，用戶端上傳流程會將圖片強制縮放並轉碼為 **1024px JPEG**，造成表格數字、程式碼截圖、錯誤堆疊與中文小字嚴重模糊。

| 項目 | 原生 `Ctrl+V` 貼圖 | 使用 `antigravity-lossless-paste` |
| --- | --- | --- |
| **畫質與解析度** | 強制壓縮為 `1024px` 有損 JPEG | **1:1 原始無損 PNG**（優先保留剪貼簿原始 PNG 位元組流） |
| **貼上體驗** | 直接 `Ctrl+V` | 維持直接 `Ctrl+V`，背景自動轉為原生 `@file` 膠囊 |
| **其他軟體貼圖** | 正常 | 切出 Antigravity 後**自動還原原圖點陣圖**，LINE / Word / Figma 零干擾 |
| **表格與版面判讀** | 壓縮模糊容易誤判 | **預設完整直讀無損原圖**（不自動切片，保護表格表頭與欄列連貫），局部小字按需 `1x–4x` 裁切放大 |
| **歷史管理** | 無 | 左側主導覽列全頁面板 + 右側輔助面板，支援 1:1 預覽與一鍵還原 |

---

## 運作原理

```mermaid
flowchart LR
    A["Win+Shift+S / 複製圖片"] --> B["Win32 剪貼簿背景程式<br/>SHA-256 去重 · 無損 PNG 存檔"]
    B --> C{"目前前景視窗?"}
    C -- "Antigravity" --> D["自動轉為原生 @file 膠囊<br/>Ctrl+V 無損附加原圖"]
    C -- "其他應用程式" --> E["自動還原原始無損點陣圖<br/>正常貼圖無干擾"]
    D --> F["Agent 預設直讀完整無損原圖<br/>局部小字按需 1x-4x 裁切放大"]
```

---

## 核心特色

- **原圖無損存檔（近乎 0% 閒置 CPU）**：透過 Win32 `GetClipboardSequenceNumber()` 輕量監聽剪貼簿變化，優先保留原始 `PNG` 資料流（含透明通道），回退 `CF_BITMAP / DIB` 無損編碼，以 SHA-256 去重儲存於 `%USERPROFILE%\.gemini\lossless-clipboard\images\`。
- **前景視窗感知，切出即時還原**：聚焦 Antigravity 時自動切換為原生 `@file` 上下文膠囊；切至其他軟體立即還原原圖點陣圖；複製新文字或程式碼時立即解除圖片攔截，絕不覆蓋剪貼簿內容。同時支援攔截檔案總管 `Ctrl+C` 複製的圖片檔（自動忽略 `Ctrl+X` 剪下操作）。
- **左側主導覽列 + 右側輔助面板雙入口**：
  - **左側邊欄（原生 MCP App `global`）**：獨立全頁控制面板，寬螢幕雙欄原圖歷史畫廊，自動跟隨深淺主題。
  - **右側輔助面板（Sidecar UI / `aux_pane`）**：與目前對話連動，支援一鍵 **「發送到對話」**。
- **預設完整原圖直讀 + 按需局部放大（保護表格連貫性）**：內建純 Node.js（`node:zlib`）無損影像引擎。預設始終優先讀取完整無損原圖，**不自動網格切片**，避免表格表頭與欄列斷裂；僅於特定小字難以辨識時按需呼叫 `crop_image_region`（`1x–4x` 清晰放大）。`tile_image_lossless` 僅保留供明確指定或極端超長截圖使用。
- **零外部相依 & 自動保活**：無需 `npm install`，Sidecar 與 `PreInvocation` 鉤子皆會自動啟動並維持背景監聽程式存活。

---

## 快速安裝

> **環境需求**：Windows 10 / 11 · Windows PowerShell 5.1 · Node.js ≥ 18 · Google Antigravity Desktop App 2.0

開啟 PowerShell 執行一鍵複製與安裝：

```powershell
git clone https://github.com/chinatsu-yan/antigravity-lossless-paste.git "$env:USERPROFILE\.gemini\config\plugins\antigravity-lossless-paste"
powershell -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\antigravity-lossless-paste\install.ps1"

# 選用：加入 Windows 開機自動啟動捷徑
powershell -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\antigravity-lossless-paste\install.ps1" -AutoStart
```

安裝完成後：
1. **重新啟動一次 Antigravity Desktop App 2.0**（並於 **Plugins / Customizations → Installed** 確認 `antigravity-lossless-paste` 已啟用）。
2. **建議權限設定**：於 **Settings → Non-Workspace File Access** 設為 `allow`（或於 **Permission Grants** 授權讀取 `%USERPROFILE%\.gemini\lossless-clipboard`），避免每次讀取原圖皆彈出確認。
3. **開始使用**：`Win+Shift+S` 截圖 → 在 Antigravity 對話框按 `Ctrl+V` → 送出即可。

---

## 開啟控制面板

| 入口位置 | 開啟方式 | 功能特色 |
| --- | --- | --- |
| **左側邊欄（推薦）** | 直接點擊 Antigravity 左側主導覽列的 **「无损剪贴板」** | 全頁寬螢幕雙欄原圖畫廊、深淺主題自適應、1:1 燈箱預覽、設定開關、複製無損引用、還原原圖點陣圖 |
| **右側輔助面板** | 點擊對話右上角展開**右側輔助面板** → 切換至 **「无损剪贴板」** | 除上述所有功能外，另支援一鍵將歷史原圖 **「發送到對話」** |

---

## 自訂設定

設定檔路徑：`%USERPROFILE%\.gemini\lossless-clipboard\config.json`（亦可在控制面板內即時修改，1 秒內生效）：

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

| 設定項 | 預設值 | 說明 |
| --- | --- | --- |
| `enabled` | `true` | 是否啟用 `Ctrl+V` 無損攔截 |
| `pasteMode` | `"pill"` | `"pill"`（原生 `@file` 膠囊，推薦）或 `"path"`（純本機檔案路徑） |
| `interceptImageFiles` | `true` | 是否攔截檔案總管 `Ctrl+C` 複製的圖片檔 |
| `retentionDays` | `7` | 本機無損快取自動保留天數 |
| `maxFiles` | `100` | 最多保留的歷史原圖數量 |
| `pollIntervalMs` | `80` | 剪貼簿序號輪詢間隔（毫秒，`40–500`） |
| `processNames` | `["Antigravity", ...]` | 觸發無損膠囊模式的前景處理程序名稱（不含 `.exe`） |

> [!TIP]
> 若你的 Antigravity 安裝版本處理程序名稱不同，可從工作管理員「詳細資料」確認後加入 `processNames`。

<details>
<summary><strong>檢視內建元件與 MCP 工具清單（點擊展開）</strong></summary>

- `get_clipboard_images`：讀取近期擷取的無損截圖歷史（支援 `capture_now: true`）
- `inspect_image_info`：檢視圖片真實像素尺寸、格式與長寬比
- `crop_image_region`：按像素或歸一化座標（`0.0–1.0`）無損裁切局部區域，支援 `1x–4x` 放大
- `tile_image_lossless`：極端超長截圖專用之按需重疊切片（預設不自動觸發）
- `open_panel`：開啟「无损剪贴板」MCP App 面板（註冊 `global` 與 `aux_pane` 入口）

</details>

---

## 常見問題

<details>
<summary><strong>左側邊欄沒看到面板入口？</strong></summary>

請重新啟動一次 Antigravity Desktop App 2.0，並確認外掛已啟用且 MCP 服務 `antigravity-lossless-paste_img` 為就緒狀態。

</details>

<details>
<summary><strong>貼上仍是壓縮圖或顯示「守護未啟動」？</strong></summary>

請檢查面板右上角狀態是否顯示綠色 `PID ...`，核對 `%USERPROFILE%\.gemini\lossless-clipboard\daemon_status.json` 中的 `foregroundProcess` 是否在 `processNames` 內，或重新執行一次 `install.ps1`。

</details>

<details>
<summary><strong>每次讀取原圖都會跳出權限確認？</strong></summary>

請在 **Settings → Non-Workspace File Access** 設為 `allow`，或在 **Permission Grants** 單獨放行 `%USERPROFILE%\.gemini\lossless-clipboard`。

</details>

---

## 更新與移除

```powershell
# 更新至最新版本
git -C "$env:USERPROFILE\.gemini\config\plugins\antigravity-lossless-paste" pull
powershell -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\antigravity-lossless-paste\install.ps1"

# 移除外掛並停止背景程式（保留歷史截圖快取）
powershell -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\antigravity-lossless-paste\uninstall.ps1"

# 移除外掛並清空所有快取圖片
powershell -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\antigravity-lossless-paste\uninstall.ps1" -PurgeCache
```
