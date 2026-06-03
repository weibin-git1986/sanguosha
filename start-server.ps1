# 三国杀服务器启动脚本
# 自动检测并释放3000端口，然后启动服务器

$PORT = 3000
$PROJECT_ROOT = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host "========================================" -ForegroundColor Cyan
Write-Host "  三国杀服务器启动脚本" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

# 检测3000端口占用
$process = Get-NetTCPConnection -LocalPort $PORT -ErrorAction SilentlyContinue

if ($process) {
    Write-Host "[检测] 端口 $PORT 已被占用，正在关闭旧进程..." -ForegroundColor Yellow
    $process | ForEach-Object {
        try {
            Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue
            Write-Host "[关闭] 已关闭进程 ID: $($_.OwningProcess)" -ForegroundColor Yellow
        } catch {
            Write-Host "[警告] 无法关闭进程 ID: $($_.OwningProcess)" -ForegroundColor Red
        }
    }
    Start-Sleep -Seconds 1
}

# 切换到服务器目录
$serverPath = Join-Path $PROJECT_ROOT "server"
if (-not (Test-Path $serverPath)) {
    $serverPath = $PROJECT_ROOT
}

Set-Location $serverPath
Write-Host "[启动] 服务器目录: $serverPath" -ForegroundColor Green
Write-Host "[启动] 端口: $PORT" -ForegroundColor Green
Write-Host ""

# 启动服务器
Write-Host "========================================" -ForegroundColor Cyan
Write-Host "  服务器启动中..." -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan

node src/index.js