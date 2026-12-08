# Installs the Import Styled Captions panel (CEP) for Premiere for this Windows user.
# Right-click › Run with PowerShell. Quit Premiere first. No administrator rights needed.
$ErrorActionPreference = 'Stop'
$source = Join-Path $PSScriptRoot 'Import Styled Captions'
$dest = Join-Path $env:APPDATA 'Adobe\CEP\extensions\com.mediatools.styledcaptions.cep'

if (-not (Test-Path (Join-Path $source 'CSXS\manifest.xml'))) {
  Write-Host "The panel folder (Import Styled Captions) isn't next to this script. Unzip the whole download and try again."
  exit 1
}

New-Item -ItemType Directory -Force (Split-Path $dest) | Out-Null
if (Test-Path $dest) { Remove-Item -Recurse -Force $dest }
Copy-Item -Recurse $source $dest

# Premiere only loads panels that aren't signed by Adobe's store when this is on (per CEP version, for this user only).
foreach ($v in 9..13) {
  $key = "HKCU:\Software\Adobe\CSXS.$v"
  if (-not (Test-Path $key)) { New-Item $key | Out-Null }   # never -Force: that would wipe Adobe's other settings there
  Set-ItemProperty -Path $key -Name PlayerDebugMode -Value '1' -Type String
}

Write-Host ''
Write-Host 'Installed. Start Premiere and open Window > Extensions > Import Styled Captions.'
Write-Host '(If Premiere was open, close it and start it again.)'
