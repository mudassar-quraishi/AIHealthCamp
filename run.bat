@echo off
setlocal EnableExtensions
title CampPulse AI - All-in-One Launcher

set "ROOT=%~dp0"
if "%ROOT:~-1%"=="\" set "ROOT=%ROOT:~0,-1%"
set "BACKEND_DIR=%ROOT%\backend"
set "FRONTEND_DIR=%ROOT%\frontend"
set "PYTHON_EXE=%BACKEND_DIR%\venv\Scripts\python.exe"

set "BACKEND_PORT=8001"
set "FRONTEND_PORT=5173"
set "NGROK_API_PORT=4040"
set "TUNNEL_MODE=ngrok"
set "NO_PAUSE=0"

for %%A in (%*) do (
    if /i "%%~A"=="--no-pause" set "NO_PAUSE=1"
    if /i "%%~A"=="cloudflared" set "TUNNEL_MODE=cloudflared"
    if /i "%%~A"=="--cloudflared" set "TUNNEL_MODE=cloudflared"
)

echo ============================================================================
echo   CampPulse AI - Unified Startup (PostgreSQL + FastAPI + React + Tunnel)
echo ============================================================================
echo.

if not exist "%PYTHON_EXE%" goto :err_python
if not exist "%FRONTEND_DIR%\node_modules" goto :err_node

rem --- Check PostgreSQL service status (best-effort) ---
sc query postgresql-x64-18 2>nul | findstr /I "RUNNING" >nul 2>&1
if not errorlevel 1 goto :pg_ok
echo [!]   Checking PostgreSQL service...
net start postgresql-x64-18 >nul 2>&1
goto :pg_done
:pg_ok
echo [OK]  PostgreSQL service postgresql-x64-18 is running.
:pg_done

rem --- Ensure common tunnel binary locations are in PATH ---
if exist "%USERPROFILE%\scoop\shims" set "PATH=%USERPROFILE%\scoop\shims;%PATH%"
if exist "C:\Program Files\ngrok" set "PATH=C:\Program Files\ngrok;%PATH%"
if exist "C:\Program Files (x86)\cloudflared" set "PATH=C:\Program Files (x86)\cloudflared;%PATH%"

rem --- [1/3] FastAPI Backend (:8001) ---
netstat -ano -p TCP | findstr /C:":%BACKEND_PORT% " | findstr /I "LISTENING" >nul 2>&1
if not errorlevel 1 goto :backend_running
echo [1/3] Starting FastAPI Backend on http://127.0.0.1:%BACKEND_PORT% ...
start "CampPulse AI - Backend FastAPI %BACKEND_PORT%" /D "%BACKEND_DIR%" cmd /k ".\venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port %BACKEND_PORT%"
powershell -NoProfile -Command "for($i=0;$i -lt 30;$i++){if(Get-NetTCPConnection -LocalPort %BACKEND_PORT% -State Listen -EA 0){break}; Start-Sleep -Milliseconds 500}"
goto :backend_ready
:backend_running
echo [1/3] FastAPI Backend already listening on http://127.0.0.1:%BACKEND_PORT%
:backend_ready

rem --- [2/3] React + Vite Frontend (:5173) ---
netstat -ano -p TCP | findstr /C:":%FRONTEND_PORT% " | findstr /I "LISTENING" >nul 2>&1
if not errorlevel 1 goto :frontend_running
echo [2/3] Starting React Vite Frontend on http://127.0.0.1:%FRONTEND_PORT% ...
start "CampPulse AI - Frontend Vite %FRONTEND_PORT%" /D "%FRONTEND_DIR%" cmd /k "npm run dev -- --host 127.0.0.1 --port %FRONTEND_PORT%"
powershell -NoProfile -Command "for($i=0;$i -lt 30;$i++){if(Get-NetTCPConnection -LocalPort %FRONTEND_PORT% -State Listen -EA 0){break}; Start-Sleep -Milliseconds 500}"
goto :frontend_ready
:frontend_running
echo [2/3] React Vite Frontend already listening on http://127.0.0.1:%FRONTEND_PORT%
:frontend_ready

rem --- [3/3] Public HTTPS Tunnel ---
set "PUBLIC_URL="
if /i "%TUNNEL_MODE%"=="cloudflared" goto :tunnel_cloudflared

where ngrok >nul 2>&1
if not errorlevel 1 goto :ngrok_found
where cloudflared >nul 2>&1
if errorlevel 1 goto :ngrok_missing
echo [!]   ngrok not found; switching to cloudflared tunnel.
set "TUNNEL_MODE=cloudflared"
goto :tunnel_cloudflared

:ngrok_missing
echo [WARN] ngrok CLI was not found in PATH or scoop shims.
echo        Install ngrok or cloudflared for public HTTPS tunneling.
goto :tunnel_done

