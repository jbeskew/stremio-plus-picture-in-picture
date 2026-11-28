# Installs the Stremio PiP helper: builds grip.exe, adds a start-at-login shortcut, starts the helper now.
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$gd = Join-Path $root 'helper'
$vbs = Join-Path $gd 'start-hidden.vbs'
$lnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'Stremio PiP Helper.lnk'
$s = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)
$s.TargetPath = Join-Path $env:WINDIR 'System32\wscript.exe'
$s.Arguments = '"' + $vbs + '"'
$s.WorkingDirectory = $gd
$s.Save()
Write-Host "Startup shortcut created: $lnk"

# grip.exe = monitor detection + bigger resize zones; built with the C# compiler that ships with Windows
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (Test-Path $csc) {
  & $csc /nologo /target:exe /optimize /out:"$gd\grip.exe" /r:System.Windows.Forms.dll /r:System.Drawing.dll "$gd\grip.cs"
} else { Write-Warning 'csc.exe not found; PiP still works but without monitor detection and larger resize zones.' }

$up = $false
try { $up = (Invoke-RestMethod 'http://127.0.0.1:47812/health' -TimeoutSec 2).ok } catch {}
if (-not $up) {
  Start-Process wscript.exe -ArgumentList ('"' + $vbs + '"')
  Start-Sleep -Seconds 3
}
try { $hh = Invoke-RestMethod 'http://127.0.0.1:47812/health' -TimeoutSec 3; Write-Host "Helper running. mpv found: $($hh.mpv)" } catch { Write-Warning 'Helper did not respond.' }
if (-not (Test-Path (Join-Path $gd 'mpv\mpv.exe'))) { Write-Warning 'mpv.exe missing: put it in helper\mpv\ (or have mpv on PATH).' }
