#requires -Version 5.1
<#
.SYNOPSIS
    Windows .NET System.Drawing fallback for lossless cropping/scaling non-PNG images
    (JPEG, WebP/BMP/GIF/TIFF, or 16-bit/interlaced PNG) into lossless PNG output.
#>
param(
    [Parameter(Mandatory = $true)][string]$InputPath,
    [Parameter(Mandatory = $true)][string]$OutputPath,
    [Parameter(Mandatory = $true)][int]$X,
    [Parameter(Mandatory = $true)][int]$Y,
    [Parameter(Mandatory = $true)][int]$Width,
    [Parameter(Mandatory = $true)][int]$Height,
    [int]$Scale = 1
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

if (-not (Test-Path -LiteralPath $InputPath)) {
    Write-Error "Input file not found: $InputPath"
    exit 1
}

if ($Scale -lt 1) { $Scale = 1 }
if ($Scale -gt 4) { $Scale = 4 }

$src = [System.Drawing.Image]::FromFile($InputPath)
try {
    $cx = [Math]::Max(0, [Math]::Min($X, $src.Width - 1))
    $cy = [Math]::Max(0, [Math]::Min($Y, $src.Height - 1))
    $cw = [Math]::Max(1, [Math]::Min($Width, $src.Width - $cx))
    $ch = [Math]::Max(1, [Math]::Min($Height, $src.Height - $cy))

    $outW = $cw * $Scale
    $outH = $ch * $Scale

    $dst = New-Object System.Drawing.Bitmap($outW, $outH, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    try {
        $g = [System.Drawing.Graphics]::FromImage($dst)
        try {
            $g.CompositingMode = [System.Drawing.Drawing2D.CompositingMode]::SourceCopy
            $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::Half
            if ($Scale -gt 1) {
                $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::NearestNeighbor
            } else {
                $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
            }
            $srcRect = New-Object System.Drawing.Rectangle($cx, $cy, $cw, $ch)
            $dstRect = New-Object System.Drawing.Rectangle(0, 0, $outW, $outH)
            $g.DrawImage($src, $dstRect, $srcRect, [System.Drawing.GraphicsUnit]::Pixel)
        } finally {
            $g.Dispose()
        }

        $outDir = Split-Path -Parent $OutputPath
        if ($outDir -and -not (Test-Path -LiteralPath $outDir)) {
            New-Item -ItemType Directory -Force -Path $outDir | Out-Null
        }
        $dst.Save($OutputPath, [System.Drawing.Imaging.ImageFormat]::Png)
    } finally {
        $dst.Dispose()
    }

    $result = @{
        path = $OutputPath
        x = $cx
        y = $cy
        width = $cw
        height = $ch
        outputWidth = $outW
        outputHeight = $outH
        scale = $Scale
    } | ConvertTo-Json -Compress
    Write-Output $result
} finally {
    $src.Dispose()
}
