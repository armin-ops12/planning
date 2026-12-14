#!/usr/bin/env bash
# PlanTech - installation en service sur un serveur Linux (systemd)
#
# À lancer en root, depuis le dossier de l'application :
#   sudo bash hebergement/installer-service-linux.sh                  installer, ou mettre à jour le code
#   sudo bash hebergement/installer-service-linux.sh --importer DOSSIER
#                                       reprendre la base d'une installation existante (son dossier data)
#   sudo bash hebergement/installer-service-linux.sh --python /usr/bin/python3.11
#                                       choisir l'interpréteur Python (3.9 ou plus récent)
#   sudo bash hebergement/installer-service-linux.sh --desinstaller   retirer le service (les données sont gardées)
#
# Ce que fait le script :
#   - crée le compte système « plantech » (sans mot de passe ni connexion possible) ;
#   - copie uniquement les fichiers de l'application dans /opt/plantech (propriété de root, lecture seule pour le service) ;
#   - crée le dossier des données /var/lib/plantech (accessible au seul compte plantech) ;
#   - crée /etc/plantech/plantech.conf s'il n'existe pas (jamais écrasé ensuite) ;
#   - installe et démarre le service systemd « plantech », lancé automatiquement au démarrage du serveur.
# Ce qu'il ne fait pas : il ne modifie pas le pare-feu et ne supprime jamais les données.
# Relancé plus tard avec une nouvelle version de l'application, il met à jour le code et redémarre le service.
set -euo pipefail

APP_DIR=/opt/plantech
DATA_DIR=/var/lib/plantech
CONF_DIR=/etc/plantech
CONF="$CONF_DIR/plantech.conf"
UNIT=/etc/systemd/system/plantech.service
SVC_USER=plantech
APP_FILES=(server.py certificats.py index.html mobile.html manifest.webmanifest sw.js PlanTech.apk)
APP_DIRS=(js css assets hebergement)

HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
SRC=$(dirname "$HERE")

die() { echo "ERREUR : $*" >&2; exit 1; }
info() { echo "  $*"; }
aide() { sed -n '2,/^set -euo/p' "${BASH_SOURCE[0]}" | sed '$d' | sed 's/^# \{0,1\}//'; }

PY=""
IMPORT=""
ACTION=installer
while [ $# -gt 0 ]; do
  case "$1" in
    --python) [ $# -ge 2 ] || die "--python attend le chemin de l'interpréteur"; PY=$2; shift 2 ;;
    --importer) [ $# -ge 2 ] || die "--importer attend un dossier"; IMPORT=$2; shift 2 ;;
    --desinstaller) ACTION=desinstaller; shift ;;
    -h | --aide | --help) aide; exit 0 ;;
    *) die "option inconnue : $1 (voir --aide)" ;;
  esac
done

[ "$(id -u)" -eq 0 ] || die "à lancer en root (sudo bash $0)"
if ! command -v systemctl >/dev/null || [ ! -d /run/systemd/system ]; then
  die "systemd n'est pas actif sur cette machine : ce script ne s'applique pas"
fi

# ---------------------------------------------------------------- désinstallation
if [ "$ACTION" = desinstaller ]; then
  echo "Retrait du service PlanTech"
  systemctl disable --now plantech.service 2>/dev/null || true
  rm -f "$UNIT"
  systemctl daemon-reload
  rm -rf "$APP_DIR" "$APP_DIR.nouveau" "$APP_DIR.ancien"
  info "Service retiré et code supprimé ($APP_DIR)."
  info "Gardés : les données ($DATA_DIR), les réglages ($CONF_DIR) et le compte $SVC_USER."
  info "Pour tout effacer définitivement, après avoir mis les données en lieu sûr :"
  info "  rm -rf $DATA_DIR $CONF_DIR && userdel $SVC_USER"
  exit 0
fi

# ---------------------------------------------------------------- vérifications
echo "Installation de PlanTech en service"
for f in "${APP_FILES[@]}"; do [ -f "$SRC/$f" ] || die "fichier manquant dans $SRC : $f"; done
for d in "${APP_DIRS[@]}"; do [ -d "$SRC/$d" ] || die "dossier manquant dans $SRC : $d"; done
[ -f "$SRC/js/seed.js" ] || die "fichier manquant dans $SRC : js/seed.js"

