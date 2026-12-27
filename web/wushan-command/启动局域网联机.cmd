@echo off
setlocal
cd /d "%~dp0engine" || exit /b 1
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 24 first. https://nodejs.org/
  pause
  exit /b 1
)
set "PORT=4412"
echo Wushan Command 3D - R5
echo Trusted LAN only. Open a LAN address printed below on both computers.
echo Keep this window open to play. Ctrl+C stops the server.
set "WUSHAN_MARKET_ENGINE="
node server.cjs --lan
pause
