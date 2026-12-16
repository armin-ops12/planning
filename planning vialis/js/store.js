/* PlanTech — couche de données : mode serveur partagé (temps réel) ou mode local (IndexedDB) */
(function (G) {
  'use strict';
  const U = G.U;
  const LS_SESSION = 'plantech.session';
  const LS_PREFS = 'plantech.prefs';
  const COLS = ['interventions', 'decos', 'blocks', 'memos', 'technicians', 'extraSlots'];

  const Store = {
    mode: 'local', db: null, user: null, token: null, serverInfo: null,
    clientId: U.uid('c'), listeners: new Set(), undoStack: [], redoStack: [],
    online: true, presence: [], es: null, idx: null, saving: false
  };

  /* ---------------------------------------------------------------- préférences (par poste) */
  const PREF_DEFAULTS = {
    theme: 'light', density: 'confort', fontScale: 1, showDeco: true, boardCols: 'auto', animations: true,
    hiddenTechs: [], edtTech: null, teamFilter: '', lastView: 'planning', hover: true, fit: true, layoutV: 2
  };
  try { Store.prefs = Object.assign({}, PREF_DEFAULTS, JSON.parse(localStorage.getItem(LS_PREFS) || '{}')); }
  catch (e) { Store.prefs = Object.assign({}, PREF_DEFAULTS); }
  // v2 : planning « comme l'original » (3 techniciens par ligne, semaine entière à l'écran) — appliqué une fois
  if ((Store.prefs.layoutV || 1) < 2) { Object.assign(Store.prefs, { boardCols: 'auto', fit: true, layoutV: 2 }); try { localStorage.setItem(LS_PREFS, JSON.stringify(Store.prefs)); } catch (e) { /* */ } }
  Store.setPref = (k, v) => { Store.prefs[k] = v; try { localStorage.setItem(LS_PREFS, JSON.stringify(Store.prefs)); } catch (e) { /* stockage plein */ } };

  /* ---------------------------------------------------------------- événements */
  Store.on = fn => { Store.listeners.add(fn); return () => Store.listeners.delete(fn); };
  Store.emit = reason => {
    Store.idx = null;
    if (Store.db) G.H.configure(Store.db.settings);
    Store.listeners.forEach(fn => { try { fn(reason); } catch (e) { console.error(e); } });
  };

  /* ---------------------------------------------------------------- IndexedDB (mode local) */
  const IDB = {
    _db: null,
    open() {
      if (this._db) return Promise.resolve(this._db);
      return new Promise((res, rej) => {
        if (!G.indexedDB) return rej(new Error('IndexedDB indisponible'));
        const r = indexedDB.open('plantech', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('kv');
        r.onsuccess = () => { this._db = r.result; res(r.result); };
        r.onerror = () => rej(r.error);
      });
    },
    async get(k) { const db = await this.open(); return new Promise((res, rej) => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); },
    async set(k, v) { const db = await this.open(); return new Promise((res, rej) => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = () => res(); t.onerror = () => rej(t.error); }); }
  };

  /* ---------------------------------------------------------------- détection du mode */
  Store.detect = async () => {
    // Page ouverte depuis le serveur : on attend toujours le serveur, sans jamais passer en mode local. Sinon, pendant
    // un redémarrage du serveur, des rendez-vous saisis resteraient dans ce seul navigateur sans être partagés.
    if (/^https?:$/.test(location.protocol)) {
      for (let n = 0; ; n++) {
        try {
          const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 10000);
          const r = await fetch('api/ping', { cache: 'no-store', signal: ctl.signal });
          clearTimeout(tm);
          if (r.ok) { const j = await r.json(); if (j && j.mode === 'server') { Store.mode = 'server'; Store.serverInfo = j; return 'server'; } }
        } catch (e) { /* serveur injoignable pour l'instant */ }
        const msg = document.querySelector('#boot p');
        if (msg) msg.textContent = 'Le serveur du planning ne répond pas encore. Nouvel essai automatique…';
        await new Promise(r => setTimeout(r, Math.min(15000, 2000 * (n + 1))));
      }
    }
    Store.mode = 'local'; // fichier index.html ouvert directement (essai sur un seul poste)
    return 'local';
  };

  Store.api = async (method, path, body) => {
    const headers = { 'Content-Type': 'application/json' };
    if (Store.token) headers.Authorization = 'Bearer ' + Store.token;
    let r;
    try { r = await fetch('api/' + path, { method, headers, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' }); }
    catch (e) { const err = new Error('Serveur injoignable'); err.status = 0; throw err; }
    let j = null; try { j = await r.json(); } catch (e) { /* vide */ }
    if (!r.ok) { const err = new Error((j && j.error) || ('Erreur ' + r.status)); err.status = r.status; throw err; }
    return j;
  };

  /* ---------------------------------------------------------------- base locale */
  function seedCopy() { return U.clone(G.PLAN_SEED); }
  Store.makeLocalInitial = () => {
    const s = seedCopy();
    const db = {
      version: 1, rev: 0, createdAt: new Date().toISOString(), settings: s.settings, technicians: s.technicians,
      interventions: s.interventions, decos: s.decos, blocks: s.blocks, memos: s.memos || [], users: [], log: []
    };
    s.users.forEach(u => { const pw = u.password || 'planning'; delete u.password; u.pass = U.hashLocal(pw); u.mustChange = true; db.users.push(u); });
    db.log.push({ id: 'l_init', t: new Date().toISOString(), by: 'Système', kind: 'system', text: 'Création de la base locale du planning' });
    return db;
  };
  Store.migrate = db => {
    const seed = G.PLAN_SEED;
    COLS.concat(['users', 'log']).forEach(k => { if (!Array.isArray(db[k])) db[k] = []; });
    db.settings = db.settings || {};
    Object.keys(seed.settings).forEach(k => { if (!(k in db.settings)) db.settings[k] = U.clone(seed.settings[k]); });
    db.technicians.forEach((t, i) => { if (t.order == null) t.order = i + 1; if (t.active == null) t.active = true; });
    db.interventions.forEach(it => { if (!Array.isArray(it.techIds)) it.techIds = it.techId ? [it.techId] : []; if (!it.span) it.span = 1; });
    Store.migrateSettings(db.settings);
    return db;
  };
  /** Évolution v2 des paramètres (appliquée une seule fois, aussi faite par server.py) :
   *  statuts réduits à « Réalisé » (jaune) puis « Planifié » (blanc) ; types déco abrégés en 2 lettres (DE, RE…). */
  const OLD_DECO_SHORT = { DECO: ['DÉCO', 'DE'], AVISE: ['AVISÉ', 'AV'], FILTRE_M: ['FILT −', 'F−'], FILTRE_P: ['FILT +', 'F+'], IMPAYE: ['IMPAYÉ', 'IM'], RECO: ['RECO', 'RE'] };
  Store.migrateSettings = s => {
    if ((s.uiRev || 0) >= 2) return s;
    const seedSt = G.PLAN_SEED.settings.statuses;
    s.statuses = seedSt.map(d => Object.assign({}, d, (s.statuses || []).find(x => x.code === d.code) || {}));
    if (!s.statuses.some(x => x.code === s.defaultStatus)) s.defaultStatus = 'planifie';
    (s.decoTypes || []).forEach(t => { const o = OLD_DECO_SHORT[t.code]; if (o && (!t.short || t.short === o[0])) t.short = o[1]; });
    s.uiRev = 2;
    return s;
  };
  Store.loadLocal = async () => {
    let db = null;
    try { db = await IDB.get('db'); Store._idb = true; }
    catch (e) { Store._idb = false; try { db = JSON.parse(localStorage.getItem('plantech.db') || 'null'); } catch (_) { db = null; } }
    if (!db) { db = Store.makeLocalInitial(); Store.db = db; await Store.saveLocalNow(); }
    Store.db = Store.migrate(db);
    G.H.configure(Store.db.settings);
  };
  Store.saveLocalNow = async () => {
    if (Store.mode !== 'local' || !Store.db) return;
    try {
      if (Store._idb !== false) await IDB.set('db', Store.db);
      else localStorage.setItem('plantech.db', JSON.stringify(Store.db));
      Store.lastSaved = Date.now();
    } catch (e) { console.error(e); G.UI && G.UI.toast("Impossible d'enregistrer localement : " + e.message, 'error'); }
  };
  Store.saveLocal = U.debounce(() => Store.saveLocalNow(), 250);

  /* ---------------------------------------------------------------- sessions */
  Store.profiles = async () => {
    if (Store.mode === 'server') { try { return await Store.api('GET', 'profiles'); } catch (e) { return []; } }
    if (Store.db.settings.showProfiles === false) return [];
    return Store.db.users.filter(u => !u.disabled).map(u => ({ id: u.id, username: u.username, name: u.name, role: u.role, color: u.color }));
  };
  Store.login = async (username, password, remember) => {
    if (Store.mode === 'server') {
      const r = await Store.api('POST', 'login', { username, password });
      Store.token = r.token; Store.user = r.user;
      (remember ? localStorage : sessionStorage).setItem(LS_SESSION, JSON.stringify({ token: r.token }));
      await Store.fetchState();
      Store.connect();
      return Store.user;
    }
    const u = Store.db.users.find(x => U.norm(x.username) === U.norm(username) && !x.disabled);
    if (!u || !U.verifyLocal(password, u.pass)) { const e = new Error('Identifiant ou mot de passe incorrect'); e.status = 401; throw e; }
    Store.user = u;
    (remember ? localStorage : sessionStorage).setItem(LS_SESSION, JSON.stringify({ uid: u.id, exp: Date.now() + 30 * 864e5 }));
    return u;
  };
  Store.restore = async () => {
    let s = null;
    try { s = JSON.parse(localStorage.getItem(LS_SESSION) || sessionStorage.getItem(LS_SESSION) || 'null'); } catch (e) { s = null; }
    if (!s) return null;
    if (Store.mode === 'server') {
      if (!s.token) return null;
      Store.token = s.token;
      try { Store.user = await Store.api('GET', 'me'); await Store.fetchState(); Store.connect(); return Store.user; }
      catch (e) { Store.token = null; if (e.status === 401) Store.clearSession(); else throw e; return null; }
    }
    if (!s.uid || s.exp < Date.now()) return null;
    const u = Store.db.users.find(x => x.id === s.uid && !x.disabled);
    Store.user = u || null;
    return Store.user;
  };
  Store.clearSession = () => { localStorage.removeItem(LS_SESSION); sessionStorage.removeItem(LS_SESSION); };
  Store.logout = () => {
    Store.clearSession();
    if (Store.es) { Store.es.close(); Store.es = null; }
    Store.user = null; Store.token = null; Store.undoStack = []; Store.redoStack = [];
  };
  Store.changePassword = async (oldPw, newPw, userId) => {
    if (String(newPw).length < 8) throw new Error('Le mot de passe doit contenir au moins 8 caractères');
    if (Store.mode === 'server') {
      const r = await Store.api('POST', 'password', { old: oldPw, new: newPw, userId });
      if (r.token) { Store.token = r.token; const store = localStorage.getItem(LS_SESSION) ? localStorage : sessionStorage; store.setItem(LS_SESSION, JSON.stringify({ token: r.token })); Store.connect(); }
      if (!userId || userId === Store.user.id) Store.user = r.user;
      return true;
    }
    const target = Store.db.users.find(u => u.id === (userId || Store.user.id));
    if (!target) throw new Error('Compte introuvable');
    if (target.id === Store.user.id) { if (!U.verifyLocal(oldPw, target.pass)) throw new Error('Mot de passe actuel incorrect'); target.mustChange = false; }
    else { if (Store.user.role !== 'admin') throw new Error('Réservé aux administrateurs'); target.mustChange = true; }
    target.pass = U.hashLocal(newPw);
    Store.pushLog({ kind: 'user', text: 'Mot de passe modifié : ' + target.name });
    Store.saveLocal(); Store.emit('users');
    return true;
  };

  /* ---------------------------------------------------------------- serveur : état & temps réel */
  Store.fetchState = async () => {
    const st = await Store.api('GET', 'state');
    Store.db = Store.migrate(st);
    G.H.configure(Store.db.settings);
  };
  Store.resync = async () => {
    if (Store.mode !== 'server') return;
    try { await Store.fetchState(); Store.emit('resync'); }
    catch (e) { if (e.status === 401) { G.App && G.App.sessionExpired(); } }
  };
  Store.setOnline = v => { if (Store.online !== v) { Store.online = v; Store.emit('online'); } };
  Store.connect = () => {
    if (Store.mode !== 'server' || !Store.token || !G.EventSource) return;
    if (Store.es) Store.es.close();
    const es = new EventSource('api/events?token=' + encodeURIComponent(Store.token));
    Store.es = es;
    es.onopen = () => { if (Store._lost) { Store._lost = false; Store.resync(); } Store.setOnline(true); };
    es.onerror = () => {
      Store._lost = true; Store.setOnline(false);
      if (es.readyState === 2) setTimeout(async () => { try { await Store.api('GET', 'me'); Store.connect(); } catch (e) { if (e.status === 401) G.App && G.App.sessionExpired(); else setTimeout(() => Store.connect(), 4000); } }, 3000);
    };
    es.onmessage = ev => {
      let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (m.type === 'ops') {
        if (m.clientId === Store.clientId) return;
        applyOps(Store.db, m.ops || []);
        if (m.log) Store.pushLog(m.log, true);
        Store.db.rev = m.rev;
        Store.emit('remote');
        if (m.log && G.UI) G.UI.toast(`<b>${U.esc(m.log.by)}</b> · ${U.esc(m.log.text)}`, 'remote', { html: true, ms: 3500 });
      } else if (m.type === 'users') {
        Store.db.users = m.users;
        const me = m.users.find(u => Store.user && u.id === Store.user.id);
        if (!me || me.disabled) { G.App && G.App.sessionExpired(); return; }
        Store.user = me; Store.emit('users');
      } else if (m.type === 'presence') {
        Store.presence = m.users || []; Store.emit('presence');
      } else if (m.type === 'resync') {
        Store.resync();
      } else if (m.type === 'reload') {
        Store.resync(); G.UI && G.UI.toast('La base a été restaurée par un administrateur', 'info');
      }
    };
  };

  /* ---------------------------------------------------------------- opérations */
  function applyOps(db, ops) {
    for (const op of ops) {
      if (op.col === 'settings') { db.settings = op.item; continue; }
      const arr = db[op.col]; if (!arr) continue;
      const id = op.op === 'del' ? op.id : op.item.id;
      const i = arr.findIndex(x => x.id === id);
      if (op.op === 'put') { if (i >= 0) arr[i] = op.item; else arr.push(op.item); }
      else if (op.op === 'del' && i >= 0) arr.splice(i, 1);
    }
  }
  function inverseOps(db, ops) {
    const inv = [];
    for (const op of ops) {
      if (op.col === 'settings') { inv.unshift({ op: 'set', col: 'settings', item: U.clone(db.settings) }); continue; }
      const id = op.op === 'del' ? op.id : op.item.id;
      const cur = (db[op.col] || []).find(x => x.id === id);
      inv.unshift(cur ? { op: 'put', col: op.col, item: U.clone(cur) } : { op: 'del', col: op.col, id });
    }
    return inv;
  }
  Store.pushLog = (entry, raw) => {
    const e = raw ? entry : Object.assign({ id: U.uid('l'), t: new Date().toISOString(), by: Store.user ? Store.user.name : 'Système', uid: Store.user && Store.user.id }, entry);
    Store.db.log.push(e);
    if (Store.db.log.length > 10000) Store.db.log.splice(0, Store.db.log.length - 10000);
    return e;
  };

  /**
   * Applique des opérations : [{op:'put',col,item}|{op:'del',col,id}|{op:'set',col:'settings',item}]
   * opt.log = {kind, text, ref}, opt.undoable (défaut true)
   */
  Store.commit = async (ops, opt) => {
    opt = opt || {};
    if (!ops || !ops.length) return true;
    const needAdmin = ops.some(o => o.col === 'settings' || o.col === 'technicians');
    if (!Store.can(needAdmin ? 'admin' : 'edit')) { G.UI && G.UI.toast('Action non autorisée (lecture seule)', 'warn'); return false; }
    const stamp = new Date().toISOString();
    ops.forEach(o => { if (o.op === 'put' && o.item && o.col !== 'technicians') { o.item.updatedAt = stamp; o.item.updatedBy = Store.user.name; if (!o.item.createdAt) { o.item.createdAt = stamp; o.item.createdBy = Store.user.name; } } });
    const inv = inverseOps(Store.db, ops);
    applyOps(Store.db, ops);
    if (opt.undoable !== false) {
      Store.undoStack.push({ ops: U.clone(ops), inv, label: opt.log && opt.log.text });
      if (Store.undoStack.length > 80) Store.undoStack.shift();
      if (!opt.isRedo) Store.redoStack = [];
    }
    const log = opt.log ? { kind: opt.log.kind || 'edit', text: opt.log.text || '', ref: opt.log.ref || null } : null;
    if (Store.mode === 'local') {
      if (log) Store.pushLog(log);
      Store.emit('commit');
      Store.saveLocal();
      return true;
    }
    Store.emit('commit');
    Store.saving = true;
    try {
      const res = await Store.api('POST', 'ops', { clientId: Store.clientId, ops, log });
      if (res.log) Store.pushLog(res.log, true);
      if (res.saveError && Date.now() - (Store.saveWarnAt || 0) > 60000) { // disque du serveur plein ou inaccessible
        Store.saveWarnAt = Date.now();
        G.UI && G.UI.toast("Attention : le serveur n'arrive plus à enregistrer sur son disque. Prévenez le service informatique.", 'error');
      }
      Store.db.rev = res.rev;
      Store.saving = false;
      return true;
    } catch (e) {
      Store.saving = false;
      G.UI && G.UI.toast("Échec de l'enregistrement : " + e.message, 'error');
      if (e.status === 401) { G.App && G.App.sessionExpired(); return false; }
      Store.undoStack.pop();
      await Store.resync();
      return false;
    }
  };
  Store.undo = async () => {
    const e = Store.undoStack.pop();
    if (!e) { G.UI.toast('Rien à annuler', 'info'); return; }
    const ok = await Store.commit(e.inv, { undoable: false, log: { kind: 'undo', text: 'Annulation — ' + (e.label || 'modification') } });
    if (ok) { Store.redoStack.push(e); G.UI.toast('Action annulée', 'info', { action: { label: 'Rétablir', fn: Store.redo } }); }
  };
  Store.redo = async () => {
    const e = Store.redoStack.pop();
    if (!e) { G.UI.toast('Rien à rétablir', 'info'); return; }
    await Store.commit(e.ops, { isRedo: true, log: { kind: 'redo', text: 'Rétabli — ' + (e.label || 'modification') } });
  };

  /* ---------------------------------------------------------------- utilisateurs */
  Store.userApi = {
    async create(data) {
      if (Store.mode === 'server') { await Store.api('POST', 'users', data); return; }
      const uname = U.norm(data.username).replace(/\s+/g, '');
      if (!uname) throw new Error('Identifiant invalide');
      if (Store.db.users.some(u => U.norm(u.username) === uname)) throw new Error('Cet identifiant existe déjà');
      if (String(data.password || '').length < 8) throw new Error('Mot de passe trop court (8 caractères minimum)');
      Store.db.users.push({ id: U.uid('u'), username: uname, name: data.name || uname, role: data.role, techId: data.techId || null, color: data.color || '#6366f1', pass: U.hashLocal(data.password), mustChange: true });
      Store.pushLog({ kind: 'user', text: `Compte créé : ${data.name || uname} (${data.role})` });
      Store.saveLocal(); Store.emit('users');
    },
    async update(id, patch) {
      if (Store.mode === 'server') { await Store.api('PUT', 'users/' + id, patch); return; }
      const u = Store.db.users.find(x => x.id === id); if (!u) throw new Error('Compte introuvable');
      const admins = Store.db.users.filter(x => x.role === 'admin' && !x.disabled);
      if (u.role === 'admin' && ((patch.role && patch.role !== 'admin') || patch.disabled) && admins.length <= 1) throw new Error('Il doit rester au moins un administrateur actif');
      if (patch.username) { const nn = U.norm(patch.username); if (Store.db.users.some(x => x.id !== id && U.norm(x.username) === nn)) throw new Error('Cet identifiant existe déjà'); patch.username = nn; }
      Object.assign(u, patch);
      Store.pushLog({ kind: 'user', text: 'Compte modifié : ' + u.name });
      Store.saveLocal(); Store.emit('users');
    },
    async remove(id) {
      if (Store.mode === 'server') { await Store.api('DELETE', 'users/' + id); return; }
      const u = Store.db.users.find(x => x.id === id); if (!u) return;
      if (u.id === Store.user.id) throw new Error('Vous ne pouvez pas supprimer votre propre compte');
      if (u.role === 'admin' && Store.db.users.filter(x => x.role === 'admin').length <= 1) throw new Error('Il doit rester au moins un administrateur');
      Store.db.users = Store.db.users.filter(x => x.id !== id);
      Store.pushLog({ kind: 'user', text: 'Compte supprimé : ' + u.name });
      Store.saveLocal(); Store.emit('users');
    }
  };

  /* ---------------------------------------------------------------- sauvegarde / restauration */
  Store.backup = async () => {
    const name = `plantech-sauvegarde-${U.today()}.json`;
    if (Store.mode === 'server') {
      const r = await fetch('api/backup', { headers: { Authorization: 'Bearer ' + Store.token } });
      if (!r.ok) throw new Error('Sauvegarde impossible');
      U.download(name, await r.blob());
    } else U.download(name, JSON.stringify(Store.db, null, 1), 'application/json');
  };
  Store.restore_ = async db => {
    if (!db || !Array.isArray(db.interventions) || !Array.isArray(db.technicians)) throw new Error('Fichier de sauvegarde invalide');
    if (Store.mode === 'server') { await Store.api('POST', 'restore', { db }); await Store.resync(); return; }
    const keepUsers = Store.db.users;
    const next = Store.migrate(db);
    if (!next.users.length || !next.users.some(u => u.role === 'admin')) next.users = keepUsers;
    next.users.forEach(u => { if (!u.pass || !String(u.pass).startsWith('sha256$')) { u.pass = U.hashLocal('planning'); u.mustChange = true; } });
    Store.db = next;
    Store.pushLog({ kind: 'system', text: 'Restauration complète depuis une sauvegarde' });
    if (!Store.db.users.some(u => u.id === Store.user.id)) Store.user = Store.db.users.find(u => u.role === 'admin');
    await Store.saveLocalNow(); Store.emit('resync');
  };

  /* ---------------------------------------------------------------- droits */
  Store.can = what => {
    const r = Store.user && Store.user.role;
    if (what === 'edit') return r === 'admin' || r === 'planif';
    if (what === 'admin') return r === 'admin';
    return !!r;
  };
  Store.roleLabel = r => ({ admin: 'Administrateur', planif: 'Planificateur', tech: 'Technicien (lecture seule)' }[r] || r);

  /* ---------------------------------------------------------------- index & accès rapides */
  Store.index = () => {
    const uid = Store.user ? Store.user.id + Store.user.role : '';
    if (Store.idx && Store.idx.uid === uid) return Store.idx;
    const byDate = new Map(), decoByDate = new Map(), blocksByDate = new Map();
    const push = (m, k, v) => { let a = m.get(k); if (!a) m.set(k, a = []); a.push(v); };
    // un prestataire ne voit que les plannings autorisés (le serveur filtre déjà ; utile en mode local)
    const ok = Store.allowedTechIds();
    const see = ids => !ok || ids.some(t => ok.has(t));
    Store.db.interventions.forEach(i => see(i.techIds) && push(byDate, i.date, i));
    Store.db.decos.forEach(d => see([d.techId]) && push(decoByDate, d.date, d));
    Store.db.blocks.forEach(b => see([b.techId]) && push(blocksByDate, b.date, b));
    decoByDate.forEach(a => a.sort((x, y) => (x.order || 0) - (y.order || 0) || String(x.createdAt || '').localeCompare(String(y.createdAt || ''))));
    Store.idx = { uid, byDate, decoByDate, blocksByDate, techMap: new Map(Store.db.technicians.map(t => [t.id, t])) };
    return Store.idx;
  };
  Store.itemsOn = (date, techId) => { const a = Store.index().byDate.get(date) || []; return techId ? a.filter(i => i.techIds.includes(techId)) : a; };
  Store.decosOn = (date, techId) => { const a = Store.index().decoByDate.get(date) || []; return techId ? a.filter(d => d.techId === techId) : a; };
  Store.blocksOn = (date, techId) => { const a = Store.index().blocksByDate.get(date) || []; return techId ? a.filter(b => b.techId === techId) : a; };
  Store.itemsBetween = (from, to) => Store.db.interventions.filter(i => i.date >= from && i.date <= to);
  Store.tech = id => Store.index().techMap.get(id) || null;
  Store.techs = () => Store.db.technicians.slice().sort((a, b) => (a.order || 0) - (b.order || 0));
  /** Comptes en lecture seule (prestataires) : techniciens dont ils voient le planning. null = tout le planning.
   *  Réglage prestaScope : « prestataires » (défaut : le planning de tous les prestataires), « soi », « tous ». */
  Store.allowedTechIds = () => {
    const u = Store.user; if (!u || u.role !== 'tech' || !Store.db) return null;
    const scope = Store.db.settings.prestaScope || 'prestataires';
    if (scope === 'tous') return null;
    const ids = new Set(scope === 'soi' ? [] : Store.db.technicians.filter(t => t.external).map(t => t.id));
    if (u.techId) ids.add(u.techId);
    return ids;
  };
  Store.activeTechs = () => { const ok = Store.allowedTechIds(); return Store.techs().filter(t => t.active !== false && (!ok || ok.has(t.id))); };
  Store.visibleTechs = () => {
    const hidden = new Set(Store.prefs.hiddenTechs || []);
    const team = Store.prefs.teamFilter;
    return Store.activeTechs().filter(t => !hidden.has(t.id) && (!team || t.team === team));
  };
  const S = () => Store.db.settings;
  Store.type = code => S().types.find(t => t.code === code) || { code: code || '?', label: code || 'Sans type', color: '#94a3b8' };
  Store.decoType = code => S().decoTypes.find(t => t.code === code) || { code, label: code || '—', short: code || '—', color: '#94a3b8' };
  /* ---------------------------------------------------------------- nouveau type d'intervention (administrateur, depuis une fiche) */
  Store.TYPE_CODE = /^[A-Z0-9][A-Z0-9+-]{0,5}$/;
  const TYPE_COLORS = ['#0ea5e9', '#22c55e', '#eab308', '#ef4444', '#a855f7', '#f43f5e', '#0d9488', '#7c3aed', '#ca8a04', '#2563eb', '#db2777', '#65a30d', '#ea580c', '#475569'];
  /** couleur proposée : la première de la palette qu'aucun type n'utilise encore */
  Store.freeTypeColor = () => { const used = new Set(S().types.map(t => String(t.color).toLowerCase())); return TYPE_COLORS.find(c => !used.has(c)) || TYPE_COLORS[S().types.length % TYPE_COLORS.length]; };
  /** ajoute un type (code court en majuscules, unique) ; renvoie le code créé, ou lève une erreur lisible */
  Store.addType = async (code, label, color) => {
    code = String(code || '').trim().toUpperCase(); label = String(label || '').trim().slice(0, 40);
    if (!Store.can('admin')) throw new Error('Seul un administrateur peut créer un type');
    if (!Store.TYPE_CODE.test(code)) throw new Error('Code : 1 à 6 lettres ou chiffres, ex. FIB');
    const dup = S().types.find(t => t.code === code);
    if (dup) throw new Error(`Le code ${code} existe déjà (${dup.label})`);
    const next = U.clone(S());
    next.types = next.types.concat({ code, label: label || code, color: /^#[0-9a-f]{6}$/i.test(color || '') ? color : Store.freeTypeColor() });
    const ok = await Store.commit([{ op: 'set', col: 'settings', item: next }], { log: { kind: 'settings', text: `Nouveau type d'intervention : ${code} — ${label || code}` } });
    if (!ok) throw new Error("Le type n'a pas pu être enregistré");
    return code;
  };
  /** bouton « + Nouveau » à placer en fin de liste des types d'une fiche (administrateur seulement) */
  Store.typeNewBtn = cls => Store.can('admin') ? `<button type="button" class="${cls} ty-new" data-ty-new title="Créer un nouveau type d'intervention">${U.ic('plus')}<b>Nouveau</b><small>type</small></button>` : '';
  /** petit formulaire de création, caché tant qu'on n'a pas cliqué sur « + Nouveau » */
  Store.typeAdderHtml = () => Store.can('admin') ? `<div class="ty-add" hidden>
      <input name="tyCode" maxlength="6" placeholder="Code (ex. FIB)" autocapitalize="characters" autocomplete="off" spellcheck="false" aria-label="Code du nouveau type">
      <input name="tyLabel" maxlength="40" placeholder="Libellé (ex. Fibre optique)" autocomplete="off" aria-label="Libellé du nouveau type">
      <input type="color" name="tyColor" value="${Store.freeTypeColor()}" aria-label="Couleur du nouveau type">
      <span class="ty-add-b"><button type="button" class="btn sm primary" data-ty-save>Créer le type</button><button type="button" class="btn sm ghost" data-ty-cancel>Annuler</button></span>
      <small class="ty-add-msg" role="alert"></small></div>` : '';
  /** branche le formulaire : onCreated(type) reçoit le type créé, pour l'ajouter à la liste et le sélectionner */
  Store.bindTypeAdder = (root, onCreated, toast) => {
    const box = root.querySelector('.ty-add'), plus = root.querySelector('[data-ty-new]');
    if (!box || !plus) return;
    const code = box.querySelector('[name="tyCode"]'), lab = box.querySelector('[name="tyLabel"]'), col = box.querySelector('[name="tyColor"]');
    const msg = box.querySelector('.ty-add-msg'), save = box.querySelector('[data-ty-save]');
    const show = on => { box.hidden = !on; plus.classList.toggle('on', on); if (on) { msg.textContent = ''; code.focus(); } };
    plus.addEventListener('click', () => show(box.hidden));
    box.querySelector('[data-ty-cancel]').addEventListener('click', () => show(false));
    code.addEventListener('input', () => { const v = code.value.toUpperCase().replace(/[^A-Z0-9+-]/g, ''); if (v !== code.value) code.value = v; });
    const go = async () => {
      if (save.disabled) return;
      save.disabled = true; msg.textContent = '';
      try {
        const c = await Store.addType(code.value, lab.value, col.value);
        code.value = ''; lab.value = ''; col.value = Store.freeTypeColor(); show(false);
        onCreated(Store.type(c));
        if (toast) toast(`Type « ${c} » créé : il est disponible pour tout le monde`, 'success');
      } catch (e) { msg.textContent = e.message; }
      finally { save.disabled = false; }
    };
    save.addEventListener('click', go);
    [code, lab].forEach(i => i.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); go(); } }));
  };
  // anciens statuts retirés de la liste : les rendez-vous qui les portent gardent leur apparence
  const LEGACY_STATUS = { valide: { code: 'valide', label: 'Validé (ancien)', color: '#5ee08a' }, reporte: { code: 'reporte', label: 'À reporter (ancien)', color: '#fdba74' }, annule: { code: 'annule', label: 'Annulé (ancien)', color: '#cbd5e1' } };
  Store.status = code => S().statuses.find(s => s.code === code) || LEGACY_STATUS[code] || S().statuses.find(s => s.code === (S().defaultStatus || 'planifie')) || S().statuses[0];
  Store.vcode = code => (S().vcodes || []).find(v => v.code === code) || { code: code || '', label: code || '' };

  /* ---------------------------------------------------------------- communes : lettre « V » (ville) */
  Store.mainCommunes = () => (S().mainCommunes || []).filter(c => c && c.name);
  /** commune principale (menu déroulant) correspondant à un nom saisi, ex. « Horbourg-Wihr » → Horbourg */
  Store.mainCommune = name => {
    const n = U.norm(name).replace(/[^a-z]/g, ''); if (!n) return null;
    return Store.mainCommunes().find(c => { const m = U.norm(c.name).replace(/[^a-z]/g, ''); return n === m || n.startsWith(m); }) || null;
  };
  Store.communeLetter = c => String(c.letter || U.abbr3(c.name).charAt(0) || '').toUpperCase();
  Store.mainByLetter = v => Store.mainCommunes().find(c => Store.communeLetter(c) === String(v || '').toUpperCase()) || null;
  /** regroupement pour les statistiques : nom de la commune principale, OTHER_COMMUNES (autre village) ou NO_COMMUNE (non renseignée) */
  Store.OTHER_COMMUNES = '__autres__';
  Store.NO_COMMUNE = '__vide__';
  Store.communeGroup = o => {
    const c = String(o.commune || '').trim();
    const m = c ? Store.mainCommune(c) : Store.mainByLetter(o.v);
    return m ? m.name : c ? Store.OTHER_COMMUNES : Store.NO_COMMUNE;
  };
  Store.communeGroupLabel = k => k === Store.OTHER_COMMUNES ? 'Autres villages' : k === Store.NO_COMMUNE ? 'Commune non renseignée' : k;
  /** ce qu'affiche une ligne du planning : la lettre V (communes principales) OU les 3 lettres (autres villages), jamais les deux */
  Store.cityTag = o => {
    const c = String(o.commune || '').trim();
    if (!c) return { v: o.v || '', ab: '' };
    const m = Store.mainCommune(c);
    return m ? { v: Store.communeLetter(m), ab: '' } : { v: '', ab: U.abbr3(c) };
  };

  /* ---------------------------------------------------------------- couleur de fond d'un rendez-vous */
  Store.PROCABLE_COLOR = '#22c55e';
  Store.URGENT_COLOR = '#dc2626';
  /** Saisie dans Procable (vert) > Urgente non réalisée (rouge) > couleur du statut (jaune / blanc) */
  Store.itemFill = it => {
    const st = Store.status(it.status);
    const bg = it.procable ? Store.PROCABLE_COLOR : (it.urgent && it.status !== 'realise' && it.status !== 'valide' && it.status !== 'annule') ? Store.URGENT_COLOR : st.color;
    return { bg: bg || '', ink: bg ? U.ink(bg) : '', urgFill: bg === Store.URGENT_COLOR };
  };
  Store.techName = id => { const t = Store.tech(id); return t ? t.name : '?'; };
  /* ---------------------------------------------------------------- créneaux spéciaux (pour certains techniciens seulement) */
  /* Un créneau spécial couvre soit une demi-journée ou la journée (period « am », « pm », « day » : les créneaux normaux
     de la grille, ex. le vendredi après-midi d'un seul technicien), soit des heures précises (time + span créneaux). */
  Store.XSLOT_PERIODS = { am: 'Matin', pm: 'Après-midi', day: 'Journée' };
  /** heures couvertes par un créneau spécial */
  Store.xslotTimes = x => {
    if (!x) return [];
    if (Store.XSLOT_PERIODS[x.period]) return G.Cal.allSlots().filter(t => x.period === 'day' || (x.period === 'am') === G.Cal.isAM(t));
    if (!/^\d{1,2}:\d{2}$/.test(x.time || '')) return [];
    const n = Math.max(1, Math.min(12, parseInt(x.span, 10) || 1)), L = G.Cal.slotLen(), t0 = U.tmin(x.time), out = [];
    for (let i = 0; i < n && t0 + i * L < 24 * 60; i++) out.push(U.minT(t0 + i * L));
    return out;
  };
  /** « Après-midi », « 07h15 » ou « 17h30 → 19h30 » */
  Store.xslotLabel = x => {
    if (Store.XSLOT_PERIODS[x.period]) return Store.XSLOT_PERIODS[x.period];
    const t = Store.xslotTimes(x);
    return t.length > 1 ? `${U.tl(t[0])} → ${U.tl(U.minT(U.tmin(t[t.length - 1]) + G.Cal.slotLen()))}` : U.tl(x.time);
  };
  /** règles qui s'appliquent ce jour-là à au moins un de ces techniciens : {period | time + span, techIds, from, until, label} */
  Store.extraSlotsOn = (date, techIds) => {
    const ids = [].concat(techIds || []).filter(Boolean);
    if (!G.Cal.isWorkDay(date)) return [];
    return (Store.db.extraSlots || []).filter(x => (x.time || x.period) && date >= (x.from || '') && (!x.until || date <= x.until) && (x.techIds || []).some(t => ids.includes(t)));
  };
  /** heures en plus ce jour-là pour ces techniciens (Map heure → créneau spécial), hors créneaux déjà normaux ce jour-là */
  Store.extraTimesOn = (date, techIds) => {
    const normal = new Set(G.Cal.slotsFor(date)), m = new Map();
    Store.extraSlotsOn(date, techIds).forEach(x => Store.xslotTimes(x).forEach(t => { if (!normal.has(t) && !m.has(t)) m.set(t, x); }));
    return m;
  };
  /** créneaux d'un jour pour un ou plusieurs techniciens : grille normale + créneaux spéciaux + horaires déjà utilisés */
  Store.daySlots = (date, techIds, extra) => {
    const ids = [].concat(techIds || []).filter(Boolean);
    const times = (extra || []).slice();
    ids.forEach(tid => {
      Store.itemsOn(date, tid).forEach(i => times.push(i.time));
      Store.blocksOn(date, tid).forEach(b => { if (b.period === 'slots') times.push(b.time); });
    });
    Store.extraTimesOn(date, ids).forEach((x, t) => times.push(t));
    return G.Cal.slotsFor(date, times);
  };
  Store.itemSlots = it => Store.daySlots(it.date, it.techIds, [it.time]);
  /** « journée », « matin », « après-midi » ou « 10h15 → 12h15 » */
  Store.blockLabel = b => {
    if (b.period !== 'slots') return { day: 'journée', am: 'matin', pm: 'après-midi' }[b.period] || '';
    const sl = Store.daySlots(b.date, [b.techId], [b.time]); const i = sl.indexOf(b.time);
    return `${U.tl(b.time)} → ${U.tl(G.Cal.endTime(sl, i, b.span || 1))}`;
  };
  Store.itemLabel = it => `${it.type || ''} ${it.name || it.address || ''}`.trim();

  Store.findUserTech = () => (Store.user && Store.user.techId ? Store.tech(Store.user.techId) : null);

  G.Store = Store;
  G.applyOps = applyOps;
})(window);