PY_OK='import sys, ssl, json, hashlib; sys.exit(0 if sys.version_info >= (3, 9) else 1)'
if [ -z "$PY" ]; then
  for c in python3 python3.14 python3.13 python3.12 python3.11 python3.10 python3.9; do
    p=$(command -v "$c" 2>/dev/null) || continue
    if "$p" -c "$PY_OK" 2>/dev/null; then PY=$p; break; fi
  done
  [ -n "$PY" ] || die "Python 3.9 ou plus récent introuvable : installer le paquet python3 (ou python3.11...), ou indiquer --python CHEMIN"
else
  case "$PY" in /*) ;; *) die "--python attend un chemin absolu (par exemple /usr/bin/python3.11)" ;; esac
  [ -x "$PY" ] || die "$PY n'est pas exécutable"
  "$PY" -c "$PY_OK" 2>/dev/null || die "$PY : il faut Python 3.9 ou plus récent, avec le module ssl"
fi
[[ "$PY" =~ ^/[A-Za-z0-9._/+-]+$ ]] || die "chemin de Python inattendu : $PY"
info "Python : $PY ($("$PY" -c 'import sys; print("%d.%d.%d" % sys.version_info[:3])'))"

if [ -n "$IMPORT" ]; then
  [ -f "$IMPORT/db.json" ] || die "pas de fichier db.json dans $IMPORT"
  [ ! -e "$DATA_DIR/db.json" ] || die "$DATA_DIR contient déjà une base : import refusé, pour ne rien écraser"
  "$PY" -c 'import json, sys; json.load(open(sys.argv[1], encoding="utf-8"))' "$IMPORT/db.json" ||
    die "$IMPORT/db.json n'est pas lisible"
fi

# ---------------------------------------------------------------- compte système
if ! getent passwd "$SVC_USER" >/dev/null; then
  NOLOGIN=$(command -v nologin 2>/dev/null || echo /usr/sbin/nologin)
  if getent group "$SVC_USER" >/dev/null; then GRP=(-g "$SVC_USER"); else GRP=(--user-group); fi
  useradd --system "${GRP[@]}" --home-dir "$DATA_DIR" --no-create-home --shell "$NOLOGIN" --comment "PlanTech" "$SVC_USER"
  info "Compte système créé : $SVC_USER"
else
  info "Compte système : $SVC_USER (existant)"
fi
SVC_GROUP=$(id -gn "$SVC_USER")

# ---------------------------------------------------------------- données
install -d -m 700 -o "$SVC_USER" -g "$SVC_GROUP" "$DATA_DIR"
if [ -n "$IMPORT" ]; then
  cp -p "$IMPORT/db.json" "$DATA_DIR/db.json"
  if [ -d "$IMPORT/backups" ]; then cp -rp "$IMPORT/backups" "$DATA_DIR/"; fi
  info "Base reprise de $IMPORT (avec ses sauvegardes). Les utilisateurs devront se reconnecter une fois."
fi
chown -R "$SVC_USER:$SVC_GROUP" "$DATA_DIR"
chmod -R go-rwx "$DATA_DIR"
info "Données : $DATA_DIR"

# ---------------------------------------------------------------- réglages
install -d -m 755 "$CONF_DIR"
if [ ! -e "$CONF" ]; then
  install -m 640 -o root -g "$SVC_GROUP" "$HERE/plantech.conf" "$CONF"
  info "Réglages créés : $CONF"
else
  info "Réglages conservés : $CONF"
fi

# ---------------------------------------------------------------- code de l'application
NEW="$APP_DIR.nouveau"
OLD="$APP_DIR.ancien"
rm -rf "$NEW" "$OLD"
install -d -m 755 "$NEW"
for f in "${APP_FILES[@]}"; do cp "$SRC/$f" "$NEW/$f"; done
for d in "${APP_DIRS[@]}"; do cp -r "$SRC/$d" "$NEW/$d"; done
find "$NEW" -name __pycache__ -prune -exec rm -rf {} +
chown -R root:root "$NEW"
find "$NEW" -type d -exec chmod 755 {} +
find "$NEW" -type f -exec chmod 644 {} +
if [ -d "$APP_DIR" ]; then mv "$APP_DIR" "$OLD"; fi
mv "$NEW" "$APP_DIR"
rm -rf "$OLD"
info "Code installé : $APP_DIR"

# ---------------------------------------------------------------- service
sed "s|^ExecStart=/usr/bin/python3 |ExecStart=$PY |" "$HERE/plantech.service" >"$UNIT.tmp"
grep -q "^ExecStart=$PY " "$UNIT.tmp" || die "modèle de service inattendu ($HERE/plantech.service)"
install -m 644 "$UNIT.tmp" "$UNIT"
rm -f "$UNIT.tmp"
systemctl daemon-reload
systemctl enable plantech.service >/dev/null 2>&1 || die "activation du démarrage automatique impossible"
systemctl restart plantech.service
info "Service installé : $UNIT (démarrage automatique activé)"

# ---------------------------------------------------------------- contrôle
sleep 2
if ! systemctl is-active --quiet plantech.service; then
  journalctl -u plantech.service -n 30 --no-pager || true
  die "le service n'a pas démarré (messages ci-dessus)"
fi
OPTS=$(grep '^PLANTECH_OPTIONS=' "$CONF" | tail -n 1 || true)
PORT=$(printf '%s\n' "$OPTS" | sed -n 's/.*--port[= ]\([0-9]\{1,5\}\).*/\1/p')
PORT=${PORT:-8080}
if ! "$PY" - "$PORT" <<'PYEOF'; then
import ssl, sys, time, urllib.request
port = sys.argv[1]
ctx = ssl.create_default_context()
ctx.check_hostname = False
ctx.verify_mode = ssl.CERT_NONE  # simple test de vie sur cette machine, le certificat n'est pas en cause ici
for _ in range(20):
    for scheme in ("https", "http"):
        try:
            with urllib.request.urlopen(f"{scheme}://127.0.0.1:{port}/api/ping", timeout=3,
                                        context=ctx if scheme == "https" else None) as r:
                print("  Test de vie /api/ping : " + r.read(200).decode("utf-8", "replace"))
                sys.exit(0)
        except Exception:
            pass
    time.sleep(0.5)
