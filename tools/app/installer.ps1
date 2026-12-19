# Installe Dofus Stuff : copie le lanceur dans %LOCALAPPDATA%\DofusStuff et crée le raccourci du bureau.
$ErrorActionPreference = 'Stop'
$Root = Join-Path $env:LOCALAPPDATA 'DofusStuff'
New-Item -ItemType Directory -Force -Path $Root | Out-Null
# Fichiers du lanceur : depuis le dossier du script, ou téléchargés (installation par une ligne collée dans PowerShell).
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch {}
$ProgressPreference = 'SilentlyContinue'
foreach ($f in 'DofusStuff.ps1', 'dofusstuff.ico') {
    $src = if ($PSScriptRoot) { Join-Path $PSScriptRoot $f } else { '' }
    if ($src -and (Test-Path $src)) { Copy-Item $src $Root -Force }
    else {
        Invoke-WebRequest -UseBasicParsing -OutFile (Join-Path $Root $f) `
            "https://raw.githubusercontent.com/gotenks51/forge-stuffs-dofus/main/tools/app/$f"
    }
}
$desk = [Environment]::GetFolderPath('Desktop')
$sh = New-Object -ComObject WScript.Shell
$lnk = $sh.CreateShortcut((Join-Path $desk 'Dofus Stuff.lnk'))
$lnk.TargetPath = Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe'
$lnk.Arguments = '-NoExit -NoProfile -ExecutionPolicy Bypass -File "' + (Join-Path $Root 'DofusStuff.ps1') + '"'
$lnk.WorkingDirectory = $Root
$lnk.IconLocation = (Join-Path $Root 'dofusstuff.ico') + ',0'
$lnk.Description = 'Optimiseur de stuffs Dofus'
$lnk.WindowStyle = 1
$lnk.Save()
Write-Host ''
Write-Host 'C''est installé : l''icône « Dofus Stuff » est sur ton bureau.' -ForegroundColor Green
Write-Host 'Le raccourci télécharge lui-même les mises à jour. Le site va s''ouvrir.'
Write-Host ''
Start-Process -FilePath $lnk.TargetPath -ArgumentList $lnk.Arguments
