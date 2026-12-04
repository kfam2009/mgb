@echo off
title Bridge MGB
set /p PANEL_BASE_URL=URL del panel publicado (ej: https://panel-mgb.onrender.com): 
set VMIX_HOST=127.0.0.1
cd /d "%~dp0"
if exist runtime\node.exe (runtime\node.exe bridge-client.js) else (node bridge-client.js)
pause
