# Installs or updates the Lobby Buddy (lobby-buddy) plugin for Pengu Loader from the latest
# GitHub release. Run it through install-update.cmd (double-click). It finds the
# Pengu Loader folder, downloads the newest release zip and copies the plugin
# into <Pengu Loader>\plugins\lobby-buddy and removes the old room-shuffle folder.
# Nothing else on the computer changes.
#
# Usage: install-update.cmd            (or: powershell -ExecutionPolicy Bypass -File install-update.ps1)
#        install-update.ps1 -PenguDir "D:\Pengu Loader"   to skip the search
#        install-update.ps1 -ZipPath lobby-buddy-v1.3.0.zip   to install a downloaded zip
param(
    [string]$PenguDir = '',
    [string]$ZipPath = ''
)
$ErrorActionPreference = 'Stop'
$Repo = 'XuehangXu0907/lobby-buddy'
$PluginName = 'lobby-buddy'
# The plugin's name before 1.3.0; its folder is removed after a successful install.
$OldPluginName = 'room-shuffle'

function Say([string]$zh, [string]$en) {
    Write-Host $zh
    Write-Host "  $en" -ForegroundColor DarkGray
}

# A Pengu Loader folder holds core.dll or Pengu Loader.exe.
function Test-PenguDir([string]$dir) {
    if (-not $dir) { return $false }
    if (-not (Test-Path -LiteralPath $dir -PathType Container)) { return $false }
    return (Test-Path -LiteralPath (Join-Path $dir 'core.dll')) -or
        (Test-Path -LiteralPath (Join-Path $dir 'Pengu Loader.exe'))
}

function Find-PenguDir {
    # 1. While Pengu is activated, the League client's debugger entry points at its core.dll.
    try {
        $ifeo = 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Image File Execution Options\LeagueClientUx.exe'
        $debugger = (Get-ItemProperty -LiteralPath $ifeo -Name Debugger -ErrorAction Stop).Debugger
        if ($debugger -match '"([^"]+\\core\.dll)"') {
            $dir = Split-Path -Parent $Matches[1]
            if (Test-PenguDir $dir) { return $dir }
        }
    } catch { }
    # 2. The installer's uninstall entry.
    foreach ($root in 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall',
                      'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall',
                      'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall') {
        try {
            foreach ($key in Get-ChildItem -LiteralPath $root -ErrorAction Stop) {
                $item = Get-ItemProperty -LiteralPath $key.PSPath -ErrorAction SilentlyContinue
                if ($item -and $item.DisplayName -like 'Pengu Loader*' -and (Test-PenguDir $item.InstallLocation)) {
                    return $item.InstallLocation.TrimEnd('\')
                }
            }
        } catch { }
    }
    # 3. A running Pengu Loader.
    try {
        $proc = Get-Process -Name 'Pengu Loader' -ErrorAction Stop | Select-Object -First 1
        if ($proc.Path) {
            $dir = Split-Path -Parent $proc.Path
            if (Test-PenguDir $dir) { return $dir }
        }
    } catch { }
    # 4. Usual places.
    foreach ($dir in "$env:ProgramFiles\Pengu Loader", "${env:ProgramFiles(x86)}\Pengu Loader",
                     "$env:LOCALAPPDATA\Programs\Pengu Loader", 'C:\Pengu Loader', 'D:\Pengu Loader', 'E:\Pengu Loader') {
        if (Test-PenguDir $dir) { return $dir }
    }
    # 5. Ask.
    try {
        Add-Type -AssemblyName System.Windows.Forms
        $dialog = New-Object System.Windows.Forms.FolderBrowserDialog
        $dialog.Description = 'Choose the Pengu Loader folder / 选择 Pengu Loader 的安装文件夹'
        if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK -and (Test-PenguDir $dialog.SelectedPath)) {
            return $dialog.SelectedPath
        }
    } catch { }
    return $null
}

