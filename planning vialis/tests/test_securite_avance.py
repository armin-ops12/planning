"""Tests de sécurité, deuxième série : python -m unittest tests/test_securite_avance.py -v   (Python seul)

Complète tests/test_securite.py (même principe : copie de l'application dans un dossier temporaire, base neuve,
les vraies données ne sont jamais touchées). Thèmes :
  A. connexion et sessions : blocage des essais, jetons révoqués, flux temps réel coupé, mots de passe faibles
  B. robustesse : requêtes énormes ou mal formées, connexions en masse, fuzzing, écritures simultanées, arrêt brutal
  C. contrôle des données : journal, comptes, restauration d'une sauvegarde, collections interdites
  D. transport : cookies, CSRF, cache, messages d'erreur, chiffrements, certificats, clés RSA, HSTS, certificat fourni
  F. contrôles du code : secrets, fichiers ignorés par Git, code dynamique, appli Android
Durée : deux à trois minutes. Certains essais utilisent des adresses 127.0.0.x différentes (Linux, Windows) pour
que les blocages d'un essai ne gênent pas les autres.
"""
import base64
import hashlib
import json
import math
import os
import random
import re
import secrets
import shutil
import socket
import ssl
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import http.client

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import test_securite as base  # noqa: E402  (outils communs : serveur de test, requêtes, flux temps réel)
from test_securite import APP, S, SSE, login, raw_https, rdv, req  # noqa: E402

setUpModule = base.setUpModule
tearDownModule = base.tearDownModule
OPENSSL = shutil.which("openssl")


# ----------------------------------------------------------------- outils
def can_bind(ip):
    try:
        with socket.socket() as s:
            s.bind((ip, 0))
        return True
    except OSError:
        return False


def call(method, path, body=None, token=None, headers=None, raw=None, src=None, port=None, ctx=None, timeout=20):
    """Comme req(), avec une adresse de départ au choix (src) et un autre serveur (port, ctx)."""
    c = http.client.HTTPSConnection("127.0.0.1", port or S["port"], context=ctx or S["ctx"], timeout=timeout,
                                    source_address=(src, 0) if src else None)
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


def try_login(user, password, src):
    return call("POST", "/api/login", {"username": user, "password": password}, src=src)[0]


def admin():
    return login("armin")[0]


_n = [0]


def new_user(role="planif", pw="Cheval-Bleu-29", **extra):
    """Crée un compte de test et renvoie (id, identifiant, mot de passe)."""
    _n[0] += 1
    username = "essai%d-%s" % (_n[0], secrets.token_hex(2))
    st, _, _, js = req("POST", "/api/users", dict({"username": username, "role": role, "password": pw}, **extra), token=admin())
    assert st == 200, js
    return js["user"]["id"], username, pw


def alive():
    return req("GET", "/api/ping")[0] == 200


def tls_socket(timeout=10, src=None):
    s = socket.create_connection(("127.0.0.1", S["port"]), timeout, source_address=(src, 0) if src else None)
    return S["ctx"].wrap_socket(s, server_hostname="localhost")


def read_all(t, limit=1 << 20):
    out = b""
    try:
        while len(out) < limit:
            b = t.recv(65536)
            if not b:
                break
            out += b
    except (socket.timeout, ssl.SSLError, OSError):
        pass
    return out


class Flux(SSE):
    """Flux temps réel qui signale sa fermeture par le serveur."""

    def __init__(self, token):
        self.closed = False
        super().__init__(token)

    def _run(self):
        try:
            super()._run()
        finally:
            self.closed = True

    def wait_closed(self, timeout=6):
        end = time.time() + timeout
        while time.time() < end and not self.closed:
            time.sleep(0.05)
        return self.closed


def copy_app(dest):
    root = os.path.join(dest, "app")
    os.makedirs(root)
    for d in ("js", "css", "assets"):
        shutil.copytree(os.path.join(APP, d), os.path.join(root, d))
    for f in ("index.html", "mobile.html", "manifest.webmanifest", "sw.js", "server.py", "certificats.py"):
        shutil.copy2(os.path.join(APP, f), root)
    return root


class Serveur:
    """Second serveur, dans son propre dossier : pour les essais qui l'arrêtent ou changent ses options."""

    def __init__(self, *args):
        self.tmp = tempfile.mkdtemp(prefix="plantech-test2-")
        self.root = copy_app(self.tmp)
        self.data = os.path.join(self.root, "data")
        self.port = base.free_port()
        self.args = list(args)
        self.proc = None
        self.ctx = None

    def start(self, timeout=40):
        self.logpath = os.path.join(self.tmp, "serveur-%d.log" % time.time_ns())
        self.log = open(self.logpath, "w", encoding="utf-8")
        self.proc = subprocess.Popen([sys.executable, "-B", "server.py", "--port", str(self.port), "--no-browser"] + self.args,
                                     cwd=self.root, stdout=self.log, stderr=subprocess.STDOUT,
                                     env=dict(os.environ, PYTHONIOENCODING="utf-8"))
        end = time.time() + timeout
        while time.time() < end:
            if self.proc.poll() is not None:
                return False
            try:
                socket.create_connection(("127.0.0.1", self.port), 1).close()
                ca = os.path.join(self.data, "tls", "PlanTech-certificat.crt")
                if os.path.exists(ca):
                    self.ctx = ssl.create_default_context(cafile=ca)
                return True
            except OSError:
                time.sleep(0.2)
        return False

    def passwords(self):
        pw = {}
        with open(os.path.join(self.data, "mots-de-passe-initiaux.txt"), encoding="utf-8") as f:
            for line in f:
                m = re.search(r"identifiant : (\S+)\s+mot de passe : (\S+)", line)
                if m:
                    pw[m.group(1)] = m.group(2)
        return pw

    def call(self, *a, **k):
        return call(*a, port=self.port, ctx=self.ctx, **k)

    def output(self):
        self.log.flush()
        with open(self.logpath, encoding="utf-8", errors="replace") as f:
            return f.read()

    def stop(self, kill=False):
        if self.proc and self.proc.poll() is None:
            (self.proc.kill if kill else self.proc.terminate)()
            try:
                self.proc.wait(15)
            except subprocess.TimeoutExpired:
                self.proc.kill()
                self.proc.wait(5)
        if getattr(self, "log", None):
            self.log.close()

    def cleanup(self):
        self.stop(kill=True)
        shutil.rmtree(self.tmp, ignore_errors=True)


HTML_CHARS = re.compile(r"[<>\"'`]")


