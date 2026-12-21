# Sky Cars Group Reader watchdog: keep the local WhatsApp bridge process alive.
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
while ($true) {
  try {
    $running = Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'server\.js' }
    if (-not $running) {
      $log = Join-Path $dir ("logs\bridge-watchdog-{0}.log" -f (Get-Date -Format 'yyyyMMdd-HHmmss'))
      Start-Process -FilePath 'node' -ArgumentList 'server.js' -WorkingDirectory $dir -RedirectStandardOutput $log -RedirectStandardError ($log + '.err') -WindowStyle Hidden
    }
  } catch { }
  Start-Sleep -Seconds 60
}
