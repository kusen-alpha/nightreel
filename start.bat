@echo off
title Private Gallery - Quick Start
color 0D

echo.
echo  ========================================
echo     Private Gallery - Quick Start
echo  ========================================
echo.

cd /d "%~dp0"

echo [1/5] Checking Node.js...
where node >nul 2>&1
if %errorlevel% neq 0 (
    echo [ERROR] Node.js not found. Please install Node.js first.
    echo Download: https://nodejs.org/
    pause
    exit /b 1
)
for /f "tokens=*" %%i in ('node -v') do echo [OK] Node.js %%i

echo.
echo [2/5] Checking dependencies...
if not exist "node_modules" (
    echo [!] node_modules not found, installing...
    call npm install
    if %errorlevel% neq 0 (
        echo [ERROR] Failed to install dependencies
        pause
        exit /b 1
    )
    echo [OK] Dependencies installed
) else (
    echo [OK] Dependencies ready
)

echo.
echo [3/5] Checking ports...
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":3001 " ^| findstr "LISTENING" 2^>nul') do (
    echo [!] Port 3001 in use (PID: %%a), killing...
    taskkill /F /PID %%a >nul 2>&1
)
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":5173 " ^| findstr "LISTENING" 2^>nul') do (
    echo [!] Port 5173 in use (PID: %%a), killing...
    taskkill /F /PID %%a >nul 2>&1
)
echo [OK] Ports 3001, 5173 available

echo.
echo [4/5] Checking build...
if not exist "dist" (
    echo [!] dist not found, building...
    call npm run build
    if %errorlevel% neq 0 (
        echo [!] Build failed, will start in dev mode
    ) else (
        echo [OK] Build complete
    )
) else (
    echo [OK] Build ready
)

echo.
echo [5/5] Starting services...
echo ----------------------------------------
echo  Backend:  http://localhost:3001
echo  Frontend: http://localhost:5173
echo  Login:    admin / admin
echo ----------------------------------------
echo.
echo [Tip] Press Ctrl+C to stop
echo.

call npm run start
