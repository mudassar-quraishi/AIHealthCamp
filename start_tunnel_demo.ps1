param(
    [ValidateSet("ngrok", "cloudflared")]
    [string]$Provider = "ngrok",
    [int]$FrontendPort = 5173,
    [int]$BackendPort = 8001
)

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$BackendDir = Join-Path $Root "backend"
$FrontendDir = Join-Path $Root "frontend"

Write-Host "=== CampPulse AI Tunnel Demonstration Launcher ===" -ForegroundColor Cyan

# Ensure FastAPI backend (:8001) is listening
$backendListening = Get-NetTCPConnection -LocalPort $BackendPort -State Listen -ErrorAction SilentlyContinue
if (-not $backendListening) {
    Write-Host "[1/3] Starting FastAPI backend on http://127.0.0.1:$BackendPort ..." -ForegroundColor Yellow
    $pyExe = Join-Path $BackendDir "venv\Scripts\python.exe"
    Start-Process -FilePath $pyExe -ArgumentList "-m", "uvicorn", "main:app", "--host", "127.0.0.1", "--port", "$BackendPort" -WorkingDirectory $BackendDir
    Start-Sleep -Seconds 3
} else {
    Write-Host "[1/3] FastAPI backend already running on port $BackendPort." -ForegroundColor Green
}

# Ensure React + Vite frontend (:5173, proxying /api -> :8001) is listening
$frontendListening = Get-NetTCPConnection -LocalPort $FrontendPort -State Listen -ErrorAction SilentlyContinue
if (-not $frontendListening) {
    Write-Host "[2/3] Starting React Vite server on http://127.0.0.1:$FrontendPort ..." -ForegroundColor Yellow
    Start-Process -FilePath "powershell.exe" -ArgumentList "-NoExit", "-Command", "Set-Location '$FrontendDir'; npm run dev -- --host 127.0.0.1 --port $FrontendPort" -WorkingDirectory $FrontendDir
    Start-Sleep -Seconds 4
} else {
    Write-Host "[2/3] React Vite server already running on port $FrontendPort." -ForegroundColor Green
}

Write-Host "[3/3] Starting HTTPS tunnel ($Provider) -> http://127.0.0.1:$FrontendPort ..." -ForegroundColor Cyan
Write-Host "Share the printed https://... URL. Local UiPath Robot and Excel remain active on this PC." -ForegroundColor Gray

if ($Provider -eq "cloudflared") {
    $cf = Get-Command cloudflared -ErrorAction SilentlyContinue
    if (-not $cf) { throw "cloudflared CLI not found in PATH." }
    & $cf.Source tunnel --protocol http2 --url "http://127.0.0.1:$FrontendPort"
} else {
    $ng = Get-Command ngrok -ErrorAction SilentlyContinue
    if (-not $ng) { throw "ngrok CLI not found in PATH." }
    & $ng.Source http $FrontendPort
}
