@echo off
title Hygie Store - Gestion de stock
cd /d "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
  echo.
  echo   Node.js n'est pas installe sur cet ordinateur.
  echo   Telechargez-le sur https://nodejs.org puis relancez ce fichier.
  echo.
  pause
  exit /b
)

echo.
echo   Demarrage de Hygie Store...
echo.

start "" http://localhost:4790
node server.js

echo.
echo   Le serveur s'est arrete.
pause
