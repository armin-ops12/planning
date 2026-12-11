# -*- coding: utf-8 -*-
"""
PlanTech — certificats HTTPS fabriqués sur place, sans aucune dépendance
=======================================================================

Quand le service informatique ne fournit pas de certificat, le serveur en fabrique un lui-même :

1. une petite **autorité de certification locale** (« PlanTech — autorité locale »), dont le certificat
   (data/tls/PlanTech-certificat.crt) est à installer une fois sur chaque ordinateur et téléphone ;
2. le **certificat du serveur**, signé par cette autorité, valable pour le nom du poste, ses adresses IP
   et localhost (825 jours au plus, la limite acceptée par les iPhone et les navigateurs).

Sécurité : la clé privée de l'autorité n'est **jamais enregistrée**. Elle sert une seule fois à signer le
certificat du serveur, puis elle est oubliée. Même si quelqu'un copie le dossier data/, il ne peut donc pas
fabriquer de faux certificats pour d'autres sites. Contrepartie : au renouvellement (tous les 2 ans environ,
ou si le nom ou l'adresse du poste change), une nouvelle autorité est créée et il faut réinstaller son
certificat sur les appareils. Avec un certificat fourni par le service informatique (--cert / --key),
rien de tout cela n'est utilisé.

Tout est écrit avec la bibliothèque standard de Python : RSA 2048 bits, signature SHA-256, encodage X.509.
"""
import base64
import datetime as dt
import hashlib
import ipaddress
import json
import math
import os
import secrets

CA_FILE = "PlanTech-certificat.crt"   # à installer sur les appareils (certificat public, sans secret)
CERT_FILE = "serveur.crt"             # certificat du serveur (l'autorité est installée sur les appareils)
KEY_FILE = "serveur.key"              # clé privée du serveur (reste sur le serveur)
META_FILE = "certificat.json"
LEAF_DAYS = 825
CA_DAYS = 1095
RENEW_DAYS = 30

