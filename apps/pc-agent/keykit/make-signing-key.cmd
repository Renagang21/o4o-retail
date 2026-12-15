@echo off
chcp 65001 >nul
rem O4O PC agent signing key helper. Double-click. The private key stays on this PC; nothing is uploaded.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0make-signing-key.ps1"
echo.
pause
