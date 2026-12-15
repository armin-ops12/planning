# PlanTech — planning des techniciens

Application web de planning d'équipe : un petit serveur Python, et les navigateurs des postes qui s'y connectent.

- **Python 3.9 ou plus récent, bibliothèque standard uniquement** : aucun paquet à installer, aucune base de données, aucun serveur web.
- **Un seul port TCP entrant** (8080 par défaut), en HTTPS. **Aucune connexion sortante** depuis le serveur.
- Une petite machine virtuelle suffit : 1 vCPU, 1 Go de mémoire, 2 Go de disque. Mesuré sur une base d'essai de 13 ans (116 000 rendez-vous) : 340 Mo de mémoire, une base de 47 Mo, 2,6 Mo par copie compressée.

```
server.py         serveur (Python)
certificats.py    certificat HTTPS fabriqué sur place, si aucun n'est fourni
index.html        application
js/ css/ assets/  scripts, styles et icône de l'application
hebergement/      scripts d'installation en service (Linux, Windows)
```

---

## Installation

### Linux (systemd)

```
sudo bash hebergement/installer-service-linux.sh
```

| | |
|---|---|
| Code | `/opt/plantech` (root, lecture seule pour le service) |
| Données | `/var/lib/plantech` (compte système `plantech`, droits 700) |
| Réglages | `/etc/plantech/plantech.conf`, puis `systemctl restart plantech` |
| Messages | `journalctl -u plantech` |

Le service tourne sous un compte dédié sans privilège, avec un système de fichiers en lecture seule hors du dossier des données. Le script ne modifie pas le pare-feu : il affiche la commande à utiliser.

### Windows

Dans PowerShell ouvert en administrateur :

```
powershell -ExecutionPolicy Bypass -File .\hebergement\installer-service-windows.ps1 -OuvrirPareFeu
```

| | |
|---|---|
| Code | `C:\Program Files\PlanTech` |
| Données | `C:\ProgramData\PlanTech` (accessible aux seuls administrateurs, SYSTEM et SERVICE LOCAL) |
| Lancement | tâche planifiée `PlanTech`, au démarrage, sous SERVICE LOCAL, relancée si elle s'arrête |
| Messages | `C:\ProgramData\PlanTech\journal.txt` |

Python doit être installé pour tous les utilisateurs. Aide complète : `Get-Help .\hebergement\installer-service-windows.ps1 -Full`.

Les deux scripts gardent les données à part du code. Relancés depuis une nouvelle version, ils mettent le code à jour sans toucher aux données ni aux réglages.

### Premier lancement

Le serveur crée la base et **un mot de passe provisoire par compte**, écrit dans `mots-de-passe-initiaux.txt` (dossier des données). Chacun change le sien à la première connexion. **Supprimez ce fichier une fois les mots de passe distribués.** Les comptes se gèrent ensuite dans **Administration → Comptes & accès**.

---

## Certificat HTTPS

**Certificat de l'entreprise (conseillé).** Fichiers PEM : le certificat suivi des intermédiaires, et la clé privée sans mot de passe.

- Linux : décommenter la ligne `--cert` / `--key` dans `plantech.conf`.
- Windows : relancer le script avec `-Certificat certificat.pem -Cle cle.pem`.
- Depuis un fichier .pfx :
  ```
  openssl pkcs12 -in plantech.pfx -clcerts -nokeys -out certificat.pem
  openssl pkcs12 -in plantech.pfx -cacerts -nokeys >> certificat.pem
  openssl pkcs12 -in plantech.pfx -nocerts -nodes -out cle.pem
  ```

**Sinon, certificat fabriqué sur place.** Le serveur crée sa propre autorité, dont la clé n'est jamais enregistrée. Le fichier `tls/PlanTech-certificat.crt` (dossier des données) est à déployer sur les postes, par exemple par GPO. Il se télécharge aussi à l'adresse `http://<serveur>:8080/certificat`. Il est valable 825 jours, puis renouvelé au démarrage du serveur pendant son dernier mois : le nouveau est alors à redéployer.

TLS 1.2 et 1.3 uniquement. Les adresses en `http://` sont redirigées vers `https://` sur le même port.

---

## Options du serveur

