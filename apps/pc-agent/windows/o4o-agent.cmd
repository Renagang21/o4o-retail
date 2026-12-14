@echo off
rem O4O Retail PC agent: run the installed (confirmed) version with the bundled Node.js. e.g. o4o-agent.cmd status
setlocal
for /f "usebackq delims=" %%v in (`powershell -NoProfile -Command "(Get-Content -Raw -Encoding UTF8 '%~dp0state.json' | ConvertFrom-Json).current"`) do set "V=%%v"
set "NODE=%~dp0versions\%V%\node\node.exe"
if not exist "%NODE%" set "NODE=node"
"%NODE%" "%~dp0versions\%V%\agent.mjs" %*
