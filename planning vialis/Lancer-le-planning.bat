@echo off
title PlanTech - planning des techniciens
cd /d "%~dp0"
echo.
echo   PlanTech - demarrage du serveur de planning...
echo.
where py >nul 2>nul
if %errorlevel%==0 (
  py -3 server.py %*
  goto fin
)
where python >nul 2>nul
if %errorlevel%==0 (
  python server.py %*
  goto fin
)
echo   Python 3 n'est pas installe sur ce poste.
echo.
echo   - Pour partager le planning : installez Python 3 depuis python.org
echo     (cocher "Add python.exe to PATH"), puis relancez ce fichier.
echo   - Pour un simple essai sans partage : ouvrez index.html.
echo.
:fin
pause
