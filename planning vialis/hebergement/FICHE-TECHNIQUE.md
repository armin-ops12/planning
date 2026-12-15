# PlanTech — fiche technique d'hébergement

Document destiné au service informatique. Il décrit ce qu'il faut pour héberger PlanTech sur un serveur de l'entreprise, sous Windows ou sous Linux, et comment l'exploiter.

PlanTech version 1.0.0. Les scripts d'installation et les fichiers cités sont dans le dossier `hebergement/` de l'application.

---

## 1. En bref

| | |
|---|---|
| **Nature** | Application web de planning des techniciens : un serveur, et des navigateurs ou téléphones qui s'y connectent |
| **Serveur** | Un seul programme Python (`server.py`, environ 1 200 lignes) et le module `certificats.py` (environ 300 lignes) |
| **Dépendances** | Python 3.9 ou plus récent, **bibliothèque standard uniquement**. Aucun paquet pip, aucune base de données, aucun serveur web à installer |
| **Clients** | Navigateur récent (Edge, Chrome, Firefox, Safari). Sur Android, application `PlanTech.apk`, qui affiche la version mobile du site |
| **Données** | Un fichier JSON (`db.json`), avec une copie automatique par jour |
| **Réseau** | **Un seul port TCP entrant** (8080 par défaut). **Aucune connexion sortante** depuis le serveur |
| **Ressources** | Environ 30 Mo de mémoire (mesuré). Moins de 1 Mo de code. Quelques Mo de données par an |
| **Comptes** | Comptes propres à l'application, trois rôles : administrateur, planificateur, lecture seule |
| **Sécurité** | HTTPS (TLS 1.2 et 1.3), mots de passe hachés (PBKDF2-SHA256), droits vérifiés par le serveur. Détail dans `RAPPORT-SECURITE.pdf` |

---

## 2. Fonctionnement

```
  Postes (navigateur) ──┐
                        ├── HTTPS, un seul port ──►  server.py  ──►  dossier des données
  Téléphones (appli) ───┘   (8080 par défaut)        (compte de        db.json, backups/,
                                                      service)         secret.key, tls/
```

- Le serveur est un **processus unique, multi-thread**. Il sert les fichiers de l'application (liste fermée : `index.html`, `mobile.html`, `js/`, `css/`, `assets/`...) et une API JSON sous `/api/`.
- **Temps réel** : chaque navigateur ouvert garde une connexion HTTPS longue (`/api/events`, flux « Server-Sent Events »). Le serveur y envoie les modifications des autres utilisateurs, et un signe de vie toutes les 15 secondes. Si la connexion est coupée, le navigateur se reconnecte seul après 3 secondes.
- Les données sont **en mémoire**. Elles sont **écrites sur disque 0,4 seconde après chaque modification**, de façon atomique : fichier temporaire, écriture forcée sur le disque (fsync), puis remplacement. Le fichier `db.json` est donc toujours complet, même en cas de coupure.
- Une **copie par jour** de la base est gardée dans `backups/`, pendant 60 jours.
- Une ancienne adresse en `http://` est **redirigée vers `https://` sur le même port**.

---

## 3. Prérequis

| | |
|---|---|
| **Système** | Windows Server 2016 ou plus récent, ou Windows 10/11. Ou Linux avec systemd : Debian 11+, Ubuntu 22.04+, RHEL/Rocky/AlmaLinux 9 |
| **Python** | 3.9 ou plus récent, avec le module `ssl` (présent en standard). **Windows** : installateur de python.org, option « Install for all users » (le compte du service ne peut pas utiliser un Python installé dans un profil utilisateur). **RHEL 8** : `python3` y est en 3.6, installer le paquet `python3.11` |
| **Machine** | Une petite machine virtuelle suffit : 1 vCPU, 512 Mo de mémoire, 1 Go de disque |
| **Nom DNS** | Conseillé, par exemple `plantech.<domaine-interne>` |
| **Certificat** | Conseillé : certificat de l'autorité interne pour ce nom (section 6) |

---

## 4. Fichiers à déployer

Seuls ces fichiers sont nécessaires sur le serveur. Les scripts d'installation copient exactement cette liste :

