<#
.SYNOPSIS
  Gleyde Sentinel installer for Windows.

.DESCRIPTION
  Run from an elevated PowerShell (Run as administrator):

    powershell -ExecutionPolicy Bypass -File install.ps1 -Archive gleyde-sentinel-<version>-windows-x86_64.zip
    powershell -ExecutionPolicy Bypass -File install.ps1 -Archive <zip> -Setup
    powershell -ExecutionPolicy Bypass -File install.ps1 -Archive <zip> -Answers answers.toml
    powershell -ExecutionPolicy Bypass -File install.ps1 -Uninstall

  The zip's SHA-256 is checked against its .sha256 file (or -Sha256File) BEFORE anything is
  extracted. Nothing is downloaded. The program goes in "C:\Program Files\Gleyde Sentinel";
  config and state live in "C:\ProgramData\Gleyde Sentinel". The background services are
  Task Scheduler tasks (installed by `sentinel setup`, or re-installed here on upgrade).
  Uninstall removes the tasks and the program folder and KEEPS the state folder: it holds
  the quarantine vault and history.
#>
[CmdletBinding()]
param(
  [string]$Archive,
  [string]$Sha256File,
  [switch]$Setup,
  [string]$Answers,
  [switch]$NoServices,
  [switch]$Uninstall,
  [string]$InstallDir = (Join-Path $env:ProgramFiles 'Gleyde Sentinel'),
  [string]$StateDir = (Join-Path $env:ProgramData 'Gleyde Sentinel'),
  [switch]$SkipAdminCheck
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 3

function Fail([string]$msg) { Write-Host "install.ps1: $msg" -ForegroundColor Red; exit 1 }

$Config = Join-Path $StateDir 'sentinel.toml'
$Exe = Join-Path $InstallDir 'sentinel.exe'
$Marker = Join-Path $InstallDir '.gleyde-sentinel-install'

if (-not $SkipAdminCheck) {
  $principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
  if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    Fail 'please run this from an elevated PowerShell (right-click > Run as administrator)'
  }
}

