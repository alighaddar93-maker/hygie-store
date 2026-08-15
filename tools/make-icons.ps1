# Génère les icônes de l'application à partir du logo Hygie Store.
# Usage :  powershell -ExecutionPolicy Bypass -File tools\make-icons.ps1
#
# Source : assets/icons/logo.jpg  (le logo officiel, carré)
# Sortie : icon-192.png, icon-512.png, icon-maskable-512.png
#
# L'icône « maskable » est celle qu'Android découpe en rond sur l'écran
# d'accueil : le logo y est réduit à 78 % et centré sur un fond repris du
# logo, pour que le monogramme ne soit jamais rogné.

Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent $PSScriptRoot
$src  = Join-Path $root 'assets\icons\logo.jpg'
$out  = Join-Path $root 'assets\icons'

if (-not (Test-Path $src)) { Write-Error "Logo introuvable : $src"; exit 1 }

$logo = [System.Drawing.Image]::FromFile($src)
Write-Host "Source : $($logo.Width) x $($logo.Height)"

# couleur de fond du logo, relevée dans un coin
$probe = New-Object System.Drawing.Bitmap $logo
$bg    = $probe.GetPixel(6, 6)
$probe.Dispose()
Write-Host ("Fond du logo : #{0:X2}{1:X2}{2:X2}" -f $bg.R, $bg.G, $bg.B)

function Save-Icon([int]$size, [string]$name, [double]$scale) {
    $bmp = New-Object System.Drawing.Bitmap $size, $size
    $g   = [System.Drawing.Graphics]::FromImage($bmp)
    $g.InterpolationMode  = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.PixelOffsetMode    = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.SmoothingMode      = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality

    $g.Clear($bg)
    $inner  = [int][Math]::Round($size * $scale)
    $offset = [int][Math]::Round(($size - $inner) / 2)
    $g.DrawImage($logo, $offset, $offset, $inner, $inner)

    $path = Join-Path $out $name
    $bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
    $g.Dispose(); $bmp.Dispose()
    Write-Host ("  OK  {0}  {1}px  {2} Ko" -f $name, $size, [int]((Get-Item $path).Length / 1KB))
}

Save-Icon 192 'icon-192.png'          1.0
Save-Icon 512 'icon-512.png'          1.0
Save-Icon 512 'icon-maskable-512.png' 0.78

$logo.Dispose()
Write-Host 'Icones generees.'