function Get-LatestZip([string]$work) {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    $headers = @{ 'User-Agent' = 'lobby-buddy-installer'; 'Accept' = 'application/vnd.github+json' }
    $release = Invoke-RestMethod -Uri "https://api.github.com/repos/$Repo/releases/latest" -Headers $headers
    $asset = $release.assets | Where-Object { $_.name -like "$PluginName-v*.zip" } | Select-Object -First 1
    if (-not $asset) { throw "The latest release ($($release.tag_name)) has no $PluginName zip." }
    $zip = Join-Path $work $asset.name
    Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $zip -UseBasicParsing -Headers @{ 'User-Agent' = 'lobby-buddy-installer' }
    Say "已下载 $($asset.name)" "Downloaded $($asset.name)"
    return $zip
}

$work = Join-Path ([IO.Path]::GetTempPath()) ("lobby-buddy-install-" + [guid]::NewGuid())
try {
    if (-not $PenguDir) { $PenguDir = Find-PenguDir }
    if (-not (Test-PenguDir $PenguDir)) {
        Say '没找到 Pengu Loader。请先安装 Pengu Loader（https://pengu.lol），再运行一次。' 'Pengu Loader was not found. Install it first (https://pengu.lol), then run this again.'
        exit 1
    }
    Say "Pengu Loader：$PenguDir" "Pengu Loader: $PenguDir"

    New-Item -ItemType Directory -Force $work | Out-Null
    if ($ZipPath) {
        $zip = (Resolve-Path -LiteralPath $ZipPath).Path
    } else {
        try {
            $zip = Get-LatestZip $work
        } catch {
            Say "下载失败：$($_.Exception.Message)" "Download failed: $($_.Exception.Message)"
            Say "可以到 https://github.com/$Repo/releases 手动下载 zip，解压后把 lobby-buddy 文件夹放进 $PenguDir\plugins。" "You can download the zip from https://github.com/$Repo/releases and put the lobby-buddy folder into $PenguDir\plugins."
            exit 1
        }
    }

    $unpacked = Join-Path $work 'unpacked'
    Expand-Archive -LiteralPath $zip -DestinationPath $unpacked -Force
    $source = Join-Path $unpacked $PluginName
    if (-not (Test-Path -LiteralPath (Join-Path $source 'index.js'))) { throw "The zip has no $PluginName\index.js." }

    $target = Join-Path (Join-Path $PenguDir 'plugins') $PluginName
    # A linked plugin folder is a developer's working copy: never overwrite it.
    if ((Test-Path -LiteralPath $target) -and
        ((Get-Item -LiteralPath $target -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        Say "$target 是一个链接（开发用的文件夹），不覆盖它。" "$target is a link (a development folder); it is left alone."
        exit 1
    }
    New-Item -ItemType Directory -Force $target | Out-Null
    # Modules the new version no longer has go away; everything else is overwritten.
    $keep = @(Get-ChildItem -LiteralPath $source -File | ForEach-Object { $_.Name })
    Get-ChildItem -LiteralPath $target -Filter '*.js' -File |
        Where-Object { $keep -notcontains $_.Name } |
        Remove-Item -Force
    Copy-Item -Path (Join-Path $source '*') -Destination $target -Recurse -Force

    $version = ''
    $index = Get-Content -LiteralPath (Join-Path $target 'index.js') -Raw
    if ($index -match "export const VERSION = '([0-9.]+)'") { $version = $Matches[1] }
    Say "已安装开黑助手 $version 到 $target" "Installed Lobby Buddy $version to $target"
    # The plugin was called room-shuffle before: its folder would draw a second gear, so it goes.
    $old = Join-Path (Join-Path $PenguDir 'plugins') $OldPluginName
    if (Test-Path -LiteralPath $old) {
        if ((Get-Item -LiteralPath $old -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) {
            Say "旧版 $OldPluginName 文件夹是一个链接，已保留，请自行处理：$old" "The old $OldPluginName folder is a link, so it was left in place; remove it yourself: $old"
        } else {
            Remove-Item -LiteralPath $old -Recurse -Force
            Say '已删除旧版 room-shuffle 文件夹' 'Removed the old room-shuffle folder'
        }
    }
    Say '如果英雄联盟客户端开着，重启客户端后生效。' 'Restart the League client if it is open.'
}
catch {
    Say "安装失败：$($_.Exception.Message)" "Install failed: $($_.Exception.Message)"
    exit 1
}
finally {
    Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue
}
