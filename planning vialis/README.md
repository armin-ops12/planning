# PlanTech — planning des techniciens (Vialis)

Planning d'équipe modifiable qui reprend la vue de l'ancien planning de supervision : un bloc par technicien « ÉQUIPE – NOM », les colonnes Heure | V | Nom | Adresse | Type, la colonne Déco / Reco / Autre, les fonds jaunes et les lignes ABSENT en rouge. On peut en plus créer, modifier, déplacer et supprimer les rendez-vous.

Il n'y a rien à installer : ce sont de simples fichiers (HTML, CSS, JavaScript) et un petit serveur Python optionnel, sans aucune dépendance.

---

## 1. Démarrer

### Mode partagé (recommandé pour l'équipe)

1. Python 3.9 ou plus récent doit être installé sur le poste qui sert de serveur ([python.org](https://www.python.org/downloads/), en cochant « Add python.exe to PATH »).
2. Double-cliquez sur **`Lancer-le-planning.bat`**, ou lancez la commande ci-dessous :
   ```
   python server.py
   ```
3. Le navigateur s'ouvre sur `https://localhost:8080`. La fenêtre noire affiche aussi l'adresse à donner aux collègues, par exemple `https://192.168.1.25:8080`.
4. **Laissez la fenêtre ouverte** tant que le planning doit être accessible.
5. La première fois, installez le **certificat HTTPS** sur chaque poste et chaque téléphone (section 7), sinon le navigateur affiche « connexion non sécurisée ».

Au tout premier lancement, la fenêtre noire affiche un **mot de passe provisoire différent pour chaque compte**. Ils sont aussi écrits dans `data/mots-de-passe-initiaux.txt` : donnez à chacun le sien, puis supprimez ce fichier.

Dans ce mode, toutes les modifications sont visibles **en temps réel** sur tous les postes connectés. Les données sont enregistrées dans `data/db.json`.

**Le dossier `data/` n'est pas sur GitHub**, et ne doit pas y aller : il contient les vrais rendez-vous, les comptes et la clé qui signe les connexions. Au premier lancement, le serveur le crée avec les données de départ (rendez-vous fictifs, un mot de passe provisoire par compte) et le certificat HTTPS (`data/tls/`). Pour mettre à jour le programme, remplacez les autres fichiers et **gardez votre dossier `data/`**.

### Mode local (essai, un seul poste)

Double-cliquez sur **`index.html`**. Le planning fonctionne entièrement dans le navigateur, mais les données restent **sur ce poste et dans ce navigateur uniquement**. Il n'y a pas de partage et pas de vraie sécurité : n'importe qui ayant accès au poste peut lire les données.

### Options du serveur

| Option | Effet |
|---|---|
| `--port 9000` | autre port (8080 par défaut) |
| `--host 127.0.0.1` | accessible **uniquement** depuis ce poste |
| `--data D:\planning-data` | dossier des données (`./data` par défaut) |
| `--no-browser` | ne pas ouvrir le navigateur au démarrage |
| `--cert serveur.crt --key serveur.key` | utiliser le certificat HTTPS fourni par le service informatique (fichiers PEM) |
| `--hosts planning.vialis.local,10.0.0.5` | noms ou adresses en plus dans le certificat fabriqué sur place |
| `--nouveau-certificat` | refabriquer le certificat (à réinstaller ensuite sur les appareils) |
| `--hsts` | demander aux navigateurs de toujours utiliser https pour ce nom (seulement si aucun autre service du même nom n'est en http) |
| `--http` | sans chiffrement (déconseillé : réseau interne de confiance uniquement) |
| `--journal C:\PlanTech\journal.txt` | écrire les messages du serveur dans un fichier (service sans fenêtre) |

Ces options marchent aussi avec le lanceur, par exemple `Lancer-le-planning.bat --port 9000`.

### Hébergement sur un serveur de l'entreprise

Pour faire tourner le planning en permanence sur un serveur, sans session ouverte et avec redémarrage automatique, le dossier **`hebergement/`** contient :

- **`FICHE-TECHNIQUE.md`** : la fiche pour le service informatique (prérequis, réseau, certificat, données, sauvegardes, exploitation, limites) ;
- **`installer-service-linux.sh`** : installation en service systemd sur Linux ;
- **`installer-service-windows.ps1`** : installation sur Windows Server, en tâche planifiée lancée au démarrage sous le compte SERVICE LOCAL.

Les deux scripts gardent les données à part du code, mettent à jour le code quand on les relance, et peuvent reprendre la base d'un poste existant (`--importer` / `-Importer`).

---

## 2. Comptes et droits

À la première connexion, chacun utilise le **mot de passe provisoire** affiché au premier lancement du serveur (section 1). L'application l'oblige ensuite à choisir son propre mot de passe, de **8 caractères minimum**. L'administrateur peut réinitialiser un mot de passe oublié dans **Administration → Comptes & accès**.

En mode local (sans serveur), le mot de passe initial reste `planning`.

| Identifiant | Rôle | Ce qu'il peut faire |
|---|---|---|
| `armin` | Administrateur | tout, y compris les techniciens, les comptes, les types, les créneaux, les jours fériés et les sauvegardes |
| `antonin`, `quentin`, `cedric`, `gael`, `loic` | Planificateur | créer, modifier, déplacer et supprimer les rendez-vous, déco/reco, absences et mémos |
| `jose`, `jerome` | Lecture seule (prestataires) | consulter le planning des prestataires et leur emploi du temps, sans rien pouvoir modifier |

En mode partagé, les droits sont **vérifiés par le serveur** : un compte en lecture seule ne peut rien modifier, même en contournant l'interface.

**Ce que voient les prestataires.** Par défaut, un compte en lecture seule ne voit que le planning des prestataires (José et Jérôme) : pas les rendez-vous, absences ni créneaux des techniciens internes, ni l'historique, ni la liste des comptes. Le réglage se trouve dans **Administration → Comptes & accès** :

- **le planning des prestataires uniquement** (par défaut) ;
- **uniquement leur propre planning** ;
- **tout le planning**.

En mode partagé, ce filtrage est fait **par le serveur** : les données des autres techniciens ne sont jamais envoyées au navigateur du prestataire, même en temps réel.

Pour ajouter ou modifier des techniciens et des comptes : **Administration → Techniciens** et **Administration → Comptes & accès**. Un compte peut être relié à un technicien : la vue Emploi du temps s'ouvre alors par défaut sur ce technicien. Les comptes en lecture seule, José et Jérôme, arrivent directement sur leur emploi du temps à la connexion : c'est « leur espace ».

---

## 3. Utilisation

### Les vues

| Vue | Touche | Contenu |
|---|---|---|
| Accueil | `0` | bureau : ma journée, la semaine, les urgences, les prochains jours fériés, les absences, le mémo d'équipe (cliquer sur un mémo, ou sur son crayon, pour le modifier) |
| Planning | `1` | la vue « comme avant » : la semaine de tous les techniciens |
| Jour | `2` | une colonne par technicien, pratique pour répartir les rendez-vous |
| Emploi du temps | `3` | la semaine d'un technicien, façon ENT / « mon bureau numérique » (liste agenda sur téléphone) |
| Mois | `4` | le calendrier du mois, avec les numéros de semaine et les jours fériés |
| Statistiques | `5` | volumes par commune, par type, par technicien et par statut, évolution, charge par créneau (voir plus bas) |
| Historique | `6` | qui a modifié quoi et quand |
| Administration | `7` | paramètres (réservée à l'administrateur) |

### Rendez-vous

- **Créer :** cliquez sur une case vide, ou utilisez le bouton **+ Créer**, ou la touche `N`.
- **Duo :** dans la fiche, cliquez sur plusieurs techniciens. Le rendez-vous apparaît chez chacun d'eux.
- **Déplacer :** glissez-déposez le rendez-vous vers un autre créneau, un autre jour ou un autre technicien.
  - Un **duo se déplace pour les deux** techniciens.
  - Si vous le lâchez chez un autre technicien, celui-ci remplace le technicien d'où vous l'avez pris.
- **Copier :** maintenez `Ctrl` pendant le glisser-déposer.
- **Changer la durée :** tirez le bas du rendez-vous.
- **Clic droit** sur un rendez-vous : menu rapide (statut, urgence, dupliquer, supprimer…).
- **Annuler / rétablir :** `Ctrl+Z` / `Ctrl+Y`, ou le bouton « Annuler » de la notification.
- **Statut :** Réalisé (fond **jaune**, comme sur l'ancien planning) ou Planifié (fond blanc).
- **URGENTE :** tant qu'elle n'est pas réalisée, la case est **rouge franc**. Une fois réalisée, elle garde une épaisse bordure rouge.
- **Saisie dans Procable :** case à cocher à côté de URGENTE (aussi dans le clic droit). Le rendez-vous passe en **vert**.
- **Commune :** menu déroulant Colmar, Ingersheim, Turckheim, Horbourg, Sundhoffen, ou « Autre village… » pour écrire le nom soi-même.
  - Pour ces 5 communes, la lettre s'affiche dans la colonne **V** (C = Colmar, I = Ingersheim, T = Turckheim, H = Horbourg, S = Sundhoffen), sans répéter « COL ».
  - Pour un autre village, ses 3 premières lettres s'affichent après l'adresse (par exemple WIN, EGU).

### Types d'intervention personnalisés

Vous pouvez créer vos propres types (par exemple `FIB` « Pose d'une fibre ») :

- **depuis la fiche d'un rendez-vous** : bouton **+ Nouveau** au bout de la liste des types. On saisit un code (6 lettres ou chiffres maximum), un libellé et une couleur, puis **Créer le type**. Le nouveau type est aussitôt sélectionné dans la fiche, sur ordinateur comme sur téléphone ;
- **depuis Administration → Types d'intervention** : bouton **Ajouter un type**. Cet écran montre aussi combien de rendez-vous utilisent chaque type.

Un nouveau type est disponible tout de suite pour toute l'équipe (mise à jour en temps réel) et apparaît dans les statistiques. La création de types est réservée à l'**administrateur** : les planificateurs ne voient pas le bouton, et le serveur refuse la modification s'ils essaient quand même.

Si vous supprimez un type qui sert encore, l'application prévient avant d'enregistrer : les rendez-vous concernés gardent leur code, mais il s'affiche en gris et compte dans « Autres codes ».

### Statistiques par commune

L'écran **Statistiques** commence par un bloc **Par commune et type d'intervention** :

- une **tuile par commune principale** (Colmar, Ingersheim, Turckheim, Horbourg, Sundhoffen), plus « Autres villages », avec le nombre de rendez-vous et les types les plus fréquents ;
- un **tableau commune × type** : par exemple, la case Colmar / RAC donne le nombre de raccordements à Colmar sur la période. Une ligne « Total » et une colonne « Total » complètent le tableau ;
- le même tableau pour les **Déco / Reco / Autre**.

Cliquez sur une commune, un type ou une case pour **filtrer toute la page** : chiffres clés, graphiques, technicien × type… Un bandeau rappelle la réponse, par exemple « 19 rendez-vous « RAC — Raccordement » à Colmar ». Les deux menus **Toutes les communes** et **Tous les types**, en haut, font la même chose. Un second clic, ou **Effacer les filtres**, revient à la vue complète.

La commune d'un rendez-vous est celle choisie dans la fiche. Pour les anciens rendez-vous sans commune, c'est la lettre V qui compte (C = Colmar…). Le bouton **CSV** exporte aussi le tableau par commune.

### Déco / Reco / Autre

Cliquez sur **+ Ajout** dans la colonne de droite d'une journée. Les choix possibles sont : Déco, Avisé, Filtre −, Filtre +, Impayé et Reconnexion, avec l'adresse et la commune. Ces lignes se glissent-déposent elles aussi.

Sur le planning, la ligne affiche d'abord l'**adresse**, puis le nom s'il reste de la place, et le type en 2 lettres : **DE** (Déco), **AV** (Avisé), **F−** / **F+** (Filtre), **IM** (Impayé), **RE** (Reconnexion).

### Absences et jours fériés

- **Bloquer**, sous le jour, déclare une absence, éventuellement sur plusieurs jours. Elle s'affiche en rouge « ABSENT ». Quatre choix de période :
  - **Journée**, **Matin** ou **Après-midi** ;
  - **Durée précise** : on choisit l'heure de début (« À partir de ») et le nombre de créneaux (« Pendant »), par exemple de 10h15 à 12h15. Sur plusieurs jours, les mêmes heures sont bloquées chaque jour.

### Créneaux spéciaux

Un créneau spécial est une **ligne en plus sur le planning de certains techniciens seulement** : tôt le matin, entre midi et deux, en soirée…

- Le bouton **Créneau**, sous chaque jour, ou **Administration → Créneaux & jours → Créneaux spéciaux → Ajouter** ouvre la fiche.
- On choisit **pour qui** (un ou plusieurs techniciens), **l'heure**, un **libellé** facultatif (« Soirée », « Tôt »…), et **quand** : ce jour seulement, ou plusieurs jours (du… au…, laisser la date de fin vide pour « sans fin »).
- La ligne apparaît avec une **★** et une teinte violette, uniquement sur les cartes des techniciens choisis. Dans la vue Jour, elle est hachurée pour les autres.
- On peut ensuite y poser un rendez-vous comme sur un créneau normal : il est marqué « créneau spécial » dans la liste des heures.
- Pour modifier ou supprimer un créneau spécial, cliquez sur son heure dans la colonne des heures, ou passez par l'Administration.
- **Les jours fériés sont calculés automatiquement pour toutes les années**, y compris Pâques, l'Ascension et la Pentecôte. Ceux d'Alsace-Moselle (Vendredi saint, 26 décembre) sont inclus. La journée est bloquée en rouge pour tout le monde, et un rendez-vous ne peut pas y être déposé.
- Dans **Administration → Jours fériés**, on peut désactiver un jour férié ou ajouter une fermeture (pont, journée d'entreprise…).

### Affichage et export

- **Affichage :**
  - densité : en mode « Planning ajusté à l'écran », **Compact** fait tenir la semaine entière sans défiler, **Confort** (par défaut) et **Large** donnent des cases plus hautes ;
  - **taille du texte de 80 à 160 %** (nom, adresse et type grossissent ensemble) ;
  - nombre de colonnes ;
  - fiche au survol ;
  - animations 3D ;
  - équipe affichée ;
  - techniciens masqués.
- **Mode sombre :** touche `D`.
- **Recherche :** `Ctrl+K`. Elle trouve un nom, une adresse ou une commune. Un clic sur un résultat (ou `Entrée`) **ouvre directement sa fiche** pour la modifier. On peut aussi taper « sem 12 » ou « 25/12 » pour aller à une date.
- **Exporter :**
  - CSV pour Excel ;
  - agenda `.ics` (Outlook, Google Agenda, téléphone) ;
  - impression A3 paysage.
- **Météo :** les puces météo de Colmar viennent d'Open-Meteo (internet). Sans connexion, elles ne s'affichent simplement pas.

---

## 4. Version mobile (téléphones des techniciens)

C'est une version faite pour le téléphone, **en plus** de la version ordinateur, qui ne change pas. Elle utilise le même serveur, les mêmes comptes et les mêmes données, mis à jour en temps réel.

### Ouvrir

Ajoutez `/mobile` à l'adresse du serveur, par exemple `https://192.168.1.25:8080/mobile`. Sur ordinateur, l'adresse habituelle ouvre toujours la version ordinateur.

### Installer sur le téléphone

**Android : l'application (APK), recommandée.**

1. Installez d'abord le certificat HTTPS sur le téléphone (section 7). Puis ouvrez l'adresse `…/mobile` dans Chrome et connectez-vous.
2. Dans l'onglet **Plus**, touchez **Télécharger l'application Android (APK)**. Vous pouvez aussi envoyer le fichier `PlanTech.apk` sur le téléphone.
3. Ouvrez le fichier téléchargé. Android demande d'autoriser l'installation depuis le navigateur : acceptez. L'application ne vient pas du Play Store, donc Play Protect peut afficher un avertissement : choisissez « Installer quand même ».
4. Au premier lancement, saisissez l'adresse du serveur, par exemple `192.168.1.25:8080`. L'application essaie d'abord `https://`. Si le certificat n'est pas encore installé, elle l'explique et propose de le télécharger. Vous pourrez changer l'adresse plus tard dans **Plus → Changer l'adresse du serveur**.

**iPhone, ou sans l'APK.** Une fois le certificat installé, ouvrez `…/mobile` dans le navigateur et choisissez **Ajouter à l'écran d'accueil** (sur iPhone, dans Safari : Partager → Sur l'écran d'accueil). En `https://`, l'installation est complète : plein écran et ouverture sans réseau.

### Ce qu'on peut faire

- **Journée** :
  - les rendez-vous dans l'ordre, avec « En cours », « Dans 20 min » et « Prochain » ;
  - les créneaux libres, la pause, les absences et blocages, les déco/reco ;
  - un résumé en haut : nombre de RDV, à faire, urgents.
- **Semaine** et **Chercher** : la recherche porte sur le nom, l'adresse, la commune, le téléphone, la référence et les notes.
- **Fiche d'un rendez-vous** :
  - Itinéraire et Copier l'adresse ;
  - Appeler ;
  - SMS avec messages prêts : « J'arrive dans 15 minutes », « Je suis en retard », « Je suis devant chez vous », ou message libre.
- **Itinéraire** :
  - avec Google Maps, Waze, ou Plans sur iPhone ;
  - l'application peut être retenue une fois pour toutes (réglage dans **Plus**).
- **Tournée** :
  - tous les rendez-vous restants de la journée dans Google Maps, dans l'ordre des horaires, au départ de votre position ;
  - les déco/reco peuvent être ajoutées en fin de tournée ;
  - 10 arrêts au maximum, une limite de Google Maps.
- **Prendre un rendez-vous** (planificateurs et administrateur) :
  - bouton **+** ou touche sur un créneau libre ;
  - choix du technicien ou d'un binôme ;
  - bouton « Prochain libre » ;
  - choix de la durée ;
  - conflits et jours fériés signalés.
- **Sur un rendez-vous existant** : « Marquer réalisé » et « Saisi dans Procable » en un geste, ou bien modifier, dupliquer, supprimer. Une suppression peut être annulée.
- **Alertes** : si quelqu'un ajoute, déplace ou retire un rendez-vous sur votre planning des 7 prochains jours, le téléphone vibre et affiche un message.
- **Hors connexion** :
  - la dernière copie du planning reste consultable : 2 semaines passées et 4 mois à venir ;
  - rien ne peut être modifié avant le retour du réseau ;
  - la reconnexion est automatique.
- Thème sombre, texte agrandi.

### Prestataires (José, Jérôme)

Les prestataires peuvent seulement **consulter**. L'application affiche la mention « Lecture » et ne propose ni bouton +, ni modification, ni suppression. Ils voient le planning des prestataires, selon le réglage de l'administrateur (section 2), et gardent l'itinéraire, l'appel et le SMS. Le serveur refuse toute modification venant de ces comptes, même en contournant l'application.

### Sur le terrain, en 4G : à prévoir avec le service informatique

Le serveur tourne sur le réseau de l'entreprise. En 4G, le téléphone ne peut donc pas le joindre. Il faut l'une de ces solutions, **à décider avec le service informatique** :

- le VPN de l'entreprise sur les téléphones ;
- un réseau privé de type Tailscale, qui relie le serveur et les téléphones ;
- un accès publié par le service informatique (passerelle ou proxy de l'entreprise, avec son propre certificat).

Même en HTTPS, n'ouvrez **jamais** le serveur directement sur internet : il est prévu pour le réseau interne. Sans l'une de ces solutions, l'application fonctionne au dépôt (en Wi-Fi) et garde sa copie de la journée pour la consulter dehors.

### Reconstruire l'APK (facultatif)

La page mobile est chargée depuis le serveur. Les améliorations de la version mobile arrivent donc sur les téléphones **sans réinstaller l'APK**. Il ne faut le reconstruire que si l'on change l'application Android elle-même (dossier `android/`, en Java, sans bibliothèque).

Avec Android Studio, ou avec le SDK Android et Java 17 :

```
cd android
gradlew assembleRelease
```

Copiez ensuite `android/app/build/outputs/apk/release/app-release.apk` à la racine du planning, sous le nom `PlanTech.apk`.

La clé de signature se règle dans `android/keystore.properties`, un fichier qui ne va jamais sur GitHub. Sans ce fichier, l'APK est signé avec la clé de débogage. Un APK signé avec une autre clé que le précédent ne peut pas le remplacer : il faut d'abord désinstaller l'ancienne application du téléphone.

---

## 5. À vérifier ou compléter (lu sur les photos ou deviné)

Tout se modifie dans **Administration**, sans toucher au code.

- **Communes du menu déroulant** et leur lettre V : voir **Statuts & codes**. Les autres villages proposés en saisie libre : **Données & options**.
- **Types REF, P3P et GP** : leur signification exacte n'était pas lisible. Voir **Types d'intervention**, où l'on peut aussi créer ses propres types.
- **Équipes** : Jérôme est en RACCO et Gaël en MAINTENANCE. Les autres ont été mis en EXPLOIT par défaut. Voir **Techniciens**.
- **Données d'exemple** : toutes **fictives** (noms et adresses inventés). La semaine 44 (26 au 30 octobre 2026) montre la présentation de l'ancien planning. La semaine 50 (7 au 11 décembre 2026) contient des rendez-vous qui montrent les communes, les urgences, la saisie dans Procable et les déco/reco. Pour tout effacer : bouton sur l'Accueil, ou **Administration → Données & options**.

---

## 6. Sauvegardes

- **Automatique (mode partagé) :** une copie par jour dans `data/backups/`, conservée 60 jours.
- **Manuelle :** **Administration → Données & options → Télécharger une sauvegarde (.json)**. Le même écran permet de **restaurer** une sauvegarde.
- La sauvegarde contient les mots de passe sous forme **chiffrée de façon irréversible** (PBKDF2). Rangez-la tout de même dans un endroit privé.
- Pour changer de poste serveur, copiez tout le dossier, `data/` compris. Le dossier `data/` n'étant pas sur GitHub, un téléchargement depuis GitHub ne le contient pas.

---

## 7. Réseau et sécurité

### HTTPS (chiffrement)

Le serveur fonctionne en **HTTPS par défaut** : les mots de passe et les rendez-vous circulent chiffrés sur le réseau. Les anciennes adresses en `http://` sont renvoyées automatiquement vers `https://`.

Il y a deux possibilités pour le certificat :

1. **Certificat du service informatique (conseillé en entreprise).** Le service informatique fournit un certificat pour le nom du serveur, déjà reconnu par les postes et les téléphones de l'entreprise. Lancez alors :
   ```
   python server.py --cert serveur.crt --key serveur.key
   ```
   Il n'y a rien à installer sur les appareils.
2. **Certificat fabriqué sur place (par défaut).** Au premier lancement, le serveur crée une petite autorité de certification « PlanTech », propre à ce poste, et un certificat pour ses noms et adresses.
   - La clé de l'autorité n'est **jamais enregistrée** : elle ne peut servir à rien d'autre.
   - Le certificat est valable environ 2 ans. Il se renouvelle seul un mois avant la fin, et il faut alors le réinstaller sur les appareils.

Avec le certificat fabriqué sur place, installez **une seule fois** le fichier `PlanTech-certificat.crt` sur chaque appareil.
- Sur le serveur, il se trouve dans `data/tls/`.
- Depuis n'importe quel appareil, il se télécharge à l'adresse `http://<adresse-du-serveur>:8080/certificat`.
- **Vérifiez l'empreinte** avant d'installer : elle doit être identique à celle affichée par le serveur au démarrage (« Empreinte SHA-256 »).

Installation selon l'appareil :

- **Windows (Edge, Chrome) :** double-cliquez sur **`Installer-le-certificat.bat`**. Sur un autre poste que le serveur, il demande l'adresse du serveur et télécharge le certificat.
- **Firefox :** Paramètres → Vie privée et sécurité → Certificats → cocher « Utiliser les certificats du système ».
- **Android :** téléchargez le certificat. Puis **Paramètres → Sécurité → Chiffrement et identifiants → Installer un certificat → Certificat CA**, et choisissez `PlanTech-certificat.crt`. Si le certificat manque, l'application PlanTech propose ces deux étapes.
- **iPhone / iPad :**
  1. Ouvrez l'adresse `…/certificat` dans Safari et acceptez le téléchargement du profil.
  2. **Réglages → Général → VPN et gestion de l'appareil** : installez le profil PlanTech.
  3. **Réglages → Général → Informations → Réglages des certificats** : activez la confiance totale pour PlanTech.

Si le nom ou l'adresse IP du serveur change, la fenêtre noire le signale. Relancez alors avec `--nouveau-certificat`, puis réinstallez le certificat sur les appareils.

### Autres protections

- **Accès réseau.** Le serveur est joignable par **tous les postes du réseau** sur le port 8080. **Demandez l'accord du service informatique** avant de le faire tourner sur le réseau de l'entreprise. Pour un usage sur ce seul poste, lancez-le avec `--host 127.0.0.1`.
- **Mots de passe.**
  - Stockés sous forme irréversible : PBKDF2-SHA256, 200 000 tours, sel aléatoire.
  - 8 caractères minimum ; les mots de passe trop courants (« motdepasse », « azerty »…, avec ou sans chiffres à la fin), les suites de chiffres et l'identifiant lui-même sont refusés.
  - Un mot de passe provisoire unique par compte.
- **Sessions.** Elles sont signées (HMAC-SHA256) et invalidées dès qu'un mot de passe ou un rôle est changé, ou qu'un compte est désactivé (le temps réel est alors coupé aussitôt).
- **Connexion.**
  - Depuis un même poste, 10 échecs sur un compte, ou 30 tous comptes confondus, en 10 minutes bloquent temporairement ce poste.
  - Le temps de réponse est le même, que l'identifiant existe ou non.
- **Droits.** Ils sont vérifiés par le serveur à chaque action (administrateur, planificateur, lecture seule). Les prestataires ne reçoivent que ce qu'ils ont le droit de voir.
- **Fichiers servis.** Seuls les fichiers de l'application sont servis : jamais `data/`, le code du serveur, `android/` ni `.git`.
- **En-têtes de sécurité** sur toutes les pages :
  - une politique de contenu (CSP) qui interdit tout script étranger ;
  - une protection contre l'intégration dans une autre page ;
  - d'autres en-têtes du même type.
- **Fichiers sensibles.** Ceux de `data/` ne sont lisibles que par le compte qui fait tourner le serveur. Sous Windows, cela dépend des droits du dossier.

### Tests de sécurité

```
python -m unittest tests/test_securite.py -v
python -m unittest tests/test_securite_avance.py -v
```

Un troisième jeu de tests ouvre l'application dans un vrai navigateur (Chromium) et vérifie qu'aucun texte piégé ne s'exécute ni ne s'insère dans les pages, ainsi que la politique de contenu et les exports. Il demande Node.js et Playwright :

```
node tests/test_navigateur.js
```

Ces tests lancent le serveur sur une copie de l'application, avec une base neuve : les vraies données ne sont jamais touchées. Le détail des contrôles et des résultats est dans **`RAPPORT-SECURITE.md`**.

---

## 8. Fichiers

```
index.html               page de l'application
Lancer-le-planning.bat   lanceur Windows (double-clic)
Installer-le-certificat.bat  installe le certificat HTTPS sur un poste Windows
server.py                serveur partagé (Python, sans dépendance)
certificats.py           fabrication du certificat HTTPS (Python, sans dépendance)
css/app.css              design (clair / sombre, animations 3D)
js/core.js               dates, semaines ISO, jours fériés, utilitaires
js/seed.js               données de départ (techniciens, comptes, types, exemple)
js/store.js              stockage (serveur temps réel ou local), annuler / rétablir
js/ui.js                 fenêtres, menus, info-bulles, glisser-déposer
js/forms.js              fiches (rendez-vous, déco/reco, absence) et actions
js/views-*.js            les différentes vues
mobile.html              version mobile (adresse …/mobile)
css/mobile.css           design de la version mobile
js/mobile.js             version mobile : journée, semaine, recherche, fiches, itinéraire, hors connexion
manifest.webmanifest     installation sur l'écran d'accueil (nom, icônes)
sw.js                    copie des fichiers de la version mobile pour l'ouvrir sans réseau
assets/                  icône de l'application
PlanTech.apk             application Android à installer sur les téléphones
android/                 code source de l'application Android
tests/test_securite.py   tests de sécurité automatiques
hebergement/             installation sur un serveur (Linux, Windows) et fiche technique pour le service informatique
RAPPORT-SECURITE.md      rapport de sécurité (mesures, tests, résultats)
data/                    base, clé des sessions, certificat HTTPS et sauvegardes (créé au premier lancement, jamais envoyé sur GitHub)
```

Le planning est prévu pour durer : les jours fériés sont calculés pour n'importe quelle année, les années à 53 semaines sont gérées, et il n'y a ni dépendance externe ni abonnement.
