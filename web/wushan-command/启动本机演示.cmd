@echo off
setlocal
cd /d "%~dp0engine" || exit /b 1
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 24 first. https://nodejs.org/
  pause
  exit /b 1
)
set "PORT=4410"
echo Wushan Command 3D - R5
echo Open http://127.0.0.1:4410/ in Edge or Chrome.
echo Open the tutorial at http://127.0.0.1:4410/?tutorial=1
echo If this service is already running, use the existing address.
echo Keep this window open to play. Ctrl+C stops the server.
set "WUSHAN_MARKET_ENGINE="
node server.cjs
pause
