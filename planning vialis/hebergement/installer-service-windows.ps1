<#
.SYNOPSIS
    PlanTech - installation en service sur un serveur Windows (tache planifiee lancee au demarrage).

.DESCRIPTION
    A lancer dans PowerShell ouvert EN ADMINISTRATEUR, depuis le dossier de l'application :

        powershell -ExecutionPolicy Bypass -File .\hebergement\installer-service-windows.ps1

    Ce que fait le script :
      - copie uniquement les fichiers de l'application dans C:\Program Files\PlanTech
        (modifiable par les seuls administrateurs, lisible par le compte du service) ;
      - cree le dossier des donnees C:\ProgramData\PlanTech, accessible seulement au compte du service,
        a SYSTEM et aux administrateurs ;
      - cree la tache planifiee "PlanTech" : lancee au demarrage de Windows, sans session ouverte ni fenetre,
        sous le compte SERVICE LOCAL (compte integre de Windows, sans mot de passe, aux droits reduits),
        et relancee automatiquement dans les 5 minutes si le serveur s'arrete ;
      - en option (-OuvrirPareFeu), ouvre le port dans le pare-feu Windows.

    Les reglages choisis (port, noms, Python) sont gardes dans C:\Program Files\PlanTech\reglages-service.json :
    pour une mise a jour, il suffit de relancer le script, sans parametre, depuis la nouvelle version.
    Les donnees ne sont jamais supprimees, meme avec -Desinstaller.

.PARAMETER Port
    Port d'ecoute (8080 par defaut). Un seul port : https, et l'adresse en http:// y est redirigee vers https://.

.PARAMETER Certificat
    Certificat HTTPS fourni par le service informatique, au format PEM (texte "-----BEGIN CERTIFICATE-----"),
    avec les certificats intermediaires a la suite. Il est copie dans C:\ProgramData\PlanTech\certificat.

.PARAMETER Cle
    Cle privee de ce certificat, au format PEM, NON protegee par un mot de passe (elle est protegee par les
    droits du dossier des donnees). Copiee a cote du certificat.

.PARAMETER NomsDns
    Sans certificat fourni : noms DNS a inclure dans le certificat fabrique sur place, separes par des virgules
    (le nom de la machine et ses adresses IP y sont deja).

.PARAMETER Hsts
    Demander aux navigateurs de toujours utiliser https pour ce nom (seulement avec un certificat reconnu).

.PARAMETER Python
    Chemin de python.exe (3.9 ou plus recent, installe "pour tous les utilisateurs"). Detecte sinon.

.PARAMETER Importer
    Dossier "data" d'une installation existante : sa base (db.json) et ses sauvegardes sont reprises.
    Refuse si le dossier des donnees contient deja une base.

.PARAMETER OuvrirPareFeu
    Ajouter une regle entrante "PlanTech (TCP <port>)" dans le pare-feu Windows (profils Domaine et Prive).

.PARAMETER Dossier
    Dossier du code (C:\Program Files\PlanTech par defaut).

.PARAMETER Donnees
    Dossier des donnees (C:\ProgramData\PlanTech par defaut).

.PARAMETER Desinstaller
    Retirer la tache, la regle de pare-feu et le code. Les donnees sont gardees.

.EXAMPLE
    .\installer-service-windows.ps1 -OuvrirPareFeu
    Installation avec le certificat fabrique sur place, port 8080.

.EXAMPLE
    .\installer-service-windows.ps1 -Port 443 -Certificat D:\certs\plantech.pem -Cle D:\certs\plantech.key -Hsts -OuvrirPareFeu
    Installation avec le certificat du service informatique.

.EXAMPLE
    .\installer-service-windows.ps1 -Importer "D:\Ancien PlanTech\data"
    Installation en reprenant la base d'une installation existante.
