@echo off
title Panel MGB - PC del cliente
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-panel.ps1" -VmixHost 127.0.0.1
pause
