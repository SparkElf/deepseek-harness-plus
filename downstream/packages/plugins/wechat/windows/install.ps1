# WeChat bridge service installer (Windows). Pins WeChat 3.9.12.51 + WeChatFerry v39.5.2.
# Run in PowerShell:  .\install.ps1 [-InstallDir C:\wechat-bridge] [-Port 8765] [-SkipFirewall] [-SkipWeChat]
# Every downloaded asset is sha256-verified against the digests GitHub publishes for the v39.5.2 release.
param(
  [string]$InstallDir = "C:\wechat-bridge",
  [int]$Port = 8765,
  [switch]$SkipFirewall,
  [switch]$SkipWeChat
)
$ErrorActionPreference = "Stop"

$assets = @{
  "WeChatSetup-3.9.12.51.exe" = "86593666b6a81a742435879db25c2575a9f8967b877968c91aaa8a68b5f21af4"
  "sdk.dll"                   = "3d43f0d6168cba1beec547e90a257f98083a4cb6555d3391d8ae70729202ed2b"
  "spy.dll"                   = "f2dd8bf5fd0fb73356e10edbca57e64ea4db5d79c7759ec1ea87e9fd6a34f3d2"
  "DISCLAIMER.md"             = "0676b1554c6419d2332f61096260e529fd1ecbab58ad6dbe98a04202b3b164bb"
}
$releaseBase = "https://github.com/lich0821/WeChatFerry/releases/download/v39.5.2"

New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
Set-Location $InstallDir

foreach ($name in $assets.Keys) {
  $target = Join-Path $InstallDir $name
  if (-not (Test-Path $target)) {
    Write-Host "downloading $name ..."
    Invoke-WebRequest -Uri "$releaseBase/$name" -OutFile $target
  }
  $hash = (Get-FileHash -Algorithm SHA256 $target).Hash.ToLower()
  if ($hash -ne $assets[$name]) { throw "sha256 mismatch for $name — refusing to use a tampered or wrong asset" }
  Write-Host "verified $name"
}

if (-not $SkipWeChat) {
  Write-Host "Installing WeChat 3.9.12.51 (pinned). Disable WeChat auto-update after install."
  Start-Process -FilePath (Join-Path $InstallDir "WeChatSetup-3.9.12.51.exe") -Wait
}

# Python environment (3.10 recommended; wcferry requires >=3.8)
if (-not (Get-Command python -ErrorAction SilentlyContinue)) { throw "python not found on PATH; install Python 3.10 first" }
python -m venv (Join-Path $InstallDir "venv")
$venvPython = Join-Path $InstallDir "venv\Scripts\python.exe"
& $venvPython -m pip install --upgrade pip
& $venvPython -m pip install "wcferry==39.5.2.0"

# The service script ships inside the npm package; copy it next to this installer when running from a checkout.
$serviceSource = Join-Path $PSScriptRoot "wechat_bridge_service.py"
if (Test-Path $serviceSource) { Copy-Item $serviceSource (Join-Path $InstallDir "wechat_bridge_service.py") -Force }

if (-not $SkipFirewall) {
  # Scope the inbound rule to the local subnet (covers the WSL NAT vEthernet subnet).
  netsh advfirewall firewall add rule name="WeChat Bridge (WSL)" dir=in action=allow protocol=TCP localport=$Port remoteip=LocalSubnet | Out-Null
  Write-Host "firewall rule added: TCP $Port from LocalSubnet"
}

Write-Host ""
Write-Host "Done. Start the service with:"
Write-Host "  $venvPython $InstallDir\wechat_bridge_service.py --host 0.0.0.0 --port $Port"
Write-Host "The token prints once on first start (also stored in $InstallDir\bridge-token.txt)."
Write-Host "Log into WeChat with the SACRIFICIAL account, then configure the DSH connect page:"
Write-Host "  endpoint = http://<Windows host IP>:$Port  (WSL NAT: the default-gateway IP; mirrored: 127.0.0.1)"
