"""Tests de sécurité de PlanTech : python -m unittest tests/test_securite.py -v   (Python seul, rien à installer)

Le serveur est lancé sur une copie de l'application, dans un dossier temporaire, avec une base neuve :
les vraies données (data/) ne sont jamais lues ni modifiées. Durée : environ une minute.
"""
import base64
import hashlib
import hmac
import http.client
import json
import os
import re
import shutil
import socket
import ssl
import statistics
import subprocess
import sys
import tempfile
import threading
import time
import unittest

APP = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
S = {}  # état partagé : dossier, port, mots de passe, jetons…


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def setUpModule():
    tmp = tempfile.mkdtemp(prefix="plantech-test-")
    root = os.path.join(tmp, "app")
    os.makedirs(root)
    for d in ("js", "css", "assets"):
        shutil.copytree(os.path.join(APP, d), os.path.join(root, d))
    for f in ("index.html", "mobile.html", "manifest.webmanifest", "sw.js", "server.py", "certificats.py", "README.md"):
        shutil.copy2(os.path.join(APP, f), root)
    # fichiers sensibles factices : ils ne doivent jamais être servis
    os.makedirs(os.path.join(root, ".git"))
    with open(os.path.join(root, ".git", "config"), "w") as f:
        f.write("[core]\n")
    os.makedirs(os.path.join(root, "android"))
    with open(os.path.join(root, "android", "keystore.properties"), "w") as f:
        f.write("storePassword=secret\n")
    port = free_port()
    log = open(os.path.join(tmp, "serveur.log"), "w", encoding="utf-8")
    env = dict(os.environ, PYTHONIOENCODING="utf-8")
    proc = subprocess.Popen([sys.executable, "-B", "server.py", "--port", str(port), "--no-browser"],
                            cwd=root, stdout=log, stderr=subprocess.STDOUT, env=env)
    data = os.path.join(root, "data")
    ca = os.path.join(data, "tls", "PlanTech-certificat.crt")
    for _ in range(150):
        if os.path.exists(os.path.join(data, "mots-de-passe-initiaux.txt")) and os.path.exists(ca):
            try:
                socket.create_connection(("127.0.0.1", port), 1).close()
                break
            except OSError:
                pass
        if proc.poll() is not None:
            break
        time.sleep(0.2)
    else:
        proc.kill()
        raise RuntimeError("le serveur de test ne démarre pas")
    if proc.poll() is not None:
        raise RuntimeError("le serveur de test s'est arrêté : voir " + log.name)
    # Windows et macOS ignorent la casse des noms de fichiers : on simule ce comportement par des liens.
    links = []
    for name in ("Data", "DATA"):
        try:
            os.symlink(data, os.path.join(root, name), target_is_directory=True)
            links.append(name)
        except (OSError, NotImplementedError):
            pass
    pw = {}
    with open(os.path.join(data, "mots-de-passe-initiaux.txt"), encoding="utf-8") as f:
        for line in f:
            m = re.search(r"identifiant : (\S+)\s+mot de passe : (\S+)", line)
            if m:
                pw[m.group(1)] = m.group(2)
    with open(os.path.join(data, "secret.key"), "rb") as f:
        secret = f.read()
    S.update(tmp=tmp, root=root, data=data, port=port, proc=proc, log=log, ca=ca, pw=pw, secret=secret, links=links,
             ctx=ssl.create_default_context(cafile=ca))


def tearDownModule():
    p = S.get("proc")
    if p:
        p.terminate()
        try:
            p.wait(10)
        except subprocess.TimeoutExpired:
            p.kill()
    if S.get("log"):
        S["log"].close()
    if S.get("tmp"):
        shutil.rmtree(S["tmp"], ignore_errors=True)


# ----------------------------------------------------------------- outils
def req(method, path, body=None, token=None, headers=None, raw=None):
    c = http.client.HTTPSConnection("localhost", S["port"], context=S["ctx"], timeout=20)
    h = dict(headers or {})
    if token:
        h["Authorization"] = "Bearer " + token
    data = raw
    if body is not None:
        data = json.dumps(body).encode()
        h.setdefault("Content-Type", "application/json")
    c.request(method, path, body=data, headers=h)
    r = c.getresponse()
    out = r.read()
    c.close()
    try:
        js = json.loads(out.decode("utf-8")) if out else None
    except ValueError:
        js = None
    return r.status, dict((k.lower(), v) for k, v in r.getheaders()), out, js


