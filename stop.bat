@echo off
setlocal

echo ============================================
echo   SAARK BMS - Stopping Backend ^& Frontend
echo ============================================

:: Stop titled cmd windows spawned by run.bat
taskkill /FI "WINDOWTITLE eq SAARK BMS Backend*" /T /F >nul 2>&1
taskkill /FI "WINDOWTITLE eq SAARK BMS Frontend*" /T /F >nul 2>&1

:: Also ensure processes listening on ports 3000 and 8085 are terminated
for %%P in (3000 8085) do (
    for /f "tokens=5" %%A in ('netstat -ano ^| findstr ":%%P " ^| findstr "LISTENING"') do (
        if not "%%A"=="0" (
            echo Stopping process PID %%A on port %%P...
            taskkill /PID %%A /T /F >nul 2>&1
        )
    )
)

echo Done. SAARK BMS servers have been stopped.
endlocal