```
server.py              serveur (Python)
certificats.py         fabrication d'un certificat HTTPS quand aucun n'est fourni
index.html             application (ordinateurs)
mobile.html            application (téléphones)
manifest.webmanifest   installation de la version mobile sur l'écran d'accueil
sw.js                  fonctionnement de la version mobile sans réseau
PlanTech.apk           application Android, téléchargeable depuis le serveur
js/  css/  assets/     scripts, styles et icônes de l'application
hebergement/           cette fiche et les scripts d'installation
```

Ne sont **pas** à déployer : `android/` (code source de l'APK), `tests/`, les fichiers `.bat` (prévus pour un poste de travail), les rapports. Un éventuel dossier `data/` d'un poste existant ne se copie pas avec le code : il se reprend avec l'option d'import (section 8).

---

## 5. Installation

### 5.1 Linux (systemd)

Depuis le dossier de l'application :

```
sudo bash hebergement/installer-service-linux.sh
```

| Élément | Emplacement | Propriétaire et droits |
|---|---|---|
| Code | `/opt/plantech` | root, lecture seule pour le service |
| Données | `/var/lib/plantech` | compte `plantech`, droits 700 (fichiers 600) |
| Réglages | `/etc/plantech/plantech.conf` | root:plantech, 640 |
| Service | `/etc/systemd/system/plantech.service` | root |
| Messages | `journalctl -u plantech` | |

Ce que fait le script :

1. Il vérifie Python (3.9+).
2. Il crée le compte système `plantech`, sans mot de passe et sans connexion possible (shell `nologin`).
3. Il copie le code et crée le dossier des données.
4. Il crée `plantech.conf` s'il n'existe pas. Ce fichier n'est jamais écrasé ensuite.
5. Il installe, active et démarre le service, puis vérifie qu'il répond (`/api/ping`).

Il **ne modifie pas le pare-feu** : il affiche les commandes à utiliser (`firewall-cmd` ou `ufw`).

Options :

| Option | Effet |
|---|---|
| `--importer DOSSIER` | reprendre la base d'une installation existante (section 8) |
| `--python /usr/bin/python3.11` | choisir l'interpréteur |
| `--desinstaller` | retirer le service et le code. Les données, les réglages et le compte sont gardés |
| `--aide` | afficher l'aide |

**Réglages.** Ils se modifient dans `/etc/plantech/plantech.conf` (ligne `PLANTECH_OPTIONS`), puis `systemctl restart plantech`. Ne pas modifier le fichier `plantech.service` sur le serveur : l'installeur le réécrit à chaque mise à jour. Pour un ajustement durable, utiliser `systemctl edit plantech`.

- **Port 443 directement** : mettre `--port 443` dans `plantech.conf`, et ajouter par `systemctl edit plantech` :
  ```
  [Service]
  AmbientCapabilities=CAP_NET_BIND_SERVICE
  CapabilityBoundingSet=CAP_NET_BIND_SERVICE
  ```
- **Autre dossier de données** : changer `--data`, et ajouter `ReadWritePaths=<dossier>` par `systemctl edit plantech`.

**Durcissement du service** (dans `plantech.service`) :

- aucun privilège : `NoNewPrivileges`, aucune capacité ;
- système en lecture seule, sauf le dossier des données (`ProtectSystem=strict`, `ReadWritePaths`) ;
- pas d'accès aux dossiers personnels, ni aux périphériques ;
- appels système limités à ceux d'un service ordinaire ;
- familles réseau limitées à IPv4, IPv6 et sockets locaux ;
- fichiers créés lisibles par le seul compte du service (`UMask=0077`).

Note de `systemd-analyze security plantech.service` : **1.7, « OK »** (0 = le plus restreint, 10 = aucune restriction).

### 5.2 Windows

Dans PowerShell **ouvert en administrateur**, depuis le dossier de l'application :

```
powershell -ExecutionPolicy Bypass -File .\hebergement\installer-service-windows.ps1 -OuvrirPareFeu
```

| Élément | Emplacement | Droits |
|---|---|---|
| Code | `C:\Program Files\PlanTech` | Administrateurs et SYSTEM : contrôle total. SERVICE LOCAL et Utilisateurs : lecture |
| Données | `C:\ProgramData\PlanTech` | Administrateurs et SYSTEM : contrôle total. SERVICE LOCAL : modification. **Aucun autre compte** |
| Lancement | Tâche planifiée `PlanTech` | Compte SERVICE LOCAL, au démarrage de Windows, sans session ouverte |
| Messages | `C:\ProgramData\PlanTech\journal.txt` | Au-delà de 5 Mo, l'ancien journal est gardé en `journal.txt.1` |

Le serveur tourne sous **SERVICE LOCAL**. C'est un compte intégré de Windows : sans mot de passe, avec des droits réduits, sans accès au réseau sous une identité. Les droits sont posés par SID : ils fonctionnent quelle que soit la langue de Windows.

**Relance automatique.** La tâche démarre avec Windows. Un second déclencheur la relance toutes les 5 minutes si le serveur s'est arrêté ; il est sans effet si le serveur tourne déjà (une seule instance à la fois).

Paramètres :

| Paramètre | Effet |
|---|---|
| `-Port 8080` | port d'écoute |
| `-Certificat fichier.pem -Cle cle.pem` | certificat du service informatique (section 6). Ils sont copiés dans `C:\ProgramData\PlanTech\certificat` |
| `-NomsDns nom1,nom2` | sans certificat fourni : noms DNS à inclure dans le certificat fabriqué sur place |
| `-Hsts` | imposer https aux navigateurs pour ce nom |
| `-Python C:\...\python.exe` | choisir l'interpréteur. Il est détecté sinon |
| `-Importer DOSSIER` | reprendre la base d'une installation existante (section 8) |
| `-OuvrirPareFeu` | règle entrante « PlanTech (TCP port) », profils Domaine et Privé |
| `-Dossier`, `-Donnees` | autres emplacements pour le code et les données |
| `-Desinstaller` | retirer la tâche, la règle de pare-feu et le code. Les données sont gardées |

Le script vérifie tout (Python, fichiers, certificat, base à importer) **avant** de modifier quoi que ce soit. Les réglages choisis sont gardés dans `C:\Program Files\PlanTech\reglages-service.json` : pour une mise à jour, il suffit de relancer le script sans paramètre. L'aide complète s'affiche avec `Get-Help .\hebergement\installer-service-windows.ps1 -Full`.

**Port 443** : il est utilisable sous Windows, sauf s'il est déjà pris par IIS ou un autre service (HTTP.sys).

**Préférence pour un « vrai » service Windows.** Si le service informatique utilise déjà un outil pour cela (NSSM, WinSW...), il peut lancer la même commande que la tâche planifiée :

```
"C:\Program Files\Python312\python.exe" -B -u "C:\Program Files\PlanTech\server.py" --no-browser --port 8080 --data "C:\ProgramData\PlanTech" --journal "C:\ProgramData\PlanTech\journal.txt"
```

### 5.3 Options du serveur

Ce sont les options de `server.py`, valables sous Windows et Linux :

| Option | Effet |
|---|---|
| `--port 8080` | port d'écoute (https, avec redirection de http sur le même port) |
| `--host 0.0.0.0` | adresse d'écoute (toutes les cartes réseau par défaut) |
| `--data DOSSIER` | dossier des données |
| `--cert FICHIER --key FICHIER` | certificat et clé fournis (PEM) |
| `--hosts nom1,nom2` | noms DNS en plus dans le certificat fabriqué sur place |
| `--nouveau-certificat` | refabriquer le certificat fabriqué sur place |
| `--hsts` | en-tête Strict-Transport-Security (un an) |
| `--journal FICHIER` | écrire les messages dans un fichier (service sans fenêtre) |
| `--no-browser` | ne pas ouvrir de navigateur au démarrage |
| `--http` | sans chiffrement (déconseillé) |

Variables d'environnement reconnues : `PORT`, `HOST`, `PLANTECH_DATA`.

---

## 6. Certificat HTTPS

### Option A : certificat du service informatique (conseillée)

C'est la meilleure solution : les postes et téléphones de l'entreprise reconnaissent déjà l'autorité interne, et rien n'est à installer sur les appareils.

- **Format PEM** (texte qui commence par `-----BEGIN`).
- Le fichier du certificat contient le **certificat du serveur, puis les certificats intermédiaires**.
- Le nom utilisé par les utilisateurs doit figurer dans le certificat (champ SAN).
- La **clé privée ne doit pas être protégée par un mot de passe** : le service démarre sans intervention. Elle est protégée par les droits du fichier (Linux : `root:plantech 640` dans `/etc/plantech` ; Windows : dossier des données).
- Les téléphones doivent aussi reconnaître l'autorité interne, en général par la gestion de flotte (MDM).

**Mise en place sous Linux :**

```
install -m 640 -o root -g plantech certificat.pem /etc/plantech/certificat.pem
install -m 640 -o root -g plantech cle.pem        /etc/plantech/cle.pem
```

Puis, dans `/etc/plantech/plantech.conf`, activer la ligne d'exemple avec `--cert` et `--key`, et lancer `systemctl restart plantech`.

**Mise en place sous Windows :** relancer le script avec `-Certificat` et `-Cle`.

**Renouvellement :** remplacer les deux fichiers et redémarrer le service (Linux), ou relancer le script avec les nouveaux fichiers (Windows).

**Conversion d'un fichier .pfx** (avec OpenSSL ; ajouter `-legacy` si OpenSSL 3 refuse un ancien .pfx) :

```
openssl pkcs12 -in plantech.pfx -clcerts -nokeys -out certificat.pem
openssl pkcs12 -in plantech.pfx -cacerts -nokeys >> certificat.pem
openssl pkcs12 -in plantech.pfx -nocerts -nodes -out cle.pem
```

### Option B : certificat fabriqué sur place (par défaut)

Sans `--cert`, le serveur fabrique au premier démarrage une petite autorité de certification propre à cette installation, et un certificat pour le nom de la machine, ses adresses IP et les noms ajoutés avec `--hosts`.

- La clé de cette autorité **n'est jamais enregistrée** : elle sert une seule fois, à signer le certificat du serveur.
- Le certificat est valable 825 jours (limite acceptée par les navigateurs et les iPhone). Il est renouvelé au démarrage du serveur pendant son dernier mois de validité : un redémarrage du service à ce moment suffit.
- Le fichier `tls/PlanTech-certificat.crt` (dans le dossier des données) est **à installer sur chaque appareil**. Il se télécharge aussi à l'adresse `http://<serveur>:<port>/certificat`. Son empreinte SHA-256 s'affiche au démarrage (journal), pour vérification.
- Au renouvellement, il faut réinstaller le nouveau certificat sur les appareils.

### Paramètres TLS

- **TLS 1.2 et 1.3 uniquement.**
- En TLS 1.2, uniquement des suites ECDHE avec AES-GCM ou ChaCha20 : chiffrement authentifié et confidentialité persistante.
- Compression TLS désactivée.

---

## 7. Réseau

| Flux | Détail |
|---|---|
| **Entrant** | 1 port TCP (8080 par défaut), depuis les postes et les téléphones |
| **Sortant depuis le serveur** | **Aucun.** Au démarrage seulement, une résolution DNS de son propre nom |
| **Sortant depuis les navigateurs** | Facultatif : météo (`api.open-meteo.com`, seules les coordonnées des villes sont envoyées). Se désactive dans Administration → Données & options. Le bouton « Itinéraire » d'un téléphone ouvre Google Maps, Waze ou Plans avec l'adresse du rendez-vous, à la demande de l'utilisateur |

- **Connexions longues** : le flux temps réel (`/api/events`) reste ouvert tant que la page est ouverte, avec un signe de vie toutes les 15 secondes. Un pare-feu qui coupe les connexions inactives ne pose pas de problème : le navigateur se reconnecte.
- **Téléphones hors des locaux** : passer par le VPN de l'entreprise, ou par une passerelle publiée par le service informatique. **Ne jamais exposer le serveur directement sur internet.**
- **Reverse proxy** : non prévu en l'état (section 11).

---

## 8. Données et sauvegardes

Contenu du dossier des données (`/var/lib/plantech` ou `C:\ProgramData\PlanTech`) :

| Fichier | Rôle |
|---|---|
| `db.json` | toute la base : rendez-vous, techniciens, comptes (mots de passe hachés), réglages, historique des modifications |
| `backups/db-AAAA-MM-JJ.json` | une copie par jour, 60 jours conservés |
| `secret.key` | clé qui signe les sessions. Si elle est perdue ou changée, chacun doit simplement se reconnecter |
| `tls/` | certificat fabriqué sur place (option B) |
| `certificat/` | Windows : certificat et clé fournis (option A) |
| `journal.txt` | Windows : messages du serveur |
| `mots-de-passe-initiaux.txt` | créé au premier démarrage seulement : un mot de passe provisoire par compte. **À distribuer, puis supprimer** |

- **Volume** : de l'ordre de quelques centaines d'octets par rendez-vous. Par exemple, 10 000 rendez-vous font environ 3 à 4 Mo.
- **Sauvegarde** : inclure tout le dossier dans la sauvegarde du serveur. `db.json` peut être copié à chaud, car il est toujours écrit de façon atomique.
- **Restauration** :
  1. arrêter le service ;
  2. remettre `db.json` (depuis la sauvegarde du serveur ou depuis `backups/`) ;
  3. redémarrer.

  Un administrateur peut aussi restaurer depuis l'application (Administration → Données & options).
- **Reprise d'une installation existante** (par exemple le poste qui sert de serveur aujourd'hui) : `--importer` (Linux) ou `-Importer` (Windows), en indiquant son dossier `data`. Le script reprend la base et ses sauvegardes. Il refuse si le nouveau dossier contient déjà une base. Les comptes et mots de passe sont conservés, et les utilisateurs se reconnectent une fois.

