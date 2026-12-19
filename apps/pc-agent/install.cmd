@echo off
chcp 65001 >nul
rem O4O Retail PC agent installer (extracted copy): double-click, then go back to the O4O screen; it connects automatically.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0windows\install.ps1" %*
echo.
pause