# ======================================================================= A. connexion et sessions
class A_Sessions(unittest.TestCase):
    maxDiff = None

    def setUp(self):
        if not can_bind("127.0.0.11"):
            self.skipTest("adresses 127.0.0.x indisponibles sur ce système")

    def test_a01_blocage_non_contournable_avec_son_propre_compte(self):
        """9 essais sur « armin », une connexion réussie à son propre compte, puis on continue : toujours bloqué au 10e."""
        ip = "127.0.0.11"
        self.assertEqual([try_login("armin", "faux%d" % i, ip) for i in range(9)], [401] * 9)
        self.assertEqual(try_login("gael", S["pw"]["gael"], ip), 200)  # connexion réussie au compte de l'attaquant
        self.assertEqual([try_login("armin", "encore%d" % i, ip) for i in range(3)], [401, 429, 429])
        self.assertEqual(try_login("armin", S["pw"]["armin"], ip), 429)
        self.assertEqual(try_login("armin", S["pw"]["armin"], "127.0.0.12"), 200)  # le vrai titulaire, ailleurs, n'est pas gêné

    def test_a02_entetes_de_proxy_ignores(self):
        """X-Forwarded-For & co. ne permettent pas de se faire passer pour une autre adresse."""
        ip = "127.0.0.13"
        codes = []
        for i in range(11):
            fake = "10.%d.%d.%d" % (i, i, i)
            st = call("POST", "/api/login", {"username": "quentin", "password": "faux%d" % i}, src=ip,
                      headers={"X-Forwarded-For": fake, "X-Real-IP": fake, "Forwarded": "for=" + fake, "Client-IP": fake})[0]
            codes.append(st)
        self.assertEqual(codes, [401] * 10 + [429])

    def test_a03_blocage_insensible_a_la_casse(self):
        ip = "127.0.0.14"
        codes = [try_login(u, "faux", ip) for u in ["ANTONIN"] * 4 + [" Antonin "] * 3 + ["antonin"] * 3]
        self.assertEqual(codes, [401] * 10)
        self.assertEqual(try_login("antonin", S["pw"]["antonin"], ip), 429)

    def test_a04_essais_sur_de_nombreux_comptes_limites(self):
        """Pulvérisation : un même poste qui essaie beaucoup d'identifiants est bloqué, quel que soit le compte visé."""
        ip = "127.0.0.15"
        codes = [try_login("inconnu%d" % i, "planning", ip) for i in range(30)]
        self.assertEqual(set(codes), {401})
        self.assertEqual(try_login("cedric", S["pw"]["cedric"], ip), 429)

    def test_a05_ancien_mot_de_passe_essais_limites(self):
        """Avec une session volée, on ne peut pas deviner l'ancien mot de passe à l'infini pour le changer."""
        ip = "127.0.0.16"
        uid, user, pw = new_user()
        st, _, _, js = call("POST", "/api/login", {"username": user, "password": pw}, src=ip)
        tok = js["token"]
        codes = [call("POST", "/api/password", {"old": "devine%d" % i, "new": "Nouveau-Secret-77"}, token=tok, src=ip)[0]
                 for i in range(10)]
        self.assertEqual(codes, [403] * 10)
        st, _, _, js = call("POST", "/api/password", {"old": pw, "new": "Nouveau-Secret-77"}, token=tok, src=ip)
        self.assertEqual(st, 429, js)

    def test_a06_jeton_invalide_apres_changement_de_role(self):
        uid, user, pw = new_user("planif")
        tok = login(user, pw)[0]
        self.assertEqual(req("GET", "/api/state", token=tok)[0], 200)
        self.assertEqual(req("PUT", "/api/users/" + uid, {"role": "tech"}, token=admin())[0], 200)
        self.assertEqual(req("GET", "/api/state", token=tok)[0], 401)
        st, _, _, js = req("POST", "/api/ops", {"ops": [{"op": "put", "col": "interventions", "item": rdv("i_r", "t_armin", "X")}]}, token=tok)
        self.assertEqual(st, 401)
        tok2, u = login(user, pw)
        self.assertEqual(u["role"], "tech")

    def test_a07_jeton_invalide_apres_suppression_du_compte(self):
        uid, user, pw = new_user("planif")
        tok = login(user, pw)[0]
        self.assertEqual(req("DELETE", "/api/users/" + uid, token=admin())[0], 200)
        self.assertEqual(req("GET", "/api/state", token=tok)[0], 401)
        self.assertEqual(req("GET", "/api/events?token=" + tok)[0], 401)
        self.assertEqual(try_login(user, pw, "127.0.0.17"), 401)

    def test_a08_reinitialisation_par_un_administrateur(self):
        uid, user, pw = new_user("planif")
        t1, t2 = login(user, pw)[0], login(user, pw)[0]
        st, _, _, js = req("POST", "/api/password", {"userId": uid, "new": "Provisoire-4821"}, token=admin())
        self.assertEqual(st, 200, js)
        self.assertIsNone(js["token"])  # l'administrateur ne reçoit pas de session au nom de l'autre compte
        for t in (t1, t2):
            self.assertEqual(req("GET", "/api/state", token=t)[0], 401)
        self.assertEqual(try_login(user, pw, "127.0.0.18"), 401)
        tok, u = login(user, "Provisoire-4821")
        self.assertTrue(u["mustChange"])  # à remplacer à la prochaine connexion

    def test_a09_flux_temps_reel_coupe_si_compte_desactive(self):
        uid, user, pw = new_user("planif")
        ev = Flux(login(user, pw)[0])
        try:
            self.assertEqual(ev.status, 200)
            self.assertTrue(ev.wait_for("hello"))
            self.assertEqual(req("PUT", "/api/users/" + uid, {"disabled": True}, token=admin())[0], 200)
            self.assertTrue(ev.wait_closed(6), "le flux d'un compte désactivé reste ouvert")
            req("POST", "/api/ops", {"ops": [{"op": "put", "col": "interventions", "item": rdv("i_apres", "t_armin", "APRES-DESACTIVATION")}]},
                token=login("loic")[0])
            time.sleep(0.6)
            self.assertNotIn(b"APRES-DESACTIVATION", ev.buf)
        finally:
            ev.close()
            req("POST", "/api/ops", {"ops": [{"op": "del", "col": "interventions", "id": "i_apres"}]}, token=login("loic")[0])

    def test_a10_flux_temps_reel_coupe_si_role_abaisse(self):
        """Un planificateur devenu prestataire ne doit plus recevoir le planning complet en direct."""
        uid, user, pw = new_user("planif")
        ev = Flux(login(user, pw)[0])
        planif = login("loic")[0]
        try:
            self.assertTrue(ev.wait_for("hello"))
            self.assertEqual(req("PUT", "/api/users/" + uid, {"role": "tech"}, token=admin())[0], 200)
            time.sleep(0.3)
            req("POST", "/api/ops", {"ops": [{"op": "put", "col": "interventions", "item": rdv("i_role", "t_armin", "SECRET-APRES-ROLE")}]}, token=planif)
            time.sleep(1)
            self.assertNotIn(b"SECRET-APRES-ROLE", ev.buf)
            self.assertTrue(ev.wait_closed(6))
        finally:
            ev.close()
            req("POST", "/api/ops", {"ops": [{"op": "del", "col": "interventions", "id": "i_role"}]}, token=planif)

    def test_a11_presence_cachee_aux_prestataires(self):
        """Un prestataire ne voit pas la liste des comptes : il ne doit pas non plus voir qui est connecté."""
        jose = Flux(login("jose")[0])
        other = Flux(login("loic")[0])
        try:
            self.assertTrue(jose.wait_for("hello"))
            self.assertTrue(other.wait_for("hello"))
            time.sleep(0.6)
            self.assertIn(b"u_jose", other.buf)  # les comptes internes voient bien la présence
            self.assertNotIn(b"u_loic", jose.buf)
        finally:
            jose.close()
            other.close()

    def test_a12_jeton_accepte_seulement_dans_l_entete(self):
        tok = login("loic")[0]
        self.assertEqual(req("GET", "/api/state?token=" + tok)[0], 401)  # pas dans l'adresse (sauf flux temps réel)
        for cookie in ("token=" + tok, "Authorization=Bearer " + tok, "plantech.session=" + tok):
            self.assertEqual(req("GET", "/api/state", headers={"Cookie": cookie})[0], 401)
        self.assertEqual(req("GET", "/api/state", headers={"Authorization": "Basic " + base64.b64encode(b"loic:x").decode()})[0], 401)
        self.assertEqual(req("GET", "/api/state", headers={"Authorization": "Bearer " + tok})[0], 200)

    def test_a13_aucune_empreinte_dans_les_reponses(self):
        adm = admin()
        uid, user, pw = new_user("planif")
        responses = [
            req("POST", "/api/login", {"username": user, "password": pw}),
            req("GET", "/api/me", token=adm),
            req("GET", "/api/state", token=adm),
            req("GET", "/api/profiles"),
            req("PUT", "/api/users/" + uid, {"name": "Renommé"}, token=adm),
            req("POST", "/api/password", {"userId": uid, "new": "Autre-Secret-55"}, token=adm),
        ]
        for st, h, body, js in responses:
            self.assertNotIn(b"pbkdf2", body)
            self.assertNotIn(b'"pass"', body)

    def test_a14_mots_de_passe_trop_faibles_refuses(self):
        adm = admin()
        for pw in ("12345678", "123456789", "azertyuiop", "motdepasse", "password1", "planning1", "aaaaaaaaaa", "x" * 300):
            with self.subTest(pw=pw[:20]):
                st, _, _, js = req("POST", "/api/users", {"username": "faible-" + secrets.token_hex(2), "role": "planif", "password": pw}, token=adm)
                self.assertEqual(st, 400, js)
        st, _, _, js = req("POST", "/api/users", {"username": "meme-nom", "role": "planif", "password": "meme-nom"}, token=adm)
        self.assertEqual(st, 400, js)  # identique à l'identifiant
        uid, user, pw = new_user("planif")
        tok = login(user, pw)[0]
        st, _, _, js = req("POST", "/api/password", {"old": pw, "new": "azertyuiop"}, token=tok)
        self.assertEqual(st, 400, js)
        st, _, _, js = req("POST", "/api/password", {"old": pw, "new": "Grand-Vent-Ouest-31"}, token=tok)
        self.assertEqual(st, 200, js)

    def test_a15_mot_de_passe_avec_accents(self):
        uid, user, pw = new_user("planif", pw="Été-àçé-ü-2026 ✓")
        tok, u = login(user, pw)
        self.assertEqual(u["id"], uid)
        self.assertEqual(try_login(user, "Ete-ace-u-2026 ✓", "127.0.0.19"), 401)


    def test_a16_regles_aussi_pour_son_propre_mot_de_passe(self):
        """Les mêmes règles s'appliquent quand on change son propre mot de passe ou qu'un administrateur le réinitialise."""
        uid, user, pw = new_user("planif")
        tok = login(user, pw)[0]
        for weak in ("motdepasse", "Azertyuiop", "planning2026", "00000000", user, user + "1"):
            with self.subTest(pw=weak):
                st, _, _, js = req("POST", "/api/password", {"old": pw, "new": weak}, token=tok)
                self.assertEqual(st, 400, js)
                st, _, _, js = req("POST", "/api/password", {"userId": uid, "new": weak}, token=admin())
                self.assertEqual(st, 400, js)
        self.assertEqual(login(user, pw)[1]["id"], uid)  # le mot de passe n'a pas changé
        for bad in ({"old": pw, "new": ["Liste-Refusee-12"]}, {"old": pw, "new": {"a": 1}}, {"old": ["x"], "new": "Grand-Vent-Ouest-31"}):
            with self.subTest(body=str(bad)[:40]):
                self.assertIn(req("POST", "/api/password", bad, token=tok)[0], (400, 403))

    def test_a17_connexion_corps_limite(self):
        """Sans être connecté, au-delà de 64 Ko le serveur refuse sans lire (413)."""
        st, _, body, _ = call("POST", "/api/login", raw=b'{"username": "' + b"a" * 70000 + b'", "password": "x"}',
                              headers={"Content-Type": "application/json"}, src="127.0.0.23" if can_bind("127.0.0.23") else None)
        self.assertEqual(st, 413, body[:200])
        self.assertTrue(alive())


