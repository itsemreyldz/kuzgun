# Draws the pictures the Windows installers show: dark ground, the emblem and the name.
# Run from anywhere: powershell -NoProfile -File scripts/installer-art.ps1
# The results are committed; run again only when the emblem or the colours change.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent $PSScriptRoot
$icons = Join-Path $root 'desktop-client\src-tauri\icons'
$out = Join-Path $root 'desktop-client\src-tauri\installer'
New-Item -ItemType Directory -Force $out | Out-Null

$ground = [System.Drawing.ColorTranslator]::FromHtml('#09090B')
$ink = [System.Drawing.ColorTranslator]::FromHtml('#E4E4E7')
$dim = [System.Drawing.ColorTranslator]::FromHtml('#9C9CA6')
$accent = [System.Drawing.ColorTranslator]::FromHtml('#10B981')
$emblem = [System.Drawing.Image]::FromFile((Join-Path $icons 'icon.png'))

function New-Picture([int]$width, [int]$height, $background, [string]$file, [scriptblock]$paint) {
  # 24-bit: neither installer reads transparency.
  $bitmap = New-Object System.Drawing.Bitmap $width, $height, ([System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
  $g = [System.Drawing.Graphics]::FromImage($bitmap)
  $g.SmoothingMode = 'AntiAlias'
  $g.InterpolationMode = 'HighQualityBicubic'
  $g.TextRenderingHint = 'AntiAliasGridFit'
  $g.Clear($background)
  & $paint $g
  $g.Dispose()
  $bitmap.Save((Join-Path $out $file), [System.Drawing.Imaging.ImageFormat]::Bmp)
  $bitmap.Dispose()
}

function Write-Text($g, [string]$text, [single]$size, $color, [single]$x, [single]$y, [string]$style = 'Bold') {
  $font = New-Object System.Drawing.Font 'Segoe UI', $size, ([System.Drawing.FontStyle]$style), ([System.Drawing.GraphicsUnit]::Pixel)
  $brush = New-Object System.Drawing.SolidBrush $color
  $g.DrawString($text, $font, $brush, $x, $y)
  $brush.Dispose()
  $font.Dispose()
}

function Write-Rule($g, [single]$x, [single]$y, [single]$width) {
  $brush = New-Object System.Drawing.SolidBrush $accent
  $g.FillRectangle($brush, $x, $y, $width, 2)
  $brush.Dispose()
}

# NSIS: the strip at the top of each page (drawn at the right of a light header).
New-Picture 150 57 $ground 'header.bmp' {
  param($g)
  $g.DrawImage($emblem, 8, 8, 41, 41)
  Write-Text $g 'KUZGUN' 18 $ink 54 17
}

# NSIS: the side picture of the first and last pages.
New-Picture 164 314 $ground 'sidebar.bmp' {
  param($g)
  $g.DrawImage($emblem, 34, 54, 96, 96)
  Write-Text $g 'KUZGUN' 27 $ink 25 170
  Write-Rule $g 62 212 40
  Write-Text $g 'Zero Trace.' 13 $dim 43 226 'Regular'
  Write-Text $g 'Pure Speed.' 13 $dim 41 244 'Regular'
}

# WiX draws its own black text on these two, so the art keeps to one side of a white ground.
New-Picture 493 58 ([System.Drawing.Color]::White) 'banner.bmp' {
  param($g)
  $brush = New-Object System.Drawing.SolidBrush $ground
  $g.FillRectangle($brush, 411, 0, 82, 58)
  $brush.Dispose()
  $g.DrawImage($emblem, 429, 6, 46, 46)
}

New-Picture 493 312 ([System.Drawing.Color]::White) 'dialog.bmp' {
  param($g)
  $brush = New-Object System.Drawing.SolidBrush $ground
  $g.FillRectangle($brush, 0, 0, 164, 312)
  $brush.Dispose()
  $g.DrawImage($emblem, 34, 54, 96, 96)
  Write-Text $g 'KUZGUN' 27 $ink 25 170
  Write-Rule $g 62 212 40
  Write-Text $g 'Zero Trace.' 13 $dim 43 226 'Regular'
  Write-Text $g 'Pure Speed.' 13 $dim 41 244 'Regular'
}

$emblem.Dispose()
Get-ChildItem $out -Filter *.bmp | ForEach-Object { '{0} {1} bytes' -f $_.Name, $_.Length }
