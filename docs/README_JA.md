<div align="center">
  <img src="../assets/logo.svg" width="84" height="84" alt="Antigravity Lossless Paste Logo" />
  <h1>Antigravity Lossless Paste</h1>
  <p><strong>Windows 版 Google Antigravity Desktop App 2.0 向け ゼロ依存・ロスレス <code>Ctrl+V</code> 画像貼り付けプラグイン</strong></p>
  <p>1024px JPEG 圧縮を完全回避 · フォアグラウンド検知＆自動復元 · 左サイドバーネイティブ MCP App + 右補助パネル · オンデマンド 1x–4x 局所拡大</p>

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
    <a href="README_ZH_TW.md">繁體中文</a> ·
    <strong>日本語</strong>
  </p>

  <p>
    <a href="#導入のメリット">比較</a> ·
    <a href="#動作の仕組み">動作の仕組み</a> ·
    <a href="#主な機能">主な機能</a> ·
    <a href="#クイックインストール">インストール</a> ·
    <a href="#コントロールパネル">パネル</a> ·
    <a href="#設定と-mcp-ツール">設定</a> ·
    <a href="#トラブルシューティング">FAQ</a>
  </p>
</div>

---

## 導入のメリット

Windows 版 Google Antigravity Desktop App でスクリーンショットを直接 `Ctrl+V` すると、クライアント側のアップロード処理により **1024px JPEG** へ強制縮小・再圧縮され、表の数値やコード、エラーログ、小さな日本語文字が不鮮明になります。

| 比較項目 | 標準の `Ctrl+V` | `antigravity-lossless-paste` 使用時 |
| --- | --- | --- |
| **画質・解像度** | `1024px` の非可逆 JPEG に縮小 | **1:1 オリジナルのロスレス PNG**（元の PNG バイト列を優先保持） |
| **貼り付け操作** | `Ctrl+V` | 同じ `Ctrl+V` のままネイティブ `@file` ピルへ透過変換 |
| **他アプリへの貼り付け** | 通常通り | Antigravity から切り替えると**元のビットマップを自動復元**し、他アプリに影響なし |
| **表・レイアウト認識** | 圧縮による誤読が発生 | **まず原寸全体画像を直接読み取り**（自動分割せず表の行・列の連続性を維持）、細部のみオンデマンド `1x–4x` 拡大 |
| **履歴管理** | なし | 左サイドバー全画面 MCP App + 右補助パネルで 1:1 プレビュー・ワンクリック復元 |

---

## 動作の仕組み

```mermaid
flowchart LR
    A["Win+Shift+S / 画像コピー"] --> B["Win32 クリップボード常駐デーモン<br/>SHA-256 重複排除 · ロスレス PNG 保存"]
    B --> C{"アクティブウィンドウは?"}
    C -- "Antigravity" --> D["ネイティブ @file ピルへ切替<br/>Ctrl+V で原寸 PNG を添付"]
    C -- "他のアプリ" --> E["元のロスレス画像を自動復元<br/>通常の貼り付けを妨げない"]
    D --> F["まず原寸全体画像を直接読み取り<br/>細部のみ必要時に 1x-4x 局所クロップ"]
```

---

## 主な機能

- **原寸ロスレス保存（待機 CPU 負荷ほぼ 0%）**：Win32 `GetClipboardSequenceNumber()` で軽量監視し、クリップボードの原始 `PNG` ストリーム（透過情報含む）を優先保持。非 PNG 時は `CF_BITMAP / DIB` を可逆 PNG 化し、SHA-256 重複排除で `%USERPROFILE%\.gemini\lossless-clipboard\images\` に保存します。
- **アクティブウィンドウ連動＆自動復元**：Antigravity にフォーカスすると `@file` ピルへ自動切替、他アプリへ移ると即座に元のビットマップを復元。新しいテキストやコードをコピーした場合は即座に画像セッションを解除します。エクスプローラーでの `Ctrl+C` 画像ファイルコピーにも対応（`Ctrl+X` 切り取りは自動除外）。
- **左サイドバー + 右補助パネルの 2 系統 UI**：
  - **左サイドバー（ネイティブ MCP App `global`）**：Antigravity のライト／ダークテーマに自動追従する全画面 2 カラム履歴ギャラリー。
  - **右補助パネル（Sidecar UI / `aux_pane`）**：現在の会話と連動し、履歴画像をワンクリックでチャットへ送信可能。
- **全体画像ファースト＋オンデマンド局所拡大（自動分割オフ）**：純 Node.js（`node:zlib`）製ロスレス画像処理エンジンを内蔵。表のヘッダーや列対応が崩れる自動グリッド分割は行わず、常に原寸全体画像を先に読み取り、読めない細部だけ `crop_image_region`（`1x–4x` 拡大）を使用します（`tile_image_lossless` は明示指定・超縦長キャプチャ時の予備ツールとして保持）。
- **ゼロ依存＆デーモン自動復旧**：`npm install` 不要。Sidecar と `PreInvocation` フックが常駐デーモンを自動起動・維持します。

---

## クイックインストール

> **動作要件**：Windows 10 / 11 · Windows PowerShell 5.1 · Node.js ≥ 18 · Google Antigravity Desktop App 2.0

PowerShell で以下を実行します：

```powershell
git clone https://github.com/chinatsu-yan/antigravity-lossless-paste.git "$env:USERPROFILE\.gemini\config\plugins\antigravity-lossless-paste"
powershell -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\antigravity-lossless-paste\install.ps1"

