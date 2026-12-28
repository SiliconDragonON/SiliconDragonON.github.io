@echo off
cd /d %~dp0
set "NODE=%~dp0.tools\node-v24.16.0-win-x64\node.exe"

if not exist "%NODE%" (
  echo Node.js was not found at "%NODE%".
  echo Please make sure the bundled Node runtime exists.
  pause
  exit /b 1
)

start "" http://127.0.0.1:3080

"%NODE%" "%~dp0tools\blog-admin\server.js"

pause
