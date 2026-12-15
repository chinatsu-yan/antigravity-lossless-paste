#requires -Version 5.1
<#
.SYNOPSIS
    One-click Windows installer for antigravity-lossless-paste.
.PARAMETER AutoStart
    Also create a Windows Startup shortcut so the lossless clipboard daemon starts automatically at login.
#>
param(
    [switch]$AutoStart
)

$ErrorActionPreference = "Stop"

$sourceDir  = Split-Path -Parent $MyInvocation.MyCommand.Path
$pluginName = "antigravity-lossless-paste"
$targetDir  = Join-Path $env:USERPROFILE ".gemini\config\plugins\$pluginName"
$dataRoot   = Join-Path $env:USERPROFILE ".gemini\lossless-clipboard"
$pidFile    = Join-Path $dataRoot "daemon.pid"

Write-Host "==> Installing $pluginName for Google Antigravity Desktop App (Windows)..." -ForegroundColor Cyan

# 1. Stop any previously running daemon cleanly
if (Test-Path -LiteralPath $pidFile) {
    try {
        $oldPid = [int](Get-Content -LiteralPath $pidFile -Raw).Trim()
        if ($oldPid -gt 0) {
            $proc = Get-Process -Id $oldPid -ErrorAction SilentlyContinue
            if ($proc) {
                Stop-Process -Id $oldPid -Force -ErrorAction SilentlyContinue
                Start-Sleep -Milliseconds 300
                Write-Host "    Stopped previous daemon (PID $oldPid)." -ForegroundColor DarkGray
            }
        }
    } catch {}
}

# 2. Copy plugin files into ~/.gemini/config/plugins/antigravity-lossless-paste
if ([System.IO.Path]::GetFullPath($sourceDir).TrimEnd('\') -ne [System.IO.Path]::GetFullPath($targetDir).TrimEnd('\')) {
    New-Item -ItemType Directory -Force -Path $targetDir | Out-Null
    $excludeDirs = @(".git", "node_modules")
    Get-ChildItem -LiteralPath $sourceDir -Force | ForEach-Object {
        if ($excludeDirs -contains $_.Name) { return }
        $dest = Join-Path $targetDir $_.Name
        Copy-Item -LiteralPath $_.FullName -Destination $dest -Recurse -Force
    }
    Write-Host "    Copied plugin files to: $targetDir" -ForegroundColor Green
} else {
    Write-Host "    Plugin already in target directory: $targetDir" -ForegroundColor Green
}

# 3. Ensure data directories exist
New-Item -ItemType Directory -Force -Path (Join-Path $dataRoot "images"), (Join-Path $dataRoot "tiles") | Out-Null

# 4. Launch hidden STA clipboard daemon immediately
$daemonScript = Join-Path $targetDir "scripts\clipboard-daemon.ps1"
$cmdLine = "powershell.exe -NoProfile -STA -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$daemonScript`""
try {
    $si = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ ShowWindow = [uint16]0 }
    Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{
        CommandLine = $cmdLine
        ProcessStartupInformation = $si
    } | Out-Null
} catch {
    Start-Process -FilePath "powershell.exe" -ArgumentList @("-NoProfile", "-STA", "-WindowStyle", "Hidden", "-ExecutionPolicy", "Bypass", "-File", $daemonScript) -WindowStyle Hidden
}

Start-Sleep -Milliseconds 600
if (Test-Path -LiteralPath $pidFile) {
    $newPid = (Get-Content -LiteralPath $pidFile -Raw).Trim()
    Write-Host "    Started lossless clipboard daemon (PID $newPid)." -ForegroundColor Green
} else {
    Write-Host "    Daemon launch requested (check ~/.gemini/lossless-clipboard/daemon_status.json)." -ForegroundColor Yellow
}

# 5. Optional Windows Startup registration
if ($AutoStart) {
    $startupDir = [Environment]::GetFolderPath("Startup")
    $lnkPath = Join-Path $startupDir "AntigravityLosslessPaste.lnk"
    $wsh = New-Object -ComObject WScript.Shell
    $sc = $wsh.CreateShortcut($lnkPath)
    $sc.TargetPath = "powershell.exe"
    $sc.Arguments = "-NoProfile -STA -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$daemonScript`""
    $sc.WindowStyle = 7 # Minimized/Hidden
    $sc.Description = "Google Antigravity Lossless Clipboard Daemon"
    $sc.Save()
    Write-Host "    Added Windows Startup shortcut: $lnkPath" -ForegroundColor Green
}

Write-Host ""
Write-Host "Done! Next steps in Antigravity Desktop App 2.0:" -ForegroundColor Cyan
Write-Host "  1. Open Plugins (or Customizations) -> Installed, and ensure 'antigravity-lossless-paste' is enabled."
Write-Host "  2. (Recommended) In Settings -> Permission Grants, allow reading '$dataRoot' (or set Non-Workspace File Access to Allow) for zero-prompt reading."
Write-Host "  3. Take a screenshot (Win+Shift+S), focus Antigravity chat, and press Ctrl+V!"
