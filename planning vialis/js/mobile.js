/* PlanTech — version mobile (terrain).
 * Mêmes comptes, droits et données que la version ordinateur : core.js, seed.js et store.js sont partagés.
 * La version ordinateur (index.html, app.js, forms.js, views-*.js) n'est ni utilisée ni modifiée ici.
 * Planificateurs et administrateurs : consulter et prendre des rendez-vous. Prestataires : consultation seule
 * (le serveur refuse de toute façon toute modification venant d'un compte en lecture seule). */
(function (G) {
  'use strict';
  const U = G.U, Cal = G.Cal, H = G.H, Store = G.Store;
  const esc = U.esc, $ = U.$, $$ = U.$$;
  const LS_PREFS = 'plantech.m.prefs', LS_CACHE = 'plantech.m.cache', LS_SESSION = 'plantech.session';
  const OTHER = '__autre__';
  const UA = navigator.userAgent || '';
  const IOS = /iPhone|iPad|iPod/i.test(UA) || (/Macintosh/.test(UA) && 'ontouchend' in document);
  const ANDROID = /Android/i.test(UA);
  const IN_APK = /PlanTechApp/i.test(UA);
  const DEMO = !!G.PLANTECH_DEMO;  // démonstration en un seul fichier (données fictives, sans serveur)

  const M = { tab: 'jour', date: U.today(), techId: null, q: '', offline: false, cachedAt: null, installEvt: null, apk: null, lastPw: '', retryT: null };
  let prefs = {};
  try { prefs = JSON.parse(localStorage.getItem(LS_PREFS) || '{}') || {}; } catch (e) { prefs = {}; }
  const setPref = (k, v) => { prefs[k] = v; try { localStorage.setItem(LS_PREFS, JSON.stringify(prefs)); } catch (e) { /* stockage plein */ } };

  /* ================================================================ petits utilitaires */
  const MOIS = U.MOIS;
  const dayTitle = d => `${U.dayLong(d)} ${+d.slice(8)} ${MOIS[+d.slice(5, 7) - 1]}`;
  const relDay = d => { const t = U.today(); return d === t ? "Aujourd'hui" : d === U.addDays(t, 1) ? 'Demain' : d === U.addDays(t, -1) ? 'Hier' : ''; };
  const stepDay = (d, dir) => { let x = d; for (let k = 0; k < 7; k++) { x = U.addDays(x, dir); if (Cal.isWorkDay(x)) return x; } return U.addDays(d, dir); };
  const desc = it => `${it.type || ''} ${it.name || it.address || ''}`.trim();
  const whenLabel = (date, time) => `${U.dayShort(date)} ${U.dm(date)}${time ? ' ' + U.tl(time) : ''}`;
  const techNames = ids => (ids || []).map(Store.techName).join(' + ');
  const communeOf = o => String(o.commune || '').trim() || ((Store.mainByLetter(o.v) || {}).name || '');
  const fullAddr = o => [o.address, communeOf(o)].filter(Boolean).join(', ');
  const navTarget = o => fullAddr(o) + ', France';
  const telNum = p => String(p || '').replace(/[^\d+]/g, '');
  const vFor = (commune, oldV) => (commune ? Store.cityTag({ commune }).v : (oldV || ''));
  const tyChip = (t, on) => `<button type="button" class="chip ty ${on ? 'on' : ''}" data-ty="${esc(t.code)}" style="--c:${t.color}"><b>${esc(t.code)}</b><small>${esc(t.label)}</small></button>`;
  const avatar = (t, cls) => `<span class="av ${cls || ''}" style="--c:${t && t.color ? t.color : '#94a3b8'}">${esc(U.initials(t ? t.name : '?'))}</span>`;
  const canEditRole = () => Store.can('edit');
  const isLive = () => !M.offline && Store.online !== false;
  const fmtAt = iso => { if (!iso) return '?'; const d = new Date(iso); return d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' }) + ' à ' + d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }); };
  const sortItems = a => a.slice().sort((x, y) => U.tmin(x.time) - U.tmin(y.time) || String(x.createdAt || '').localeCompare(String(y.createdAt || '')));
  const vibrate = p => { try { navigator.vibrate && navigator.vibrate(p); } catch (e) { /* */ } };
  const seeIds = () => Store.allowedTechIds();
  const visibleItems = () => { const ok = seeIds(); return Store.db.interventions.filter(i => !ok || i.techIds.some(t => ok.has(t))); };
  const visibleDecos = () => { const ok = seeIds(); return Store.db.decos.filter(d => !ok || ok.has(d.techId)); };
  const emptyState = (icon, title, sub) => `<div class="empty">${U.ic(icon)}<b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</div>`;

  /** grille d'un jour pour un ou plusieurs techniciens : par créneau, les rendez-vous qui l'occupent et l'éventuelle absence */
  function dayGrid(date, techIds, ignoreId, extra) {
    const slots = Store.daySlots(date, techIds, extra);
    const spec = new Set(Store.extraSlotsOn(date, techIds).map(x => x.time));
    const cells = slots.map(t => ({ t, items: [], block: null, special: spec.has(t) }));
    techIds.forEach(tid => {
      Store.itemsOn(date, tid).forEach(o => {
        if (o.id === ignoreId || o.status === 'annule') return;
        const a = slots.indexOf(o.time); if (a < 0) return;
        for (let k = a; k < Math.min(slots.length, a + (o.span || 1)); k++) if (!cells[k].items.includes(o)) cells[k].items.push(o);
      });
      Store.blocksOn(date, tid).forEach(b => {
        const r = Cal.blockRange(slots, b); if (!r) return;
        for (let k = r[0]; k < r[0] + r[1]; k++) cells[k].block = cells[k].block || b;
      });
    });
    return { slots, cells };
  }

  /** mêmes contrôles que la fiche de la version ordinateur */
  function conflicts(it, ignoreId) {
    const out = [];
    const hol = H.get(it.date);
    if (hol) out.push({ lvl: 'bad', hol: true, txt: `${hol.icon} ${hol.name} — jour férié (bloqué)` });
    if (!Cal.isWorkDay(it.date)) out.push({ lvl: 'warn', txt: 'Jour non travaillé dans la configuration' });
    (it.techIds || []).forEach(tid => {
      const tn = Store.techName(tid);
      const slots = Store.daySlots(it.date, [tid], [it.time]);
      const i0 = slots.indexOf(it.time), i1 = i0 + (it.span || 1);
      Store.itemsOn(it.date, tid).forEach(o => {
        if (o.id === ignoreId || o.status === 'annule') return;
        const a = slots.indexOf(o.time), b = a + (o.span || 1);
        if (a < i1 && i0 < b) out.push({ lvl: 'warn', txt: `${tn} a déjà « ${desc(o)} » à ${U.tl(o.time)}` });
      });
      Store.blocksOn(it.date, tid).forEach(bk => {
        const r = Cal.blockRange(slots, bk); if (!r) return;
        if (r[0] < i1 && i0 < r[0] + r[1]) out.push({ lvl: 'bad', txt: `${tn} est indisponible (${bk.reason}, ${Store.blockLabel(bk)})` });
      });
    });
    return out;
  }

  /** premier créneau libre (tous les techniciens choisis), à partir d'une date */
  function nextFree(techIds, span, from, ignoreId) {
    const today = U.today();
    let d = from && from > today ? from : today;
    for (let k = 0; k < 120; k++, d = U.addDays(d, 1)) {
      if (!Cal.isWorkDay(d) || H.get(d)) continue;
      const { slots, cells } = dayGrid(d, techIds, ignoreId);
      for (let i = 0; i + span <= slots.length; i++) {
        if (d === today && U.tmin(slots[i]) <= U.nowMin()) continue;
        let ok = true;
        for (let j = i; j < i + span; j++) if (cells[j].items.length || cells[j].block) { ok = false; break; }
        if (ok) return { date: d, time: slots[i] };
      }
    }
    return null;
  }

  /* ================================================================ notifications, feuilles, confirmations */
  const UI = {
    toast(msg, kind, opt) {
      opt = opt || {};
      if (kind === 'remote') return; // remplacé par les alertes « votre planning a changé » (voir watchMine)
      const box = $('#toasts'); if (!box) return;
      const el = document.createElement('div');
      el.className = 'm-toast ' + (kind || 'info');
      el.innerHTML = `<span>${opt.html ? msg : esc(msg)}</span>${opt.action ? `<button type="button">${esc(opt.action.label)}</button>` : ''}`;
      if (opt.action) el.querySelector('button').addEventListener('click', () => { el.remove(); opt.action.fn(); });
      box.appendChild(el);
      requestAnimationFrame(() => el.classList.add('in'));
      setTimeout(() => { el.classList.remove('in'); setTimeout(() => el.remove(), 300); }, opt.ms || (opt.action ? 5000 : 2800));
    }
  };

  // feuilles (panneaux qui montent du bas) — le bouton « retour » d'Android ferme la feuille du dessus.
  // Une seule entrée d'historique « garde » tant qu'au moins une feuille est ouverte.
  const stack = [];
  let ignorePop = 0, ignoreT = null, guard = false;
  const ensureGuard = () => { if (!guard) { history.pushState({ msheet: 1 }, ''); guard = true; } };
  const histBack = () => {
    ignorePop++; guard = false;
    clearTimeout(ignoreT); ignoreT = setTimeout(() => { ignorePop = 0; }, 800);
    history.back();
  };
  window.addEventListener('popstate', () => {
    if (ignorePop > 0) { ignorePop--; return; }
    guard = false;
    const top = stack[stack.length - 1];
    if (!top) return;
    if (top.locked) { ensureGuard(); return; }
    top._remove();
    if (stack.length) ensureGuard();
  });
  function sheet(o) {
    const wrap = document.createElement('div');
    wrap.className = 'sh-wrap';
    wrap.innerHTML = `<div class="sh-back"></div><section class="sheet ${o.full ? 'full' : ''} ${o.cls || ''}" role="dialog" aria-modal="true">
      <div class="sh-grab" aria-hidden="true"></div>
      <header class="sh-head"><div class="sh-tt"><h2>${o.title || ''}</h2>${o.sub ? `<p>${o.sub}</p>` : ''}</div>${o.locked ? '' : `<button type="button" class="ib sh-x" aria-label="Fermer">${U.ic('x')}</button>`}</header>
      <div class="sh-body">${o.body || ''}</div>
      ${o.foot ? `<footer class="sh-foot">${o.foot}</footer>` : ''}</section>`;
    $('#sheets').appendChild(wrap);
    const api = { el: wrap.querySelector('.sheet'), wrap, locked: !!o.locked, open: true, refresh: null };
    api._remove = () => {
      if (!api.open) return;
      api.open = false;
      const i = stack.indexOf(api); if (i >= 0) stack.splice(i, 1);
      wrap.classList.remove('in');
      setTimeout(() => wrap.remove(), 260);
      document.body.classList.toggle('sheet-open', stack.length > 0);
      if (o.onClose) o.onClose();
    };
    api.close = () => { if (!api.open) return; api._remove(); if (!stack.length && guard) histBack(); };
    api.bindClose = () => $$('[data-close]', wrap).forEach(b => { b.onclick = api.close; });
    stack.push(api); ensureGuard();
    document.body.classList.add('sheet-open');
    requestAnimationFrame(() => requestAnimationFrame(() => wrap.classList.add('in')));
    if (!o.locked) {
      wrap.querySelector('.sh-back').addEventListener('click', api.close);
      const x = wrap.querySelector('.sh-x'); if (x) x.addEventListener('click', api.close);
    }
    api.bindClose();
    if (o.onMount) o.onMount(api.el, api);
    return api;
  }
  const closeAll = () => {
    if (!stack.length) return;
    stack.slice().reverse().forEach(s => s._remove());
    if (guard) histBack();
  };
  const refreshSheets = () => stack.slice().forEach(s => { if (s.open && s.refresh) s.refresh(); });

  function confirmBox(html, opt) {
    opt = opt || {};
    return new Promise(res => {
      let done = false;
      sheet({
        title: esc(opt.title || 'Confirmer'), cls: 'confirm', body: `<div class="cf-txt">${html}</div>`,
        foot: `<button type="button" class="btn ghost" data-close>Annuler</button><button type="button" class="btn ${opt.danger ? 'danger' : 'primary'}" data-yes>${esc(opt.ok || 'Confirmer')}</button>`,
        onClose: () => { if (!done) res(false); },
        onMount(el, api) { el.querySelector('[data-yes]').addEventListener('click', () => { done = true; res(true); api.close(); }); }
      });
    });
  }

  /** liste de choix ; options : [{label, sub, icon, fn(remember)}] ; extra : html sous la liste (case « se souvenir ») */
  function actionSheet(title, options, extra) {
    return sheet({
      title: esc(title), cls: 'acts',
      body: `<div class="as-list">${options.map((o, i) => `<button type="button" class="as-it ${o.danger ? 'danger' : ''}" data-i="${i}">${U.ic(o.icon || 'chev-r')}<span><b>${esc(o.label)}</b>${o.sub ? `<small>${esc(o.sub)}</small>` : ''}</span></button>`).join('')}</div>${extra || ''}`,
      onMount(el, api) {
        $$('.as-it', el).forEach(b => b.addEventListener('click', () => {
          const o = options[+b.dataset.i]; const rem = el.querySelector('[name="remember"]');
          const remember = !!(rem && rem.checked);
          api.close();
          setTimeout(() => o.fn(remember), 40);
        }));
      }
    });
  }

  /* ================================================================ liens externes : itinéraire, appel, SMS */
  function openExt(url) {
    if (DEMO) return demoLink(url);
    // dans l'appli Android, le lien est confié au système (Google Maps, Waze, téléphone…)
    if (IN_APK || /^(tel|sms|geo|mailto):/i.test(url)) { location.href = url; return; }
    const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
  }
  // démo affichée dans une page hébergée : le lien est proposé tel quel, à toucher (ouverture hors de la page)
  function demoLink(url) {
    const tel = /^(tel|sms):/i.test(url);
    const label = /^tel:/i.test(url) ? 'Appeler' : /^sms:/i.test(url) ? 'Écrire le SMS' : 'Ouvrir';
    let shown = url; try { shown = decodeURIComponent(url); } catch (e) { /* */ }
    const sh = sheet({
      title: 'Lien externe', cls: 'confirm',
      body: `<p class="muted sm">Démonstration : touchez le bouton pour ouvrir le lien.${tel ? ' Les appels et SMS ne marchent pas toujours depuis une page de démonstration.' : ''}</p>
        <a class="btn primary block" href="${esc(url)}" target="_blank" rel="noopener">${U.ic(tel ? 'phone' : 'nav')} ${label}</a>
        <p class="sm" style="word-break:break-all;margin-top:10px">${esc(shown)}</p>`,
      foot: '<button type="button" class="btn ghost block" data-close>Fermer</button>'
    });
    const a = sh.el.querySelector('a.btn'); if (a) a.addEventListener('click', () => setTimeout(() => sh.close(), 300));
  }
  const NAV_APPS = [{ k: 'google', label: 'Google Maps' }, { k: 'waze', label: 'Waze' }].concat(IOS ? [{ k: 'apple', label: 'Plans (Apple)' }] : []);
  const navUrl = (app, q) => app === 'waze' ? 'https://waze.com/ul?q=' + encodeURIComponent(q) + '&navigate=yes'
    : app === 'apple' ? 'https://maps.apple.com/?daddr=' + encodeURIComponent(q) + '&dirflg=d'
      : 'https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=' + encodeURIComponent(q);
  function navigate(o) {
    const addr = fullAddr(o); if (!addr) return UI.toast('Pas d\'adresse pour ce rendez-vous', 'warn');
    const q = navTarget(o);
    if (prefs.navApp && NAV_APPS.some(a => a.k === prefs.navApp)) return openExt(navUrl(prefs.navApp, q));
    actionSheet('Itinéraire vers ' + addr, NAV_APPS.map(a => ({ label: a.label, icon: 'nav', fn: remember => { if (remember) setPref('navApp', a.k); openExt(navUrl(a.k, q)); } }))
      .concat([{ label: 'Copier l\'adresse', icon: 'copy', fn: () => copyText(addr) }]),
    `<label class="chk"><input type="checkbox" name="remember"> Toujours utiliser cette application <small>(modifiable dans « Plus »)</small></label>`);
  }
  function tour() {
    const d = M.date, tid = M.techId;
    const items = sortItems(Store.itemsOn(d, tid)).filter(i => i.status !== 'realise' && fullAddr(i));
    const decos = Store.decosOn(d, tid).filter(x => x.status !== 'realise' && fullAddr(x));
    const go = list => {
      if (!list.length) return UI.toast('Aucune adresse à visiter', 'info');
      if (list.length > 10) UI.toast('Google Maps accepte 10 arrêts au maximum : les suivants ne sont pas inclus', 'warn', { ms: 4500 });
      const st = list.slice(0, 10).map(navTarget); const dest = st.pop();
      openExt('https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=' + encodeURIComponent(dest) + (st.length ? '&waypoints=' + encodeURIComponent(st.join('|')) : ''));
    };
    const opts = [{ label: `Rendez-vous à faire (${items.length})`, sub: 'Dans l\'ordre des horaires', icon: 'nav', fn: () => go(items) }];
    if (decos.length) opts.push({ label: `Rendez-vous puis déco/reco (${items.length + decos.length})`, sub: 'Les déco/reco à la fin de la tournée', icon: 'nav', fn: () => go(items.concat(decos)) });
    actionSheet('Tournée du jour dans Google Maps', opts, '<p class="muted sm pad-x">Départ : votre position actuelle. Les rendez-vous déjà réalisés sont ignorés.</p>');
  }
  function smsSheet(num) {
    const me = Store.user ? Store.user.name : '', co = Store.db.settings.company || '';
    const who = `Bonjour, ici ${me}, technicien${co ? ' ' + co : ''}.`;
    const msgs = [
      ['J\'arrive dans 15 minutes', `${who} J'arrive chez vous dans environ 15 minutes.`],
      ['Je suis en retard', `${who} J'ai un peu de retard, j'arrive dès que possible. Merci de votre patience.`],
      ['Je suis devant chez vous', `${who} Je suis devant chez vous.`],
      ['Message libre', '']
    ];
    actionSheet('SMS au client', msgs.map(([l, m]) => ({ label: l, sub: m, icon: 'note', fn: () => openExt(`sms:${num}${m ? (IOS ? '&' : '?') + 'body=' + encodeURIComponent(m) : ''}`) })));
  }
  async function copyText(t) {
    try { await navigator.clipboard.writeText(t); UI.toast('Adresse copiée', 'success'); }
    catch (e) { const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); UI.toast('Adresse copiée', 'success'); } catch (_) { UI.toast(t, 'info', { ms: 5000 }); } ta.remove(); }
  }

  /* ================================================================ rendu principal */
  function render() {
    if (!Store.user || !Store.db || $('#app').hidden) return;
    const view = $('#view');
    const key = M.tab + M.date + M.techId;
    const keep = view.dataset.key === key ? view.scrollTop : 0;
    renderTop(); renderBanner(); renderNav();
    if (M.tab === 'chercher' && document.activeElement && document.activeElement.id === 'm-q') { renderResults(); return; }
    view.innerHTML = M.tab === 'semaine' ? viewWeek() : M.tab === 'chercher' ? viewSearch() : M.tab === 'plus' ? viewMore() : viewDay();
    view.dataset.key = key;
    view.scrollTop = keep;
    if (M.tab === 'chercher') bindSearch();
    if (M.tab === 'plus') bindMore();
    $('#fab').hidden = !(canEditRole() && (M.tab === 'jour' || M.tab === 'semaine'));
  }

  function renderTop() {
    const t = Store.tech(M.techId), many = Store.activeTechs().length > 1, me = Store.findUserTech();
    const st = Store.mode === 'local' ? ['loc', 'Mode démo'] : isLive() ? ['on', 'Connecté'] : ['off', 'Hors connexion'];
    $('#top').innerHTML = `<button type="button" class="tech-chip" ${many ? 'data-act="pick-tech"' : 'disabled'}>${avatar(t)}<span class="tc-t"><b>${esc(t ? t.name : '—')}${me && t && me.id === t.id ? ' <i>· moi</i>' : ''}</b><small>${esc(t ? [t.team, t.external ? 'Prestataire' : ''].filter(Boolean).join(' · ') : 'Aucun planning')}</small></span>${many ? U.ic('chev-d') : ''}</button>
      <span class="grow"></span>
      ${!canEditRole() ? `<span class="ro-pill">${U.ic('lock')} Lecture</span>` : ''}
      <span class="net ${st[0]}" title="${st[1]}" aria-label="${st[1]}"></span>
      <button type="button" class="ib" data-act="refresh" aria-label="Actualiser">${U.ic('refresh')}</button>`;
  }
  function renderBanner() {
    const b = [];
    if (M.offline) b.push(`<div class="bn off">${U.ic('wifi')}<span>Hors connexion — données du ${fmtAt(M.cachedAt)}. Consultation seule jusqu'au retour du réseau.</span></div>`);
    else if (Store.mode === 'server' && Store.online === false) b.push(`<div class="bn off">${U.ic('wifi')}<span>Connexion perdue — reconnexion en cours…</span></div>`);
    if (Store.mode === 'local') b.push(`<div class="bn loc">${U.ic('alert')}<span>${DEMO ? 'Démonstration : rendez-vous fictifs, modifications gardées sur cet appareil uniquement.' : 'Mode démo : données enregistrées sur cet appareil uniquement.'}</span></div>`);
    $('#banners').innerHTML = b.join('');
  }
  function renderNav() {
    const tabs = [['jour', 'home', 'Journée'], ['semaine', 'edt', 'Semaine'], ['chercher', 'search', 'Chercher'], ['plus', 'user', 'Plus']];
    $('#nav').innerHTML = tabs.map(([k, ic, l]) => `<button type="button" class="${M.tab === k ? 'on' : ''}" data-tab="${k}" aria-label="${l}">${U.ic(ic)}<span>${l}</span></button>`).join('');
  }

  /* ---------------------------------------------------------------- Journée */
  function viewDay() {
    const d = M.date, tid = M.techId, t = Store.tech(tid);
    if (!t) return emptyState('users', 'Aucun planning à afficher', 'Aucun technicien n\'est visible avec ce compte.');
    const today = U.today(), hol = H.get(d), work = Cal.isWorkDay(d);
    const items = sortItems(Store.itemsOn(d, tid));
    const decos = Store.decosOn(d, tid);
    const blocks = Store.blocksOn(d, tid);
    const { slots, cells } = dayGrid(d, [tid]);
    const pm = Cal.pmIndex(slots);
    // en cours / prochain (aujourd'hui seulement)
    const live = new Map();
    if (d === today) {
      const n = U.nowMin(); let next = null;
      items.forEach(it => {
        if (it.status === 'realise') return;
        const i = slots.indexOf(it.time), a = U.tmin(it.time), z = U.tmin(Cal.endTime(slots, i, it.span || 1));
        if (n >= a && n < z) live.set(it.id, 'En cours');
        else if (a > n && !next) { next = it; const m = a - n; live.set(it.id, m <= 90 ? `Dans ${m} min` : 'Prochain'); }
      });
    }
    const week = Cal.weekDays(U.monday(d));
    const strip = week.map(x => { const n = Store.itemsOn(x, tid).length; return `<button type="button" class="ws ${x === d ? 'on' : ''} ${x === today ? 'today' : ''} ${H.get(x) ? 'hol' : ''}" data-day="${x}"><small>${U.dayShort(x)}</small><b>${+x.slice(8)}</b><i>${n || ''}</i></button>`; }).join('');
    const rel = relDay(d);
    let html = `<section class="day-head">
      <div class="d-nav"><button type="button" class="ib" data-act="day-prev" aria-label="Jour précédent">${U.ic('chev-l')}</button>
        <div class="d-tt"><b>${dayTitle(d)}</b><small>${rel ? rel + ' · ' : ''}semaine ${U.isoWeek(d).week}</small></div>
        <button type="button" class="ib" data-act="day-next" aria-label="Jour suivant">${U.ic('chev-r')}</button></div>
      <div class="w-strip">${strip}</div>
      ${d !== today ? `<button type="button" class="today-btn" data-act="today">${U.ic('cal')} Revenir à aujourd'hui</button>` : ''}
    </section>`;
    const urg = items.filter(i => i.urgent && i.status !== 'realise').length;
    const left = items.filter(i => i.status !== 'realise').length;
    const stops = items.filter(i => i.status !== 'realise' && fullAddr(i)).length + decos.filter(x => x.status !== 'realise' && fullAddr(x)).length;
    html += `<div class="d-sum"><div class="ds"><b>${items.length}</b><small>RDV</small></div><div class="ds"><b>${left}</b><small>à faire</small></div><div class="ds"><b>${decos.length}</b><small>déco/reco</small></div>${urg ? `<div class="ds u"><b>${urg}</b><small>urgent${urg > 1 ? 's' : ''}</small></div>` : ''}${stops ? `<button type="button" class="tour-btn" data-act="tour">${U.ic('nav')}<span>Tournée</span></button>` : ''}</div>`;
    if (hol) html += `<div class="bn hol"><span>${hol.icon} ${esc(hol.name)} — jour férié</span></div>`;
    else if (!work) html += `<div class="bn hol"><span>Jour non travaillé</span></div>`;
    let tl = '';
    const pastDay = d < today;
    for (let i = 0; i < slots.length; i++) {
      if (i === pm && pm > 0) tl += '<div class="lunch"><span>Pause déjeuner</span></div>';
      const c = cells[i];
      const bStart = blocks.filter(b => { const r = Cal.blockRange(slots, b); return r && r[0] === i; });
      bStart.forEach(b => { tl += blockRow(b); });
      const starting = items.filter(it => it.time === slots[i]);
      starting.forEach(it => { tl += itemCard(it, slots, live.get(it.id)); });
      if (!bStart.length && !starting.length && !c.items.length && !c.block) {
        const past = pastDay || (d === today && U.tmin(slots[i]) + Cal.slotLen() <= U.nowMin());
        tl += freeRow(slots[i], c.special, past);
      }
    }
    html += `<section class="tl">${tl || emptyState('cal', 'Aucun créneau ce jour-là', '')}</section>`;
    html += `<section class="dc-sec"><div class="sec-h"><h3>Déco / Reco / Autre</h3>${canEditRole() ? `<button type="button" class="link" data-act="new-deco">${U.ic('plus')} Ajouter</button>` : ''}</div>${decos.length ? decos.map(decoRow).join('') : '<p class="muted sm">Rien de prévu.</p>'}</section>`;
    return html;
  }
  const blockRow = b => `<div class="blk-row">${U.ic('ban')}<span><b>${esc(String(b.reason || 'Absent').toUpperCase())}</b><small>${esc(Store.blockLabel(b))}${b.note ? ' · ' + esc(b.note) : ''}</small></span></div>`;
  const freeRow = (t, special, past) => {
    const can = canEditRole();
    return `<div class="free-row ${special ? 'xs' : ''} ${past ? 'past' : ''}" ${can ? `data-act="new-at" data-time="${t}" role="button" tabindex="0"` : ''}><b>${U.tl(t)}${special ? ' ★' : ''}</b><span>Libre</span>${can ? `<i>${U.ic('plus')}</i>` : ''}</div>`;
  };
  function tagsHtml(it, liveLbl) {
    return `${it.urgent && it.status !== 'realise' ? '<span class="tg urg">URGENT</span>' : ''}${it.procable ? '<span class="tg pro">Procable</span>' : ''}${it.status === 'realise' ? '<span class="tg done">Réalisé</span>' : ''}${liveLbl ? `<span class="tg live">${esc(liveLbl)}</span>` : ''}`;
  }
  function itemCard(it, slots, liveLbl) {
    const ty = Store.type(it.type), fill = Store.itemFill(it);
    const i = slots.indexOf(it.time), end = i >= 0 ? Cal.endTime(slots, i, it.span || 1) : '';
    const others = it.techIds.filter(x => x !== M.techId).map(Store.techName);
    const addr = fullAddr(it);
    return `<article class="it-card ${fill.bg ? 'filled' : ''} ${liveLbl === 'En cours' ? 'now' : liveLbl ? 'next' : ''}" data-open="i:${it.id}" style="--ty:${ty.color};--bg:${fill.bg || 'var(--card)'};--ink:${fill.ink || 'var(--text)'}">
      <div class="it-time"><b>${U.tl(it.time)}</b><small>${U.tl(end)}</small></div>
      <div class="it-main">
        <div class="it-tags"><span class="ty-b" style="--c:${ty.color}">${esc(ty.code)}</span>${tagsHtml(it, liveLbl)}</div>
        <h3>${esc(it.name || it.address || '—')}</h3>
        ${it.name && addr ? `<p class="it-addr">${U.ic('pin')}<span>${esc(addr)}</span></p>` : !it.name && communeOf(it) ? `<p class="it-addr">${U.ic('pin')}<span>${esc(communeOf(it))}</span></p>` : ''}
        ${others.length ? `<p class="it-sub">${U.ic('users')}<span>avec ${esc(others.join(', '))}</span></p>` : ''}
        ${it.notes ? `<p class="it-sub note">${U.ic('note')}<span>${esc(it.notes)}</span></p>` : ''}
        ${addr || it.phone ? `<div class="it-acts">${addr ? `<button type="button" class="qa" data-act="nav" data-ref="i:${it.id}">${U.ic('nav')} Itinéraire</button>` : ''}${it.phone ? `<a class="qa" href="tel:${esc(telNum(it.phone))}">${U.ic('phone')} Appeler</a>` : ''}</div>` : ''}
      </div></article>`;
  }
  function decoRow(d) {
    const t = Store.decoType(d.type), st = Store.status(d.status);
    return `<button type="button" class="dc-row ${d.status === 'realise' ? 'done' : ''}" data-open="d:${d.id}" style="--c:${t.color};--bg:${st.color || 'var(--card)'};--ink:${st.color ? U.ink(st.color) : 'var(--text)'}"><span class="dc-ty">${esc(t.short || t.code)}</span><span class="dc-m"><b>${esc(d.address || d.name || '—')}</b><small>${esc([d.address ? d.name : '', communeOf(d)].filter(Boolean).join(' · '))}</small></span>${U.ic('chev-r')}</button>`;
  }

  /* ---------------------------------------------------------------- Semaine */
  function viewWeek() {
    const tid = M.techId, t = Store.tech(tid);
    if (!t) return emptyState('users', 'Aucun planning à afficher', '');
    const mon = U.monday(M.date), days = Cal.weekDays(mon), today = U.today();
    let html = `<section class="day-head"><div class="d-nav"><button type="button" class="ib" data-act="week-prev" aria-label="Semaine précédente">${U.ic('chev-l')}</button>
      <div class="d-tt"><b>Semaine ${U.isoWeek(mon).week}</b><small>${U.rangeLabel(days[0], days[days.length - 1])}</small></div>
      <button type="button" class="ib" data-act="week-next" aria-label="Semaine suivante">${U.ic('chev-r')}</button></div>
      ${mon !== U.monday(today) ? `<button type="button" class="today-btn" data-act="today">${U.ic('cal')} Revenir à cette semaine</button>` : ''}</section>`;
    days.forEach(d => {
      const items = sortItems(Store.itemsOn(d, tid)), decos = Store.decosOn(d, tid), blocks = Store.blocksOn(d, tid), hol = H.get(d);
      const slots = Store.daySlots(d, [tid]);
      html += `<section class="wk-day ${d === today ? 'today' : ''}">
        <button type="button" class="wk-dh" data-day="${d}" data-go="jour"><b>${U.dayLong(d)} ${U.dm(d)}</b>${d === today ? '<i class="now-pill">Aujourd\'hui</i>' : ''}<span class="grow"></span><small>${items.length} RDV${decos.length ? ' · ' + decos.length + ' déco' : ''}</small>${U.ic('chev-r')}</button>
        ${hol ? `<div class="wk-note hol">${hol.icon} ${esc(hol.name)}</div>` : ''}
        ${blocks.map(b => `<div class="wk-note blk">${U.ic('ban')} ${esc(b.reason)} · ${esc(Store.blockLabel(b))}</div>`).join('')}
        ${items.map(it => weekRow(it, slots)).join('') || (hol || blocks.length ? '' : '<p class="muted sm pad">Aucun rendez-vous</p>')}
      </section>`;
    });
    return html;
  }
  function weekRow(it, slots) {
    const ty = Store.type(it.type), fill = Store.itemFill(it), i = slots.indexOf(it.time);
    return `<button type="button" class="wk-row" data-open="i:${it.id}" style="--bg:${fill.bg || 'var(--card)'};--ink:${fill.ink || 'var(--text)'}"><span class="wr-t">${U.tl(it.time)}<small>${i >= 0 ? U.tl(Cal.endTime(slots, i, it.span || 1)) : ''}</small></span><span class="ty-b" style="--c:${ty.color}">${esc(ty.code)}</span><span class="wr-m"><b>${esc(it.name || it.address || '—')}</b><small>${esc(it.name ? fullAddr(it) : communeOf(it))}</small></span>${it.urgent && it.status !== 'realise' ? '<span class="tg urg">!</span>' : ''}${it.procable ? '<span class="tg pro">P</span>' : ''}</button>`;
  }

  /* ---------------------------------------------------------------- Chercher */
  function viewSearch() {
    return `<section class="srch"><label class="s-box">${U.ic('search')}<input id="m-q" type="search" placeholder="Nom, adresse, commune, téléphone…" value="${esc(M.q)}" autocomplete="off" enterkeyhint="search"></label><div id="m-res"></div></section>`;
  }
  function bindSearch() {
    const q = $('#m-q');
    q.addEventListener('input', () => { M.q = q.value; renderResults(); });
    renderResults();
  }
  function renderResults() {
    const box = $('#m-res'); if (!box) return;
    const q = U.norm(M.q);
    if (q.length < 2) { box.innerHTML = '<p class="muted pad">Tapez au moins 2 lettres. La recherche porte sur tous les plannings visibles avec votre compte.</p>'; return; }
    const words = q.split(/\s+/).filter(Boolean);
    const match = o => { const h = U.norm([o.name, o.address, communeOf(o), o.phone, o.ref, o.notes].join(' ')); return words.every(w => h.includes(w)); };
    const today = U.today();
    const res = visibleItems().filter(match).map(o => ({ k: 'i', o })).concat(visibleDecos().filter(match).map(o => ({ k: 'd', o })));
    const up = res.filter(r => r.o.date >= today).sort((a, b) => a.o.date.localeCompare(b.o.date) || String(a.o.time || '').localeCompare(String(b.o.time || '')));
    const past = res.filter(r => r.o.date < today).sort((a, b) => b.o.date.localeCompare(a.o.date));
    const row = r => {
      const o = r.o, isI = r.k === 'i', ty = isI ? Store.type(o.type) : Store.decoType(o.type);
      return `<button type="button" class="sr-row" data-open="${r.k}:${o.id}"><span class="ty-b" style="--c:${ty.color}">${esc(isI ? ty.code : (ty.short || ty.code))}</span><span class="wr-m"><b>${esc(o.name || o.address || '—')}</b><small>${esc(whenLabel(o.date, isI ? o.time : ''))} · ${esc(isI ? techNames(o.techIds) : Store.techName(o.techId))}</small><small>${esc(fullAddr(o))}</small></span>${U.ic('chev-r')}</button>`;
    };
    box.innerHTML = (res.length ? '' : '<p class="muted pad">Aucun résultat.</p>')
      + (up.length ? `<h4 class="sr-h">À venir (${up.length})</h4>${up.slice(0, 50).map(row).join('')}` : '')
      + (past.length ? `<h4 class="sr-h">Passés (${past.length})</h4>${past.slice(0, 50).map(row).join('')}` : '');
  }

  /* ---------------------------------------------------------------- Plus (compte, réglages, installation) */
  function viewMore() {
    const u = Store.user, t = Store.findUserTech(), ro = !canEditRole();
    const conn = Store.mode === 'local' ? ['loc', 'Mode démo : données sur cet appareil uniquement'] : M.offline ? ['off', `Hors connexion · données du ${fmtAt(M.cachedAt)}`] : Store.online === false ? ['off', 'Connexion perdue, reconnexion en cours…'] : ['on', 'Connecté au serveur du planning, mises à jour en direct'];
    const th = prefs.theme || 'light';
    return `<section class="card prof">${avatar(t || { name: u.name, color: u.color }, 'lg')}<div><b>${esc(u.name)}</b><small>${esc(Store.roleLabel(u.role))}${t ? ' · planning de ' + esc(t.name) : ''}</small></div></section>
      ${ro ? `<div class="bn ro">${U.ic('lock')}<span>Compte prestataire : vous consultez les rendez-vous, sans pouvoir rien modifier.</span></div>` : ''}
      <section class="card"><h3>Connexion</h3><p class="conn"><span class="net ${conn[0]}"></span>${esc(conn[1])}</p></section>
      <section class="card"><h3>${U.ic('nav')} Itinéraire</h3><label class="fl"><span>Application de navigation</span><select name="navApp"><option value="">Demander à chaque fois</option>${NAV_APPS.map(a => `<option value="${a.k}" ${prefs.navApp === a.k ? 'selected' : ''}>${a.label}</option>`).join('')}</select></label></section>
      <section class="card"><h3>Affichage</h3>
        <div class="seg" data-pref="theme">${[['light', 'Clair'], ['dark', 'Sombre'], ['auto', 'Auto']].map(([k, l]) => `<button type="button" data-v="${k}" class="${th === k ? 'on' : ''}">${l}</button>`).join('')}</div>
        <div class="seg" data-pref="big">${[['', 'Texte normal'], ['1', 'Texte agrandi']].map(([k, l]) => `<button type="button" data-v="${k}" class="${(prefs.big ? '1' : '') === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      </section>
      <section class="card" id="inst">${installHtml()}</section>
      <section class="card links">
        <button type="button" data-act="password">${U.ic('key')}<span>Changer mon mot de passe</span>${U.ic('chev-r')}</button>
        ${DEMO ? '' : `<a href="index.html">${U.ic('grid')}<span>Version ordinateur</span>${U.ic('chev-r')}</a>`}
        <button type="button" data-act="logout" class="danger">${U.ic('logout')}<span>Se déconnecter</span></button>
      </section>
      <p class="muted sm center">PlanTech mobile${Store.db.settings.company ? ' · ' + esc(Store.db.settings.company) : ''}</p>`;
  }
  function installHtml() {
    const standalone = (G.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone;
    if (DEMO) return `<h3>${U.ic('download')} Installer pour de vrai</h3><p class="muted sm">Ceci est une démonstration avec des données fictives. Avec le serveur du planning : ouvrez son adresse suivie de <b>/mobile</b>. Sur iPhone, dans Safari, touchez <b>Partager</b> puis <b>Sur l'écran d'accueil</b>. Sur Android, installez l'application (APK) depuis cet onglet.</p>`;
    if (IN_APK) {
      const A = G.PlanTechAndroid, v = A && A.version ? A.version() : '';
      return `<h3>Application</h3><p class="ok">${U.ic('check')} Application Android installée${v ? ' (version ' + esc(v) + ')' : ''}.</p>
        <p class="muted sm">Serveur : ${esc(location.host)}</p>
        ${A && A.changeServer ? `<button type="button" class="btn block" data-act="server">${U.ic('gear')} Changer l'adresse du serveur</button>` : ''}`;
    }
    if (standalone) return `<h3>Application</h3><p class="ok">${U.ic('check')} Application installée sur l'écran d'accueil.</p>`;
    let h = `<h3>${U.ic('download')} Installer l'application</h3>`;
    if (M.installEvt) h += `<button type="button" class="btn primary block" data-act="install">${U.ic('download')} Installer sur ce téléphone</button>`;
    if (ANDROID && M.apk) h += `<a class="btn block" href="PlanTech.apk" download>${U.ic('download')} Télécharger l'application Android (APK)</a><p class="muted sm">Ouvrez le fichier téléchargé. La première fois, Android demande d'autoriser l'installation depuis le navigateur : acceptez.</p>`;
    if (IOS) h += '<p class="muted sm">Sur iPhone, dans Safari : touchez <b>Partager</b> puis <b>Sur l\'écran d\'accueil</b>.</p>';
    else if (!M.installEvt) h += '<p class="muted sm">Dans le menu du navigateur (⋮), choisissez <b>Installer l\'application</b> ou <b>Ajouter à l\'écran d\'accueil</b>.</p>';
    return h;
  }
  function bindMore() {
    const sel = $('#view [name="navApp"]');
    if (sel) sel.addEventListener('change', () => { setPref('navApp', sel.value); UI.toast(sel.value ? 'Itinéraire : ' + sel.options[sel.selectedIndex].text : 'L\'application sera demandée à chaque fois', 'success'); });
    $$('#view .seg[data-pref]').forEach(seg => seg.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      const k = seg.dataset.pref; setPref(k, k === 'big' ? !!b.dataset.v : b.dataset.v);
      applyTheme(); render();
    }));
  }

  /* ================================================================ fiches détail */
  function openRef(ref) {
    const [k, id] = String(ref).split(':');
    if (k === 'i') itemSheet(id); else if (k === 'd') decoSheet(id);
  }
  const findItem = id => Store.db.interventions.find(x => x.id === id);
  const findDeco = id => Store.db.decos.find(x => x.id === id);
  const metaHtml = o => `${o.createdAt ? `Créé${o.createdBy ? ' par <b>' + esc(o.createdBy) + '</b>' : ''} ${U.timeAgo(o.createdAt)}` : ''}${o.updatedAt && o.updatedAt !== o.createdAt ? ` · modifié par <b>${esc(o.updatedBy || '?')}</b> ${U.timeAgo(o.updatedAt)}` : ''}`;
  const addrBlock = (o, ref) => {
    const addr = fullAddr(o); if (!addr) return '';
    return `<div class="dt-row"><div class="dt-ic">${U.ic('pin')}</div><div class="dt-v"><b>${esc(o.address || communeOf(o))}</b><small>${esc(o.address ? communeOf(o) : '')}</small></div></div>
      <div class="dt-btns"><button type="button" class="btn primary big" data-act="nav" data-ref="${ref}">${U.ic('nav')} Itinéraire</button><button type="button" class="btn big" data-act="copy" data-txt="${esc(addr)}">${U.ic('copy')} Copier</button></div>`;
  };

  function itemSheet(id) {
    if (!findItem(id)) return UI.toast('Rendez-vous introuvable (supprimé ?)', 'warn');
    const api = sheet({ cls: 'dt', title: 'Rendez-vous', body: '', foot: '<span></span>' });
    api.refresh = () => {
      const it = findItem(id);
      if (!it) { api.close(); return; }
      const ty = Store.type(it.type), fill = Store.itemFill(it), slots = Store.itemSlots(it), i = slots.indexOf(it.time);
      const end = Cal.endTime(slots, Math.max(0, i), it.span || 1), ro = !canEditRole();
      api.el.querySelector('.sh-tt h2').textContent = 'Rendez-vous';
      api.el.querySelector('.sh-body').innerHTML = `
        <div class="dt-hero" style="--bg:${fill.bg || 'var(--panel2)'};--ink:${fill.ink || 'var(--text)'}">
          <div class="it-tags"><span class="ty-b" style="--c:${ty.color}">${esc(ty.code)}</span><span class="ty-l">${esc(ty.label)}</span>${tagsHtml(it)}</div>
          <h3>${esc(it.name || it.address || '—')}</h3>
          <p>${U.ic('clock')} ${esc(U.dayLong(it.date))} ${U.dm(it.date)} · ${U.tl(it.time)} → ${U.tl(end)}</p>
          <p>${U.ic('users')} ${esc(techNames(it.techIds))}</p>
        </div>
        ${addrBlock(it, 'i:' + it.id)}
        ${it.phone ? `<div class="dt-row"><div class="dt-ic">${U.ic('phone')}</div><div class="dt-v"><b>${esc(it.phone)}</b><small>Téléphone du client</small></div></div>
          <div class="dt-btns"><a class="btn big call" href="tel:${esc(telNum(it.phone))}">${U.ic('phone')} Appeler</a><button type="button" class="btn big" data-act="sms" data-tel="${esc(telNum(it.phone))}">${U.ic('note')} SMS</button></div>` : ''}
        ${it.ref ? `<div class="dt-row"><div class="dt-ic">${U.ic('tag')}</div><div class="dt-v"><b>${esc(it.ref)}</b><small>N° de dossier / référence</small></div></div>` : ''}
        ${it.notes ? `<div class="dt-notes">${U.ic('note')}<p>${esc(it.notes).replace(/\n/g, '<br>')}</p></div>` : ''}
        ${ro ? '' : `<div class="dt-quick"><button type="button" class="qk ${it.status === 'realise' ? 'on done' : ''}" data-s="done"><i>${U.ic('check')}</i><span>${it.status === 'realise' ? 'Réalisé' : 'Marquer réalisé'}</span></button><button type="button" class="qk ${it.procable ? 'on pro' : ''}" data-s="pro"><i>${U.ic('check')}</i><span>Saisi dans Procable</span></button></div>`}
        <p class="dt-meta">${metaHtml(it)}</p>`;
      api.el.querySelector('.sh-foot').innerHTML = ro ? '<button type="button" class="btn block" data-close>Fermer</button>'
        : `<button type="button" class="btn ghost danger" data-s="del" aria-label="Supprimer">${U.ic('trash')}</button><button type="button" class="btn ghost" data-s="dup">${U.ic('copy')} Dupliquer</button><button type="button" class="btn primary" data-s="edit">${U.ic('edit')} Modifier</button>`;
      api.bindClose();
      const on = (s, fn) => { const b = api.el.querySelector(`[data-s="${s}"]`); if (b) b.onclick = fn; };
      on('done', async () => {
        const st = it.status === 'realise' ? (Store.db.settings.defaultStatus || 'planifie') : 'realise';
        if (await patchItem(id, { status: st }, `Statut « ${Store.status(st).label} » : ${desc(it)}`)) { vibrate(40); UI.toast(st === 'realise' ? 'Marqué réalisé' : 'Remis en planifié', 'success', { action: { label: 'Annuler', fn: Store.undo } }); }
      });
      on('pro', async () => {
        if (await patchItem(id, { procable: !it.procable }, `${it.procable ? 'Saisie Procable retirée' : 'Saisie dans Procable'} : ${desc(it)}`)) { vibrate(40); UI.toast(it.procable ? 'Saisie Procable retirée' : 'Saisi dans Procable', 'success'); }
      });
      on('edit', () => itemForm({ id }));
      on('dup', () => itemForm({ date: it.date, techIds: it.techIds.slice(), _copy: it }));
      on('del', () => deleteItem(id));
    };
    api.refresh();
  }

  function decoSheet(id) {
    if (!findDeco(id)) return UI.toast('Élément introuvable (supprimé ?)', 'warn');
    const api = sheet({ cls: 'dt', title: 'Déco / Reco / Autre', body: '', foot: '<span></span>' });
    api.refresh = () => {
      const d = findDeco(id);
      if (!d) { api.close(); return; }
      const t = Store.decoType(d.type), st = Store.status(d.status), ro = !canEditRole();
      api.el.querySelector('.sh-body').innerHTML = `
        <div class="dt-hero" style="--bg:${st.color || 'var(--panel2)'};--ink:${st.color ? U.ink(st.color) : 'var(--text)'}">
          <div class="it-tags"><span class="ty-b" style="--c:${t.color}">${esc(t.short || t.code)}</span><span class="ty-l">${esc(t.label)}</span>${d.status === 'realise' ? '<span class="tg done">Réalisé</span>' : ''}</div>
          <h3>${esc(d.address || d.name || '—')}</h3>
          ${d.address && d.name ? `<p>${U.ic('user')} ${esc(d.name)}</p>` : ''}
          <p>${U.ic('cal')} ${esc(U.dayLong(d.date))} ${U.dm(d.date)} · ${esc(Store.techName(d.techId))}</p>
        </div>
        ${addrBlock(d, 'd:' + d.id)}
        ${d.notes ? `<div class="dt-notes">${U.ic('note')}<p>${esc(d.notes).replace(/\n/g, '<br>')}</p></div>` : ''}
        ${ro ? '' : `<div class="dt-quick"><button type="button" class="qk ${d.status === 'realise' ? 'on done' : ''}" data-s="done"><i>${U.ic('check')}</i><span>${d.status === 'realise' ? 'Réalisé' : 'Marquer réalisé'}</span></button></div>`}
        <p class="dt-meta">${metaHtml(d)}</p>`;
      api.el.querySelector('.sh-foot').innerHTML = ro ? '<button type="button" class="btn block" data-close>Fermer</button>'
        : `<button type="button" class="btn ghost danger" data-s="del" aria-label="Supprimer">${U.ic('trash')}</button><span class="grow"></span><button type="button" class="btn primary" data-s="edit">${U.ic('edit')} Modifier</button>`;
      api.bindClose();
      const on = (s, fn) => { const b = api.el.querySelector(`[data-s="${s}"]`); if (b) b.onclick = fn; };
      on('done', async () => {
        if (!guardEdit()) return;
        const stc = d.status === 'realise' ? (Store.db.settings.defaultStatus || 'planifie') : 'realise';
        const next = Object.assign(U.clone(d), { status: stc });
        if (await Store.commit([{ op: 'put', col: 'decos', item: next }], { log: { kind: 'edit', text: `Statut « ${Store.status(stc).label} » : ${t.label} ${d.name || d.address}`, ref: { col: 'decos', id, date: d.date } } })) { vibrate(40); UI.toast(stc === 'realise' ? 'Marqué réalisé' : 'Remis en planifié', 'success'); }
      });
      on('edit', () => decoForm({ id }));
      on('del', () => deleteDeco(id));
    };
    api.refresh();
  }

  /* ================================================================ modifications */
  function guardEdit() {
    if (!canEditRole()) { UI.toast('Compte en lecture seule : consultation uniquement', 'warn'); return false; }
    if (!isLive()) { UI.toast('Pas de connexion au serveur : modification impossible pour l\'instant', 'warn'); return false; }
    return true;
  }
  async function patchItem(id, patch, text) {
    if (!guardEdit()) return false;
    const it = findItem(id); if (!it) return false;
    const next = Object.assign(U.clone(it), patch);
    return Store.commit([{ op: 'put', col: 'interventions', item: next }], { log: { kind: 'edit', text, ref: { col: 'interventions', id, date: next.date } } });
  }
  async function deleteItem(id) {
    if (!guardEdit()) return;
    const it = findItem(id); if (!it) return;
    if (!(await confirmBox(`Supprimer le rendez-vous <b>${esc(desc(it))}</b> ?<br><small>${esc(techNames(it.techIds))} · ${esc(U.fmtLong(it.date))} à ${U.tl(it.time)}</small>`, { danger: true, ok: 'Supprimer', title: 'Supprimer' }))) return;
    const ok = await Store.commit([{ op: 'del', col: 'interventions', id }], { log: { kind: 'delete', text: `Suppression : ${desc(it)} — ${techNames(it.techIds)}, ${whenLabel(it.date, it.time)}`, ref: { col: 'interventions', id, date: it.date } } });
    if (ok) UI.toast('Rendez-vous supprimé', 'info', { action: { label: 'Annuler', fn: Store.undo } });
  }
  async function deleteDeco(id) {
    if (!guardEdit()) return;
    const d = findDeco(id); if (!d) return;
    const t = Store.decoType(d.type);
    if (!(await confirmBox(`Supprimer <b>${esc(d.name || d.address)}</b> (${esc(t.label)}) ?`, { danger: true, ok: 'Supprimer', title: 'Supprimer' }))) return;
    const ok = await Store.commit([{ op: 'del', col: 'decos', id }], { log: { kind: 'delete', text: `Suppression ${t.label} : ${d.name || d.address} — ${Store.techName(d.techId)}, ${whenLabel(d.date)}` } });
    if (ok) UI.toast('Élément supprimé', 'info', { action: { label: 'Annuler', fn: Store.undo } });
  }
  function flash(id) {
    setTimeout(() => {
      const el = document.querySelector(`#view [data-open$=":${id}"]`); if (!el) return;
      el.classList.add('flash'); el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      setTimeout(() => el.classList.remove('flash'), 1800);
    }, 60);
  }

  /* ---------------------------------------------------------------- champ Commune (menu + « Autre village ») */
  function communeField(value) {
    const m = Store.mainCommune(value), other = !!value && !m;
    const others = (Store.db.settings.communes || []).filter(c => !Store.mainCommune(c));
    return `<label class="fl"><span>Commune</span><select name="communeSel">${!value ? '<option value="" selected>—</option>' : ''}${Store.mainCommunes().map(c => `<option value="${esc(c.name)}" ${m && m.name === c.name ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}<option value="${OTHER}" ${other ? 'selected' : ''}>Autre village…</option></select></label>
      <label class="fl commune-other" ${other ? '' : 'hidden'}><span>Nom du village</span><input name="commune" list="m-communes" value="${esc(other ? value : '')}" maxlength="60" autocapitalize="words"></label>
      <datalist id="m-communes">${others.map(c => `<option value="${esc(c)}">`).join('')}</datalist>`;
  }
  const readCommune = f => { const v = f.elements.communeSel.value; return v === OTHER ? String(f.elements.commune.value || '').trim() : v; };
  const bindCommune = (el, f) => {
    const sel = f.elements.communeSel, box = el.querySelector('.commune-other');
    sel.addEventListener('change', () => { box.hidden = sel.value !== OTHER; if (!box.hidden) f.elements.commune.focus(); });
  };

  /* ---------------------------------------------------------------- fiche rendez-vous (création / modification) */
  function itemForm(opts) {
    opts = opts || {};
    if (!guardEdit()) return;
    const s = Store.db.settings;
    const editing = opts.id ? findItem(opts.id) : null;
    const it = editing ? U.clone(editing) : {
      id: U.uid('i'), techIds: (opts.techIds || [opts.techId || M.techId]).filter(Boolean), date: opts.date || M.date, time: opts.time || '', span: 1,
      v: '', name: '', address: '', commune: (Store.mainCommunes()[0] || {}).name || '', type: (s.types[0] || {}).code,
      status: s.defaultStatus || 'planifie', urgent: false, procable: false, phone: '', ref: '', notes: ''
    };
    if (!editing && opts._copy) ['v', 'name', 'address', 'commune', 'type', 'span', 'phone', 'ref', 'notes', 'urgent'].forEach(k => { it[k] = opts._copy[k]; });
    it.commune = communeOf(it);
    const techs = Store.activeTechs().concat(Store.techs().filter(t => t.active === false && it.techIds.includes(t.id)));
    const extra = editing ? [editing.time] : [];
    const body = `<form class="mf" autocomplete="off" novalidate>
      <div class="fl"><span>Technicien(s) <small>— touchez-en plusieurs pour un duo</small></span><div class="chips">${techs.map(t => `<button type="button" class="chip ${it.techIds.includes(t.id) ? 'on' : ''}" data-tid="${t.id}" style="--c:${t.color}">${avatar(t, 'xs')}${esc(t.name)}</button>`).join('')}</div></div>
      <div class="fl-row"><label class="fl"><span>Date</span><input type="date" name="date" value="${it.date}" required></label><button type="button" class="btn nextfree" data-f="next">${U.ic('sparkle')} Prochain libre</button></div>
      <div class="fl"><span>Créneau</span><div class="slot-grid"></div></div>
      <div class="fl"><span>Durée</span><div class="stepper"><button type="button" data-f="span-" aria-label="Raccourcir">−</button><output class="span-o"></output><button type="button" data-f="span+" aria-label="Allonger">+</button></div></div>
      <label class="fl"><span>Nom du client / site</span><input name="name" class="up" value="${esc(it.name)}" maxlength="60" autocapitalize="characters" placeholder="ex. MULLER"></label>
      <label class="fl"><span>Adresse (n° et rue)</span><input name="address" class="up" value="${esc(it.address)}" maxlength="90" autocapitalize="characters" placeholder="ex. 12 RUE DES VOSGES"></label>
      ${communeField(it.commune)}
      <div class="fl"><span>Type d'intervention</span><div class="chips ty">${s.types.map(t => tyChip(t, it.type === t.code)).join('')}${Store.typeNewBtn('chip ty')}</div>${Store.typeAdderHtml()}</div>
      <label class="fl"><span>Téléphone du client</span><input name="phone" type="tel" inputmode="tel" value="${esc(it.phone || '')}" maxlength="30" placeholder="06 …"></label>
      <label class="fl"><span>N° de dossier / référence</span><input name="ref" value="${esc(it.ref || '')}" maxlength="40"></label>
      <label class="fl"><span>Notes</span><textarea name="notes" rows="3" maxlength="1500" placeholder="Accès, code portail, matériel…">${esc(it.notes || '')}</textarea></label>
      <div class="fl"><span>Statut</span><div class="seg st">${s.statuses.map(x => `<button type="button" data-st="${esc(x.code)}" class="${it.status === x.code ? 'on' : ''}" style="--c:${x.color || 'var(--card)'}">${esc(x.label)}</button>`).join('')}</div></div>
      <div class="flags"><button type="button" class="flag urg ${it.urgent ? 'on' : ''}" data-f="urg">${U.ic('alert')}<span>Urgente</span></button><button type="button" class="flag pro ${it.procable ? 'on' : ''}" data-f="pro">${U.ic('check')}<span>Saisie dans Procable</span></button></div>
      <div class="conflicts"></div>
    </form>`;
    sheet({
      full: true, cls: 'form', title: editing ? 'Modifier le rendez-vous' : opts._copy ? 'Dupliquer le rendez-vous' : 'Nouveau rendez-vous', sub: editing ? esc(desc(editing)) : '',
      body, foot: `<button type="button" class="btn ghost" data-close>Annuler</button><button type="button" class="btn primary" data-save>${U.ic('check')} ${editing ? 'Enregistrer' : 'Créer'}</button>`,
      onMount(el, api) {
        const f = el.querySelector('form'), F = n => f.elements[n];
        const grid = () => dayGrid(it.date, it.techIds, editing && editing.id, extra);
        const refresh = () => {
          const c = conflicts(it, editing && editing.id);
          el.querySelector('.conflicts').innerHTML = c.map(x => `<div class="cf ${x.lvl}">${U.ic('alert')}<span>${esc(x.txt)}</span></div>`).join('');
        };
        const drawSpan = () => {
          const { slots } = grid();
          const i0 = Math.max(0, slots.indexOf(it.time)), max = Math.max(1, slots.length - i0);
          it.span = U.clamp(it.span || 1, 1, max);
          el.querySelector('.span-o').innerHTML = slots.length && it.time ? `<b>${it.span} créneau${it.span > 1 ? 'x' : ''}</b><small>${U.tl(it.time)} → ${U.tl(Cal.endTime(slots, i0, it.span))}</small>` : '—';
          $$('.sl', el).forEach(b => { const k = slots.indexOf(b.dataset.t); b.classList.toggle('on', b.dataset.t === it.time); b.classList.toggle('in', k > i0 && k < i0 + it.span); });
        };
        const drawSlots = () => {
          it.date = F('date').value || it.date;
          const { cells } = grid();
          const box = el.querySelector('.slot-grid');
          if (!cells.length) { box.innerHTML = '<p class="muted sm">Aucun créneau ce jour-là (jour non travaillé).</p>'; it.time = ''; drawSpan(); refresh(); return; }
          if (!it.time || !cells.some(c => c.t === it.time)) {
            const now = it.date === U.today() ? U.nowMin() : -1;
            const free = cells.find(c => !c.items.length && !c.block && U.tmin(c.t) > now);
            it.time = (free || cells[0]).t;
          }
          box.innerHTML = cells.map(c => {
            const st = c.block ? 'blk' : c.items.length ? 'busy' : 'free';
            const lab = c.block ? c.block.reason : c.items.length ? (c.items[0].name || c.items[0].address || 'Occupé') : 'Libre';
            return `<button type="button" class="sl ${st} ${c.special ? 'xs' : ''}" data-t="${c.t}"><b>${U.tl(c.t)}${c.special ? ' ★' : ''}</b><small>${esc(lab)}</small></button>`;
          }).join('');
          drawSpan(); refresh();
        };
        F('date').addEventListener('change', () => { drawSlots(); });
        el.querySelector('.slot-grid').addEventListener('click', e => { const b = e.target.closest('.sl'); if (!b) return; it.time = b.dataset.t; drawSpan(); refresh(); });
        el.querySelector('[data-f="span-"]').addEventListener('click', () => { it.span--; drawSpan(); refresh(); });
        el.querySelector('[data-f="span+"]').addEventListener('click', () => { it.span++; drawSpan(); refresh(); });
        el.querySelector('[data-f="next"]').addEventListener('click', () => {
          const r = nextFree(it.techIds, it.span || 1, F('date').value, editing && editing.id);
          if (!r) return UI.toast('Aucun créneau libre dans les 4 prochains mois', 'warn');
          F('date').value = r.date; it.date = r.date; it.time = r.time; drawSlots();
          UI.toast(`Prochain créneau libre : ${dayTitle(r.date)} à ${U.tl(r.time)}`, 'success');
          el.querySelector('.slot-grid').scrollIntoView({ block: 'center', behavior: 'smooth' });
        });
        $$('[data-tid]', el).forEach(b => b.addEventListener('click', () => {
          const id = b.dataset.tid, i = it.techIds.indexOf(id);
          if (i >= 0) { if (it.techIds.length === 1) return UI.toast('Il faut au moins un technicien', 'warn'); it.techIds.splice(i, 1); } else it.techIds.push(id);
          b.classList.toggle('on', it.techIds.includes(id)); drawSlots();
        }));
        const tp = el.querySelector('.chips.ty');
        const pickType = code => { it.type = code; $$('[data-ty]', tp).forEach(x => x.classList.toggle('on', x.dataset.ty === code)); };
        tp.addEventListener('click', e => { const b = e.target.closest('[data-ty]'); if (b) pickType(b.dataset.ty); });
        Store.bindTypeAdder(el, t => { tp.querySelector('[data-ty-new]').insertAdjacentHTML('beforebegin', tyChip(t, false)); pickType(t.code); }, UI.toast);
        $$('[data-st]', el).forEach(b => b.addEventListener('click', () => { it.status = b.dataset.st; $$('[data-st]', el).forEach(x => x.classList.toggle('on', x === b)); }));
        const urg = el.querySelector('[data-f="urg"]'), pro = el.querySelector('[data-f="pro"]');
        urg.addEventListener('click', () => { it.urgent = !it.urgent; urg.classList.toggle('on', it.urgent); });
        pro.addEventListener('click', () => { it.procable = !it.procable; pro.classList.toggle('on', it.procable); });
        bindCommune(el, f);
        drawSlots();
        const save = async () => {
          if (!guardEdit()) return;
          ['name', 'address', 'phone', 'ref', 'notes'].forEach(k => { it[k] = String(F(k).value || '').trim(); });
          it.name = it.name.toUpperCase(); it.address = it.address.toUpperCase();
          it.commune = readCommune(f); it.v = vFor(it.commune, it.v);
          if (F('communeSel').value === OTHER && !it.commune) { UI.toast('Écrivez le nom du village', 'warn'); F('commune').focus(); return; }
          if (!it.name && !it.address) { UI.toast('Indiquez au moins un nom ou une adresse', 'warn'); F('name').focus(); return; }
          if (!it.techIds.length) return UI.toast('Choisissez un technicien', 'warn');
          if (!it.date || !it.time) return UI.toast('Choisissez une date et un créneau', 'warn');
          const hol = H.get(it.date);
          if (hol && !(await confirmBox(`Le ${esc(U.fmtLong(it.date))} est un jour férié (${esc(hol.name)}) : la journée est bloquée.<br>Planifier quand même ?`, { ok: 'Planifier quand même' }))) return;
          const cf = conflicts(it, editing && editing.id).filter(x => !x.hol);
          if (cf.length && !(await confirmBox(`<ul class="cf-list">${cf.map(x => `<li>${esc(x.txt)}</li>`).join('')}</ul>Enregistrer quand même ?`, { ok: 'Enregistrer quand même', title: 'Attention' }))) return;
          const before = editing ? `${techNames(editing.techIds)} ${whenLabel(editing.date, editing.time)}` : '';
          const ok = await Store.commit([{ op: 'put', col: 'interventions', item: U.clone(it) }], {
            log: { kind: editing ? 'edit' : 'create', text: editing ? `Modification : ${desc(it)} (${before} → ${techNames(it.techIds)} ${whenLabel(it.date, it.time)})${it.procable && !editing.procable ? ' · saisie dans Procable' : ''}` : `Création : ${desc(it)} — ${techNames(it.techIds)}, ${whenLabel(it.date, it.time)}${it.urgent ? ' · URGENTE' : ''}${it.procable ? ' · saisie dans Procable' : ''}`, ref: { col: 'interventions', id: it.id, date: it.date } }
          });
          if (!ok) return;
          api.close();
          M.date = it.date; if (!it.techIds.includes(M.techId)) M.techId = it.techIds[0];
          if (M.tab !== 'semaine') M.tab = 'jour';
          render(); flash(it.id); vibrate(40);
          UI.toast(editing ? 'Rendez-vous mis à jour' : 'Rendez-vous créé', 'success', { action: { label: 'Annuler', fn: Store.undo } });
        };
        el.querySelector('[data-save]').addEventListener('click', save);
        f.addEventListener('submit', e => { e.preventDefault(); save(); });
      }
    });
  }

  /* ---------------------------------------------------------------- fiche Déco / Reco / Autre */
  function decoForm(opts) {
    opts = opts || {};
    if (!guardEdit()) return;
    const s = Store.db.settings;
    const editing = opts.id ? findDeco(opts.id) : null;
    const d = editing ? U.clone(editing) : { id: U.uid('d'), techId: opts.techId || M.techId, date: opts.date || M.date, v: '', name: '', address: '', commune: (Store.mainCommunes()[0] || {}).name || '', type: (s.decoTypes[0] || {}).code, status: s.defaultStatus || 'planifie', notes: '' };
    d.commune = communeOf(d);
    const body = `<form class="mf" autocomplete="off" novalidate>
      <div class="fl"><span>Technicien</span><div class="chips">${Store.activeTechs().map(t => `<button type="button" class="chip ${t.id === d.techId ? 'on' : ''}" data-tid="${t.id}" style="--c:${t.color}">${avatar(t, 'xs')}${esc(t.name)}</button>`).join('')}</div></div>
      <label class="fl"><span>Date</span><input type="date" name="date" value="${d.date}"></label>
      <div class="fl"><span>Type</span><div class="chips ty">${s.decoTypes.map(t => `<button type="button" class="chip ty ${d.type === t.code ? 'on' : ''}" data-ty="${esc(t.code)}" style="--c:${t.color}"><b>${esc(t.short || t.code)}</b><small>${esc(t.label)}</small></button>`).join('')}</div></div>
      <label class="fl"><span>Adresse</span><input name="address" class="up" value="${esc(d.address)}" maxlength="90" autocapitalize="characters"></label>
      ${communeField(d.commune)}
      <label class="fl"><span>Nom</span><input name="name" class="up" value="${esc(d.name)}" maxlength="60" autocapitalize="characters"></label>
      <div class="fl"><span>Statut</span><div class="seg st">${s.statuses.map(x => `<button type="button" data-st="${esc(x.code)}" class="${d.status === x.code ? 'on' : ''}" style="--c:${x.color || 'var(--card)'}">${esc(x.label)}</button>`).join('')}</div></div>
      <label class="fl"><span>Notes</span><textarea name="notes" rows="2" maxlength="800">${esc(d.notes || '')}</textarea></label>
    </form>`;
    sheet({
      full: true, cls: 'form', title: editing ? 'Modifier la déco / reco' : 'Ajouter une déco / reco', sub: 'Hors créneau horaire',
      body, foot: `<button type="button" class="btn ghost" data-close>Annuler</button><button type="button" class="btn primary" data-save>${U.ic('check')} ${editing ? 'Enregistrer' : 'Ajouter'}</button>`,
      onMount(el, api) {
        const f = el.querySelector('form'), F = n => f.elements[n];
        $$('[data-tid]', el).forEach(b => b.addEventListener('click', () => { d.techId = b.dataset.tid; $$('[data-tid]', el).forEach(x => x.classList.toggle('on', x === b)); }));
        $$('[data-ty]', el).forEach(b => b.addEventListener('click', () => { d.type = b.dataset.ty; $$('[data-ty]', el).forEach(x => x.classList.toggle('on', x === b)); }));
        $$('[data-st]', el).forEach(b => b.addEventListener('click', () => { d.status = b.dataset.st; $$('[data-st]', el).forEach(x => x.classList.toggle('on', x === b)); }));
        bindCommune(el, f);
        const save = async () => {
          if (!guardEdit()) return;
          d.date = F('date').value || d.date;
          ['name', 'address', 'notes'].forEach(k => { d[k] = String(F(k).value || '').trim(); });
          d.name = d.name.toUpperCase(); d.address = d.address.toUpperCase();
          d.commune = readCommune(f); d.v = vFor(d.commune, d.v);
          if (F('communeSel').value === OTHER && !d.commune) { F('commune').focus(); return UI.toast('Écrivez le nom du village', 'warn'); }
          if (!d.name && !d.address) return UI.toast('Indiquez un nom ou une adresse', 'warn');
          if (!editing) d.order = Store.decosOn(d.date, d.techId).length + 1;
          const t = Store.decoType(d.type);
          const ok = await Store.commit([{ op: 'put', col: 'decos', item: U.clone(d) }], { log: { kind: editing ? 'edit' : 'create', text: `${editing ? 'Modification' : 'Ajout'} ${t.label} : ${d.name || d.address} — ${Store.techName(d.techId)}, ${whenLabel(d.date)}`, ref: { col: 'decos', id: d.id, date: d.date } } });
          if (!ok) return;
          api.close();
          M.date = d.date; M.techId = d.techId; M.tab = 'jour';
          render(); flash(d.id); vibrate(40);
          UI.toast(editing ? 'Élément mis à jour' : 'Élément ajouté', 'success', { action: { label: 'Annuler', fn: Store.undo } });
        };
        el.querySelector('[data-save]').addEventListener('click', save);
        f.addEventListener('submit', e => { e.preventDefault(); save(); });
      }
    });
  }

  /* ---------------------------------------------------------------- choix du technicien affiché */
  function pickTech() {
    const me = Store.findUserTech();
    const techs = Store.activeTechs();
    sheet({
      title: 'Planning de…', cls: 'picker',
      body: `<div class="as-list">${techs.map(t => { const n = Store.itemsOn(M.date, t.id).length; return `<button type="button" class="as-it tech ${t.id === M.techId ? 'on' : ''}" data-tid="${t.id}">${avatar(t)}<span><b>${esc(t.name)}${me && me.id === t.id ? ' <i>· moi</i>' : ''}</b><small>${esc([t.team, t.external ? 'Prestataire' : ''].filter(Boolean).join(' · '))}</small></span><em>${n} RDV</em></button>`; }).join('')}</div><p class="muted sm pad-x">Nombre de rendez-vous le ${esc(dayTitle(M.date).toLowerCase())}.</p>`,
      onMount(el, api) {
        $$('[data-tid]', el).forEach(b => b.addEventListener('click', () => { M.techId = b.dataset.tid; api.close(); render(); }));
      }
    });
  }

  /* ---------------------------------------------------------------- mot de passe */
  function passwordSheet(forced) {
    const askOld = !(forced && M.lastPw);
    sheet({
      title: forced ? 'Choisissez votre mot de passe' : 'Changer mon mot de passe', locked: !!forced,
      sub: forced ? 'Première connexion : le mot de passe de départ doit être remplacé.' : '',
      body: `<form class="mf" autocomplete="off">
        ${askOld ? '<label class="fl"><span>Mot de passe actuel</span><input name="old" type="password" autocomplete="current-password" required></label>' : ''}
        <label class="fl"><span>Nouveau mot de passe <small>(8 caractères minimum)</small></span><input name="nw" type="password" autocomplete="new-password" required minlength="8"></label>
        <label class="fl"><span>Confirmer</span><input name="nw2" type="password" autocomplete="new-password" required></label>
        <p class="lg-err" hidden></p></form>`,
      foot: `${forced ? '' : '<button type="button" class="btn ghost" data-close>Annuler</button>'}<button type="button" class="btn primary" data-save>${U.ic('check')} Enregistrer</button>`,
      onMount(el, api) {
        const f = el.querySelector('form'), err = el.querySelector('.lg-err');
        const save = async () => {
          const old = askOld ? f.elements.old.value : M.lastPw, nw = f.elements.nw.value, nw2 = f.elements.nw2.value;
          err.hidden = true;
          if (nw.length < 8) { err.textContent = 'Le mot de passe doit contenir au moins 8 caractères.'; err.hidden = false; return; }
          if (nw !== nw2) { err.textContent = 'Les deux mots de passe ne sont pas identiques.'; err.hidden = false; return; }
          try { await Store.changePassword(old, nw); M.lastPw = ''; api.close(); UI.toast('Mot de passe modifié', 'success'); render(); }
          catch (e) { err.textContent = e.message || 'Erreur'; err.hidden = false; }
        };
        el.querySelector('[data-save]').addEventListener('click', save);
        f.addEventListener('submit', e => { e.preventDefault(); save(); });
      }
    });
  }

  /* ================================================================ interactions */
  function shift(dir) {
    if (M.tab === 'jour') M.date = stepDay(M.date, dir);
    else if (M.tab === 'semaine') M.date = U.addDays(M.date, 7 * dir);
    else return;
    const v = $('#view');
    v.classList.remove('sl-l', 'sl-r'); void v.offsetWidth; v.classList.add(dir > 0 ? 'sl-l' : 'sl-r');
    render();
  }
  async function refreshNow() {
    if (Store.mode !== 'server') { render(); return UI.toast('À jour', 'success'); }
    const b = document.querySelector('[data-act="refresh"]'); if (b) b.classList.add('spin');
    if (M.offline) { await tryReconnect(); if (M.offline) UI.toast('Toujours hors connexion', 'warn'); }
    else { await Store.resync(); if (Store.es && Store.es.readyState === 2) Store.connect(); UI.toast('Planning à jour', 'success'); }
    const b2 = document.querySelector('[data-act="refresh"]'); if (b2) b2.classList.remove('spin');
  }
  function fabMenu() {
    if (!guardEdit()) return;
    actionSheet('Ajouter', [
      { label: 'Nouveau rendez-vous', sub: `${Store.techName(M.techId)} · ${dayTitle(M.date)}`, icon: 'plus', fn: () => itemForm({}) },
      { label: 'Déco / Reco / Autre', sub: 'Hors créneau horaire', icon: 'refresh', fn: () => decoForm({}) }
    ]);
  }

  document.addEventListener('click', e => {
    const t = e.target;
    const tab = t.closest('[data-tab]');
    if (tab) { if (M.tab !== tab.dataset.tab) { M.tab = tab.dataset.tab; $('#view').scrollTop = 0; render(); if (M.tab === 'chercher') setTimeout(() => { const q = $('#m-q'); if (q) q.focus(); }, 80); } return; }
    const act = t.closest('[data-act]');
    if (act) {
      const a = act.dataset.act;
      if (a === 'nav') { e.stopPropagation(); const [k, id] = act.dataset.ref.split(':'); const o = k === 'i' ? findItem(id) : findDeco(id); if (o) navigate(o); return; }
      if (a === 'copy') return copyText(act.dataset.txt);
      if (a === 'sms') return smsSheet(act.dataset.tel);
      if (a === 'day-prev') return shift(-1);
      if (a === 'day-next') return shift(1);
      if (a === 'week-prev') return shift(-1);
      if (a === 'week-next') return shift(1);
      if (a === 'today') { M.date = U.today(); return render(); }
      if (a === 'tour') return tour();
      if (a === 'pick-tech') return pickTech();
      if (a === 'refresh') return refreshNow();
      if (a === 'new-at') return itemForm({ time: act.dataset.time });
      if (a === 'new-deco') return decoForm({});
      if (a === 'fab') return fabMenu();
      if (a === 'password') return passwordSheet(false);
      if (a === 'logout') return confirmBox('Se déconnecter de PlanTech sur ce téléphone ?', { ok: 'Se déconnecter', title: 'Déconnexion' }).then(ok => { if (ok) logout(); });
      if (a === 'server' && G.PlanTechAndroid) return confirmBox('Changer l\'adresse du serveur du planning ?<br><span class="muted sm">À faire seulement si le serveur a changé d\'adresse.</span>', { ok: 'Changer', title: 'Serveur' }).then(ok => { if (ok) G.PlanTechAndroid.changeServer(); });
      if (a === 'install' && M.installEvt) { M.installEvt.prompt(); M.installEvt.userChoice.finally(() => { M.installEvt = null; render(); }); return; }
      return;
    }
    if (t.closest('a[href^="tel:"]')) { e.stopPropagation(); return; }
    const day = t.closest('[data-day]');
    if (day) { M.date = day.dataset.day; if (day.dataset.go) M.tab = day.dataset.go; $('#view').scrollTop = 0; return render(); }
    const op = t.closest('[data-open]');
    if (op) return openRef(op.dataset.open);
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const r = e.target.closest && e.target.closest('.free-row[data-act]');
    if (r) { e.preventDefault(); itemForm({ time: r.dataset.time }); }
  });

  // glisser à gauche / à droite : jour (ou semaine) suivant / précédent
  (function swipe() {
    let sx = 0, sy = 0, st = 0, ok = false;
    const v = () => $('#view');
    document.addEventListener('touchstart', e => {
      ok = !!(e.target.closest && e.target.closest('#view')) && !e.target.closest('.w-strip,input,textarea,select,.slot-grid') && (M.tab === 'jour' || M.tab === 'semaine');
      if (!ok) return; const p = e.touches[0]; sx = p.clientX; sy = p.clientY; st = Date.now();
    }, { passive: true });
    document.addEventListener('touchend', e => {
      if (!ok || stack.length || !v()) return;
      const p = e.changedTouches[0], dx = p.clientX - sx, dy = p.clientY - sy;
      if (Date.now() - st > 700 || Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.6) return;
      shift(dx < 0 ? 1 : -1);
    }, { passive: true });
  })();

  /* ================================================================ alertes : mon planning a changé (autre poste) */
  let mine = null;
  function mySnapshot() {
    const me = Store.findUserTech(); if (!me || !Store.db) return null;
    const from = U.today(), to = U.addDays(from, 7), m = new Map();
    Store.db.interventions.forEach(i => { if (i.techIds.includes(me.id) && i.date >= from && i.date <= to) m.set(i.id, { u: i.updatedAt || i.createdAt || '', it: i }); });
    return m;
  }
  function watchMine(reason) {
    const now = mySnapshot();
    if (reason === 'remote' && mine && now) {
      const added = [], changed = [], removed = [];
      now.forEach((v, id) => { const o = mine.get(id); if (!o) added.push(v.it); else if (o.u !== v.u) changed.push(v.it); });
      mine.forEach((v, id) => { if (!now.has(id)) removed.push(v.it); });
      const lbl = it => `${it.name || it.address || it.type} · ${whenLabel(it.date, it.time)}`;
      if (added.length) UI.toast(`<b>Nouveau rendez-vous</b> : ${esc(lbl(added[0]))}${added.length > 1 ? ` (+${added.length - 1})` : ''}`, 'info', { html: true, ms: 6000, action: { label: 'Voir', fn: () => { M.tab = 'jour'; M.techId = Store.findUserTech().id; M.date = added[0].date; render(); itemSheet(added[0].id); } } });
      else if (removed.length) UI.toast(`<b>Rendez-vous retiré</b> : ${esc(lbl(removed[0]))}`, 'warn', { html: true, ms: 6000 });
      else if (changed.length) UI.toast(`<b>Rendez-vous modifié</b> : ${esc(lbl(changed[0]))}`, 'info', { html: true, ms: 5000, action: { label: 'Voir', fn: () => { M.tab = 'jour'; M.techId = Store.findUserTech().id; M.date = changed[0].date; render(); itemSheet(changed[0].id); } } });
      if (added.length || removed.length || changed.length) vibrate([120, 60, 120]);
    }
    mine = now;
  }

  /* ================================================================ hors connexion : dernières données connues */
  const saveCache = U.debounce(() => {
    if (Store.mode !== 'server' || !Store.db || !Store.user || M.offline) return;
    const from = U.addDays(U.today(), -14), to = U.addDays(U.today(), 120);
    const w = a => (a || []).filter(x => x.date >= from && x.date <= to);
    const db = { settings: Store.db.settings, technicians: Store.db.technicians, interventions: w(Store.db.interventions), decos: w(Store.db.decos), blocks: w(Store.db.blocks), extraSlots: Store.db.extraSlots || [], memos: [], users: [], log: [] };
    try { localStorage.setItem(LS_CACHE, JSON.stringify({ v: 1, at: new Date().toISOString(), tok: Store.token, user: Store.user, db })); } catch (e) { /* stockage plein : pas de copie */ }
  }, 1500);
  function loadCache() {
    let c = null, s = null;
    try { c = JSON.parse(localStorage.getItem(LS_CACHE) || 'null'); } catch (e) { c = null; }
    try { s = JSON.parse(localStorage.getItem(LS_SESSION) || sessionStorage.getItem(LS_SESSION) || 'null'); } catch (e) { s = null; }
    if (!c || !c.db || !c.user || !s || !s.token || c.tok !== s.token) return false;
    Store.mode = 'server'; Store.token = s.token; Store.user = c.user;
    Store.db = Store.migrate(c.db); H.configure(Store.db.settings);
    M.offline = true; M.cachedAt = c.at;
    return true;
  }
  let reconnecting = null;  // une seule tentative à la fois (évent « online » + minuteur en même temps)
  function tryReconnect() {
    if (!reconnecting) reconnecting = doReconnect().finally(() => { reconnecting = null; });
    return reconnecting;
  }
  async function doReconnect() {
    try { await Store.api('GET', 'ping'); } catch (e) { return false; }
    if (!M.offline) return true;
    try {
      Store.user = await Store.api('GET', 'me');
      await Store.fetchState();
      M.offline = false; M.cachedAt = null;
      Store.connect(); Store.emit('resync');
      UI.toast('Connexion rétablie : planning à jour', 'success');
      if (M.retryT) { clearInterval(M.retryT); M.retryT = null; }
      checkApk();
      return true;
    } catch (e) {
      if (e.status === 401) { if (M.retryT) clearInterval(M.retryT); G.App.sessionExpired(); }
      return false;
    }
  }
  const startRetry = () => { if (M.retryT) clearInterval(M.retryT); M.retryT = setInterval(() => { if (M.offline) tryReconnect(); else { clearInterval(M.retryT); M.retryT = null; } }, 10000); };
  window.addEventListener('online', () => { if (M.offline) tryReconnect(); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !Store.user) return;
    if (M.offline) { tryReconnect(); return; }
    if (Store.mode === 'server') { Store.resync(); if (!Store.es || Store.es.readyState === 2) Store.connect(); }
    render();
  });

  /* ================================================================ démarrage, connexion, déconnexion */
  function applyTheme() {
    const th = prefs.theme || 'light';
    const dark = th === 'dark' || (th === 'auto' && G.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
    document.body.classList.toggle('theme-dark', dark);
    document.body.classList.toggle('theme-light', !dark);
    document.body.classList.toggle('big', !!prefs.big);
    const mt = document.querySelector('meta[name="theme-color"]'); if (mt) mt.setAttribute('content', dark ? '#070b18' : '#0f172a');
  }
  const hideBoot = () => { const b = $('#boot'); if (b) { b.classList.add('out'); setTimeout(() => b.remove(), 400); } };
  const checkApk = () => { if (Store.mode !== 'server' || M.apk !== null) return; fetch('PlanTech.apk', { method: 'HEAD', cache: 'no-store' }).then(r => { M.apk = r.ok; if (M.tab === 'plus') render(); }).catch(() => { /* */ }); };

  function start() {
    $('#login').hidden = true; $('#app').hidden = false;
    const techs = Store.activeTechs(), me = Store.findUserTech();
    if (!M.techId || !techs.some(t => t.id === M.techId)) M.techId = me && techs.some(t => t.id === me.id) ? me.id : ((techs[0] || {}).id || null);
    mine = mySnapshot();
    render();
    if (Store.mode === 'server' && !M.offline) { saveCache(); checkApk(); }
    if (Store.user.mustChange && !M.offline && !DEMO) setTimeout(() => passwordSheet(true), 300);
  }

  async function showLogin(msg) {
    closeAll();
    $('#app').hidden = true;
    const L = $('#login'); L.hidden = false;
    let profiles = [];
    try { profiles = await Store.profiles(); } catch (e) { profiles = []; }
    const co = (Store.db && Store.db.settings && Store.db.settings.company) || (G.PLAN_SEED.settings.company) || '';
    L.innerHTML = `<div class="lg-card">
      <div class="lg-logo"><img src="assets/icon.svg" alt=""><div><b>PlanTech</b><small>Planning terrain${co ? ' · ' + esc(co) : ''}</small></div></div>
      ${msg ? `<p class="lg-msg">${esc(msg)}</p>` : ''}
      ${DEMO ? '<p class="lg-msg">Démonstration avec des rendez-vous fictifs. Touchez <b>Antonin</b> (planificateur, peut prendre des RDV) ou <b>José</b> (prestataire, consultation seule). Mot de passe : <b>planning</b>.</p>' : ''}
      ${profiles.length ? `<div class="lg-prof">${profiles.map(p => `<button type="button" data-u="${esc(p.username)}"><span class="av" style="--c:${p.color || '#6366f1'}">${esc(U.initials(p.name))}</span><small>${esc(p.name)}</small></button>`).join('')}</div>` : ''}
      <form class="mf" autocomplete="on">
        <label class="fl"><span>Identifiant</span><input name="u" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" required></label>
        <label class="fl"><span>Mot de passe</span><input name="p" type="password" autocomplete="current-password" required></label>
        <p class="lg-err" hidden></p>
        <button class="btn primary block big" type="submit">Se connecter</button>
      </form>
      <p class="lg-foot">${DEMO ? 'Démonstration — données fictives sur cet appareil' : `${Store.mode === 'server' ? 'Serveur du planning' : 'Mode démo — données sur cet appareil'} · <a href="index.html">Version ordinateur</a>`}</p>
    </div>`;
    const f = L.querySelector('form'), err = L.querySelector('.lg-err');
    $$('[data-u]', L).forEach(b => b.addEventListener('click', () => { f.elements.u.value = b.dataset.u; $$('[data-u]', L).forEach(x => x.classList.toggle('on', x === b)); f.elements.p.focus(); }));
    const btn = f.querySelector('button[type="submit"]');
    // le clic suffit (la touche Entrée « clique » aussi le bouton) : marche même là où l'envoi de formulaire est bloqué
    btn.addEventListener('click', e => { e.preventDefault(); doLogin(); });
    f.addEventListener('submit', e => { e.preventDefault(); doLogin(); });
    async function doLogin() {
      if (btn.disabled) return;
      if (!f.reportValidity()) return;
      btn.disabled = true; err.hidden = true;
      try {
        try { localStorage.removeItem(LS_CACHE); } catch (_) { /* */ }
        await Store.login(f.elements.u.value.trim(), f.elements.p.value, true);
        M.lastPw = f.elements.p.value; M.offline = false; M.techId = null; M.date = U.today(); M.tab = 'jour';
        start();
      } catch (ex) {
        err.textContent = ex.status === 0 ? 'Serveur injoignable : vérifiez la connexion internet (ou le VPN).' : (ex.message || 'Connexion impossible');
        err.hidden = false; btn.disabled = false;
      }
    }
  }
  function showUnreachable() {
    $('#app').hidden = true;
    const L = $('#login'); L.hidden = false;
    L.innerHTML = `<div class="lg-card center"><div class="lg-logo"><img src="assets/icon.svg" alt=""><div><b>PlanTech</b><small>Planning terrain</small></div></div>
      <div class="empty">${U.ic('wifi')}<b>Serveur du planning injoignable</b><small>Vérifiez la connexion internet du téléphone, ou le VPN de l'entreprise si vous êtes hors du bureau.</small></div>
      <button type="button" class="btn primary block big" data-reload>${U.ic('refresh')} Réessayer</button></div>`;
    L.querySelector('[data-reload]').addEventListener('click', () => location.reload());
  }
  function logout() {
    Store.logout();
    try { localStorage.removeItem(LS_CACHE); } catch (e) { /* */ }
    M.offline = false; M.techId = null;
    showLogin();
  }

  // crochets attendus par store.js
  G.UI = UI;
  G.App = {
    sessionExpired() { if (!Store.user) return; Store.logout(); try { localStorage.removeItem(LS_CACHE); } catch (e) { /* */ } M.offline = false; showLogin('Session expirée ou compte modifié : reconnectez-vous.'); },
    flash() { /* */ }, render() { render(); }
  };

  Store.on(reason => {
    if (!Store.user || $('#app').hidden) return;
    watchMine(reason);
    saveCache();
    render();
    refreshSheets();
  });
  setInterval(() => { if (Store.user && !$('#app').hidden && M.tab === 'jour' && M.date === U.today()) render(); }, 60000);
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); M.installEvt = e; if (M.tab === 'plus') render(); });
  window.addEventListener('beforeunload', () => { if (Store.mode === 'local') Store.saveLocalNow(); });
  if (!DEMO && 'serviceWorker' in navigator && G.isSecureContext && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register('sw.js', { scope: './mobile' }).catch(() => { /* facultatif */ });
  }

  (async function boot() {
    applyTheme();
    try {
      const mode = DEMO ? (Store.mode = 'local') : await Store.detect();
      if (mode === 'local' && !DEMO && /^https?:$/.test(location.protocol)) {
        // page servie par le serveur du planning, mais il ne répond plus (pas de réseau) : dernières données connues
        hideBoot();
        if (loadCache()) { startRetry(); return start(); }
        return showUnreachable();
      }
      if (mode === 'local') await Store.loadLocal();
      let u = null;
      try { u = await Store.restore(); }
      catch (e) { if (loadCache()) { hideBoot(); startRetry(); return start(); } throw e; }
      hideBoot();
      if (u) start(); else showLogin();
    } catch (e) {
      console.error(e);
      const b = $('#boot');
      if (b) {
        b.innerHTML = `<p>Erreur de démarrage : ${esc(e.message)}</p><button type="button" class="btn primary" data-reload>Réessayer</button>`;
        b.querySelector('[data-reload]').addEventListener('click', () => location.reload());
      }
    }
  })();

  G.MobileApp = { M, render, start };
})(window);
