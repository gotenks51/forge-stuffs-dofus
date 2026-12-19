# Dofus Stuff : lance le site en local, après l'avoir mis à jour depuis GitHub si besoin.
# Installé dans %LOCALAPPDATA%\DofusStuff par tools/app/installer.ps1 ; ouvert par le raccourci du bureau.
trap {
    Write-Host ''
    Write-Host "Erreur : $($_.Exception.Message)" -ForegroundColor Red
    Write-Host "Ligne : $($_.InvocationInfo.ScriptLineNumber) - $($_.InvocationInfo.Line.Trim())"
    Write-Host 'Envoie une capture de cette fenêtre.'
    Read-Host 'Appuie sur Entrée pour fermer'
    exit 1
}
$ErrorActionPreference = 'Stop'
try { $Host.UI.RawUI.WindowTitle = 'Dofus Stuff (fermer cette fenêtre arrête le site)' } catch {}
$Repo = 'gotenks51/forge-stuffs-dofus'
$Branch = 'main'
$Port = 8000
$Url = "http://localhost:$Port"
$Root = Join-Path $env:LOCALAPPDATA 'DofusStuff'
$App = Join-Path $Root 'app'
$VerFile = Join-Path $Root 'version.txt'
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch {}
$ProgressPreference = 'SilentlyContinue'
New-Item -ItemType Directory -Force -Path $Root | Out-Null
try { Start-Transcript -Path (Join-Path $Root 'journal.txt') -Force | Out-Null } catch {}
Write-Host "PowerShell $($PSVersionTable.PSVersion) - mode $($ExecutionContext.SessionState.LanguageMode)"
Write-Host 'Dofus Stuff démarre...' -ForegroundColor Cyan

function Stop-WithMessage($msg) {
    Write-Host ''
    Write-Host $msg -ForegroundColor Yellow
    Read-Host 'Appuie sur Entrée pour fermer'
    exit 1
}

# 1. Dernière version publiée, comparée à celle installée.
New-Item -ItemType Directory -Force -Path $Root | Out-Null
$have = if (Test-Path $VerFile) { (Get-Content $VerFile -Raw).Trim() } else { '' }
$sha = $null
try {
    $sha = (Invoke-RestMethod -TimeoutSec 15 -Headers @{ 'User-Agent' = 'DofusStuff' } `
        "https://api.github.com/repos/$Repo/commits/$Branch").sha
} catch {
    Write-Host 'Pas de connexion à GitHub : on garde la version déjà installée.'
}

# 2. Déjà lancé ? À jour : on ouvre le navigateur. Sinon on arrête l'ancien serveur pour le mettre à jour.
$running = $false
try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 "$Url/api/health" | Out-Null; $running = $true } catch {}
if ($running) {
    if (-not $sha -or $sha -eq $have) {
        try { Start-Process $Url } catch { Write-Host "Le site tourne déjà : ouvre $Url dans ton navigateur." }
        exit 0
    }
    Write-Host "Nouvelle version : arrêt de l'ancien serveur..."
    try {
        Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction Stop | ForEach-Object {
            $pr = Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue
            if ($pr -and $pr.ProcessName -like 'python*') { Stop-Process -Id $pr.Id -Force }
        }
        Start-Sleep -Seconds 1
    } catch { Write-Host "Ferme la fenêtre de l'ancien serveur puis relance Dofus Stuff." }
}

if ($sha -and ($sha -ne $have -or -not (Test-Path (Join-Path $App 'server.py')))) {
    Write-Host 'Téléchargement de la dernière version...'
    $zip = Join-Path $Root 'maj.zip'
    $tmp = Join-Path $Root 'maj'
    try {
        Invoke-WebRequest -UseBasicParsing -TimeoutSec 300 -OutFile $zip `
            "https://codeload.github.com/$Repo/zip/refs/heads/$Branch"
        if (Test-Path $tmp) { Remove-Item -Recurse -Force $tmp }
        Expand-Archive -Path $zip -DestinationPath $tmp -Force
        $new = Get-ChildItem $tmp -Directory | Select-Object -First 1
        # garder les stuffs enregistrés sur le PC
        $keep = Join-Path $App 'data\stuffs.json'
        if (Test-Path $keep) { Copy-Item $keep (Join-Path $new.FullName 'data\stuffs.json') -Force }
        if (Test-Path $App) { Remove-Item -Recurse -Force $App }
        Move-Item $new.FullName $App
        Set-Content -Path $VerFile -Value $sha -Encoding ASCII
        # le lanceur se met à jour lui-même (pris en compte au prochain lancement)
        $me = Join-Path $App 'tools\app\DofusStuff.ps1'
        if (Test-Path $me) { Copy-Item $me (Join-Path $Root 'DofusStuff.ps1') -Force }
        Write-Host 'Site à jour.'
    } catch {
        Write-Host "La mise à jour a échoué ($($_.Exception.Message)) : on garde la version installée."
    } finally {
        if (Test-Path $zip) { Remove-Item -Force $zip }
        if (Test-Path $tmp) { Remove-Item -Recurse -Force $tmp }
    }
}
if (-not (Test-Path (Join-Path $App 'server.py'))) {
    Stop-WithMessage 'Le site n''est pas encore installé et GitHub ne répond pas. Vérifie la connexion Internet puis relance.'
}

