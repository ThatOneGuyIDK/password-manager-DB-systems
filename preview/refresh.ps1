# SecureVault UI Preview - sync script
# ------------------------------------
# Copies the real extension pages (panels/, popup/, options/, utils/, icons/)
# into this preview/ folder and injects demo-data.js + mock.js as the first
# scripts of each HTML page, so every screen renders with the mocked backend.
#
# It also regenerates preview/demo-data.js from password_manager_export_final.sql
# when Node.js is available, so the demo data always mirrors the database.
#
# Run this whenever you change the real UI or the database export:
#     powershell -File preview\refresh.ps1

$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot   # the extension folder
$prev = $PSScriptRoot                     # the preview folder

Write-Host "Syncing UI preview from: $root"

# ----- 0. Regenerate demo data from the database export (needs Node) -----
$generator = Join-Path $prev 'tools\generate-demo-data.js'
$sqlExport = Join-Path $root 'password_manager_export_final.sql'
if ((Test-Path $generator) -and (Test-Path $sqlExport)) {
    $node = Get-Command node -ErrorAction SilentlyContinue
    if ($node) {
        & node $generator
        Write-Host "  demo data regenerated from the SQL export"
    } else {
        Write-Host "  (node not found - keeping the existing demo-data.js)"
    }
}

# ----- 1. Copy the real UI into preview/ -----
foreach ($dir in @('panels', 'popup', 'options', 'utils', 'icons')) {
    $src = Join-Path $root $dir
    $dst = Join-Path $prev $dir
    if (-not (Test-Path $src)) { throw "Missing source folder: $src" }
    New-Item -ItemType Directory -Force -Path $dst | Out-Null
    Copy-Item "$src\*" $dst -Recurse -Force
    Write-Host "  copied $dir\"
}

# ----- 2. Inject demo-data.js + mock.js as the first scripts of each page -----
# (The originals are never touched - only the copies inside preview/)
$pages = @(
    'panels\login.html',
    'panels\credentials.html',
    'panels\forgot-password.html',
    'popup\popup.html',
    'options\options.html'
)

$rx = [regex]'<script'
foreach ($p in $pages) {
    $file = Join-Path $prev $p
    if (-not (Test-Path $file)) { throw "Missing preview page: $file" }

    # Read as UTF-8 so emojis / special characters survive the round-trip
    $html = Get-Content -Path $file -Raw -Encoding UTF8

    if ($html -match 'mock\.js') {
        Write-Host "  already injected: $p"
        continue
    }

    # Insert both scripts directly before the FIRST script tag
    # (demo-data.js must load first - mock.js serves it to the UI)
    $html = $rx.Replace($html, '<script src="../demo-data.js"></script><script src="../mock.js"></script><script', 1)

    # Write back as UTF-8 without BOM
    [System.IO.File]::WriteAllText($file, $html, (New-Object System.Text.UTF8Encoding($false)))
    Write-Host "  injected demo-data.js + mock.js -> $p"
}

Write-Host ""
Write-Host "Preview refreshed. Open preview\index.html (or run start-server.cmd)." -ForegroundColor Green