# ---------------------------------------------------------------- encodage DER (ASN.1)
def _len(n):
    if n < 0x80:
        return bytes([n])
    b = n.to_bytes((n.bit_length() + 7) // 8, "big")
    return bytes([0x80 | len(b)]) + b


def _tlv(tag, content):
    return bytes([tag]) + _len(len(content)) + content


def _seq(*parts):
    return _tlv(0x30, b"".join(parts))


def _set(*parts):
    return _tlv(0x31, b"".join(parts))


def _int(n):
    return _tlv(0x02, n.to_bytes(n.bit_length() // 8 + 1, "big"))


def _oid(dotted):
    p = [int(x) for x in dotted.split(".")]
    body = bytearray([40 * p[0] + p[1]])
    for v in p[2:]:
        enc = [v & 0x7F]
        v >>= 7
        while v:
            enc.insert(0, 0x80 | (v & 0x7F))
            v >>= 7
        body += bytes(enc)
    return _tlv(0x06, bytes(body))


_NULL = b"\x05\x00"


def _bits(data, unused=0):
    return _tlv(0x03, bytes([unused]) + data)


def _octets(data):
    return _tlv(0x04, data)


def _utf8(s):
    return _tlv(0x0C, s.encode("utf-8"))


def _bool(v):
    return _tlv(0x01, b"\xff" if v else b"\x00")


def _time(d):
    d = d.astimezone(dt.timezone.utc)
    if d.year < 2050:
        return _tlv(0x17, d.strftime("%y%m%d%H%M%SZ").encode())
    return _tlv(0x18, d.strftime("%Y%m%d%H%M%SZ").encode())


def _ctx(n, content):  # [n] EXPLICIT
    return _tlv(0xA0 | n, content)


def _pem(label, der):
    b = base64.b64encode(der).decode()
    return f"-----BEGIN {label}-----\n" + "\n".join(b[i:i + 64] for i in range(0, len(b), 64)) + f"\n-----END {label}-----\n"


# ---------------------------------------------------------------- RSA
_SMALL_PRIMES = [p for p in range(3, 2000) if all(p % q for q in range(2, int(p ** 0.5) + 1))]


def _probable_prime(n, rounds=8):
    for p in _SMALL_PRIMES:
        if n % p == 0:
            return n == p
    d, r = n - 1, 0
    while d % 2 == 0:
        d //= 2
        r += 1
    for _ in range(rounds):
        a = 2 + secrets.randbelow(n - 3)
        x = pow(a, d, n)
        if x in (1, n - 1):
            continue
        for _ in range(r - 1):
            x = pow(x, 2, n)
            if x == n - 1:
                break
        else:
            return False
    return True


def _prime(bits, e):
    while True:
        p = secrets.randbits(bits) | (3 << (bits - 2)) | 1  # 2 bits de poids fort : n fait bien 2×bits
        if math.gcd(e, p - 1) == 1 and _probable_prime(p):
            return p


def rsa_key(bits=2048):
    e = 65537
    while True:
        p, q = _prime(bits // 2, e), _prime(bits // 2, e)
        if p == q:
            continue
        n = p * q
        if n.bit_length() != bits:
            continue
        d = pow(e, -1, (p - 1) * (q - 1))
        return {"n": n, "e": e, "d": d, "p": p, "q": q}


def _private_pem(k):
    p, q, d = k["p"], k["q"], k["d"]
    der = _seq(_int(0), _int(k["n"]), _int(k["e"]), _int(d), _int(p), _int(q),
               _int(d % (p - 1)), _int(d % (q - 1)), _int(pow(q, -1, p)))
    return _pem("RSA PRIVATE KEY", der)


def _spki(k):
    return _seq(_seq(_oid("1.2.840.113549.1.1.1"), _NULL), _bits(_seq(_int(k["n"]), _int(k["e"]))))


def _key_id(k):
    # identifiant de clé (RFC 5280, 4.2.1.2) : simple étiquette, pas un usage de sécurité
    return hashlib.sha1(_seq(_int(k["n"]), _int(k["e"])), usedforsecurity=False).digest()


_SHA256_RSA = _seq(_oid("1.2.840.113549.1.1.11"), _NULL)


def _sign(k, data):  # PKCS#1 v1.5 + SHA-256
    info = _seq(_seq(_oid("2.16.840.1.101.3.4.2.1"), _NULL), _octets(hashlib.sha256(data).digest()))
    size = (k["n"].bit_length() + 7) // 8
    em = b"\x00\x01" + b"\xff" * (size - len(info) - 3) + b"\x00" + info
    return pow(int.from_bytes(em, "big"), k["d"], k["n"]).to_bytes(size, "big")


# ---------------------------------------------------------------- certificats X.509
def _name(cn):
    return _seq(_set(_seq(_oid("2.5.4.10"), _utf8("PlanTech"))), _set(_seq(_oid("2.5.4.3"), _utf8(cn))))


def _ext(oid, value, critical=False):
    return _seq(_oid(oid), *([_bool(True)] if critical else []), _octets(value))


def _cert(subject_cn, subject_key, issuer_cn, issuer_key, days, extensions):
    now = dt.datetime.now(dt.timezone.utc).replace(microsecond=0)
    tbs = _seq(
        _ctx(0, _int(2)),                              # version 3
        _int(secrets.randbits(63) | 1),                # numéro de série aléatoire
        _SHA256_RSA,
        _name(issuer_cn),
        _seq(_time(now - dt.timedelta(hours=1)), _time(now + dt.timedelta(days=days))),
        _name(subject_cn),
        _spki(subject_key),
        _ctx(3, _seq(*extensions)),
    )
    return _seq(tbs, _SHA256_RSA, _bits(_sign(issuer_key, tbs))), now + dt.timedelta(days=days)


def _san(names, ips):
    out = b""
    for n in names:
        out += _tlv(0x82, n.encode("ascii", "ignore"))          # dNSName
    for ip in ips:
        out += _tlv(0x87, ipaddress.ip_address(ip).packed)      # iPAddress
    return _tlv(0x30, out)


def make_certificates(names, ips):
    """Crée une autorité locale + le certificat du serveur. Renvoie (ca_der, leaf_der, leaf_key, fin_validite)."""
    ca_key, leaf_key = rsa_key(), rsa_key()
    ca_cn = "PlanTech - autorité locale" + (f" ({names[1]})" if len(names) > 1 else "")
    ca_der, _ = _cert(ca_cn, ca_key, ca_cn, ca_key, CA_DAYS, [
        _ext("2.5.29.19", _seq(_bool(True), _int(0)), critical=True),   # autorité, sans sous-autorité
        _ext("2.5.29.15", _bits(b"\x86", 1), critical=True),            # signature de certificats et de listes
        _ext("2.5.29.14", _octets(_key_id(ca_key))),
    ])
    leaf_cn = names[1] if len(names) > 1 else (ips[0] if ips else "localhost")
    leaf_der, not_after = _cert(leaf_cn, leaf_key, ca_cn, ca_key, LEAF_DAYS, [
        _ext("2.5.29.19", _seq(), critical=True),                          # pas une autorité
        _ext("2.5.29.15", _bits(b"\xa0", 5), critical=True),               # signature numérique, chiffrement de clé
        _ext("2.5.29.37", _seq(_oid("1.3.6.1.5.5.7.3.1"))),                # authentification de serveur web
        _ext("2.5.29.17", _san(names, ips)),
        _ext("2.5.29.14", _octets(_key_id(leaf_key))),
        _ext("2.5.29.35", _seq(_tlv(0x80, _key_id(ca_key)))),
    ])
    del ca_key  # la clé de l'autorité n'est jamais enregistrée
    return ca_der, leaf_der, leaf_key, not_after


def fingerprint(der):
    h = hashlib.sha256(der).hexdigest().upper()
    return ":".join(h[i:i + 2] for i in range(0, len(h), 2))


def _pem_to_der(text):
    body = "".join(l for l in text.strip().splitlines() if not l.startswith("-----"))
    return base64.b64decode(body)


def ensure(tls_dir, names, ips, force=False):
    """Prépare les certificats dans tls_dir. Renvoie un dict : cert, key, ca, fingerprint, not_after, created, missing."""
    os.makedirs(tls_dir, exist_ok=True)
    paths = {k: os.path.join(tls_dir, f) for k, f in (("cert", CERT_FILE), ("key", KEY_FILE), ("ca", CA_FILE), ("meta", META_FILE))}
    meta = None
    if not force and all(os.path.isfile(paths[k]) for k in ("cert", "key", "ca", "meta")):
        try:
            with open(paths["meta"], encoding="utf-8") as f:
                meta = json.load(f)
            end = dt.datetime.fromisoformat(meta["not_after"])
            if end - dt.datetime.now(dt.timezone.utc) < dt.timedelta(days=RENEW_DAYS):
                meta = None  # bientôt expiré : on renouvelle
        except Exception:
            meta = None
    created = False
    if meta is None:
        ca_der, leaf_der, leaf_key, not_after = make_certificates(names, ips)
        with open(paths["key"], "w", encoding="ascii") as f:
            f.write(_private_pem(leaf_key))
        try:
            os.chmod(paths["key"], 0o600)
        except OSError:
            pass
        with open(paths["cert"], "w", encoding="ascii") as f:
            f.write(_pem("CERTIFICATE", leaf_der))
        with open(paths["ca"], "w", encoding="ascii") as f:
            f.write(_pem("CERTIFICATE", ca_der))
        meta = {"names": names, "ips": ips, "not_after": not_after.isoformat(), "created": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
                "ca_sha256": fingerprint(ca_der)}
        with open(paths["meta"], "w", encoding="utf-8") as f:
            json.dump(meta, f, ensure_ascii=False, indent=1)
        created = True
    missing = [n for n in names if n not in meta.get("names", [])] + [i for i in ips if i not in meta.get("ips", [])]
    with open(paths["ca"], encoding="ascii") as f:
        fp = fingerprint(_pem_to_der(f.read()))
    return {"cert": paths["cert"], "key": paths["key"], "ca": paths["ca"], "fingerprint": fp,
            "not_after": meta["not_after"], "created": created, "missing": missing}
