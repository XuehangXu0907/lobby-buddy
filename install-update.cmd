@echo off
rem Installs or updates the Lobby Buddy (lobby-buddy) Pengu Loader plugin from its latest GitHub release.
rem The PowerShell part runs from a temporary copy, so the update may overwrite this folder.
setlocal
set "RS_PS1=%TEMP%\lobby-buddy-install-update.ps1"
copy /y "%~dp0install-update.ps1" "%RS_PS1%" >nul || (echo install-update.ps1 must be next to this file. & pause & exit /b 1)
powershell -NoProfile -ExecutionPolicy Bypass -File "%RS_PS1%" %* & pause & exit /b
