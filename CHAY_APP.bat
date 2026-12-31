@echo off
title FW.Op - dang chay (dong cua so nay de tat app)
cd /d "%~dp0"
where npm >nul 2>nul
if errorlevel 1 (
  echo Chua cai Node.js. Tai ban LTS tai https://nodejs.org roi chay lai file nay.
  pause
  exit /b 1
)
if not exist "node_modules\" (
  echo Dang cai thu vien lan dau...
  call npm install
  if errorlevel 1 goto loi
)
if exist "tools\don2D.mjs" node "tools\don2D.mjs"
echo Dang build ban moi nhat, cho khoang 30 giay...
call npm run build
if errorlevel 1 goto loi
set PORT=3000
set HOST=127.0.0.1
start "" /b cmd /c "ping -n 7 127.0.0.1 >nul & start http://localhost:3000"
echo.
echo App dang chay tai: http://localhost:3000
echo Giu cua so nay mo trong luc dung app.
call npm start
if errorlevel 1 goto loi
exit /b 0
:loi
echo.
echo Co loi. Hay chup man hinh cua so nay gui lai.
pause
exit /b 1