---

## 9. Exploitation

| Action | Linux | Windows |
|---|---|---|
| État | `systemctl status plantech` | `Get-ScheduledTask PlanTech`, ou le Planificateur de tâches |
| Arrêter | `systemctl stop plantech` | `Disable-ScheduledTask PlanTech` puis `Stop-ScheduledTask PlanTech` (sinon la relance automatique le redémarre) |
| Démarrer | `systemctl start plantech` | `Enable-ScheduledTask PlanTech` puis `Start-ScheduledTask PlanTech` |
| Messages | `journalctl -u plantech` | `C:\ProgramData\PlanTech\journal.txt` |
| Mise à jour | relancer `installer-service-linux.sh` depuis la nouvelle version | relancer `installer-service-windows.ps1` depuis la nouvelle version |
| Désinstallation | `--desinstaller` | `-Desinstaller` |

- **Supervision** : `GET https://<serveur>:<port>/api/ping` répond `200` avec `{"ok": true, "version": "1.0.0", ...}`. Pas d'authentification nécessaire, et aucune donnée du planning n'est renvoyée.
- **Messages** : démarrage, adresses, certificat, erreurs. **Aucun mot de passe n'y est écrit** : en service, le serveur indique seulement le fichier où trouver les mots de passe provisoires.
- **Arrêt** :
  - sous Linux, le serveur enregistre la base avant de s'arrêter ;
  - sous Windows, l'arrêt de la tâche termine le processus. Seules les modifications des 0,4 dernières secondes pourraient manquer.
