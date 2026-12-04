param(
  [string]$VmixHost = "127.0.0.1",
  [int]$VmixPort = 8088,
  [int]$Port = 3000
)
$ErrorActionPreference = "Stop"
Set-Location -LiteralPath $PSScriptRoot

$node = Join-Path $PSScriptRoot "runtime\node.exe"
if (-not (Test-Path $node)) { $node = "node" }

$env:VMIX_ACCESS_MODE = "direct"
$env:VMIX_HOST = $VmixHost
$env:VMIX_PORT = "$VmixPort"
$env:PORT = "$Port"

Write-Host "Panel MGB -> vMix en $VmixHost`:$VmixPort"
Start-Process "http://localhost:$Port/"
& $node server.js
