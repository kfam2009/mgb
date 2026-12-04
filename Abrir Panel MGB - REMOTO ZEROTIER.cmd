@echo off
title Panel MGB - remoto por ZeroTier
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-panel.ps1" -VmixHost 172.27.238.134
pause
