@echo off
title Private Gallery - Production Mode
color 0A

echo.
echo  ========================================
echo     Private Gallery - Production Mode
echo  ========================================
echo.

cd /d "%~dp0"

echo [1/3] Checking build...
if not exist "dist" (
    echo [!] dist not found, building...
    call npm run build
    if %errorlevel% neq 0 (
        echo [ERROR] Build failed
        pause
        exit /b 1
    )
)

echo [2/3] Checking port 3001...
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":3001 " ^| findstr "LISTENING" 2^>nul') do (
    echo [!] Port 3001 in use (PID: %%a), killing...
    taskkill /F /PID %%a >nul 2>&1
)

echo [3/3] Starting production server...
echo ----------------------------------------
echo  URL:   http://localhost:3001
echo  Login: admin / admin
echo ----------------------------------------
echo.

set PORT=3001
call npm run server
