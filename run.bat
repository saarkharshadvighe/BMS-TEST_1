@echo off
setlocal enabledelayedexpansion

set "ROOT_DIR=%~dp0"
set "BACKEND_DIR=%ROOT_DIR%backend"
set "FRONTEND_DIR=%ROOT_DIR%frontend"
set "FRONTEND_WEB_DIR=%FRONTEND_DIR%\build\web"

echo ============================================
echo   SAARK BMS - Starting Backend ^& Frontend
echo ============================================

:: 1. Backend setup & build if needed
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

if not exist "%BACKEND_DIR%\dist\main.js" (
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
)

:: 2. Frontend setup & web build if needed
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
    call flutter build web
    if errorlevel 1 (
        echo [ERROR] Flutter build web failed.
        popd
        pause
        exit /b 1
    )
    popd
)

:: 3. Start Backend on port 3000
echo [Backend] Starting NestJS server on http://localhost:3000 ...
start "SAARK BMS Backend" /D "%BACKEND_DIR%" cmd /k "npm run start:prod"

:: 4. Start Frontend Web on port 8085
echo [Frontend] Starting Web server on http://localhost:8085 ...
where python >nul 2>&1
if %errorlevel%==0 (
    start "SAARK BMS Frontend" /D "%FRONTEND_WEB_DIR%" cmd /k "python -m http.server 8085"
) else (
    start "SAARK BMS Frontend" /D "%FRONTEND_DIR%" cmd /k "flutter run -d web-server --web-port 8085"
)

echo.
echo ============================================
echo   SAARK BMS is starting!
echo   - Backend API : http://localhost:3000
echo   - Swagger Docs: http://localhost:3000/api/docs
echo   - Frontend Web: http://localhost:8085
echo   - Login       : Super Admin from npm run db:init - see DEVELOPER_SETUP.md
echo   Run stop.bat to stop both servers.
echo ============================================
endlocal
