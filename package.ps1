# Build the zip to send to friends: lobby-buddy\ with every *.js module in this
# folder (test files excluded), README.txt and the installer (install-update.cmd/.ps1).
# Runs all unit tests (*.test.js) first and stops if any fail. The zip is named after the
# VERSION constant in index.js; bump it there before packaging a new release.
#
# Usage: powershell -ExecutionPolicy Bypass -File package.ps1 [-OutDir <folder>]
param(
    [string]$OutDir = (Join-Path $PSScriptRoot '..\release')
)
$ErrorActionPreference = 'Stop'

$source = Join-Path $PSScriptRoot 'index.js'
$match = Select-String -Path $source -Pattern "export const VERSION = '(\d+\.\d+\.\d+)'"
if (-not $match) { throw 'VERSION not found in index.js' }
$version = $match.Matches[0].Groups[1].Value

# stdout only: under ErrorActionPreference Stop, redirected stderr would throw in PowerShell 5.1.
# node --test with no arguments runs every *.test.js under the current folder.
Push-Location $PSScriptRoot
try { $testOutput = & node --test; $testExit = $LASTEXITCODE } finally { Pop-Location }
if ($testExit -ne 0) {
    $testOutput | Write-Output
    throw 'Unit tests failed; nothing was packaged.'
}

$stage = Join-Path ([IO.Path]::GetTempPath()) ("lobby-buddy-" + [guid]::NewGuid())
$pluginDir = Join-Path $stage 'lobby-buddy'
try {
    New-Item -ItemType Directory -Force $pluginDir | Out-Null
    # winrates.local.js holds Hexdata's table for this computer only: never packaged.
    Get-ChildItem -LiteralPath $PSScriptRoot -Filter '*.js' -File |
        Where-Object { $_.Name -notlike '*.test.js' -and $_.Name -notlike '*.local.js' } |
        ForEach-Object { Copy-Item $_.FullName (Join-Path $pluginDir $_.Name) }
    # The installer travels with the plugin so a friend can update from the plugin folder.
    foreach ($name in 'install-update.cmd', 'install-update.ps1') {
        Copy-Item (Join-Path $PSScriptRoot $name) (Join-Path $pluginDir $name)
    }
    $readme = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'README.txt')).Replace('{{VERSION}}', $version)
    [IO.File]::WriteAllText((Join-Path $pluginDir 'README.txt'), $readme, (New-Object Text.UTF8Encoding $true))

    New-Item -ItemType Directory -Force $OutDir | Out-Null
    $zip = Join-Path (Resolve-Path $OutDir) "lobby-buddy-v$version.zip"
    if (Test-Path $zip) { Remove-Item $zip }
    Compress-Archive -LiteralPath $pluginDir -DestinationPath $zip
    Write-Output "Packaged v$version -> $zip"
}
finally {
    Remove-Item -Recurse -Force $stage -ErrorAction SilentlyContinue
}