#>
[CmdletBinding()]
param(
    [ValidateRange(1, 65535)][int]$Port = 8080,
    [string]$Certificat,
    [string]$Cle,
    [string]$NomsDns,
    [switch]$Hsts,
    [string]$Python,
    [string]$Importer,
    [switch]$OuvrirPareFeu,
    [string]$Dossier = (Join-Path $env:ProgramFiles 'PlanTech'),
    [string]$Donnees = (Join-Path $env:ProgramData 'PlanTech'),
    [switch]$Desinstaller
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2.0

$TaskName = 'PlanTech'
$AppFiles = @('server.py', 'certificats.py', 'index.html', 'mobile.html', 'manifest.webmanifest', 'sw.js', 'PlanTech.apk')
$AppDirs = @('js', 'css', 'assets', 'hebergement')
$Source = Split-Path -Parent $PSScriptRoot
$Dossier = $Dossier.TrimEnd('\')
$Donnees = $Donnees.TrimEnd('\')

function Info([string]$Text) { Write-Host "  $Text" }

# Lance un programme et renvoie son code de sortie et ses messages, sans que PowerShell
# ne prenne les messages d'erreur du programme pour une erreur du script.
function Invoke-Native([string]$Exe, [string[]]$Arguments) {
    $old = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        $out = & $Exe @Arguments 2>&1 | ForEach-Object { "$_" }
        $code = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $old
    }
    return [pscustomobject]@{ Code = $code; Output = @($out) }
}

# Version de Python ("3.12.4") si l'executable convient (3.9 ou plus, module ssl present), sinon $null.
function Get-PythonVersion([string]$Exe) {
    if (-not $Exe -or -not (Test-Path -LiteralPath $Exe -PathType Leaf)) { return $null }
    try {
        $r = Invoke-Native $Exe @('-c', "import sys, ssl; print('%d.%d.%d' % sys.version_info[:3])")
    } catch {
        return $null
    }
    if ($r.Code -ne 0 -or $r.Output.Count -eq 0) { return $null }
    $v = ($r.Output | Select-Object -Last 1).Trim()
    if ($v -notmatch '^\d+\.\d+\.\d+$') { return $null }
    if ([version]$v -lt [version]'3.9.0') { return $null }
    return $v
}

# Un Python installe pour un seul utilisateur (dans C:\Users\...) ou celui du Microsoft Store
# n'est pas utilisable par le compte du service.
function Test-PythonForService([string]$Exe) {
    return -not ($Exe -match '\\Users\\' -or $Exe -match '\\WindowsApps\\')
}

function Find-Python([string]$Saved) {
    $candidates = New-Object System.Collections.Generic.List[string]
    if ($Saved) { $candidates.Add($Saved) }
    $launcher = Get-Command py.exe -ErrorAction SilentlyContinue
    if ($launcher) {
        $r = Invoke-Native $launcher.Source @('-3', '-c', 'import sys; print(sys.executable)')
        if ($r.Code -eq 0 -and $r.Output.Count -gt 0) { $candidates.Add(($r.Output | Select-Object -Last 1).Trim()) }
    }
    Get-Command python.exe -All -ErrorAction SilentlyContinue | ForEach-Object { $candidates.Add($_.Source) }
    Get-ChildItem -LiteralPath $env:ProgramFiles -Directory -Filter 'Python3*' -ErrorAction SilentlyContinue |
        Sort-Object { if ($_.Name -match '^Python3(\d+)') { [int]$Matches[1] } else { 0 } } -Descending |
        ForEach-Object { $candidates.Add((Join-Path $_.FullName 'python.exe')) }

    $userOnly = $null
    foreach ($c in $candidates) {
        if (-not (Get-PythonVersion $c)) { continue }
        if (Test-PythonForService $c) { return $c }
        if (-not $userOnly) { $userOnly = $c }
    }
    if ($userOnly) {
        throw ("Python n'est installe que pour un utilisateur ($userOnly) : le service ne peut pas l'utiliser. " +
               "Installer Python 3.9 ou plus recent depuis python.org en cochant 'Install for all users' " +
               "(il va alors dans C:\Program Files), ou indiquer -Python.")
    }
    throw "Python 3.9 ou plus recent introuvable. L'installer depuis python.org ('Install for all users'), ou indiquer -Python."
}

function Stop-PlanTech {
    $task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    if ($task) {
        $task | Disable-ScheduledTask | Out-Null   # evite une relance pendant l'operation
        Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    }
    # Serveur encore en marche depuis ce dossier (par exemple lance a la main) : on l'arrete aussi
    $serverPy = Join-Path $Dossier 'server.py'
    Get-CimInstance Win32_Process -Filter "Name LIKE 'python%'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -and $_.CommandLine.IndexOf($serverPy, [StringComparison]::OrdinalIgnoreCase) -ge 0 } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    Start-Sleep -Seconds 1
}

function Test-Ping([string]$Py, [int]$ServerPort) {
    # Simple test de vie sur cette machine : le certificat n'est pas en cause ici.
    $code = @'
import ssl, sys, time, urllib.request
port = sys.argv[1]
ctx = ssl.create_default_context()
ctx.check_hostname = False
ctx.verify_mode = ssl.CERT_NONE
for _ in range(30):
    for scheme in ('https', 'http'):
        try:
            with urllib.request.urlopen(scheme + '://127.0.0.1:' + port + '/api/ping', timeout=3,
                                        context=ctx if scheme == 'https' else None) as r:
                print(r.read(200).decode('utf-8', 'replace'))
                sys.exit(0)
        except Exception:
            pass
    time.sleep(0.5)
sys.exit(1)
'@
    $file = Join-Path $env:TEMP ('plantech-test-' + [guid]::NewGuid().ToString('N') + '.py')
    Set-Content -LiteralPath $file -Value $code -Encoding ASCII
    try {
        $r = Invoke-Native $Py @('-I', $file, [string]$ServerPort)
    } finally {
        Remove-Item -LiteralPath $file -Force -ErrorAction SilentlyContinue
    }
    if ($r.Code -eq 0) { return ($r.Output | Select-Object -Last 1) }
    return $null
}

try {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    if (-not ([Security.Principal.WindowsPrincipal]$identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
        throw "a lancer dans PowerShell ouvert en administrateur (clic droit > Executer en tant qu'administrateur)."
    }
    # Nom du compte SERVICE LOCAL dans la langue de ce Windows (SID S-1-5-19)
    $LocalService = (New-Object Security.Principal.SecurityIdentifier 'S-1-5-19').Translate([Security.Principal.NTAccount]).Value

    # ------------------------------------------------------------ desinstallation
    if ($Desinstaller) {
        Write-Host 'Retrait du service PlanTech'
        Stop-PlanTech
        if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
            Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
        }
        Get-NetFirewallRule -DisplayName 'PlanTech (TCP *' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
        foreach ($d in @($Dossier, "$Dossier.nouveau", "$Dossier.ancien")) {
            if (Test-Path -LiteralPath $d) { Remove-Item -LiteralPath $d -Recurse -Force }
        }
        Info "Tache, regle de pare-feu et code ($Dossier) retires."
        Info "Donnees gardees : $Donnees"
        Info "Pour les effacer definitivement, apres les avoir mises en lieu sur : supprimer ce dossier."
        exit 0
    }

    # ------------------------------------------------------------ verifications (rien n'est modifie ici)
    Write-Host 'Installation de PlanTech en service Windows'
    foreach ($f in $AppFiles) {
        if (-not (Test-Path -LiteralPath (Join-Path $Source $f) -PathType Leaf)) { throw "fichier manquant dans $Source : $f" }
    }
    foreach ($d in $AppDirs) {
        if (-not (Test-Path -LiteralPath (Join-Path $Source $d) -PathType Container)) { throw "dossier manquant dans $Source : $d" }
    }

    # Reglages d'une installation precedente : repris pour tout parametre non indique.
    # Ils sont dans le dossier du code, modifiable par les seuls administrateurs (pas par le compte du service).
    $settingsFile = Join-Path $Dossier 'reglages-service.json'
    $saved = $null
    if (Test-Path -LiteralPath $settingsFile) { $saved = Get-Content -LiteralPath $settingsFile -Raw | ConvertFrom-Json }
    if ($saved) {
        if (-not $PSBoundParameters.ContainsKey('Port') -and $saved.Port) { $Port = [int]$saved.Port }
        if (-not $PSBoundParameters.ContainsKey('NomsDns') -and $saved.NomsDns) { $NomsDns = [string]$saved.NomsDns }
        if (-not $PSBoundParameters.ContainsKey('Hsts') -and $saved.Hsts) { $Hsts = [switch]$true }
    }

    if ($Python) {
        $version = Get-PythonVersion $Python
        if (-not $version) { throw "$Python : il faut Python 3.9 ou plus recent, avec le module ssl." }
        if (-not (Test-PythonForService $Python)) { throw "$Python est installe pour un seul utilisateur : le service ne peut pas l'utiliser." }
        $Py = (Resolve-Path -LiteralPath $Python).ProviderPath
    } else {
        $Py = Find-Python $(if ($saved -and $saved.Python) { [string]$saved.Python } else { '' })
        $version = Get-PythonVersion $Py
    }
    Info "Python : $Py ($version)"

    if ($Certificat -or $Cle) {
        if (-not ($Certificat -and $Cle)) { throw '-Certificat et -Cle vont ensemble (certificat et cle privee, fichiers PEM).' }
        foreach ($f in @($Certificat, $Cle)) {
            if (-not (Test-Path -LiteralPath $f -PathType Leaf)) { throw "fichier introuvable : $f" }
            if ((Get-Content -LiteralPath $f -Raw) -notmatch '-----BEGIN ') {
                throw "$f n'est pas au format PEM (texte commencant par -----BEGIN). Voir FICHE-TECHNIQUE.md pour convertir un fichier .pfx."
            }
        }
        $check = "import ssl, sys; c = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); c.load_cert_chain(sys.argv[1], sys.argv[2], password=lambda: b'')"
        if ((Invoke-Native $Py @('-c', $check, $Certificat, $Cle)).Code -ne 0) {
            throw 'certificat et cle refuses : ils ne vont pas ensemble, ou la cle est protegee par un mot de passe.'
        }
    }

    if ($Importer) {
        $importDb = Join-Path $Importer 'db.json'
        if (-not (Test-Path -LiteralPath $importDb -PathType Leaf)) { throw "pas de fichier db.json dans $Importer" }
        if (Test-Path -LiteralPath (Join-Path $Donnees 'db.json')) { throw "$Donnees contient deja une base : import refuse, pour ne rien ecraser." }
        if ((Invoke-Native $Py @('-c', "import json, sys; json.load(open(sys.argv[1], encoding='utf-8'))", $importDb)).Code -ne 0) {
            throw "$importDb n'est pas lisible."
        }
    }

    # ------------------------------------------------------------ arret de l'ancienne version
    Stop-PlanTech

    # ------------------------------------------------------------ donnees
    New-Item -ItemType Directory -Force -Path $Donnees | Out-Null
    # Droits : SYSTEM et Administrateurs (controle total), SERVICE LOCAL (modification). Personne d'autre.
    # Les comptes sont designes par leur SID, pour fonctionner quelle que soit la langue de Windows.
    $r = Invoke-Native 'icacls.exe' @($Donnees, '/inheritance:r', '/grant:r', '*S-1-5-18:(OI)(CI)F', '*S-1-5-32-544:(OI)(CI)F', '*S-1-5-19:(OI)(CI)M')
    if ($r.Code -ne 0) { throw ("droits du dossier des donnees impossibles a poser : " + ($r.Output -join ' ')) }
    if ($Importer) {
        Copy-Item -LiteralPath $importDb -Destination $Donnees
        $importBackups = Join-Path $Importer 'backups'
        if (Test-Path -LiteralPath $importBackups -PathType Container) {
            Copy-Item -LiteralPath $importBackups -Destination $Donnees -Recurse -Force
        }
        Info "Base reprise de $Importer (avec ses sauvegardes). Les utilisateurs devront se reconnecter une fois."
    }
    Info "Donnees : $Donnees"

    $certDir = Join-Path $Donnees 'certificat'
    $certFile = Join-Path $certDir 'certificat.pem'
    $keyFile = Join-Path $certDir 'cle.pem'
    if ($Certificat) {
        New-Item -ItemType Directory -Force -Path $certDir | Out-Null
        Copy-Item -LiteralPath $Certificat -Destination $certFile -Force
        Copy-Item -LiteralPath $Cle -Destination $keyFile -Force
        Info "Certificat copie dans $certDir"
    }
    $useCert = (Test-Path -LiteralPath $certFile) -and (Test-Path -LiteralPath $keyFile)

    # ------------------------------------------------------------ code de l'application
    $new = "$Dossier.nouveau"
    $old = "$Dossier.ancien"
    foreach ($d in @($new, $old)) {
        if (Test-Path -LiteralPath $d) { Remove-Item -LiteralPath $d -Recurse -Force }
    }
    New-Item -ItemType Directory -Path $new | Out-Null
    foreach ($f in $AppFiles) { Copy-Item -LiteralPath (Join-Path $Source $f) -Destination $new }
    foreach ($d in $AppDirs) { Copy-Item -LiteralPath (Join-Path $Source $d) -Destination $new -Recurse }
    Get-ChildItem -LiteralPath $new -Recurse -Directory -Filter '__pycache__' | Remove-Item -Recurse -Force
    if (Test-Path -LiteralPath $Dossier) { Rename-Item -LiteralPath $Dossier -NewName (Split-Path -Leaf $old) }
    Rename-Item -LiteralPath $new -NewName (Split-Path -Leaf $Dossier)
    if (Test-Path -LiteralPath $old) { Remove-Item -LiteralPath $old -Recurse -Force }
    # Droits : SYSTEM et Administrateurs (controle total), SERVICE LOCAL et Utilisateurs (lecture seule)
    $r = Invoke-Native 'icacls.exe' @($Dossier, '/inheritance:r', '/grant:r', '*S-1-5-18:(OI)(CI)F', '*S-1-5-32-544:(OI)(CI)F', '*S-1-5-19:(OI)(CI)RX', '*S-1-5-32-545:(OI)(CI)RX')
    if ($r.Code -ne 0) { throw ("droits du dossier du code impossibles a poser : " + ($r.Output -join ' ')) }
    Info "Code installe : $Dossier"

    # ------------------------------------------------------------ tache planifiee
    $journal = Join-Path $Donnees 'journal.txt'
    $arguments = @('-B', '-u', ('"' + (Join-Path $Dossier 'server.py') + '"'), '--no-browser', '--port', [string]$Port,
                   '--data', ('"' + $Donnees + '"'), '--journal', ('"' + $journal + '"'))
    if ($useCert) { $arguments += @('--cert', ('"' + $certFile + '"'), '--key', ('"' + $keyFile + '"')) }
    elseif ($NomsDns) { $arguments += @('--hosts', ('"' + ($NomsDns -replace '\s', '') + '"')) }
    if ($Hsts) { $arguments += '--hsts' }

    $action = New-ScheduledTaskAction -Execute $Py -Argument ($arguments -join ' ') -WorkingDirectory $Dossier
    $atStartup = New-ScheduledTaskTrigger -AtStartup
    # Filet de securite : toutes les 5 minutes, relance le serveur s'il s'est arrete (sans effet s'il tourne)
    $watch = New-ScheduledTaskTrigger -Daily -At '00:00'
    $watch.Repetition = (New-ScheduledTaskTrigger -Once -At '00:00' -RepetitionInterval (New-TimeSpan -Minutes 5) -RepetitionDuration (New-TimeSpan -Days 1)).Repetition
    $settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew `
        -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -DontStopOnIdleEnd `
        -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -Priority 4
    $principal = New-ScheduledTaskPrincipal -UserId $LocalService -LogonType ServiceAccount -RunLevel Limited
    Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger @($atStartup, $watch) -Settings $settings `
        -Principal $principal -Description 'PlanTech - planning des techniciens (serveur web). Voir hebergement\FICHE-TECHNIQUE.md.' `
        -Force | Out-Null
    Info "Tache planifiee installee : $TaskName (compte $LocalService, demarrage automatique)"

    if ($OuvrirPareFeu) {
        Get-NetFirewallRule -DisplayName 'PlanTech (TCP *' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
        New-NetFirewallRule -DisplayName "PlanTech (TCP $Port)" -Direction Inbound -Protocol TCP -LocalPort $Port `
            -Action Allow -Profile Domain, Private | Out-Null
        Info "Pare-feu : port TCP $Port ouvert en entree (profils Domaine et Prive)"
    }

    $settingsOut = [ordered]@{ Port = $Port; NomsDns = [string]$NomsDns; Hsts = [bool]$Hsts; Python = $Py }
    $settingsOut | ConvertTo-Json | Set-Content -LiteralPath $settingsFile -Encoding UTF8

    # ------------------------------------------------------------ demarrage et controle
    Start-ScheduledTask -TaskName $TaskName
    $pong = Test-Ping $Py $Port
    if (-not $pong) {
        if (Test-Path -LiteralPath $journal) {
            Write-Host ''
            Get-Content -LiteralPath $journal -Tail 25 -Encoding UTF8 | ForEach-Object { Write-Host "  | $_" }
        }
        throw "le serveur ne repond pas sur le port $Port (dernieres lignes du journal ci-dessus : $journal)."
    }
    Info "Test de vie /api/ping : $pong"

    Write-Host ''
    Write-Host 'PlanTech est installe et demarre.'
    Info "Adresse      : https://$($env:COMPUTERNAME.ToLower()):$Port"
    Info "Donnees      : $Donnees   (a inclure dans la sauvegarde du serveur)"
    Info "Journal      : $journal"
    Info "Tache        : Planificateur de taches > $TaskName"
    if (-not $OuvrirPareFeu) {
        Info "Pare-feu     : ouvrir le port TCP $Port en entree (ou relancer avec -OuvrirPareFeu)"
    }
    $pwFile = Join-Path $Donnees 'mots-de-passe-initiaux.txt'
    if (Test-Path -LiteralPath $pwFile) {
        Info "Comptes      : mots de passe provisoires dans $pwFile"
        Info "               (a distribuer, puis supprimer ce fichier ; chacun choisit le sien a la premiere connexion)"
    }
    if (-not $useCert) {
        Info 'Certificat   : fabrique sur place. Mieux : celui du service informatique (-Certificat et -Cle).'
        Info "               Sinon, installer $(Join-Path $Donnees 'tls\PlanTech-certificat.crt') sur chaque appareil."
    }
    exit 0
} catch {
    Write-Host ''
    Write-Host ("ERREUR : " + $_.Exception.Message) -ForegroundColor Red
    # Si une version precedente etait installee et a ete arretee, on la relance
    try {
        $t = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
        if ($t -and -not $Desinstaller -and $t.State -eq 'Disabled') {
            $t | Enable-ScheduledTask | Out-Null
            Start-ScheduledTask -TaskName $TaskName
            Write-Host '  La tache PlanTech deja installee a ete reactivee.'
        }
    } catch {
        Write-Host '  La tache PlanTech deja installee est peut-etre desactivee : Planificateur de taches > PlanTech > Activer.'
    }
    exit 1
}
