@echo off
chcp 65001 >nul
title 卡牌价值编辑器
cd /d "%~dp0"
echo 正在启动卡牌价值编辑器...
echo 浏览器会自动打开，如未打开请访问 http://localhost:3210
echo 关闭此窗口即可退出编辑器
echo.
node tools\card_values_editor\server.js
pause