def raw_https(payload, read=65536):
    """Envoie des octets bruts (en-têtes trafiqués) et renvoie la réponse brute."""
    s = socket.create_connection(("127.0.0.1", S["port"]), 10)
    t = S["ctx"].wrap_socket(s, server_hostname="localhost")
    t.sendall(payload)
    t.settimeout(10)
    out = b""
    try:
        while len(out) < read:
            chunk = t.recv(65536)
            if not chunk:
                break
            out += chunk
    except socket.timeout:
        pass
    t.close()
    return out


def login(user, password=None):
    st, _, _, js = req("POST", "/api/login", {"username": user, "password": password or S["pw"][user]})
    assert st == 200, (user, st, js)
    return js["token"], js["user"]


def forge(uid, exp, tv, secret=None):
    payload = f"{uid}|{exp}|{tv}"
    sig = hmac.new(secret or S["secret"], payload.encode(), hashlib.sha256).hexdigest()
    return base64.urlsafe_b64encode(payload.encode()).decode().rstrip("=") + "." + sig


def rdv(i, tech, name):
    return {"id": i, "techIds": [tech], "date": "2026-12-14", "time": "09:00", "span": 1, "type": "PB",
            "name": name, "address": "1 RUE DU TEST", "status": "todo"}


class SSE:
    """Écoute le flux temps réel d'un compte dans un fil séparé."""

    def __init__(self, token):
        self.buf = b""
        self.c = http.client.HTTPSConnection("localhost", S["port"], context=S["ctx"], timeout=30)
        self.c.request("GET", "/api/events?token=" + token)
        self.r = self.c.getresponse()
        self.status = self.r.status
        self.headers = dict((k.lower(), v) for k, v in self.r.getheaders())
        if self.status == 200:
            threading.Thread(target=self._run, daemon=True).start()

    def _run(self):
        try:
            while True:
                b = self.r.fp.read1(65536) if hasattr(self.r.fp, "read1") else self.r.read(1)
                if not b:
                    break
                self.buf += b
        except Exception:
            pass

    def wait_for(self, text, timeout=5):
        end = time.time() + timeout
        while time.time() < end:
            if text.encode() in self.buf:
                return True
            time.sleep(0.05)
        return False

    def close(self):
        try:
            self.c.sock.close()
        except Exception:
            pass


