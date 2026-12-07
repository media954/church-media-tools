@echo off
title Media Tools preview
rem Look-only preview of the Mac app's screens with pretend data. Nothing is downloaded.
where py >nul 2>nul && (py -3 "%~dp0preview.py") || (python "%~dp0preview.py")
if errorlevel 1 (
  echo.
  echo The preview needs Python 3. Install it from python.org, then try again.
  pause
)
