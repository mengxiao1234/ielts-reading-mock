# Builds the distributable Windows artifacts.
#
#   powershell -ExecutionPolicy Bypass -File scripts/build-portable.ps1        # single-file exe
#   powershell -ExecutionPolicy Bypass -File scripts/build-portable.ps1 -Zip   # unpack-and-run zip
#
# Both artifacts contain the same payload: the launcher (compiled from
# scripts/desktop-launcher.cs) next to runtime/ (a copy of release/win-unpacked).
# The launcher starts the app with Chromium's sandbox and retries with
# --no-sandbox only if the sandboxed start dies before showing a window.
#
# The zip is the recommended distribution on machines where the silent
# self-extracting exe (NSIS) is blocked or too slow to unpack: the user unzips
# once and double-clicks the launcher, with no extraction step at every start.
#
# Prerequisites: release/win-unpacked/ (from `pnpm electron:pack`). The exe mode
# additionally needs makensis.exe (electron-builder normally downloads it).
#
# ASCII only on purpose: Windows PowerShell 5.1 reads a BOM-less UTF-8 script as
# ANSI, which would mangle non-ASCII output paths.

param(
  [switch]$Zip,
  [string]$RuntimeDir = '',
  [string]$Makensis = ''
)

$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$release = Join-Path $root 'release'
$packageJson = Get-Content (Join-Path $root 'package.json') -Raw | ConvertFrom-Json
$version = $packageJson.version

if (-not $RuntimeDir) { $RuntimeDir = Join-Path $release 'win-unpacked' }
if (-not (Test-Path (Join-Path $RuntimeDir 'IELTS-Reading-Mock.exe'))) {
  throw "No packaged app at $RuntimeDir - run 'pnpm electron:pack' first (or electron-builder --dir)."
}

