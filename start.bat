@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Cinema
where node >nul 2>nul || (echo Node.js not found: https://nodejs.org & pause & exit /b 1)
if not exist node_modules call npm install
node server.js
pause