| Option | Effet |
|---|---|
| `--port 8080` | port d'écoute |
| `--host 0.0.0.0` | adresse d'écoute |
| `--data DOSSIER` | dossier des données |
| `--cert FICHIER --key FICHIER` | certificat fourni (PEM) |
| `--hosts nom1,nom2` | noms DNS en plus dans le certificat fabriqué sur place |
| `--hsts` | en-tête Strict-Transport-Security |
| `--journal FICHIER` | écrire les messages dans un fichier |
| `--no-browser` | ne pas ouvrir de navigateur au démarrage |

---

## Données et sauvegardes

| Fichier (dossier des données) | Rôle |
|---|---|
| `db.json` | toute la base : rendez-vous, techniciens, comptes (mots de passe hachés), réglages, historique |
| `backups/db-AAAA-MM-JJ.json.gz` | une copie compressée par jour, mise à jour au plus toutes les heures, 60 jours conservés |
| `backups/archives/db-AAAA-MM.json.gz` | une archive par mois, **conservée sans limite de durée** |
| `backups/avant-restauration/` | la base telle qu'elle était avant chaque restauration (20 dernières) |
| `secret.key` | clé de signature des sessions |
| `tls/` | certificat fabriqué sur place |

- **Aucun rendez-vous n'est jamais supprimé automatiquement** : tout l'historique reste consultable, quelle que soit l'année (recherche « MULLER 2014 », « 17/03/2014 » ou « sem 12 2014 »).
- `db.json` est écrit de façon atomique (fichier temporaire, fsync, remplacement) : il est toujours complet et peut être copié à chaud.
- **Base abîmée ou supprimée** : au démarrage, le serveur la met de côté (`db-illisible-….json`) et reprend la sauvegarde lisible la plus récente. S'il n'en trouve aucune, il refuse de démarrer plutôt que de repartir d'une base vide.
- **Inclure tout le dossier des données dans la sauvegarde du serveur.**
- Restauration : **Administration → Données & options → Restaurer une sauvegarde** accepte les fichiers `.json` et `.json.gz`. Sans l'application : arrêter le service, décompresser la copie voulue (`python -m gzip -d fichier.json.gz`), la renommer en `db.json`, redémarrer. Une restauration remet aussi les comptes tels qu'ils étaient dans la sauvegarde.

---

## Exploitation

| | Linux | Windows |
|---|---|---|
| État | `systemctl status plantech` | `Get-ScheduledTask PlanTech` |
| Arrêt | `systemctl stop plantech` | `Disable-ScheduledTask PlanTech` puis `Stop-ScheduledTask PlanTech` |
| Démarrage | `systemctl start plantech` | `Enable-ScheduledTask PlanTech` puis `Start-ScheduledTask PlanTech` |
| Désinstallation | `--desinstaller` | `-Desinstaller` (les données sont gardées) |

Supervision : `GET https://<serveur>:8080/api/sante` répond `200`, ou `503` si la base ne peut plus être enregistrée (disque plein…). Sans authentification ni donnée du planning. Les utilisateurs sont aussi prévenus à l'écran.

---

## Sécurité

- Mots de passe hachés (PBKDF2-SHA256, 200 000 itérations, sel aléatoire), 8 caractères minimum, mots de passe courants refusés.
- Sessions signées (HMAC-SHA256), invalidées au changement de mot de passe ou de rôle et à la désactivation du compte.
- Blocage temporaire après 10 échecs de connexion sur un compte, ou 30 au total, depuis un même poste en 10 minutes.
- Trois rôles (administrateur, planificateur, lecture seule), vérifiés par le serveur à chaque requête.
- Seuls les fichiers de l'application sont servis. En-têtes de sécurité stricts (CSP, X-Frame-Options, nosniff).

**Seules sorties vers internet, depuis les navigateurs :**

- la **météo** (`api.open-meteo.com`) : seules les coordonnées de la ville sont envoyées. Se désactive dans **Administration → Données & options** ;
- le bouton **Itinéraire** d'un rendez-vous, qui ouvre Google Maps quand on clique dessus.

---

## À savoir

- **Ne pas exposer le serveur directement sur internet** : il est prévu pour le réseau interne.
- **Reverse proxy** : non prévu en l'état. Derrière un proxy, le blocage après échecs s'appliquerait à l'adresse du proxy, donc à tout le monde.
- **Une seule instance** par dossier de données.
- Le script Linux a été exécuté de bout en bout sur une machine de test. Le script Windows a été vérifié en simulation : à valider sur une machine de test avant la mise en service.