# ======================================================================= B. robustesse
class B_Robustesse(unittest.TestCase):
    maxDiff = None

    def test_b01_connexion_avec_corps_enorme_refusee_sans_attendre(self):
        """Sans être connecté, on ne peut pas faire lire au serveur des dizaines de Mo (saturation de la mémoire)."""
        t = tls_socket(timeout=8)
        t.sendall(b"POST /api/login HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\n"
                  b"Content-Length: 30000000\r\n\r\n{\"username\": \"")
        t0 = time.time()
        out = b""
        try:
            out = t.recv(65536)
        except (socket.timeout, ssl.SSLError, OSError):
            pass
        t.close()
        self.assertLess(time.time() - t0, 5)
        self.assertRegex(out.split(b"\r\n", 1)[0] if out else b"", rb" 4(00|13) ")
        self.assertTrue(alive())

    def test_b02_corps_qui_n_est_pas_un_objet(self):
        planif, adm = login("loic")[0], admin()
        for path, tok in (("/api/login", None), ("/api/ops", planif), ("/api/password", planif), ("/api/users", adm),
                          ("/api/restore", adm)):
            for raw in (b"[]", b"[1, 2]", b"42", b'"texte"', b"null", b"true"):
                with self.subTest(path=path, body=raw):
                    st, _, body, js = call("POST", path, raw=raw, token=tok, src="127.0.0.20" if can_bind("127.0.0.20") else None,
                                           headers={"Content-Type": "application/json"})
                    self.assertEqual(st, 400, body[:200])
        self.assertTrue(alive())

    def test_b03_json_tres_imbrique(self):
        planif = login("loic")[0]
        deep = b"[" * 30000 + b"]" * 30000
        for path, tok in (("/api/ops", planif), ("/api/login", None)):
            with self.subTest(path=path):
                st = call("POST", path, raw=b'{"ops": ' + deep + b"}" if path == "/api/ops" else deep, token=tok,
                          headers={"Content-Type": "application/json"}, src="127.0.0.21" if can_bind("127.0.0.21") else None)[0]
                self.assertIn(st, (400, 413))
        self.assertTrue(alive())

    def test_b04_entetes_et_adresses_demesurees(self):
        cases = {
            "adresse de 70 000 caractères": b"GET /" + b"a" * 70000 + b" HTTP/1.1\r\nHost: localhost\r\n\r\n",
            "150 en-têtes": b"GET / HTTP/1.1\r\nHost: localhost\r\n" + b"".join(b"X-%d: y\r\n" % i for i in range(150)) + b"\r\n",
            "en-tête de 70 000 caractères": b"GET / HTTP/1.1\r\nHost: localhost\r\nX-Long: " + b"z" * 70000 + b"\r\n\r\n",
            "méthode absurde": b"\x00\x01\x02 / HTTP/1.1\r\n\r\n",
            "version absurde": b"GET / HTTP/9.9\r\n\r\n",
            "ligne vide": b"\r\n\r\n",
        }
        for name, payload in cases.items():
            with self.subTest(name):
                out = raw_https(payload)
                first = out.split(b"\r\n", 1)[0]
                self.assertTrue(first == b"" or re.search(rb" (400|414|431|501|505) ", first), first)
        self.assertTrue(alive())

    def test_b05_connexions_en_masse_depuis_un_seul_poste(self):
        """150 connexions ouvertes et muettes depuis un même poste : le serveur coupe le surplus et reste disponible."""
        ip, other = "127.0.0.30", "127.0.0.31"
        if not (can_bind(ip) and can_bind(other)):
            self.skipTest("adresses 127.0.0.x indisponibles")
        socks = []
        try:
            for _ in range(150):
                socks.append(socket.create_connection(("127.0.0.1", S["port"]), 5, source_address=(ip, 0)))
            time.sleep(1.5)
            closed = 0
            for s in socks:
                s.setblocking(False)
                try:
                    if s.recv(1) == b"":
                        closed += 1
                except BlockingIOError:
                    pass
                except OSError:
                    closed += 1
            t0 = time.time()
            self.assertEqual(call("GET", "/api/ping", src=other)[0], 200)  # un autre poste est servi normalement
            self.assertLess(time.time() - t0, 3)
            self.assertGreaterEqual(closed, 30, "aucune limite de connexions par poste")
        finally:
            for s in socks:
                s.close()
        time.sleep(0.5)
        self.assertEqual(call("GET", "/api/ping", src=ip)[0], 200)  # une fois libérées, le poste est servi de nouveau

    def test_b06_octets_aleatoires(self):
        rnd = random.Random(1234)
        for i in range(40):
            junk = bytes(rnd.randrange(256) for _ in range(rnd.randrange(1, 3000)))
            if i % 2:
                junk = b"\x16\x03\x01" + junk  # faux début de négociation TLS
            s = socket.create_connection(("127.0.0.1", S["port"]), 10)
            try:
                s.sendall(junk)
                s.settimeout(12)
                try:
                    s.recv(65536)
                except OSError:
                    pass
            finally:
                s.close()
        for i in range(20):  # après une négociation TLS réussie
            t = tls_socket()
            t.sendall(bytes(rnd.randrange(256) for _ in range(rnd.randrange(1, 3000))) + b"\r\n\r\n")
            read_all(t)
            t.close()
        self.assertTrue(alive())

    def test_b07_pas_de_requetes_enchainees(self):
        """Une connexion = une requête : impossible de glisser une seconde requête cachée (« request smuggling »)."""
        tok = login("loic")[0]
        payloads = [
            b"GET /api/ping HTTP/1.1\r\nHost: localhost\r\n\r\nGET /api/state HTTP/1.1\r\nHost: localhost\r\nAuthorization: Bearer " + tok.encode() + b"\r\n\r\n",
            b"POST /api/login HTTP/1.1\r\nHost: localhost\r\nContent-Length: 0\r\nTransfer-Encoding: chunked\r\n\r\n"
            b"0\r\n\r\nGET /api/state HTTP/1.1\r\nHost: localhost\r\nAuthorization: Bearer " + tok.encode() + b"\r\n\r\n",
            b"POST /api/ping HTTP/1.1\r\nHost: localhost\r\nContent-Length: 4\r\nContent-Length: 90\r\n\r\nabcdGET /api/state HTTP/1.1\r\n\r\n",
        ]
        for p in payloads:
            out = raw_https(p)
            with self.subTest(p=p[:40]):
                self.assertEqual(len(re.findall(rb"HTTP/1\.[01] \d{3} ", out)), 1, out[:300])
                self.assertNotIn(b"interventions", out)

    def test_b08_fuzzing_http(self):
        """400 requêtes aléatoires (méthodes, chemins, en-têtes, corps) : aucune erreur interne, aucune fuite."""
        rnd = random.Random(2026)
        tok = login("loic")[0]
        methods = ["GET", "POST", "PUT", "DELETE", "HEAD", "OPTIONS", "PATCH", "TRACE", "CONNECT", "PROPFIND", "get", "G ET"]
        pieces = ["api", "state", "ops", "users", "u_armin", "login", "backup", "restore", "log", "events", "password", "me",
                  "data", "db.json", "..", "%2e%2e", "%00", "%ff", "js", "app.js", "index.html", "~", "\\", "%5c", "é", "%C3%A9",
                  "a" * 300, "*", "?", "#", ";", "%", "%%", "%u2215", "certificat", "mobile", "assets", ".git", "server.py"]
        statuses = {}
        for i in range(400):
            path = "/" + "/".join(rnd.choice(pieces) for _ in range(rnd.randrange(0, 6)))
            if rnd.random() < 0.3:
                path += "?" + "&".join("%s=%s" % (rnd.choice(pieces), rnd.choice(pieces)) for _ in range(rnd.randrange(1, 4)))
            m = rnd.choice(methods)
            body = None
            if rnd.random() < 0.5:
                body = rnd.choice([b"{}", b"{", b"[]", b"null", json.dumps({"ops": [{"op": "put", "col": rnd.choice(pieces), "item": {"id": rnd.choice(pieces)}}]}).encode(),
                                   bytes(rnd.randrange(256) for _ in range(rnd.randrange(0, 500)))])
            hdr = b"Host: " + rnd.choice([b"localhost", b"", b"evil.example", b"a" * 500]) + b"\r\n"
            if rnd.random() < 0.5:
                hdr += b"Authorization: Bearer " + rnd.choice([tok.encode(), b"x", b"", tok.encode()[:-2]]) + b"\r\n"
            if body is not None:
                cl = rnd.choice([str(len(body)).encode(), b"0", b"-1", b"abc", b"99999999999", b" 3", b"0x10"])
                hdr += b"Content-Length: " + cl + b"\r\n"
            payload = m.encode("latin-1") + b" " + path.encode("utf-8") + b" HTTP/1.1\r\n" + hdr + b"Connection: close\r\n\r\n" + (body or b"")
            out = raw_https(payload, read=200000)
            first = out.split(b"\r\n", 1)[0]
            code = re.search(rb" (\d{3}) ", first)
            statuses[code.group(1).decode() if code else "coupé"] = statuses.get(code.group(1).decode() if code else "coupé", 0) + 1
            with self.subTest(i=i, payload=payload[:80]):
                self.assertNotIn(b" 500 ", first)
                for secret in (b"pbkdf2", b"PRIVATE KEY", b"Traceback", b"secret.key", b'File "'):
                    self.assertNotIn(secret, out)
        self.assertTrue(alive(), statuses)
        print("\n    fuzzing : réponses", dict(sorted(statuses.items())), file=sys.stderr)

    def test_b09_ecritures_simultanees(self):
        """20 postes × 20 enregistrements en même temps : rien ne se perd, la base sur disque reste lisible."""
        tok = login("antonin")[0]
        rev0 = req("GET", "/api/state", token=tok)[3]["rev"]
        errors = []

        def worker(t):
            for k in range(20):
                st = req("POST", "/api/ops", {"ops": [{"op": "put", "col": "interventions", "item": rdv("i_c%d_%d" % (t, k), "t_antonin", "CONC")}]}, token=tok)[0]
                if st != 200:
                    errors.append(st)
        th = [threading.Thread(target=worker, args=(t,)) for t in range(20)]
        for x in th:
            x.start()
        for x in th:
            x.join()
        self.assertEqual(errors, [])
        s = req("GET", "/api/state", token=tok)[3]
        self.assertEqual(s["rev"], rev0 + 400)
        ids = {x["id"] for x in s["interventions"] if x["id"].startswith("i_c")}
        self.assertEqual(len(ids), 400)
        time.sleep(1.5)
        with open(os.path.join(S["data"], "db.json"), encoding="utf-8") as f:
            disk = json.load(f)
        self.assertEqual(len([x for x in disk["interventions"] if x["id"].startswith("i_c")]), 400)
        req("POST", "/api/ops", {"ops": [{"op": "del", "col": "interventions", "id": i} for i in ids]}, token=tok)

    def test_b10_arret_brutal_pendant_les_ecritures(self):
        """Coupure brutale (plantage, courant) en pleine écriture : la base reste lisible et le serveur redémarre."""
        srv = Serveur()
        try:
            self.assertTrue(srv.start(), "démarrage impossible")
            pw = srv.passwords()
            tok = srv.call("POST", "/api/login", {"username": "loic", "password": pw["loic"]})[3]["token"]
            stop = threading.Event()
            done = [0]

            def writer():
                k = 0
                while not stop.is_set():
                    try:
                        big = rdv("i_k%d" % k, "t_loic", "ARRET-BRUTAL " + "x" * 2000)
                        if srv.call("POST", "/api/ops", {"ops": [{"op": "put", "col": "interventions", "item": big}]}, token=tok, timeout=5)[0] == 200:
                            done[0] += 1
                    except Exception:  # serveur arrêté en pleine réponse
                        pass
                    k += 1
            th = [threading.Thread(target=writer) for _ in range(4)]
            for x in th:
                x.start()
            time.sleep(2.5)
            srv.stop(kill=True)  # arrêt immédiat, sans enregistrement de fin
            stop.set()
            for x in th:
                x.join(10)
            self.assertGreater(done[0], 20)
            with open(os.path.join(srv.data, "db.json"), encoding="utf-8") as f:
                json.load(f)  # toujours un fichier JSON complet
            self.assertTrue(srv.start(), "le serveur ne redémarre pas après l'arrêt brutal")
            st, _, _, js = srv.call("POST", "/api/login", {"username": "loic", "password": pw["loic"]})
            self.assertEqual(st, 200)
            n = len([x for x in srv.call("GET", "/api/state", token=js["token"])[3]["interventions"] if x["id"].startswith("i_k")])
            self.assertGreater(n, 0)
        finally:
            srv.cleanup()


