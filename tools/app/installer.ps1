# Installe Dofus Stuff : copie le lanceur dans %LOCALAPPDATA%\DofusStuff et crée le raccourci du bureau.
$ErrorActionPreference = 'Stop'
$Root = Join-Path $env:LOCALAPPDATA 'DofusStuff'
New-Item -ItemType Directory -Force -Path $Root | Out-Null
Copy-Item (Join-Path $PSScriptRoot 'DofusStuff.ps1') $Root -Force
Copy-Item (Join-Path $PSScriptRoot 'dofusstuff.ico') $Root -Force
$desk = [Environment]::GetFolderPath('Desktop')
$sh = New-Object -ComObject WScript.Shell
$lnk = $sh.CreateShortcut((Join-Path $desk 'Dofus Stuff.lnk'))
$lnk.TargetPath = Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe'
$lnk.Arguments = '-NoProfile -ExecutionPolicy Bypass -File "' + (Join-Path $Root 'DofusStuff.ps1') + '"'
$lnk.WorkingDirectory = $Root
$lnk.IconLocation = (Join-Path $Root 'dofusstuff.ico') + ',0'
$lnk.Description = 'Optimiseur de stuffs Dofus'
$lnk.WindowStyle = 7
$lnk.Save()
Write-Host ''
Write-Host 'C''est installé : l''icône « Dofus Stuff » est sur ton bureau.' -ForegroundColor Green
Write-Host 'Tu peux supprimer ce dossier et le ZIP : le raccourci télécharge lui-même les mises à jour.'
Write-Host ''
Start-Process -FilePath $lnk.TargetPath -ArgumentList $lnk.Arguments -WindowStyle Minimized