function Set-MachinePath([string]$dir, [bool]$add) {
  $path = [Environment]::GetEnvironmentVariable('Path', 'Machine')
  $parts = @($path -split ';' | Where-Object { $_ -and ($_.TrimEnd('\') -ne $dir.TrimEnd('\')) })
  if ($add) { $parts += $dir }
  [Environment]::SetEnvironmentVariable('Path', ($parts -join ';'), 'Machine')
}

function Remove-Tasks([switch]$BothScopes) {
  # Best effort: a task that was never installed is fine. Windows PowerShell 5.1 turns a native
  # command's stderr into an error under 'Stop', so relax it here.
  $ErrorActionPreference = 'Continue'
  $env:GLEYDE_SENTINEL_CONFIG = $Config
  $scopes = if ($BothScopes) { @('--system', '--user') } else { @('--system') }
  foreach ($kind in @(@(), @('--scheduler'), @('--file-watcher'))) {
    foreach ($scope in $scopes) {
      try { & $Exe service uninstall $scope @kind 2>&1 | Out-Null } catch { }
    }
  }
}

# ------------------------------------------------------------------ uninstall
if ($Uninstall) {
  if (Test-Path $Exe) {
    Remove-Tasks -BothScopes
    Write-Host 'scheduled tasks removed (any that were installed)'
  }
  if (Test-Path $InstallDir) {
    if (-not (Test-Path $Marker)) { Fail "$InstallDir does not look like a Gleyde Sentinel install; not deleting it" }
    Remove-Item -Recurse -Force $InstallDir
    Write-Host "removed $InstallDir"
  }
  Set-MachinePath $InstallDir $false
  if ([Environment]::GetEnvironmentVariable('GLEYDE_SENTINEL_CONFIG', 'Machine') -eq $Config) {
    [Environment]::SetEnvironmentVariable('GLEYDE_SENTINEL_CONFIG', $null, 'Machine')
  }
  Write-Host "kept $StateDir (config, quarantine vault, history). Delete it yourself when you no longer need it."
  Write-Host 'The quarantine key (GLEYDE_QUARANTINE_KEY or the Windows Credential Manager entry) was not touched.'
  exit 0
}

# ------------------------------------------------------------------ install
if (-not $Archive) { Fail 'pass -Archive <gleyde-sentinel-...-windows-....zip> (or -Uninstall)' }
if (-not (Test-Path -LiteralPath $Archive -PathType Leaf)) { Fail "no such archive: $Archive" }
$Archive = (Resolve-Path -LiteralPath $Archive).Path
if (-not $Sha256File) { $Sha256File = [IO.Path]::ChangeExtension($Archive, '.sha256') }
if (-not (Test-Path -LiteralPath $Sha256File -PathType Leaf)) {
  Fail "checksum file not found: $Sha256File (pass -Sha256File). Refusing to install unverified files."
}
$expected = ((Get-Content -LiteralPath $Sha256File -TotalCount 1) -split '\s+')[0].ToLowerInvariant()
if ($expected -notmatch '^[0-9a-f]{64}$') { Fail "$Sha256File is not a SHA-256 digest" }
$actual = (Get-FileHash -LiteralPath $Archive -Algorithm SHA256).Hash.ToLowerInvariant()
if ($expected -ne $actual) { Fail "CHECKSUM MISMATCH: expected $expected, got $actual. Do not install this file." }
Write-Host "checksum OK: $actual"

if ((Test-Path $InstallDir) -and -not (Test-Path $Marker)) {
  Fail "$InstallDir exists and is not a Gleyde Sentinel install; pass another -InstallDir"
}

$tmp = Join-Path ([IO.Path]::GetTempPath()) ("gleyde-install-" + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tmp | Out-Null
try {
  Expand-Archive -LiteralPath $Archive -DestinationPath $tmp
  $src = Join-Path $tmp 'gleyde-sentinel'
  if (-not (Test-Path (Join-Path $src 'sentinel.exe'))) { Fail 'archive does not contain gleyde-sentinel\sentinel.exe' }
  # The zip was verified above: drop the "downloaded from the internet" mark so files run without prompts.
  Get-ChildItem -LiteralPath $src -Recurse -File | Unblock-File
  if ($existing = Test-Path $Exe) {
    # Stop running tasks so their files are not locked while being replaced.
    Remove-Tasks
    Start-Sleep -Seconds 2
    Remove-Item -Recurse -Force $InstallDir
  }
  New-Item -ItemType Directory -Force -Path (Split-Path $InstallDir) | Out-Null
  Move-Item -LiteralPath $src -Destination $InstallDir
  # A same-volume move keeps the installing user's own Full Control entry from %TEMP%, and SYSTEM runs this
  # program: owner Administrators, explicit entries dropped, rights inherited from Program Files only.
  & icacls $InstallDir /setowner '*S-1-5-32-544' /T /C /Q | Out-Null
  & icacls $InstallDir /reset /T /C /Q | Out-Null
  if ($LASTEXITCODE) { Fail "could not reset permissions on $InstallDir (icacls exit $LASTEXITCODE)" }
} finally {
  Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}
Set-Content -LiteralPath $Marker -Value "$actual  $(Split-Path -Leaf $Archive)" -Encoding ascii

# State folder: SYSTEM and Administrators only (the vault and database live here).
New-Item -ItemType Directory -Force -Path $StateDir | Out-Null
# A folder an ordinary user created there in advance would still be theirs: take ownership and drop every
# explicit entry before restricting it.
& icacls $StateDir /setowner '*S-1-5-32-544' /T /C /Q | Out-Null
& icacls $StateDir /reset /T /C /Q | Out-Null
& icacls $StateDir /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' | Out-Null
if ($LASTEXITCODE) { Fail "could not restrict $StateDir (icacls exit $LASTEXITCODE)" }

Set-MachinePath $InstallDir $true
[Environment]::SetEnvironmentVariable('GLEYDE_SENTINEL_CONFIG', $Config, 'Machine')
$env:GLEYDE_SENTINEL_CONFIG = $Config
$env:Path = "$env:Path;$InstallDir"
Write-Host "installed $(& $Exe --version) in $InstallDir"

$extra = @()
if ($NoServices) { $extra += '--no-services' }
if ($Answers) {
  & $Exe --config $Config setup --non-interactive --answers $Answers @extra
  if ($LASTEXITCODE -ne 0) { Fail "setup failed (exit $LASTEXITCODE); fix the answers file and run it again" }
} elseif ($Setup) {
  & $Exe --config $Config setup @extra
} elseif ((Test-Path $Config) -and -not $NoServices) {
  # Upgrade: re-create every task the config calls for (the file watcher too) on the new files.
  & $Exe --config $Config service reinstall --system --configured
} else {
  Write-Host 'next (in a NEW elevated PowerShell, so PATH is updated):  sentinel setup   then:  sentinel doctor'
}