# ----------------------------------------------------------------- tests
class T(unittest.TestCase):
    maxDiff = None

    # --- HTTPS
    def test_01_certificat_valide(self):
        c = socket.create_connection(("127.0.0.1", S["port"]), 10)
        t = S["ctx"].wrap_socket(c, server_hostname="localhost")  # vérification de la chaîne et du nom
        self.assertIn(t.version(), ("TLSv1.2", "TLSv1.3"))
        t.close()
        c = socket.create_connection(("127.0.0.1", S["port"]), 10)
        t = S["ctx"].wrap_socket(c, server_hostname="127.0.0.1")  # l'adresse IP figure aussi dans le certificat
        t.close()

    def test_02_certificat_refuse_sans_autorite(self):
        ctx = ssl.create_default_context()  # magasin système seul : l'autorité PlanTech n'y est pas
        c = socket.create_connection(("127.0.0.1", S["port"]), 10)
        with self.assertRaises(ssl.SSLCertVerificationError):
            ctx.wrap_socket(c, server_hostname="localhost")
        c.close()

    def test_03_tls_anciens_refuses(self):
        for v in (ssl.TLSVersion.TLSv1, ssl.TLSVersion.TLSv1_1):
            ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
            ctx.check_hostname, ctx.verify_mode = False, ssl.CERT_NONE
            try:
                ctx.minimum_version = ctx.maximum_version = v
                ctx.set_ciphers("ALL:@SECLEVEL=0")
            except (ValueError, ssl.SSLError):
                continue
            c = socket.create_connection(("127.0.0.1", S["port"]), 10)
            with self.assertRaises((ssl.SSLError, OSError), msg=str(v)):
                ctx.wrap_socket(c, server_hostname="localhost")
            c.close()
        for v in (ssl.TLSVersion.TLSv1_2, ssl.TLSVersion.TLSv1_3):
            ctx = ssl.create_default_context(cafile=S["ca"])
            ctx.minimum_version = ctx.maximum_version = v
            c = socket.create_connection(("127.0.0.1", S["port"]), 10)
            t = ctx.wrap_socket(c, server_hostname="localhost")
            self.assertEqual(t.version(), v.name.replace("_", "."))
            t.close()

    def test_04_http_renvoye_vers_https(self):
        c = http.client.HTTPConnection("127.0.0.1", S["port"], timeout=10)
        c.request("GET", "/mobile?x=1", headers={"Host": "localhost:%d" % S["port"]})
        r = c.getresponse()
        self.assertEqual(r.status, 301)
        self.assertEqual(r.getheader("Location"), "https://localhost:%d/mobile?x=1" % S["port"])
        c.close()
        c = http.client.HTTPConnection("127.0.0.1", S["port"], timeout=10)
        c.request("POST", "/api/login", body=b'{"username":"armin","password":"x"}')
        r = c.getresponse()
        self.assertEqual(r.status, 308)  # un envoi en clair n'est jamais traité : renvoi sans lire le mot de passe
        c.close()

    def test_05_redirection_sans_injection(self):
        for host in ("evil.example/<script>", "a\r\nSet-Cookie: x=1", "localhost:1@evil.example"):
            s = socket.create_connection(("127.0.0.1", S["port"]), 10)
            s.sendall(b"GET / HTTP/1.1\r\nHost: " + host.encode() + b"\r\n\r\n")
            out = s.recv(65536).decode("latin-1")
            s.close()
            loc = re.search(r"Location: (\S+)", out)
            self.assertTrue(loc, out)
            self.assertNotIn("evil", loc.group(1))
            self.assertNotIn("Set-Cookie", out)
        s = socket.create_connection(("127.0.0.1", S["port"]), 10)
        s.sendall(b"GET //evil.example/x HTTP/1.1\r\nHost: localhost\r\n\r\n")
        out = s.recv(65536).decode("latin-1")
        s.close()
        self.assertNotIn("Location: https://localhost//evil", out)

    def test_06_certificat_telechargeable(self):
        with open(S["ca"], "rb") as f:
            ca = f.read()
        c = http.client.HTTPConnection("127.0.0.1", S["port"], timeout=10)
        c.request("GET", "/certificat")
        r = c.getresponse()
        self.assertEqual(r.status, 200)
        self.assertEqual(r.read(), ca)
        self.assertNotIn(b"PRIVATE KEY", ca)
        c.close()
        st, h, body, _ = req("GET", "/certificat.crt")
        self.assertEqual((st, body), (200, ca))

    def test_07_cle_autorite_jamais_enregistree(self):
        found = []
        for d, _, files in os.walk(S["data"]):
            for f in files:
                with open(os.path.join(d, f), "rb") as fh:
                    if b"PRIVATE KEY" in fh.read():
                        found.append(f)
        self.assertEqual(found, ["serveur.key"])  # seule la clé du serveur ; celle de l'autorité n'existe qu'en mémoire

    # --- en-têtes
    def test_10_entetes_de_securite(self):
        for path in ("/", "/js/app.js", "/api/ping", "/introuvable", "/api/state"):
            st, h, _, _ = req("GET", path)
            with self.subTest(path=path):
                self.assertEqual(h.get("x-content-type-options"), "nosniff")
                self.assertEqual(h.get("x-frame-options"), "DENY")
                self.assertIn("frame-ancestors 'none'", h.get("content-security-policy", ""))
                self.assertIn("script-src 'self'", h.get("content-security-policy", ""))
                self.assertNotIn("unsafe-eval", h.get("content-security-policy", ""))
                self.assertEqual(h.get("referrer-policy"), "same-origin")
                self.assertEqual(h.get("server"), "PlanTech")  # ni version de Python ni version de l'appli
                self.assertNotIn("access-control-allow-origin", h)  # aucune lecture depuis un autre site

    def test_11_pas_de_cors(self):
        st, h, _, _ = req("GET", "/api/profiles", headers={"Origin": "https://evil.example"})
        self.assertNotIn("access-control-allow-origin", h)
        st, h, _, _ = req("OPTIONS", "/api/state", headers={"Origin": "https://evil.example",
                                                           "Access-Control-Request-Method": "POST"})
        self.assertNotEqual(st, 200)
        self.assertNotIn("access-control-allow-origin", h)

    # --- fichiers
    def test_20_fichiers_publics(self):
        for path in ("/", "/mobile", "/index.html", "/mobile.html", "/js/app.js", "/js/mobile.js", "/css/app.css",
                     "/assets/icon.svg", "/manifest.webmanifest", "/sw.js"):
            with self.subTest(path=path):
                self.assertEqual(req("GET", path)[0], 200)

    def test_21_fichiers_interdits(self):
        paths = ["/data/db.json", "/data/secret.key", "/data/tls/serveur.key", "/data/tls/certificat.json",
                 "/data/mots-de-passe-initiaux.txt", "/data/backups/", "/data/",
                 "/Data/db.json", "/DATA/db.json", "/dAtA/db.json", "/%64ata/db.json", "/data%2fdb.json",
                 "/data./db.json", "/data%20/db.json", "/data%5cdb.json", "/js/../data/db.json",
                 "/js/%2e%2e/data/db.json", "/js/..%2fdata/db.json", "/js/%2e%2e%2fdata%2fdb.json",
                 "/js/%252e%252e/data/db.json", "/js/..%5c..%5cdata%5cdb.json", "/js%5c..%5cdata%5cdb.json",
                 "/server.py", "/certificats.py", "/README.md", "/.git/config", "/.git/", "/%2egit/config",
                 "/android/keystore.properties", "/index.html%00.js", "/js/app.js%00", "/js/", "/js",
                 "/etc/passwd", "//etc/passwd", "/js/../../../etc/passwd", "/C:/Windows/win.ini",
                 "/js/C:/Windows/win.ini", "/assets/../server.py", "/" + "a/" * 300 + "x.js"]
        for link in S["links"]:
            paths.append("/%s/db.json" % link)
        for path in paths:
            with self.subTest(path=path):
                st, h, body, _ = req("GET", path)
                self.assertEqual(st, 404, path)
                self.assertNotIn(b"pbkdf2", body)
                self.assertNotIn(b"PRIVATE", body)
        # requête brute (le client http.client normalise certains chemins)
        for path in (b"/js/../data/db.json", b"/Data/db.json", b"data/db.json", b"/js\\..\\data\\db.json"):
            out = raw_https(b"GET " + path + b" HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n")
            with self.subTest(raw=path):
                self.assertNotIn(b"pbkdf2", out)
                self.assertNotIn(b" 200 ", out.split(b"\r\n", 1)[0])

    def test_22_methodes(self):
        for m in ("PUT", "DELETE", "POST"):
            with self.subTest(m=m):
                self.assertEqual(req(m, "/index.html", raw=b"x")[0], 405)
        self.assertEqual(req("TRACE", "/")[0], 501)

    # --- authentification
    def test_30_api_sans_jeton(self):
        for m, path in (("GET", "/api/state"), ("GET", "/api/me"), ("GET", "/api/log"), ("POST", "/api/ops"),
                        ("POST", "/api/password"), ("GET", "/api/backup"), ("POST", "/api/restore"),
                        ("POST", "/api/users"), ("PUT", "/api/users/u_armin"), ("DELETE", "/api/users/u_jose"),
                        ("GET", "/api/events")):
            with self.subTest(path=path, m=m):
                st, _, body, _ = req(m, path, {} if m != "GET" else None)
                self.assertEqual(st, 401)
                self.assertNotIn(b"interventions", body)

    def test_31_jetons_falsifies(self):
        tok, u = login("armin")
        p, sig = tok.rsplit(".", 1)
        exp = int(time.time()) + 3600
        bad = [
            "x", "a.b", tok + "0", p + "." + "0" * 64, p + "." + sig[:-1] + ("0" if sig[-1] != "0" else "1"),
            forge("u_armin", exp, 0, secret=b"pas-le-bon-secret-" * 3),        # mauvaise clé
            base64.urlsafe_b64encode(f"u_armin|{exp + 99999999}|0".encode()).decode().rstrip("=") + "." + sig,  # charge modifiée
            forge("u_armin", int(time.time()) - 10, 0),                           # expiré
            forge("u_armin", exp, 5),                                             # ancienne version du compte
            forge("u_inexistant", exp, 0),                                        # compte inconnu
            forge("u_armin|x", exp, 0),
        ]
        for t in bad:
            with self.subTest(token=t[:40]):
                self.assertEqual(req("GET", "/api/state", token=t)[0], 401)
                self.assertEqual(req("GET", "/api/events?token=" + t)[0], 401)
        self.assertEqual(req("GET", "/api/state", token=tok)[0], 200)

    def test_32_jeton_invalide_apres_changement_de_mot_de_passe(self):
        old_tok, u = login("quentin")
        old2, _ = login("quentin")
        new_pw = "Nouveau-mdp-2026"
        st, _, _, js = req("POST", "/api/password", {"old": S["pw"]["quentin"], "new": new_pw}, token=old_tok)
        self.assertEqual(st, 200, js)
        S["pw"]["quentin"] = new_pw
        self.assertEqual(req("GET", "/api/state", token=old2)[0], 401)   # les autres appareils sont déconnectés
        self.assertEqual(req("GET", "/api/state", token=js["token"])[0], 200)

    def test_33_compte_desactive(self):
        admin, _ = login("armin")
        tok, u = login("cedric")
        st, _, _, js = req("PUT", "/api/users/u_cedric", {"disabled": True}, token=admin)
        self.assertEqual(st, 200, js)
        self.assertEqual(req("GET", "/api/state", token=tok)[0], 401)
        self.assertEqual(req("POST", "/api/login", {"username": "cedric", "password": S["pw"]["cedric"]})[0], 401)
        self.assertNotIn("cedric", [p["username"] for p in req("GET", "/api/profiles")[3]])
        req("PUT", "/api/users/u_cedric", {"disabled": False}, token=admin)
        login("armin")  # remet à zéro le compteur d'échecs

    def test_34_politique_mots_de_passe(self):
        tok, _ = login("gael")
        st, _, _, js = req("POST", "/api/password", {"old": S["pw"]["gael"], "new": "1234567"}, token=tok)
        self.assertEqual(st, 400, js)
        st, _, _, js = req("POST", "/api/password", {"old": "faux-mot-de-passe", "new": "12345678abc"}, token=tok)
        self.assertEqual(st, 403, js)
        admin, _ = login("armin")
        st, _, _, js = req("POST", "/api/users", {"username": "court", "role": "planif", "password": "abc"}, token=admin)
        self.assertEqual(st, 400, js)

    def test_35_mots_de_passe_initiaux(self):
        self.assertEqual(len(S["pw"]), 8)
        self.assertEqual(len(set(S["pw"].values())), 8)  # un mot de passe différent par compte
        for user in S["pw"]:
            with self.subTest(user=user):
                st, _, _, _ = req("POST", "/api/login", {"username": user, "password": "planning"})
                self.assertEqual(st, 401)  # l'ancien mot de passe commun ne fonctionne nulle part
        login("armin")
        st, h, body, _ = req("GET", "/api/profiles")
        self.assertNotIn(b"pass", body)  # jamais d'empreinte de mot de passe hors sauvegarde administrateur

    def test_36_enumeration_des_comptes(self):
        """Même réponse et même durée, que l'identifiant existe ou non."""
        a, b = [], []
        for _ in range(3):
            t = time.perf_counter(); r1 = req("POST", "/api/login", {"username": "armin", "password": "mauvais"}); a.append(time.perf_counter() - t)
            t = time.perf_counter(); r2 = req("POST", "/api/login", {"username": "zzinconnu", "password": "mauvais"}); b.append(time.perf_counter() - t)
            self.assertEqual((r1[0], r1[3]), (r2[0], r2[3]))
        login("armin")
        self.assertLess(abs(statistics.median(a) - statistics.median(b)), 0.15, (a, b))

    # --- droits
    def test_40_prestataire_isolation(self):
        tok, u = login("jose")
        st, _, _, s = req("GET", "/api/state", token=tok)
        self.assertEqual(st, 200)
        ids = {"t_jose", "t_jerome"}
        self.assertTrue(s["interventions"])
        for col in ("interventions", "extraSlots"):
            for it in s[col]:
                self.assertTrue(set(it.get("techIds") or []) & ids, it)
        for col in ("decos", "blocks"):
            for it in s[col]:
                self.assertIn(it.get("techId"), ids)
        self.assertEqual([x["id"] for x in s["users"]], ["u_jose"])  # ni la liste des comptes…
        self.assertEqual(s["log"], [])                                # …ni l'historique
        self.assertEqual(req("GET", "/api/log", token=tok)[3], {"items": [], "total": 0})
        for x in s["users"]:
            self.assertNotIn("pass", x)

    def test_41_prestataire_lecture_seule(self):
        tok, u = login("jose")
        for col in ("interventions", "decos", "blocks", "memos", "technicians", "extraSlots", "settings", "users", "log"):
            with self.subTest(col=col):
                op = {"op": "set", "col": col, "item": {}} if col == "settings" else {"op": "put", "col": col, "item": rdv("i_x", "t_jose", "X")}
                st, _, _, js = req("POST", "/api/ops", {"ops": [op]}, token=tok)
                self.assertEqual(st, 403, js)
        for m, path, body in (("GET", "/api/backup", None), ("POST", "/api/restore", {"db": {}}),
                              ("POST", "/api/users", {"username": "pirate", "role": "admin", "password": "12345678"}),
                              ("PUT", "/api/users/u_jose", {"role": "admin"}),
                              ("POST", "/api/password", {"userId": "u_armin", "new": "12345678"})):
            with self.subTest(path=path, m=m):
                self.assertEqual(req(m, path, body, token=tok)[0], 403)
        st, _, _, s = req("GET", "/api/state", token=login("armin")[0])
        self.assertEqual([x["role"] for x in s["users"] if x["id"] == "u_jose"], ["tech"])

    def test_42_planificateur_limites(self):
        tok, u = login("antonin")
        for col, op in (("technicians", {"op": "put", "col": "technicians", "item": {"id": "t_x"}}),
                        ("settings", {"op": "set", "col": "settings", "item": {}}),
                        ("users", {"op": "put", "col": "users", "item": {"id": "u_x", "role": "admin"}})):
            with self.subTest(col=col):
                self.assertEqual(req("POST", "/api/ops", {"ops": [op]}, token=tok)[0], 403)
        for m, path, body in (("GET", "/api/backup", None), ("POST", "/api/restore", {"db": {}}),
                              ("POST", "/api/users", {"username": "pirate", "role": "admin", "password": "12345678"}),
                              ("PUT", "/api/users/u_antonin", {"role": "admin"}),
                              ("DELETE", "/api/users/u_jose", None),
                              ("POST", "/api/password", {"userId": "u_armin", "new": "12345678"})):
            with self.subTest(path=path, m=m):
                self.assertEqual(req(m, path, body, token=tok)[0], 403)
        # tout ou rien : une liste qui contient une opération interdite n'applique rien
        ops = [{"op": "put", "col": "interventions", "item": rdv("i_mix", "t_armin", "MELANGE")},
               {"op": "put", "col": "technicians", "item": {"id": "t_x"}}]
        self.assertEqual(req("POST", "/api/ops", {"ops": ops}, token=tok)[0], 403)
        st, _, _, s = req("GET", "/api/state", token=tok)
        self.assertNotIn("i_mix", [x["id"] for x in s["interventions"]])
        # ce qui est permis fonctionne
        st, _, _, js = req("POST", "/api/ops", {"ops": [ops[0]]}, token=tok)
        self.assertEqual(st, 200, js)
        req("POST", "/api/ops", {"ops": [{"op": "del", "col": "interventions", "id": "i_mix"}]}, token=tok)

    def test_43_temps_reel_isolation(self):
        jose, _ = login("jose")
        planif, _ = login("loic")
        ev = SSE(jose)
        try:
            self.assertEqual(ev.status, 200)
            self.assertIn("default-src 'self'", ev.headers.get("content-security-policy", ""))
            self.assertTrue(ev.wait_for("hello"))
            req("POST", "/api/ops", {"ops": [{"op": "put", "col": "interventions", "item": rdv("i_secret", "t_armin", "NOM-CACHE-AU-PRESTA")}],
                                     "log": {"text": "TEXTE-DU-JOURNAL"}}, token=planif)
            req("POST", "/api/ops", {"ops": [{"op": "put", "col": "interventions", "item": rdv("i_visible", "t_jose", "NOM-VISIBLE")}]}, token=planif)
            self.assertTrue(ev.wait_for("NOM-VISIBLE"))
            self.assertTrue(ev.wait_for("i_secret"))           # reçu seulement comme suppression…
            self.assertNotIn(b"NOM-CACHE-AU-PRESTA", ev.buf)    # …sans son contenu
            self.assertNotIn(b"TEXTE-DU-JOURNAL", ev.buf)
            req("POST", "/api/users", {"username": "nouveau", "name": "COMPTE-NOUVEAU", "role": "planif", "password": "abcdefgh1"}, token=login("armin")[0])
            time.sleep(0.5)
            self.assertNotIn(b"COMPTE-NOUVEAU", ev.buf)          # la liste des comptes ne fuit pas
        finally:
            ev.close()
            req("POST", "/api/ops", {"ops": [{"op": "del", "col": "interventions", "id": "i_secret"},
                                             {"op": "del", "col": "interventions", "id": "i_visible"}]}, token=planif)

    def test_44_element_mal_forme(self):
        planif, _ = login("loic")
        for i, tids in enumerate((5, "t_jose", None, [{"x": 1}], [["t_jose"]])):
            it = rdv("i_bad%d" % i, "t_jose", "BAD")
            it["techIds"] = tids
            req("POST", "/api/ops", {"ops": [{"op": "put", "col": "interventions", "item": it}]}, token=planif)
        jose, _ = login("jose")
        st, _, _, s = req("GET", "/api/state", token=jose)
        self.assertEqual(st, 200)  # un élément abîmé ne bloque pas la vue des prestataires
        self.assertFalse([x for x in s["interventions"] if x["id"].startswith("i_bad")])
        req("POST", "/api/ops", {"ops": [{"op": "del", "col": "interventions", "id": "i_bad%d" % i} for i in range(5)]}, token=planif)

    def test_45_champs_techniques_filtres(self):
        """Identifiants, couleurs, codes et dates sont recopiés dans les pages : aucun caractère HTML accepté."""
        planif, _ = login("loic")
        admin, _ = login("armin")
        evil = 'x" onmouseover="alert(1)'
        cases = [
            (planif, {"op": "put", "col": "interventions", "item": dict(rdv("i_ok", "t_jose", "X"), id=evil)}),
            (planif, {"op": "put", "col": "interventions", "item": dict(rdv("i_ok", "t_jose", "X"), status="<svg onload=alert(1)>")}),
            (planif, {"op": "put", "col": "interventions", "item": dict(rdv("i_ok", "t_jose", "X"), type='"><img src=x>')}),
            (planif, {"op": "put", "col": "interventions", "item": dict(rdv("i_ok", "t_jose", "X"), date="2026-12-14<x")}),
            (planif, {"op": "put", "col": "interventions", "item": dict(rdv("i_ok", "t_jose", "X"), time="9h<x>")}),
            (planif, {"op": "put", "col": "interventions", "item": dict(rdv("i_ok", "t_jose", "X"), techIds=[evil])}),
            (planif, {"op": "put", "col": "memos", "item": {"id": "m_x", "text": "x", "color": "red;}</style><script>"}}),
            (planif, {"op": "del", "col": "interventions", "id": evil}),
            (admin, {"op": "put", "col": "technicians", "item": {"id": "t_x", "name": "x", "color": evil}}),
        ]
        st0 = req("GET", "/api/state", token=admin)[3]
        bad_settings = json.loads(json.dumps(st0["settings"]))
        bad_settings["types"].append({"code": "Z", "label": "z", "color": evil})
        cases.append((admin, {"op": "set", "col": "settings", "item": bad_settings}))
        for tok, op in cases:
            with self.subTest(op=json.dumps(op)[:90]):
                st, _, _, js = req("POST", "/api/ops", {"ops": [op]}, token=tok)
                self.assertEqual(st, 400, js)
        st, _, _, js = req("POST", "/api/users", {"username": "couleur", "role": "planif", "password": "abcdefgh1", "color": evil}, token=admin)
        self.assertEqual(st, 400, js)
        # le texte libre (noms, adresses, notes) reste accepté tel quel : c'est l'affichage qui le neutralise
        it = dict(rdv("i_txt", "t_jose", '<b>Nom</b> & "guillemets"'), notes="<script>alert(1)</script>")
        st, _, _, js = req("POST", "/api/ops", {"ops": [{"op": "put", "col": "interventions", "item": it}]}, token=planif)
        self.assertEqual(st, 200, js)
        req("POST", "/api/ops", {"ops": [{"op": "del", "col": "interventions", "id": "i_txt"}]}, token=planif)

    # --- entrées
    def test_50_entrees_invalides(self):
        tok, _ = login("antonin")
        cases = [
            ("json cassé", b"{pas du json", {}),
            ("liste vide", json.dumps({"ops": []}).encode(), {}),
            ("pas une liste", json.dumps({"ops": "x"}).encode(), {}),
            ("opération inconnue", json.dumps({"ops": [{"op": "drop", "col": "interventions"}]}).encode(), {}),
            ("identifiant trop long", json.dumps({"ops": [{"op": "put", "col": "interventions", "item": {"id": "x" * 81}}]}).encode(), {}),
            ("trop d'opérations", json.dumps({"ops": [{"op": "del", "col": "interventions", "id": "z"}] * 2001}).encode(), {}),
            ("utf-8 invalide", b'{"ops": "\xff\xfe"}', {}),
        ]
        for name, raw, h in cases:
            with self.subTest(name):
                st, _, _, js = req("POST", "/api/ops", token=tok, raw=raw, headers=dict(h, **{"Content-Type": "application/json"}))
                self.assertEqual(st, 400, js)
        for cl in (b"-5", b"abc", b"999999999999"):
            with self.subTest(content_length=cl):
                out = raw_https(b"POST /api/ops HTTP/1.1\r\nHost: localhost\r\nAuthorization: Bearer " + tok.encode() +
                                b"\r\nContent-Length: " + cl + b"\r\nConnection: close\r\n\r\n{}")
                # longueur illisible → 400 ; longueur démesurée → 413 (« trop volumineuse »), sans rien lire
                self.assertRegex(out.split(b"\r\n", 1)[0], rb" 4(00|13) ", out[:200])
        self.assertEqual(req("GET", "/api/log?offset=abc", token=tok)[0], 400)
        self.assertEqual(req("GET", "/api/inconnue", token=tok)[0], 404)
        self.assertEqual(req("GET", "/api/ping")[0], 200)  # le serveur tient toujours

    def test_51_connexion_muette_fermee(self):
        s = socket.create_connection(("127.0.0.1", S["port"]), 30)
        t = time.time()
        self.assertEqual(s.recv(10), b"")  # le serveur coupe une connexion qui n'envoie rien (attaque « slowloris »)
        self.assertLess(time.time() - t, 20)
        s.close()

    # --- fichiers de données
    @unittest.skipIf(os.name == "nt", "droits Unix")
    def test_60_droits_des_fichiers(self):
        for rel in ("secret.key", "db.json", "mots-de-passe-initiaux.txt", os.path.join("tls", "serveur.key")):
            with self.subTest(rel):
                self.assertEqual(oct(os.stat(os.path.join(S["data"], rel)).st_mode & 0o777), "0o600")

    def test_61_empreintes_robustes(self):
        with open(os.path.join(S["data"], "db.json"), encoding="utf-8") as f:
            db = json.load(f)
        for u in db["users"]:
            self.assertRegex(u["pass"], r"^pbkdf2\$200000\$[0-9a-f]{32}\$[0-9a-f]{64}$")
        self.assertEqual(len(S["secret"]), 48)

    # --- en dernier : blocage après 10 échecs
    def test_99_blocage_apres_10_echecs(self):
        login("armin")
        codes = [req("POST", "/api/login", {"username": "armin", "password": "essai%d" % i})[0] for i in range(10)]
        self.assertEqual(codes, [401] * 10)
        st, _, _, js = req("POST", "/api/login", {"username": "armin", "password": S["pw"]["armin"]})
        self.assertEqual(st, 429, js)  # même le bon mot de passe est refusé pendant 10 minutes


if __name__ == "__main__":
    unittest.main(verbosity=2)
