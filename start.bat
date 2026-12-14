@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js not found. Please install Node.js 22.13 or later: https://nodejs.org
  pause
  exit /b 1
)
echo Starting TPMA web system on http://localhost:3100 ...
node server.js
pause
