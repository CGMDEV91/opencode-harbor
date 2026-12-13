@echo off
rem Installer for Windows. It needs Node.js 22 or newer: when it is missing it offers to install it with winget, after asking.
where node >nul 2>nul && goto run
echo.
echo   x Node.js 22 or newer is required: it runs the installer, the och command and the Agents chat (found: not installed).
echo     It would run: winget install -e --id OpenJS.NodeJS.LTS
choice /c YN /m "  ? Install Node.js now"
if errorlevel 2 goto refused
winget install -e --id OpenJS.NodeJS.LTS
if errorlevel 1 (
  echo.
  echo   x Node.js could not be installed ^(see above^). Install Node.js 22 or newer from https://nodejs.org,
  echo     then open a new terminal and run this installer again.
  echo.
  exit /b 1
)
echo.
echo   Node.js was installed. Open a new terminal ^(so it finds Node.js^) and run this installer again.
echo.
exit /b 1
:refused
echo.
echo   x OpenCode Harbor could not be installed because these dependencies are required: Node.js 22 or newer.
echo     Install it ^(winget install OpenJS.NodeJS.LTS, or https://nodejs.org^), then open a new terminal and run this installer again.
echo.
exit /b 1
:run
node "%~dp0scripts\install-och.mjs" %*
