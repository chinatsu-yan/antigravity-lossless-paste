#requires -Version 5.1
<#
.SYNOPSIS
    Foreground-window-aware lossless clipboard daemon for Google Antigravity Desktop App 2.0 on Windows.
.DESCRIPTION
    1. Monitors the Windows clipboard via Win32 GetClipboardSequenceNumber() (~0% idle CPU).
    2. When a screenshot / bitmap image is copied, saves the untouched lossless PNG to
       %USERPROFILE%\.gemini\lossless-clipboard\clip_<timestamp>_<WxH>_<hash6>.png
       (preserving raw clipboard PNG bytes when available, with SHA-256 deduplication).
    3. When Google Antigravity Desktop App is the foreground window, transparently switches
       the clipboard to Antigravity's native @file context pill text:
         [clip_...png](file;file:///C:/Users/.../.gemini/lossless-clipboard/clip_...png)
       so pressing Ctrl+V in the chat composer attaches the lossless PNG file without
       triggering Antigravity's destructive 1024px JPEG upload downscaling.
    4. When switching away from Antigravity to any other application (WeChat, Word, Figma,
       browsers, etc.), immediately restores the original lossless bitmap / FileDropList back
       to the clipboard.
    5. If the user copies any new text or non-image content, immediately clears the active
       image session so user-copied content is never overwritten.
#>

param(
    [switch]$Once
)

$ErrorActionPreference = "SilentlyContinue"

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

if (-not ("AntigravityLosslessWin32" -as [type])) {
    Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;

public static class AntigravityLosslessWin32 {
    [DllImport("user32.dll")]
    public static extern uint GetClipboardSequenceNumber();

    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll", SetLastError = true)]
    public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    public static string GetForegroundWindowTitle(IntPtr hWnd) {
        if (hWnd == IntPtr.Zero) return string.Empty;
        var sb = new StringBuilder(512);
        int len = GetWindowText(hWnd, sb, sb.Capacity);
        return len > 0 ? sb.ToString() : string.Empty;
    }
}
"@
}

# --- Storage paths ---
$dataRoot   = Join-Path $env:USERPROFILE ".gemini\lossless-clipboard"
$cacheDir   = Join-Path $dataRoot "images"
$tilesDir   = Join-Path $dataRoot "tiles"
$stateFile  = Join-Path $dataRoot "state.json"
$configFile = Join-Path $dataRoot "config.json"
$pidFile    = Join-Path $dataRoot "daemon.pid"
$statusFile = Join-Path $dataRoot "daemon_status.json"

New-Item -ItemType Directory -Force -Path $dataRoot, $cacheDir, $tilesDir | Out-Null

# --- Single-instance guard (unless -Once) ---
$mutex = $null
if (-not $Once) {
    $createdNew = $false
    $mutex = New-Object System.Threading.Mutex($true, "Local\AntigravityLosslessClipboardDaemon_v1", [ref]$createdNew)
    if (-not $createdNew) {
        exit 0
    }
    [System.IO.File]::WriteAllText($pidFile, [string]$PID, (New-Object System.Text.UTF8Encoding($false)))
}

$imageExtensions = @(".png", ".jpg", ".jpeg", ".webp", ".bmp", ".gif", ".tif", ".tiff")
$browserProcessBlacklist = @("chrome", "msedge", "firefox", "brave", "opera", "vivaldi", "arc", "iexplore")

function Get-DaemonConfig {
    $defaults = @{
        enabled             = $true
        pasteMode           = "pill"     # "pill" or "path"
        interceptImageFiles = $true
        retentionDays       = 7
        maxFiles            = 100
        pollIntervalMs      = 80
        processNames        = @("Antigravity", "AntigravityApp", "Google Antigravity", "jetski")
    }
    if (Test-Path -LiteralPath $configFile) {
        try {
            $raw = [System.IO.File]::ReadAllText($configFile, [System.Text.Encoding]::UTF8).TrimStart([char]0xFEFF)
            $cfg = $raw | ConvertFrom-Json
            if ($null -ne $cfg.enabled)             { $defaults.enabled             = [bool]$cfg.enabled }
            if ($cfg.pasteMode)                     { $defaults.pasteMode           = [string]$cfg.pasteMode }
            if ($null -ne $cfg.interceptImageFiles) { $defaults.interceptImageFiles = [bool]$cfg.interceptImageFiles }
            if ($cfg.retentionDays -ge 1)           { $defaults.retentionDays       = [int]$cfg.retentionDays }
            if ($cfg.maxFiles -ge 10)               { $defaults.maxFiles            = [int]$cfg.maxFiles }
            if ($cfg.pollIntervalMs -ge 40 -and $cfg.pollIntervalMs -le 500) {
                $defaults.pollIntervalMs = [int]$cfg.pollIntervalMs
            }
            if ($cfg.processNames -and $cfg.processNames.Count -gt 0) {
                $defaults.processNames = @($cfg.processNames | ForEach-Object { [string]$_ })
            }
        } catch {}
    }
    return $defaults
}

function Write-JsonAtomic([string]$path, $obj) {
    try {
        $json = $obj | ConvertTo-Json -Depth 6 -Compress
        $tmp = "$path.tmp.$PID"
        [System.IO.File]::WriteAllText($tmp, $json, (New-Object System.Text.UTF8Encoding($false)))
        [System.IO.File]::Copy($tmp, $path, $true)
        Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue
    } catch {}
}

function Format-AntigravityPill([string]$fullPath) {
    $cleanPath = $fullPath.TrimEnd('\', '/')
    $isDir = [System.IO.Directory]::Exists($fullPath)
    $kind = if ($isDir) { "directory" } else { "file" }
    $name = [System.IO.Path]::GetFileName($cleanPath)
    if (-not $name) { $name = $cleanPath }
    $safeLabel = $name.Replace('[', '(').Replace(']', ')')

    $normalized = $cleanPath.Replace('\', '/')
    $uriPath = if ($normalized -match '^[A-Za-z]:') { "/" + $normalized } else { $normalized }
    $escapedPath = $uriPath.
        Replace('%', '%25').
        Replace(' ', '%20').
        Replace('(', '%28').
        Replace(')', '%29').
        Replace('[', '%5B').
        Replace(']', '%5D').
        Replace(';', '%3B').
        Replace('#', '%23').
        Replace('?', '%3F')
    return "[$safeLabel]($kind;file://$escapedPath)"
}

function Invoke-ClipboardRetry([scriptblock]$Action, [int]$MaxAttempts = 6, [int]$DelayMs = 40) {
    for ($i = 0; $i -lt $MaxAttempts; $i++) {
        try {
            return (& $Action)
        } catch {
            if ($i -eq ($MaxAttempts - 1)) {
                return $null
            }
            Start-Sleep -Milliseconds $DelayMs
        }
    }
    return $null
}

function Get-PngDimensionsFromBytes([byte[]]$bytes) {
    if ($null -eq $bytes -or $bytes.Length -lt 24) { return $null }
    # PNG signature: 89 50 4E 47 0D 0A 1A 0A
    if ($bytes[0] -ne 0x89 -or $bytes[1] -ne 0x50 -or $bytes[2] -ne 0x4E -or $bytes[3] -ne 0x47 -or
        $bytes[4] -ne 0x0D -or $bytes[5] -ne 0x0A -or $bytes[6] -ne 0x1A -or $bytes[7] -ne 0x0A) {
        return $null
    }
    # IHDR chunk at offset 12..15 ("IHDR"), width at 16..19, height at 20..23 (big-endian)
    if ($bytes[12] -ne 0x49 -or $bytes[13] -ne 0x48 -or $bytes[14] -ne 0x44 -or $bytes[15] -ne 0x52) {
        return $null
    }
    $w = ([uint32]$bytes[16] -shl 24) -bor ([uint32]$bytes[17] -shl 16) -bor ([uint32]$bytes[18] -shl 8) -bor [uint32]$bytes[19]
    $h = ([uint32]$bytes[20] -shl 24) -bor ([uint32]$bytes[21] -shl 16) -bor ([uint32]$bytes[22] -shl 8) -bor [uint32]$bytes[23]
    if ($w -le 0 -or $h -le 0) { return $null }
    return @{ width = [int]$w; height = [int]$h }
}

function Get-Sha256Hex([byte[]]$bytes) {
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try {
        $hashBytes = $sha.ComputeHash($bytes)
        return ([System.BitConverter]::ToString($hashBytes)).Replace("-", "").ToLowerInvariant()
    } finally {
        $sha.Dispose()
    }
}

function Read-ExistingState {
    if (Test-Path -LiteralPath $stateFile) {
        try {
            $raw = [System.IO.File]::ReadAllText($stateFile, [System.Text.Encoding]::UTF8).TrimStart([char]0xFEFF)
            $parsed = $raw | ConvertFrom-Json
            if ($parsed) { return $parsed }
        } catch {}
    }
    return $null
}

function Prune-ImageCache($cfg) {
    try {
        $cutoff = (Get-Date).AddDays(-$cfg.retentionDays)
        $files = Get-ChildItem -LiteralPath $cacheDir -Filter "clip_*.png" -File | Sort-Object LastWriteTime -Descending
        $index = 0
        foreach ($f in $files) {
            $index++
            if ($index -gt $cfg.maxFiles -or $f.LastWriteTime -lt $cutoff) {
                Remove-Item -LiteralPath $f.FullName -Force -ErrorAction SilentlyContinue
            }
        }
    } catch {}
}

function Save-ClipboardImageLossless($cfg) {
    $pngBytes = $null
    $width = 0
    $height = 0
    $sourceFormat = "bitmap"

    # Priority 1: Raw lossless PNG stream from clipboard (preserves exact alpha & ICC profile)
    $rawPng = Invoke-ClipboardRetry {
        $do = [System.Windows.Forms.Clipboard]::GetDataObject()
        if ($null -ne $do -and $do.GetDataPresent("PNG")) {
            $stream = $do.GetData("PNG") -as [System.IO.MemoryStream]
            if ($null -ne $stream -and $stream.Length -gt 24) {
                return $stream.ToArray()
            }
        }
        return $null
    }

    if ($null -ne $rawPng) {
        $dims = Get-PngDimensionsFromBytes $rawPng
        if ($null -ne $dims) {
            $pngBytes = $rawPng
            $width = $dims.width
            $height = $dims.height
            $sourceFormat = "clipboard-png"
        }
    }

    # Priority 2: Standard Windows CF_BITMAP / CF_DIB via WinForms Clipboard.GetImage()
    if ($null -eq $pngBytes) {
        $bitmapRes = Invoke-ClipboardRetry {
            if (-not [System.Windows.Forms.Clipboard]::ContainsImage()) { return $null }
            $img = [System.Windows.Forms.Clipboard]::GetImage()
            if ($null -eq $img) { return $null }
            try {
                $ms = New-Object System.IO.MemoryStream
                try {
                    $img.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
                    return @{
                        bytes  = $ms.ToArray()
                        width  = $img.Width
                        height = $img.Height
                    }
                } finally {
                    $ms.Dispose()
                }
            } finally {
                $img.Dispose()
            }
        }
        if ($null -ne $bitmapRes) {
            $pngBytes = $bitmapRes.bytes
            $width = $bitmapRes.width
            $height = $bitmapRes.height
            $sourceFormat = "clipboard-dib"
        }
    }

    if ($null -eq $pngBytes) { return $null }

    $sha256 = Get-Sha256Hex $pngBytes
    $shortHash = $sha256.Substring(0, 8)

    # Deduplicate against existing files in history
    $existing = Get-ChildItem -LiteralPath $cacheDir -Filter "*_${shortHash}.png" -File | Select-Object -First 1
    if ($existing -and $existing.Length -eq $pngBytes.Length) {
        $filePath = $existing.FullName
        $fileName = $existing.Name
    } else {
        $ts = Get-Date -Format "yyyyMMdd_HHmmss"
        $fileName = "clip_${ts}_${width}x${height}_${shortHash}.png"
        $filePath = Join-Path $cacheDir $fileName
        [System.IO.File]::WriteAllBytes($filePath, $pngBytes)
        Prune-ImageCache $cfg
    }

    $pill = Format-AntigravityPill $filePath
    return @{
        path         = $filePath
        name         = $fileName
        width        = $width
        height       = $height
        size         = $pngBytes.Length
        sha256       = $sha256
        sourceFormat = $sourceFormat
        pill         = $pill
        createdAt    = (Get-Date).ToString("o")
    }
}

function Restore-BitmapToClipboard([string]$pngPath) {
    if (-not (Test-Path -LiteralPath $pngPath)) { return $false }
    $ok = Invoke-ClipboardRetry {
        $bytes = [System.IO.File]::ReadAllBytes($pngPath)
        $msForImg = New-Object System.IO.MemoryStream(,$bytes)
        $msForPng = New-Object System.IO.MemoryStream(,$bytes)
        try {
            $srcImg = [System.Drawing.Image]::FromStream($msForImg)
            try {
                # Clone into an independent Bitmap so closing the stream never invalidates it
                $bmp = New-Object System.Drawing.Bitmap($srcImg)
                $dataObj = New-Object System.Windows.Forms.DataObject
                $dataObj.SetImage($bmp)
                $dataObj.SetData("PNG", $false, $msForPng)
                [System.Windows.Forms.Clipboard]::SetDataObject($dataObj, $true)
                return $true
            } finally {
                $srcImg.Dispose()
            }
        } finally {
            $msForImg.Dispose()
        }
    }
    return [bool]$ok
}

function Restore-FileDropListToClipboard([string[]]$paths) {
    if (-not $paths -or $paths.Count -eq 0) { return $false }
    $ok = Invoke-ClipboardRetry {
        $sc = New-Object System.Collections.Specialized.StringCollection
        foreach ($p in $paths) { [void]$sc.Add($p) }
        $dataObj = New-Object System.Windows.Forms.DataObject
        $dataObj.SetFileDropList($sc)
        $effectBytes = [byte[]](1, 0, 0, 0) # DROPEFFECT_COPY
        $effectStream = New-Object System.IO.MemoryStream(,$effectBytes)
        $dataObj.SetData("Preferred DropEffect", $effectStream)
        [System.Windows.Forms.Clipboard]::SetDataObject($dataObj, $true)
        return $true
    }
    return [bool]$ok
}

function Set-ClipboardTextSafe([string]$text) {
    $ok = Invoke-ClipboardRetry {
        [System.Windows.Forms.Clipboard]::SetText($text, [System.Windows.Forms.TextDataFormat]::UnicodeText)
        return $true
    }
    return [bool]$ok
}

function Get-ForegroundAppInfo {
    $hWnd = [AntigravityLosslessWin32]::GetForegroundWindow()
    if ($hWnd -eq [IntPtr]::Zero) {
        return @{ processName = ""; executablePath = ""; title = "" }
    }
    [uint32]$procId = 0
    [void][AntigravityLosslessWin32]::GetWindowThreadProcessId($hWnd, [ref]$procId)
    $procName = ""
    $exePath = ""
    if ($procId -gt 0) {
        try {
            $p = [System.Diagnostics.Process]::GetProcessById([int]$procId)
            $procName = $p.ProcessName
            try { $exePath = $p.MainModule.FileName } catch {}
        } catch {}
    }
    $title = [AntigravityLosslessWin32]::GetForegroundWindowTitle($hWnd)
    return @{
        processName    = $procName
        executablePath = $exePath
        title          = $title
    }
}

function Test-IsAntigravityFocused($cfg, $fgInfo) {
    if (-not $fgInfo -or -not $fgInfo.processName) { return $false }
    $pLower = $fgInfo.processName.ToLowerInvariant()
    if ($browserProcessBlacklist -contains $pLower) { return $false }

    foreach ($target in $cfg.processNames) {
        if ($pLower -eq $target.ToLowerInvariant()) {
            return $true
        }
    }
    if ($fgInfo.executablePath -and ($fgInfo.executablePath -match '(?i)\\antigravity\\')) {
        return $true
    }
    return $false
}

function Update-StateHistory($entry, [string]$kind) {
    $prev = Read-ExistingState
    $history = New-Object System.Collections.ArrayList
    [void]$history.Add($entry)

    if ($prev -and $prev.history) {
        foreach ($item in $prev.history) {
            if ($item.path -and ($item.path -ne $entry.path) -and (Test-Path -LiteralPath $item.path)) {
                [void]$history.Add($item)
                if ($history.Count -ge 30) { break }
            }
        }
    }

    $stateObj = @{
        version   = 1
        updatedAt = (Get-Date).ToString("o")
        kind      = $kind
        latest    = $entry
        history   = @($history)
    }
    Write-JsonAtomic $stateFile $stateObj
}

function Write-StatusSnapshot($cfg, $activeSession, $fgInfo, [bool]$isAgFocused) {
    Write-JsonAtomic $statusFile @{
        pid             = $PID
        updatedAt       = (Get-Date).ToString("o")
        enabled         = $cfg.enabled
        pasteMode       = $cfg.pasteMode
        activeKind      = $activeSession.kind
        clipboardMode   = $activeSession.mode
        activeImagePath = $activeSession.imagePath
        activePillText  = $activeSession.pillText
        antigravityFocused = $isAgFocused
        foregroundProcess  = $fgInfo.processName
    }
}

# --- Active clipboard interception session ---
$activeSession = @{
    kind         = "none"       # "none" | "bitmap" | "image_files"
    mode         = "original"   # "original" | "pill"
    imagePath    = ""
    fileDropList = @()
    pillText     = ""
    pathText     = ""
    lastSelfSeq  = [uint32]0
}

function Clear-ActiveSession {
    $activeSession.kind         = "none"
    $activeSession.mode         = "original"
    $activeSession.imagePath    = ""
    $activeSession.fileDropList = @()
    $activeSession.pillText     = ""
    $activeSession.pathText     = ""
}

function Inspect-CurrentClipboard($cfg) {
    # Check FileDropList first (Explorer Ctrl+C)
    $dropList = Invoke-ClipboardRetry {
        if ([System.Windows.Forms.Clipboard]::ContainsFileDropList()) {
            $dl = [System.Windows.Forms.Clipboard]::GetFileDropList()
            if ($dl -and $dl.Count -gt 0) {
                $arr = @()
                foreach ($item in $dl) { $arr += [string]$item }
                return $arr
            }
        }
        return $null
    }

    if ($dropList -and $dropList.Count -gt 0) {
        if (-not $cfg.interceptImageFiles) {
            Clear-ActiveSession
            return
        }
        # Never intercept Cut (Ctrl+X) operations in Explorer
        $isCut = Invoke-ClipboardRetry {
            $do = [System.Windows.Forms.Clipboard]::GetDataObject()
            if ($null -ne $do -and $do.GetDataPresent("Preferred DropEffect")) {
                $stream = $do.GetData("Preferred DropEffect") -as [System.IO.MemoryStream]
                if ($null -ne $stream -and $stream.Length -ge 4) {
                    $b = New-Object byte[] 4
                    $stream.Position = 0
                    [void]$stream.Read($b, 0, 4)
                    return ([System.BitConverter]::ToInt32($b, 0) -eq 2)
                }
            }
            return $false
        }
        if ($isCut) {
            Clear-ActiveSession
            return
        }

        # Only intercept when all dropped files are existing image files
        $allImages = $true
        $pills = @()
        $paths = @()
        foreach ($p in $dropList) {
            if (-not [System.IO.File]::Exists($p)) { $allImages = $false; break }
            $ext = [System.IO.Path]::GetExtension($p).ToLowerInvariant()
            if ($imageExtensions -notcontains $ext) { $allImages = $false; break }
            $pills += (Format-AntigravityPill $p)
            $paths += $p
        }

        if ($allImages -and $paths.Count -gt 0) {
            $firstPath = $paths[0]
            $fi = New-Object System.IO.FileInfo($firstPath)
            $w = 0; $h = 0
            try {
                $img = [System.Drawing.Image]::FromFile($firstPath)
                $w = $img.Width; $h = $img.Height
                $img.Dispose()
            } catch {}

            $entry = @{
                path         = $firstPath
                name         = $fi.Name
                width        = $w
                height       = $h
                size         = $fi.Length
                sha256       = ""
                sourceFormat = "explorer-file"
                pill         = ($pills -join " ")
                createdAt    = (Get-Date).ToString("o")
            }
            Update-StateHistory $entry "image_files"

            $activeSession.kind         = "image_files"
            $activeSession.mode         = "original"
            $activeSession.imagePath    = $firstPath
            $activeSession.fileDropList = $paths
            $activeSession.pillText     = ($pills -join " ") + " "
            $activeSession.pathText     = ($paths -join " ")
            return
        }

        Clear-ActiveSession
        return
    }

    # Check raw bitmap / PNG image in clipboard
    $hasImg = Invoke-ClipboardRetry {
        $do = [System.Windows.Forms.Clipboard]::GetDataObject()
        if ($null -ne $do -and $do.GetDataPresent("PNG")) { return $true }
        return [System.Windows.Forms.Clipboard]::ContainsImage()
    }

    if ($hasImg) {
        $saved = Save-ClipboardImageLossless $cfg
        if ($null -ne $saved) {
            Update-StateHistory $saved "bitmap"
            $activeSession.kind         = "bitmap"
            $activeSession.mode         = "original"
            $activeSession.imagePath    = $saved.path
            $activeSession.fileDropList = @()
            $activeSession.pillText     = "$($saved.pill) "
            $activeSession.pathText     = $saved.path
            return
        }
    }

    # Non-image content (text, code, empty) copied by user -> immediately drop interception
    Clear-ActiveSession
}

if ($Once) {
    $cfg = Get-DaemonConfig
    Inspect-CurrentClipboard $cfg
    if (Test-Path -LiteralPath $stateFile) {
        Get-Content -LiteralPath $stateFile -Raw -Encoding UTF8
    } else {
        Write-Output '{"kind":"empty","latest":null,"history":[]}'
    }
    exit 0
}

$lastObservedSeq = [uint32]0
$lastStatusWrite = [DateTime]::MinValue
$lastConfigRead  = [DateTime]::MinValue
$cfg = Get-DaemonConfig

try {
    while ($true) {
        $now = Get-Date
        if (($now - $lastConfigRead).TotalMilliseconds -ge 1000) {
            $cfg = Get-DaemonConfig
            $lastConfigRead = $now
        }

        $seq = [AntigravityLosslessWin32]::GetClipboardSequenceNumber()
        if ($seq -ne $lastObservedSeq -and $seq -ne 0) {
            if ($seq -eq $activeSession.lastSelfSeq) {
                $lastObservedSeq = $seq
            } else {
                # Brief debounce for snipping tools writing multiple clipboard formats asynchronously
                Start-Sleep -Milliseconds 60
                $seq = [AntigravityLosslessWin32]::GetClipboardSequenceNumber()
                $lastObservedSeq = $seq
                if ($seq -ne $activeSession.lastSelfSeq) {
                    Inspect-CurrentClipboard $cfg
                }
            }
        }

        $fgInfo = Get-ForegroundAppInfo
        $isAgFocused = Test-IsAntigravityFocused $cfg $fgInfo

        if ($activeSession.kind -ne "none") {
            $targetText = if ($cfg.pasteMode -eq "path") { $activeSession.pathText } else { $activeSession.pillText }

            if (-not $cfg.enabled) {
                # Plugin disabled while holding pill text -> immediately restore original clipboard
                if ($activeSession.mode -eq "pill") {
                    $restored = $false
                    if ($activeSession.kind -eq "bitmap") {
                        $restored = Restore-BitmapToClipboard $activeSession.imagePath
                    } elseif ($activeSession.kind -eq "image_files") {
                        $restored = Restore-FileDropListToClipboard $activeSession.fileDropList
                    }
                    if ($restored) {
                        $activeSession.mode = "original"
                        $activeSession.lastSelfSeq = [AntigravityLosslessWin32]::GetClipboardSequenceNumber()
                        $lastObservedSeq = $activeSession.lastSelfSeq
                    }
                }
            }
            elseif ($isAgFocused -and $activeSession.mode -eq "original") {
                # Entering Antigravity -> swap to pure-text @file pill so Ctrl+V bypasses 1024px JPEG downscaling
                if (Set-ClipboardTextSafe $targetText) {
                    $activeSession.mode = "pill"
                    $activeSession.lastSelfSeq = [AntigravityLosslessWin32]::GetClipboardSequenceNumber()
                    $lastObservedSeq = $activeSession.lastSelfSeq
                }
            }
            elseif ((-not $isAgFocused) -and $activeSession.mode -eq "pill") {
                # Leaving Antigravity -> verify clipboard still holds our pill text, then restore original bitmap/files
                $currentText = Invoke-ClipboardRetry {
                    if ([System.Windows.Forms.Clipboard]::ContainsText()) {
                        return [System.Windows.Forms.Clipboard]::GetText()
                    }
                    return $null
                }
                if ($currentText -eq $targetText) {
                    $restored = $false
                    if ($activeSession.kind -eq "bitmap") {
                        $restored = Restore-BitmapToClipboard $activeSession.imagePath
                    } elseif ($activeSession.kind -eq "image_files") {
                        $restored = Restore-FileDropListToClipboard $activeSession.fileDropList
                    }
                    if ($restored) {
                        $activeSession.mode = "original"
                        $activeSession.lastSelfSeq = [AntigravityLosslessWin32]::GetClipboardSequenceNumber()
                        $lastObservedSeq = $activeSession.lastSelfSeq
                    }
                } else {
                    # Something else replaced clipboard text -> do not clobber it
                    Clear-ActiveSession
                }
            }
        }

        if (($now - $lastStatusWrite).TotalMilliseconds -ge 1500) {
            Write-StatusSnapshot $cfg $activeSession $fgInfo $isAgFocused
            $lastStatusWrite = $now
        }

        Start-Sleep -Milliseconds $cfg.pollIntervalMs
    }
}
finally {
    # Best-effort restore original image if exiting while in pill mode
    if ($activeSession.mode -eq "pill") {
        if ($activeSession.kind -eq "bitmap") {
            [void](Restore-BitmapToClipboard $activeSession.imagePath)
        } elseif ($activeSession.kind -eq "image_files") {
            [void](Restore-FileDropListToClipboard $activeSession.fileDropList)
        }
    }
    if ($null -ne $mutex) {
        try { $mutex.ReleaseMutex() } catch {}
        $mutex.Dispose()
    }
}
