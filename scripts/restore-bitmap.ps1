#requires -Version 5.1
<#
.SYNOPSIS
    Restores a lossless PNG file (or copies @file pill text) into the Windows clipboard.
#>
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet("bitmap", "text")]
    [string]$Mode,

    [Parameter(Mandatory = $true)]
    [string]$Value
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

if ($Mode -eq "text") {
    [System.Windows.Forms.Clipboard]::SetText($Value, [System.Windows.Forms.TextDataFormat]::UnicodeText)
    Write-Output '{"ok":true,"mode":"text"}'
    exit 0
}

if (-not (Test-Path -LiteralPath $Value)) {
    Write-Error "File not found: $Value"
    exit 1
}

$bytes = [System.IO.File]::ReadAllBytes($Value)
$msForImg = New-Object System.IO.MemoryStream(,$bytes)
$msForPng = New-Object System.IO.MemoryStream(,$bytes)
try {
    $srcImg = [System.Drawing.Image]::FromStream($msForImg)
    try {
        $bmp = New-Object System.Drawing.Bitmap($srcImg)
        $dataObj = New-Object System.Windows.Forms.DataObject
        $dataObj.SetImage($bmp)
        $dataObj.SetData("PNG", $false, $msForPng)
        [System.Windows.Forms.Clipboard]::SetDataObject($dataObj, $true)
    } finally {
        $srcImg.Dispose()
    }
} finally {
    $msForImg.Dispose()
}

Write-Output '{"ok":true,"mode":"bitmap"}'
