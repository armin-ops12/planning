/* PlanTech — données de départ (utilisées UNE seule fois, à la création de la base).
 * Le bloc entre SEED_START et SEED_END doit rester du JSON strict : le serveur Python le lit aussi.
 * Mot de passe initial de tous les comptes : voir README.md (changement obligatoire à la 1re connexion).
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
      { "code": "DECO", "label": "Déco", "short": "DÉCO", "color": "#d946ef" },
      { "code": "AVISE", "label": "Avisé", "short": "AVISÉ", "color": "#10b981" },
      { "code": "FILTRE_M", "label": "Filtre −", "short": "FILT −", "color": "#f97316" },
      { "code": "FILTRE_P", "label": "Filtre +", "short": "FILT +", "color": "#22c55e" },
      { "code": "IMPAYE", "label": "Impayé", "short": "IMPAYÉ", "color": "#ef4444" },
      { "code": "RECO", "label": "Reconnexion", "short": "RECO", "color": "#3b82f6" }
    ],
    "statuses": [
      { "code": "planifie", "label": "Planifié", "color": "" },
      { "code": "realise", "label": "Réalisé", "color": "#fff35c" },
      { "code": "valide", "label": "Validé / clôturé", "color": "#5ee08a" },
      { "code": "reporte", "label": "À reporter", "color": "#fdba74" },
      { "code": "annule", "label": "Annulé", "color": "#cbd5e1" }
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
  "interventions": [
    { "id": "i_s01", "demo": true, "techIds": ["t_jerome"], "date": "2026-10-26", "time": "08:15", "span": 2, "v": "C", "name": "MILLIER", "address": "78 KREBS WEG", "commune": "", "type": "RAC", "status": "realise", "urgent": false },
    { "id": "i_s02", "demo": true, "techIds": ["t_jerome"], "date": "2026-10-26", "time": "10:15", "span": 1, "v": "C", "name": "DUBUS", "address": "24 SOULTZBACH", "commune": "", "type": "REG", "status": "realise", "urgent": false },
    { "id": "i_s03", "demo": true, "techIds": ["t_jerome"], "date": "2026-10-26", "time": "11:15", "span": 1, "v": "C", "name": "GUTHAPFE", "address": "26B BALE", "commune": "", "type": "AUT", "status": "realise", "urgent": false },
    { "id": "i_s04", "demo": true, "techIds": ["t_jerome"], "date": "2026-10-26", "time": "13:30", "span": 2, "v": "C", "name": "HEITZ", "address": "25 SERRURIERS", "commune": "", "type": "RAC", "status": "realise", "urgent": false },
    { "id": "i_s05", "demo": true, "techIds": ["t_jerome", "t_jose"], "date": "2026-10-26", "time": "15:30", "span": 2, "v": "C", "name": "MARSAT", "address": "18 PIERRE", "commune": "", "type": "RAC", "status": "planifie", "urgent": false },
    { "id": "i_s06", "demo": true, "techIds": ["t_jerome", "t_jose"], "date": "2026-10-27", "time": "08:15", "span": 4, "v": "C", "name": "PREFECTURE", "address": "7 BRUAT", "commune": "", "type": "RAC", "status": "realise", "urgent": false },
    { "id": "i_s07", "demo": true, "techIds": ["t_jerome", "t_jose"], "date": "2026-10-27", "time": "13:30", "span": 2, "v": "C", "name": "RACCO", "address": "8 BLES", "commune": "", "type": "RAC", "status": "planifie", "urgent": false },
    { "id": "i_s08", "demo": true, "techIds": ["t_jerome"], "date": "2026-10-27", "time": "15:30", "span": 2, "v": "C", "name": "DUMAN", "address": "16 EUROPE", "commune": "", "type": "RAC", "status": "planifie", "urgent": false },
    { "id": "i_s09", "demo": true, "techIds": ["t_jerome"], "date": "2026-10-28", "time": "08:15", "span": 1, "v": "C", "name": "BESSEUX", "address": "13 BALDE", "commune": "", "type": "REG", "status": "realise", "urgent": false },
    { "id": "i_s10", "demo": true, "techIds": ["t_jerome"], "date": "2026-10-28", "time": "09:15", "span": 1, "v": "C", "name": "GULER", "address": "2 GENEVE", "commune": "", "type": "P3P", "status": "realise", "urgent": false },
    { "id": "i_s11", "demo": true, "techIds": ["t_jerome"], "date": "2026-10-28", "time": "10:15", "span": 2, "v": "C", "name": "SERNA", "address": "43 INGERSHEIM", "commune": "", "type": "RAC", "status": "realise", "urgent": false },
    { "id": "i_s12", "demo": true, "techIds": ["t_jerome", "t_jose"], "date": "2026-10-28", "time": "13:30", "span": 1, "v": "C", "name": "BAEHR", "address": "28 BEETHOVEN", "commune": "", "type": "REF", "status": "realise", "urgent": false },
    { "id": "i_s13", "demo": true, "techIds": ["t_jerome"], "date": "2026-10-28", "time": "14:30", "span": 1, "v": "C", "name": "LAMBLE", "address": "2 ZIMMERBACH", "commune": "", "type": "REG", "status": "realise", "urgent": false },
    { "id": "i_s14", "demo": true, "techIds": ["t_jerome"], "date": "2026-10-28", "time": "15:30", "span": 1, "v": "C", "name": "FLECK", "address": "15 KUHLMANN", "commune": "", "type": "REG", "status": "realise", "urgent": false },
    { "id": "i_s15", "demo": true, "techIds": ["t_jerome"], "date": "2026-10-28", "time": "16:30", "span": 1, "v": "H", "name": "ZENNER", "address": "8 PROVENCE", "commune": "", "type": "P3P", "status": "realise", "urgent": false },
    { "id": "i_s16", "demo": true, "techIds": ["t_jerome"], "date": "2026-10-29", "time": "08:15", "span": 2, "v": "C", "name": "DEFACOZ", "address": "4 RUEST", "commune": "", "type": "REF", "status": "planifie", "urgent": false },
    { "id": "i_s17", "demo": true, "techIds": ["t_jerome"], "date": "2026-10-29", "time": "10:15", "span": 1, "v": "C", "name": "BRONNER", "address": "20 BRASSERIES", "commune": "", "type": "TV", "status": "planifie", "urgent": false },
    { "id": "i_s18", "demo": true, "techIds": ["t_jerome"], "date": "2026-10-29", "time": "11:15", "span": 1, "v": "C", "name": "MOURGUES", "address": "38 RAISIN", "commune": "", "type": "REC", "status": "planifie", "urgent": false },
    { "id": "i_s19", "demo": true, "techIds": ["t_jerome"], "date": "2026-10-29", "time": "13:30", "span": 1, "v": "C", "name": "BECKER", "address": "2 IRIS", "commune": "", "type": "RAC", "status": "planifie", "urgent": false },
    { "id": "i_s20", "demo": true, "techIds": ["t_jerome"], "date": "2026-10-29", "time": "14:30", "span": 1, "v": "C", "name": "MAURICE", "address": "25 PARIS", "commune": "", "type": "P3P", "status": "planifie", "urgent": false },
    { "id": "i_s21", "demo": true, "techIds": ["t_jerome"], "date": "2026-10-29", "time": "15:30", "span": 1, "v": "C", "name": "BURGER", "address": "44 GAULLE", "commune": "", "type": "REG", "status": "planifie", "urgent": false },
    { "id": "i_s22", "demo": true, "techIds": ["t_jerome"], "date": "2026-10-29", "time": "16:30", "span": 1, "v": "T", "name": "LICHTERM", "address": "69 VIGNERONS", "commune": "", "type": "AVI", "status": "valide", "urgent": false },
    { "id": "i_s23", "demo": true, "techIds": ["t_jerome"], "date": "2026-10-30", "time": "08:15", "span": 1, "v": "C", "name": "PARMENTI", "address": "11 MOZART", "commune": "", "type": "TV", "status": "planifie", "urgent": false },
    { "id": "i_s24", "demo": true, "techIds": ["t_jerome", "t_jose"], "date": "2026-10-30", "time": "09:15", "span": 1, "v": "C", "name": "SANTOSH", "address": "8 PFEFFEL", "commune": "", "type": "REF", "status": "planifie", "urgent": false },
    { "id": "i_s25", "demo": true, "techIds": ["t_jerome"], "date": "2026-10-30", "time": "10:15", "span": 1, "v": "I", "name": "NIKOLADZ", "address": "81D COLMAR", "commune": "", "type": "RAC", "status": "planifie", "urgent": false },
    { "id": "i_s26", "demo": true, "techIds": ["t_jerome"], "date": "2026-10-30", "time": "11:15", "span": 1, "v": "C", "name": "BLEC", "address": "1 LAVANDIERES", "commune": "", "type": "REG", "status": "planifie", "urgent": false },
    { "id": "i_s27", "demo": true, "techIds": ["t_jose"], "date": "2026-10-26", "time": "08:15", "span": 2, "v": "C", "name": "LEFEBVRE", "address": "43B LADHOF", "commune": "", "type": "RAC", "status": "planifie", "urgent": false },
    { "id": "i_s28", "demo": true, "techIds": ["t_jose"], "date": "2026-10-26", "time": "10:15", "span": 2, "v": "C", "name": "DUMAN", "address": "16 EUROPE", "commune": "", "type": "RAC", "status": "realise", "urgent": false },
    { "id": "i_s29", "demo": true, "techIds": ["t_jose"], "date": "2026-10-26", "time": "13:30", "span": 2, "v": "C", "name": "KUENY", "address": "73 TURCKHEIM", "commune": "", "type": "GP", "status": "realise", "urgent": false },
    { "id": "i_s30", "demo": true, "techIds": ["t_jose"], "date": "2026-10-27", "time": "15:30", "span": 1, "v": "H", "name": "GIRARD", "address": "57 GRAND RUE", "commune": "", "type": "REC", "status": "planifie", "urgent": false },
    { "id": "i_s31", "demo": true, "techIds": ["t_jose"], "date": "2026-10-27", "time": "16:30", "span": 1, "v": "I", "name": "COFFRET", "address": "129 COLMAR", "commune": "", "type": "AUT", "status": "planifie", "urgent": false },
    { "id": "i_s32", "demo": true, "techIds": ["t_jose"], "date": "2026-10-28", "time": "08:15", "span": 1, "v": "C", "name": "GUSTAVE", "address": "2 FECHT", "commune": "", "type": "AUT", "status": "planifie", "urgent": false },
    { "id": "i_s33", "demo": true, "techIds": ["t_jose"], "date": "2026-10-28", "time": "09:15", "span": 1, "v": "C", "name": "KIMMICH", "address": "4 ILLHAEUSERN", "commune": "", "type": "REG", "status": "planifie", "urgent": false },
    { "id": "i_s34", "demo": true, "techIds": ["t_jose"], "date": "2026-10-28", "time": "10:15", "span": 1, "v": "C", "name": "BURGER", "address": "15 CHAUFFOUR", "commune": "", "type": "REC", "status": "realise", "urgent": false },
    { "id": "i_s35", "demo": true, "techIds": ["t_jose"], "date": "2026-10-28", "time": "11:15", "span": 1, "v": "C", "name": "WECK", "address": "34 ROME", "commune": "", "type": "REG", "status": "planifie", "urgent": false },
    { "id": "i_s36", "demo": true, "techIds": ["t_jose"], "date": "2026-10-28", "time": "14:30", "span": 1, "v": "C", "name": "VALLIERE", "address": "73B NEUF BRISACH", "commune": "", "type": "REG", "status": "planifie", "urgent": false },
    { "id": "i_s37", "demo": true, "techIds": ["t_jose"], "date": "2026-10-28", "time": "15:30", "span": 1, "v": "C", "name": "TOUSSAINT", "address": "67 TURCKHEIM", "commune": "", "type": "RAC", "status": "realise", "urgent": false },
    { "id": "i_s38", "demo": true, "techIds": ["t_jose"], "date": "2026-10-28", "time": "16:30", "span": 1, "v": "C", "name": "BILLICH", "address": "22 LILAS", "commune": "", "type": "REG", "status": "realise", "urgent": false },
    { "id": "i_s39", "demo": true, "techIds": ["t_jose"], "date": "2026-10-29", "time": "13:30", "span": 2, "v": "C", "name": "BECKER", "address": "2 IRIS", "commune": "", "type": "RAC", "status": "realise", "urgent": false },
    { "id": "i_s40", "demo": true, "techIds": ["t_jose"], "date": "2026-10-29", "time": "15:30", "span": 1, "v": "C", "name": "UHL", "address": "13C MITTLERER", "commune": "", "type": "RAC", "status": "realise", "urgent": false },
    { "id": "i_s41", "demo": true, "techIds": ["t_jose"], "date": "2026-10-29", "time": "16:30", "span": 1, "v": "C", "name": "DUPIL", "address": "81D COLMAR", "commune": "", "type": "RAC", "status": "realise", "urgent": false },
    { "id": "i_s42", "demo": true, "techIds": ["t_jose"], "date": "2026-10-30", "time": "08:15", "span": 1, "v": "S", "name": "STEIB", "address": "10 SPORTS", "commune": "", "type": "TV", "status": "planifie", "urgent": false },
    { "id": "i_s43", "demo": true, "techIds": ["t_jose"], "date": "2026-10-30", "time": "10:15", "span": 2, "v": "I", "name": "SUTTER", "address": "11 VOSGES", "commune": "", "type": "RAC", "status": "planifie", "urgent": false },
    { "id": "i_s44", "demo": true, "techIds": ["t_gael"], "date": "2026-10-26", "time": "09:15", "span": 1, "v": "F", "name": "MAURER", "address": "3 CLEMENCEAU", "commune": "", "type": "AUT", "status": "planifie", "urgent": false },
    { "id": "i_s45", "demo": true, "techIds": ["t_gael"], "date": "2026-10-26", "time": "10:15", "span": 1, "v": "C", "name": "SAS LES", "address": "11 KLEBER", "commune": "", "type": "RAC", "status": "realise", "urgent": false }
  ],
  "decos": [
    { "id": "d_s01", "demo": true, "techId": "t_jerome", "date": "2026-10-27", "v": "H", "name": "GIRARD", "address": "57 GRAND RUE", "commune": "", "type": "AVISE", "status": "realise", "order": 1 },
    { "id": "d_s02", "demo": true, "techId": "t_jerome", "date": "2026-10-30", "v": "C", "name": "SALEH", "address": "32 EUROPE", "commune": "", "type": "DECO", "status": "planifie", "order": 1 },
    { "id": "d_s03", "demo": true, "techId": "t_jose", "date": "2026-10-27", "v": "H", "name": "FREY", "address": "2 ECOLES", "commune": "", "type": "DECO", "status": "realise", "order": 1 },
    { "id": "d_s04", "demo": true, "techId": "t_jose", "date": "2026-10-27", "v": "H", "name": "HELFTER", "address": "2 DIGUE", "commune": "", "type": "DECO", "status": "realise", "order": 2 },
    { "id": "d_s05", "demo": true, "techId": "t_jose", "date": "2026-10-27", "v": "H", "name": "LAGRAVE", "address": "86 GRAND RUE", "commune": "", "type": "DECO", "status": "realise", "order": 3 },
    { "id": "d_s06", "demo": true, "techId": "t_jose", "date": "2026-10-27", "v": "H", "name": "STURM", "address": "9 NEUF BRISACH", "commune": "", "type": "DECO", "status": "realise", "order": 4 }
  ],
  "blocks": [
    { "id": "b_s01", "demo": true, "techId": "t_jose", "date": "2026-10-29", "period": "am", "reason": "Absent", "note": "" }
  ],
  "memos": [
    { "id": "m_s01", "text": "Bienvenue sur le nouveau planning ! Les données de la semaine 44 (26/10/2026) reprennent les photos de l'ancien planning, pour exemple.", "author": "PlanTech", "createdAt": "2026-12-08T08:00:00", "pinned": true, "color": "#fde68a" }
  ]
}/*SEED_END*/;
if (typeof module !== 'undefined') module.exports = window.PLAN_SEED;
