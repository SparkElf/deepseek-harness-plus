# Windows-side TCP relay: 0.0.0.0:9334 -> 127.0.0.1:9333
#
# 为什么需要它：Chrome 的调试端口只绑 127.0.0.1，而 WSL2 的 localhost 转发可能失效
# （日志里常见 UtilAcceptVsock: accept4 failed 110）。此时从 WSL 既连不上
# 127.0.0.1:9333，也连不上 <windows-ip>:9333。
#
# netsh portproxy 能解决，但需要管理员。这个中继不需要权限，效果相同。
#
# 用法（在 Windows 侧执行）：
#   powershell.exe -NoProfile -WindowStyle Hidden -File C:\path\win-relay.ps1
#
# 然后在 WSL 侧：
#   export CDP_BASE="http://$(ip route | awk '/^default/ {print $3; exit}'):9334"
#
# 说明：单连接串行处理。cdp-lite 每条命令都新建并关闭 WebSocket，串行足够。
# 若改用长连接复用的客户端，需要改成并发处理。

param(
  [int]$ListenPort = 9334,
  [int]$TargetPort = 9333,
  [string]$TargetHost = '127.0.0.1'
)

$ErrorActionPreference = 'Continue'

$listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Any, $ListenPort)
try {
  $listener.Start()
} catch {
  Write-Error "无法监听 ${ListenPort}: $($_.Exception.Message)"
  exit 1
}

Write-Output "cdp-relay listening on 0.0.0.0:$ListenPort -> ${TargetHost}:$TargetPort"

while ($true) {
  $client = $null
  $target = $null
  try {
    $client = $listener.AcceptTcpClient()
    $target = [System.Net.Sockets.TcpClient]::new()
    try {
      $target.Connect($TargetHost, $TargetPort)
    } catch {
      # 目标没起来（Chrome 未启动）：关掉这条连接，继续等下一条
      $client.Close()
      continue
    }

    $cStream = $client.GetStream()
    $tStream = $target.GetStream()

    $up = $cStream.CopyToAsync($tStream)
    $down = $tStream.CopyToAsync($cStream)
    [void][System.Threading.Tasks.Task]::WaitAny(@($up, $down), 600000)
  } catch {
    # 单条连接异常不能拖垮中继
  } finally {
    if ($client) { try { $client.Close() } catch {} }
    if ($target) { try { $target.Close() } catch {} }
  }
}