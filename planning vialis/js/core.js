/* PlanTech — cœur : utilitaires, dates, jours fériés (France + Alsace-Moselle), créneaux, icônes */
(function (G) {
  'use strict';

  /* ================================================================ utilitaires */
  const U = {};
  U.pad = n => String(n).padStart(2, '0');
  U.ymd = d => `${d.getFullYear()}-${U.pad(d.getMonth() + 1)}-${U.pad(d.getDate())}`;
  U.parse = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d, 12); };
  U.today = () => U.ymd(new Date());
  U.addDays = (s, n) => { const d = U.parse(s); d.setDate(d.getDate() + n); return U.ymd(d); };
  U.addMonths = (s, n) => { const d = U.parse(s); const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n); const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); d.setDate(Math.min(day, last)); return U.ymd(d); };
  U.dow = s => U.parse(s).getDay();
  U.monday = s => { const d = U.parse(s); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return U.ymd(d); };
  U.diffDays = (a, b) => Math.round((U.parse(b) - U.parse(a)) / 864e5);
  U.isoWeek = s => {
    const d = U.parse(s);
    const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    const day = t.getUTCDay() || 7;
    t.setUTCDate(t.getUTCDate() + 4 - day);
    const y = t.getUTCFullYear();
    return { year: y, week: Math.ceil(((t - Date.UTC(y, 0, 1)) / 864e5 + 1) / 7) };
  };
  U.weekMonday = (year, week) => U.addDays(U.monday(`${year}-01-04`), (week - 1) * 7);
  U.weeksInYear = y => U.isoWeek(`${y}-12-28`).week;

  const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  const JC = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];
  const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  const MC = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  U.JOURS = JOURS; U.JC = JC; U.MOIS = MOIS;
  U.cap = s => s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
  U.dayShort = s => JC[U.dow(s)];
  U.dayLong = s => U.cap(JOURS[U.dow(s)]);
  U.dm = s => `${s.slice(8, 10)}/${s.slice(5, 7)}`;
  U.dmy = s => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;
  U.fmtLong = s => { const d = U.parse(s); return `${JOURS[d.getDay()]} ${d.getDate()} ${MOIS[d.getMonth()]} ${d.getFullYear()}`; };
  U.fmtMed = s => { const d = U.parse(s); return `${JC[d.getDay()]} ${d.getDate()} ${MC[d.getMonth()]}`; };
  U.monthLabel = s => { const d = U.parse(s); return `${U.cap(MOIS[d.getMonth()])} ${d.getFullYear()}`; };
  U.rangeLabel = (a, b) => {
    const A = U.parse(a), B = U.parse(b);
    if (A.getMonth() === B.getMonth()) return `${A.getDate()} – ${B.getDate()} ${MC[B.getMonth()]} ${B.getFullYear()}`;
    if (A.getFullYear() === B.getFullYear()) return `${A.getDate()} ${MC[A.getMonth()]} – ${B.getDate()} ${MC[B.getMonth()]} ${B.getFullYear()}`;
    return `${A.getDate()} ${MC[A.getMonth()]} ${A.getFullYear()} – ${B.getDate()} ${MC[B.getMonth()]} ${B.getFullYear()}`;
  };
  U.tl = t => String(t || '').replace(':', 'h');
  U.tmin = t => { const [h, m] = String(t).split(':').map(Number); return h * 60 + (m || 0); };
  U.minT = m => `${U.pad(Math.floor(m / 60))}:${U.pad(m % 60)}`;
  U.nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
  U.timeAgo = iso => {
    if (!iso) return '';
    const s = (Date.now() - new Date(iso).getTime()) / 1000;
    if (s < 60) return "à l'instant";
    if (s < 3600) return `il y a ${Math.floor(s / 60)} min`;
    if (s < 86400) return `il y a ${Math.floor(s / 3600)} h`;
    if (s < 86400 * 7) return `il y a ${Math.floor(s / 86400)} j`;
    return new Date(iso).toLocaleDateString('fr-FR');
  };
  U.fmtDateTime = iso => { if (!iso) return ''; const d = new Date(iso); return d.toLocaleDateString('fr-FR') + ' à ' + d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }); };

  U.esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // Infobulle : l'attribut data-tip est relu en texte brut par le navigateur, il ne doit donc jamais être réinterprété
  // comme du HTML. On échappe tout, puis on rétablit seulement le gras (<b>…</b>) que l'appli y met elle-même.
  U.tipHtml = s => U.esc(s).replace(/&lt;(\/?)b&gt;/g, '<$1b>');
  // Export tableur : une cellule qui commence par = + - @ (ou tabulation / retour) serait exécutée comme une formule
  // par Excel ou LibreOffice. On la préfixe d'une apostrophe, sauf les nombres et numéros de téléphone ordinaires.
  U.csvCell = v => { const s = String(v == null ? '' : v); return /^[=+\-@\t\r\n]/.test(s) && !/^[+-]?[\d\s.,()/:]+$/.test(s) ? "'" + s : s; };
  U.uid = p => `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  U.clone = o => JSON.parse(JSON.stringify(o));
  U.norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  U.abbr3 = c => String(c || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 3);
  U.initials = n => { const p = String(n || '?').trim().split(/[\s-]+/).filter(Boolean); return (p.length > 1 ? p[0][0] + p[1][0] : String(n || '?').slice(0, 2)).toUpperCase(); };
  U.clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  U.debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  U.plural = (n, s, p) => `${n} ${n > 1 ? (p || s + 's') : s}`;
  U.hexRgb = hex => { let h = String(hex || '#888').replace('#', ''); if (h.length === 3) h = h.split('').map(c => c + c).join(''); const n = parseInt(h, 16) || 0; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  U.rgba = (hex, a) => { const [r, g, b] = U.hexRgb(hex); return `rgba(${r},${g},${b},${a})`; };
  U.lum = hex => { const c = U.hexRgb(hex).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  U.ink = hex => (hex && U.lum(hex) < 0.36 ? '#ffffff' : '#111827');
  U.download = (name, content, mime) => {
    const blob = content instanceof Blob ? content : new Blob([content], { type: mime || 'text/plain;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  };
  U.$ = (sel, root) => (root || document).querySelector(sel);
  U.$$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  U.mapsUrl = (address, commune) => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent([address, commune].filter(Boolean).join(' ') || '');

  /* SHA-256 (mode local, sans dépendance) */
  U.sha256 = function (str) {
    const msg = new TextEncoder().encode(str);
    const K = new Uint32Array([0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
    const H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
    const l = msg.length, total = Math.ceil((l + 9) / 64) * 64;
    const buf = new Uint8Array(total); buf.set(msg); buf[l] = 0x80;
    const dv = new DataView(buf.buffer);
    dv.setUint32(total - 8, Math.floor((l * 8) / 0x100000000)); dv.setUint32(total - 4, (l * 8) >>> 0);
    const W = new Uint32Array(64);
    const r = (x, n) => (x >>> n) | (x << (32 - n));
    for (let off = 0; off < total; off += 64) {
      for (let i = 0; i < 16; i++) W[i] = dv.getUint32(off + i * 4);
      for (let i = 16; i < 64; i++) {
        const s0 = r(W[i - 15], 7) ^ r(W[i - 15], 18) ^ (W[i - 15] >>> 3);
        const s1 = r(W[i - 2], 17) ^ r(W[i - 2], 19) ^ (W[i - 2] >>> 10);
        W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
      }
      let [a, b, c, d, e, f, g, h] = H;
      for (let i = 0; i < 64; i++) {
        const t1 = (h + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + W[i]) >>> 0;
        const t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
    }
    return Array.from(H, x => x.toString(16).padStart(8, '0')).join('');
  };
  U.hashLocal = pw => { const salt = Math.random().toString(36).slice(2, 12); return `sha256$${salt}$${U.sha256(salt + pw)}`; };
  U.verifyLocal = (pw, stored) => { const p = String(stored || '').split('$'); return p[0] === 'sha256' && U.sha256(p[1] + pw) === p[2]; };

  /* ================================================================ jours fériés */
  const H = { _cache: new Map(), _settings: null };
  H.configure = s => { H._settings = s; H._cache.clear(); };
  H.reset = () => H._cache.clear();
  H.easter = y => {
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25),
      g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4,
      l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451),
      month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
    return `${y}-${U.pad(month)}-${U.pad(day)}`;
  };
  H.base = y => {
    const e = H.easter(y);
    return [
      { date: `${y}-01-01`, name: "Jour de l'An", icon: '🎆' },
      { date: U.addDays(e, -2), name: 'Vendredi saint', icon: '✝️', local: true },
      { date: U.addDays(e, 1), name: 'Lundi de Pâques', icon: '🐣' },
      { date: `${y}-05-01`, name: 'Fête du Travail', icon: '🌸' },
      { date: `${y}-05-08`, name: 'Victoire 1945', icon: '🕊️' },
      { date: U.addDays(e, 39), name: 'Ascension', icon: '☁️' },
      { date: U.addDays(e, 50), name: 'Lundi de Pentecôte', icon: '🔥' },
      { date: `${y}-07-14`, name: 'Fête nationale', icon: '🎇' },
      { date: `${y}-08-15`, name: 'Assomption', icon: '⛪' },
      { date: `${y}-11-01`, name: 'Toussaint', icon: '🕯️' },
      { date: `${y}-11-11`, name: 'Armistice 1918', icon: '🎖️' },
      { date: `${y}-12-25`, name: 'Noël', icon: '🎄' },
      { date: `${y}-12-26`, name: 'Saint-Étienne', icon: '⭐', local: true }
    ];
  };
  /** Pictogramme d'un jour ajouté : affiché tel quel, donc sans aucun caractère HTML (et court) */
  H.safeIcon = v => [...String(v || '').replace(/[<>&"'`\\\u0000-\u001f]/g, '')].slice(0, 4).join('') || '📌';
  /** Liste complète d'une année, y compris les jours désactivés (champ off) */
  H.listYear = y => {
    const cfg = (H._settings && H._settings.holidays) || { alsaceMoselle: true, disabled: [], custom: [] };
    const dis = new Set(cfg.disabled || []);
    const list = H.base(y).filter(h => !h.local || cfg.alsaceMoselle !== false).map(h => ({ ...h, off: dis.has(h.date) || dis.has('name:' + h.name) }));
    (cfg.custom || []).filter(c => c.date && c.date.startsWith(y + '-')).forEach(c => list.push({ date: c.date, name: c.name || 'Fermeture', icon: H.safeIcon(c.icon), custom: true, off: false }));
    return list.sort((a, b) => a.date.localeCompare(b.date));
  };
  H.year = y => {
    if (!H._cache.has(y)) { const m = new Map(); H.listYear(y).filter(h => !h.off).forEach(h => m.set(h.date, h)); H._cache.set(y, m); }
    return H._cache.get(y);
  };
  H.get = s => (s ? H.year(+s.slice(0, 4)).get(s) || null : null);
  H.upcoming = (from, n) => {
    const out = []; let y = +from.slice(0, 4);
    while (out.length < n && y < +from.slice(0, 4) + 3) { for (const h of H.year(y).values()) if (h.date >= from) out.push(h); y++; }
    return out.sort((a, b) => a.date.localeCompare(b.date)).slice(0, n);
  };

  /* ================================================================ calendrier & créneaux */
  const Cal = {};
  Cal.s = () => (G.Store && G.Store.db && G.Store.db.settings) || (G.PLAN_SEED && G.PLAN_SEED.settings) || {};
  Cal.dayMode = s => ((Cal.s().dayConfig || {})[U.dow(s)] || 'off');
  Cal.isWorkDay = s => Cal.dayMode(s) !== 'off';
  Cal.isAM = t => U.tmin(t) < 12 * 60 + 30;
  Cal.allSlots = () => (Cal.s().slots || []).slice().sort((a, b) => U.tmin(a) - U.tmin(b));
  Cal.weekDays = mon => { const out = []; for (let i = 0; i < 7; i++) { const d = U.addDays(mon, i); if (Cal.isWorkDay(d)) out.push(d); } return out.length ? out : [0, 1, 2, 3, 4].map(i => U.addDays(mon, i)); };
  /** créneaux d'une journée selon sa configuration ; extra = horaires d'éléments existants à toujours afficher */
  Cal.slotsFor = (s, extra) => {
    const mode = Cal.dayMode(s);
    const set = new Set(Cal.allSlots().filter(t => mode === 'full' || (mode === 'am' && Cal.isAM(t)) || (mode === 'pm' && !Cal.isAM(t))));
    (extra || []).forEach(t => t && set.add(t));
    return Array.from(set).sort((a, b) => U.tmin(a) - U.tmin(b));
  };
  Cal.slotLen = () => Cal.s().slotMinutes || 60;
  Cal.endTime = (slots, idx, span) => U.minT(U.tmin(slots[Math.min(slots.length - 1, idx + span - 1)]) + Cal.slotLen());
  /** index du 1er créneau d'après-midi (pour la séparation déjeuner) */
  Cal.pmIndex = slots => { const i = slots.findIndex(t => !Cal.isAM(t)); return i < 0 ? slots.length : i; };
  Cal.periodRange = (slots, period) => {
    const pm = Cal.pmIndex(slots);
    if (period === 'am') return pm > 0 ? [0, pm] : null;
    if (period === 'pm') return pm < slots.length ? [pm, slots.length - pm] : null;
    return slots.length ? [0, slots.length] : null;
  };
  /** lignes couvertes par un blocage : journée, matin, après-midi, ou durée précise (period « slots » : time + span) */
  Cal.blockRange = (slots, b) => {
    if (b.period !== 'slots') return Cal.periodRange(slots, b.period);
    const i = slots.indexOf(b.time);
    return i < 0 ? null : [i, Math.max(1, Math.min(b.span || 1, slots.length - i))];
  };
  /** position verticale d'un élément (variables CSS) */
  Cal.posVars = (slots, idx, span) => {
    const pm = Cal.pmIndex(slots);
    const g0 = idx >= pm && pm > 0 ? 1 : 0;
    const gin = idx < pm && idx + span > pm && pm > 0 ? 1 : 0;
    return `--i:${idx};--n:${span};--g0:${g0};--gin:${gin}`;
  };

  /* ================================================================ icônes (SVG inline) */
  const ICONS = {
    'chev-l': '<path d="M15 18l-6-6 6-6"/>', 'chev-r': '<path d="M9 18l6-6-6-6"/>', 'chev-d': '<path d="M6 9l6 6 6-6"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>', plus: '<path d="M12 5v14M5 12h14"/>', x: '<path d="M18 6L6 18M6 6l12 12"/>',
    check: '<path d="M20 6L9 17l-5-5"/>', sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>', undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>', max: '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>',
    help: '<circle cx="12" cy="12" r="10"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01"/>', home: '<path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    cols: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18M15 3v18"/>', edt: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4M7 13h4M7 17h4M14 13h3"/>',
    month: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M16 2v4M8 2v4M7 13h.01M12 13h.01M17 13h.01M7 17h.01M12 17h.01"/>',
    chart: '<path d="M3 3v18h18"/><path d="M8 17v-5M13 17V8M18 17v-9"/>', history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l4 2"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>', upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>',
    printer: '<path d="M6 9V2h12v7"/><rect x="6" y="14" width="12" height="8"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/>',
    trash: '<path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>',
    copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>', lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    alert: '<path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01"/>',
    users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
    user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>', pin: '<path d="M21 10c0 7-9 13-9 13S3 17 3 10a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>',
    phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>', key: '<circle cx="7.5" cy="15.5" r="5.5"/><path d="M21 2l-9.6 9.6M15.5 7.5l3 3L22 7l-3-3"/>',
    eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>', ban: '<circle cx="12" cy="12" r="10"/><path d="M4.9 4.9l14.2 14.2"/>',
    zap: '<path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/>', nav: '<path d="M3 11l19-9-9 19-2-8-8-2z"/>', star: '<path d="M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/>',
    note: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8M10 9H8"/>',
    tag: '<path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L2 12V2h10l8.6 8.6a2 2 0 0 1 0 2.8zM7 7h.01"/>', clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    db: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.7-4 3-9 3s-9-1.3-9-3M3 5v14c0 1.7 4 3 9 3s9-1.3 9-3V5"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>', refresh: '<path d="M23 4v6h-6M1 20v-6h6"/><path d="M3.5 9a9 9 0 0 1 14.8-3.4L23 10M1 14l4.6 4.4A9 9 0 0 0 20.5 15"/>',
    grip: '<circle cx="9" cy="6" r="1"/><circle cx="15" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="18" r="1"/><circle cx="15" cy="18" r="1"/>',
    cal: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>', list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    wifi: '<path d="M5 12.6a10 10 0 0 1 14 0M8.5 16.1a5 5 0 0 1 7 0M2 8.8a15 15 0 0 1 20 0M12 20h.01"/>', sparkle: '<path d="M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
    filter: '<path d="M22 3H2l8 9.5V19l4 2v-8.5z"/>', more: '<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>',
    move: '<path d="M5 9l-3 3 3 3M9 5l3-3 3 3M15 19l-3 3-3-3M19 9l3 3-3 3M2 12h20M12 2v20"/>', ics: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18M12 14v4M10 16h4"/>'
  };
  U.ic = (name, cls) => `<svg class="ic ${cls || ''}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`;

  /* météo : code WMO → icône */
  U.wmo = c => (c === 0 ? '☀️' : c <= 2 ? '🌤️' : c === 3 ? '☁️' : c <= 48 ? '🌫️' : c <= 57 ? '🌦️' : c <= 67 ? '🌧️' : c <= 77 ? '❄️' : c <= 82 ? '🌧️' : c <= 86 ? '🌨️' : '⛈️');

  G.U = U; G.H = H; G.Cal = Cal;
})(window);
