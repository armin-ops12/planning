# PlanTech — planning des techniciens (Vialis)

Planning d'équipe modifiable qui reprend la vue de l'ancien planning de supervision : un bloc par technicien « ÉQUIPE – NOM », les colonnes Heure | V | Nom | Adresse | Type, la colonne Déco / Reco / Autre, les fonds jaunes et les lignes ABSENT en rouge. On peut en plus créer, modifier, déplacer et supprimer les rendez-vous.

Il n'y a rien à installer : ce sont de simples fichiers (HTML, CSS, JavaScript) et un petit serveur Python optionnel, sans aucune dépendance.

---

## 1. Démarrer

### Mode partagé (recommandé pour l'équipe)

1. Python 3.8 ou plus récent doit être installé sur le poste qui sert de serveur ([python.org](https://www.python.org/downloads/), en cochant « Add python.exe to PATH »).
2. Double-cliquez sur **`Lancer-le-planning.bat`**, ou lancez la commande ci-dessous :
   ```
   python server.py
   ```
3. Le navigateur s'ouvre sur `http://localhost:8080`. La fenêtre noire affiche aussi l'adresse à donner aux collègues, par exemple `http://192.168.1.25:8080`.
4. **Laissez la fenêtre ouverte** tant que le planning doit être accessible.

Dans ce mode, toutes les modifications sont visibles **en temps réel** sur tous les postes connectés. Les données sont enregistrées dans `data/db.json`.

**Le dossier `data/` n'est pas sur GitHub**, et ne doit pas y aller : il contient les vrais rendez-vous, les comptes et la clé qui signe les connexions. Au premier lancement, le serveur le crée avec les données de départ (rendez-vous fictifs, mot de passe `planning` pour tous). Pour mettre à jour le programme, remplacez les autres fichiers et **gardez votre dossier `data/`**.

### Mode local (essai, un seul poste)

Double-cliquez sur **`index.html`**. Le planning fonctionne entièrement dans le navigateur, mais les données restent **sur ce poste et dans ce navigateur uniquement**. Il n'y a pas de partage et pas de vraie sécurité : n'importe qui ayant accès au poste peut lire les données.

### Options du serveur

| Option | Effet |
|---|---|
| `--port 9000` | autre port (8080 par défaut) |
| `--host 127.0.0.1` | accessible **uniquement** depuis ce poste |
| `--data D:\planning-data` | dossier des données (`./data` par défaut) |
| `--no-browser` | ne pas ouvrir le navigateur au démarrage |

Ces options marchent aussi avec le lanceur, par exemple `Lancer-le-planning.bat --port 9000`.

---

## 2. Comptes et droits

À la première connexion, le mot de passe initial est **`planning`**. L'application oblige ensuite chacun à choisir son propre mot de passe.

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
| Accueil | `0` | bureau : ma journée, la semaine, les urgences, les prochains jours fériés, les absences, le mémo d'équipe |
| Planning | `1` | la vue « comme avant » : la semaine de tous les techniciens |
| Jour | `2` | une colonne par technicien, pratique pour répartir les rendez-vous |
| Emploi du temps | `3` | la semaine d'un technicien, façon ENT / « mon bureau numérique » (liste agenda sur téléphone) |
| Mois | `4` | le calendrier du mois, avec les numéros de semaine et les jours fériés |
| Statistiques | `5` | volumes par type, par technicien et par statut, évolution, charge par créneau |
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

Ajoutez `/mobile` à l'adresse du serveur, par exemple `http://192.168.1.25:8080/mobile`. Sur ordinateur, l'adresse habituelle ouvre toujours la version ordinateur.

### Installer sur le téléphone

**Android : l'application (APK), recommandée.**

1. Sur le téléphone, ouvrez l'adresse `…/mobile` dans Chrome et connectez-vous.
2. Dans l'onglet **Plus**, touchez **Télécharger l'application Android (APK)**. Vous pouvez aussi envoyer le fichier `PlanTech.apk` sur le téléphone.
3. Ouvrez le fichier téléchargé. Android demande d'autoriser l'installation depuis le navigateur : acceptez. L'application ne vient pas du Play Store, donc Play Protect peut afficher un avertissement : choisissez « Installer quand même ».
4. Au premier lancement, saisissez l'adresse du serveur, par exemple `192.168.1.25:8080`. Vous pourrez la changer plus tard dans **Plus → Changer l'adresse du serveur**.

**iPhone, ou sans l'APK.** Dans le navigateur, choisissez **Ajouter à l'écran d'accueil** (sur iPhone, dans Safari : Partager → Sur l'écran d'accueil). Avec une adresse en `http://`, on obtient un simple raccourci : l'installation complète (plein écran, ouverture sans réseau) demande une adresse en `https://`. C'est pour cela que l'APK est conseillé sur Android : il marche aussi en `http://`.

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
- un accès sécurisé en `https://` (serveur intermédiaire avec certificat).

N'ouvrez **jamais** le serveur HTTP directement sur internet. Sans l'une de ces solutions, l'application fonctionne au dépôt (en Wi-Fi) et garde sa copie de la journée pour la consulter dehors.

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
- **Types REF, P3P et GP** : leur signification exacte n'était pas lisible. Voir **Types d'intervention**.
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

- En mode partagé, le serveur est joignable par **tous les postes du réseau** sur le port 8080. **Demandez l'accord du service informatique** avant de le faire tourner sur le réseau de l'entreprise. Pour un usage sur ce seul poste, lancez-le avec `--host 127.0.0.1`.
- La connexion se fait en HTTP simple (non chiffré) : à utiliser **uniquement sur le réseau interne**, jamais exposé sur internet. Pour les téléphones en 4G, voir la section 4 (VPN ou accès sécurisé).
- Côté serveur :
  - mots de passe chiffrés (PBKDF2) ;
  - sessions signées ;
  - trop d'échecs de connexion bloquent temporairement l'adresse ;
  - le dossier `data/` et le code Python ne sont jamais servis au navigateur.

---

## 8. Fichiers

```
index.html               page de l'application
Lancer-le-planning.bat   lanceur Windows (double-clic)
server.py                serveur partagé (Python, sans dépendance)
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
sw.js                    copie des fichiers de la version mobile pour l'ouvrir sans réseau (en https)
assets/                  icône de l'application
PlanTech.apk             application Android à installer sur les téléphones
android/                 code source de l'application Android
data/                    base de données, clé des sessions et sauvegardes (créé au premier lancement, jamais envoyé sur GitHub)
```

Le planning est prévu pour durer : les jours fériés sont calculés pour n'importe quelle année, les années à 53 semaines sont gérées, et il n'y a ni dépendance externe ni abonnement.
