@echo off
setlocal
cd /d "%~dp0"
if not exist "node_modules\express" (
  call npm ci
  if errorlevel 1 goto failed
)
if not exist "dist\index.html" (
  call npm run build
  if errorlevel 1 goto failed
)
node scripts\start.js --open
if errorlevel 1 goto failed
exit /b 0
:failed
echo Check the setup notes in README.md.
pause
exit /b 1
