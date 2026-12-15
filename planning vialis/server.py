#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
PlanTech — serveur de planning partagé
=======================================
Python 3.9+ uniquement, AUCUNE dépendance à installer.

    python server.py                 -> https://localhost:8080 (certificat fabriqué sur place)
    python server.py --cert c.pem --key k.pem   -> https avec le certificat du service informatique
    python server.py --http          -> sans chiffrement (déconseillé)
    python server.py --port 9000     -> autre port
    python server.py --no-browser    -> ne pas ouvrir le navigateur

Les données sont stockées dans ./data/db.json (sauvegarde automatique quotidienne
dans ./data/backups, 60 jours conservés). Les autres postes du réseau peuvent se
connecter via l'adresse affichée au démarrage (https://<ip-du-poste>:8080). Une ancienne adresse
en http:// est redirigée automatiquement vers https:// sur le même port.
"""
import argparse
import base64
import datetime as dt
import gzip
import hashlib
import hmac
import ipaddress
import json
import mimetypes
import os
import queue
import re
import secrets
import shutil
import signal
import socket
import ssl
import sys
import threading
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlparse

import certificats

VERSION = "1.0.0"
ROOT = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(ROOT, "data")
DB_PATH = os.path.join(DATA_DIR, "db.json")
BACKUP_DIR = os.path.join(DATA_DIR, "backups")
SECRET_PATH = os.path.join(DATA_DIR, "secret.key")
SEED_PATH = os.path.join(ROOT, "js", "seed.js")

TOKEN_DAYS = 30
MIN_PW = 8  # longueur minimale d'un mot de passe choisi
MAX_PW = 256
INITIAL_PW_PATH = os.path.join(DATA_DIR, "mots-de-passe-initiaux.txt")
MAX_BODY = 40 * 1024 * 1024
RESTORE_MAX = 256 * 1024 * 1024  # restauration d'une sauvegarde : des dizaines d'années de rendez-vous
SMALL_BODY = 64 * 1024     # connexion, mot de passe, comptes : rien ne justifie davantage
FAIL_WINDOW = 600          # échecs de connexion comptés sur 10 minutes…
FAIL_PER_ACCOUNT = 10      # … par poste et par compte visé
FAIL_PER_IP = 30           # … par poste, tous comptes confondus (essais d'identifiants en série)
MAX_CONN_PER_IP = 100      # connexions simultanées d'un même poste
LOG_CAP = 10000
LOG_SEND = 600
BACKUP_KEEP = 60           # copies quotidiennes gardées (deux mois) ; les archives mensuelles, elles, sont toutes gardées
PRE_RESTORE_KEEP = 20      # copies de la base prises juste avant une restauration
DAILY_REFRESH = 3600       # la copie du jour est remise à jour au plus une fois par heure
STATIC_EXT = {".html", ".css", ".js", ".svg", ".png", ".ico", ".jpg", ".webp", ".woff2", ".json", ".txt"}
# Seuls ces fichiers et dossiers sont servis : jamais data/, le code du serveur, .git…
PUBLIC_FILES = {"index.html"}
PUBLIC_DIRS = {"js", "css", "assets"}

COLLECTIONS = ("interventions", "decos", "blocks", "memos", "technicians", "extraSlots")
ROLE_COLS = {
    "admin": {"interventions", "decos", "blocks", "memos", "technicians", "extraSlots", "settings"},
    "planif": {"interventions", "decos", "blocks", "memos", "extraSlots"},
    "tech": set(),
}
ROLES = ("admin", "planif", "tech")

LOCK = threading.RLock()
STATE = {}
DIRTY = threading.Event()
SUBSCRIBERS = {}  # queue.Queue -> {"tok": jeton de la session, "user": compte public au moment de la connexion}
SECRET = b""
FAILED = {}  # « ip », « ip|compte » ou « mdp|id du compte » -> [instants des échecs récents]
FAIL_LOCK = threading.Lock()
CLOSE = "__fermer__"  # message interne : réveille un flux temps réel pour qu'il revérifie sa session
TLS = {}     # HTTPS : chemins du certificat, empreinte, mode (auto / fourni)
SAVE_ERROR = None  # dernière erreur d'écriture de la base (disque plein…), None si tout va bien
HSTS = False

# En-têtes de sécurité envoyés avec chaque réponse.
# CSP : seuls les fichiers du planning s'exécutent ; seule sortie autorisée : la météo (Open-Meteo).
CSP = ("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
       "font-src 'self' data:; connect-src 'self' https://api.open-meteo.com; "
       "object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'")
SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Content-Security-Policy": CSP,
}


def security_headers(handler, tls=True):
    for k, v in SECURITY_HEADERS.items():
        handler.send_header(k, v)
    if HSTS and TLS and tls:  # jamais sur une réponse en http:// : les navigateurs l'ignorent et c'est une erreur de configuration
        handler.send_header("Strict-Transport-Security", "max-age=31536000")


# ----------------------------------------------------------------- essais de connexion
def _recent(key, now):
    return [t for t in FAILED.get(key, []) if t > now - FAIL_WINDOW]


def too_many_failures(*limits):
    """limits : couples (clé, maximum). Vrai si l'un des compteurs est atteint."""
    now = time.time()
    with FAIL_LOCK:
        return any(len(_recent(k, now)) >= n for k, n in limits)


def note_failure(*keys):
    now = time.time()
    with FAIL_LOCK:
        for k in keys:
            FAILED[k] = _recent(k, now) + [now]
        if len(FAILED) > 20000:  # oublier les compteurs qui n'ont plus d'échec récent
            for k in [k for k, v in list(FAILED.items()) if not v or v[-1] < now - FAIL_WINDOW]:
                FAILED.pop(k, None)


def clear_failures(key):
    with FAIL_LOCK:
        FAILED.pop(key, None)


# ----------------------------------------------------------------- mots de passe et identifiants
COMMON_PW = {
    "password", "passw0rd", "motdepasse", "motdepass", "mdp", "azerty", "azertyuiop", "qwerty", "qwertyuiop", "qwertz",
    "abc123", "abcdef", "planning", "plantech", "bonjour", "soleil", "doudou", "chouchou", "loulou", "jetaime",
    "iloveyou", "football", "marseille", "admin", "administrateur", "administrator", "welcome", "bienvenue",
    "letmein", "secret", "changeme", "changezmoi", "test", "testtest", "utilisateur", "user", "root", "toor",
    "colmar", "alsace", "france", "entreprise", "société", "societe",
}
USERNAME_RE = re.compile(r"[\w.@\-]{1,40}")  # lettres (accents compris), chiffres, point, tiret, @ et _


def check_new_password(pw, username="", name=""):
    if not isinstance(pw, str):
        raise ValueError("Mot de passe invalide")
    if len(pw) < MIN_PW:
        raise ValueError(f"Le mot de passe doit contenir au moins {MIN_PW} caractères")
    if len(pw) > MAX_PW:
        raise ValueError(f"Mot de passe trop long ({MAX_PW} caractères au plus)")
    low = pw.lower()

    def variant(word):  # le mot lui-même, ou suivi seulement de chiffres et de signes (« password1 », « planning2026! »)
        return bool(word) and low.startswith(word) and re.fullmatch(r"[\d\W_]*", low[len(word):]) is not None

    personal = {str(username or "").strip().lower(), str(name or "").strip().lower()} - {""}
    if len(set(low)) <= 2 or (pw.isdigit() and len(pw) < 12) or any(variant(w) for w in COMMON_PW | personal):
        raise ValueError("Mot de passe trop facile à deviner : évitez les mots courants, les suites de chiffres "
                         "et votre identifiant (une courte phrase est idéale)")


def clean_username(v):
    if not isinstance(v, str):
        raise ValueError("Identifiant invalide")
    n = v.strip().lower()
    if not USERNAME_RE.fullmatch(n):
        raise ValueError("Identifiant invalide : lettres, chiffres, point, tiret, @ ou _ (40 caractères au plus, sans espace)")
    return n


def clean_name(v, default):
    if v is None:
        return default
    if not isinstance(v, str):
        raise ValueError("Nom invalide")
    v = v.strip()[:60]
    return v or default

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass


# ----------------------------------------------------------------- utilitaires
def now_iso():
    return dt.datetime.now().isoformat(timespec="seconds")


