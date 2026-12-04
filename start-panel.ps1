param(
  [string]$VmixHost = "127.0.0.1",
  [int]$VmixPort = 8088,
  [int]$Port = 3000
)
$ErrorActionPreference = "Stop"
Set-Location -LiteralPath $PSScriptRoot

$node = Join-Path $PSScriptRoot "runtime\node.exe"
if (-not (Test-Path $node)) {
  if (Get-Command node -ErrorAction SilentlyContinue) { $node = "node" }
  else {
    Write-Host "No encuentro Node: falta runtime\node.exe en esta carpeta (copiarlo de otro panel) o instalar Node.js." -ForegroundColor Red
    exit 1
  }
}

$env:VMIX_ACCESS_MODE = "direct"
$env:VMIX_HOST = $VmixHost
$env:VMIX_PORT = "$VmixPort"
$env:PORT = "$Port"

Write-Host "Panel MGB -> vMix en $VmixHost`:$VmixPort"
# Abrir el navegador cuando el servidor ya esté escuchando
Start-Process powershell -WindowStyle Hidden -ArgumentList "-NoProfile -Command Start-Sleep -Seconds 2; Start-Process 'http://localhost:$Port/'"
& $node server.js
