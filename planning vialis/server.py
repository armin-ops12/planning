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
INITIAL_PW_PATH = os.path.join(DATA_DIR, "mots-de-passe-initiaux.txt")
MAX_BODY = 40 * 1024 * 1024
LOG_CAP = 10000
LOG_SEND = 600
BACKUP_KEEP = 60
STATIC_EXT = {".html", ".css", ".js", ".svg", ".png", ".ico", ".jpg", ".webp", ".woff2", ".json", ".txt", ".md",
              ".webmanifest", ".apk"}  # appli mobile : manifeste d'installation et appli Android
# Seuls ces fichiers et dossiers sont servis : jamais data/, le code du serveur, android/, .git…
PUBLIC_FILES = {"index.html", "mobile.html", "manifest.webmanifest", "sw.js", "PlanTech.apk"}
PUBLIC_DIRS = {"js", "css", "assets"}
mimetypes.add_type("application/manifest+json", ".webmanifest")
mimetypes.add_type("application/vnd.android.package-archive", ".apk")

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
SUBSCRIBERS = {}  # queue.Queue -> public user
SECRET = b""
FAILED = {}  # ip -> [timestamps]
TLS = {}     # HTTPS : chemins du certificat, empreinte, mode (auto / fourni)
HSTS = False

# En-têtes de sécurité envoyés avec chaque réponse.
# CSP : seuls les fichiers du planning s'exécutent ; seule sortie autorisée : la météo (Open-Meteo).
CSP = ("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
       "font-src 'self' data:; connect-src 'self' https://api.open-meteo.com; manifest-src 'self'; worker-src 'self'; "
       "object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'")
SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Content-Security-Policy": CSP,
}


def security_headers(handler):
    for k, v in SECURITY_HEADERS.items():
        handler.send_header(k, v)
    if HSTS and TLS:
        handler.send_header("Strict-Transport-Security", "max-age=31536000")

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
        data = json.dumps(STATE, ensure_ascii=False, separators=(",", ":"))
    tmp = DB_PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    private_file(tmp)
    os.replace(tmp, DB_PATH)
    daily_backup()


def daily_backup(force=False):
    try:
        os.makedirs(BACKUP_DIR, exist_ok=True)
        name = os.path.join(BACKUP_DIR, f"db-{dt.date.today().isoformat()}.json")
        if (force or not os.path.exists(name)) and os.path.exists(DB_PATH):
            shutil.copy2(DB_PATH, name)
        files = sorted(f for f in os.listdir(BACKUP_DIR) if f.startswith("db-") and f.endswith(".json"))
        for old in files[:-BACKUP_KEEP]:
            os.remove(os.path.join(BACKUP_DIR, old))
    except Exception as e:  # une sauvegarde ratée ne doit jamais bloquer le serveur
        print("  ! sauvegarde quotidienne impossible :", e)


def saver_loop():
    while True:
        DIRTY.wait()
        time.sleep(0.4)
        DIRTY.clear()
        try:
            save_now()
        except Exception as e:
            print("  ! ERREUR d'écriture de la base :", e)
            DIRTY.set()
            time.sleep(2)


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
        with open(DB_PATH, encoding="utf-8") as f:
            STATE = migrate(json.load(f))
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
def broadcast(msg):
    data = json.dumps(msg, ensure_ascii=False)
    with LOCK:
        subs = list(SUBSCRIBERS.keys())
    for q in subs:
        try:
            q.put_nowait(data)
        except Exception:
            pass


def presence_list():
    with LOCK:
        seen, out = set(), []
        for u in SUBSCRIBERS.values():
            if u["id"] not in seen:
                seen.add(u["id"])
                out.append({"id": u["id"], "name": u["name"], "color": u.get("color")})
    return out


def broadcast_users():
    with LOCK:
        users = [public_user(u) for u in STATE["users"]]
        subs = list(SUBSCRIBERS.items())
    full = json.dumps({"type": "users", "users": users}, ensure_ascii=False)
    for q, u in subs:
        # un prestataire ne reçoit que son propre compte
        data = full if u.get("role") != "tech" else json.dumps({"type": "users", "users": [x for x in users if x["id"] == u["id"]]}, ensure_ascii=False)
        try:
            q.put_nowait(data)
        except Exception:
            pass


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
    FIELD_RULES[_k] = re.compile(r"[^<>\"'`\\]{0,60}")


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


