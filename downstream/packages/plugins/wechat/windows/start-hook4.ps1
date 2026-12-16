# Start the hook4 bridge service and inject thisprobe into the running WeChat main process.
param([string]$InstallDir = $PSScriptRoot, [string]$DshUrl = "", [string]$DshToken = "")
$ErrorActionPreference = "Stop"
$cfg = Get-Content (Join-Path $InstallDir "hook4-config.json") -Raw | ConvertFrom-Json
$python = Join-Path $cfg.runtime "python.exe"
$svc = Join-Path $InstallDir "wechat_bridge_service.py"
Start-Process -FilePath $python -ArgumentList @($svc, "--host", "127.0.0.1", "--port", "$($cfg.port)", "--mode", "hook4", "--key-file", $cfg.keyFile) -WindowStyle Hidden
Start-Sleep -Seconds 2

$procs = @(Get-Process Weixin -ErrorAction SilentlyContinue)
$main = $procs | Where-Object { $_.MainWindowTitle -match "微信|Weixin" } | Select-Object -First 1
if (-not $main) {
  foreach ($p in $procs) {
    try { if ($p.Modules | Where-Object { $_.ModuleName -eq "Weixin.dll" }) { $main = $p; break } } catch {}
  }
}
if ($main) {
  & $python (Join-Path $InstallDir "hook4\inject.py") $main.Id (Join-Path $InstallDir "hook4\thisprobe.dll") | Out-Null
  Write-Host "thisprobe injected into Weixin pid $($main.Id)"
} else { Write-Host "Weixin process not found - start WeChat, then re-run this script" }

$tokenFile = Join-Path $InstallDir "bridge-token.txt"
if (Test-Path $tokenFile) { $token = (Get-Content $tokenFile -Raw).Trim() } else { $token = "<see bridge-token.txt>" }
Write-Host "endpoint: http://<windows-host-ip>:$($cfg.port)   token: $token"
if ($DshUrl) {
  try {
    $headers = @{ }
    if ($DshToken) { $headers["Authorization"] = "Bearer $DshToken" }
    $body = @{ endpoint = "http://127.0.0.1:$($cfg.port)"; token = $token; enabled = $true } | ConvertTo-Json
    $r = Invoke-RestMethod -Uri "$($DshUrl.TrimEnd('/'))/api/wechat/config" -Method Post -Headers $headers -Body $body -ContentType "application/json"
    Write-Host "DSH wechat config updated: endpoint=$($r.endpoint) tokenSet=$($r.tokenSet) enabled=$($r.enabled)"
  } catch { Write-Host "auto-config failed: $($_.Exception.Message)" }
}