# ======================================================================= C. contrôle des données
class C_Donnees(unittest.TestCase):
    maxDiff = None

    def last_log(self):
        return req("GET", "/api/log", token=admin())[3]["items"][-1]

    def test_c01_reference_du_journal_filtree(self):
        """La « référence » d'une ligne d'historique est recopiée dans la page : aucun caractère HTML ne doit passer."""
        planif = login("loic")[0]
        evil = {"col": "interventions", "id": '"><i data-xss=1>', "date": '2026-12-14" data-xss="1'}
        st, _, _, js = req("POST", "/api/ops", {"ops": [{"op": "put", "col": "interventions", "item": rdv("i_ref", "t_loic", "REF")}],
                                                "log": {"kind": "edit", "text": "test", "ref": evil}}, token=planif)
        self.assertIn(st, (200, 400), js)
        entry = self.last_log()
        for k, v in (entry.get("ref") or {}).items():
            self.assertFalse(HTML_CHARS.search(str(v)), (k, v))
        req("POST", "/api/ops", {"ops": [{"op": "del", "col": "interventions", "id": "i_ref"}]}, token=planif)

    def test_c02_type_du_journal_filtre(self):
        planif = login("loic")[0]
        req("POST", "/api/ops", {"ops": [{"op": "del", "col": "interventions", "id": "rien"}],
                                 "log": {"kind": '"><img data-xss=1>', "text": "x"}}, token=planif)
        self.assertRegex(self.last_log()["kind"], r"^[a-z]{1,20}$")

    def test_c03_modification_de_compte_controlee(self):
        adm = admin()
        uid, user, pw = new_user("planif")
        for b in ({"username": ""}, {"username": "   "}, {"username": "a" * 41}, {"username": "x<y"}, {"username": 'a"b'},
                  {"username": ["x"]}, {"username": None}, {"name": {"a": 1}}, {"name": ["x"]}, {"disabled": "oui"},
                  {"role": "superadmin"}, {"techId": "<x>"}, {"color": "red;x"}):
            with self.subTest(b=b):
                st, _, _, js = req("PUT", "/api/users/" + uid, b, token=adm)
                self.assertEqual(st, 400, js)
        st, _, _, js = req("PUT", "/api/users/" + uid, {"name": "N" * 500}, token=adm)
        self.assertLessEqual(len(js["user"]["name"]) if st == 200 else 0, 60)
        self.assertEqual(login(user, pw)[1]["username"], user)  # le compte est intact

    def test_c04_creation_de_compte_controlee(self):
        adm = admin()
        for b in ({"username": "a b"}, {"username": "<script>"}, {"username": "x'y"}, {"username": "a" * 41},
                  {"username": "ok-%s" % secrets.token_hex(2), "name": {"x": 1}},
                  {"username": "ok-%s" % secrets.token_hex(2), "techId": '"x'}):
            with self.subTest(b=b):
                st, _, _, js = req("POST", "/api/users", dict({"role": "planif", "password": "Cheval-Bleu-29"}, **b), token=adm)
                self.assertEqual(st, 400, js)

    def test_c05_identifiants_en_double(self):
        adm = admin()
        for name in ("ARMIN", " armin ", "Armin"):
            with self.subTest(name=name):
                self.assertEqual(req("POST", "/api/users", {"username": name, "role": "planif", "password": "Cheval-Bleu-29"}, token=adm)[0], 400)
        uid, user, pw = new_user()
        self.assertEqual(req("PUT", "/api/users/" + uid, {"username": "Loic"}, token=adm)[0], 400)

    def backup(self):
        return req("GET", "/api/backup", token=admin())[3]

    def restore(self, db):
        return req("POST", "/api/restore", {"db": db}, token=admin())

    def test_c06_restauration_controlee(self):
        """Une sauvegarde trafiquée ne doit pas pouvoir glisser du code dans les champs techniques."""
        good = self.backup()
        rev = good["rev"]
        cases = []
        db = json.loads(json.dumps(good)); db["interventions"][0]["id"] = '"><i data-xss=1>'; cases.append(("id", db))
        db = json.loads(json.dumps(good)); db["interventions"][0]["status"] = "<svg onload=alert(1)>"; cases.append(("statut", db))
        db = json.loads(json.dumps(good)); db["technicians"][0]["color"] = 'x" onmouseover="alert(1)'; cases.append(("couleur", db))
        db = json.loads(json.dumps(good)); db["settings"]["types"][0]["color"] = "red;}</style>"; cases.append(("paramètres", db))
        db = json.loads(json.dumps(good)); db["users"][0]["color"] = "<x>"; cases.append(("compte", db))
        db = json.loads(json.dumps(good)); db["users"][1]["role"] = "dieu"; cases.append(("rôle", db))
        db = json.loads(json.dumps(good)); db["log"].append({"id": "l_x", "kind": "<x>", "ref": {"date": "<x>"}, "text": "t"}); cases.append(("journal", db))
        for name, db in cases:
            with self.subTest(name):
                st, _, _, js = self.restore(db)
                if st == 200:  # acceptée : alors les valeurs dangereuses doivent avoir été retirées
                    s = req("GET", "/api/backup", token=admin())[3]
                    blob = json.dumps({k: s[k] for k in ("interventions", "technicians", "settings", "users")} | {"log": [{"kind": e.get("kind"), "ref": e.get("ref")} for e in s["log"]]})
                    self.assertNotRegex(blob, r"<x>|data-xss|onload|onmouseover|</style>|\"dieu\"")
                    self.restore(good)
                else:
                    self.assertEqual(st, 400, js)
        self.assertGreaterEqual(self.backup()["rev"], rev)

    def test_c07_restauration_sans_mot_de_passe(self):
        """Un compte sans mot de passe dans la sauvegarde ne doit pas recevoir un mot de passe connu de tous."""
        good = self.backup()
        db = json.loads(json.dumps(good))
        for u in db["users"]:
            if u["username"] == "jerome":
                u.pop("pass")
        try:
            self.assertEqual(self.restore(db)[0], 200)
            self.assertEqual(try_login("jerome", "planning", "127.0.0.22" if can_bind("127.0.0.22") else None), 401)
        finally:
            self.assertEqual(self.restore(good)[0], 200)

    def test_c08_restauration_sans_administrateur(self):
        good = self.backup()
        db = json.loads(json.dumps(good))
        for u in db["users"]:
            u["role"] = "planif"
        try:
            self.assertEqual(self.restore(db)[0], 200)
            tok, u = login("armin")
            self.assertEqual(u["role"], "admin")  # les comptes actuels sont gardés : toujours un administrateur
        finally:
            self.restore(good)

    def test_c09_collections_interdites(self):
        adm = admin()
        for col in ("users", "log", "rev", "version", "__proto__", "secret", "settings_", "Interventions", None, 5):
            with self.subTest(col=col):
                st, _, _, js = req("POST", "/api/ops", {"ops": [{"op": "put", "col": col, "item": {"id": "x", "role": "admin"}}]}, token=adm)
                self.assertIn(st, (400, 403), js)
        s = req("GET", "/api/state", token=adm)[3]
        self.assertFalse([u for u in s["users"] if u["id"] == "x"])

    def test_c10_portee_prestataire_inconnue(self):
        """Un réglage de visibilité inattendu ne doit jamais ouvrir tout le planning aux prestataires."""
        adm = admin()
        st0 = req("GET", "/api/state", token=adm)[3]["settings"]
        try:
            for scope in ("n'importe quoi", "TOUS", "", None, 0):
                with self.subTest(scope=scope):
                    s = dict(st0, prestaScope=scope)
                    req("POST", "/api/ops", {"ops": [{"op": "set", "col": "settings", "item": s}]}, token=adm)
                    js = req("GET", "/api/state", token=login("jose")[0])[3]
                    self.assertFalse([x for x in js["interventions"] if not set(x.get("techIds") or []) & {"t_jose", "t_jerome"}])
        finally:
            req("POST", "/api/ops", {"ops": [{"op": "set", "col": "settings", "item": st0}]}, token=adm)

    def test_c11_toujours_un_administrateur(self):
        adm = admin()
        self.assertEqual(req("PUT", "/api/users/u_armin", {"role": "planif"}, token=adm)[0], 400)
        self.assertEqual(req("PUT", "/api/users/u_armin", {"disabled": True}, token=adm)[0], 400)
        self.assertEqual(req("DELETE", "/api/users/u_armin", token=adm)[0], 400)
        uid, user, pw = new_user("admin")
        adm2 = login(user, pw)[0]
        self.assertEqual(req("PUT", "/api/users/u_armin", {"disabled": True}, token=adm2)[0], 200)
        self.assertEqual(req("PUT", "/api/users/" + uid, {"role": "planif"}, token=adm2)[0], 400)  # dernier administrateur actif
        self.assertEqual(req("PUT", "/api/users/u_armin", {"disabled": False}, token=adm2)[0], 200)
        self.assertEqual(req("DELETE", "/api/users/" + uid, token=admin())[0], 200)


    def test_c12_caracteres_de_controle_refuses(self):
        """Un code (type, statut…) ne peut pas contenir de retour à la ligne caché (injection dans l'export .ics)."""
        planif = login("loic")[0]
        for k, v in (("type", "PB\rATTENDEE:mailto:x@y"), ("status", "todo\nX"), ("v", "C\u0000"), ("period", "am\u007f")):
            with self.subTest(champ=k):
                it = dict(rdv("i_ctl", "t_loic", "CTL"), **{k: v})
                st, _, _, js = req("POST", "/api/ops", {"ops": [{"op": "put", "col": "interventions", "item": it}]}, token=planif)
                self.assertEqual(st, 400, js)

    def test_c13_parametres_imbriques_controles(self):
        """Les listes rangées dans une rubrique des paramètres (jours fériés ajoutés…) sont contrôlées aussi."""
        adm = admin()
        st0 = req("GET", "/api/state", token=adm)[3]["settings"]
        evils = [
            ("pictogramme d'un jour férié", dict(st0, holidays=dict(st0["holidays"], custom=[{"date": "2026-12-31", "name": "Fermeture", "icon": "<img src=x>"}]))),
            ("date d'un jour férié", dict(st0, holidays=dict(st0["holidays"], custom=[{"date": "2026-12-31\" x=\"", "name": "F", "icon": "📌"}]))),
            ("lettre d'une commune", dict(st0, mainCommunes=[{"name": "Colmar", "letter": "\"><b>"}])),
            ("latitude météo", dict(st0, weather=dict(st0["weather"], lat="48&x=<y>"))),
            ("longitude météo", dict(st0, weather=dict(st0["weather"], lon=[1]))),
        ]
        try:
            for name, s in evils:
                with self.subTest(name):
                    st, _, _, js = req("POST", "/api/ops", {"ops": [{"op": "set", "col": "settings", "item": s}]}, token=adm)
                    self.assertEqual(st, 400, js)
            ok = dict(st0, holidays=dict(st0["holidays"], custom=[{"date": "2026-12-31", "name": "Fermeture <annuelle> & inventaire", "icon": "📦"}]),
                      weather=dict(st0["weather"], lat=48.0794, lon="7.3585"))
            self.assertEqual(req("POST", "/api/ops", {"ops": [{"op": "set", "col": "settings", "item": ok}]}, token=adm)[0], 200)
        finally:
            req("POST", "/api/ops", {"ops": [{"op": "set", "col": "settings", "item": st0}]}, token=adm)

    def test_c14_parametres_d_adresse_controles(self):
        st, _, body, js = req("GET", "/api/log?offset=abc", token=admin())
        self.assertEqual(st, 400)
        self.assertNotIn(b"invalid literal", body)
        st, _, _, js = req("GET", "/api/log?offset=-5", token=admin())
        self.assertEqual(st, 200)

    def test_c15_restauration_garde_l_historique_propre(self):
        """Une sauvegarde restaurée : les lignes d'historique gardent leur texte, mais types et références sont filtrés."""
        good = req("GET", "/api/backup", token=admin())[3]
        db = json.loads(json.dumps(good))
        db["log"].append({"id": "l_ok", "t": "2026-12-01T10:00:00", "by": "Ancien", "kind": "create", "text": "<b>texte libre</b>",
                          "ref": {"col": "interventions", "id": "i_1", "date": "2026-12-01"}})
        try:
            self.assertEqual(req("POST", "/api/restore", {"db": db}, token=admin())[0], 200)
            e = [x for x in req("GET", "/api/backup", token=admin())[3]["log"] if x.get("id") == "l_ok"]
            self.assertEqual(len(e), 1)
            self.assertEqual((e[0]["kind"], e[0]["text"], e[0]["ref"]), ("create", "<b>texte libre</b>", {"col": "interventions", "id": "i_1", "date": "2026-12-01"}))
        finally:
            req("POST", "/api/restore", {"db": good}, token=admin())


