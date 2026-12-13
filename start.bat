@echo off
chcp 65001 >nul
title Twitch Chat Overlay
cd /d "%~dp0"

echo Twitch Chat Overlay
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js не найден.
  echo Установи Node.js 18 или новее: https://nodejs.org
  echo После установки запусти этот файл снова.
  pause
  exit /b 1
)

if not exist "node_modules\electron\dist\electron.exe" (
  echo Первый запуск: скачиваю зависимости. Это один раз и может занять пару минут...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo.
    echo Не удалось установить зависимости. Проверь интернет и попробуй снова.
    pause
    exit /b 1
  )
  node node_modules\electron\install.js
)

if not exist "node_modules\electron\dist\electron.exe" (
  echo Electron не установился. Запусти install заново.
  pause
  exit /b 1
)

start "" "%CD%\node_modules\electron\dist\electron.exe" "%CD%"
exit /b 0
