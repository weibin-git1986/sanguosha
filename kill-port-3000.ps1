# kill-port-3000.ps1
# 关闭占用 3000 端口的进程

$port = 3000

Write-Host "正在查找占用端口 $port 的进程..." -ForegroundColor Cyan

$lines = netstat -ano | findstr ":$port"

if (-not $lines) {
    Write-Host "端口 $port 未被占用，无需操作。" -ForegroundColor Green
    exit 0
}

# 提取所有 PID（去重）
$pids = $lines |
    ForEach-Object { ($_ -split '\s+')[-1] } |
    Where-Object { $_ -match '^\d+$' } |
    Select-Object -Unique

if (-not $pids) {
    Write-Host "未找到有效进程 PID，退出。" -ForegroundColor Yellow
    exit 1
}

foreach ($targetPid in $pids) {
    $proc = Get-Process -Id $targetPid -ErrorAction SilentlyContinue
    if ($proc) {
        Write-Host "找到进程: PID=$targetPid, 名称=$($proc.Name)" -ForegroundColor Yellow
        Stop-Process -Id $targetPid -Force -Confirm:$false
        Write-Host "已终止进程 PID=$targetPid ($($proc.Name))" -ForegroundColor Green
    }
}

# 验证端口是否释放
Start-Sleep -Milliseconds 500
$check = netstat -ano | findstr ":$port"
if ($check) {
    Write-Host "警告：端口 $port 仍有占用，请手动检查。" -ForegroundColor Red
} else {
    Write-Host "端口 $port 已完全释放。" -ForegroundColor Green
}