# ======================================================================= D. transport
class D_Transport(unittest.TestCase):
    maxDiff = None

    def test_d01_aucun_cookie(self):
        """La session passe par un en-tête, jamais par un cookie : un autre site ne peut pas agir à votre place (CSRF)."""
        tok = login("loic")[0]
        for m, p, b, t in (("GET", "/", None, None), ("GET", "/mobile", None, None), ("POST", "/api/login", {"username": "loic", "password": S["pw"]["loic"]}, None),
                           ("GET", "/api/state", None, tok), ("GET", "/api/state", None, None), ("GET", "/introuvable", None, None),
                           ("GET", "/certificat", None, None)):
            with self.subTest(p=p):
                self.assertNotIn("set-cookie", req(m, p, b, token=t)[1])
        c = http.client.HTTPConnection("127.0.0.1", S["port"], timeout=10)
        c.request("GET", "/")
        self.assertIsNone(c.getresponse().getheader("Set-Cookie"))
        c.close()

    def test_d02_formulaire_d_un_autre_site(self):
        """Ce qu'un site malveillant peut envoyer sans en-tête de session est refusé et ne change rien."""
        adm = admin()
        rev = req("GET", "/api/state", token=adm)[3]["rev"]
        ops = json.dumps({"ops": [{"op": "put", "col": "interventions", "item": rdv("i_csrf", "t_armin", "CSRF")}]})
        for ctype in ("text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x"):
            with self.subTest(ctype=ctype):
                st = req("POST", "/api/ops", raw=ops.encode(), headers={"Content-Type": ctype, "Origin": "https://evil.example",
                                                                       "Referer": "https://evil.example/"})[0]
                self.assertEqual(st, 401)
        self.assertEqual(req("GET", "/api/state", token=adm)[3]["rev"], rev)

    def test_d03_api_jamais_en_cache(self):
        adm = admin()
        for m, p, b, t in (("GET", "/api/state", None, adm), ("GET", "/api/me", None, adm), ("GET", "/api/log", None, adm),
                           ("GET", "/api/backup", None, adm), ("POST", "/api/login", {"username": "loic", "password": S["pw"]["loic"]}, None),
                           ("GET", "/api/profiles", None, None)):
            with self.subTest(p=p):
                self.assertEqual(req(m, p, b, token=t)[1].get("cache-control"), "no-store")

    def test_d04_erreurs_sans_details_techniques(self):
        planif = login("loic")[0]
        bodies = [req("GET", "/introuvable")[2], req("GET", "/api/inconnue", token=planif)[2], req("POST", "/index.html", raw=b"x")[2],
                  req("POST", "/api/ops", raw=b"{", token=planif, headers={"Content-Type": "application/json"})[2],
                  req("GET", "/api/backup", token=planif)[2], req("GET", "/api/state")[2], req("GET", "/api/log?offset=x", token=planif)[2],
                  raw_https(b"GET / HTTP/9.9\r\n\r\n"), raw_https(b"BREW / HTTP/1.1\r\nHost: x\r\n\r\n")]
        for b in bodies:
            with self.subTest(b=b[:60]):
                for word in (b"Traceback", b'File "', b"line ", b"Python/", b"Exception", APP.encode(), b"server.py"):
                    self.assertNotIn(word, b)

    def test_d05_head_respecte_les_droits(self):
        planif = login("loic")[0]
        self.assertEqual(req("HEAD", "/api/state")[0], 401)
        st, h, body, _ = req("HEAD", "/api/state", token=planif)
        self.assertEqual((st, body), (200, b""))
        self.assertEqual(req("HEAD", "/api/backup", token=planif)[0], 403)

    def test_d06_chiffrements_faibles_refuses(self):
        refused = ["AES128-SHA", "AES256-SHA256", "AES128-GCM-SHA256", "AES256-GCM-SHA384", "ECDHE-RSA-AES128-SHA",
                   "ECDHE-RSA-AES256-SHA384", "DHE-RSA-AES128-GCM-SHA256", "DES-CBC3-SHA", "RC4-SHA", "NULL-SHA256",
                   "ECDHE-RSA-NULL-SHA", "CAMELLIA128-SHA", "PSK-AES128-GCM-SHA256", "ADH-AES128-GCM-SHA256"]
        accepted = ["ECDHE-RSA-AES128-GCM-SHA256", "ECDHE-RSA-AES256-GCM-SHA384", "ECDHE-RSA-CHACHA20-POLY1305"]
        tried = 0
        for name in refused + accepted:
            ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
            ctx.check_hostname, ctx.verify_mode = False, ssl.CERT_NONE
            ctx.minimum_version = ctx.maximum_version = ssl.TLSVersion.TLSv1_2
            try:
                ctx.set_ciphers(name + ":@SECLEVEL=0")
            except ssl.SSLError:
                continue  # chiffrement absent de cette bibliothèque : rien à essayer
            tried += 1
            c = socket.create_connection(("127.0.0.1", S["port"]), 10)
            with self.subTest(cipher=name):
                if name in accepted:
                    t = ctx.wrap_socket(c, server_hostname="localhost")
                    self.assertEqual(t.cipher()[0], name)
                    self.assertIsNone(t.compression())
                    t.close()
                else:
                    with self.assertRaises((ssl.SSLError, OSError)):
                        ctx.wrap_socket(c, server_hostname="localhost")
            c.close()
        self.assertGreater(tried, 8)

    def openssl(self, *args, data=None):
        r = subprocess.run([OPENSSL] + list(args), capture_output=True, input=data, timeout=60)
        return r.returncode, (r.stdout + r.stderr).decode("utf-8", "replace")

    @unittest.skipUnless(OPENSSL, "openssl absent")
    def test_d07_certificats_conformes(self):
        tls = os.path.join(S["data"], "tls")
        ca, leaf, key = (os.path.join(tls, f) for f in ("PlanTech-certificat.crt", "serveur.crt", "serveur.key"))
        rc, out = self.openssl("verify", "-CAfile", ca, "-purpose", "sslserver", leaf)
        self.assertEqual(rc, 0, out)
        rc, out = self.openssl("x509", "-in", leaf, "-noout", "-text")
        for want in ("Public-Key: (2048 bit)", "sha256WithRSAEncryption", "CA:FALSE", "TLS Web Server Authentication",
                     "Digital Signature, Key Encipherment", "DNS:localhost", "IP Address:127.0.0.1"):
            self.assertIn(want, out)
        rc, out = self.openssl("x509", "-in", ca, "-noout", "-text")
        for want in ("CA:TRUE, pathlen:0", "Certificate Sign, CRL Sign", "sha256WithRSAEncryption", "Public-Key: (2048 bit)"):
            self.assertIn(want, out)
        for path, max_days in ((leaf, 825), (ca, 1095)):
            info = ssl._ssl._test_decode_cert(path)
            days = (ssl.cert_time_to_seconds(info["notAfter"]) - ssl.cert_time_to_seconds(info["notBefore"])) / 86400
            self.assertLessEqual(days, max_days + 1, path)  # 825 jours au plus : limite des iPhone et des Mac
        rc, out = self.openssl("rsa", "-check", "-noout", "-in", key)
        self.assertEqual(rc, 0, out)
        self.assertIn("RSA key ok", out)
        m1 = self.openssl("x509", "-in", leaf, "-noout", "-modulus")[1]
        m2 = self.openssl("rsa", "-in", key, "-noout", "-modulus")[1]
        self.assertEqual(m1.strip(), m2.strip())
        # le certificat présenté par le serveur est bien celui-ci
        t = tls_socket()
        der = t.getpeercert(binary_form=True)
        t.close()
        with open(leaf, encoding="ascii") as f:
            self.assertEqual(der, ssl.PEM_cert_to_DER_cert(f.read()))

    def test_d08_cles_rsa_saines(self):
        """20 clés fabriquées par le serveur : tailles exactes, facteurs premiers, aucun facteur commun (bon aléa)."""
        sys.path.insert(0, APP)
        import certificats
        keys = [certificats.rsa_key() for _ in range(20)]

        def mr(n, rounds=40):  # test de Miller-Rabin indépendant de celui du serveur
            d, r = n - 1, 0
            while d % 2 == 0:
                d, r = d // 2, r + 1
            for _ in range(rounds):
                x = pow(random.randrange(2, n - 2), d, n)
                if x in (1, n - 1):
                    continue
                for _ in range(r - 1):
                    x = pow(x, 2, n)
                    if x == n - 1:
                        break
                else:
                    return False
            return True
        for k in keys:
            self.assertEqual(k["n"].bit_length(), 2048)
            self.assertEqual(k["e"], 65537)
            self.assertEqual(k["p"] * k["q"], k["n"])
            self.assertTrue(mr(k["p"]) and mr(k["q"]))
            self.assertGreater(abs(k["p"] - k["q"]).bit_length(), 1024 - 100)  # facteurs éloignés (FIPS 186-4)
            lam = (k["p"] - 1) * (k["q"] - 1) // math.gcd(k["p"] - 1, k["q"] - 1)
            self.assertEqual(k["e"] * k["d"] % lam, 1)
            msg = secrets.randbelow(k["n"])
            self.assertEqual(pow(pow(msg, k["e"], k["n"]), k["d"], k["n"]), msg)
        mods = [k["n"] for k in keys]
        self.assertEqual(len(set(mods)), 20)
        for i in range(20):
            for j in range(i + 1, 20):
                self.assertEqual(math.gcd(mods[i], mods[j]), 1)

    def test_d09_test_de_primalite(self):
        sys.path.insert(0, APP)
        import certificats
        primes = [2 ** 61 - 1, 2 ** 89 - 1, 2 ** 107 - 1, 2 ** 127 - 1, 2 ** 521 - 1, 1000000007]
        composites = [561, 1105, 1729, 2465, 2821, 6601, 8911, 41041, 825265, 321197185,   # nombres de Carmichael
                      2047, 3277, 4033, 4681, 8321, 3215031751, 2152302898747,             # pseudo-premiers forts en base 2
                      (2 ** 61 - 1) * (2 ** 89 - 1), (2 ** 127 - 1) ** 2, 2 ** 1024 + 1]
        for p in primes:
            self.assertTrue(certificats._probable_prime(p), p)
        for c in composites:
            self.assertFalse(certificats._probable_prime(c), c)

    def test_d10_hsts_seulement_sur_demande(self):
        self.assertNotIn("strict-transport-security", req("GET", "/")[1])
        srv = Serveur("--hsts")
        try:
            self.assertTrue(srv.start())
            h = srv.call("GET", "/")[1]
            self.assertEqual(h.get("strict-transport-security"), "max-age=31536000")
            c = http.client.HTTPConnection("127.0.0.1", srv.port, timeout=10)  # jamais envoyé en clair (RFC 6797)
            c.request("GET", "/")
            r = c.getresponse()
            self.assertEqual(r.status, 301)
            self.assertIsNone(r.getheader("Strict-Transport-Security"))
            c.close()
        finally:
            srv.cleanup()

    @unittest.skipUnless(OPENSSL, "openssl absent")
    def test_d11_certificat_du_service_informatique(self):
        """Certificat fourni (autorité + intermédiaire) : chaîne complète servie ; clé qui ne correspond pas : refus de démarrer."""
        work = tempfile.mkdtemp(prefix="plantech-pki-")
        try:
            def o(*a):
                rc, out = self.openssl(*a)
                self.assertEqual(rc, 0, out)
            j = lambda f: os.path.join(work, f)  # noqa: E731
            with open(j("ext.cnf"), "w") as f:
                f.write("[ca]\nbasicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign,cRLSign\n"
                        "[leaf]\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\n"
                        "extendedKeyUsage=serverAuth\nsubjectAltName=DNS:localhost,IP:127.0.0.1\n")
            o("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", j("root.key"), "-out", j("root.crt"), "-days", "30",
              "-subj", "/CN=Autorite Entreprise Test", "-addext", "basicConstraints=critical,CA:TRUE", "-addext", "keyUsage=critical,keyCertSign,cRLSign")
            o("req", "-newkey", "rsa:2048", "-nodes", "-keyout", j("inter.key"), "-out", j("inter.csr"), "-subj", "/CN=Intermediaire Test")
            o("x509", "-req", "-in", j("inter.csr"), "-CA", j("root.crt"), "-CAkey", j("root.key"), "-CAcreateserial", "-out", j("inter.crt"),
              "-days", "30", "-extfile", j("ext.cnf"), "-extensions", "ca")
            o("req", "-newkey", "rsa:2048", "-nodes", "-keyout", j("leaf.key"), "-out", j("leaf.csr"), "-subj", "/CN=planning.entreprise.test")
            o("x509", "-req", "-in", j("leaf.csr"), "-CA", j("inter.crt"), "-CAkey", j("inter.key"), "-CAcreateserial", "-out", j("leaf.crt"),
              "-days", "30", "-extfile", j("ext.cnf"), "-extensions", "leaf")
            with open(j("chain.pem"), "w") as f:
                f.write(open(j("leaf.crt")).read() + open(j("inter.crt")).read())
            srv = Serveur("--cert", j("chain.pem"), "--key", j("leaf.key"))
            try:
                self.assertTrue(srv.start(), "démarrage impossible avec le certificat fourni")
                srv.ctx = ssl.create_default_context(cafile=j("root.crt"))  # seule l'autorité racine est connue du client
                st, h, _, _ = srv.call("GET", "/api/ping")
                self.assertEqual(st, 200)
                self.assertEqual(srv.call("GET", "/certificat")[0], 404)  # rien à distribuer : l'autorité est celle de l'entreprise
                self.assertFalse(os.path.exists(os.path.join(srv.data, "tls")))  # aucun certificat fabriqué sur place
            finally:
                srv.cleanup()
            o("req", "-newkey", "rsa:2048", "-nodes", "-keyout", j("autre.key"), "-out", j("autre.csr"), "-subj", "/CN=autre")
            srv = Serveur("--cert", j("chain.pem"), "--key", j("autre.key"))
            try:
                self.assertFalse(srv.start(timeout=20))
                self.assertNotEqual(srv.proc.returncode, 0)
                self.assertIn("HTTPS impossible", srv.output())
                with self.assertRaises(OSError):  # pas de repli silencieux en http
                    socket.create_connection(("127.0.0.1", srv.port), 2).close()
            finally:
                srv.cleanup()
        finally:
            shutil.rmtree(work, ignore_errors=True)

    def test_d12_requete_en_clair_jamais_traitee(self):
        adm = admin()
        rev = req("GET", "/api/state", token=adm)[3]["rev"]
        c = http.client.HTTPConnection("127.0.0.1", S["port"], timeout=10)
        c.request("POST", "/api/ops", body=json.dumps({"ops": [{"op": "put", "col": "interventions", "item": rdv("i_clair", "t_armin", "X")}]}),
                  headers={"Authorization": "Bearer " + adm, "Content-Type": "application/json"})
        r = c.getresponse()
        self.assertEqual(r.status, 308)
        self.assertEqual(r.read(), b"")
        c.close()
        self.assertEqual(req("GET", "/api/state", token=adm)[3]["rev"], rev)


