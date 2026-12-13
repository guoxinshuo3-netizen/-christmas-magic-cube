@echo off
chcp 65001 >nul
title 手势捕捉 3D 正方体拆解 Demo

echo.
echo ======================================================
echo   手势捕捉 3D 正方体拆解 Demo - 正在启动本地服务...
echo ======================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
    echo [错误] 未检测到 Node.js 运行环境。
    echo 请先安装 Node.js ^(建议 18 及以上版本^) 后再双击此文件启动。
    echo 下载地址：https://nodejs.org/
    echo.
    pause
    exit /b 1
)

echo [提示] 浏览器将自动打开体验页面，如需停止服务请关闭此窗口。
echo.
node "%~dp0server.mjs"

if errorlevel 1 (
    echo.
    echo [错误] 本地服务异常退出，请查看上方提示信息。
    pause
)
