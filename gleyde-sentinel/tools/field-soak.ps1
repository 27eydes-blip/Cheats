# Start a field soak on a real office PC (Windows). Run in an ADMINISTRATOR PowerShell, after Sentinel is
# installed and set up:
#   powershell -ExecutionPolicy Bypass -File tools\field-soak.ps1 -Label "front desk PC"
# It checks the install, makes sure the scheduler service (which takes the samples) is installed, starts the
# soak and prints the checklist from docs\sentinel\FIELD-SOAK.md. It changes nothing else.
param([string]$Label = $env:COMPUTERNAME, [string]$Sentinel = "sentinel")
$ErrorActionPreference = "Stop"
$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
  [Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) { throw "Run this in an Administrator PowerShell." }
if (-not (Get-Command $Sentinel -ErrorAction SilentlyContinue)) { throw "sentinel is not on PATH (use -Sentinel C:\path\sentinel.exe)" }
Write-Host "== sentinel doctor"
& $Sentinel doctor
if ($LASTEXITCODE) { Write-Host "(doctor reported problems: fix FAILs before trusting the soak; WARNs are recorded)" }
Write-Host "== starting the soak: $Label"
& $Sentinel soak start --label $Label --days 14
if ($LASTEXITCODE -eq 5) {  # started, but the scheduler service (which takes the samples) is not running
  Write-Host "installing the scheduler service"
  & $Sentinel service install --scheduler
  if ($LASTEXITCODE) { throw "service install failed" }
  Start-Sleep -Seconds 60
  & $Sentinel soak status
} elseif ($LASTEXITCODE) { throw "soak start failed" }
& $Sentinel soak note "started by tools\field-soak.ps1 on $([Environment]::OSVersion.VersionString)"
@"

Soak running. Over the next 14+ days (details: docs\sentinel\FIELD-SOAK.md):
  day 1    sentinel soak crash-test --service canary-watcher --yes
           sentinel soak crash-test --service scheduler --yes
  day 2-3  restart the PC once; put it to sleep overnight once (Start > Power > Sleep)
  daily    sentinel alerts list   ->  sentinel soak label <id> real|false --note "..."
  any time sentinel soak status
  any time sentinel soak note "Windows Update installed"
  day 14+  sentinel soak stop; sentinel soak report
(Windows: sleeps may show as "gaps" in the report; that is expected and explained there.)
"@ | Write-Host
