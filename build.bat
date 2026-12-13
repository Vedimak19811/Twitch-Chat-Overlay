@echo off
chcp 65001 >nul
title Сборка Twitch Chat Overlay
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js не найден: https://nodejs.org
  pause
  exit /b 1
)

if not exist "node_modules\electron" (
  echo Устанавливаю зависимости...
  call npm install --no-audit --no-fund
)

echo Устанавливаю сборщик...
call npm install --save-dev electron-builder --no-audit --no-fund
if errorlevel 1 (
  echo Не удалось установить electron-builder.
  pause
  exit /b 1
)

echo Собираю exe...
call npx electron-builder --win portable
if errorlevel 1 (
  echo Сборка не удалась. Смотри ошибку выше.
  pause
  exit /b 1
)

echo.
echo Готово. Файл лежит в папке dist.
pause
