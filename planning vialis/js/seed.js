/* PlanTech — données de départ (utilisées UNE seule fois, à la création de la base).
 * Le bloc entre SEED_START et SEED_END doit rester du JSON strict : le serveur Python le lit aussi.
 * Avec le serveur, chaque compte reçoit un mot de passe provisoire au premier lancement (voir README.md).
 */
window.PLAN_SEED = /*SEED_START*/{
  "settings": {
    "appName": "PlanTech",
    "company": "Vialis",
    "slots": ["08:15", "09:15", "10:15", "11:15", "13:30", "14:30", "15:30", "16:30"],
    "slotMinutes": 60,
    "dayConfig": { "0": "off", "1": "full", "2": "full", "3": "full", "4": "full", "5": "am", "6": "off" },
    "defaultStatus": "planifie",
    "holidays": { "alsaceMoselle": true, "disabled": [], "custom": [] },
    "teams": ["RACCO", "EXPLOIT", "MAINTENANCE", "INFRA"],
    "types": [
      { "code": "RAC", "label": "Raccordement", "color": "#f59e0b" },
      { "code": "REG", "label": "Réglage", "color": "#3b82f6" },
      { "code": "AUT", "label": "Autre", "color": "#64748b" },
      { "code": "REF", "label": "REF", "color": "#8b5cf6" },
      { "code": "P3P", "label": "P3P", "color": "#ec4899" },
      { "code": "REC", "label": "Réclamation", "color": "#f97316" },
      { "code": "TV", "label": "Télévision", "color": "#06b6d4" },
      { "code": "GP", "label": "GP", "color": "#84cc16" },
      { "code": "AVI", "label": "Avisé", "color": "#10b981" },
      { "code": "DEC", "label": "Déconnexion", "color": "#d946ef" },
      { "code": "NET", "label": "Internet", "color": "#14b8a6" }
    ],
    "decoTypes": [
      { "code": "DECO", "label": "Déco", "short": "DE", "color": "#d946ef" },
      { "code": "AVISE", "label": "Avisé", "short": "AV", "color": "#10b981" },
      { "code": "FILTRE_M", "label": "Filtre −", "short": "F−", "color": "#f97316" },
      { "code": "FILTRE_P", "label": "Filtre +", "short": "F+", "color": "#22c55e" },
      { "code": "IMPAYE", "label": "Impayé", "short": "IM", "color": "#ef4444" },
      { "code": "RECO", "label": "Reconnexion", "short": "RE", "color": "#3b82f6" }
    ],
    "statuses": [
      { "code": "realise", "label": "Réalisé", "color": "#fff35c" },
      { "code": "planifie", "label": "Planifié", "color": "" }
    ],
    "vcodes": [
      { "code": "C", "label": "C — Client" },
      { "code": "H", "label": "H — Hotline" },
      { "code": "F", "label": "F — Fibre" },
      { "code": "I", "label": "I — Interne" },
      { "code": "S", "label": "S — SAV" },
      { "code": "T", "label": "T — Technique" }
    ],
    "blockReasons": ["Absent", "Congé", "Maladie", "Formation", "RTT", "Récupération", "Réunion", "Astreinte", "Autre"],
    "weather": { "enabled": true, "city": "Colmar", "lat": 48.0794, "lon": 7.3585 },
    "showProfiles": true,
    "mainCommunes": [
      { "name": "Colmar", "letter": "C" },
      { "name": "Ingersheim", "letter": "I" },
      { "name": "Turckheim", "letter": "T" },
      { "name": "Horbourg", "letter": "H" },
      { "name": "Sundhoffen", "letter": "S" }
    ],
    "communes": ["Colmar", "Turckheim", "Wintzenheim", "Logelbach", "Ingersheim", "Horbourg-Wihr", "Houssen", "Wettolsheim", "Eguisheim", "Sainte-Croix-en-Plaine", "Herrlisheim-près-Colmar", "Andolsheim", "Sundhoffen", "Bischwihr", "Fortschwihr", "Muntzenheim", "Jebsheim", "Holtzwihr", "Riedwihr", "Wickerschwihr", "Ammerschwihr", "Katzenthal", "Niedermorschwihr", "Kaysersberg-Vignoble", "Kientzheim", "Sigolsheim", "Bennwihr", "Mittelwihr", "Riquewihr", "Zellenberg", "Beblenheim", "Ostheim", "Guémar", "Neuf-Brisach", "Volgelsheim", "Biesheim", "Algolsheim", "Vogelgrun", "Kunheim", "Logelheim", "Munster", "Zimmerbach", "Walbach", "Soultzbach-les-Bains", "Gunsbach", "Wihr-au-Val", "Obermorschwihr", "Husseren-les-Châteaux", "Voegtlinshoffen", "Hattstatt", "Gueberschwihr", "Pfaffenheim", "Rouffach"]
  },
  "technicians": [
    { "id": "t_jerome", "name": "Jérôme", "team": "RACCO", "color": "#f59e0b", "external": true, "company": "Prestataire", "active": true, "order": 1 },
    { "id": "t_jose", "name": "José", "team": "EXPLOIT", "color": "#10b981", "external": true, "company": "Prestataire", "active": true, "order": 2 },
    { "id": "t_armin", "name": "Armin", "team": "EXPLOIT", "color": "#6366f1", "external": false, "active": true, "order": 3 },
    { "id": "t_antonin", "name": "Antonin", "team": "EXPLOIT", "color": "#0ea5e9", "external": false, "active": true, "order": 4 },
    { "id": "t_quentin", "name": "Quentin", "team": "EXPLOIT", "color": "#ec4899", "external": false, "active": true, "order": 5 },
    { "id": "t_cedric", "name": "Cédric", "team": "EXPLOIT", "color": "#8b5cf6", "external": false, "active": true, "order": 6 },
    { "id": "t_gael", "name": "Gaël", "team": "MAINTENANCE", "color": "#14b8a6", "external": false, "active": true, "order": 7 },
    { "id": "t_loic", "name": "Loïc", "team": "EXPLOIT", "color": "#f43f5e", "external": false, "active": true, "order": 8 }
  ],
  "users": [
    { "id": "u_armin", "username": "armin", "name": "Armin", "role": "admin", "techId": "t_armin", "color": "#6366f1", "password": "planning" },
    { "id": "u_antonin", "username": "antonin", "name": "Antonin", "role": "planif", "techId": "t_antonin", "color": "#0ea5e9", "password": "planning" },
    { "id": "u_quentin", "username": "quentin", "name": "Quentin", "role": "planif", "techId": "t_quentin", "color": "#ec4899", "password": "planning" },
    { "id": "u_cedric", "username": "cedric", "name": "Cédric", "role": "planif", "techId": "t_cedric", "color": "#8b5cf6", "password": "planning" },
    { "id": "u_gael", "username": "gael", "name": "Gaël", "role": "planif", "techId": "t_gael", "color": "#14b8a6", "password": "planning" },
    { "id": "u_loic", "username": "loic", "name": "Loïc", "role": "planif", "techId": "t_loic", "color": "#f43f5e", "password": "planning" },
    { "id": "u_jose", "username": "jose", "name": "José", "role": "tech", "techId": "t_jose", "color": "#10b981", "password": "planning" },
    { "id": "u_jerome", "username": "jerome", "name": "Jérôme", "role": "tech", "techId": "t_jerome", "color": "#f59e0b", "password": "planning" }
  ],
  "interventions": [],
  "decos": [],
  "blocks": [],
  "memos": []
}/*SEED_END*/;
if (typeof module !== 'undefined') module.exports = window.PLAN_SEED;