# ======================================================================= F. contrôles du code
class F_Code(unittest.TestCase):
    def tracked_files(self):
        try:
            out = subprocess.run(["git", "ls-files", "-z"], cwd=APP, capture_output=True, timeout=30)
            if out.returncode == 0:
                return [os.path.join(APP, f) for f in out.stdout.decode().split("\0") if f]
        except (OSError, subprocess.TimeoutExpired):
            pass
        files = []
        for d, dirs, fs in os.walk(APP):
            dirs[:] = [x for x in dirs if x not in ("data", ".git", "build", ".gradle")]
            files += [os.path.join(d, f) for f in fs]
        return files

    def test_f01_aucun_secret_dans_les_fichiers_suivis(self):
        bad_names = re.compile(r"(\.jks|\.keystore|\.p12|\.pfx|keystore\.properties|local\.properties|secret\.key|db\.json|serveur\.key|"
                               r"mots-de-passe-initiaux\.txt|\.env)$", re.I)
        patterns = [re.compile(p) for p in (rb"-----BEGIN [A-Z ]*PRIVATE KEY-----", rb"(?i)(store|key)Password\s*=", rb"AKIA[0-9A-Z]{16}",
                                           rb"ghp_[A-Za-z0-9]{36}", rb"xox[baprs]-[A-Za-z0-9-]{10,}", rb"pbkdf2\$\d+\$[0-9a-f]{32}\$[0-9a-f]{64}")]
        found = []
        for path in self.tracked_files():
            rel = os.path.relpath(path, APP)
            if rel.startswith("tests" + os.sep) or not os.path.isfile(path):
                continue  # les tests contiennent volontairement de faux secrets
            if bad_names.search(rel):
                found.append(rel)
                continue
            if os.path.getsize(path) > 5_000_000 or rel.endswith((".apk", ".png", ".pdf")):
                continue
            with open(path, "rb") as f:
                data = f.read()
            for p in patterns:
                if p.search(data):
                    found.append("%s (%s)" % (rel, p.pattern[:30]))
        self.assertEqual(found, [])

    def test_f02_fichiers_sensibles_ignores_par_git(self):
        if not shutil.which("git") or subprocess.run(["git", "rev-parse"], cwd=APP, capture_output=True).returncode:
            self.skipTest("pas un dépôt Git")
        for rel in ("data/db.json", "data/secret.key", "data/tls/serveur.key", "android/keystore.properties", "android/app/cle.jks",
                    "android/local.properties", "android/app/build/sortie.apk", "tests/__pycache__/x.pyc"):
            with self.subTest(rel=rel):
                r = subprocess.run(["git", "check-ignore", "-q", "--no-index", rel], cwd=APP)
                self.assertEqual(r.returncode, 0, rel + " n'est pas ignoré par Git")

    def test_f03_pas_de_code_dynamique_ni_de_script_externe(self):
        for name in sorted(os.listdir(os.path.join(APP, "js"))):
            with open(os.path.join(APP, "js", name), encoding="utf-8") as f:
                src = f.read()
            with self.subTest(js=name):
                for p in (r"\beval\s*\(", r"new\s+Function\s*\(", r"document\.write\s*\(", r"setTimeout\s*\(\s*['\"`]",
                          r"setInterval\s*\(\s*['\"`]", r"\bjavascript:", r"\.outerHTML\s*=", r"importScripts\s*\(\s*['\"`]https?:"):
                    self.assertIsNone(re.search(p, src), p)
        for page in ("index.html", "mobile.html"):
            with open(os.path.join(APP, page), encoding="utf-8") as f:
                html = f.read()
            with self.subTest(page=page):
                self.assertEqual(re.findall(r"<script(?![^>]*\bsrc=)[^>]*>", html), [])  # aucun script écrit dans la page
                for src in re.findall(r"<script[^>]*\bsrc=\"([^\"]+)\"", html):
                    self.assertFalse(re.match(r"(https?:)?//", src), src)  # aucun script venu d'ailleurs
                self.assertNotRegex(html, r"\son[a-z]+\s*=")  # aucun gestionnaire d'événement dans le HTML

    def test_f04_appli_android(self):
        src = os.path.join(APP, "android", "app", "src", "main")
        if not os.path.isdir(src):
            self.skipTest("sources Android absentes")
        with open(os.path.join(src, "AndroidManifest.xml"), encoding="utf-8") as f:
            man = f.read()
        self.assertIn('android:allowBackup="false"', man)  # pas de copie des données de l'appli dans les sauvegardes du téléphone
        self.assertNotIn("android:debuggable", man)
        java = ""
        for d, _, fs in os.walk(os.path.join(src, "java")):
            for fn in fs:
                with open(os.path.join(d, fn), encoding="utf-8") as f:
                    java += f.read()
        self.assertNotRegex(java, r"\.proceed\s*\(")                      # une erreur de certificat n'est jamais ignorée
        self.assertRegex(java, r"onReceivedSslError[\s\S]{0,200}\.cancel\(\)")
        self.assertIn("setAllowFileAccess(false)", java)
        self.assertNotIn("setAllowUniversalAccessFromFileURLs(true)", java)
        self.assertNotIn("MIXED_CONTENT_ALWAYS_ALLOW", java)
        bridge = re.findall(r"@JavascriptInterface\s+public\s+\w+\s+(\w+)\s*\(", java)
        self.assertEqual(sorted(bridge), ["changeServer", "version"])  # la page ne peut rien faire d'autre sur le téléphone
        self.assertRegex(java, r"setComponent\(null\)[\s\S]{0,80}setSelector\(null\)")  # liens « intent: » neutralisés
        with open(os.path.join(src, "res", "xml", "network_security_config.xml"), encoding="utf-8") as f:
            nsc = f.read()
        self.assertNotIn("<debug-overrides", nsc)
        self.assertNotIn("overridePins", nsc)


if __name__ == "__main__":
    unittest.main(verbosity=2)
