# hook4 companion installer for WeChat 4.2.1.53 (experimental).
# Usage:  .\install-hook4.ps1 -RuntimeDir <python3.13 runtime dir with sqlcipher3> [-InstallDir C:\wechat-hook4] [-Port 8765]
param(
  [string]$InstallDir = "C:\wechat-hook4",
  [int]$Port = 8765,
  [string]$RuntimeDir = "",
  [string]$KeyFile = ""
)
$ErrorActionPreference = "Stop"
if (-not $RuntimeDir) { throw "pass -RuntimeDir <python 3.13 runtime with sqlcipher3 + zstandard, e.g. extracted from the WeChatAgent bundle>" }
if (-not (Test-Path (Join-Path $RuntimeDir "python.exe"))) { throw "python.exe not found under RuntimeDir" }
if (-not $KeyFile) { $KeyFile = Join-Path $InstallDir "wechat-key.txt" }

New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $InstallDir "hook4") | Out-Null
Copy-Item (Join-Path $PSScriptRoot "wechat_bridge_service.py") $InstallDir -Force
Copy-Item (Join-Path $PSScriptRoot "start-hook4.ps1") $InstallDir -Force
Copy-Item (Join-Path $PSScriptRoot "hook4\*") (Join-Path $InstallDir "hook4") -Force

@{ port = $Port; runtime = $RuntimeDir; keyFile = $KeyFile } | ConvertTo-Json | Set-Content -Path (Join-Path $InstallDir "hook4-config.json") -Encoding UTF8

if (-not (Test-Path $KeyFile)) { Write-Host "key file not found yet: run  python hook4\capture_key.py  and log in to WeChat once (it captures the DB key at login)." }
Write-Host "installed into $InstallDir"
Write-Host "next:  powershell -File $InstallDir\start-hook4.ps1"
