@echo off
title RailDip
set "ROOT=%~dp0"

if not exist "%ROOT%frontend\dist\index.html" (
  echo Production build not found. Building frontend...
  cd /d "%ROOT%frontend"
  call npm run build
)

echo Starting RailDip Backend on port 8000...
start "RailDip Backend" /min cmd /k "cd /d "%ROOT%backend" && .venv\Scripts\python.exe -m uvicorn api.index:app --host 127.0.0.1 --port 8000"

timeout /t 2 /nobreak >nul

echo Starting RailDip Frontend (HTTPS)...
cd /d "%ROOT%frontend"
call npm run preview -- --host

echo Stopping RailDip Backend...
taskkill /fi "WINDOWTITLE eq RailDip Backend*" /f >nul 2>&1