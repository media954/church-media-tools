@echo off
title Media Tools preview
rem Look-only preview of the Mac app's screens with pretend data. Nothing is downloaded.
set PY=
where py >nul 2>nul && set PY=py -3
if not defined PY if exist "%LOCALAPPDATA%\Programs\Python\Launcher\py.exe" set PY="%LOCALAPPDATA%\Programs\Python\Launcher\py.exe" -3
if not defined PY if exist "%LOCALAPPDATA%\Programs\Python\Python312\python.exe" set PY="%LOCALAPPDATA%\Programs\Python\Python312\python.exe"
if not defined PY (
  echo The preview needs Python 3. Install it from python.org, then try again.
  pause
  exit /b 1
)
%PY% "%~dp0preview.py" %*
if errorlevel 1 pause