def check_settings(st):
    for key, val in st.items():
        if isinstance(val, list):
            for x in val:
                check_fields(x, "paramètres : " + key)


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
    ref = log.get("ref") if isinstance(log.get("ref"), dict) else None
    entry = {
        "id": "l_" + secrets.token_hex(6),
        "t": now_iso(),
        "by": user.get("name") if user else "Système",
        "uid": user.get("id") if user else None,
        "kind": str(log.get("kind", "edit"))[:20],
        "text": str(log.get("text", ""))[:600],
        "ref": ref,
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
    with LOCK:
        subs = list(SUBSCRIBERS.items())
    cache = {}
    changes_scope = any(op.get("col") in ("settings", "technicians") for op in msg.get("ops") or [])
    for q, u in subs:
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
        compressed = ctype.startswith(("image/png", "image/jpeg", "image/webp", "application/vnd.android"))  # déjà compressés (APK compris)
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

    def body(self):
        self._body_read = True
        n = int(self.headers.get("Content-Length") or 0)
        if n < 0:
            raise ValueError("Longueur de requête invalide")
        if n > MAX_BODY:
            raise ValueError("Requête trop volumineuse")
        raw = self.rfile.read(n) if n else b"{}"
        return json.loads(raw.decode("utf-8") or "{}")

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
        except ValueError as e:
            return self.err(400, str(e))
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
        elif path.rstrip("/") in ("/mobile", "/m"):  # adresse courte de la version mobile
            path = "/mobile.html"
        elif path in ("/certificat", "/certificat.crt"):  # certificat de l'autorité locale, à installer sur les appareils
            return send_ca(self)
        full = public_path(path)
        if not full:
            return self.err(404, "Introuvable")
        ext = os.path.splitext(full)[1].lower()
        with open(full, "rb") as f:
            data = f.read()
        ctype = mimetypes.guess_type(full)[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype in ("application/javascript", "application/json", "image/svg+xml", "application/manifest+json"):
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

        if head == "profiles" and method == "GET":
            with LOCK:
                if not STATE.get("settings", {}).get("showProfiles", True):
                    return self.json([])
                return self.json([{k: u.get(k) for k in ("id", "username", "name", "role", "color")}
                                  for u in STATE["users"] if not u.get("disabled")])

        if head == "login" and method == "POST":
            ip = self.client_address[0]
            recent = [t for t in FAILED.get(ip, []) if t > time.time() - 600]
            if len(recent) >= 10:
                return self.err(429, "Trop de tentatives. Réessayez dans quelques minutes.")
            b = self.body()
            with LOCK:
                u = find_user(username=b.get("username", ""))
                good_pw = verify_pw(b.get("password", ""), u.get("pass") if u else DUMMY_HASH)
                ok = bool(u) and not u.get("disabled") and good_pw
                if ok and not str(u.get("pass", "")).startswith("pbkdf2$"):
                    u["pass"] = hash_pw(b.get("password", ""))
                    DIRTY.set()
            if not ok:
                FAILED[ip] = recent + [time.time()]
                if len(FAILED) > 5000:  # oublier les adresses qui n'ont plus d'échec récent
                    for k in [k for k, v in list(FAILED.items()) if not v or v[-1] < time.time() - 600]:
                        FAILED.pop(k, None)
                time.sleep(0.4)
                return self.err(401, "Identifiant ou mot de passe incorrect")
            FAILED.pop(ip, None)
            return self.json({"token": make_token(u), "user": public_user(u)})

        if head == "events" and method == "GET":
            user = self.auth((qs.get("token") or [""])[0])
            if not user:
                return self.err(401, "Session expirée")
            return self.events(user)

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
            offset = int((qs.get("offset") or ["0"])[0])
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
            return self.json({"ok": True, "rev": rev, "log": entry})

        if head == "password" and method == "POST":
            b = self.body()
            target_id = b.get("userId") or user["id"]
            new = str(b.get("new") or "")
            if len(new) < MIN_PW:
                raise ValueError(f"Le mot de passe doit contenir au moins {MIN_PW} caractères")
            with LOCK:
                target = find_user(uid=target_id)
                if not target:
                    return self.err(404, "Compte introuvable")
                if target["id"] == user["id"]:
                    if not verify_pw(str(b.get("old") or ""), target.get("pass")):
                        return self.err(403, "Mot de passe actuel incorrect")
                    target["mustChange"] = False
                elif role != "admin":
                    raise PermissionError("Réservé aux administrateurs")
                else:
                    target["mustChange"] = True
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
                b = self.body()
                username = str(b.get("username") or "").strip().lower()
                if not username or len(username) > 40:
                    raise ValueError("Identifiant invalide")
                if b.get("role") not in ROLES:
                    raise ValueError("Rôle invalide")
                check_fields({"color": b.get("color"), "techId": b.get("techId")}, "compte")
                pw = str(b.get("password") or "")
                if len(pw) < MIN_PW:
                    raise ValueError(f"Mot de passe trop court ({MIN_PW} caractères minimum)")
                with LOCK:
                    if find_user(username=username):
                        raise ValueError("Cet identifiant existe déjà")
                    nu = {"id": "u_" + secrets.token_hex(5), "username": username,
                          "name": str(b.get("name") or username)[:60], "role": b["role"],
                          "techId": b.get("techId") or None, "color": b.get("color") or "#6366f1",
                          "pass": hash_pw(pw), "mustChange": True, "tv": 0}
                    STATE["users"].append(nu)
                    add_log(user, {"kind": "user", "text": f"Compte créé : {nu['name']} ({nu['role']})"})
                DIRTY.set()
                broadcast_users()
                return self.json({"ok": True, "user": public_user(nu)})
            if uid and method == "PUT":
                b = self.body()
                with LOCK:
                    t = find_user(uid=uid)
                    if not t:
                        return self.err(404, "Compte introuvable")
                    if "role" in b and b["role"] not in ROLES:
                        raise ValueError("Rôle invalide")
                    check_fields({"color": b.get("color"), "techId": b.get("techId")}, "compte")
                    admins = [u for u in STATE["users"] if u.get("role") == "admin" and not u.get("disabled")]
                    demote = (b.get("role", t["role"]) != "admin" or b.get("disabled")) and t.get("role") == "admin"
                    if demote and len(admins) <= 1:
                        raise ValueError("Il doit rester au moins un administrateur actif")
                    for k in ("name", "role", "techId", "color", "disabled"):
                        if k in b:
                            t[k] = b[k]
                    if "username" in b:
                        nn = str(b["username"]).strip().lower()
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
            b = self.body()
            db = b.get("db")
            if not isinstance(db, dict) or not isinstance(db.get("interventions"), list) or not isinstance(db.get("technicians"), list):
                raise ValueError("Fichier de sauvegarde invalide")
            daily_backup(force=True)
            with LOCK:
                keep_users = STATE["users"]
                new_state = migrate(db)
                if not new_state.get("users"):
                    new_state["users"] = keep_users
                for u in new_state["users"]:
                    if not u.get("pass"):
                        u["pass"] = hash_pw("planning")
                        u["mustChange"] = True
                if not any(u.get("role") == "admin" for u in new_state["users"]):
                    new_state["users"] = keep_users
                STATE.clear()
                STATE.update(new_state)
                STATE["rev"] = int(STATE.get("rev", 0)) + 1
                add_log(user, {"kind": "system", "text": "Restauration complète de la base depuis une sauvegarde"})
            DIRTY.set()
            broadcast({"type": "reload"})
            return self.json({"ok": True})

        return self.err(404, "Route inconnue")

    def events(self, user):
        q = queue.Queue(maxsize=1000)
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Accel-Buffering", "no")
        security_headers(self)
        self.end_headers()
        with LOCK:
            SUBSCRIBERS[q] = public_user(user)
        broadcast({"type": "presence", "users": presence_list()})
        try:
            self.wfile.write(b"retry: 3000\n: hello\n\n")
            self.wfile.flush()
            while True:
                try:
                    msg = q.get(timeout=15)
                    self.wfile.write(("data: " + msg + "\n\n").encode("utf-8"))
                except queue.Empty:
                    self.wfile.write(b": ping\n\n")
                self.wfile.flush()
        except Exception:
            pass
        finally:
            with LOCK:
                SUBSCRIBERS.pop(q, None)
            broadcast({"type": "presence", "users": presence_list()})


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
    security_headers(h)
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
        security_headers(self)
        self.end_headers()
        drain_body(self, 64 << 10)

    do_GET = do_HEAD = do_POST = do_PUT = do_DELETE = do_OPTIONS = _go


class PlanTechServer(ThreadingHTTPServer):
    """Serveur multi-connexions. En HTTPS, le même port accepte aussi les anciennes adresses en http:// (renvoyées vers https)."""
    daemon_threads = True
    allow_reuse_address = True
    ssl_ctx = None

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
        print("  À installer une fois sur chaque ordinateur et téléphone : " + TLS["ca"])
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
