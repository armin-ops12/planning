# Rapport de sécurité — PlanTech

| Rubrique | Détail |
|---|---|
| **Date** | 10 décembre 2026 |
| **Version examinée** | serveur PlanTech 1.0.0 avec HTTPS, version mobile, application Android 1.1 |
| **Réalisé par** | Claude Code (assistant d'IA d'Anthropic), qui a aussi écrit le code. Une relecture indépendante par le service informatique reste recommandée (section 8). |
| **Méthode** | relecture du code, 30 tests automatiques (421 vérifications), tests dans un vrai navigateur, outils d'audit sslyze et bandit |

---

## 1. Résumé

**Trois actions ont été menées :**

1. Les données clients ont été remplacées par des données fictives, et l'historique du dépôt a été réécrit pour effacer les anciennes.
2. Le serveur est passé en **HTTPS par défaut**.
3. L'application a été soumise à une campagne de tests de sécurité. Chaque problème trouvé a été corrigé, puis vérifié par un test automatique.

**Résultats :**

| Indicateur | Résultat |
|---|---|
| Problèmes trouvés pendant l'audit | **12**, de gravité critique à faible |
| Problèmes corrigés dans le code | **12 sur 12** |
| Tests automatiques | **30 tests, 421 vérifications : toutes réussies** |
| Code malveillant (XSS) injecté dans 39 champs, affiché sur 23 écrans | **0 exécution, 0 balise insérée, 0 violation de la politique de sécurité** |
| Chiffrement (sslyze) | **aucune faiblesse connue** : TLS 1.2 et 1.3 uniquement, suites modernes, pas de Heartbleed, ROBOT ni CCS |
| Analyse du code Python (bandit) | **aucun problème réel** : 10 alertes, toutes expliquées (section 6.4) |
| Dépendances externes | **aucune** : Python standard côté serveur, JavaScript sans bibliothèque |

Les points qui restent ouverts ne relèvent pas du code. Ce sont des décisions à prendre avec le service informatique : le certificat, l'accès en 4G et le poste serveur (section 7).

---

## 2. Périmètre et méthode

**Ce qui a été examiné :**

- `server.py` (1 175 lignes) : serveur web, API, temps réel, HTTPS. Python standard, sans bibliothèque externe.
- `certificats.py` (284 lignes) : fabrication du certificat HTTPS, en Python standard.
- La version ordinateur et la version mobile : HTML, CSS et JavaScript, sans bibliothèque ni CDN.
- L'application Android (`android/`) : une fenêtre web sur la version mobile.

**Comment :**

- **Relecture du code**, ligne à ligne, des parties sensibles : connexion, sessions, droits, fichiers servis, affichage des données.
- **Tests automatiques** (`tests/test_securite.py`). Ils démarrent le vrai serveur, en HTTPS, sur une copie de l'application avec une base neuve. Ils l'attaquent ensuite comme le ferait un utilisateur malveillant : jetons falsifiés, accès aux fichiers interdits, dépassement de droits, données piégées. On peut les relancer à tout moment, en une minute.
- **Tests dans un vrai navigateur** (Chromium, piloté par Playwright 1.63). Du code malveillant est enregistré dans tous les champs. Chaque écran de la version ordinateur et de la version mobile est ensuite affiché, pour vérifier que rien ne s'exécute.
- **Outils d'audit reconnus :** sslyze 7.0.1 (configuration HTTPS), bandit 1.9.4 (code Python) et OpenSSL.
- **Contre-épreuve :** la faille la plus grave (n° 1) a été rejouée sur l'ancienne version du code. Le test échoue bien sur l'ancienne version et réussit sur la nouvelle.

**Limites :**

- Tests réalisés sous Linux (Python 3.13, OpenSSL 3.5). Le comportement de Windows, qui ignore les majuscules dans les noms de fichiers, a été **simulé**. Il n'a pas été testé sur un vrai poste Windows.
- L'application Android 1.1 a été compilée, signée et inspectée. Elle n'a pas été essayée sur un vrai téléphone.
- Aucun test d'intrusion n'a été mené par une personne extérieure.

---

## 3. Données clients

- **Remplacement.** Les 51 rendez-vous d'exemple de la semaine 44 portaient des noms et des adresses de clients. Ils ont été remplacés par des noms et des rues inventés, tirés au hasard.
  - Une vérification automatique a confirmé qu'aucun ancien nom ni aucune ancienne adresse ne subsiste.
  - Les rendez-vous de la semaine 50 sont eux aussi fictifs.
