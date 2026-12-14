@echo off
chcp 65001 >nul
rem O4O Retail PC agent installer: double-click, then type the pairing code shown on the O4O screen.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0windows\install.ps1" %*
echo.
pause