# 3. Python (installé automatiquement la première fois si besoin).
# Windows PowerShell 5.1 transforme la sortie d'erreur des programmes en erreur fatale avec 'Stop' :
# à partir d'ici, on vérifie les codes de retour nous-mêmes.
$ErrorActionPreference = 'Continue'
function Find-Python {
    $cands = @()
    foreach ($c in 'py', 'python') {
        $cmd = Get-Command $c -ErrorAction SilentlyContinue
        if ($cmd -and $cmd.Source -notlike '*WindowsApps*') { $cands += $cmd.Source }
    }
    $cands += Get-ChildItem "$env:LOCALAPPDATA\Programs\Python\Python3*\python.exe" -ErrorAction SilentlyContinue |
        Sort-Object FullName -Descending | ForEach-Object FullName
    foreach ($p in $cands) {
        try {
            & $p -c "import sys; sys.exit(0 if sys.version_info >= (3, 9) else 1)"
            if ($LASTEXITCODE -eq 0) { return $p }
        } catch {}
    }
    return $null
}
$py = Find-Python
if (-not $py) {
    Write-Host 'Installation de Python (une seule fois, quelques minutes)...'
    $winget = Get-Command winget -ErrorAction SilentlyContinue
    if ($winget) {
        & winget install -e --id Python.Python.3.12 --scope user --silent --accept-package-agreements --accept-source-agreements
        $py = Find-Python
    }
    if (-not $py) {
        Start-Process 'https://www.python.org/downloads/'
        Stop-WithMessage 'Installe Python depuis la page qui vient de s''ouvrir (coche « Add python.exe to PATH »), puis relance Dofus Stuff.'
    }
}

# 4. Bibliothèques (OR-Tools pour le calcul exact), une seule fois.
& $py -c "import importlib.util as u, sys; sys.exit(0 if u.find_spec('ortools') else 1)"
if ($LASTEXITCODE -ne 0) {
    Write-Host 'Installation des bibliothèques du calcul exact (une seule fois)...'
    & $py -m pip install --disable-pip-version-check -r (Join-Path $App 'requirements.txt')
    if ($LASTEXITCODE -ne 0) { Write-Host 'Installation incomplète : le site marchera avec l''optimiseur rapide.' -ForegroundColor Yellow }
}

# 5. Lancement : le navigateur s'ouvre tout seul. Fermer cette fenêtre arrête le site.
Write-Host ''
Write-Host 'Le site va s''ouvrir dans le navigateur. Laisse cette fenêtre ouverte (tu peux la réduire) :' -ForegroundColor Green
Write-Host 'la fermer arrête le site.' -ForegroundColor Green
Set-Location $App
$env:PORT = "$Port"
$env:PYTHONIOENCODING = 'utf-8'
& $py server.py
Stop-WithMessage 'Le site s''est arrêté.'