sys.exit(1)
PYEOF
  info "! /api/ping ne répond pas sur 127.0.0.1:$PORT (normal si --host vise une autre adresse). Voir : journalctl -u plantech"
fi

echo
echo "PlanTech est installé et démarré."
info "Adresse      : https://<nom-du-serveur>:$PORT"
info "Réglages     : $CONF   (ensuite : systemctl restart plantech)"
info "Données      : $DATA_DIR   (à inclure dans la sauvegarde du serveur)"
info "Messages     : journalctl -u plantech"
info "Pare-feu     : ouvrir le port TCP $PORT en entrée, par exemple :"
info "                 firewall-cmd --permanent --add-port=$PORT/tcp && firewall-cmd --reload   (RHEL, Rocky, Alma)"
info "                 ufw allow $PORT/tcp                                                      (Ubuntu, Debian)"
if [ -f "$DATA_DIR/mots-de-passe-initiaux.txt" ]; then
  info "Comptes      : mots de passe provisoires dans $DATA_DIR/mots-de-passe-initiaux.txt"
  info "               (à distribuer, puis supprimer ce fichier ; chacun choisit le sien à la première connexion)"
fi
case "$OPTS" in
  *--cert* | *--http*) ;;
  *)
    info "Certificat   : fabriqué sur place. Mieux : celui du service informatique (--cert et --key dans $CONF)."
    if [ -f "$DATA_DIR/tls/PlanTech-certificat.crt" ]; then
      info "               Sinon, installer $DATA_DIR/tls/PlanTech-certificat.crt sur chaque appareil."
    fi
    ;;
esac
