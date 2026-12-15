/* PlanTech — application : démarrage, connexion, navigation, barre d'outils, raccourcis, exports, météo */
(function (G) {
  'use strict';
  const U = G.U, Cal = G.Cal, H = G.H, Store = G.Store, UI = G.UI, Views = G.Views, Forms = G.Forms, Actions = G.Actions;
  const esc = U.esc;
  const ORDER = ['accueil', 'planning', 'jour', 'edt', 'mois', 'stats', 'historique', 'admin'];

  const App = {
    view: 'planning', cur: U.today(), edtTech: null, flashSet: new Map(), weather: null,
    statPeriod: 'mois', statTech: '', statCommune: '', statType: '', adminTab: 'techniciens', adminYear: null,
    histFilter: { q: '', kind: '', by: '' }, histLimit: 150, hlType: ''
  };
  G.App = App;

  /* ---------------------------------------------------------------- droits par vue */
  App.allowed = v => {
    if (!ORDER.includes(v) || !Views[v]) return false;
    if (v === 'admin') return Store.can('admin');
    if (v === 'historique') return Store.can('edit');
    return true;
  };
  App.views = () => ORDER.filter(App.allowed);

  /* ---------------------------------------------------------------- surbrillance après modification */
  App.isFlash = id => { const t = App.flashSet.get(id); return !!t && Date.now() - t < 1600; };
  /** marque un élément à mettre en surbrillance au prochain rendu (sans redessiner tout de suite) */
  App.markFlash = id => { App.flashSet.set(id, Date.now()); setTimeout(() => App.flashSet.delete(id), 1800); };
  App.flash = (id, scroll) => {
    App.flashSet.set(id, Date.now()); App.render();
    if (scroll) setTimeout(() => { const el = document.querySelector(`#view [data-id="${id}"]`); if (el) el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' }); }, 80);
    setTimeout(() => App.flashSet.delete(id), 1800);
  };

  /* ---------------------------------------------------------------- navigation */
  App.go = (view, date, opt) => {
    opt = opt || {};
    if (!App.allowed(view)) view = 'planning';
    const pv = App.view, pc = App.cur;
    if (date) App.cur = date;
    App.view = view;
    if (opt.tech) App.edtTech = opt.tech;
    Store.setPref('lastView', view);
    let anim = 'view';
    if (pv === view) anim = App.cur > pc ? 'next' : App.cur < pc ? 'prev' : (opt.tech ? 'view' : null);
    App.writeHash();
    UI.closePop();
    App.render({ anim, keepScroll: pv === view });
  };
  App.writeHash = () => {
    const p = [App.view];
    if (['planning', 'jour', 'edt', 'mois', 'stats'].includes(App.view)) p.push(App.cur);
    if (App.view === 'edt' && App.edtTech) p.push(App.edtTech);
    if (App.view === 'admin') p.push(App.adminTab);
    try { history.replaceState(null, '', '#/' + p.join('/')); } catch (e) { /* file:// sous certains navigateurs */ }
  };
  App.readHash = () => {
    const p = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
    if (p[0] && App.allowed(p[0])) App.view = p[0];
    if (p[1] && /^\d{4}-\d{2}-\d{2}$/.test(p[1])) App.cur = p[1];
    else if (p[0] === 'admin' && p[1]) App.adminTab = p[1];
    if (p[2]) App.edtTech = p[2];
  };
  App.shift = dir => {
    let d = App.cur; const v = App.view;
    if (v === 'jour') { let g = 0; do { d = U.addDays(d, dir); } while (!Cal.isWorkDay(d) && ++g < 8); }
    else if (v === 'mois') d = U.addMonths(d, dir);
    else if (v === 'stats') d = App.statPeriod === 'semaine' ? U.addDays(d, 7 * dir) : App.statPeriod === 'mois' ? U.addMonths(d, dir) : U.addMonths(d, 12 * dir);
    else d = U.addDays(d, 7 * dir);
    App.go(v === 'accueil' || v === 'historique' || v === 'admin' ? 'planning' : v, d);
  };

  /* ---------------------------------------------------------------- préférences d'affichage */
  App.applyPrefs = () => {
    const p = Store.prefs, b = document.body;
    b.classList.toggle('theme-dark', p.theme === 'dark');
    b.classList.toggle('theme-light', p.theme !== 'dark');
    ['compact', 'confort', 'large'].forEach(d => b.classList.toggle('density-' + d, p.density === d));
    const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    b.classList.toggle('fx-on', p.animations && !reduce);
    document.documentElement.style.setProperty('--fs-scale', p.fontScale || 1);
    const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = p.theme === 'dark' ? '#070b18' : '#0f172a';
  };

  /* ---------------------------------------------------------------- barre supérieure */
  App.buildChrome = () => {
    document.querySelector('.topbar').innerHTML = `
      <button class="brand" data-action="nav" data-view="accueil" data-tip="Accueil">
        <span class="logo3d"><i></i><i></i><i></i><i></i><i></i><i></i></span>
        <span class="brand-t"><b id="appName"></b><small id="appSub"></small></span></button>
      <div class="weeknav">
        <button class="btn icon nav-b" data-action="prev" data-tip="Précédent (←)">${U.ic('chev-l')}</button>
        <button class="wk-label" data-action="calendar-pop" data-tip="Choisir une date"><b id="wkMain"></b><small id="wkSub"></small></button>
        <button class="btn icon nav-b" data-action="next" data-tip="Suivant (→)">${U.ic('chev-r')}</button>
        <button class="btn sm ghost today-b" data-action="today">Aujourd'hui</button>
      </div>
      <div class="weather" id="weather"></div>
      <span class="grow"></span>
      <button class="search-b" data-action="search">${U.ic('search')}<span>Rechercher…</span><kbd>Ctrl K</kbd></button>
      <div class="tb-tools">
        <span id="presence" class="presence"></span><span id="sync" class="sync"></span>
        <button class="btn icon" data-action="undo" id="undoBtn" data-tip="Annuler (Ctrl+Z)">${U.ic('undo')}</button>
        <button class="btn icon" data-action="theme" id="themeBtn" data-tip="Mode sombre / clair (D)"></button>
        <button class="btn icon hide-sm" data-action="fullscreen" data-tip="Plein écran">${U.ic('max')}</button>
        <button class="btn icon hide-sm" data-action="help" data-tip="Raccourcis (?)">${U.ic('help')}</button>
      </div>
      <button class="btn primary create-b" data-action="new" id="createBtn">${U.ic('plus')}<span>Créer</span></button>
      <button class="me-b" data-action="user-menu" id="meBtn"></button>`;
    document.querySelector('.subbar').innerHTML = `<div class="vtabs" id="vtabs"></div><div class="legend" id="legend"></div>
      <div class="sub-r"><button class="btn sm ghost" data-action="display" id="displayBtn"></button><button class="btn sm ghost" data-action="export" data-tip="Exporter">${U.ic('download')}<span class="lbl"> Exporter</span><span class="chev">${U.ic('chev-d')}</span></button></div>`;
  };
  App.periodLabel = () => {
    const v = App.view, c = App.cur;
    if (v === 'jour') return [U.cap(U.fmtMed(c)) + ' ' + c.slice(0, 4), 'Semaine ' + U.isoWeek(c).week];
    if (v === 'mois') return [U.monthLabel(c), U.plural(Cal.weekDays(U.monday(c)).length, 'jour') + ' ouvrés / sem.'];
    if (v === 'stats') { const p = App.statPeriod; if (p === 'semaine') return ['Semaine ' + U.isoWeek(c).week, U.rangeLabel(U.monday(c), U.addDays(U.monday(c), 4))]; if (p === 'mois') return [U.monthLabel(c), 'Statistiques']; return ['Année ' + c.slice(0, 4), 'Statistiques']; }
    const m = U.monday(c), days = Cal.weekDays(m);
    return ['Semaine ' + U.isoWeek(m).week, U.rangeLabel(days[0], days[days.length - 1])];
  };
  App.renderChrome = () => {
    const s = Store.db.settings, p = Store.prefs;
    document.title = `Planning Techniciens · ${s.appName || 'PlanTech'}`;
    U.$('#appName').textContent = s.appName || 'PlanTech';
    U.$('#appSub').textContent = `Exploitation · ${s.company || ''}`;
    const [a, b] = App.periodLabel();
    U.$('#wkMain').textContent = a; U.$('#wkSub').textContent = b;
    const showWeek = ['planning', 'jour', 'edt', 'mois', 'stats'].includes(App.view);
    U.$('.weeknav').classList.toggle('dim', !showWeek);
    // météo
    const wx = U.$('#weather');
    if (App.weather && s.weather.enabled) {
      const days = App.view === 'jour' ? [App.cur] : Cal.weekDays(U.monday(App.view === 'accueil' ? U.today() : App.cur));
      wx.innerHTML = days.filter(d => App.weather[d]).map(d => { const w = App.weather[d]; return `<span class="wx ${d === U.today() ? 'today' : ''}" data-tip="${U.dayLong(d)} : ${Math.round(w.min)}° / ${Math.round(w.max)}° · ${esc(s.weather.city)}"><b>${U.dayShort(d).toUpperCase()}</b>${U.wmo(w.code)}<i>${Math.round(w.max)}°</i></span>`; }).join('');
    } else wx.innerHTML = '';
    // présence & synchro
    const pr = U.$('#presence');
    pr.innerHTML = Store.mode === 'server' ? Store.presence.filter(x => x.id !== Store.user.id).slice(0, 5).map(x => `<span class="av xs" style="--c:${x.color || '#64748b'}" data-tip="${esc(x.name)} est connecté(e)">${esc(U.initials(x.name))}</span>`).join('') : '';
    const sy = U.$('#sync');
    sy.className = 'sync ' + (Store.mode === 'local' ? 'local' : Store.online ? 'on' : 'off');
    sy.dataset.tip = Store.mode === 'local' ? 'Mode local : données enregistrées dans ce navigateur' : Store.online ? 'Connecté au serveur — modifications partagées en temps réel' : 'Connexion au serveur perdue… reconnexion en cours';
    sy.innerHTML = `<i></i><span>${Store.mode === 'local' ? 'Local' : Store.online ? 'En ligne' : 'Hors ligne'}</span>`;
    U.$('#undoBtn').disabled = !Store.undoStack.length;
    U.$('#undoBtn').hidden = !Store.can('edit');
    U.$('#themeBtn').innerHTML = U.ic(p.theme === 'dark' ? 'sun' : 'moon');
    U.$('#createBtn').hidden = !Store.can('edit');
    const u = Store.user;
    U.$('#meBtn').innerHTML = `<span class="av" style="--c:${u.color || '#6366f1'}">${esc(U.initials(u.name))}</span><span class="me-t"><b>${esc(u.name)}</b><small>${esc({ admin: 'Admin', planif: 'Planificateur', tech: 'Lecture seule' }[u.role] || '')}</small></span>`;
    // onglets de vues
    U.$('#vtabs').innerHTML = App.views().map(v => `<button class="vt ${App.view === v ? 'on' : ''}" data-action="nav" data-view="${v}" data-tip="${Views[v].label} (${Views[v].key})">${U.ic(Views[v].icon)}<span>${Views[v].label === 'Emploi du temps' ? 'Emploi du temps' : Views[v].label}</span></button>`).join('') + '<i class="vt-ink"></i>';
    App.moveInk();
    // légende
    U.$('#legend').innerHTML = `<b class="lg-t">Légende</b>` + s.types.map(t => `<button class="lg-c ${App.hlType === t.code ? 'on' : ''}" style="--ty:${t.color}" data-action="legend-type" data-code="${esc(t.code)}" data-tip="${esc(t.label)} — cliquer pour surligner">${esc(t.code)}</button>`).join('') +
      '<span class="lg-sep"></span>' + s.statuses.filter(x => x.color).map(x => `<span class="lg-s" style="--c:${x.color}" data-tip="Statut : ${esc(x.label)}">${esc(x.label)}</span>`).join('') +
      `<span class="lg-s pro" data-tip="Intervention saisie dans Procable">Procable</span><span class="lg-s urg" data-tip="Intervention urgente">Urgent</span><span class="lg-s hol" data-tip="Jour férié / absence">Férié · Absent</span>`;
    U.$('#displayBtn').innerHTML = `${U.ic('sliders')}<span class="lbl"> Affichage : ${{ compact: 'Compact', confort: 'Confort', large: 'Large' }[p.density]}</span><span class="chev">${U.ic('chev-d')}</span>`;
    U.$('#hlStyle').textContent = App.hlType ? `#view [data-ty]:not([data-ty="${App.hlType.replace(/"/g, '')}"]){opacity:.16;filter:grayscale(.9)} #view [data-ty="${App.hlType.replace(/"/g, '')}"]{box-shadow:0 0 0 2px var(--accent)}` : '';
  };
  App.moveInk = () => {
    const on = U.$('#vtabs .vt.on'), ink = U.$('#vtabs .vt-ink');
    if (on && ink) { ink.style.width = on.offsetWidth + 'px'; ink.style.transform = `translateX(${on.offsetLeft}px)`; }
  };

  /* ---------------------------------------------------------------- rendu */
  App.render = opt => {
    opt = opt || {};
    if (!Store.user || !Store.db) return;
    if (G.DnD.active) { clearTimeout(App._rt); App._rt = setTimeout(() => App.render(opt), 250); return; }
    clearTimeout(App._rt);
    UI.hideHC(); UI.hideTip();
    App.renderChrome();
    const v = Views[App.view] || Views.planning;
    const host = U.$('#view');
    const keep = opt.keepScroll !== false && (!opt.anim || opt.anim === 'next' || opt.anim === 'prev');
    const st = host.scrollTop, sl = host.scrollLeft;
    const inner = U.$$('.day-grid,.heat-wrap', host).map(e => [e.className, e.scrollLeft]);
    let html;
    try { html = v.render(); } catch (e) { console.error(e); html = `<div class="view"><div class="empty">${U.ic('alert')}<h3>Erreur d'affichage</h3><p>${esc(e.message)}</p></div></div>`; }
    host.innerHTML = html;
    try { v.after && v.after(host); } catch (e) { console.error(e); }
    if (keep) { host.scrollTop = st; host.scrollLeft = sl; inner.forEach(([c, x]) => { const e = host.querySelector('.' + c.split(' ')[0]); if (e) e.scrollLeft = x; }); } else host.scrollTop = 0;
    // animation d'arrivée des cartes : seulement à l'ouverture d'une vue, jamais après une modification
    if (opt.anim === 'view' && document.body.classList.contains('fx-on') && host.firstElementChild) {
      const root = host.firstElementChild; root.classList.add('enter');
      clearTimeout(App._et); App._et = setTimeout(() => root.classList.remove('enter'), 1200);
    }
    if (opt.anim && document.body.classList.contains('fx-on')) {
      const el = host.firstElementChild;
      if (el) { el.classList.add('anim-' + opt.anim); el.addEventListener('animationend', () => el.classList.remove('anim-' + opt.anim), { once: true }); }
    }
  };

  /* ---------------------------------------------------------------- planning : semaine entière à la hauteur de l'écran */
  App.fitPlanning = () => {
    const host = U.$('#view'), v = host && host.querySelector('.v-planning');
    if (!v) return;
    const clear = () => ['--rh', '--fs', '--lg'].forEach(k => v.style.removeProperty(k));
    if (!Store.prefs.fit || innerWidth <= 760) { clear(); return; }
    const cards = U.$$('.tcard', v); if (!cards.length) { clear(); return; }
    // la semaine la plus « haute » (créneaux hors grille éventuels) fixe la hauteur des lignes
    let nSlots = 0, nGaps = 0, nDays = 0, ref = cards[0];
    cards.forEach(c => { const n = c.querySelectorAll('.slots .slot').length; if (n > nSlots) { nSlots = n; nGaps = c.querySelectorAll('.slots .slot.pm1').length; nDays = c.querySelectorAll('.drow').length; ref = c; } });
    if (!nSlots) { clear(); return; }
    const cs = getComputedStyle(host);
    const banner = v.querySelector('.wk-banner');
    const bannerH = banner ? banner.offsetHeight + parseFloat(getComputedStyle(banner).marginBottom || 0) : 0;
    const avail = host.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - bannerH - 2;
    const fixed = ref.querySelector('.tcard-h').offsetHeight + ref.querySelector('.thead').offsetHeight + 2 + 3 * Math.max(0, nDays - 1);
    const lg = 4;
    const base = (avail - fixed - lg * nGaps) / nSlots;
    // Compact : la semaine entière tient à l'écran. Confort / Large : cases plus hautes (on fait défiler un peu).
    const boost = { compact: [1, 13, 34], confort: [1.2, 22, 40], large: [1.4, 26, 46] }[Store.prefs.density] || [1, 13, 34];
    const rh = Math.floor(U.clamp(base * boost[0], boost[1], boost[2]) * 2) / 2;
    // le texte grandit moins vite que la case : plus d'air autour du nom et de l'adresse
    const fs = Math.min(rh * 0.8, U.clamp(Math.max(base * 0.56, rh * 0.46), 9, 15) * (Store.prefs.fontScale || 1));
    v.style.setProperty('--rh', rh + 'px');
    v.style.setProperty('--fs', fs.toFixed(2) + 'px');
    v.style.setProperty('--lg', lg + 'px');
  };

  /* ---------------------------------------------------------------- popovers de la barre */
  App.calendarPop = anchor => {
    let m = App.cur.slice(0, 7) + '-01';
    const draw = el => {
      const y = +m.slice(0, 4), mo = +m.slice(5, 7);
      const start = U.monday(m), last = `${m.slice(0, 8)}${U.pad(new Date(y, mo, 0).getDate())}`, end = U.addDays(U.monday(last), 6);
      let g = '';
      for (let w = start; w <= end; w = U.addDays(w, 7)) {
        g += `<button class="mc-w" data-d="${w}" data-v="planning">${U.isoWeek(w).week}</button>`;
        for (let i = 0; i < 7; i++) { const d = U.addDays(w, i); const h = H.get(d); g += `<button class="mc-d ${d.slice(5, 7) !== m.slice(5, 7) ? 'out' : ''} ${d === U.today() ? 'today' : ''} ${d === App.cur ? 'sel' : ''} ${h ? 'hol' : ''} ${!Cal.isWorkDay(d) ? 'we' : ''}" data-d="${d}" ${h ? `data-tip="${h.icon} ${esc(h.name)}"` : ''}>${+d.slice(8)}</button>`; }
      }
      el.innerHTML = `<div class="minical"><div class="mc-h"><button class="btn icon xs ghost" data-m="-1">${U.ic('chev-l')}</button><b>${U.monthLabel(m)}</b><button class="btn icon xs ghost" data-m="1">${U.ic('chev-r')}</button></div>
        <div class="mc-g"><span>S</span>${['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(x => `<span>${x}</span>`).join('')}${g}</div>
        <div class="mc-f"><button class="btn xs ghost" data-d="${U.today()}">Aujourd'hui</button><span class="grow"></span><input class="inp xs" type="number" min="1" max="53" placeholder="N° sem." data-wk><input class="inp xs" type="number" min="2000" max="2200" value="${y}" data-yr></div></div>`;
    };
    UI.popover(anchor, '<div class="mc-host"></div>', {
      onMount(el) {
        const host = el.querySelector('.mc-host'); draw(host);
        host.addEventListener('click', e => {
          const b = e.target.closest('button'); if (!b) return;
          if (b.dataset.m) { m = U.addMonths(m, +b.dataset.m).slice(0, 8) + '01'; draw(host); return; }
          if (b.dataset.d) { UI.closePop(); const v = b.dataset.v || (['accueil', 'historique', 'admin'].includes(App.view) ? 'planning' : App.view); App.go(v, b.dataset.d); }
        });
        host.addEventListener('keydown', e => {
          if (e.key !== 'Enter') return;
          const wk = +host.querySelector('[data-wk]').value, yr = +host.querySelector('[data-yr]').value;
          if (wk && yr) { UI.closePop(); App.go(App.view === 'jour' || App.view === 'edt' ? App.view : 'planning', U.weekMonday(yr, Math.min(wk, U.weeksInYear(yr)))); }
          else if (yr) { m = `${yr}${m.slice(4)}`; draw(host); }
        });
      }
    });
  };
  App.displayPop = anchor => {
    const p = Store.prefs, s = Store.db.settings;
    const html = `<div class="disp">
      <div class="dp-sec tg"><label class="chk"><input type="checkbox" data-pref="fit" ${p.fit ? 'checked' : ''}><span><b>Planning ajusté à l'écran</b> — la hauteur des cases suit la taille de l'écran</span></label></div>
      <div class="dp-sec"><b>Densité${p.fit ? ' <small class="muted">(Compact : semaine entière sans défiler · Confort / Large : cases plus hautes)</small>' : ''}</b><div class="seg">${[['compact', 'Compact'], ['confort', 'Confort'], ['large', 'Large']].map(([k, l]) => `<button class="${p.density === k ? 'on' : ''}" data-dens="${k}">${l}</button>`).join('')}</div></div>
      <div class="dp-sec"><b>Taille du texte <span id="fsv">${Math.round((p.fontScale || 1) * 100)} %</span></b><div class="fs-row"><button class="btn icon xs ghost" data-fs="-1">A−</button><input type="range" min="0.8" max="1.6" step="0.05" value="${p.fontScale || 1}" data-fsr><button class="btn icon xs ghost" data-fs="1">A+</button></div><small class="muted">Nom du client, adresse et type grossissent ensemble.</small></div>
      <div class="dp-sec"><b>Colonnes de techniciens</b><div class="seg">${[['auto', 'Auto'], ['1', '1'], ['2', '2'], ['3', '3'], ['4', '4']].map(([k, l]) => `<button class="${String(p.boardCols) === k ? 'on' : ''}" data-cols="${k}">${l}</button>`).join('')}</div></div>
      <div class="dp-sec tg">
        <label class="chk"><input type="checkbox" data-pref="showDeco" ${p.showDeco ? 'checked' : ''}><span>Colonne Déco / Reco / Autre</span></label>
        <label class="chk"><input type="checkbox" data-pref="hover" ${p.hover ? 'checked' : ''}><span>Fiche au survol</span></label>
        <label class="chk"><input type="checkbox" data-pref="animations" ${p.animations ? 'checked' : ''}><span>Animations 3D</span></label>
        <label class="chk"><input type="checkbox" data-pref="dark" ${p.theme === 'dark' ? 'checked' : ''}><span>Mode sombre</span></label></div>
      <div class="dp-sec"><b>Équipe</b><div class="chips-pick">${[''].concat(s.teams).map(t => `<button class="chip ${p.teamFilter === t ? 'on' : ''}" data-team="${esc(t)}">${t ? esc(t) : 'Toutes'}</button>`).join('')}</div></div>
      <div class="dp-sec"><b>Techniciens affichés</b><div class="tech-vis">${Store.activeTechs().map(t => `<label class="tv" style="--c:${t.color}"><input type="checkbox" data-tv="${t.id}" ${p.hiddenTechs.includes(t.id) ? '' : 'checked'}><span class="av xs" style="--c:${t.color}">${esc(U.initials(t.name))}</span>${esc(t.name)}</label>`).join('')}</div></div>
    </div>`;
    UI.popover(anchor, html, {
      alignRight: true, cls: 'pop-disp',
      onMount(el) {
        const set = (k, v) => { Store.setPref(k, v); App.applyPrefs(); App.render(); };
        el.addEventListener('click', e => {
          const b = e.target.closest('button'); if (!b) return;
          if (b.dataset.dens) { set('density', b.dataset.dens); el.querySelectorAll('[data-dens]').forEach(x => x.classList.toggle('on', x === b)); }
          if (b.dataset.cols) { set('boardCols', b.dataset.cols); el.querySelectorAll('[data-cols]').forEach(x => x.classList.toggle('on', x === b)); }
          if (b.dataset.fs) { const v = U.clamp(Math.round(((p.fontScale || 1) + 0.05 * +b.dataset.fs) * 100) / 100, 0.8, 1.6); el.querySelector('[data-fsr]').value = v; el.querySelector('#fsv').textContent = Math.round(v * 100) + ' %'; set('fontScale', v); }
          if (b.dataset.team != null) { set('teamFilter', b.dataset.team); el.querySelectorAll('[data-team]').forEach(x => x.classList.toggle('on', x === b)); }
        });
        el.querySelector('[data-fsr]').addEventListener('input', e => { const v = +e.target.value; el.querySelector('#fsv').textContent = Math.round(v * 100) + ' %'; Store.setPref('fontScale', v); App.applyPrefs(); if (App.view === 'planning') App.fitPlanning(); });
        el.querySelectorAll('[data-pref]').forEach(c => c.addEventListener('change', () => { if (c.dataset.pref === 'dark') set('theme', c.checked ? 'dark' : 'light'); else set(c.dataset.pref, c.checked); }));
        el.querySelectorAll('[data-tv]').forEach(c => c.addEventListener('change', () => { const h = new Set(Store.prefs.hiddenTechs); if (c.checked) h.delete(c.dataset.tv); else h.add(c.dataset.tv); set('hiddenTechs', Array.from(h)); }));
      }
    });
  };
  App.exportMenu = anchor => {
    const mon = U.monday(App.cur), me = Store.findUserTech();
    const mStart = App.cur.slice(0, 8) + '01', mEnd = U.addDays(U.addMonths(mStart, 1), -1);
    UI.menu(anchor, [
      { head: 'Exporter / imprimer' },
      { label: 'Imprimer la vue', icon: 'printer', kbd: 'Ctrl P', fn: () => App.print() },
      { label: 'Semaine en CSV (Excel)', icon: 'download', fn: () => App.exportCsv(mon, U.addDays(mon, 6)) },
      { label: 'Mois en CSV (Excel)', icon: 'download', fn: () => App.exportCsv(mStart, mEnd) },
      { label: me ? `Mon agenda .ics (${esc(me.name)})` : 'Agenda .ics d\'un technicien', icon: 'ics', fn: () => App.exportIcs((me || Views.edt.tech() || {}).id) },
      Store.can('admin') && { sep: true },
      Store.can('admin') && { label: 'Sauvegarde complète (.json)', icon: 'db', fn: () => Store.backup().catch(e => UI.toast(e.message, 'error')) }
    ], { alignRight: true });
  };
  App.userMenu = anchor => {
    const u = Store.user, me = Store.findUserTech();
    UI.menu(anchor, [
      { head: `${esc(u.name)} · ${esc(Store.roleLabel(u.role))}` },
      me && { label: 'Mon emploi du temps', icon: 'edt', fn: () => App.go('edt', null, { tech: me.id }) },
      { label: 'Changer mon mot de passe', icon: 'key', fn: () => Views.passwordForm() },
      { label: Store.prefs.theme === 'dark' ? 'Mode clair' : 'Mode sombre', icon: Store.prefs.theme === 'dark' ? 'sun' : 'moon', fn: () => ACT.theme() },
      { label: 'Raccourcis clavier', icon: 'help', fn: () => Views.openHelp() },
      { sep: true },
      { label: Store.mode === 'server' ? 'Serveur partagé (temps réel)' : 'Mode local (ce navigateur)', icon: Store.mode === 'server' ? 'wifi' : 'db', disabled: true },
      { label: 'Se déconnecter', icon: 'logout', danger: true, fn: () => App.logout() }
    ], { alignRight: true });
  };

  /* ---------------------------------------------------------------- exports */
  App.exportCsv = (from, to) => {
    const items = Store.itemsBetween(from, to).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
    const head = ['Date', 'Jour', 'Heure', 'Fin', 'Créneaux', 'Techniciens', 'V', 'Nom', 'Adresse', 'Commune', 'Type', 'Libellé', 'Statut', 'Urgent', 'Procable', 'Téléphone', 'Référence', 'Notes'];
    const rows = items.map(i => { const sl = Store.itemSlots(i); return [U.dmy(i.date), U.dayLong(i.date), U.tl(i.time), U.tl(Cal.endTime(sl, sl.indexOf(i.time), i.span || 1)), i.span || 1, i.techIds.map(Store.techName).join(' + '), i.v, i.name, i.address, i.commune, i.type, Store.type(i.type).label, Store.status(i.status).label, i.urgent ? 'OUI' : '', i.procable ? 'OUI' : '', i.phone, i.ref, i.notes]; });
    const decos = Store.db.decos.filter(d => d.date >= from && d.date <= to).map(d => [U.dmy(d.date), U.dayLong(d.date), 'Déco/Reco', '', '', Store.techName(d.techId), d.v, d.name, d.address, d.commune, d.type, Store.decoType(d.type).label, Store.status(d.status).label, '', '', '', '', d.notes]);
    const csv = '﻿' + [head].concat(rows, decos).map(r => r.map(c => `"${U.csvCell(c).replace(/"/g, '""')}"`).join(';')).join('\r\n');
    U.download(`planning_${from}_${to}.csv`, csv, 'text/csv;charset=utf-8');
    UI.toast(`${rows.length + decos.length} ligne(s) exportée(s)`, 'success');
  };
  App.exportIcs = techId => {
    const t = Store.tech(techId); if (!t) return UI.toast('Aucun technicien sélectionné', 'warn');
    const from = U.monday(App.cur), to = U.addDays(from, 7 * 8);
    const items = Store.itemsBetween(from, to).filter(i => i.techIds.includes(techId) && i.status !== 'annule');
    const f = (d, t2) => d.replace(/-/g, '') + 'T' + t2.replace(':', '') + '00';
    const escI = s => String(s || '').replace(/([,;\\])/g, '\\$1').replace(/\r\n|\r|\n/g, '\\n').replace(/[\u0000-\u001f\u007f]/g, ' ');
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//PlanTech//Planning//FR', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:Planning ${escI(t.name)}`];
    items.forEach(i => {
      const sl = Store.itemSlots(i); const end = Cal.endTime(sl, sl.indexOf(i.time), i.span || 1);
      lines.push('BEGIN:VEVENT', `UID:${i.id}@plantech`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`, `DTSTART:${f(i.date, i.time)}`, `DTEND:${f(i.date, end)}`,
        `SUMMARY:${escI((i.urgent ? '⚡ ' : '') + i.type + ' — ' + (i.name || i.address))}`, `LOCATION:${escI([i.address, i.commune].filter(Boolean).join(', '))}`,
        `DESCRIPTION:${escI([Store.type(i.type).label, i.techIds.length > 1 ? 'Duo : ' + i.techIds.map(Store.techName).join(' + ') : '', i.phone ? 'Tél : ' + i.phone : '', i.notes].filter(Boolean).join('\n'))}`, 'END:VEVENT');
    });
    lines.push('END:VCALENDAR');
    U.download(`planning-${U.norm(t.name)}-${from}.ics`, lines.join('\r\n'), 'text/calendar;charset=utf-8');
    UI.toast(`${items.length} rendez-vous exportés (8 semaines) — à ouvrir avec Outlook, Google Agenda ou le téléphone`, 'success');
  };
  App.print = () => { UI.closePop(); document.body.classList.add('printing'); setTimeout(() => { window.print(); document.body.classList.remove('printing'); }, 50); };

  /* ---------------------------------------------------------------- météo (Open-Meteo, sans clé) */
  App.loadWeather = async () => {
    const w = Store.db.settings.weather;
    if (!w || !w.enabled || !navigator.onLine) return;
    const key = `plantech.wx.${w.lat},${w.lon}`;
    try {
      const c = JSON.parse(sessionStorage.getItem(key) || 'null');
      if (c && Date.now() - c.t < 3 * 3600e3) { App.weather = c.d; App.renderChrome(); return; }
    } catch (e) { /* cache invalide */ }
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${+w.lat || 0}&longitude=${+w.lon || 0}&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=Europe%2FParis&forecast_days=14`;
      const r = await fetch(url); if (!r.ok) return;
      const j = await r.json(); const d = {};
      (j.daily.time || []).forEach((t, i) => { d[t] = { code: j.daily.weather_code[i], max: j.daily.temperature_2m_max[i], min: j.daily.temperature_2m_min[i] }; });
      App.weather = d; sessionStorage.setItem(key, JSON.stringify({ t: Date.now(), d }));
      App.renderChrome(); if (App.view === 'accueil') App.render();
    } catch (e) { /* hors ligne : pas de météo */ }
  };

  /* ---------------------------------------------------------------- actions (délégation) */
  async function saveSettings(patch, text) {
    return Store.commit([{ op: 'set', col: 'settings', item: Object.assign(U.clone(Store.db.settings), patch) }], { log: { kind: 'settings', text } });
  }
  const defaultDate = () => { const d = App.cur; return Cal.isWorkDay(d) ? d : U.monday(d); };
  const ACT = {
    nav: el => App.go(el.dataset.view),
    prev: () => App.shift(-1), next: () => App.shift(1),
    today: () => App.go(['accueil', 'historique', 'admin'].includes(App.view) ? 'planning' : App.view, U.today()),
    new: () => Store.can('edit') && Forms.item({ date: defaultDate(), techId: App.view === 'edt' ? (Views.edt.tech() || {}).id : undefined }),
    'new-at': el => Forms.item({ techId: el.dataset.tech, date: el.dataset.date, time: el.dataset.time }),
    'open-item': el => Forms.item({ id: el.dataset.id }),
    'open-deco': el => Forms.deco({ id: el.dataset.id }),
    'deco-new': el => Forms.deco({ techId: el.dataset.tech, date: el.dataset.date }),
    'open-block': el => Forms.block({ id: el.dataset.id }),
    block: el => Forms.block({ techId: el.dataset.tech, date: el.dataset.date }),
    'xslot-new': el => Forms.xslot({ techId: el.dataset.tech, date: el.dataset.date }),
    'open-xslot': el => Forms.xslot({ id: el.dataset.id }),
    'edt-of': el => { Store.setPref('edtTech', el.dataset.tech); App.go('edt', null, { tech: el.dataset.tech }); },
    'goto-day': el => App.go('jour', el.dataset.date),
    'goto-date': el => App.go(el.dataset.view || App.view, el.dataset.date),
    'goto-ref': el => { App.go('planning', el.dataset.date); if (el.dataset.id) setTimeout(() => App.flash(el.dataset.id, true), 60); },
    search: () => Views.openSearch(), help: () => Views.openHelp(),
    theme: () => { Store.setPref('theme', Store.prefs.theme === 'dark' ? 'light' : 'dark'); App.applyPrefs(); App.render(); },
    fullscreen: () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen && document.documentElement.requestFullscreen().catch(() => { }); },
    undo: () => Store.undo(), redo: () => Store.redo(),
    'user-menu': el => App.userMenu(el), display: el => App.displayPop(el), export: el => App.exportMenu(el),
    'calendar-pop': el => App.calendarPop(el), print: () => App.print(),
    ics: el => App.exportIcs(el.dataset.tech),
    'legend-type': el => { App.hlType = App.hlType === el.dataset.code ? '' : el.dataset.code; App.renderChrome(); },
    'memo-new': () => App.memoForm(),
    'memo-edit': el => { const m = Store.db.memos.find(x => x.id === el.dataset.id); if (m && Store.can('edit')) App.memoForm(m); },
    'memo-del': async el => { const m = Store.db.memos.find(x => x.id === el.dataset.id); if (m && await UI.confirm('Retirer ce mémo ?', { ok: 'Retirer' })) Store.commit([{ op: 'del', col: 'memos', id: m.id }], { log: { kind: 'delete', text: 'Mémo retiré' } }); },
    'purge-demo': async () => {
      const ops = ['interventions', 'decos', 'blocks'].flatMap(c => Store.db[c].filter(x => x.demo).map(x => ({ op: 'del', col: c, id: x.id })));
      if (!ops.length) return;
      if (await UI.confirm(`Effacer les ${ops.length} éléments d'exemple (semaines 44 et 50, fictifs) ?`, { danger: true, ok: 'Effacer' })) { await Store.commit(ops, { log: { kind: 'delete', text: `Données d'exemple effacées (${ops.length})` } }); UI.toast("Données d'exemple effacées", 'success', { action: { label: 'Annuler', fn: Store.undo } }); }
    },
    'stat-period': el => { App.statPeriod = el.dataset.p; App.writeHash(); App.render(); },
    'stats-csv': () => Views.statsCsv(),
    // clic sur une commune, un type ou une case du tableau : filtre la page ; un 2e clic sur la même sélection l'enlève
    'stat-cell': el => {
      const c = el.dataset.c || '', t = el.dataset.t || '';
      if (c && !t) App.statCommune = App.statCommune === c && !App.statType ? '' : c;
      else if (!c && t) App.statType = App.statType === t && !App.statCommune ? '' : t;
      else if (App.statCommune === c && App.statType === t) { App.statCommune = ''; App.statType = ''; } else { App.statCommune = c; App.statType = t; }
      App.render();
    },
    'stat-clear': () => { App.statCommune = ''; App.statType = ''; App.render(); },
    'stat-types': () => { App.adminTab = 'types'; App.go('admin'); },
    'hist-more': () => { App.histLimit += 200; App.render(); },
    'hist-older': async () => { try { const r = await Store.api('GET', 'log?offset=' + Store.db.log.length); const ids = new Set(Store.db.log.map(e => e.id)); Store.db.log = r.items.filter(e => !ids.has(e.id)).concat(Store.db.log); App.histLimit += r.items.length; App.render(); } catch (e) { UI.toast(e.message, 'error'); } },
    'admin-tab': el => { App.adminTab = el.dataset.tab; App.writeHash(); App.render({ anim: 'view' }); },
    'admin-year': el => { App.adminYear = (App.adminYear || +U.today().slice(0, 4)) + +el.dataset.d; App.render(); },
    'tech-new': () => Views.techForm(), 'tech-edit': el => Views.techForm(el.dataset.id),
    'tech-move': async el => {
      const list = Store.techs(); const i = list.findIndex(t => t.id === el.dataset.id); const j = i + +el.dataset.d;
      if (j < 0 || j >= list.length) return;
      [list[i], list[j]] = [list[j], list[i]];
      const ops = list.map((t, k) => ({ t, k })).filter(x => x.t.order !== x.k + 1).map(x => ({ op: 'put', col: 'technicians', item: Object.assign(U.clone(x.t), { order: x.k + 1 }) }));
      await Store.commit(ops, { log: { kind: 'settings', text: "Ordre d'affichage des techniciens modifié" } });
    },
    'user-new': () => Views.userForm(), 'user-edit': el => Views.userForm(el.dataset.id), 'user-pass': el => Views.passwordForm(el.dataset.id),
    'save-types': () => Views.saveTypes(U.$('#view')), 'save-status': () => Views.saveStatus(U.$('#view')),
    'save-slots': () => Views.saveSlots(U.$('#view')), 'save-presta': () => Views.savePresta(U.$('#view')), 'save-options': () => Views.saveOptions(U.$('#view')),
    backup: () => Store.backup().then(() => UI.toast('Sauvegarde téléchargée', 'success')).catch(e => UI.toast(e.message, 'error')),
    'export-csv': () => App.exportCsv('0000-01-01', '9999-12-31'),
    'purge-before': async () => {
      const d = U.$('#view [name="purgeBefore"]').value; if (!d) return;
      const ops = ['interventions', 'decos', 'blocks'].flatMap(c => Store.db[c].filter(x => x.date < d).map(x => ({ op: 'del', col: c, id: x.id })));
      if (!ops.length) return UI.toast('Rien à purger avant cette date', 'info');
      if (await UI.confirm(`Supprimer définitivement <b>${ops.length}</b> élément(s) antérieurs au ${U.dmy(d)} ?<br><small>Téléchargez une sauvegarde avant si besoin.</small>`, { danger: true, ok: 'Purger' })) await Store.commit(ops, { log: { kind: 'delete', text: `Purge des données antérieures au ${U.dmy(d)} (${ops.length})` }, undoable: false });
    },
    'hol-add-custom': async () => {
      const d = U.$('#view [name="cdate"]').value, n = U.$('#view [name="cname"]').value.trim();
      if (!d) return;
      const h = U.clone(Store.db.settings.holidays); h.custom = (h.custom || []).filter(c => c.date !== d).concat({ date: d, name: n || 'Fermeture' });
      if (await saveSettings({ holidays: h }, `Fermeture ajoutée : ${U.dmy(d)} ${n}`)) UI.toast('Journée bloquée pour tous', 'success');
    },
    'hol-del-custom': async el => { const h = U.clone(Store.db.settings.holidays); h.custom = (h.custom || []).filter(c => c.date !== el.dataset.date); await saveSettings({ holidays: h }, `Fermeture retirée : ${U.dmy(el.dataset.date)}`); }
  };
  const CHANGE = {
    'stat-tech': el => { App.statTech = el.value; App.render(); },
    'stat-commune': el => { App.statCommune = el.value; App.render(); },
    'stat-type': el => { App.statType = el.value; App.render(); },
    'hist-kind': el => { App.histFilter.kind = el.value; App.render(); },
    'hist-by': el => { App.histFilter.by = el.value; App.render(); },
    'hol-am': el => { const h = U.clone(Store.db.settings.holidays); h.alsaceMoselle = el.checked; saveSettings({ holidays: h }, `Jours fériés Alsace-Moselle ${el.checked ? 'activés' : 'désactivés'}`); },
    'hol-toggle': el => { const h = U.clone(Store.db.settings.holidays); const s = new Set(h.disabled || []); if (el.checked) s.delete(el.dataset.date); else s.add(el.dataset.date); h.disabled = Array.from(s); saveSettings({ holidays: h }, `Jour férié du ${U.dmy(el.dataset.date)} ${el.checked ? 'réactivé' : 'désactivé'}`); },
    restore: async el => {
      const f = el.files && el.files[0]; if (!f) return;
      try {
        const db = JSON.parse(await f.text());
        if (!(await UI.confirm(`Remplacer TOUTES les données actuelles par la sauvegarde « ${esc(f.name)} » (${(db.interventions || []).length} interventions) ?`, { danger: true, ok: 'Restaurer' }))) return;
        await Store.restore_(db); UI.toast('Sauvegarde restaurée', 'success'); App.render();
      } catch (e) { UI.toast('Restauration impossible : ' + e.message, 'error'); }
      el.value = '';
    }
  };
  const histQ = U.debounce(v => { App.histFilter.q = v; App.render(); const i = U.$('#view [data-input="hist-q"]'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 250);

  /** Mémo d'équipe : création, ou modification d'un mémo existant (texte, couleur, épinglage). */
  App.memoForm = memo => {
    const colors = ['#fde68a', '#bbf7d0', '#bfdbfe', '#fbcfe8', '#fed7aa', '#ddd6fe'];
    let color = memo && memo.color ? memo.color : colors[0];
    if (!colors.includes(color)) colors.unshift(color);
    UI.modal({
      title: memo ? 'Modifier le mémo' : 'Nouveau mémo', icon: memo ? 'edit' : 'note', cls: 'small',
      body: `<form class="form"><label class="fld"><span>Message pour l'équipe</span><textarea name="t" rows="4" maxlength="600" autofocus>${memo ? esc(memo.text || '') : ''}</textarea></label>
        <div class="swatches">${colors.map(c => `<button type="button" class="swb ${c === color ? 'on' : ''}" style="--c:${esc(c)}" data-c="${esc(c)}"></button>`).join('')}</div>
        <label class="chk"><input type="checkbox" name="p" ${memo && memo.pinned ? 'checked' : ''}><span>Épingler en haut</span></label>
        ${memo ? `<p class="hint">Publié par ${esc(memo.author || '?')}${memo.createdAt ? ' le ' + esc(U.fmtDateTime(memo.createdAt)) : ''}${memo.updatedAt && memo.updatedAt !== memo.createdAt ? ` · modifié par ${esc(memo.updatedBy || '?')} le ${esc(U.fmtDateTime(memo.updatedAt))}` : ''}</p>` : ''}</form>`,
      footer: `<span class="grow"></span><button class="btn ghost" data-close>Annuler</button><button class="btn primary" data-save>${U.ic('check')} ${memo ? 'Enregistrer' : 'Publier'}</button>`,
      onMount(el, m) {
        const ta = el.querySelector('[name=t]');
        if (memo) setTimeout(() => { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }, 30);
        el.querySelectorAll('.swb').forEach(b => b.addEventListener('click', () => { color = b.dataset.c; el.querySelectorAll('.swb').forEach(x => x.classList.toggle('on', x === b)); }));
        el.querySelector('[data-save]').addEventListener('click', async () => {
          const t = ta.value.trim(); if (!t) { ta.focus(); return; }
          const pinned = el.querySelector('[name=p]').checked;
          if (!memo) {
            if (await Store.commit([{ op: 'put', col: 'memos', item: { id: U.uid('m'), text: t, author: Store.user.name, color, pinned } }], { log: { kind: 'create', text: 'Mémo publié' } })) m.close();
            return;
          }
          const cur = Store.db.memos.find(x => x.id === memo.id);
          if (!cur) { UI.toast('Ce mémo a été retiré entre-temps', 'error'); m.close(); return; }
          if (cur.text === t && (cur.color || colors[0]) === color && !!cur.pinned === pinned) { m.close(); return; }
          const item = Object.assign({}, cur, { text: t, color, pinned });
          if (await Store.commit([{ op: 'put', col: 'memos', item }], { log: { kind: 'edit', text: 'Mémo modifié' } })) m.close();
        });
      }
    });
  };

  document.addEventListener('click', e => {
    const el = e.target.closest('[data-action]');
    if (!el || el.disabled) return;
    if (el.closest('#login')) return;
    const fn = ACT[el.dataset.action];
    if (fn) { e.preventDefault(); fn(el, e); }
  });
  document.addEventListener('change', e => { const el = e.target.closest('[data-change]'); if (el && CHANGE[el.dataset.change]) CHANGE[el.dataset.change](el); });
  document.addEventListener('input', e => { const el = e.target.closest('[data-input]'); if (el && el.dataset.input === 'hist-q') histQ(el.value); });
  document.addEventListener('contextmenu', e => {
    const it = e.target.closest('#view [data-kind="it"]');
    if (it) { e.preventDefault(); Actions.itemMenu(it.dataset.id, { x: e.clientX, y: e.clientY }); return; }
    const d = e.target.closest('#view [data-kind="deco"]');
    if (d) { e.preventDefault(); const can = Store.can('edit'); UI.menu({ x: e.clientX, y: e.clientY }, [{ label: can ? 'Modifier…' : 'Voir', icon: can ? 'edit' : 'eye', fn: () => Forms.deco({ id: d.dataset.id }) }, can && { label: 'Supprimer', icon: 'trash', danger: true, fn: () => Actions.deleteDeco(d.dataset.id) }]); }
  });

  /* ---------------------------------------------------------------- clavier */
  document.addEventListener('keydown', e => {
    if (!Store.user || U.$('#app').hidden) return;
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === 'Escape') { if (UI.closeTop()) return; UI.closePop(); if (App.hlType) { App.hlType = ''; App.renderChrome(); } return; }
    if (mod && (e.key === 'k' || e.key === 'K' || e.key === 'f' || e.key === 'F')) { e.preventDefault(); Views.openSearch(); return; }
    if (mod && e.key === 'p' && !UI.topModal()) { e.preventDefault(); App.print(); return; }
    if (typing || UI.topModal()) return;
    if (mod && (e.key === 'z' || e.key === 'Z') && !e.shiftKey) { e.preventDefault(); Store.undo(); return; }
    if (mod && (e.key === 'y' || e.key === 'Y' || ((e.key === 'z' || e.key === 'Z') && e.shiftKey))) { e.preventDefault(); Store.redo(); return; }
    if (mod || e.altKey) return;
    if (e.key === 'ArrowLeft') { App.shift(-1); e.preventDefault(); }
    else if (e.key === 'ArrowRight') { App.shift(1); e.preventDefault(); }
    else if (e.key === 't' || e.key === 'T') ACT.today();
    else if (e.key === 'n' || e.key === 'N') ACT.new();
    else if (e.key === 'd' || e.key === 'D') ACT.theme();
    else if (e.key === '?') Views.openHelp();
    else if (/^[0-7]$/.test(e.key)) { const v = ORDER[+e.key]; if (v && App.allowed(v)) App.go(v); }
  });

  /* ---------------------------------------------------------------- connexion */
  App.showLogin = async msg => {
    U.$('#app').hidden = true;
    const box = U.$('#login'); box.hidden = false;
    const profiles = await Store.profiles();
    const s = Store.db ? Store.db.settings : G.PLAN_SEED.settings;
    const name = (Store.serverInfo && Store.serverInfo.name) || s.appName || 'PlanTech';
    box.innerHTML = `<div class="lg-scene"><div class="lg-floor"></div><div class="lg-sun"></div>
        ${['RAC', 'REG', 'TV', 'AUT', 'P3P', 'REC'].map((t, i) => `<div class="lg-cube c${i}"><div class="c-f f1">${t}</div><div class="c-f f2"></div><div class="c-f f3"></div><div class="c-f f4"></div><div class="c-f f5"></div><div class="c-f f6"></div></div>`).join('')}</div>
      <div class="lg-card" data-tilt="5">
        <div class="lg-brand"><span class="logo3d big"><i></i><i></i><i></i><i></i><i></i><i></i></span><div><h1>${esc(name)}</h1><p>Planning des techniciens · ${esc(s.company || '')}</p></div></div>
        ${profiles.length ? `<div class="lg-prof">${profiles.map((p, i) => `<button type="button" class="lp" data-u="${esc(p.username)}" style="--c:${p.color || '#6366f1'};--k:${i}"><span class="av">${esc(U.initials(p.name))}</span><b>${esc(p.name)}</b><small>${p.role === 'admin' ? 'Admin' : p.role === 'tech' ? 'Lecture' : 'Planif.'}</small></button>`).join('')}</div>` : ''}
        <form class="lg-form" autocomplete="on">
          <label class="fld"><span>Identifiant</span><input name="u" autocomplete="username" autocapitalize="off" spellcheck="false" required></label>
          <label class="fld"><span>Mot de passe</span><input name="p" type="password" autocomplete="current-password" required></label>
          <label class="chk"><input type="checkbox" name="r" checked><span>Rester connecté sur ce poste</span></label>
          <button class="btn primary big" type="submit">${U.ic('logout')} Se connecter</button>
          <p class="lg-err">${msg ? esc(msg) : ''}</p>
        </form>
        <div class="lg-foot">${Store.mode === 'server' ? `<span class="sync on"><i></i></span> Serveur partagé · temps réel` : `<span class="sync local"><i></i></span> Mode local — données sur ce poste uniquement`}</div>
      </div>`;
    const f = box.querySelector('form');
    box.querySelectorAll('.lp').forEach(b => b.addEventListener('click', () => {
      box.querySelectorAll('.lp').forEach(x => x.classList.toggle('on', x === b));
      f.elements.u.value = b.dataset.u; f.elements.p.value = ''; f.elements.p.focus();
    }));
    f.addEventListener('submit', async e => {
      e.preventDefault();
      const btn = f.querySelector('button[type=submit]'); btn.disabled = true;
      try {
        await Store.login(f.elements.u.value.trim(), f.elements.p.value, f.elements.r.checked);
        box.classList.add('out');
        setTimeout(() => { box.hidden = true; box.classList.remove('out'); App.start(); }, 380);
      } catch (err) {
        f.querySelector('.lg-err').textContent = err.message;
        box.querySelector('.lg-card').classList.remove('shake'); void box.offsetWidth; box.querySelector('.lg-card').classList.add('shake');
        btn.disabled = false;
      }
    });
    setTimeout(() => (profiles.length ? null : f.elements.u.focus()), 100);
  };
  // À la déconnexion, le planning ne reste pas dans la page derrière l'écran de connexion (serveur : il sera rechargé)
  App.forget = () => {
    UI.closeAll(); UI.closePop(); U.$('#view').innerHTML = '';
    if (Store.mode === 'server' && Store.db) ['interventions', 'decos', 'blocks', 'memos', 'extraSlots', 'users', 'log'].forEach(k => { if (Array.isArray(Store.db[k])) Store.db[k] = []; });
  };
  App.logout = () => { Store.logout(); App.forget(); App.showLogin(); };
  App.sessionExpired = () => { if (!Store.user) return; Store.logout(); App.forget(); App.showLogin('Session expirée ou compte modifié : reconnectez-vous.'); };

  /* ---------------------------------------------------------------- démarrage de l'application */
  App.start = () => {
    U.$('#app').hidden = false; U.$('#login').hidden = true;
    App.applyPrefs();
    App.buildChrome();
    const hash = location.hash;
    App.view = Store.user.role === 'tech' ? 'edt' : (Store.prefs.lastView || 'planning');
    if (!App.allowed(App.view)) App.view = 'planning';
    if (hash) App.readHash();
    if (Store.user.role === 'tech' && !App.edtTech && Store.user.techId) App.edtTech = Store.user.techId;
    App.writeHash();
    App.render({ anim: 'view', keepScroll: false });
    App.loadWeather();
    if (Store.user.mustChange) setTimeout(() => Views.passwordForm(null, true), 500);
    else UI.toast(`Bienvenue ${esc(Store.user.name)} !`, 'success', { ms: 2500 });
  };

  Store.on(reason => {
    if (!Store.user || U.$('#app').hidden) return;
    if (reason === 'presence' || reason === 'online') { App.renderChrome(); return; }
    App.render();
  });
  window.addEventListener('hashchange', () => {
    if (!Store.user || U.$('#app').hidden) return;
    const pv = App.view, pc = App.cur, pt = App.edtTech, pa = App.adminTab;
    App.readHash();
    if (pv === App.view && pc === App.cur && pt === App.edtTech && pa === App.adminTab) return;
    UI.closePop();
    App.render({ anim: pv === App.view ? (App.cur > pc ? 'next' : 'prev') : 'view', keepScroll: false });
  });
  window.addEventListener('resize', U.debounce(() => App.moveInk(), 120));
  window.addEventListener('resize', U.debounce(() => { if (App.view === 'planning') App.fitPlanning(); }, 60));
  setInterval(() => { if (Store.user && !U.$('#app').hidden && ['planning', 'jour', 'edt', 'accueil'].includes(App.view) && !UI.topModal() && !G.DnD.active && !document.querySelector('.pop')) App.render(); }, 60000);
  window.addEventListener('beforeunload', () => { if (Store.mode === 'local') Store.saveLocalNow(); });

  (async function boot() {
    try {
      App.applyPrefs();
      const mode = await Store.detect();
      if (mode === 'local') await Store.loadLocal();
      const u = await Store.restore();
      U.$('#boot').classList.add('out');
      setTimeout(() => { U.$('#boot').remove(); }, 500);
      if (u) App.start(); else App.showLogin();
    } catch (e) {
      console.error(e);
      U.$('#boot').innerHTML = `<p style="color:#fca5a5">Erreur de démarrage : ${esc(e.message)}</p><button class="btn primary" data-reload>Réessayer</button>`;
      U.$('#boot [data-reload]').addEventListener('click', () => location.reload());
    }
  })();
})(window);
