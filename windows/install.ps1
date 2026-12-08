<#
.SYNOPSIS
  Installs (or updates, or removes) the Line Windows client for the current user, from dist-windows\Line.

.DESCRIPTION
  Copies the bundle built by publish.ps1 to %LOCALAPPDATA%\Programs\Line and adds a Start menu
  shortcut. An existing line.json is kept. No admin rights needed.

.EXAMPLE
  pwsh windows/publish.ps1; pwsh windows/install.ps1
  pwsh windows/install.ps1 -DesktopShortcut
  pwsh windows/install.ps1 -Uninstall
#>
param(
  [switch]$DesktopShortcut,
  [switch]$Uninstall,
  # The transit PIN gate's device key (the server's TRANSIT_DEVICE_KEY). Order: -DeviceKey, $env:TRANSIT_DEVICE_KEY,
  # then the file given with -EnvFile. Written to line.json as "deviceKey"; never printed.
  [string]$DeviceKey,
  # A .env file that holds TRANSIT_DEVICE_KEY (for example the one next to your server's compose file).
  [string]$EnvFile
)
$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..')
$src = Join-Path $root 'dist-windows\Line'
$dest = Join-Path $env:LOCALAPPDATA 'Programs\Line'
$startLnk = Join-Path ([Environment]::GetFolderPath('Programs')) 'Line.lnk'
$deskLnk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Line.lnk'

function Stop-Line {
  # Only processes that run from the install folder (not a dev build elsewhere).
  Get-Process Line -ErrorAction SilentlyContinue |
    Where-Object { $_.Path -and $_.Path.StartsWith($dest, [StringComparison]::OrdinalIgnoreCase) } |
    ForEach-Object { $_.CloseMainWindow() | Out-Null; if (-not $_.WaitForExit(3000)) { $_.Kill($true) } }
}

if ($Uninstall) {
  Stop-Line
  Remove-Item $startLnk, $deskLnk -ErrorAction SilentlyContinue
  Remove-Item -Recurse -Force $dest -ErrorAction SilentlyContinue
  Write-Host "Removed $dest and the shortcuts. Window position and the WebView2 cache in $env:LOCALAPPDATA\Line were kept; delete that folder to remove them too."
  return
}

if (-not (Test-Path (Join-Path $src 'Line.exe'))) { throw "No bundle in $src. Run windows/publish.ps1 first." }

Stop-Line
New-Item -ItemType Directory -Force $dest | Out-Null
$keep = Join-Path $dest 'line.json'
$saved = if (Test-Path $keep) { Get-Content -Raw $keep } else { $null }
Copy-Item -Recurse -Force (Join-Path $src '*') $dest
if ($saved) { Set-Content -NoNewline -Path $keep -Value $saved }

# Reads TRANSIT_DEVICE_KEY from a .env style file. Never printed.
function Read-DeviceKeyFile([string]$file) {
  if (-not (Test-Path -LiteralPath $file)) { throw "EnvFile not found: $file" }
  $m = Select-String -LiteralPath $file -Pattern '^\s*TRANSIT_DEVICE_KEY\s*=\s*(.+?)\s*$' | Select-Object -Last 1
  if ($m) { return $m.Matches[0].Groups[1].Value.Trim('"', "'") }
  return $null
}

# Device key for the PIN gate: -DeviceKey, else $env:TRANSIT_DEVICE_KEY, else the file named by -EnvFile. Other line.json values stay.
if (-not $DeviceKey) { $DeviceKey = $env:TRANSIT_DEVICE_KEY }
if (-not $DeviceKey -and $EnvFile) { $DeviceKey = Read-DeviceKeyFile $EnvFile }
if ($DeviceKey) {
  $cfg = if (Test-Path $keep) { try { Get-Content -Raw $keep | ConvertFrom-Json } catch { $null } } else { $null }
  if (-not $cfg) { $cfg = [pscustomobject]@{ server = 'http://localhost:7337' } }
  $cfg | Add-Member -NotePropertyName deviceKey -NotePropertyValue $DeviceKey -Force
  $cfg | ConvertTo-Json | Set-Content -Encoding utf8 -Path $keep
  Write-Host 'Device key written to line.json (not shown).'
} else {
  Write-Host 'No device key (use -DeviceKey, $env:TRANSIT_DEVICE_KEY or -EnvFile <path>): the app shows the web PIN screen if the server gate is on.' -ForegroundColor Yellow
}

$shell = New-Object -ComObject WScript.Shell
foreach ($lnk in @($startLnk) + $(if ($DesktopShortcut) { @($deskLnk) } else { @() })) {
  $s = $shell.CreateShortcut($lnk)
  $s.TargetPath = Join-Path $dest 'Line.exe'
  $s.WorkingDirectory = $dest
  $s.Description = 'Line - manga and book reader'
  $s.Save()
}
Write-Host "Installed to $dest (Start menu: Line). It shows the server in $keep." -ForegroundColor Green
