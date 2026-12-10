@echo off
title PlanTech - installer le certificat HTTPS
cd /d "%~dp0"
echo.
echo   PlanTech - installation du certificat HTTPS sur ce poste (une seule fois)
echo   -------------------------------------------------------------------------
echo   Sans ce certificat, le navigateur affiche "connexion non securisee".
echo.
set "CRT=data\tls\PlanTech-certificat.crt"
if exist "%CRT%" goto verifier
echo   Ce poste n'est pas le serveur : le certificat va etre telecharge.
set /p "SRV=  Adresse du serveur (exemple 192.168.1.25:8080) : "
if "%SRV%"=="" goto fin
set "CRT=%TEMP%\PlanTech-certificat.crt"
curl -s -f -o "%CRT%" "http://%SRV%/certificat"
if errorlevel 1 (
  echo.
  echo   Telechargement impossible. Verifiez l'adresse et que le serveur tourne.
  goto fin
)
:verifier
echo.
echo   Empreinte du certificat (a comparer avec celle affichee par le serveur) :
powershell -NoProfile -Command "$c = New-Object System.Security.Cryptography.X509Certificates.X509Certificate2 '%CRT%'; '  ' + ([BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($c.RawData)) -replace '-',':'); '  ' + $c.Subject"
echo.
set /p "OK=  Les deux empreintes sont identiques ? (O/N) : "
if /i not "%OK%"=="O" goto fin
certutil -user -addstore Root "%CRT%"
if errorlevel 1 (
  echo.
  echo   Installation annulee ou refusee.
  goto fin
)
echo.
echo   Certificat installe pour votre session Windows (Edge et Chrome).
echo   Fermez puis rouvrez le navigateur. Firefox : parametres, Vie privee
echo   et securite, Certificats, cocher "Utiliser les certificats du systeme".
:fin
echo.
pause
