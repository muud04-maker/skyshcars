$ErrorActionPreference='Continue'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)
Set-Location $PSScriptRoot
node server.js 2>&1 | Tee-Object -FilePath ".\logs\bridge-manual-11.log"
