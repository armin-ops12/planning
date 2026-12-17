/* PlanTech — formulaires (intervention, déco/reco, blocage) et actions métier */
(function (G) {
  'use strict';
  const U = G.U, Cal = G.Cal, H = G.H, Store = G.Store, UI = G.UI;
  const esc = U.esc;
  const Forms = {}, Actions = {};

  const desc = it => `${it.type || ''} ${it.name || it.address || ''}`.trim();
  const whenLabel = (date, time) => `${U.dayShort(date)} ${U.dm(date)}${time ? ' ' + U.tl(time) : ''}`;
  const techNames = ids => (ids || []).map(Store.techName).join(' + ');

  /* ---------------------------------------------------------------- conflits */
  Forms.conflicts = (it, ignoreId) => {
    const out = [];
    const hol = H.get(it.date);
    if (hol) out.push({ lvl: 'bad', txt: `${hol.icon} ${hol.name} — jour férié (bloqué)` });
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
        if (r[0] < i1 && i0 < r[0] + r[1]) out.push({ lvl: 'bad', blk: true, txt: `${tn} est indisponible (${bk.reason}, ${Store.blockLabel(bk)})` });
      });
    });
    return out;
  };

  /* ---------------------------------------------------------------- technicien bloqué (absence, congé…) ce jour-là
     On prévient dès que le technicien et la date sont choisis, mais on peut quand même mettre le rendez-vous. */
  /** absences des techniciens du rendez-vous ce jour-là ; hit = l'absence couvre l'horaire choisi */
  Forms.blocksFor = it => {
    const out = [];
    (it.techIds || []).forEach(tid => {
      const slots = Store.daySlots(it.date, [tid], [it.time]);
      const i0 = slots.indexOf(it.time), i1 = i0 + (it.span || 1);
      Store.blocksOn(it.date, tid).forEach(bk => {
        const r = Cal.blockRange(slots, bk);
        out.push({ tid, bk, hit: !!r && i0 >= 0 && r[0] < i1 && i0 < r[0] + r[1] });
      });
    });
    return out;
  };
  const blockWhen = bk => ({ day: 'toute la journée', am: 'le matin', pm: "l'après-midi" }[bk.period] || 'de ' + Store.blockLabel(bk).replace(' → ', ' à '));
  const blockWhy = bk => `${bk.reason || 'Absent'}${bk.note ? ' — ' + bk.note : ''}`;
  /** demande confirmation pour les absences touchées (sauf celles déjà acceptées) ; true = on peut enregistrer */
  Forms.confirmBlocks = async (it, ack) => {
    const hits = Forms.blocksFor(it).filter(x => x.hit && !(ack && ack.has(x.bk.id)));
    if (!hits.length) return true;
    const lines = hits.map(x => `<b>${esc(Store.techName(x.tid))}</b> n'est pas disponible ${esc(blockWhen(x.bk))} (${esc(blockWhy(x.bk))})`).join('<br>');
    return UI.confirm(`${lines}<br><small>${esc(U.cap(U.fmtLong(it.date)))} à ${U.tl(it.time)}</small><br><br>Mettre le rendez-vous quand même ?`, { title: 'Technicien bloqué ce jour-là', ok: 'Mettre quand même', warn: true });
  };
  /** clic sur une absence dans le planning : la modifier, ou créer quand même un rendez-vous à cet endroit */
  Actions.blockClick = (id, el, e) => {
    const bk = Store.db.blocks.find(b => b.id === id); if (!bk) return;
    if (!Store.can('edit')) return Forms.block({ id });
    const pt = e && e.clientX ? { x: e.clientX, y: e.clientY } : (() => { const r = el.getBoundingClientRect(); return { x: r.left + 20, y: r.top + 10 }; })();
    // créneau sous la souris (l'absence est posée par-dessus) ; à défaut, le début de l'absence
    const under = document.elementsFromPoint(pt.x, pt.y).find(x => x.classList && x.classList.contains('slot') && x.dataset.time && x.dataset.tech === bk.techId);
    const sl = Store.daySlots(bk.date, [bk.techId]), r = Cal.blockRange(sl, bk);
    const time = under ? under.dataset.time : (r ? sl[r[0]] : sl[0]);
    UI.menu(pt, [
      { head: `${esc(Store.techName(bk.techId))} bloqué : ${esc(blockWhy(bk))} (${esc(Store.blockLabel(bk))})` },
      { label: `Créer un rendez-vous quand même${time ? ' à ' + U.tl(time) : ''}…`, icon: 'plus', fn: () => Forms.item({ techId: bk.techId, date: bk.date, time, ackBlocks: [bk.id] }) },
      { label: "Modifier l'absence…", icon: 'edit', fn: () => Forms.block({ id }) }
    ]);
  };

  /* ---------------------------------------------------------------- champ Commune : menu déroulant + « Autre village » libre */
  const OTHER = '__autre__';
  /** commune à afficher dans la fiche : la commune saisie, sinon celle de l'ancienne lettre V (C → Colmar…) */
  const initialCommune = o => String(o.commune || '').trim() || ((Store.mainByLetter(o.v) || {}).name || '');
  const communeField = (value, dis, dlId) => {
    const m = Store.mainCommune(value), other = !!value && !m;
    const others = (Store.db.settings.communes || []).filter(c => !Store.mainCommune(c));
    return `<div class="fld commune-fld"><span>Commune <b class="abbr-prev"></b></span>
      <select name="communeSel" ${dis}>${!value ? '<option value="" selected>—</option>' : ''}${Store.mainCommunes().map(c => `<option value="${esc(c.name)}" ${m && m.name === c.name ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}<option value="${OTHER}" ${other ? 'selected' : ''}>Autre village…</option></select>
      <input name="commune" list="${dlId}" value="${esc(other ? value : '')}" placeholder="Nom du village" maxlength="60" ${other ? '' : 'hidden'} ${dis}>
      <datalist id="${dlId}">${others.map(c => `<option value="${esc(c)}">`).join('')}</datalist></div>`;
  };
  const readCommune = f => { const v = f.elements.communeSel.value; return v === OTHER ? String(f.elements.commune.value || '').trim() : v; };
  /** branche le menu : « Autre village… » fait apparaître la saisie libre ; l'aperçu montre ce qui s'affichera (C ou WIN) */
  const bindCommune = (el, f) => {
    const sel = f.elements.communeSel, inp = f.elements.commune, prev = el.querySelector('.abbr-prev');
    const upd = () => { const t = Store.cityTag({ commune: readCommune(f) }); prev.textContent = t.v || t.ab; };
    sel.addEventListener('change', () => { inp.hidden = sel.value !== OTHER; if (!inp.hidden) inp.focus(); upd(); });
    inp.addEventListener('input', upd);
    upd();
  };
  /** lettre V enregistrée avec l'élément (export CSV) : déduite de la commune */
  const vFor = (commune, oldV) => (commune ? Store.cityTag({ commune }).v : (oldV || ''));

  const tyBtn = (t, on, dis) => `<button type="button" class="ty ${on ? 'on' : ''}" data-ty="${esc(t.code)}" style="--c:${t.color}" ${dis}><b>${esc(t.code)}</b><small>${esc(t.label)}</small></button>`;

  /* ---------------------------------------------------------------- fiche intervention */
  Forms.item = (opts) => {
    opts = opts || {};
    const s = Store.db.settings;
    const editing = opts.id ? Store.db.interventions.find(x => x.id === opts.id) : null;
    const ro = !Store.can('edit');
    const today = U.today();
    const it = editing ? U.clone(editing) : {
      id: U.uid('i'), techIds: opts.techIds || (opts.techId ? [opts.techId] : []), date: opts.date || (G.App ? G.App.cur : today),
      time: opts.time || s.slots[0], span: 1, v: '', name: '', address: '', commune: (Store.mainCommunes()[0] || {}).name || '', type: (s.types[0] || {}).code,
      status: s.defaultStatus || 'planifie', urgent: false, procable: false, phone: '', ref: '', notes: ''
    };
    if (!editing && opts._copy) ['v', 'name', 'address', 'commune', 'type', 'span', 'phone', 'ref', 'notes', 'urgent'].forEach(k => { it[k] = opts._copy[k]; });
    it.commune = initialCommune(it);
    if (!it.techIds.length) { const mine = Store.findUserTech(); const first = Store.visibleTechs()[0]; it.techIds = [(mine && mine.active !== false ? mine : first || {}).id].filter(Boolean); }
    const techs = Store.activeTechs().concat(Store.techs().filter(t => t.active === false && it.techIds.includes(t.id)));
    const dis = ro ? 'disabled' : '';

    const body = `
    <form class="form it-form" autocomplete="off">
      <div class="f-row">
        <label class="f-lbl">${U.ic('users')} Technicien(s) <small>— cliquez-en plusieurs pour un rendez-vous en duo</small></label>
        <div class="tech-pick">${techs.map(t => `<button type="button" class="tp ${it.techIds.includes(t.id) ? 'on' : ''}" data-tid="${t.id}" style="--c:${t.color}" ${dis}><span class="av sm" style="--c:${t.color}">${esc(U.initials(t.name))}</span>${esc(t.name)}<small>${esc(t.team || '')}</small></button>`).join('')}</div>
        <div class="duo-hint" hidden>${U.ic('users')} Rendez-vous en duo : il apparaîtra chez chaque technicien et se déplacera pour tous.</div>
      </div>
      <div class="f-grid g3">
        <label class="fld"><span>Date</span><input type="date" name="date" value="${it.date}" required ${dis}></label>
        <label class="fld"><span>Créneau</span><select name="time" ${dis}></select></label>
        <label class="fld"><span>Durée</span><select name="span" ${dis}></select></label>
      </div>
      <div class="conflicts blk-warn"></div>
      <label class="fld"><span>Nom du client / site</span><input name="name" class="big up" value="${esc(it.name)}" placeholder="ex. MULLER" maxlength="60" ${dis} autofocus></label>
      <div class="f-grid g2a">
        <label class="fld"><span>${U.ic('pin')} Adresse (n° et rue)</span><input name="address" class="big up" value="${esc(it.address)}" placeholder="ex. 12 RUE DES VOSGES" maxlength="90" ${dis}></label>
        ${communeField(it.commune, dis, 'communes-dl')}
      </div>
      <div class="f-row">
        <label class="f-lbl">${U.ic('tag')} Type d'intervention</label>
        <div class="type-pick">${s.types.map(t => tyBtn(t, it.type === t.code, dis)).join('')}${ro ? '' : Store.typeNewBtn('ty')}</div>
        ${ro ? '' : Store.typeAdderHtml()}
      </div>
      <div class="f-grid g2b">
        <div class="fld"><span>Statut</span><div class="status-pick">${s.statuses.map(x => `<button type="button" class="stp ${it.status === x.code ? 'on' : ''}" data-st="${esc(x.code)}" style="--c:${x.color || 'var(--panel)'}" ${dis}><i></i>${esc(x.label)}</button>`).join('')}</div></div>
        <div class="fld"><span>Priorité / suivi</span><div class="flag-pick"><button type="button" class="urg-toggle ${it.urgent ? 'on' : ''}" ${dis}>${U.ic('zap')}<b>URGENTE</b><small>${it.urgent ? 'Oui' : 'Non'}</small></button><button type="button" class="pro-toggle ${it.procable ? 'on' : ''}" ${dis}><i class="pro-box">${U.ic('check')}</i><b>Saisie dans Procable</b><small>${it.procable ? 'Oui' : 'Non'}</small></button></div></div>
      </div>
      <details class="more" ${it.phone || it.ref || it.notes ? 'open' : ''}>
        <summary>${U.ic('note')} Coordonnées et notes</summary>
        <div class="f-grid g2">
          <label class="fld"><span>${U.ic('phone')} Téléphone</span><input name="phone" value="${esc(it.phone || '')}" placeholder="06 …" maxlength="30" ${dis}></label>
          <label class="fld"><span>N° de dossier / référence</span><input name="ref" value="${esc(it.ref || '')}" maxlength="40" ${dis}></label>
        </div>
        <label class="fld"><span>Notes</span><textarea name="notes" rows="3" maxlength="1500" placeholder="Accès, code portail, matériel…" ${dis}>${esc(it.notes || '')}</textarea></label>
      </details>
      <div class="conflicts"></div>
      ${editing ? `<div class="meta">${U.ic('clock')} Créé ${editing.createdBy ? 'par <b>' + esc(editing.createdBy) + '</b> ' : ''}${editing.createdAt ? U.timeAgo(editing.createdAt) : ''}${editing.updatedAt && editing.updatedAt !== editing.createdAt ? ` · modifié par <b>${esc(editing.updatedBy || '?')}</b> ${U.timeAgo(editing.updatedAt)}` : ''}${(it.address || it.commune) ? ` · <a href="${U.mapsUrl(it.address, it.commune)}" target="_blank" rel="noopener">${U.ic('nav')} Itinéraire</a>` : ''}</div>` : ''}
    </form>`;

    const footer = ro
      ? `${(it.address || it.commune) ? `<a class="btn ghost" href="${U.mapsUrl(it.address, it.commune)}" target="_blank" rel="noopener">${U.ic('nav')} Itinéraire</a>` : ''}<span class="grow"></span><button class="btn primary" data-close>Fermer</button>`
      : `${editing ? `<button class="btn danger ghost" data-del>${U.ic('trash')} Supprimer</button><button class="btn ghost" data-dup>${U.ic('copy')} Dupliquer</button>` : ''}<span class="grow"></span><button class="btn ghost" data-close>Annuler</button><button class="btn primary" data-save>${U.ic('check')} ${editing ? 'Enregistrer' : 'Créer'} <kbd>Ctrl ⏎</kbd></button>`;

    UI.modal({
      title: ro ? 'Détail de l\'intervention' : editing ? 'Modifier l\'intervention' : 'Nouvelle intervention',
      subtitle: editing ? esc(`${desc(editing)} · ${U.fmtLong(editing.date)}`) : 'Rendez-vous planifié sur un créneau',
      icon: editing ? 'edit' : 'plus', wide: true, body, footer, cls: 'mf-item',
      onMount(el, m) {
        const f = el.querySelector('form');
        const sel = n => f.elements[n];
        const daySl = () => Store.daySlots(sel('date').value, it.techIds, [it.time]);
        const fillTimes = () => {
          const slots = daySl();
          const spec = new Set(Store.extraTimesOn(sel('date').value, it.techIds).keys());
          if (!slots.includes(it.time)) it.time = slots[0];
          sel('time').innerHTML = slots.map(t => `<option value="${t}" ${t === it.time ? 'selected' : ''}>${U.tl(t)}${Cal.isAM(t) ? ' (matin)' : ' (après-midi)'}${spec.has(t) ? ' · créneau spécial' : ''}</option>`).join('');
          fillSpan();
        };
        const fillSpan = () => {
          const slots = daySl();
          const i0 = Math.max(0, slots.indexOf(sel('time').value));
          const max = Math.max(1, slots.length - i0);
          if (it.span > max) it.span = max;
          sel('span').innerHTML = Array.from({ length: max }, (_, k) => k + 1).map(n => `<option value="${n}" ${n === it.span ? 'selected' : ''}>${n} créneau${n > 1 ? 'x' : ''} · fin ${U.tl(Cal.endTime(slots, i0, n))}</option>`).join('');
        };
        const refresh = () => {
          it.date = sel('date').value || it.date; it.time = sel('time').value || it.time; it.span = +sel('span').value || 1;
          const c = Forms.conflicts(it, editing && editing.id).filter(x => !x.blk);
          el.querySelector('.conflicts:not(.blk-warn)').innerHTML = c.map(x => `<div class="cf ${x.lvl}">${U.ic('alert')} ${esc(x.txt)}</div>`).join('');
          el.querySelector('.blk-warn').innerHTML = Forms.blocksFor(it).map(x => `<div class="cf ${x.hit ? 'bad' : ''}">${U.ic(x.hit ? 'ban' : 'alert')}<span><b>${esc(Store.techName(x.tid))}</b> n'est pas disponible ${esc(blockWhen(x.bk))} (${esc(blockWhy(x.bk))})${x.hit ? ' — vous pouvez quand même mettre le rendez-vous' : ' — le créneau choisi est en dehors'}</span></div>`).join('');
          el.querySelector('.duo-hint').hidden = it.techIds.length < 2;
        };
        fillTimes(); refresh();
        if (ro) return;
        sel('date').addEventListener('change', () => { fillTimes(); refresh(); });
        sel('time').addEventListener('change', () => { it.time = sel('time').value; fillSpan(); refresh(); });
        sel('span').addEventListener('change', refresh);
        bindCommune(el, f);
        el.querySelectorAll('.tp').forEach(b => b.addEventListener('click', () => {
          const id = b.dataset.tid; const i = it.techIds.indexOf(id);
          if (i >= 0) { if (it.techIds.length === 1) return UI.toast('Il faut au moins un technicien', 'warn'); it.techIds.splice(i, 1); } else it.techIds.push(id);
          b.classList.toggle('on', it.techIds.includes(id)); fillTimes(); refresh();
        }));
        const tp = el.querySelector('.type-pick');
        const pickType = code => { it.type = code; tp.querySelectorAll('[data-ty]').forEach(x => x.classList.toggle('on', x.dataset.ty === code)); };
        tp.addEventListener('click', e => { const b = e.target.closest('[data-ty]'); if (b) pickType(b.dataset.ty); });
        // nouveau type créé depuis la fiche : ajouté à la liste (avant « + Nouveau ») et sélectionné
        Store.bindTypeAdder(el, t => { tp.querySelector('[data-ty-new]').insertAdjacentHTML('beforebegin', tyBtn(t, false, '')); pickType(t.code); }, UI.toast);
        el.querySelectorAll('[data-st]').forEach(b => b.addEventListener('click', () => { it.status = b.dataset.st; el.querySelectorAll('[data-st]').forEach(x => x.classList.toggle('on', x === b)); }));
        const ut = el.querySelector('.urg-toggle');
        ut.addEventListener('click', () => { it.urgent = !it.urgent; ut.classList.toggle('on', it.urgent); ut.querySelector('small').textContent = it.urgent ? 'Oui' : 'Non'; });
        const pt = el.querySelector('.pro-toggle');
        pt.addEventListener('click', () => { it.procable = !it.procable; pt.classList.toggle('on', it.procable); pt.querySelector('small').textContent = it.procable ? 'Oui' : 'Non'; });
        const save = async () => {
          ['name', 'address', 'phone', 'ref', 'notes'].forEach(k => { it[k] = String(sel(k).value || '').trim(); });
          it.name = it.name.toUpperCase(); it.address = it.address.toUpperCase();
          it.commune = readCommune(f); it.v = vFor(it.commune, it.v);
          if (sel('communeSel').value === OTHER && !it.commune) { UI.toast('Écrivez le nom du village', 'warn'); sel('commune').focus(); return; }
          refresh();
          if (!it.name && !it.address) { UI.toast('Indiquez au moins un nom ou une adresse', 'warn'); sel('name').focus(); return; }
          if (!it.techIds.length) return UI.toast('Choisissez un technicien', 'warn');
          if (H.get(it.date)) { const h = H.get(it.date); if (!(await UI.confirm(`Le ${U.fmtLong(it.date)} est un jour férié (${esc(h.name)}) : la journée est bloquée.<br>Planifier quand même ?`, { ok: 'Planifier quand même' }))) return; }
          // une modification qui ne change ni la date, ni l'horaire, ni les techniciens ne redemande rien
          const placed = !editing || editing.date !== it.date || editing.time !== it.time || (editing.span || 1) !== it.span || editing.techIds.join() !== it.techIds.join();
          if (placed && !(await Forms.confirmBlocks(it, new Set(opts.ackBlocks || [])))) return;
          const before = editing ? `${techNames(editing.techIds)} ${whenLabel(editing.date, editing.time)}` : '';
          const ok = await Store.commit([{ op: 'put', col: 'interventions', item: U.clone(it) }], {
            log: { kind: editing ? 'edit' : 'create', text: editing ? `Modification : ${desc(it)} (${before} → ${techNames(it.techIds)} ${whenLabel(it.date, it.time)})${it.procable && !editing.procable ? ' · saisie dans Procable' : ''}` : `Création : ${desc(it)} — ${techNames(it.techIds)}, ${whenLabel(it.date, it.time)}${it.urgent ? ' · URGENTE' : ''}${it.procable ? ' · saisie dans Procable' : ''}`, ref: { col: 'interventions', id: it.id, date: it.date } }
          });
          if (ok) { m.close(); G.App.flash(it.id); UI.toast(editing ? 'Intervention mise à jour' : 'Intervention créée', 'success', { action: { label: 'Annuler', fn: Store.undo } }); }
        };
        el.querySelector('[data-save]').addEventListener('click', save);
        f.addEventListener('submit', e => { e.preventDefault(); save(); });
        el.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); } });
        const del = el.querySelector('[data-del]');
        if (del) del.addEventListener('click', async () => { m.close(); Actions.deleteItem(editing.id); });
        const dup = el.querySelector('[data-dup]');
        if (dup) dup.addEventListener('click', () => { m.close(); Forms.item({ date: it.date, time: it.time, techIds: it.techIds.slice(), _copy: it }); });
      }
    });
  };

  /* ---------------------------------------------------------------- fiche Déco / Reco / Autre */
  Forms.deco = (opts) => {
    opts = opts || {};
    const s = Store.db.settings;
    const editing = opts.id ? Store.db.decos.find(x => x.id === opts.id) : null;
    const ro = !Store.can('edit');
    const d = editing ? U.clone(editing) : { id: U.uid('d'), techId: opts.techId || (Store.visibleTechs()[0] || {}).id, date: opts.date || G.App.cur, v: '', name: '', address: '', commune: (Store.mainCommunes()[0] || {}).name || '', type: (s.decoTypes[0] || {}).code, status: s.defaultStatus || 'planifie', notes: '' };
    d.commune = initialCommune(d);
    const dis = ro ? 'disabled' : '';
    const body = `<form class="form" autocomplete="off">
      <div class="f-grid g2">
        <label class="fld"><span>Technicien</span><select name="techId" ${dis}>${Store.activeTechs().map(t => `<option value="${t.id}" ${t.id === d.techId ? 'selected' : ''}>${esc(t.name)} — ${esc(t.team || '')}</option>`).join('')}</select></label>
        <label class="fld"><span>Date</span><input type="date" name="date" value="${d.date}" ${dis}></label>
      </div>
      <div class="f-row"><label class="f-lbl">${U.ic('tag')} Type</label>
        <div class="type-pick deco">${s.decoTypes.map(t => `<button type="button" class="ty ${d.type === t.code ? 'on' : ''}" data-ty="${esc(t.code)}" style="--c:${t.color}" ${dis}><b>${esc(t.short || t.code)}</b><small>${esc(t.label)}</small></button>`).join('')}</div></div>
      <div class="f-grid g2a">
        <label class="fld"><span>${U.ic('pin')} Adresse</span><input name="address" class="big up" value="${esc(d.address)}" maxlength="90" ${dis} autofocus></label>
        ${communeField(d.commune, dis, 'communes-dl2')}
      </div>
      <label class="fld"><span>Nom</span><input name="name" class="big up" value="${esc(d.name)}" maxlength="60" ${dis}></label>
      <div class="fld"><span>Statut</span><div class="status-pick">${s.statuses.map(x => `<button type="button" class="stp ${d.status === x.code ? 'on' : ''}" data-st="${esc(x.code)}" style="--c:${x.color || 'var(--panel)'}" ${dis}><i></i>${esc(x.label)}</button>`).join('')}</div></div>
      <label class="fld"><span>Notes</span><textarea name="notes" rows="2" maxlength="800" ${dis}>${esc(d.notes || '')}</textarea></label>
    </form>`;
    const footer = ro ? `<span class="grow"></span><button class="btn primary" data-close>Fermer</button>`
      : `${editing ? `<button class="btn danger ghost" data-del>${U.ic('trash')} Supprimer</button>` : ''}<span class="grow"></span><button class="btn ghost" data-close>Annuler</button><button class="btn primary" data-save>${U.ic('check')} ${editing ? 'Enregistrer' : 'Ajouter'}</button>`;
    UI.modal({
      title: editing ? 'Déco / Reco / Autre' : 'Ajout Déco / Reco / Autre', subtitle: 'Hors créneau horaire', icon: 'refresh', body, footer, cls: 'm-deco',
      onMount(el, m) {
        if (ro) return;
        const f = el.querySelector('form'); const sel = n => f.elements[n];
        bindCommune(el, f);
        el.querySelectorAll('[data-ty]').forEach(b => b.addEventListener('click', () => { d.type = b.dataset.ty; el.querySelectorAll('[data-ty]').forEach(x => x.classList.toggle('on', x === b)); }));
        el.querySelectorAll('[data-st]').forEach(b => b.addEventListener('click', () => { d.status = b.dataset.st; el.querySelectorAll('[data-st]').forEach(x => x.classList.toggle('on', x === b)); }));
        const save = async () => {
          d.techId = sel('techId').value; d.date = sel('date').value || d.date;
          ['name', 'address', 'notes'].forEach(k => { d[k] = String(sel(k).value || '').trim(); });
          d.name = d.name.toUpperCase(); d.address = d.address.toUpperCase();
          d.commune = readCommune(f); d.v = vFor(d.commune, d.v);
          if (sel('communeSel').value === OTHER && !d.commune) { sel('commune').focus(); return UI.toast('Écrivez le nom du village', 'warn'); }
          if (!d.name && !d.address) return UI.toast('Indiquez un nom ou une adresse', 'warn');
          if (!editing) d.order = Store.decosOn(d.date, d.techId).length + 1;
          const t = Store.decoType(d.type);
          const ok = await Store.commit([{ op: 'put', col: 'decos', item: U.clone(d) }], { log: { kind: editing ? 'edit' : 'create', text: `${editing ? 'Modification' : 'Ajout'} ${t.label} : ${d.name || d.address} — ${Store.techName(d.techId)}, ${whenLabel(d.date)}`, ref: { col: 'decos', id: d.id, date: d.date } } });
          if (ok) { m.close(); G.App.flash(d.id); }
        };
        el.querySelector('[data-save]').addEventListener('click', save);
        f.addEventListener('submit', e => { e.preventDefault(); save(); });
        el.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) save(); });
        const del = el.querySelector('[data-del]');
        if (del) del.addEventListener('click', () => { m.close(); Actions.deleteDeco(editing.id); });
      }
    });
  };

  /* ---------------------------------------------------------------- blocage (absence) */
  Forms.block = (opts) => {
    const s = Store.db.settings;
    const editing = opts.id ? Store.db.blocks.find(b => b.id === opts.id) : null;
    const ro = !Store.can('edit');
    const b = editing ? U.clone(editing) : { id: U.uid('b'), techId: opts.techId, date: opts.date, period: opts.time ? 'slots' : 'day', time: opts.time || '', span: 1, reason: s.blockReasons[0] || 'Absent', note: '', until: opts.date };
    const dis = ro ? 'disabled' : '';
    const body = `<form class="form">
      <div class="f-grid g2">
        <label class="fld"><span>Technicien</span><select name="techId" ${dis}>${Store.activeTechs().map(t => `<option value="${t.id}" ${t.id === b.techId ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>
        <label class="fld"><span>Date</span><input type="date" name="date" value="${b.date}" ${dis}></label>
      </div>
      ${editing ? '' : `<label class="fld"><span>Jusqu'au (inclus) — pour bloquer plusieurs jours</span><input type="date" name="until" value="${b.until}" ${dis}></label>`}
      <div class="fld"><span>Période</span><div class="seg wide">${[['day', 'Journée'], ['am', 'Matin'], ['pm', 'Après-midi'], ['slots', 'Durée précise']].map(([k, l]) => `<button type="button" data-p="${k}" class="${b.period === k ? 'on' : ''}" ${dis}>${l}</button>`).join('')}</div></div>
      <div class="f-grid g2 blk-slots" ${b.period === 'slots' ? '' : 'hidden'}>
        <label class="fld"><span>À partir de</span><select name="btime" ${dis}></select></label>
        <label class="fld"><span>Pendant</span><select name="bspan" ${dis}></select></label>
      </div>
      <div class="fld"><span>Motif</span><div class="chips-pick">${s.blockReasons.map(r => `<button type="button" data-r="${esc(r)}" class="chip ${b.reason === r ? 'on' : ''}" ${dis}>${esc(r)}</button>`).join('')}</div></div>
      <label class="fld"><span>Précision (facultatif)</span><input name="note" value="${esc(b.note || '')}" maxlength="80" ${dis}></label>
    </form>`;
    const footer = ro ? `<span class="grow"></span><button class="btn primary" data-close>Fermer</button>`
      : `${editing ? `<button class="btn danger ghost" data-del>${U.ic('trash')} Débloquer</button>` : ''}<span class="grow"></span><button class="btn ghost" data-close>Annuler</button><button class="btn danger" data-save>${U.ic('ban')} ${editing ? 'Enregistrer' : 'Bloquer'}</button>`;
    UI.modal({
      title: editing ? 'Indisponibilité' : 'Bloquer un technicien', subtitle: 'Affiché en rouge « ABSENT » sur le planning', icon: 'ban', iconColor: '#ef4444', body, footer, cls: 'small',
      onMount(el, m) {
        if (ro) return;
        const f = el.querySelector('form');
        // durée précise : créneau de départ + nombre de créneaux (heure de fin affichée)
        const fillB = () => {
          const date = f.elements.date.value || b.date, tid = f.elements.techId.value;
          const sl = Store.daySlots(date, [tid], b.time ? [b.time] : []);
          if (!sl.includes(b.time)) b.time = sl[0] || '';
          f.elements.btime.innerHTML = sl.map(t => `<option value="${t}" ${t === b.time ? 'selected' : ''}>${U.tl(t)}</option>`).join('');
          const i0 = Math.max(0, sl.indexOf(b.time)), max = Math.max(1, sl.length - i0);
          if ((b.span || 1) > max) b.span = max;
          f.elements.bspan.innerHTML = Array.from({ length: max }, (_, k) => k + 1).map(n => `<option value="${n}" ${n === (b.span || 1) ? 'selected' : ''}>${n} créneau${n > 1 ? 'x' : ''} · jusqu'à ${U.tl(Cal.endTime(sl, i0, n))}</option>`).join('');
        };
        fillB();
        f.elements.btime.addEventListener('change', () => { b.time = f.elements.btime.value; fillB(); });
        f.elements.bspan.addEventListener('change', () => { b.span = +f.elements.bspan.value || 1; });
        f.elements.date.addEventListener('change', fillB); f.elements.techId.addEventListener('change', fillB);
        el.querySelectorAll('[data-p]').forEach(x => x.addEventListener('click', () => { b.period = x.dataset.p; el.querySelectorAll('[data-p]').forEach(y => y.classList.toggle('on', y === x)); el.querySelector('.blk-slots').hidden = b.period !== 'slots'; }));
        el.querySelectorAll('[data-r]').forEach(x => x.addEventListener('click', () => { b.reason = x.dataset.r; el.querySelectorAll('[data-r]').forEach(y => y.classList.toggle('on', y === x)); }));
        el.querySelector('[data-save]').addEventListener('click', async () => {
          b.techId = f.elements.techId.value; b.date = f.elements.date.value || b.date; b.note = f.elements.note.value.trim();
          if (b.period === 'slots') { b.time = f.elements.btime.value; b.span = +f.elements.bspan.value || 1; if (!b.time) return UI.toast('Choisissez une heure de début', 'warn'); }
          else { delete b.time; delete b.span; }
          const until = f.elements.until ? f.elements.until.value : b.date;
          const ops = [];
          if (editing) ops.push({ op: 'put', col: 'blocks', item: U.clone(b) });
          else {
            let d = b.date, guard = 0;
            const end = until && until >= b.date ? until : b.date;
            // durée précise sur plusieurs jours : mêmes heures chaque jour où ce créneau existe
            while (d <= end && guard++ < 120) { if (Cal.isWorkDay(d) && !H.get(d) && (b.period !== 'slots' || Store.daySlots(d, [b.techId]).includes(b.time) || d === b.date)) ops.push({ op: 'put', col: 'blocks', item: Object.assign(U.clone(b), { id: U.uid('b'), date: d, until: undefined }) }); d = U.addDays(d, 1); }
            if (!ops.length) return UI.toast('Aucun jour ouvré dans cette période', 'warn');
          }
          const per = Store.blockLabel(b);
          const ok = await Store.commit(ops, { log: { kind: 'block', text: `Blocage ${b.reason} (${per}) : ${Store.techName(b.techId)}, ${whenLabel(b.date)}${ops.length > 1 ? ` → ${whenLabel(until)} (${ops.length} j)` : ''}`, ref: { col: 'blocks', id: ops[0].item.id, date: b.date } } });
          if (ok) m.close();
        });
        const del = el.querySelector('[data-del]');
        if (del) del.addEventListener('click', async () => {
          m.close();
          await Store.commit([{ op: 'del', col: 'blocks', id: editing.id }], { log: { kind: 'delete', text: `Déblocage : ${Store.techName(editing.techId)}, ${whenLabel(editing.date)}` } });
          UI.toast('Technicien débloqué', 'success', { action: { label: 'Annuler', fn: Store.undo } });
        });
      }
    });
  };

  /* ---------------------------------------------------------------- créneau spécial (des lignes en plus pour certains techniciens) */
  Forms.xslot = (opts) => {
    opts = opts || {};
    const editing = opts.id ? (Store.db.extraSlots || []).find(x => x.id === opts.id) : null;
    const ro = !Store.can('edit');
    const day = opts.date || (G.App ? G.App.cur : U.today());
    const L = Cal.slotLen();
    const x = editing ? U.clone(editing) : { id: U.uid('x'), time: opts.time || '07:15', span: 1, techIds: opts.techId ? [opts.techId] : [], from: day, until: day, label: '' };
    // ce qu'on ouvre : matin, après-midi, journée, ou des heures précises. Un nouveau créneau posé un jour travaillé
    // le matin seulement (le vendredi, par défaut) propose d'emblée l'après-midi, et inversement.
    let kind = editing ? (Store.XSLOT_PERIODS[x.period] ? x.period : 'time') : ({ am: 'pm', pm: 'am' }[Cal.dayMode(day)] || 'time');
    if (!x.time) x.time = '07:15';
    const t1 = Store.xslotTimes(Object.assign({}, x, { period: undefined }));
    const end0 = U.minT(Math.min(24 * 60 - 1, U.tmin(t1[t1.length - 1] || x.time) + L));
    let many = x.until !== x.from;
    const dis = ro ? 'disabled' : '';
    const techs = Store.activeTechs().concat(Store.techs().filter(t => t.active === false && x.techIds.includes(t.id)));
    const kinds = [['am', 'Matin'], ['pm', 'Après-midi'], ['day', 'Journée'], ['time', 'Heures']];
    const body = `<form class="form" autocomplete="off">
      <p class="hint">${U.ic('clock')}<span>Ces créneaux s'ajoutent <b>uniquement</b> sur le planning des techniciens choisis (ex. le vendredi après-midi d'un seul technicien).</span></p>
      <div class="f-row"><label class="f-lbl">${U.ic('users')} Pour qui ?</label>
        <div class="tech-pick">${techs.map(t => `<button type="button" class="tp ${x.techIds.includes(t.id) ? 'on' : ''}" data-tid="${t.id}" style="--c:${t.color}" ${dis}><span class="av sm" style="--c:${t.color}">${esc(U.initials(t.name))}</span>${esc(t.name)}</button>`).join('')}</div></div>
      <div class="fld"><span>Quel créneau ?</span><div class="seg wide">${kinds.map(([k, l]) => `<button type="button" data-kind="${k}" class="${kind === k ? 'on' : ''}" ${dis}>${l}</button>`).join('')}</div></div>
      <div class="f-grid g2 xs-hours" ${kind === 'time' ? '' : 'hidden'}>
        <label class="fld"><span>De</span><input type="time" name="time" value="${esc(x.time)}" step="300" ${dis}></label>
        <label class="fld"><span>À</span><input type="time" name="end" value="${esc(end0)}" step="300" ${dis}></label>
      </div>
      <p class="muted xs-sum"></p>
      <label class="fld"><span>Libellé (facultatif)</span><input name="label" value="${esc(x.label || '')}" placeholder="ex. Astreinte, Soirée…" maxlength="30" ${dis}></label>
      <div class="fld"><span>Quand ?</span><div class="seg wide"><button type="button" data-many="0" class="${many ? '' : 'on'}" ${dis}>Ce jour seulement</button><button type="button" data-many="1" class="${many ? 'on' : ''}" ${dis}>Plusieurs jours</button></div></div>
      <div class="f-grid g2">
        <label class="fld"><span class="xs-from">${many ? 'À partir du' : 'Le'}</span><input type="date" name="from" value="${esc(x.from)}" ${dis}></label>
        <label class="fld xs-until" ${many ? '' : 'hidden'}><span>Jusqu'au (inclus) — vide = sans fin</span><input type="date" name="until" value="${esc(many ? (x.until || '') : '')}" ${dis}></label>
      </div>
    </form>`;
    const footer = ro ? `<span class="grow"></span><button class="btn primary" data-close>Fermer</button>`
      : `${editing ? `<button class="btn danger ghost" data-del>${U.ic('trash')} Supprimer le créneau</button>` : ''}<span class="grow"></span><button class="btn ghost" data-close>Annuler</button><button class="btn primary" data-save>${U.ic('check')} ${editing ? 'Enregistrer' : 'Ajouter le créneau'}</button>`;
    UI.modal({
      title: editing ? 'Créneau spécial' : 'Ajouter un créneau spécial', subtitle: 'Pour certains techniciens seulement', icon: 'clock', body, footer, cls: 'small',
      onMount(el, m) {
        const f = el.querySelector('form');
        /** le créneau tel qu'il est saisi : { period } ou { time, span } ; null si les heures sont incohérentes */
        const draft = () => {
          if (kind !== 'time') return { period: kind };
          const a = f.elements.time.value, b = f.elements.end.value;
          if (!/^\d{2}:\d{2}$/.test(a)) return null;
          if (!/^\d{2}:\d{2}$/.test(b)) return { time: a, span: 1 };
          if (U.tmin(b) <= U.tmin(a)) return null;
          return { time: a, span: Math.min(12, Math.ceil((U.tmin(b) - U.tmin(a)) / L)) };
        };
        const showSum = () => {
          const d = draft(), t = d ? Store.xslotTimes(d) : [];
          el.querySelector('.xs-sum').textContent = t.length ? `${t.length > 1 ? t.length + ' créneaux' : '1 créneau'} : ${t.map(U.tl).join(', ')}` : "L'heure de fin doit être après l'heure de début";
        };
        showSum();
        if (ro) return;
        el.querySelectorAll('.tp').forEach(b => b.addEventListener('click', () => {
          const id = b.dataset.tid, i = x.techIds.indexOf(id);
          if (i >= 0) x.techIds.splice(i, 1); else x.techIds.push(id);
          b.classList.toggle('on', x.techIds.includes(id));
        }));
        el.querySelectorAll('[data-kind]').forEach(b => b.addEventListener('click', () => {
          kind = b.dataset.kind;
          el.querySelectorAll('[data-kind]').forEach(y => y.classList.toggle('on', y === b));
          el.querySelector('.xs-hours').hidden = kind !== 'time';
          showSum();
        }));
        ['time', 'end'].forEach(n => f.elements[n].addEventListener('input', showSum));
        el.querySelectorAll('[data-many]').forEach(b => b.addEventListener('click', () => {
          many = b.dataset.many === '1';
          el.querySelectorAll('[data-many]').forEach(y => y.classList.toggle('on', y === b));
          el.querySelector('.xs-until').hidden = !many; el.querySelector('.xs-from').textContent = many ? 'À partir du' : 'Le';
        }));
        el.querySelector('[data-save]').addEventListener('click', async () => {
          const d = draft();
          if (!x.techIds.length) return UI.toast('Choisissez au moins un technicien', 'warn');
          if (!d) return UI.toast(/^\d{2}:\d{2}$/.test(f.elements.time.value) ? "L'heure de fin doit être après l'heure de début" : "Indiquez l'heure du créneau", 'warn');
          delete x.period; delete x.time; delete x.span;
          Object.assign(x, d);
          x.label = f.elements.label.value.trim();
          x.from = f.elements.from.value || day; x.until = many ? (f.elements.until.value || '') : x.from;
          if (x.until && x.until < x.from) return UI.toast('La date de fin est avant la date de début', 'warn');
          // il faut que le créneau ajoute au moins une ligne un des jours concernés (une semaine suffit : la grille se répète)
          const times = Store.xslotTimes(x), days = [];
          for (let dd = x.from, i = 0; i < 7 && (!x.until || dd <= x.until); i++, dd = U.addDays(dd, 1)) if (Cal.isWorkDay(dd)) days.push(dd);
          if (!days.length) return UI.toast(many ? 'Aucun jour travaillé sur cette période' : `Le ${U.dayLong(x.from).toLowerCase()} n'est pas un jour travaillé (réglage dans Administration › Jours travaillés)`, 'warn');
          if (!days.some(dd => { const n = new Set(Cal.slotsFor(dd)); return times.some(t => !n.has(t)); })) {
            const what = { am: 'Le matin est déjà travaillé par', pm: "L'après-midi est déjà travaillé par", day: 'La journée est déjà travaillée par' }[x.period]
              || (times.length > 1 ? 'Ces heures sont déjà des créneaux normaux pour' : `${U.tl(x.time)} est déjà un créneau normal pour`);
            return UI.toast(`${what} tout le monde ${many ? 'ces jours-là' : 'ce jour-là'}`, 'warn');
          }
          const lbl = Store.xslotLabel(x).toLowerCase();
          const when = x.until === x.from ? whenLabel(x.from) : `du ${whenLabel(x.from)}${x.until ? ' au ' + whenLabel(x.until) : ' (sans fin)'}`;
          const ok = await Store.commit([{ op: 'put', col: 'extraSlots', item: U.clone(x) }], { log: { kind: editing ? 'edit' : 'create', text: `${editing ? 'Créneau spécial modifié' : 'Créneau spécial ajouté'} : ${lbl}${x.label ? ' (' + x.label + ')' : ''} — ${techNames(x.techIds)}, ${when}`, ref: { col: 'extraSlots', id: x.id, date: x.from } } });
          if (ok) { m.close(); UI.toast('Créneau spécial enregistré', 'success', { action: { label: 'Annuler', fn: Store.undo } }); }
        });
        const del = el.querySelector('[data-del]');
        if (del) del.addEventListener('click', async () => {
          const lbl = Store.xslotLabel(editing).toLowerCase();
          if (!(await UI.confirm(`Supprimer le créneau spécial « <b>${esc(lbl)}</b> » (${esc(techNames(editing.techIds))}) ?<br><small>Les rendez-vous déjà posés sur ces créneaux restent affichés.</small>`, { danger: true, ok: 'Supprimer' }))) return;
          m.close();
          const ok = await Store.commit([{ op: 'del', col: 'extraSlots', id: editing.id }], { log: { kind: 'delete', text: `Créneau spécial supprimé : ${lbl} — ${techNames(editing.techIds)}` } });
          if (ok) UI.toast('Créneau spécial supprimé', 'info', { action: { label: 'Annuler', fn: Store.undo } });
        });
      }
    });
  };

  /* ================================================================ actions */
  Actions.deleteItem = async id => {
    const it = Store.db.interventions.find(x => x.id === id); if (!it) return;
    if (!(await UI.confirm(`Supprimer l'intervention <b>${esc(desc(it))}</b><br><small>${esc(techNames(it.techIds))} · ${U.fmtLong(it.date)} à ${U.tl(it.time)}</small>`, { danger: true, ok: 'Supprimer' }))) return;
    const ok = await Store.commit([{ op: 'del', col: 'interventions', id }], { log: { kind: 'delete', text: `Suppression : ${desc(it)} — ${techNames(it.techIds)}, ${whenLabel(it.date, it.time)}`, ref: { col: 'interventions', id, date: it.date } } });
    if (ok) UI.toast('Intervention supprimée', 'info', { action: { label: 'Annuler', fn: Store.undo } });
  };
  Actions.deleteDeco = async id => {
    const d = Store.db.decos.find(x => x.id === id); if (!d) return;
    if (!(await UI.confirm(`Supprimer <b>${esc(d.name || d.address)}</b> (${esc(Store.decoType(d.type).label)}) ?`, { danger: true, ok: 'Supprimer' }))) return;
    const ok = await Store.commit([{ op: 'del', col: 'decos', id }], { log: { kind: 'delete', text: `Suppression ${Store.decoType(d.type).label} : ${d.name || d.address} — ${Store.techName(d.techId)}, ${whenLabel(d.date)}` } });
    if (ok) UI.toast('Élément supprimé', 'info', { action: { label: 'Annuler', fn: Store.undo } });
  };
  Actions.patchItem = async (id, patch, text) => {
    const it = Store.db.interventions.find(x => x.id === id); if (!it) return;
    const next = Object.assign(U.clone(it), patch);
    G.App.markFlash(id);
    await Store.commit([{ op: 'put', col: 'interventions', item: next }], { log: { kind: 'edit', text: text || `Modification : ${desc(next)}`, ref: { col: 'interventions', id, date: next.date } } });
  };
  Actions.resize = async (id, span) => {
    const it = Store.db.interventions.find(x => x.id === id); if (!it || it.span === span) { G.App.render(); return; }
    const before = new Set(Forms.blocksFor(it).filter(x => x.hit).map(x => x.bk.id));
    if (!(await Forms.confirmBlocks(Object.assign(U.clone(it), { span }), before))) { G.App.render(); return; }
    await Actions.patchItem(id, { span }, `Durée modifiée : ${desc(it)} → ${span} créneau${span > 1 ? 'x' : ''}`);
  };
  /** Déplacement par glisser-déposer. Un rendez-vous en duo se déplace pour TOUS ses techniciens. */
  Actions.moveItem = async (id, srcTech, target, copy) => {
    const it = Store.db.interventions.find(x => x.id === id); if (!it) return;
    const hol = H.get(target.date);
    if (target.hol || hol) { UI.toast(`${hol ? hol.icon + ' ' + esc(hol.name) + ' : ' : ''}jour férié bloqué pour tout le monde`, 'warn'); G.App.render(); return; }
    const mode = Cal.dayMode(target.date);
    const special = target.tech && Store.extraTimesOn(target.date, [target.tech]).has(target.time);
    if (target.off || (!special && (mode === 'off' || (mode === 'am' && !Cal.isAM(target.time)) || (mode === 'pm' && Cal.isAM(target.time))))) { UI.toast('Créneau non travaillé (ex. vendredi après-midi)', 'warn'); G.App.render(); return; }
    const next = U.clone(it);
    let techIds = it.techIds.slice();
    if (target.tech && srcTech && target.tech !== srcTech) {
      if (techIds.includes(target.tech)) { if (!copy) UI.toast(`${Store.techName(target.tech)} est déjà sur ce rendez-vous : seul l'horaire change`, 'info'); }
      else techIds = techIds.map(t => (t === srcTech ? target.tech : t));
    } else if (target.tech && !srcTech && !techIds.includes(target.tech)) techIds = [target.tech];
    next.techIds = Array.from(new Set(techIds));
    next.date = target.date; next.time = target.time;
    const slots = Store.daySlots(next.date, next.techIds, [next.time]);
    next.span = Math.max(1, Math.min(it.span || 1, slots.length - slots.indexOf(next.time)));
    if (copy) { next.id = U.uid('i'); delete next.createdAt; delete next.createdBy; next.status = Store.db.settings.defaultStatus || 'planifie'; next.procable = false; }
    if (!copy && next.date === it.date && next.time === it.time && next.techIds.join() === it.techIds.join()) return;
    if (!(await Forms.confirmBlocks(next))) { G.App.render(); return; }
    const conf = Forms.conflicts(next, copy ? null : id).filter(c => !c.blk && (c.lvl !== 'bad' || !/férié/.test(c.txt)));
    const duo = next.techIds.length > 1;
    G.App.markFlash(next.id);
    const ok = await Store.commit([{ op: 'put', col: 'interventions', item: next }], {
      log: { kind: copy ? 'create' : 'move', text: `${copy ? 'Copie' : 'Déplacement'} : ${desc(it)} — ${techNames(it.techIds)} ${whenLabel(it.date, it.time)} → ${techNames(next.techIds)} ${whenLabel(next.date, next.time)}`, ref: { col: 'interventions', id: next.id, date: next.date } }
    });
    if (!ok) return;
    const msg = `${copy ? 'Copié' : 'Déplacé'} : <b>${esc(desc(it))}</b> → ${esc(techNames(next.techIds))}, ${whenLabel(next.date, next.time)}${duo && !copy ? ' <span class="pill duo-p">duo : déplacé pour les 2</span>' : ''}`;
    UI.toast(msg + (conf.length ? `<br><small>⚠ ${esc(conf[0].txt)}</small>` : ''), conf.length ? 'warn' : 'success', { html: true, action: { label: 'Annuler', fn: Store.undo } });
  };
  Actions.moveDeco = async (id, target, copy) => {
    const d = Store.db.decos.find(x => x.id === id); if (!d) return;
    if (target.hol || H.get(target.date)) return UI.toast('Jour férié bloqué', 'warn');
    if (!Cal.isWorkDay(target.date)) return UI.toast('Jour non travaillé', 'warn');
    if (!copy && d.techId === target.tech && d.date === target.date) return;
    const next = Object.assign(U.clone(d), { techId: target.tech, date: target.date, order: Store.decosOn(target.date, target.tech).length + 1 });
    if (copy) { next.id = U.uid('d'); delete next.createdAt; }
    G.App.markFlash(next.id);
    const ok = await Store.commit([{ op: 'put', col: 'decos', item: next }], { log: { kind: 'move', text: `${copy ? 'Copie' : 'Déplacement'} ${Store.decoType(d.type).label} : ${d.name || d.address} → ${Store.techName(next.techId)}, ${whenLabel(next.date)}`, ref: { col: 'decos', id: next.id, date: next.date } } });
    if (ok) { UI.toast('Déco/Reco déplacé', 'success', { action: { label: 'Annuler', fn: Store.undo } }); }
  };
  /** menu contextuel (clic droit) d'une intervention */
  Actions.itemMenu = (id, point) => {
    const it = Store.db.interventions.find(x => x.id === id); if (!it) return;
    const s = Store.db.settings; const can = Store.can('edit');
    const items = [
      { head: esc(desc(it)) },
      { label: can ? 'Modifier…' : 'Voir le détail', icon: can ? 'edit' : 'eye', fn: () => Forms.item({ id }) },
      can && { label: 'Dupliquer…', icon: 'copy', fn: () => Forms.item({ date: it.date, time: it.time, techIds: it.techIds.slice(), _copy: it }) },
      can && { sep: true },
      can && { label: it.urgent ? 'Retirer « urgente »' : 'Marquer URGENTE', icon: 'zap', fn: () => Actions.patchItem(id, { urgent: !it.urgent }, `${it.urgent ? 'Urgence retirée' : 'Marquée URGENTE'} : ${desc(it)}`) },
      can && { label: 'Saisie dans Procable', swatch: Store.PROCABLE_COLOR, checked: !!it.procable, fn: () => Actions.patchItem(id, { procable: !it.procable }, `${it.procable ? 'Saisie Procable retirée' : 'Saisie dans Procable'} : ${desc(it)}`) },
      ...(can ? s.statuses.map(x => ({ label: x.label, swatch: x.color || 'var(--panel)', checked: it.status === x.code, fn: () => Actions.patchItem(id, { status: x.code }, `Statut « ${x.label} » : ${desc(it)}`) })) : []),
      { sep: true },
      (it.address || it.commune) && { label: 'Itinéraire (Google Maps)', icon: 'nav', fn: () => window.open(U.mapsUrl(it.address, it.commune), '_blank', 'noopener') },
      can && { label: 'Supprimer', icon: 'trash', danger: true, fn: () => Actions.deleteItem(id) }
    ];
    UI.menu(point, items);
  };

  G.Forms = Forms; G.Actions = Actions;
})(window);
