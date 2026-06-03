@echo off
chcp 65001 >nul
echo ========================================
echo   三国杀服务器启动脚本
echo ========================================
echo.

:: 检测并关闭占用3000端口的进程
for /f "tokens=5" %%a in ('netstat -ano ^| findstr :3000 ^| findstr LISTENING') do (
    echo [检测] 端口3000被占用，进程ID: %%a
    echo [关闭] 正在关闭进程...
    taskkill /F /PID %%a >nul 2>&1
)

timeout /t 1 >nul

:: 切换到服务器目录
cd /d "%~dp0server"
if errorlevel 1 (
    cd /d "%~dp0"
)

echo [启动] 服务器目录: %CD%
echo [启动] 端口: 3000
echo.
echo ========================================
echo   服务器启动中...
echo ========================================

node src/index.js

pause