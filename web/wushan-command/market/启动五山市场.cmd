@echo off
setlocal
cd /d "%~dp0engine" || exit /b 1
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 24 first. https://nodejs.org/
  pause
  exit /b 1
)
set "PORT=4414"
set "WUSHAN_MARKET_ENGINE=%CD%"
echo Wushan mobile app market - R5
echo Open http://127.0.0.1:4414/?rooms=1#market
echo Press P in the campus to access the phone and install Wushan Command.
echo Keep this window open to play. Ctrl+C stops the server.
node server.cjs
pause