- **Historique Git.** Il a été entièrement réécrit : le dépôt repart d'une nouvelle version initiale, déjà propre. Une recherche sur tout l'historique ne trouve plus aucune ancienne donnée.
- **Démonstration en ligne.** L'ancienne démonstration a été supprimée, car son historique contenait les anciennes données. La nouvelle ne contient que des données fictives.
- **Dossier `data/`.** C'est là que se trouvent les vraies données : base, comptes, clé des sessions, certificat et sauvegardes. Il n'est jamais envoyé sur GitHub (exclu par `.gitignore`, vérifié), et le serveur ne le sert jamais au navigateur (vérifié par 46 tentatives d'accès, test 21).

**Reste à faire :** GitHub conserve une copie de l'ancienne version dans les pages des demandes de fusion n° 1 et n° 2. Ces copies, internes à GitHub, ne s'effacent pas depuis le dépôt. Pour les supprimer, il faut demander au support GitHub d'effacer ces deux demandes, ou supprimer puis recréer le dépôt. Le dépôt est privé.

---

## 4. Mesures de sécurité en place

| Domaine | Mesure |
|---|---|
| **Chiffrement** | HTTPS par défaut, TLS 1.2 et 1.3 uniquement. Suites à chiffrement authentifié (AES-GCM, ChaCha20) avec confidentialité persistante. Les adresses `http://` sont renvoyées vers `https://`, et un envoi en clair n'est jamais traité. HSTS en option. |
| **Certificat** | Deux possibilités : <br>• certificat du service informatique (`--cert` / `--key`) ; <br>• autorité « PlanTech » fabriquée sur place, dont la clé privée est détruite aussitôt : elle ne peut signer aucun autre certificat. <br>Certificat serveur RSA 2048 / SHA-256, valable 825 jours, renouvelé automatiquement. Empreinte affichée pour la vérification. |
| **Mots de passe** | PBKDF2-SHA256, 200 000 tours, sel aléatoire. 8 caractères minimum. Au premier lancement, un mot de passe provisoire **différent par compte**, à changer à la première connexion. |
| **Connexion** | Blocage après 10 échecs en 10 minutes. Même réponse et même durée, que l'identifiant existe ou non. |
| **Sessions** | Jeton signé HMAC-SHA256 (clé aléatoire de 48 octets), valable 30 jours. Invalidé dès que le mot de passe change ou que le compte est désactivé ou change de rôle. |
| **Droits** | Vérifiés par le serveur à chaque action (administrateur, planificateur, lecture seule). Une liste de modifications contenant une seule opération interdite est refusée entièrement. Les prestataires ne reçoivent que leurs données, y compris en temps réel. |
| **Données reçues** | Taille limitée, format JSON strict. Identifiants, couleurs, codes et dates contrôlés (aucun caractère HTML). Textes libres neutralisés à l'affichage. |
| **Navigateur** | Politique de contenu (CSP) stricte : aucun script étranger ni script dans la page. Interdiction d'afficher le planning dans une autre page (anti-clickjacking). En-têtes `nosniff`, `Referrer-Policy`, `Permissions-Policy` et COOP. Pas de partage avec d'autres sites (CORS). Pas de cookie, donc pas d'attaque CSRF. |
| **Fichiers** | Seuls les fichiers de l'application sont servis (liste blanche) : jamais `data/`, le code Python, `android/` ni `.git`. Fichiers sensibles lisibles par le seul compte du serveur. |
| **Disponibilité** | Délais d'attente (10, 15 et 60 s) contre les connexions muettes. Écriture atomique de la base. Sauvegarde quotidienne gardée 60 jours. |
| **Chaîne d'approvisionnement** | Aucune dépendance à installer ni à mettre à jour. Aucun fichier chargé depuis internet. |

---

## 5. Problèmes trouvés et corrigés

| N° | Gravité | Problème | Correction | Preuve |
|---|---|---|---|---|
| 1 | **Critique** (serveur Windows ou Mac) | L'adresse `/Data/db.json`, avec une majuscule, contournait le blocage du dossier `data/` : **toute la base (rendez-vous, comptes, empreintes des mots de passe) était lisible sans connexion**. Windows et macOS ne distinguent pas majuscules et minuscules dans les noms de fichiers. | Liste blanche des fichiers servis, comparaisons insensibles à la casse, refus des noms piégés (`..`, `.`, espaces, caractère nul, encodages). | Test 21 : 46 tentatives d'accès, dont `/Data/`, `/DATA/`, `%2e%2e`, `..\`, `C:/`. Sur l'ancien code (comportement Windows simulé) : réponse 200 avec la base. Sur le nouveau : 404. |
| 2 | **Élevée** | Mot de passe initial **`planning` commun à tous les comptes**, écrit dans le README. Le changement n'était imposé que par l'interface. Quiconque lit le README pouvait donc prendre un compte jamais utilisé, celui d'un prestataire par exemple. | Mot de passe provisoire aléatoire, unique par compte, affiché au premier lancement. Un avertissement au démarrage liste les comptes encore sur « planning ». | Test 35 : « planning » refusé sur les 8 comptes, 8 mots de passe tous différents. |
| 3 | **Élevée** | **Connexion en clair (HTTP)** : sur le Wi-Fi ou le réseau, les mots de passe et les rendez-vous pouvaient être lus. | HTTPS par défaut, redirection automatique, TLS 1.2 minimum, suites modernes. | Tests 01 à 07 et sslyze (section 6.3). |
| 4 | **Élevée** | **Injection de code (XSS)** par les champs techniques : statut, identifiant, couleurs, codes. Un planificateur pouvait glisser du code dans les pages des autres utilisateurs. Sans protection, il aurait pu voler la session d'un administrateur. | Contrôle strict de ces champs par le serveur, et politique de contenu (CSP) qui bloque tout script injecté. | Test 45 et test navigateur : 12 charges refusées par le serveur ; 0 exécution sur 23 écrans. |
| 5 | Moyenne | Aucun en-tête de sécurité : pas de CSP, et le planning pouvait être affiché dans une page piégée (clickjacking). | CSP stricte, `X-Frame-Options: DENY` et autres en-têtes. Trois boutons « Réessayer » adaptés à la CSP. | Test 10 : 40 vérifications. |
| 6 | Moyenne | Mots de passe de **4 caractères** acceptés. | 8 caractères minimum (serveur et interfaces). Le mot de passe proposé par l'administrateur est tiré par un générateur cryptographique. | Test 34. |
| 7 | Faible | **Énumération des comptes** : la réponse était plus lente quand l'identifiant existait. | Calcul factice identique pour un identifiant inconnu. | Test 36 : écart de temps inférieur à 0,15 s, même message. |
| 8 | Faible | Quand le serveur refusait une requête sans la lire (session expirée, droit manquant), il coupait la connexion brutalement. Le navigateur affichait alors « serveur injoignable » au lieu du vrai message. | Le contenu de la requête est lu avant la fermeture, qui se fait proprement. | Tests 22, 30, 41 et 42. |
| 9 | Faible | L'en-tête `Server` annonçait les versions de Python et de l'application. | En-tête réduit à « PlanTech ». | Test 10. |
| 10 | Faible | Clé des sessions, base et mots de passe provisoires lisibles par tous les comptes du poste (Linux, Mac). | Droits 600 : propriétaire seul. | Test 60. |
| 11 | Faible | Un rendez-vous mal formé, envoyé par un planificateur, pouvait bloquer l'affichage des prestataires (erreur 500). | Contrôle du format ; éléments abîmés ignorés. | Test 44. |
| 12 | Faible | La liste des échecs de connexion n'était pas bornée et pouvait grossir sans fin. | Liste purgée au-delà de 5 000 adresses. | Relecture. |

Au passage, la chaîne de certificats envoyée par le serveur a été allégée : le certificat de l'autorité n'y est plus inclus, ce qui supprime l'avertissement de sslyze. L'identifiant de clé SHA-1 imposé par la norme X.509 est aussi marqué comme non sécuritaire.

---

## 6. Résultats détaillés

### 6.1 Tests automatiques : 30 tests, 421 vérifications, 100 % réussies

| Domaine | Vérifications | Ce qui est contrôlé |
|---|---|---|
| HTTPS et TLS | 24 | Certificat valable pour le nom et l'adresse IP. Certificat refusé sans l'autorité PlanTech. TLS 1.0 et 1.1 refusés, 1.2 et 1.3 acceptés. Renvoi http vers https, sans injection par l'en-tête `Host`. Téléchargement du certificat public. Clé de l'autorité jamais enregistrée. |
| En-têtes, partage entre sites | 43 | CSP, anti-clickjacking, `nosniff`, `Referrer-Policy` et en-tête `Server` sur les pages, l'API et les erreurs. Aucun accès depuis un autre site (CORS). |
| Fichiers servis | 148 | Fichiers de l'application accessibles. 46 chemins piégés refusés : `data/` sous toutes ses formes, `server.py`, `.git`, `android/`, `/etc/passwd`, chemins Windows, encodages simples et doubles, caractère nul, très long chemin. Méthodes HTTP interdites refusées. |
| Connexion et sessions | 72 | API inaccessible sans jeton (11 routes). 11 jetons falsifiés refusés : mauvaise clé, contenu modifié, expiré, compte inconnu, ancienne version. Déconnexion des autres appareils au changement de mot de passe. Compte désactivé. Politique de mots de passe. Mots de passe provisoires. Énumération. Blocage après 10 échecs. |
| Droits et isolation | 105 | Un prestataire ne voit que son périmètre (ni comptes, ni historique), ne peut rien modifier dans aucune collection, et ne peut atteindre ni les sauvegardes, ni la restauration, ni les comptes. Un planificateur ne peut toucher ni aux techniciens, ni aux paramètres, ni aux comptes, et un mélange permis + interdit est refusé en bloc. Le temps réel n'envoie au prestataire ni le contenu caché, ni l'historique, ni la liste des comptes. Contrôle des champs techniques. |
| Données reçues, robustesse | 15 | JSON cassé, UTF-8 invalide, longueurs négative, non numérique ou énorme, 2 001 opérations, identifiant trop long. Connexion muette fermée (« slowloris »). Le serveur reste disponible. |
| Données enregistrées | 14 | Droits des fichiers sensibles. Format des empreintes de mots de passe. Taille de la clé des sessions. |

Pour relancer ces tests : `python -m unittest tests/test_securite.py -v`.

### 6.2 Test dans le navigateur (XSS et CSP)

Du code malveillant (`<img onerror=…>`, `<svg onload=…>`, sortie d'attribut `" onmouseover=…`) a été enregistré par un planificateur et par l'administrateur, de deux façons :

- **12 champs techniques** : couleurs, codes, statut, type, date, identifiant, technicien. **Tous refusés par le serveur.**
- **27 champs de texte libre** : nom de l'application, entreprise, libellés, communes, nom, adresse, notes, téléphone et référence d'un rendez-vous, déco, absence, mémo, créneau spécial, technicien et compte, plus les textes de l'historique. Ces textes sont acceptés, car ce sont des données normales. Il faut donc qu'ils soient neutralisés à l'affichage.

23 écrans ont ensuite été parcourus :

- **version ordinateur** : connexion, Accueil, Planning, Jour, Emploi du temps, Mois, Statistiques, Historique, fiche du rendez-vous, recherche et les 7 onglets d'Administration ;
- **version mobile** : un planificateur et un prestataire, avec la journée et la fiche.

| Contrôle | Résultat |
|---|---|
| Code exécuté | **0** |
| Balise ou attribut injecté dans la page | **0** |
| Violation de la politique de contenu (CSP) | **0** : la CSP ne gêne aucun écran normal |
| Erreur JavaScript | **0** |
| Mode hors connexion du mobile (service worker) | enregistré et fonctionnel en HTTPS |

Avant correction, le même test trouvait des balises injectées sur tous les écrans, par les couleurs, le statut et l'identifiant (problème n° 4). Seule la CSP, ajoutée pendant cet audit, empêchait leur exécution.

### 6.3 Configuration HTTPS (sslyze 7.0.1)

| Contrôle | Résultat |
|---|---|
| SSL 2.0, SSL 3.0, TLS 1.0, TLS 1.1 | **refusés** |
| TLS 1.2 | 3 suites seulement, toutes ECDHE + AES-GCM ou ChaCha20 |
| TLS 1.3 | AES-128-GCM, AES-256-GCM, ChaCha20-Poly1305 |
| Confidentialité persistante | oui |
| Heartbleed, ROBOT, injection CCS, renégociation non sécurisée | **non vulnérable** |
| Compression TLS (attaque CRIME) | désactivée |
| Protection contre le repli de version (TLS_FALLBACK_SCSV) | oui |
| Chaîne de certificats | valide avec l'autorité PlanTech, ordre correct, sans SHA-1 |
| Échange de clés post-quantique (X25519MLKEM768) | oui, avec OpenSSL 3.5 ; selon la version de Python installée sur le serveur |

### 6.4 Analyse du code Python (bandit 1.9.4)

| Alerte | Nombre | Analyse |
|---|---|---|
| B324 : SHA-1 | 1 | **Fausse alerte.** C'est l'identifiant de clé exigé par la norme X.509 (RFC 5280), qui n'a aucun rôle de sécurité. Il est désormais marqué comme tel. Les signatures utilisent SHA-256. |
| B104 : écoute sur toutes les interfaces | 2 | **Voulu** : c'est ce qui permet aux autres postes d'utiliser le planning. `--host 127.0.0.1` limite le serveur au poste lui-même. |
| B110 : erreur ignorée | 7 | **Voulu** : envoi temps réel vers un appareil déjà déconnecté, sauvegarde secondaire, détection des adresses réseau. Ces erreurs ne doivent pas arrêter le serveur. |

### 6.5 Contrôles manuels

- **Mode `--http`** : fonctionne, avec un avertissement dans la fenêtre du serveur.
- **Mode certificat du service informatique** (`--cert` / `--key`) : fonctionne. L'adresse `/certificat` n'est alors plus proposée.
- **Fichier de certificat introuvable** : message clair, et le serveur ne démarre pas.
- **Base existante** dont des comptes sont encore sur « planning » : la liste de ces comptes s'affiche au démarrage.
- **Empreinte du certificat** : identique dans la fenêtre du serveur, dans `Installer-le-certificat.bat` et dans le calcul OpenSSL.
- **Application Android 1.1** : signée avec la même clé que la 1.0, donc elle se met à jour sans désinstallation. Elle reconnaît les certificats installés par l'utilisateur et essaie d'abord `https://`. Une erreur de certificat n'est jamais ignorée : l'application explique comment installer le certificat.

---

## 7. Risques restants et recommandations

| Priorité | Sujet | Recommandation |
|---|---|---|
| **1** | **Comptes existants** | Si le serveur tourne déjà avec une ancienne base, réinitialisez dans **Administration → Comptes & accès** les comptes signalés au démarrage, ceux qui ont encore « planning ». |
| **1** | **Copie GitHub des demandes n° 1 et n° 2** | Demander leur suppression au support GitHub, ou recréer le dépôt (section 3). |
| **2** | **Certificat** | Utiliser de préférence un certificat fourni par le service informatique. Il évite d'installer l'autorité PlanTech sur chaque appareil. |
| **2** | **Accès en 4G** | Passer par le VPN de l'entreprise ou une passerelle gérée par le service informatique. **Ne jamais exposer le serveur directement sur internet.** |
| **2** | **Poste serveur** | Poste toujours allumé, à jour, avec antivirus. Dossier `data/` accessible au seul compte du serveur. Sauvegarde de `data/backups/` copiée ailleurs (partage réseau sauvegardé). |
| **3** | **Écran de connexion** | Décocher « Afficher les profils sur l'écran de connexion » (Administration → Données & options). Sinon, la liste des identifiants est visible sans connexion. |
| **3** | **Durée des sessions** | Les sessions durent 30 jours, et se déconnecter sur un appareil n'annule pas le jeton côté serveur : seul un changement de mot de passe le fait. En cas de téléphone perdu, changer le mot de passe du compte. On peut raccourcir la durée si nécessaire. |
| **3** | **Données personnelles (RGPD)** | Le planning contient des noms, adresses et téléphones de clients. À inscrire au registre des traitements, avec une durée de conservation (purge disponible dans Administration). Si l'on touche « Itinéraire », l'adresse est envoyée à Google, Waze ou Apple. La météo n'envoie que les coordonnées de la ville, et se désactive. |
| **3** | **Compte administrateur** | Il a tous les droits (restauration complète, mots de passe). Le réserver à une ou deux personnes, avec un mot de passe long. |
| **4** | **Évolutions possibles** | Connexion par l'annuaire de l'entreprise (Active Directory) ou double authentification. Hébergement sur un serveur de l'entreprise. Journal des connexions. |
| **4** | **Mode local** (`index.html` ouvert sans serveur) | Réservé aux essais. Il n'a pas de vraie sécurité : les données restent dans le navigateur du poste. |

---

## 8. Pour le service informatique

**Vérifier soi-même** (Python 3.9 ou plus récent, rien à installer) :

```
python -m unittest tests/test_securite.py -v     # 30 tests, environ 1 minute, sur une copie : aucune donnée réelle touchée
python server.py --cert serveur.crt --key serveur.key   # avec un certificat de l'entreprise
```

Le code est court et lisible :

- `server.py` : environ 1 200 lignes ;
- `certificats.py` : environ 300 lignes ;
- JavaScript sans bibliothèque.

Il peut être relu en quelques heures. Les outils utilisés pour cet audit (sslyze, bandit, ou tout scanner de l'entreprise) peuvent être relancés sur un poste de test.

**Décisions à prendre :**

1. le poste ou le serveur qui héberge le planning ;
2. le certificat (fourni par l'entreprise ou fabriqué sur place) ;
3. l'accès des téléphones hors des locaux (VPN) ;
4. la sauvegarde du dossier `data/` ;
5. l'ouverture du port (8080 par défaut) sur le réseau interne uniquement.

**Proposition :** un essai d'un mois avec l'équipe, sur le réseau interne, en parallèle de l'ancien outil, puis un bilan avec le service informatique.