def load_seed():
    with open(SEED_PATH, encoding="utf-8") as f:
        txt = f.read()
    a = txt.index("/*SEED_START*/") + len("/*SEED_START*/")
    b = txt.index("/*SEED_END*/")
    return json.loads(txt[a:b])


INITIAL_PW = []  # (identifiant, nom, mot de passe provisoire) des comptes créés au premier lancement


def temp_password():
    """Mot de passe provisoire facile à dicter : 8 signes sans caractères ambigus (0/o, 1/l…), ex. « k7mp-3qxa »."""
    a = "abcdefghjkmnpqrstuvwxyz23456789"
    s = "".join(secrets.choice(a) for _ in range(8))
    return s[:4] + "-" + s[4:]


def write_initial_passwords():
    lines = ["PlanTech - mots de passe provisoires (premier lancement du serveur)",
             "Donnez à chacun le sien. Il devra le remplacer par son propre mot de passe à la première connexion.",
             "Supprimez ce fichier une fois les mots de passe distribués.", ""]
    lines += [f"{name:<12} identifiant : {user:<10} mot de passe : {pw}" for user, name, pw in INITIAL_PW]
    with open(INITIAL_PW_PATH, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
    private_file(INITIAL_PW_PATH)


def default_password_accounts():
    """Comptes qui n'ont jamais remplacé l'ancien mot de passe commun « planning »."""
    with LOCK:
        users = [dict(u) for u in STATE.get("users", []) if u.get("mustChange") and not u.get("disabled")]
    return [u.get("name") or u.get("username") for u in users if verify_pw("planning", u.get("pass"))]


def hash_pw(pw):
    salt = secrets.token_hex(16)
    it = 200_000
    h = hashlib.pbkdf2_hmac("sha256", pw.encode("utf-8"), salt.encode(), it).hex()
    return f"pbkdf2${it}${salt}${h}"


def verify_pw(pw, stored):
    if not isinstance(stored, str) or not isinstance(pw, str):
        return False
    parts = stored.split("$")
    try:
        if parts[0] == "pbkdf2":
            it, salt, h = int(parts[1]), parts[2], parts[3]
            calc = hashlib.pbkdf2_hmac("sha256", pw.encode("utf-8"), salt.encode(), it).hex()
            return hmac.compare_digest(calc, h)
        if parts[0] == "sha256":  # comptes créés en mode local puis importés
            salt, h = parts[1], parts[2]
            calc = hashlib.sha256((salt + pw).encode("utf-8")).hexdigest()
            return hmac.compare_digest(calc, h)
    except Exception:
        return False
    return False


DUMMY_HASH = hash_pw(secrets.token_hex(8))  # pour un identifiant inconnu : même temps de calcul qu'un vrai compte


def public_user(u):
    return {k: u.get(k) for k in ("id", "username", "name", "role", "techId", "color", "mustChange", "disabled")}


def find_user(uid=None, username=None):
    for u in STATE.get("users", []):
        if uid is not None and u.get("id") == uid:
            return u
        if username is not None and str(u.get("username", "")).lower() == str(username).lower():
            return u
    return None


# ----------------------------------------------------------------- persistance
def make_initial_state():
    seed = load_seed()
    st = {
        "version": 1,
        "rev": 0,
        "createdAt": now_iso(),
        "settings": seed["settings"],
        "technicians": seed["technicians"],
        "interventions": seed["interventions"],
        "decos": seed["decos"],
        "blocks": seed["blocks"],
        "memos": seed.get("memos", []),
        "extraSlots": seed.get("extraSlots", []),
        "users": [],
        "log": [],
    }
    INITIAL_PW.clear()
    for u in seed["users"]:
        u = dict(u)
        u.pop("password", None)
        pw = temp_password()  # mot de passe provisoire propre à chaque compte (jamais « planning » sur un serveur)
        INITIAL_PW.append((u.get("username"), u.get("name"), pw))
        u["pass"] = hash_pw(pw)
        u["mustChange"] = True
        u["tv"] = 0
        st["users"].append(u)
    st["log"].append({"id": "l_init", "t": now_iso(), "by": "Système", "uid": None, "kind": "system",
                      "text": "Création de la base de données du planning", "ref": None})
    return st


def migrate(st):
    """Complète une base existante avec les nouvelles clés (évolutions futures)."""
    seed = load_seed()
    for k in COLLECTIONS + ("users", "log"):
        if not isinstance(st.get(k), list):
            st[k] = []
    st.setdefault("version", 1)
    st.setdefault("rev", 0)
    s = st.setdefault("settings", {})
    for k, v in seed["settings"].items():
        if k not in s:
            s[k] = v
    migrate_settings(s, seed["settings"])
    for u in st["users"]:
        u.setdefault("tv", 0)
    return st


OLD_DECO_SHORT = {"DECO": ("DÉCO", "DE"), "AVISE": ("AVISÉ", "AV"), "FILTRE_M": ("FILT −", "F−"),
                  "FILTRE_P": ("FILT +", "F+"), "IMPAYE": ("IMPAYÉ", "IM"), "RECO": ("RECO", "RE")}


def migrate_settings(s, seed_settings):
    """Évolution v2 (une seule fois, identique à Store.migrateSettings côté navigateur) :
    statuts « Réalisé » (jaune) puis « Planifié » (blanc) ; types déco abrégés en 2 lettres."""
    if int(s.get("uiRev") or 0) >= 2:
        return
    old = {x.get("code"): x for x in (s.get("statuses") or []) if isinstance(x, dict)}
    s["statuses"] = [dict(d, **old.get(d["code"], {})) for d in seed_settings["statuses"]]
    if s.get("defaultStatus") not in {x["code"] for x in s["statuses"]}:
        s["defaultStatus"] = "planifie"
    for t in s.get("decoTypes") or []:
        o = OLD_DECO_SHORT.get(t.get("code"))
        if o and (not t.get("short") or t.get("short") == o[0]):
            t["short"] = o[1]
    s["uiRev"] = 2


def private_file(path):
    """Fichier lisible par le seul compte qui fait tourner le serveur (sans effet sous Windows : droits du dossier)."""
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass


def save_now():
    with LOCK:
        data = json.dumps(STATE, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    tmp = DB_PATH + ".tmp"
    with open(tmp, "wb") as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    private_file(tmp)
    os.replace(tmp, DB_PATH)
    daily_backup(data=data)


def write_gz(path, data):
    """Copie compressée, écrite comme la base : fichier temporaire, écriture forcée sur le disque, puis remplacement."""
    tmp = path + ".tmp"
    with open(tmp, "wb") as raw:
        with gzip.GzipFile(fileobj=raw, mode="wb", compresslevel=6, mtime=0) as z:
            z.write(data)
        raw.flush()
        os.fsync(raw.fileno())
    private_file(tmp)
    os.replace(tmp, path)


DAILY_RE = re.compile(r"^db-(\d{4}-\d{2}-\d{2})\.json(\.gz)?$")


def archive_dir():
    return os.path.join(BACKUP_DIR, "archives")


def daily_backup(force=False, data=None):
    """Une copie compressée par jour (les 60 derniers jours), remise à jour au plus une fois par heure : en cas
    d'incident, on ne perd au pire qu'une heure. Et une archive par mois, gardée sans limite de durée."""
    try:
        os.makedirs(archive_dir(), exist_ok=True)
        today = dt.date.today()
        daily = os.path.join(BACKUP_DIR, f"db-{today.isoformat()}.json.gz")
        monthly = os.path.join(archive_dir(), f"db-{today.strftime('%Y-%m')}.json.gz")
        stale = os.path.exists(daily) and time.time() - os.path.getmtime(daily) > DAILY_REFRESH
        need = [p for p in (daily, monthly) if ((force or stale) and p == daily) or not os.path.exists(p)]
        if need and os.path.exists(DB_PATH):
            if data is None:
                with open(DB_PATH, "rb") as f:
                    data = f.read()
            for p in need:
                write_gz(p, data)
        # Rotation des copies quotidiennes (anciennes copies .json non compressées comprises)
        days = {}
        for f in os.listdir(BACKUP_DIR):
            m = DAILY_RE.match(f)
            if m:
                days.setdefault(m.group(1), []).append(f)
        for day in sorted(days)[:-BACKUP_KEEP]:
            for f in days[day]:
                os.remove(os.path.join(BACKUP_DIR, f))
    except Exception as e:  # une sauvegarde ratée ne doit jamais bloquer le serveur
        print("  ! sauvegarde quotidienne impossible :", e)


def pre_restore_copy():
    """Copie de la base telle qu'elle était juste avant une restauration (on peut donc toujours revenir en arrière)."""
    d = os.path.join(BACKUP_DIR, "avant-restauration")
    os.makedirs(d, exist_ok=True)
    with LOCK:
        data = json.dumps(STATE, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    write_gz(os.path.join(d, "db-" + dt.datetime.now().strftime("%Y-%m-%d-%H%M%S") + ".json.gz"), data)
    old = sorted(f for f in os.listdir(d) if f.startswith("db-") and f.endswith(".json.gz"))
    for f in old[:-PRE_RESTORE_KEEP]:
        os.remove(os.path.join(d, f))


def saver_loop():
    global SAVE_ERROR
    last_msg, last_time = None, 0
    while True:
        DIRTY.wait()
        time.sleep(0.4)
        DIRTY.clear()
        try:
            save_now()
            if SAVE_ERROR:
                print("  Enregistrement de la base rétabli.")
            SAVE_ERROR = None
        except Exception as e:
            SAVE_ERROR = str(e) or e.__class__.__name__
            if SAVE_ERROR != last_msg or time.time() - last_time > 600:  # pas un message toutes les 2 secondes
                print("  ! ERREUR d'écriture de la base (les modifications restent en mémoire, nouvel essai en continu) :", e)
                last_msg, last_time = SAVE_ERROR, time.time()
            DIRTY.set()
            time.sleep(2)


def read_db(path):
    """Lit une base ou une sauvegarde (.json ou .json.gz) et vérifie qu'elle a la forme attendue."""
    opener = gzip.open if path.endswith(".gz") else open
    with opener(path, "rt", encoding="utf-8") as f:
        db = json.load(f)
    if not isinstance(db, dict) or not isinstance(db.get("interventions"), list) or not isinstance(db.get("users"), list):
        raise ValueError("contenu inattendu")
    return db


def backup_files():
    """Sauvegardes disponibles, de la plus récente à la plus ancienne : copies quotidiennes, puis archives mensuelles."""
    out = []
    try:
        out += [os.path.join(BACKUP_DIR, f) for f in sorted(os.listdir(BACKUP_DIR), reverse=True) if DAILY_RE.match(f)]
    except OSError:
        pass
    try:
        out += [os.path.join(archive_dir(), f) for f in sorted(os.listdir(archive_dir()), reverse=True)
                if re.match(r"^db-\d{4}-\d{2}\.json\.gz$", f)]
    except OSError:
        pass
    return out


def recover_from_backup(reason):
    """Reprend la sauvegarde lisible la plus récente. Le serveur ne démarre jamais sur une base vide à la place."""
    print("\n  !!! " + reason)
    for path in backup_files():
        try:
            db = read_db(path)
        except Exception as e:
            print(f"  ! sauvegarde illisible, ignorée : {path} ({e})")
            continue
        print(f"  !!! Base reprise depuis la sauvegarde {path}")
        print("  !!! Les modifications faites après cette sauvegarde sont à ressaisir. Prévenez l'administrateur du planning.\n")
        return migrate(db)
    raise SystemExit("  Aucune sauvegarde lisible dans " + BACKUP_DIR + " : le serveur ne démarre pas, pour ne rien écraser.\n"
                     "  Remettez un fichier db.json valide dans " + DATA_DIR + " (par exemple depuis la sauvegarde du serveur).")


def load_state():
    global STATE, SECRET
    os.makedirs(DATA_DIR, exist_ok=True)
    os.makedirs(BACKUP_DIR, exist_ok=True)
    if os.path.exists(SECRET_PATH):
        with open(SECRET_PATH, "rb") as f:
            SECRET = f.read()
    if len(SECRET) < 32:
        SECRET = secrets.token_bytes(48)
        with open(SECRET_PATH, "wb") as f:
            f.write(SECRET)
    private_file(SECRET_PATH)
    if os.path.exists(DB_PATH):
        try:
            STATE = migrate(read_db(DB_PATH))
        except Exception as e:
            # Base abîmée (copie interrompue, modification à la main…) : elle est mise de côté, jamais écrasée,
            # et la dernière sauvegarde lisible est reprise.
            aside = os.path.join(DATA_DIR, "db-illisible-" + dt.datetime.now().strftime("%Y-%m-%d-%H%M%S") + ".json")
            os.replace(DB_PATH, aside)
            private_file(aside)
            STATE = recover_from_backup(f"La base {DB_PATH} est illisible ({e}). Elle est conservée sous {aside}.")
            save_now()
        print(f"  Base chargée : {len(STATE['interventions'])} interventions, {len(STATE['users'])} comptes")
    elif backup_files():
        # Base absente alors que des sauvegardes existent (fichier supprimé par erreur) : on reprend la plus récente
        STATE = recover_from_backup(f"La base {DB_PATH} est absente alors que des sauvegardes existent.")
        save_now()
        print(f"  Base chargée : {len(STATE['interventions'])} interventions, {len(STATE['users'])} comptes")
    else:
        STATE = make_initial_state()
        save_now()
        write_initial_passwords()
        print(f"  Nouvelle base créée avec les données de départ ({DB_PATH})")
        if sys.stdout and sys.stdout.isatty():
            print("  Mots de passe provisoires (un par compte, à changer à la première connexion) :")
            for user, name, pw in INITIAL_PW:
                print(f"    {name:<12} {user:<10} {pw}")
            print(f"  Ils sont aussi dans {INITIAL_PW_PATH} : supprimez ce fichier une fois distribués.")
        else:  # lancé en service : la sortie va dans un journal, les mots de passe n'y sont pas écrits
            print(f"  Mots de passe provisoires (à changer à la première connexion) : voir {INITIAL_PW_PATH}")
            print("  Supprimez ce fichier une fois les mots de passe distribués.")
    daily_backup()


# ----------------------------------------------------------------- sessions
def make_token(u):
    exp = int(time.time()) + TOKEN_DAYS * 86400
    payload = f"{u['id']}|{exp}|{u.get('tv', 0)}"
    sig = hmac.new(SECRET, payload.encode(), hashlib.sha256).hexdigest()
    return base64.urlsafe_b64encode(payload.encode()).decode().rstrip("=") + "." + sig


def check_token(tok):
    try:
        p, sig = tok.rsplit(".", 1)
        payload = base64.urlsafe_b64decode(p + "=" * (-len(p) % 4)).decode()
        good = hmac.new(SECRET, payload.encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(good, sig):
            return None
        uid, exp, tv = payload.split("|")
        if int(exp) < time.time():
            return None
        with LOCK:
            u = find_user(uid=uid)
        if not u or u.get("disabled") or str(u.get("tv", 0)) != tv:
            return None
        return u
    except Exception:
        return None


# ----------------------------------------------------------------- temps réel
def _put(q, data):
    try:
        q.put_nowait(data)
    except Exception:
        pass


def live_subscribers():
    """Abonnés au temps réel avec leur compte ACTUEL (rôle, désactivation…), ou None si leur session n'est plus
    valable : ceux-là reçoivent seulement un signal de fermeture, jamais les données."""
    with LOCK:
        subs = list(SUBSCRIBERS.items())
    out = []
    for q, s in subs:
        u = check_token(s["tok"])
        if u is None:
            _put(q, CLOSE)
        else:
            out.append((q, u))
    return out


def broadcast(msg):
    data = json.dumps(msg, ensure_ascii=False)
    for q, _u in live_subscribers():
        _put(q, data)


def presence_list():
    with LOCK:
        seen, out = set(), []
        for s in SUBSCRIBERS.values():
            u = s["user"]
            if u["id"] not in seen:
                seen.add(u["id"])
                out.append({"id": u["id"], "name": u["name"], "color": u.get("color")})
    return out


def broadcast_presence():
    """Qui est connecté : un prestataire ne voit pas la liste des comptes, il ne voit donc que lui-même."""
    users = presence_list()
    full = json.dumps({"type": "presence", "users": users}, ensure_ascii=False)
    for q, u in live_subscribers():
        _put(q, full if u.get("role") != "tech" else
             json.dumps({"type": "presence", "users": [x for x in users if x["id"] == u["id"]]}, ensure_ascii=False))


def broadcast_users():
    with LOCK:
        users = [public_user(u) for u in STATE["users"]]
    full = json.dumps({"type": "users", "users": users}, ensure_ascii=False)
    for q, u in live_subscribers():
        # un prestataire ne reçoit que son propre compte
        _put(q, full if u.get("role") != "tech" else
             json.dumps({"type": "users", "users": [x for x in users if x["id"] == u["id"]]}, ensure_ascii=False))


# ----------------------------------------------------------------- contrôle des champs
# Les champs « techniques » (identifiants, couleurs, codes, dates) sont réinsérés tels quels dans les pages :
# on refuse tout caractère qui permettrait d'y glisser du code (défense en plus de la CSP et de l'échappement).
SAFE_ID = re.compile(r"[A-Za-z0-9_.:\-]{1,80}")
FIELD_RULES = {
    "id": SAFE_ID,
    "techId": re.compile(r"([A-Za-z0-9_.:\-]{1,80})?"),
    "color": re.compile(r"(#[0-9A-Fa-f]{3,8}|[A-Za-z]{1,20})?"),
    "date": re.compile(r"(\d{4}-\d{2}-\d{2})?"),
    "from": re.compile(r"(\d{4}-\d{2}-\d{2})?"),
    "until": re.compile(r"(\d{4}-\d{2}-\d{2})?"),
    "time": re.compile(r"(\d{1,2}:\d{2})?"),
}
for _k in ("status", "type", "v", "period", "code", "short", "team"):
    FIELD_RULES[_k] = re.compile(r"[^<>\"'`\\\x00-\x1f\x7f]{0,60}")  # ni balise, ni guillemet, ni retour à la ligne caché
FIELD_RULES["icon"] = re.compile(r"[^<>\"'`\\\x00-\x1f\x7f&]{0,16}")   # pictogramme d'un jour férié (emoji)
FIELD_RULES["letter"] = re.compile(r"[^<>\"'`\\\x00-\x1f\x7f&]{0,4}")  # lettre d'une commune principale
COORD = re.compile(r"-?\d{1,3}(\.\d{1,8})?")
LOG_KIND = re.compile(r"[a-z]{1,20}")


def check_fields(obj, where="élément"):
    if not isinstance(obj, dict):
        return
    for k, rule in FIELD_RULES.items():
        v = obj.get(k)
        if v is None:
            continue
        if not isinstance(v, str) or not rule.fullmatch(v):
            raise ValueError(f"Valeur refusée pour « {k} » ({where}) : caractères non autorisés")
    tids = obj.get("techIds")
    if tids is not None and (not isinstance(tids, list) or len(tids) > 50
                             or not all(isinstance(t, str) and SAFE_ID.fullmatch(t) for t in tids)):
        raise ValueError(f"Valeur refusée pour « techIds » ({where})")


def _check_tree(val, where, depth=0):
    if depth > 6:
        raise ValueError(f"Paramètres trop imbriqués ({where})")
    if isinstance(val, dict):
        check_fields(val, where)
        for k, v in val.items():
            if isinstance(v, (dict, list)):
                _check_tree(v, where + " › " + str(k)[:30], depth + 1)
    elif isinstance(val, list):
        for x in val:
            if isinstance(x, (dict, list)):
                _check_tree(x, where, depth + 1)


def check_settings(st):
    if not isinstance(st, dict):
        raise ValueError("Paramètres invalides")
    for key, val in st.items():
        if isinstance(val, (dict, list)):  # y compris les listes rangées dans une rubrique (jours fériés ajoutés…)
            _check_tree(val, "paramètres : " + str(key)[:30])
    w = st.get("weather")
    if isinstance(w, dict):
        for k in ("lat", "lon"):
            v = w.get(k)
            if v is not None and not (isinstance(v, (int, float)) and not isinstance(v, bool)) and not COORD.fullmatch(str(v)):
                raise ValueError(f"Valeur refusée pour « {k} » (paramètres : météo)")


def check_user_record(u, where="compte"):
    """Compte lu dans une sauvegarde : mêmes règles qu'à la création."""
    if not isinstance(u, dict) or not isinstance(u.get("id"), str) or not SAFE_ID.fullmatch(u["id"]):
        raise ValueError(f"Compte invalide ({where})")
    # identifiants anciens : on tolère les espaces, jamais les caractères qui permettraient d'injecter du code
    if not isinstance(u.get("username"), str) or not re.fullmatch(r"[^<>\"'`\\\x00-\x1f\x7f]{1,40}", u["username"].strip()):
        raise ValueError(f"Identifiant invalide ({where})")
    if u.get("role") not in ROLES:
        raise ValueError(f"Rôle invalide ({where})")
    if u.get("name") is not None and not isinstance(u.get("name"), str):
        raise ValueError(f"Nom invalide ({where})")
    check_fields({"color": u.get("color"), "techId": u.get("techId")}, where)


def check_backup(db):
    """Sauvegarde à restaurer : mêmes contrôles que pour les modifications faites dans l'appli."""
    try:
        for col in COLLECTIONS:
            items = db.get(col)
            if items is None:
                continue
            if not isinstance(items, list):
                raise ValueError(f"rubrique « {col} » invalide")
            for it in items:
                if not isinstance(it, dict) or not isinstance(it.get("id"), str) or not SAFE_ID.fullmatch(it["id"]):
                    raise ValueError(f"identifiant invalide dans « {col} »")
                check_fields(it, col)
        if db.get("settings") is not None:
            check_settings(db["settings"])
        users = db.get("users")
        if users is not None:
            if not isinstance(users, list):
                raise ValueError("liste des comptes invalide")
            for u in users:
                check_user_record(u, "comptes")
        if db.get("log") is not None and not isinstance(db["log"], list):
            raise ValueError("historique invalide")
    except RecursionError:
        raise ValueError("Sauvegarde refusée : contenu trop imbriqué") from None
    except ValueError as e:
        raise ValueError("Sauvegarde refusée : " + str(e)) from None


def clean_log_ref(ref):
    """Référence d'une ligne d'historique (« ouvrir l'élément ») : uniquement des valeurs techniques sûres."""
    if not isinstance(ref, dict):
        return None
    out = {}
    if ref.get("col") in COLLECTIONS:
        out["col"] = ref["col"]
    if isinstance(ref.get("id"), str) and SAFE_ID.fullmatch(ref["id"]):
        out["id"] = ref["id"]
    if isinstance(ref.get("date"), str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", ref["date"]):
        out["date"] = ref["date"]
    return out or None


def clean_log_entry(e):
    """Ligne d'historique lue dans une sauvegarde."""
    if not isinstance(e, dict):
        return None
    kind = e.get("kind")
    return {
        "id": e["id"] if isinstance(e.get("id"), str) and SAFE_ID.fullmatch(e["id"]) else "l_" + secrets.token_hex(6),
        "t": str(e.get("t") or "")[:40],
        "by": str(e.get("by") or "")[:80],
        "uid": e["uid"] if isinstance(e.get("uid"), str) and SAFE_ID.fullmatch(e["uid"]) else None,
        "kind": kind if isinstance(kind, str) and LOG_KIND.fullmatch(kind) else "edit",
        "text": str(e.get("text") or "")[:600],
        "ref": clean_log_ref(e.get("ref")),
    }


# ----------------------------------------------------------------- opérations
def apply_ops(ops, user):
    allowed = ROLE_COLS.get(user.get("role"), set())
    if not isinstance(ops, list) or not ops or len(ops) > 2000:
        raise ValueError("Liste d'opérations invalide")
    for op in ops:
        if not isinstance(op, dict):
            raise ValueError("Opération invalide")
        col = op.get("col")
        if col not in allowed:
            raise PermissionError(f"Action non autorisée pour votre profil ({col})")
        kind = op.get("op")
        if col == "settings":
            if kind != "set" or not isinstance(op.get("item"), dict):
                raise ValueError("Paramètres invalides")
            check_settings(op["item"])
            continue
        if kind == "put":
            it = op.get("item")
            if not isinstance(it, dict) or not isinstance(it.get("id"), str) or not (0 < len(it["id"]) <= 80):
                raise ValueError("Élément invalide")
            check_fields(it, col)
        elif kind == "del":
            if not isinstance(op.get("id"), str) or not SAFE_ID.fullmatch(op["id"]):
                raise ValueError("Identifiant invalide")
        else:
            raise ValueError("Type d'opération inconnu")
    for op in ops:
        col = op["col"]
        if col == "settings":
            STATE["settings"] = op["item"]
            continue
        arr = STATE[col]
        oid = op["item"]["id"] if op["op"] == "put" else op["id"]
        idx = next((i for i, x in enumerate(arr) if x.get("id") == oid), -1)
        if op["op"] == "put":
            if idx >= 0:
                arr[idx] = op["item"]
            else:
                arr.append(op["item"])
        elif idx >= 0:
            arr.pop(idx)


def add_log(user, log):
    if not isinstance(log, dict):
        return None
    kind = log.get("kind", "edit")
    entry = {
        "id": "l_" + secrets.token_hex(6),
        "t": now_iso(),
        "by": user.get("name") if user else "Système",
        "uid": user.get("id") if user else None,
        "kind": kind if isinstance(kind, str) and LOG_KIND.fullmatch(kind) else "edit",
        "text": str(log.get("text", ""))[:600],
        "ref": clean_log_ref(log.get("ref")),
    }
    STATE["log"].append(entry)
    if len(STATE["log"]) > LOG_CAP:
        del STATE["log"][: len(STATE["log"]) - LOG_CAP]
    return entry


# ----------------------------------------------------------------- visibilité des prestataires
def visible_techs(user):
    """Techniciens dont un compte en lecture seule (prestataire) peut voir le planning. None = tout le planning.
    Réglage settings.prestaScope : « prestataires » (défaut), « soi » (son planning seulement) ou « tous »."""
    if not user or user.get("role") != "tech":
        return None
    with LOCK:
        scope = STATE.get("settings", {}).get("prestaScope") or "prestataires"
        if scope == "tous":
            return None
        own = user.get("techId")
        ids = set() if scope == "soi" else {t.get("id") for t in STATE.get("technicians", []) if t.get("external")}
        if own:
            ids.add(own)
        return ids


def visible_item(col, it, ids):
    if ids is None or not isinstance(it, dict):
        return True
    if col in ("interventions", "extraSlots"):
        tids = it.get("techIds")
        return isinstance(tids, list) and any(isinstance(t, str) and t in ids for t in tids)
    if col in ("decos", "blocks"):
        return it.get("techId") in ids
    return True  # mémos, techniciens, paramètres


def snapshot_for_client(user=None):
    ids = visible_techs(user)
    with LOCK:
        st = {k: v for k, v in STATE.items() if k not in ("users", "log")}
        st["users"] = [public_user(u) for u in STATE["users"]]
        st["log"] = STATE["log"][-LOG_SEND:]
        st["logTotal"] = len(STATE["log"])
        if ids is not None:
            for col in ("interventions", "decos", "blocks", "extraSlots"):
                st[col] = [x for x in st.get(col, []) if visible_item(col, x, ids)]
            st["users"] = [public_user(user)]
            st["log"], st["logTotal"] = [], 0
        return json.loads(json.dumps(st))


def broadcast_ops(msg):
    """Diffuse des modifications : un prestataire ne reçoit que ce qu'il a le droit de voir."""
    full = json.dumps(msg, ensure_ascii=False)
    cache = {}
    changes_scope = any(op.get("col") in ("settings", "technicians") for op in msg.get("ops") or [])
    for q, u in live_subscribers():  # rôle actuel : un planificateur devenu prestataire ne reçoit plus tout
        ids = visible_techs(u)
        if ids is None:
            data = full
        elif changes_scope:
            data = json.dumps({"type": "resync"})  # la liste des plannings visibles a pu changer
        else:
            key = frozenset(ids)
            if key not in cache:
                ops = []
                for op in msg.get("ops") or []:
                    if op.get("op") == "put" and not visible_item(op.get("col"), op.get("item"), ids):
                        ops.append({"op": "del", "col": op.get("col"), "id": (op.get("item") or {}).get("id")})
                    else:
                        ops.append(op)
                cache[key] = json.dumps(dict(msg, ops=ops, log=None), ensure_ascii=False)
            data = cache[key]
        try:
            q.put_nowait(data)
        except Exception:
            pass


# ----------------------------------------------------------------- HTTP
def drain_body(h, limit=1 << 20):
    """Lit le contenu d'une requête refusée sans l'avoir lu (session expirée, droit manquant…) : sinon le système
    coupe la connexion brutalement et le navigateur affiche « serveur injoignable » au lieu du vrai message."""
    if getattr(h, "_body_read", False):
        return
    h._body_read = True
    try:
        n = int(h.headers.get("Content-Length") or 0)
        if 0 < n <= limit:
            h.rfile.read(n)
    except Exception:
        pass


def public_path(path):
    """Chemin réel d'un fichier public, ou None. Comparaisons insensibles à la casse : sous Windows et macOS,
    « Data/db.json » ou « DATA\\db.json » désignent le même fichier que « data/db.json »."""
    rel = unquote(path).replace("\\", "/").lstrip("/")
    parts = rel.split("/")
    if not rel or "\0" in rel or any(p in ("", ".", "..") or p.startswith(".") or p != p.rstrip(". ") for p in parts):
        return None
    top = parts[0]
    if not ((len(parts) == 1 and top in PUBLIC_FILES) or (len(parts) > 1 and top in PUBLIC_DIRS)):
        return None
    full = os.path.realpath(os.path.join(ROOT, *parts))
    root = os.path.normcase(os.path.realpath(ROOT)) + os.sep
    data = os.path.normcase(os.path.realpath(DATA_DIR)) + os.sep
    nfull = os.path.normcase(full)
    if not nfull.startswith(root) or nfull.startswith(data) or nfull == data.rstrip(os.sep):
        return None
    if os.path.splitext(full)[1].lower() not in STATIC_EXT or not os.path.isfile(full):
        return None
    return full


class TooLarge(Exception):
    pass


class Handler(BaseHTTPRequestHandler):
    server_version = "PlanTech"
    sys_version = ""
    timeout = 60  # une connexion muette est fermée au bout d'une minute (le flux temps réel envoie un signe toutes les 15 s)

    def version_string(self):  # ne pas annoncer les versions de Python et de PlanTech
        return "PlanTech"

    def log_message(self, fmt, *args):  # console silencieuse
        pass

    # -- réponses
    def _send(self, status, body, ctype="application/json; charset=utf-8", extra=None):
        if isinstance(body, str):
            body = body.encode("utf-8")
        compressed = ctype.startswith(("image/png", "image/jpeg", "image/webp"))  # déjà compressés
        if len(body) > 2048 and not compressed and "gzip" in (self.headers.get("Accept-Encoding") or ""):
            body = gzip.compress(body, 6)
            extra = dict(extra or {}, **{"Content-Encoding": "gzip"})
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        if "Cache-Control" not in (extra or {}):  # un seul en-tête (sinon « no-store » empêche la copie hors connexion)
            self.send_header("Cache-Control", "no-store")
        security_headers(self)
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def json(self, obj, status=200, extra=None):
        self._send(status, json.dumps(obj, ensure_ascii=False), extra=extra)

    def err(self, status, msg):
        self.json({"error": msg}, status)

    def body(self, limit=MAX_BODY):
        """Contenu JSON de la requête : toujours un objet, jamais plus de « limit » octets lus."""
        self._body_read = True
        try:
            n = int((self.headers.get("Content-Length") or "0").strip())
        except ValueError:
            n = -1
        if n < 0:
            self.close_connection = True
            raise ValueError("Longueur de requête invalide")
        if n > limit:
            self.close_connection = True  # on ne lit pas le surplus : la connexion sera fermée après la réponse
            raise TooLarge()
        raw = self.rfile.read(n) if n else b"{}"
        try:
            obj = json.loads(raw.decode("utf-8") or "{}")
        except (ValueError, RecursionError):  # JSON illisible, encodage faux, imbrication démesurée
            raise ValueError("Requête invalide : contenu illisible") from None
        if not isinstance(obj, dict):
            raise ValueError("Requête invalide : un objet JSON est attendu")
        return obj

    def auth(self, token=None):
        h = self.headers.get("Authorization") or ""
        tok = token or (h[7:] if h.startswith("Bearer ") else "")
        return check_token(tok) if tok else None

    # -- routage
    def do_GET(self):
        self.route("GET")

    def do_HEAD(self):
        self.route("GET")

    def do_POST(self):
        self.route("POST")

    def do_PUT(self):
        self.route("PUT")

    def do_DELETE(self):
        self.route("DELETE")

    def route(self, method):
        self._body_read = False
        try:
            self._route(method)
        finally:
            drain_body(self)

    def _route(self, method):
        url = urlparse(self.path)
        path = url.path
        try:
            if path.startswith("/api/"):
                return self.api(method, path[5:].strip("/"), parse_qs(url.query))
            if method != "GET":
                return self.err(405, "Méthode non autorisée")
            return self.static(path)
        except PermissionError as e:
            return self.err(403, str(e))
        except TooLarge:
            return self.err(413, "Requête trop volumineuse")
        except ValueError as e:
            # nos propres messages (en français) sont affichés ; ceux de Python (conversion, encodage…) jamais
            return self.err(400, str(e) if type(e) is ValueError and not str(e).startswith("invalid literal") else "Requête invalide")
        except RecursionError:
            return self.err(400, "Requête invalide")
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            return
        except Exception as e:
            print("  ! erreur serveur :", repr(e))
            try:
                return self.err(500, "Erreur interne du serveur")
            except Exception:
                return

    def static(self, path):
        if path in ("", "/"):
            path = "/index.html"
        elif path in ("/certificat", "/certificat.crt"):  # certificat de l'autorité locale, à installer sur les appareils
            return send_ca(self)
        full = public_path(path)
        if not full:
            return self.err(404, "Introuvable")
        ext = os.path.splitext(full)[1].lower()
        with open(full, "rb") as f:
            data = f.read()
        ctype = mimetypes.guess_type(full)[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype in ("application/javascript", "application/json", "image/svg+xml"):
            ctype += "; charset=utf-8"
        if ext == ".js":
            ctype = "text/javascript; charset=utf-8"
        self._send(200, data, ctype, {"Cache-Control": "no-cache"})

    def api(self, method, route, qs):
        parts = route.split("/")
        head = parts[0]

        if head == "ping":
            with LOCK:
                name = STATE.get("settings", {}).get("appName", "PlanTech")
            return self.json({"ok": True, "mode": "server", "version": VERSION, "name": name, "time": now_iso()})

        if head == "sante" and method == "GET":  # supervision : 503 si la base ne peut plus être enregistrée (disque plein…)
            if SAVE_ERROR:
                return self.json({"ok": False, "erreur": "enregistrement de la base impossible : " + SAVE_ERROR}, 503)
            return self.json({"ok": True})

        if head == "profiles" and method == "GET":
            with LOCK:
                if not STATE.get("settings", {}).get("showProfiles", True):
                    return self.json([])
                return self.json([{k: u.get(k) for k in ("id", "username", "name", "role", "color")}
                                  for u in STATE["users"] if not u.get("disabled")])

        if head == "login" and method == "POST":
            # Blocage : 10 échecs sur un même compte, ou 30 tous comptes confondus, depuis un même poste en 10 minutes.
            # Une connexion réussie (à un autre compte, par exemple celui de l'attaquant) ne remet pas les compteurs à zéro.
            ip = self.client_address[0]
            b = self.body(SMALL_BODY)
            name = b.get("username", "")
            name = name.strip().lower()[:80] if isinstance(name, str) else ""
            pw = b.get("password", "")
            pw = pw if isinstance(pw, str) and len(pw) <= MAX_PW else ""
            acct = ip + "|" + name
            if too_many_failures((ip, FAIL_PER_IP), (acct, FAIL_PER_ACCOUNT)):
                return self.err(429, "Trop de tentatives. Réessayez dans quelques minutes.")
            with LOCK:
                u = find_user(username=name) if name else None
                good_pw = verify_pw(pw, u.get("pass") if u else DUMMY_HASH)
                ok = bool(u) and not u.get("disabled") and good_pw
                if ok and not str(u.get("pass", "")).startswith("pbkdf2$"):
                    u["pass"] = hash_pw(pw)
                    DIRTY.set()
            if not ok:
                note_failure(ip, acct)
                time.sleep(0.4)
                return self.err(401, "Identifiant ou mot de passe incorrect")
            clear_failures(acct)
            return self.json({"token": make_token(u), "user": public_user(u)})

        if head == "events" and method == "GET":
            tok = (qs.get("token") or [""])[0]
            user = self.auth(tok)
            if not user:
                return self.err(401, "Session expirée")
            return self.events(user, tok)

        user = self.auth()
        if not user:
            return self.err(401, "Session expirée, reconnectez-vous")
        role = user.get("role")

        if head == "me" and method == "GET":
            return self.json(public_user(user))

        if head == "state" and method == "GET":
            return self.json(snapshot_for_client(user))

        if head == "log" and method == "GET":
            if visible_techs(user) is not None:
                return self.json({"items": [], "total": 0})
            try:
                offset = max(0, int((qs.get("offset") or ["0"])[0]))
            except ValueError:
                raise ValueError("Paramètre « offset » invalide") from None
            with LOCK:
                L = STATE["log"]
                end = max(0, len(L) - offset)
                return self.json({"items": L[max(0, end - 500):end], "total": len(L)})

        if head == "ops" and method == "POST":
            b = self.body()
            with LOCK:
                apply_ops(b.get("ops"), user)
                STATE["rev"] = int(STATE.get("rev", 0)) + 1
                entry = add_log(user, b.get("log"))
                rev = STATE["rev"]
            DIRTY.set()
            broadcast_ops({"type": "ops", "rev": rev, "clientId": b.get("clientId"), "ops": b.get("ops"), "log": entry})
            res = {"ok": True, "rev": rev, "log": entry}
            if SAVE_ERROR:
                res["saveError"] = SAVE_ERROR
            return self.json(res)

        if head == "password" and method == "POST":
            b = self.body(SMALL_BODY)
            target_id = b.get("userId") or user["id"]
            new = b.get("new") or ""
            with LOCK:
                target = find_user(uid=target_id) if isinstance(target_id, str) else None
                if not target:
                    return self.err(404, "Compte introuvable")
                if target["id"] != user["id"] and role != "admin":
                    raise PermissionError("Réservé aux administrateurs")
            if target["id"] == user["id"]:
                # avec une session volée, on ne doit pas pouvoir deviner l'ancien mot de passe à l'infini
                key = "mdp|" + user["id"]
                if too_many_failures((key, FAIL_PER_ACCOUNT)):
                    return self.err(429, "Trop de tentatives. Réessayez dans quelques minutes.")
                old = b.get("old") or ""
                if not isinstance(old, str) or len(old) > MAX_PW or not verify_pw(old, target.get("pass")):
                    note_failure(key)
                    time.sleep(0.4)
                    return self.err(403, "Mot de passe actuel incorrect")
                clear_failures(key)
            check_new_password(new, target.get("username", ""), target.get("name", ""))
            with LOCK:
                target = find_user(uid=target["id"])
                if not target:
                    return self.err(404, "Compte introuvable")
                target["mustChange"] = target["id"] != user["id"]
                target["pass"] = hash_pw(new)
                target["tv"] = int(target.get("tv", 0)) + 1
                add_log(user, {"kind": "user", "text": f"Mot de passe modifié : {target.get('name')}"})
                token = make_token(target) if target["id"] == user["id"] else None
            DIRTY.set()
            broadcast_users()
            return self.json({"ok": True, "token": token, "user": public_user(target)})

        if head == "users":
            if role != "admin":
                raise PermissionError("Réservé aux administrateurs")
            uid = parts[1] if len(parts) > 1 else None
            if method == "POST" and not uid:
                b = self.body(SMALL_BODY)
                username = clean_username(b.get("username"))
                if b.get("role") not in ROLES:
                    raise ValueError("Rôle invalide")
                check_fields({"color": b.get("color"), "techId": b.get("techId")}, "compte")
                name = clean_name(b.get("name"), username)
                check_new_password(b.get("password") or "", username, name)
                pw = b["password"]
                with LOCK:
                    if find_user(username=username):
                        raise ValueError("Cet identifiant existe déjà")
                    nu = {"id": "u_" + secrets.token_hex(5), "username": username,
                          "name": name, "role": b["role"],
                          "techId": b.get("techId") or None, "color": b.get("color") or "#6366f1",
                          "pass": hash_pw(pw), "mustChange": True, "tv": 0}
                    STATE["users"].append(nu)
                    add_log(user, {"kind": "user", "text": f"Compte créé : {nu['name']} ({nu['role']})"})
                DIRTY.set()
                broadcast_users()
                return self.json({"ok": True, "user": public_user(nu)})
            if uid and method == "PUT":
                b = self.body(SMALL_BODY)
                with LOCK:
                    t = find_user(uid=uid)
                    if not t:
                        return self.err(404, "Compte introuvable")
                    if "role" in b and b["role"] not in ROLES:
                        raise ValueError("Rôle invalide")
                    check_fields({"color": b.get("color"), "techId": b.get("techId")}, "compte")
                    if "name" in b:
                        b["name"] = clean_name(b["name"], t.get("name") or t.get("username"))
                    if "disabled" in b and not isinstance(b["disabled"], bool):
                        raise ValueError("Valeur invalide pour « désactivé »")
                    if "username" in b and b["username"] != t.get("username"):
                        b["username"] = clean_username(b["username"])
                    admins = [u for u in STATE["users"] if u.get("role") == "admin" and not u.get("disabled")]
                    demote = (b.get("role", t["role"]) != "admin" or b.get("disabled")) and t.get("role") == "admin"
                    if demote and len(admins) <= 1:
                        raise ValueError("Il doit rester au moins un administrateur actif")
                    for k in ("name", "role", "techId", "color", "disabled"):
                        if k in b:
                            t[k] = b[k]
                    if "username" in b:
                        nn = b["username"]
                        other = find_user(username=nn)
                        if other and other["id"] != t["id"]:
                            raise ValueError("Cet identifiant existe déjà")
                        t["username"] = nn
                    if b.get("disabled") or "role" in b:
                        t["tv"] = int(t.get("tv", 0)) + 1
                    add_log(user, {"kind": "user", "text": f"Compte modifié : {t.get('name')}"})
                DIRTY.set()
                broadcast_users()
                return self.json({"ok": True, "user": public_user(t)})
            if uid and method == "DELETE":
                with LOCK:
                    t = find_user(uid=uid)
                    if not t:
                        return self.err(404, "Compte introuvable")
                    if t["id"] == user["id"]:
                        raise ValueError("Vous ne pouvez pas supprimer votre propre compte")
                    if t.get("role") == "admin" and len([u for u in STATE["users"] if u.get("role") == "admin"]) <= 1:
                        raise ValueError("Il doit rester au moins un administrateur")
                    STATE["users"] = [u for u in STATE["users"] if u["id"] != uid]
                    add_log(user, {"kind": "user", "text": f"Compte supprimé : {t.get('name')}"})
                DIRTY.set()
                broadcast_users()
                return self.json({"ok": True})

        if head == "backup" and method == "GET":
            if role != "admin":
                raise PermissionError("Réservé aux administrateurs")
            with LOCK:
                data = json.dumps(STATE, ensure_ascii=False, indent=1)
            fname = f"plantech-sauvegarde-{dt.date.today().isoformat()}.json"
            return self._send(200, data, "application/json; charset=utf-8",
                              {"Content-Disposition": f'attachment; filename="{fname}"'})

        if head == "restore" and method == "POST":
            if role != "admin":
                raise PermissionError("Réservé aux administrateurs")
            b = self.body(RESTORE_MAX)
            db = b.get("db")
            if not isinstance(db, dict) or not isinstance(db.get("interventions"), list) or not isinstance(db.get("technicians"), list):
                raise ValueError("Fichier de sauvegarde invalide")
            check_backup(db)
            pre_restore_copy()
            with LOCK:
                keep_users = STATE["users"]
                new_state = migrate(db)
                new_state["log"] = [e for e in (clean_log_entry(x) for x in new_state["log"]) if e][-LOG_CAP:]
                if not new_state.get("users"):
                    new_state["users"] = keep_users
                for u in new_state["users"]:
                    if not u.get("pass"):  # jamais un mot de passe connu de tous : l'administrateur en redonne un
                        u["pass"] = hash_pw(secrets.token_urlsafe(24))
                        u["mustChange"] = True
                        u["tv"] = int(u.get("tv", 0)) + 1
                if not any(u.get("role") == "admin" and not u.get("disabled") for u in new_state["users"]):
                    new_state["users"] = keep_users
                STATE.clear()
                STATE.update(new_state)
                STATE["rev"] = int(STATE.get("rev", 0)) + 1
                add_log(user, {"kind": "system", "text": "Restauration complète de la base depuis une sauvegarde"})
            DIRTY.set()
            broadcast({"type": "reload"})
            return self.json({"ok": True})

        return self.err(404, "Route inconnue")

    def events(self, user, tok):
        q = queue.Queue(maxsize=1000)
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Accel-Buffering", "no")
        security_headers(self)
        self.end_headers()
        with LOCK:
            SUBSCRIBERS[q] = {"tok": tok, "user": public_user(user)}
        broadcast_presence()
        try:
            self.wfile.write(b"retry: 3000\n: hello\n\n")
            self.wfile.flush()
            while True:
                try:
                    msg = q.get(timeout=15)
                except queue.Empty:
                    msg = None
                # session revérifiée avant chaque envoi : compte désactivé, rôle changé, mot de passe changé → flux coupé
                if msg == CLOSE or check_token(tok) is None:
                    break
                self.wfile.write(b": ping\n\n" if msg is None else ("data: " + msg + "\n\n").encode("utf-8"))
                self.wfile.flush()
        except Exception:
            pass
        finally:
            with LOCK:
                SUBSCRIBERS.pop(q, None)
            self.close_connection = True
            broadcast_presence()


def send_ca(h):
    """Certificat public de l'autorité locale (aucun secret) : à installer une fois par appareil."""
    if TLS.get("mode") != "auto" or not os.path.isfile(TLS.get("ca", "")):
        return h.err(404, "Introuvable")
    with open(TLS["ca"], "rb") as f:
        data = f.read()
    h.send_response(200)
    h.send_header("Content-Type", "application/x-x509-ca-cert")
    h.send_header("Content-Disposition", 'attachment; filename="PlanTech-certificat.crt"')
    h.send_header("Content-Length", str(len(data)))
    h.send_header("Cache-Control", "no-store")
    security_headers(h, tls=not isinstance(h, RedirectHandler))
    h.end_headers()
    if h.command != "HEAD":
        h.wfile.write(data)


class RedirectHandler(BaseHTTPRequestHandler):
    """Requête en http:// sur le port https : renvoi vers la même adresse en https://."""
    server_version = "PlanTech"
    sys_version = ""
    timeout = 15

    def version_string(self):  # ne pas annoncer les versions de Python et de PlanTech
        return "PlanTech"

    def log_message(self, fmt, *args):
        pass

    def _go(self):
        path = self.path if self.path.startswith("/") and not self.path.startswith("//") else "/"
        if urlparse(path).path in ("/certificat", "/certificat.crt") and TLS.get("mode") == "auto":
            return send_ca(self)  # en http aussi : c'est justement ce qu'il faut installer avant de passer en https
        host = self.headers.get("Host") or ""
        if not re.fullmatch(r"[A-Za-z0-9.\-]+(:\d{1,5})?|\[[0-9A-Fa-f:.]+\](:\d{1,5})?", host):
            host = "localhost:%d" % self.server.server_address[1]
        self.send_response(301 if self.command in ("GET", "HEAD") else 308)
        self.send_header("Location", "https://" + host + path)
        self.send_header("Content-Length", "0")
        self.send_header("Connection", "close")
        security_headers(self, tls=False)
        self.end_headers()
        drain_body(self, 64 << 10)

    do_GET = do_HEAD = do_POST = do_PUT = do_DELETE = do_OPTIONS = _go


class PlanTechServer(ThreadingHTTPServer):
    """Serveur multi-connexions. En HTTPS, le même port accepte aussi les anciennes adresses en http:// (renvoyées vers https)."""
    daemon_threads = True
    allow_reuse_address = True
    ssl_ctx = None
    _conn_lock = threading.Lock()
    _conns = {}  # adresse -> connexions en cours

    def process_request(self, request, client_address):
        """Un même poste ne peut pas ouvrir des centaines de connexions et épuiser le serveur pour les autres."""
        ip = client_address[0]
        with self._conn_lock:
            n = self._conns.get(ip, 0)
            if n >= MAX_CONN_PER_IP:
                n = None
            else:
                self._conns[ip] = n + 1
        if n is None:
            self.shutdown_request(request)
            return
        try:
            super().process_request(request, client_address)
        except Exception:
            self._release(ip)
            raise

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self._release(client_address[0])

    def _release(self, ip):
        with self._conn_lock:
            n = self._conns.get(ip, 1) - 1
            if n > 0:
                self._conns[ip] = n
            else:
                self._conns.pop(ip, None)

    def finish_request(self, request, client_address):
        if self.ssl_ctx is None:
            return self.RequestHandlerClass(request, client_address, self)
        try:
            request.settimeout(10)
            first = request.recv(1, socket.MSG_PEEK)
        except OSError:
            return
        if not first:
            return
        if first[0] != 0x16:  # pas un début de négociation TLS : simple http://
            return RedirectHandler(request, client_address, self)
        try:
            tls = self.ssl_ctx.wrap_socket(request, server_side=True)
        except (ssl.SSLError, OSError):
            return  # certificat refusé par l'appareil, connexion coupée…
        try:
            tls.settimeout(None)
            self.RequestHandlerClass(tls, client_address, self)
        finally:
            try:
                tls.shutdown(socket.SHUT_WR)  # fin d'envoi propre avant fermeture (comme en http)
            except OSError:
                pass
            try:
                tls.close()
            except OSError:
                pass


def setup_tls(args, hosts_names, hosts_ips):
    """Prépare le contexte TLS. Renvoie None en mode --http."""
    if args.http:
        return None
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.minimum_version = ssl.TLSVersion.TLSv1_2
    ctx.set_ciphers("ECDHE+AESGCM:ECDHE+CHACHA20")  # TLS 1.2 : chiffrement authentifié et confidentialité persistante seulement
    ctx.options |= ssl.OP_NO_COMPRESSION | ssl.OP_CIPHER_SERVER_PREFERENCE
    if args.cert or args.key:
        if not (args.cert and args.key):
            print("  ! --cert et --key vont ensemble (fichiers PEM du certificat et de sa clé).")
            sys.exit(1)
        ctx.load_cert_chain(args.cert, args.key)
        TLS.update(mode="fourni", cert=os.path.abspath(args.cert))
        return ctx
    print("  Préparation du certificat HTTPS…")
    info = certificats.ensure(os.path.join(DATA_DIR, "tls"), hosts_names, hosts_ips, force=args.nouveau_certificat)
    ctx.load_cert_chain(info["cert"], info["key"])
    TLS.update(mode="auto", **info)
    return ctx


def lan_addresses():
    ips = set()
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ip = info[4][0]
            if not ip.startswith("127."):
                ips.add(ip)
    except Exception:
        pass
    return sorted(ips)


def open_journal(path):
    """Messages du serveur dans un fichier, pour un service sans fenêtre. Au-delà de 5 Mo, l'ancien journal est gardé en .1."""
    path = os.path.abspath(path)
    try:
        if os.path.getsize(path) > 5 * 1024 * 1024:
            os.replace(path, path + ".1")
    except OSError:
        pass
    sys.stdout = sys.stderr = open(path, "a", encoding="utf-8", buffering=1)
    print("\n=== " + dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S") + " : démarrage du serveur ===")


def main():
    ap = argparse.ArgumentParser(description="Serveur de planning PlanTech")
    ap.add_argument("--port", type=int, default=int(os.environ.get("PORT", "8080")))
    ap.add_argument("--host", default=os.environ.get("HOST", "0.0.0.0"))
    ap.add_argument("--no-browser", action="store_true")
    ap.add_argument("--data", default=os.environ.get("PLANTECH_DATA"), help="dossier des données (défaut : ./data)")
    ap.add_argument("--http", action="store_true", help="sans chiffrement (déconseillé, réseau interne de confiance seulement)")
    ap.add_argument("--cert", help="certificat HTTPS fourni par le service informatique (fichier PEM)")
    ap.add_argument("--key", help="clé privée de ce certificat (fichier PEM)")
    ap.add_argument("--hosts", default="", help="noms ou adresses en plus pour le certificat fabriqué, séparés par des virgules")
    ap.add_argument("--nouveau-certificat", action="store_true", help="refabriquer le certificat (à réinstaller sur les appareils)")
    ap.add_argument("--hsts", action="store_true", help="demander aux navigateurs de toujours utiliser https pour ce nom")
    ap.add_argument("--journal", help="écrire les messages du serveur dans ce fichier (service sans fenêtre)")
    args = ap.parse_args()
    if args.journal:
        open_journal(args.journal)
    if args.data:
        global DATA_DIR, DB_PATH, BACKUP_DIR, SECRET_PATH, INITIAL_PW_PATH
        DATA_DIR = os.path.abspath(args.data)
        DB_PATH = os.path.join(DATA_DIR, "db.json")
        BACKUP_DIR = os.path.join(DATA_DIR, "backups")
        SECRET_PATH = os.path.join(DATA_DIR, "secret.key")
        INITIAL_PW_PATH = os.path.join(DATA_DIR, "mots-de-passe-initiaux.txt")

    print("\n  PlanTech — planning des techniciens  v" + VERSION)
    print("  " + "-" * 44)
    load_state()
    threading.Thread(target=saver_loop, daemon=True).start()
    old_pw = default_password_accounts()
    if old_pw:
        print("  ! Comptes encore sur l'ancien mot de passe commun « planning » : " + ", ".join(old_pw))
        print("    Réinitialisez-les dans Administration > Comptes (mot de passe provisoire propre à chacun).")

    global HSTS
    lan = lan_addresses() if args.host in ("0.0.0.0", "") else []
    extra = [h.strip() for h in args.hosts.split(",") if h.strip()]
    names, ips = ["localhost"], ["127.0.0.1", "::1"]
    for h in [socket.gethostname(), socket.getfqdn()] + extra + lan:
        try:
            ip = str(ipaddress.ip_address(h))
            if ip not in ips:
                ips.append(ip)
        except ValueError:
            if h and h.lower() not in names and h.lower() != "localhost.localdomain":
                names.append(h.lower())
    try:
        ctx = setup_tls(args, names, ips)
    except (OSError, ssl.SSLError, ValueError) as e:
        print(f"\n  ! HTTPS impossible : {e}")
        print("  Vérifiez les fichiers --cert / --key, ou lancez avec --http pour démarrer sans chiffrement.")
        sys.exit(1)
    HSTS = bool(args.hsts and ctx)
    try:
        srv = PlanTechServer((args.host, args.port), Handler)
    except OSError as e:
        print(f"\n  Impossible d'ouvrir le port {args.port} : {e}")
        print("  Essayez : python server.py --port 8090")
        sys.exit(1)
    srv.ssl_ctx = ctx

    scheme = "https" if ctx else "http"
    local = f"{scheme}://localhost:{args.port}"
    print(f"\n  Sur ce poste       : {local}")
    for ip in lan:
        print(f"  Depuis le réseau   : {scheme}://{ip}:{args.port}")
    if ctx and TLS.get("mode") == "auto":
        print("\n  HTTPS : certificat fabriqué sur place" + (" (nouveau)" if TLS.get("created") else "") + f", valable jusqu'au {TLS['not_after'][:10]}.")
        print("  À installer une fois sur chaque poste : " + TLS["ca"])
        print(f"    (aussi téléchargeable à l'adresse {scheme}://<adresse-du-serveur>:{args.port}/certificat)")
        print("  Empreinte SHA-256 à vérifier : " + TLS["fingerprint"])
        if TLS.get("missing"):
            print("  ! Le certificat ne couvre pas : " + ", ".join(TLS["missing"]) + " (nom ou adresse du poste changé ?)")
            print("    Relancez avec --nouveau-certificat, puis réinstallez le certificat sur les appareils.")
    elif ctx:
        print("\n  HTTPS : certificat fourni (" + TLS["cert"] + ")")
    else:
        print("\n  ! Sans chiffrement (--http) : à réserver à un réseau interne de confiance.")
    print("\n  Données : " + DB_PATH)
    if sys.stdout and sys.stdout.isatty():
        print("  Laissez cette fenêtre ouverte. Ctrl+C pour arrêter.\n")
    else:
        print("  Serveur démarré.\n")
    if not args.no_browser:
        threading.Timer(0.8, lambda: webbrowser.open(local)).start()

    def stop(signum, frame):  # arrêt demandé par le système (service) : même fin propre que Ctrl+C
        raise KeyboardInterrupt
    signal.signal(signal.SIGTERM, stop)
    try:
        srv.serve_forever(poll_interval=0.5)
    except KeyboardInterrupt:
        pass
    finally:
        print("\n  Arrêt… enregistrement de la base.")
        try:
            save_now()
        except Exception as e:
            print("  ! ", e)


if __name__ == "__main__":
    main()
