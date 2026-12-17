@echo off
setlocal enabledelayedexpansion

set "QUIET=0"
if "%~1"=="--quiet" set "QUIET=1"

if "%QUIET%"=="0" (
    echo ============================================
    echo   SAARK BMS - Stopping Backend ^& Frontend
    echo ============================================
)

:: 1. Stop titled cmd windows spawned by run.bat
taskkill /FI "WINDOWTITLE eq SAARK BMS Backend*" /T /F >nul 2>&1
taskkill /FI "WINDOWTITLE eq SAARK BMS Frontend*" /T /F >nul 2>&1

:: 2. Terminate any remaining processes (and their parent cmd shells) for ports 3000 and 8085
for %%P in (3000 8085) do (
    for /f "tokens=5" %%A in ('netstat -ano ^| findstr ":%%P " ^| findstr "LISTENING"') do (
        if not "%%A"=="0" (
            if "%QUIET%"=="0" echo Stopping process PID %%A on port %%P...
            powershell -NoProfile -Command "$p = Get-CimInstance Win32_Process -Filter 'ProcessId=%%A' -ErrorAction SilentlyContinue; if ($p -and $p.ParentProcessId) { $par = Get-CimInstance Win32_Process -Filter ('ProcessId=' + $p.ParentProcessId) -ErrorAction SilentlyContinue; if ($par -and $par.Name -eq 'cmd.exe') { Stop-Process -Id $par.ProcessId -Force -ErrorAction SilentlyContinue } }; Stop-Process -Id %%A -Force -ErrorAction SilentlyContinue" >nul 2>&1
            taskkill /PID %%A /T /F >nul 2>&1
        )
    )
)

:: 3. Also close any lingering SAARK BMS cmd.exe tabs (in case process already exited)
powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='cmd.exe'\" | Where-Object { $_.CommandLine -match 'dist/main|http\.server 8085|web-port 8085' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }" >nul 2>&1

:: 4. Clean up single-engine lockfile if left behind
set "LOCK_FILE=%TEMP%\saark-bms-polling-engine.lock"
if exist "%LOCK_FILE%" (
    del /F /Q "%LOCK_FILE%" >nul 2>&1
)

if "%QUIET%"=="0" (
    echo Done. SAARK BMS servers have been stopped.
    timeout /t 2 /nobreak >nul
)
endlocal