:ngrok_found
netstat -ano -p TCP | findstr /C:":%NGROK_API_PORT% " | findstr /I "LISTENING" >nul 2>&1
if not errorlevel 1 goto :ngrok_running
echo [3/3] Starting ngrok HTTPS Tunnel -^> http://127.0.0.1:%FRONTEND_PORT% ...
start "CampPulse AI - Tunnel ngrok %FRONTEND_PORT%" /D "%ROOT%" cmd /k "ngrok http %FRONTEND_PORT%"
powershell -NoProfile -Command "for($i=0;$i -lt 24;$i++){if(Get-NetTCPConnection -LocalPort %NGROK_API_PORT% -State Listen -EA 0){break}; Start-Sleep -Milliseconds 500}"
goto :fetch_ngrok_url
:ngrok_running
echo [3/3] ngrok Tunnel already active on inspector port %NGROK_API_PORT%.

:fetch_ngrok_url
for /f "usebackq delims=" %%U in (`powershell -NoProfile -Command "for($i=0;$i -lt 16;$i++){try{$t=(Invoke-RestMethod 'http://127.0.0.1:%NGROK_API_PORT%/api/tunnels' -TimeoutSec 2).tunnels; $u=($t|Where-Object{$_.public_url -like 'https://*'}|Select-Object -First 1 -ExpandProperty public_url); if($u){Write-Output $u; break}}catch{}; Start-Sleep -Milliseconds 500}"`) do (
    if not defined PUBLIC_URL set "PUBLIC_URL=%%U"
)
goto :tunnel_done

:tunnel_cloudflared
where cloudflared >nul 2>&1
if errorlevel 1 goto :cf_missing
echo [3/3] Starting cloudflared HTTPS Tunnel -^> http://127.0.0.1:%FRONTEND_PORT% ...
start "CampPulse AI - Tunnel cloudflared %FRONTEND_PORT%" /D "%ROOT%" cmd /k "cloudflared tunnel --protocol http2 --url http://127.0.0.1:%FRONTEND_PORT%"
goto :tunnel_done
:cf_missing
echo [WARN] cloudflared CLI not found in PATH. Running locally without public tunnel.

:tunnel_done
echo.
echo ============================================================================
echo   CampPulse AI Stack is Ready
echo ============================================================================
echo   Local Web App:      http://127.0.0.1:%FRONTEND_PORT%
echo   Backend API Docs:   http://127.0.0.1:%BACKEND_PORT%/docs
if defined PUBLIC_URL echo   Public HTTPS URL:   %PUBLIC_URL%
if defined PUBLIC_URL echo   ngrok Inspector:    http://127.0.0.1:%NGROK_API_PORT%
if not defined PUBLIC_URL if /i "%TUNNEL_MODE%"=="ngrok" echo   Public HTTPS URL:   Check ngrok window or http://127.0.0.1:%NGROK_API_PORT%
if /i "%TUNNEL_MODE%"=="cloudflared" echo   Public HTTPS URL:   Check the cloudflared window for *.trycloudflare.com
echo   Local Note:         PostgreSQL and UiPath Robot remain active on this PC.
echo ============================================================================
echo.

if "%NO_PAUSE%"=="1" goto :eof_ok

:menu
echo Actions:
echo   [O] Open Public Tunnel URL (or Local App) in browser
echo   [L] Open Localhost App (http://127.0.0.1:%FRONTEND_PORT%)
echo   [S] Stop ALL CampPulse services (Backend, Frontend, Tunnel)
echo   [X] Exit launcher only (keep services running)
echo.
choice /C OLSX /N /M "Select an option [O/L/S/X]: "
if errorlevel 4 goto :done_keep_running
if errorlevel 3 goto :stop_all_services
if errorlevel 2 goto :open_local
if errorlevel 1 goto :open_public
goto :done_keep_running

:open_public
if defined PUBLIC_URL start "" "%PUBLIC_URL%"
if not defined PUBLIC_URL start "" "http://127.0.0.1:%FRONTEND_PORT%"
echo Opened in default browser.
echo.
goto :menu

:open_local
start "" "http://127.0.0.1:%FRONTEND_PORT%"
echo Opened http://127.0.0.1:%FRONTEND_PORT% in default browser.
echo.
goto :menu

:stop_all_services
echo Stopping CampPulse services on ports %BACKEND_PORT%, %FRONTEND_PORT%, and %NGROK_API_PORT% ...
taskkill /FI "WINDOWTITLE eq CampPulse AI - *" /T /F >nul 2>&1
powershell -NoProfile -Command "foreach ($p in %BACKEND_PORT%,%FRONTEND_PORT%,%NGROK_API_PORT%) { Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue } }" >nul 2>&1
echo All CampPulse services stopped.
ping -n 2 127.0.0.1 >nul
endlocal
exit /b 0

:done_keep_running
echo Launcher closed. Background windows remain active.
:eof_ok
endlocal
exit /b 0

:err_python
echo [ERROR] Python virtual environment not found at:
echo         %PYTHON_EXE%
echo.
if "%NO_PAUSE%"=="0" pause
endlocal
exit /b 1

:err_node
echo [ERROR] Frontend dependencies missing in:
echo         %FRONTEND_DIR%\node_modules
echo         Run "cd frontend && npm install" first.
echo.
if "%NO_PAUSE%"=="0" pause
endlocal
exit /b 1
