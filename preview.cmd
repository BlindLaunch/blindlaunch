@echo off
setlocal
cd /d "%~dp0"
if not exist node_modules\.bin\vite.cmd (
  call npm.cmd ci
  if errorlevel 1 goto fail
)
if not exist dist\index.html (
  call npm.cmd run build
  if errorlevel 1 goto fail
)
echo Open http://127.0.0.1:4188/ in your browser.
call npm.cmd run preview -- --port 4188 --strictPort
if errorlevel 1 goto fail
exit /b 0
:fail
echo Check the message above. If the port is occupied, try the existing preview first.
pause
exit /b 1
