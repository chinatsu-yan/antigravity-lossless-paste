#requires -Version 5.1
<#
.SYNOPSIS
    On-demand Windows STA clipboard image snapshot extractor.
    Delegates to clipboard-daemon.ps1 -Once so capture/dedup logic has a single source of truth.
#>
$ErrorActionPreference = "SilentlyContinue"
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$daemonScript = Join-Path $scriptDir "clipboard-daemon.ps1"
& $daemonScript -Once
