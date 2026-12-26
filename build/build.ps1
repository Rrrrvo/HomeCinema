# Собирает dist\Кинотеатр.exe из файлов проекта. Запуск: build\build.bat
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem, System.Drawing
$root = Split-Path $PSScriptRoot -Parent
$dist = Join-Path $root 'dist'
$temp = Join-Path $PSScriptRoot 'temp'
New-Item -ItemType Directory -Force $dist, $temp | Out-Null

# --- что кладём внутрь ---
$node = (Get-Command node).Source
$files = @(
  @{ From = $node; To = 'node.exe' }
  foreach ($f in 'server.js', 'media.js', 'subs.js', 'package.json', 'config.example.json', 'ПРОЧТИ.md') { @{ From = "$root\$f"; To = $f } }
  foreach ($d in 'public', 'assets', 'ffmpeg', 'cloudflared', 'node_modules\ws', 'node_modules\three\build', 'node_modules\three\examples\jsm\geometries') {
    Get-ChildItem -Recurse -File "$root\$d" | ForEach-Object { @{ From = $_.FullName; To = $_.FullName.Substring($root.Length + 1) } }
  }
  foreach ($f in 'package.json', 'LICENSE') { @{ From = "$root\node_modules\three\$f"; To = "node_modules\three\$f" } }
)
$payload = Join-Path $temp 'payload.zip'
if (Test-Path $payload) { [IO.File]::Delete($payload) }
Write-Host "Упаковываю файлов: $($files.Count)"
$zip = [IO.Compression.ZipFile]::Open($payload, 'Create')
try {
  foreach ($f in $files) {
    [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $f.From, $f.To.Replace('\', '/'), 'Optimal')
  }
} finally { $zip.Dispose() }
$version = Join-Path $temp 'version.txt'
[IO.File]::WriteAllText($version, (Get-FileHash $payload -Algorithm SHA256).Hash)

# --- значок ---
$images = foreach ($s in 256, 48, 32, 16) {
  $bmp = New-Object Drawing.Bitmap $s, $s
  $g = [Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.ScaleTransform($s / 32, $s / 32)
  $brush = { param($hex) New-Object Drawing.SolidBrush ([Drawing.ColorTranslator]::FromHtml($hex)) }
  $g.FillRectangle((& $brush '#1b0f12'), 0, 0, 32, 32)
  $g.FillRectangle((& $brush '#f0c37a'), 5, 6, 22, 13)
  foreach ($x in 6, 13.5, 21) { $g.FillRectangle((& $brush '#a32638'), [single]$x, 23, 5, 4) }
  $g.Dispose()
  $ms = New-Object IO.MemoryStream
  $bmp.Save($ms, [Drawing.Imaging.ImageFormat]::Png)
  @{ Size = $s; Data = $ms.ToArray() }
}
$ico = Join-Path $temp 'cinema.ico'
$w = New-Object IO.BinaryWriter ([IO.File]::Create($ico))
$w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]$images.Count)
$offset = 6 + 16 * $images.Count
foreach ($i in $images) {
  $side = [byte]($i.Size % 256)
  $w.Write($side); $w.Write($side); $w.Write([byte]0); $w.Write([byte]0)
  $w.Write([uint16]1); $w.Write([uint16]32); $w.Write([uint32]$i.Data.Length); $w.Write([uint32]$offset)
  $offset += $i.Data.Length
}
foreach ($i in $images) { $w.Write([byte[]]$i.Data) }
$w.Close()

# --- номер версии берём из package.json ---
$number = (Get-Content "$root\package.json" -Raw -Encoding UTF8 | ConvertFrom-Json).version
$info = Join-Path $temp 'Version.cs'
[IO.File]::WriteAllText($info, "[assembly: System.Reflection.AssemblyVersion(`"$number.0`")]")

# --- сборка компилятором из состава Windows ---
$csc = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$exe = Join-Path $dist 'Кинотеатр.exe'
& $csc /nologo /target:winexe /platform:x64 /optimize+ /codepage:65001 "/out:$exe" "/win32icon:$ico" `
  "/resource:$payload,payload" "/resource:$version,version" `
  /r:System.dll /r:System.Core.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll /r:System.IO.Compression.dll /r:System.Web.Extensions.dll `
  "$PSScriptRoot\Launcher.cs" "$PSScriptRoot\Updater.cs" $info
if ($LASTEXITCODE -ne 0) { throw "Компилятор вернул ошибку $LASTEXITCODE" }
# GitHub не любит русские буквы в именах файлов, поэтому для выпуска кладём копию.
Copy-Item $exe (Join-Path $dist 'HomeCinema.exe') -Force
Write-Host ("Готово: {0}, версия {1}, {2:N0} МБ" -f $exe, $number, ((Get-Item $exe).Length / 1MB))
