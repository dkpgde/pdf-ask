@echo off
rem Double-click once to set up the side chat. Run it again after moving this folder.
title PDF Ask side chat setup
where node >nul 2>nul
if errorlevel 1 (
  echo The side chat needs Node.js. Install it from https://nodejs.org, then run this file again.
) else (
  node "%~dp0helper\install.mjs" %* || echo Setup did not finish. The reason is shown above.
)
echo.
pause
