#requires -Version 5.1
<#
.SYNOPSIS
    Cleanly uninstalls antigravity-lossless-paste and stops its background daemon.
.PARAMETER PurgeCache
    Also delete all cached lossless PNGs and tiles in ~/.gemini/lossless-clipboard.
#>
param(
    [switch]$PurgeCache
)

$ErrorActionPreference = "SilentlyContinue"

$pluginName = "antigravity-lossless-paste"
$targetDir  = Join-Path $env:USERPROFILE ".gemini\config\plugins\$pluginName"
$dataRoot   = Join-Path $env:USERPROFILE ".gemini\lossless-clipboard"
$pidFile    = Join-Path $dataRoot "daemon.pid"

Write-Host "==> Uninstalling $pluginName..." -ForegroundColor Cyan

if (Test-Path -LiteralPath $pidFile) {
    $oldPid = [int](Get-Content -LiteralPath $pidFile -Raw).Trim()
    if ($oldPid -gt 0) {
        Stop-Process -Id $oldPid -Force -ErrorAction SilentlyContinue
        Write-Host "    Stopped daemon (PID $oldPid)."
    }
    Remove-Item -LiteralPath $pidFile -Force -ErrorAction SilentlyContinue
}

$startupLnk = Join-Path ([Environment]::GetFolderPath("Startup")) "AntigravityLosslessPaste.lnk"
if (Test-Path -LiteralPath $startupLnk) {
    Remove-Item -LiteralPath $startupLnk -Force
    Write-Host "    Removed Startup shortcut."
}

if (Test-Path -LiteralPath $targetDir) {
    Remove-Item -LiteralPath $targetDir -Recurse -Force
    Write-Host "    Removed plugin directory: $targetDir" -ForegroundColor Green
}

if ($PurgeCache -and (Test-Path -LiteralPath $dataRoot)) {
    Remove-Item -LiteralPath $dataRoot -Recurse -Force
    Write-Host "    Purged image cache: $dataRoot" -ForegroundColor Green
}

Write-Host "Uninstall complete. Restart Antigravity Desktop App to unload the plugin." -ForegroundColor Cyan
