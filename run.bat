@echo off
setlocal enabledelayedexpansion

set "ROOT_DIR=%~dp0"
set "BACKEND_DIR=%ROOT_DIR%backend"
set "FRONTEND_DIR=%ROOT_DIR%frontend"
set "FRONTEND_WEB_DIR=%FRONTEND_DIR%\build\web"

echo ============================================
echo   SAARK BMS - Starting Backend ^& Frontend
echo ============================================

:: 0. Stop any existing SAARK BMS instances on ports 3000 / 8085 to avoid conflicts
call "%ROOT_DIR%stop.bat" --quiet

:: 1. Backend setup & build
if not exist "%BACKEND_DIR%\node_modules" (
    echo [Backend] Installing npm dependencies...
    pushd "%BACKEND_DIR%"
    call npm install
    if errorlevel 1 (
        echo [ERROR] Backend npm install failed.
        popd
        pause
        exit /b 1
    )
    popd
)

echo [Backend] Building NestJS application...
pushd "%BACKEND_DIR%"
call npm run build
if errorlevel 1 (
    echo [ERROR] Backend build failed.
    popd
    pause
    exit /b 1
)
popd

:: 2. Frontend setup & web build if missing
if not exist "%FRONTEND_WEB_DIR%\index.html" (
    echo [Frontend] Getting Flutter packages...
    pushd "%FRONTEND_DIR%"
    call flutter pub get
    if errorlevel 1 (
        echo [Frontend] Online pub get failed, trying offline...
        call flutter pub get --offline
        if errorlevel 1 (
            echo [ERROR] Flutter pub get failed.
            popd
            pause
            exit /b 1
        )
    )
    echo [Frontend] Building Flutter Web bundle...
    call flutter build web --pwa-strategy=none --no-pub
    if errorlevel 1 (
        echo [ERROR] Flutter build web failed.
        popd
        pause
        exit /b 1
    )
    popd
)

:: 3. Start Backend on port 3000 (with safe TypeORM migrations enabled)
echo [Backend] Starting NestJS server on http://localhost:3000 ...
start "SAARK BMS Backend" /D "%BACKEND_DIR%" cmd /c "set DB_RUN_MIGRATIONS=true&& node dist/main"

:: Wait for Backend port 3000 to be ready (up to 20 seconds)
set "READY=0"
for /L %%I in (1,1,20) do (
    netstat -ano | findstr ":3000 " | findstr "LISTENING" >nul 2>&1
    if !errorlevel!==0 (
        set "READY=1"
        goto :backend_ready
    )
    timeout /t 1 /nobreak >nul
)
:backend_ready
if "%READY%"=="0" (
    echo [WARNING] Backend did not start listening on port 3000 within 20s. Check the SAARK BMS Backend window.
)

:: 4. Start Frontend Web on port 8085
echo [Frontend] Starting Web server on http://localhost:8085 ...
where python >nul 2>&1
if %errorlevel%==0 (
    start "SAARK BMS Frontend" /D "%FRONTEND_WEB_DIR%" cmd /c "python -m http.server 8085"
) else (
    start "SAARK BMS Frontend" /D "%FRONTEND_DIR%" cmd /c "flutter run -d web-server --web-port 8085"
)

:: Wait briefly for Frontend port 8085 and open in default browser
for /L %%I in (1,1,10) do (
    netstat -ano | findstr ":8085 " | findstr "LISTENING" >nul 2>&1
    if !errorlevel!==0 goto :frontend_ready
    timeout /t 1 /nobreak >nul
)
:frontend_ready

echo.
echo ============================================
echo   SAARK BMS is running!
echo   - Backend API : http://localhost:3000
echo   - Swagger Docs: http://localhost:3000/api/docs
echo   - Frontend Web: http://localhost:8085
echo   - Login       : superadmin / Saark@123
echo   Run stop.bat to stop both servers.
echo ============================================

start "" http://localhost:8085
timeout /t 2 /nobreak >nul
endlocal
