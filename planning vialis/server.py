#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
PlanTech — serveur de planning partagé
=======================================
Python 3.8+ uniquement, AUCUNE dépendance à installer.

    python server.py                 -> http://localhost:8080
    python server.py --port 9000     -> autre port
    python server.py --no-browser    -> ne pas ouvrir le navigateur

Les données sont stockées dans ./data/db.json (sauvegarde automatique quotidienne
dans ./data/backups, 60 jours conservés). Les autres postes du réseau peuvent se
connecter via l'adresse affichée au démarrage (http://<ip-du-poste>:8080).
"""
import argparse
import base64
import datetime as dt
import gzip
import hashlib
import hmac
import json
import mimetypes
import os
import queue
import secrets
import shutil
import socket
import sys
import threading
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlparse

VERSION = "1.0.0"
ROOT = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(ROOT, "data")
DB_PATH = os.path.join(DATA_DIR, "db.json")
BACKUP_DIR = os.path.join(DATA_DIR, "backups")
SECRET_PATH = os.path.join(DATA_DIR, "secret.key")
SEED_PATH = os.path.join(ROOT, "js", "seed.js")

TOKEN_DAYS = 30
MAX_BODY = 40 * 1024 * 1024
LOG_CAP = 10000
LOG_SEND = 600
BACKUP_KEEP = 60
STATIC_EXT = {".html", ".css", ".js", ".svg", ".png", ".ico", ".jpg", ".webp", ".woff2", ".json", ".txt", ".md",
              ".webmanifest", ".apk"}  # appli mobile : manifeste d'installation et appli Android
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
    for u in seed["users"]:
        u = dict(u)
        pw = u.pop("password", "planning")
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


def save_now():
    with LOCK:
        data = json.dumps(STATE, ensure_ascii=False, separators=(",", ":"))
    tmp = DB_PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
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
    if os.path.exists(DB_PATH):
        with open(DB_PATH, encoding="utf-8") as f:
            STATE = migrate(json.load(f))
        print(f"  Base chargée : {len(STATE['interventions'])} interventions, {len(STATE['users'])} comptes")
    else:
        STATE = make_initial_state()
        save_now()
        print("  Nouvelle base créée avec les données de départ (data/db.json)")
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
            continue
        if kind == "put":
            it = op.get("item")
            if not isinstance(it, dict) or not isinstance(it.get("id"), str) or not (0 < len(it["id"]) <= 80):
                raise ValueError("Élément invalide")
        elif kind == "del":
            if not isinstance(op.get("id"), str):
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
        return any(t in ids for t in (it.get("techIds") or []))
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
class Handler(BaseHTTPRequestHandler):
    server_version = "PlanTech/" + VERSION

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
        self.send_header("X-Content-Type-Options", "nosniff")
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
        n = int(self.headers.get("Content-Length") or 0)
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
        rel = unquote(path).lstrip("/").replace("\\", "/")
        if rel.startswith("data/") or ".." in rel or rel.startswith("."):
            return self.err(404, "Introuvable")
        full = os.path.realpath(os.path.join(ROOT, rel))
        ext = os.path.splitext(full)[1].lower()
        if not full.startswith(ROOT + os.sep) or ext not in STATIC_EXT or not os.path.isfile(full):
            return self.err(404, "Introuvable")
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
                ok = bool(u) and not u.get("disabled") and verify_pw(b.get("password", ""), u.get("pass"))
                if ok and not str(u.get("pass", "")).startswith("pbkdf2$"):
                    u["pass"] = hash_pw(b.get("password", ""))
                    DIRTY.set()
            if not ok:
                FAILED[ip] = recent + [time.time()]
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
            if len(new) < 4:
                raise ValueError("Le mot de passe doit contenir au moins 4 caractères")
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
                pw = str(b.get("password") or "")
                if len(pw) < 4:
                    raise ValueError("Mot de passe trop court (4 caractères minimum)")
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


def main():
    ap = argparse.ArgumentParser(description="Serveur de planning PlanTech")
    ap.add_argument("--port", type=int, default=int(os.environ.get("PORT", "8080")))
    ap.add_argument("--host", default=os.environ.get("HOST", "0.0.0.0"))
    ap.add_argument("--no-browser", action="store_true")
    ap.add_argument("--data", default=os.environ.get("PLANTECH_DATA"), help="dossier des données (défaut : ./data)")
    args = ap.parse_args()
    if args.data:
        global DATA_DIR, DB_PATH, BACKUP_DIR, SECRET_PATH
        DATA_DIR = os.path.abspath(args.data)
        DB_PATH = os.path.join(DATA_DIR, "db.json")
        BACKUP_DIR = os.path.join(DATA_DIR, "backups")
        SECRET_PATH = os.path.join(DATA_DIR, "secret.key")

    print("\n  PlanTech — planning des techniciens  v" + VERSION)
    print("  " + "-" * 44)
    load_state()
    threading.Thread(target=saver_loop, daemon=True).start()

    ThreadingHTTPServer.daemon_threads = True
    ThreadingHTTPServer.allow_reuse_address = True
    try:
        srv = ThreadingHTTPServer((args.host, args.port), Handler)
    except OSError as e:
        print(f"\n  Impossible d'ouvrir le port {args.port} : {e}")
        print("  Essayez : python server.py --port 8090")
        sys.exit(1)

    local = f"http://localhost:{args.port}"
    print(f"\n  Sur ce poste       : {local}")
    if args.host in ("0.0.0.0", ""):
        for ip in lan_addresses():
            print(f"  Depuis le réseau   : http://{ip}:{args.port}")
    print("\n  Données : " + DB_PATH)
    print("  Laissez cette fenêtre ouverte. Ctrl+C pour arrêter.\n")
    if not args.no_browser:
        threading.Timer(0.8, lambda: webbrowser.open(local)).start()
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