- **Mises à jour** : le code est remplacé en entier, et les données et réglages sont conservés. Il est conseillé de les faire hors des heures d'utilisation, après une copie du dossier des données.
- **Redémarrage automatique** : sous Linux, 5 secondes après un arrêt anormal ; sous Windows, dans les 5 minutes.

---

## 10. Sécurité

Le détail est dans **`RAPPORT-SECURITE.pdf`** : mesures, tests, résultats, risques restants. En résumé :

- **Mots de passe** : PBKDF2-SHA256, 200 000 itérations, sel aléatoire. Non réversibles. 8 caractères minimum ; les mots de passe courants (« motdepasse », « azerty »…, suivis ou non de chiffres), les suites de chiffres et l'identifiant lui-même sont refusés.
- **Sessions** : jetons signés HMAC-SHA256, valables 30 jours. Ils sont invalidés quand le mot de passe change, quand le rôle change ou quand le compte est désactivé ; le flux temps réel ouvert est alors coupé aussitôt.
- **Connexion** : depuis un même poste, 10 échecs sur un même compte, ou 30 tous comptes confondus, en 10 minutes bloquent temporairement ce poste. Une connexion réussie à un autre compte ne remet pas le compteur à zéro. Le changement de mot de passe est limité de la même façon. Le temps de réponse est identique, que l'identifiant existe ou non.
- **Droits** : vérifiés par le serveur à chaque requête, selon le rôle.
- **Fichiers servis** : liste fermée. Jamais les données, ni le code du serveur.
- **En-têtes** : politique de contenu (CSP) stricte, protection contre l'intégration dans une autre page (X-Frame-Options), `nosniff`, `Referrer-Policy`, HSTS en option. L'en-tête `Server` n'indique ni la version de PlanTech ni celle de Python.
- **Requêtes** : taille limitée (64 Ko pour la connexion et les comptes, 40 Mo pour la restauration d'une sauvegarde), 100 connexions simultanées au plus par poste. Une sauvegarde restaurée passe les mêmes contrôles qu'une modification normale.
- **Service** : compte dédié sans privilège, code en lecture seule, données accessibles au seul compte du service.

**Vérification par le service informatique** : les tests de sécurité automatiques se lancent sur une copie, sans toucher aux données réelles, depuis le dossier source complet (qui contient `tests/`) :

```
python -m unittest tests/test_securite.py -v
python -m unittest tests/test_securite_avance.py -v
```

Un troisième jeu de tests ouvre l'application dans un vrai navigateur (Chromium) et vérifie qu'aucun texte piégé ne s'exécute ni ne s'insère dans les pages, ainsi que la politique de contenu et les exports. Il demande Node.js et Playwright :

```
node tests/test_navigateur.js
```

Tout autre outil d'analyse de l'entreprise (scanner TLS, analyse de code, test d'intrusion) peut être utilisé sur une installation de test.

---

## 11. Limites connues et adaptations possibles

| Sujet | Situation actuelle | Adaptation possible sur demande |
|---|---|---|
| **Reverse proxy** (IIS, nginx, F5...) | Non prévu. Derrière un proxy, toutes les requêtes viendraient de l'adresse du proxy : le blocage après trop d'échecs et la limite de connexions par poste s'appliqueraient alors à tout le monde. Le jeton de session figure aussi dans l'URL du flux temps réel, ce qui compte si le proxy journalise les URL | Option pour reconnaître la vraie adresse des postes, et documentation de la configuration du proxy |
| **Journal des accès HTTP** | Aucun journal des requêtes. L'application garde l'historique des modifications (qui a modifié quoi et quand, 10 000 dernières entrées), consultable par les utilisateurs autorisés | Journal des connexions et des accès, au format demandé |
| **Annuaire (Active Directory)** | Comptes propres à l'application | Connexion par l'annuaire. Demanderait probablement une bibliothèque externe |
| **Haute disponibilité** | Une seule instance. Ne jamais lancer deux serveurs sur le même dossier de données | Non prévue : inutile au volume d'une équipe |
| **Conteneur** | Pas d'image fournie | Fichier de conteneur prêt à l'emploi |

### État des vérifications des scripts

- **Linux** : le script a été exécuté de bout en bout sur une machine de test, avec un faux `systemctl` qui démarre le serveur comme le ferait systemd (même compte, même commande). Les points vérifiés :
  - installation, droits des fichiers et compte de service ;
  - réponse du serveur, certificat fourni avec chaîne intermédiaire, HSTS ;
  - mise à jour (données et réglages conservés), import, désinstallation ;
  - enregistrement de la base à l'arrêt ;
  - absence des mots de passe dans les messages.

  Le fichier `plantech.service` a été contrôlé avec `systemd-analyze verify` et `systemd-analyze security`, mais pas encore exécuté sous un vrai systemd. Il n'a pas été testé non plus avec SELinux en mode strict.
- **Windows** : le script a été analysé (syntaxe PowerShell) et sa logique exécutée sous PowerShell 7 avec des équivalents simulés des commandes Windows (tâche planifiée, droits, pare-feu). Le serveur réellement lancé par la commande de la tâche a répondu, avec le certificat fabriqué et avec un certificat fourni. Le script **n'a pas encore été exécuté sur un Windows Server réel** : à valider sur une machine de test avant la mise en service.

---

## 12. Points à valider ensemble

1. Sur quel système sera hébergé le planning : Windows Server ou Linux ? Machine virtuelle ou conteneur ?
2. Quel nom d'adresse et quel port ?
3. Un certificat de l'autorité interne peut-il être fourni pour ce nom (fichiers PEM, ou .pfx à convertir) ?
4. Y aura-t-il un reverse proxy devant l'application ?
5. La connexion doit-elle se faire avec les comptes Windows (Active Directory), ou les comptes propres à l'application conviennent-ils ?
6. Des journaux d'accès sont-ils nécessaires, et sous quelle forme ?
7. Comment les téléphones des techniciens accéderont-ils au serveur depuis le terrain (VPN, autre) ?
8. Y a-t-il des exigences sur le stockage des données ou sur l'endroit où vont les sauvegardes ?