# --- 1. launcher -----------------------------------------------------------
$csc = @(
  "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe",
  "$env:WINDIR\Microsoft.NET\Framework\v4.0.30319\csc.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $csc) { throw 'No C# compiler found (csc.exe from .NET Framework is required).' }

$payload = Join-Path $release 'portable-payload'
$launcher = Join-Path $payload 'IELTS Reading Mock.exe'
Remove-Item -Recurse -Force $payload -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $payload | Out-Null

& $csc /nologo /target:winexe /optimize+ /platform:anycpu "/out:$launcher" `
  /reference:System.Windows.Forms.dll /reference:System.Drawing.dll `
  (Join-Path $root 'scripts\desktop-launcher.cs')
if ($LASTEXITCODE -ne 0) { throw "csc failed with exit code $LASTEXITCODE" }

# --- 2. payload ------------------------------------------------------------
$runtimeTarget = Join-Path $payload 'runtime'
New-Item -ItemType Directory -Force $runtimeTarget | Out-Null
Copy-Item (Join-Path $RuntimeDir '*') $runtimeTarget -Recurse -Force

# A short note shipped next to the launcher (UTF-8 with BOM so Notepad shows it).
$readme = @"
IELTS Reading Mock $version

1. Double-click "IELTS Reading Mock.exe" in this folder.
2. If Windows shows "Windows protected your PC" (SmartScreen), choose
   More info -> Run anyway. If it asks whether to open files from the
   Internet, choose Yes / Run.
3. The first start takes a few seconds; no console window appears.
4. To stop those Windows prompts for good, run "Unblock-Files.cmd" once
   (or right-click each exe -> Properties -> Unblock). The launcher also
   clears the mark itself after the first successful start.
5. Progress is stored in %APPDATA%\IELTS Reading Mock\storage.json.
   Keep this file to back up or move your progress.
6. If nothing happens, open launcher.log in this folder and send it on.
"@
Set-Content (Join-Path $payload 'README.txt') $readme -Encoding UTF8

# One-click removal of the "downloaded from the Internet" mark for the folder.
$unblock = @"
@echo off
setlocal
echo Removing the "from the Internet" mark from this folder...
powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-ChildItem -LiteralPath '%~dp0' -Recurse -File | Unblock-File"
echo.
echo Done. You can close this window and start "IELTS Reading Mock.exe".
pause
"@
Set-Content (Join-Path $payload 'Unblock-Files.cmd') $unblock -Encoding ASCII

if ($Zip) {
  # --- 3a. folder zip ------------------------------------------------------
  $folderName = "IELTS-Reading-Mock-$version"
  $stagingRoot = Join-Path $release 'zip-staging'
  Remove-Item -Recurse -Force $stagingRoot -ErrorAction SilentlyContinue
  New-Item -ItemType Directory -Force $stagingRoot | Out-Null
  Move-Item $payload (Join-Path $stagingRoot $folderName)
  $zipPath = Join-Path $release "$folderName-win-x64.zip"
  Remove-Item $zipPath -Force -ErrorAction SilentlyContinue
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  # includeBaseDirectory=false: the zip root holds the folder itself.
  [System.IO.Compression.ZipFile]::CreateFromDirectory(
    $stagingRoot, $zipPath, [System.IO.Compression.CompressionLevel]::Optimal, $false,
    [System.Text.Encoding]::UTF8)
  Remove-Item -Recurse -Force $stagingRoot -ErrorAction SilentlyContinue
  $file = Get-Item $zipPath
  '{0} ({1:N1} MB)' -f $file.FullName, ($file.Length / 1MB)
  exit 0
}

# --- 3b. single-file NSIS exe ----------------------------------------------
if (-not $Makensis) {
  $Makensis = @(
    (Join-Path $env:LOCALAPPDATA 'electron-builder\Cache\nsis\nsis-3.0.4.1\Bin\makensis.exe')
  ) | Where-Object { Test-Path $_ } | Select-Object -First 1
  if (-not $Makensis -and $env:ELECTRON_BUILDER_CACHE) {
    $candidate = Get-ChildItem (Join-Path $env:ELECTRON_BUILDER_CACHE 'nsis') -Recurse -Filter 'makensis.exe' -ErrorAction SilentlyContinue |
      Select-Object -First 1
    if ($candidate) { $Makensis = $candidate.FullName }
  }
  if (-not $Makensis) {
    $fromPath = Get-Command makensis.exe -ErrorAction SilentlyContinue
    if ($fromPath) { $Makensis = $fromPath.Source }
  }
}
if (-not $Makensis) { throw 'makensis.exe not found. Pass -Makensis <path>, or use -Zip instead.' }

$icon = Join-Path $root 'build\icon.ico'
$outFile = Join-Path $release ("IELTS-Reading-Mock-$version-portable.exe")
$nsi = Join-Path $release 'portable.nsi'

@"
Unicode true
Name "IELTS Reading Mock"
OutFile "$outFile"
RequestExecutionLevel user
Icon "$icon"
SilentInstall silent
AutoCloseWindow true
SetCompressor /SOLID lzma
SetCompress auto
VIProductVersion "$version.0"
VIAddVersionKey "ProductName" "IELTS Reading Mock"
VIAddVersionKey "FileDescription" "IELTS Reading Mock - portable"
VIAddVersionKey "FileVersion" "$version"
VIAddVersionKey "LegalCopyright" "Local practice tool"

!define RUNTIME_DIR `$TEMP\IELTS-Reading-Mock\$version

Section
  IfFileExists "`${RUNTIME_DIR}\runtime\IELTS-Reading-Mock.exe" launch
  SetOutPath "`${RUNTIME_DIR}"
  File /r "$payload\*.*"
launch:
  Exec '"`${RUNTIME_DIR}\IELTS Reading Mock.exe"'
SectionEnd
"@ | Set-Content $nsi -Encoding ASCII

& $Makensis /V1 $nsi
if ($LASTEXITCODE -ne 0) { throw "makensis failed with exit code $LASTEXITCODE" }

Remove-Item -Recurse -Force $payload -ErrorAction SilentlyContinue
$file = Get-Item $outFile
'{0} ({1:N1} MB)' -f $file.FullName, ($file.Length / 1MB)