# 任意：Windows ログイン時にデーモンを自動起動する
powershell -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\antigravity-lossless-paste\install.ps1" -AutoStart
```

インストール後の手順：
1. **Antigravity Desktop App 2.0 を一度再起動**し、**Plugins / Customizations → Installed** で `antigravity-lossless-paste` が有効になっていることを確認します。
2. **推奨権限設定**：**Settings → Non-Workspace File Access** を `allow` に設定するか、**Permission Grants** で `%USERPROFILE%\.gemini\lossless-clipboard` の読み取りを許可すると確認ダイアログなしで読み込めます。
3. **利用開始**：`Win+Shift+S` で撮影 → Antigravity のチャット欄で `Ctrl+V` → 送信するだけで 1:1 ロスレス入力が完了します。

---

## コントロールパネル

| 場所 | 開き方 | 主な操作 |
| --- | --- | --- |
| **左サイドバー（推奨）** | 左ナビゲーションバーの **「无损剪贴板」** をクリック | 全画面 2 カラム履歴ギャラリー、テーマ追従、1:1 ライトボックス表示、設定切替、ロスレス参照コピー、元画像復元 |
| **右補助パネル** | チャット右上の**補助パネル**を開き **「无损剪贴板」** タブへ切替 | 上記の全機能に加え、ワンクリックで現在の会話へ直接送信 |

---

## 設定と MCP ツール

設定ファイル：`%USERPROFILE%\.gemini\lossless-clipboard\config.json`（パネル上から 1 秒以内にホット反映可能）：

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

| キー | デフォルト | 説明 |
| --- | --- | --- |
| `enabled` | `true` | `Ctrl+V` ロスレス変換の有効／無効 |
| `pasteMode` | `"pill"` | `"pill"`（ネイティブ `@file` ピル・推奨）または `"path"`（ローカルパス） |
| `interceptImageFiles` | `true` | エクスプローラーで `Ctrl+C` した画像ファイルも対象にする |
| `retentionDays` | `7` | キャッシュ画像の自動保持日数 |
| `maxFiles` | `100` | 保持する履歴画像の最大件数 |
| `pollIntervalMs` | `80` | クリップボード監視間隔（ミリ秒、`40–500`） |
| `processNames` | `["Antigravity", ...]` | ピル変換を有効にするフォアグラウンドプロセス名（`.exe` なし） |

<details>
<summary><strong>内蔵 MCP ツール一覧（クリックで展開）</strong></summary>

サービス名：`antigravity-lossless-paste_img`
- `get_clipboard_images`：直近のロスレス履歴を取得（`capture_now: true` で即時取得可）
- `inspect_image_info`：画像の正確な解像度・形式・ファイルサイズ・アスペクト比を取得
- `crop_image_region`：ピクセル座標または正規化座標（`0.0–1.0`）で局所領域を `1x–4x` ロスレス拡大切り出し
- `tile_image_lossless`：明示指定または超縦長画像向けのオプトイン重複タイル分割（自動実行なし）
- `open_panel`：「无损剪贴板」MCP App パネルを開く（`global` / `aux_pane` 登録）

</details>

---

## トラブルシューティング

<details>
<summary><strong>左サイドバーにパネルが表示されない</strong></summary>

Antigravity Desktop App 2.0 を一度再起動し、プラグインが有効かつ MCP サーバー `antigravity-lossless-paste_img` が起動済みであることを確認してください。

</details>

<details>
<summary><strong>貼り付け画像がまだ圧縮される／デーモン未起動と表示される</strong></summary>

パネル右上のステータスが緑色の `PID ...` になっているか確認し、`%USERPROFILE%\.gemini\lossless-clipboard\daemon_status.json` の `foregroundProcess` が `processNames` に含まれているか確認するか、`install.ps1` を再実行してください。

</details>

<details>
<summary><strong>画像読み取り時に毎回権限確認が出る</strong></summary>

**Settings → Non-Workspace File Access** を `allow` に設定するか、**Permission Grants** で `%USERPROFILE%\.gemini\lossless-clipboard` を許可してください。

</details>

---

## アップデート・アンインストール

```powershell
# 最新版へ更新
git -C "$env:USERPROFILE\.gemini\config\plugins\antigravity-lossless-paste" pull
powershell -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\antigravity-lossless-paste\install.ps1"

# アンインストール（履歴キャッシュを保持）
powershell -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\antigravity-lossless-paste\uninstall.ps1"

# アンインストールして全キャッシュ画像を削除
powershell -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\antigravity-lossless-paste\uninstall.ps1" -PurgeCache
```
