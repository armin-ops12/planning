/* PlanTech — vues de planification : Planning (semaine), Jour (dispatch), Emploi du temps (style ENT) */
(function (G) {
  'use strict';
  const U = G.U, Cal = G.Cal, H = G.H, Store = G.Store;
  const esc = U.esc;
  const Views = G.Views = G.Views || {};

  /* ---------------------------------------------------------------- disposition en couloirs (chevauchements) */
  function layoutLanes(evts) {
    evts.sort((a, b) => a.s - b.s || (b.e - b.s) - (a.e - a.s));
    let cluster = [], end = -1, lanes = [];
    const fin = () => { const n = cluster.reduce((m, x) => Math.max(m, x.lane + 1), 1); cluster.forEach(x => { x.lanes = n; }); };
    for (const ev of evts) {
      if (cluster.length && ev.s >= end) { fin(); cluster = []; lanes = []; end = -1; }
      let l = lanes.findIndex(e => e <= ev.s);
      if (l < 0) { l = lanes.length; lanes.push(ev.e); } else lanes[l] = ev.e;
      ev.lane = l; cluster.push(ev); end = Math.max(end, ev.e);
    }
    if (cluster.length) fin();
    return evts;
  }

  const typeChip = (code, small) => { const t = Store.type(code); return `<span class="tchip ${small ? 'sm' : ''}" style="--ty:${t.color}" data-tip="${esc(t.label)}">${esc(t.code)}</span>`; };
  Views.typeChip = typeChip;
  const avatar = (t, cls) => t ? `<span class="av ${cls || ''}" style="--c:${t.color}" data-tip="${esc(t.name)}">${esc(U.initials(t.name))}</span>` : '';
  Views.avatar = avatar;

  /* ---------------------------------------------------------------- rendu d'un élément planifié */
  function itemHtml(it, o, ev) {
    const canEdit = Store.can('edit');
    const ty = Store.type(it.type), fill = Store.itemFill(it);
    const partners = it.techIds.filter(t => t !== o.techId).map(Store.tech).filter(Boolean);
    const duo = it.techIds.length > 1;
    const city = Store.cityTag(it), ab = city.ab;
    const span = ev.e - ev.s;
    const cls = ['it', 'st-' + it.status, it.urgent ? 'urgent' : '', fill.urgFill ? 'urg-fill' : '', it.procable ? 'procable' : '', duo ? 'duo' : '', span > 1 ? 'multi' : 's1', G.App.isFlash(it.id) ? 'flash' : ''].join(' ');
    const style = `${Cal.posVars(o.slots, ev.s, span)};--l:${ev.lane};--ln:${ev.lanes};--sc:${fill.bg || 'var(--cell)'};--si:${fill.ink || 'var(--text)'};--ty:${ty.color}`;
    const attrs = `data-id="${it.id}" data-kind="it" data-ty="${esc(it.type)}" data-hc="${it.id}" data-action="open-item" ${canEdit ? `data-drag="it" data-src-tech="${o.techId || ''}"` : ''}`;
    // Plusieurs techniciens : au plus 2 pastilles (« LO GA », ou « LO +5 ») pour laisser la place au nom ; la liste complète
    // est dans l'infobulle et dans la fiche au survol.
    const names = partners.map(p => p.name);
    const withAll = !names.length ? '' : names.length === 1 ? 'Duo avec ' + names[0] : 'Avec ' + names.slice(0, -1).join(', ') + ' et ' + names[names.length - 1];
    const withShort = names.length <= 2 ? names.join(', ') : `${names.slice(0, 2).join(', ')} +${names.length - 2}`;
    const shown = partners.length > 2 ? partners.slice(0, 1) : partners, more = partners.length - shown.length;
    const duoB = duo ? `<span class="duo-b" data-tip="${esc(withAll)}">${shown.map(p => `<i style="--c:${p.color}">${esc(U.initials(p.name))}</i>`).join('')}${more ? `<i class="more">+${more}</i>` : ''}</span>` : '';
    const rs = canEdit ? '<span class="rs" data-resize></span>' : '';
    const end = Cal.endTime(o.slots, ev.s, span);
    let inner;
    if (o.variant === 'plan') {
      inner = `<span class="c-v">${esc(city.v)}</span><span class="c-n">${duoB}<span class="n-t">${esc(it.name)}</span></span><span class="c-a"><span class="a-t">${esc(it.address)}</span>${ab ? `<em class="cm" data-tip="${esc(it.commune)}">${ab}</em>` : ''}</span><span class="c-t"><b>${esc(it.type)}</b></span>`;
    } else if (o.variant === 'day') {
      inner = `<div class="d-top">${typeChip(it.type)}<span class="d-v">${esc(city.v)}</span><span class="d-time">${U.tl(it.time)}–${U.tl(end)}</span></div>
        <div class="d-name">${esc(it.name)}</div>
        <div class="d-addr">${U.ic('pin')}<span>${esc(it.address)}</span>${ab ? `<em class="cm">${ab}</em>` : ''}</div>
        ${duo ? `<div class="d-duo" data-tip="${esc(withAll)}">${U.ic('users')} avec ${esc(withShort)}</div>` : ''}
        ${it.notes && span > 1 ? `<div class="d-notes">${esc(it.notes)}</div>` : ''}`;
    } else {
      // rendez-vous d'un seul créneau : le type passe à droite de l'heure pour laisser la place à l'adresse
      inner = `<div class="e-top"><span class="e-time">${U.tl(it.time)} – ${U.tl(end)}</span><span class="e-tch">${duo ? `<span class="e-duo-i" data-tip="${esc(withAll)}">${U.ic('users')}</span>` : ''}${typeChip(it.type, true)}</span></div>
        <div class="e-name">${esc(it.name || it.address)}</div>
        <div class="e-addr">${esc(it.address)}${it.commune ? ' · ' + esc(it.commune) : ''}</div>
        <div class="e-foot">${typeChip(it.type, true)}<span class="e-lbl">${esc(ty.label)}</span>${duo ? `<span class="e-duo" data-tip="${esc(withAll)}">${U.ic('users')}${esc(withShort)}</span>` : ''}</div>`;
    }
    return `<div class="${cls} v-${o.variant}" ${attrs} style="${style}">${inner}${rs}</div>`;
  }
  function blockHtml(b, o, ev) {
    const per = U.cap(Store.blockLabel(b));
    const style = `${Cal.posVars(o.slots, ev.s, ev.e - ev.s)};--l:${ev.lane};--ln:${ev.lanes}`;
    const inner = o.variant === 'plan'
      ? `<span class="c-v">${U.ic('ban')}</span><span class="c-n"><span class="n-t">ABSENT</span></span><span class="c-a"><span class="a-t">${esc(b.reason)}${b.note ? ' · ' + esc(b.note) : ''}</span></span><span class="c-t"><b>ABS</b></span>`
      : `<div class="b-in">${U.ic('ban')}<b>ABSENT</b><span>${esc(b.reason)} · ${per}${b.note ? ' — ' + esc(b.note) : ''}</span></div>`;
    return `<div class="blk v-${o.variant}" data-action="open-block" data-id="${b.id}" data-tip="${esc(b.reason)} (${per}) — cliquer pour modifier" style="${style}">${inner}</div>`;
  }
  function holHtml(h, o, ev) {
    const style = `${Cal.posVars(o.slots, 0, o.slots.length)};--l:${ev.lane};--ln:${ev.lanes}`;
    return `<div class="hol-ov v-${o.variant}" style="${style}"><span class="h-ic">${h.icon}</span><b>${esc(h.name)}</b><span class="h-sub">FÉRIÉ · ABSENT</span></div>`;
  }

  /** Colonne de créneaux d'un technicien pour un jour. o = {techId, date, slots, items, blocks, hol, variant, off:Set} */
  Views.slotsBlock = o => {
    const canEdit = Store.can('edit');
    const evts = [];
    o.items.forEach(it => { const i = o.slots.indexOf(it.time); if (i < 0) return; evts.push({ k: 'it', it, s: i, e: i + Math.max(1, Math.min(it.span || 1, o.slots.length - i)) }); });
    o.blocks.forEach(b => { const r = Cal.blockRange(o.slots, b); if (r) evts.push({ k: 'blk', b, s: r[0], e: r[0] + r[1] }); });
    if (o.hol) evts.push({ k: 'hol', s: 0, e: o.slots.length });
    layoutLanes(evts);
    const pm = Cal.pmIndex(o.slots);
    let h = `<div class="slots v-${o.variant} ${o.hol ? 'is-hol' : ''}" data-tech="${o.techId}" data-date="${o.date}">`;
    o.slots.forEach((t, i) => {
      const off = o.off && o.off.has(t);
      const ok = canEdit && !o.hol && !off;
      h += `<div class="slot ${i === pm && pm > 0 ? 'pm1' : ''} ${off ? 'off' : ''} ${ok ? 'can' : ''} ${o.special && o.special.has(t) && !off ? 'xs' : ''}" data-drop="slot" data-tech="${o.techId}" data-date="${o.date}" data-time="${t}"${o.hol ? ' data-hol="1"' : ''}${off ? ' data-off="1"' : ''}${ok ? ' data-action="new-at"' : ''}>${o.variant !== 'plan' ? `<span class="sl-t">${U.tl(t)}</span>` : ''}</div>`;
    });
    evts.forEach(ev => { h += ev.k === 'it' ? itemHtml(ev.it, o, ev) : ev.k === 'blk' ? blockHtml(ev.b, o, ev) : holHtml(o.hol, o, ev); });
    if (o.date === U.today()) {
      const nm = U.nowMin(), L = Cal.slotLen();
      const i = o.slots.findIndex(t => nm >= U.tmin(t) && nm < U.tmin(t) + L);
      if (i >= 0) h += `<div class="now-line" style="--i:${(i + (nm - U.tmin(o.slots[i])) / L).toFixed(3)};--g0:${i >= pm && pm > 0 ? 1 : 0}"><i></i></div>`;
    }
    return h + '</div>';
  };
  /** colonne des heures ; special = Map heure → créneau spécial (cliquable pour le modifier) */
  Views.timesCol = (slots, special) => { const pm = Cal.pmIndex(slots); return `<div class="times">${slots.map((t, i) => { const x = special && special.get(t); return `<div class="tl ${i === pm && pm > 0 ? 'pm1' : ''} ${x ? 'xs' : ''}"${x ? ` data-action="open-xslot" data-id="${x.id}" data-tip="Créneau spécial${x.label ? ' « ' + esc(x.label) + ' »' : ''} (${esc(Store.xslotLabel(x).toLowerCase())}) : ${esc(x.techIds.map(Store.techName).join(', '))} — cliquer pour modifier"` : ''}>${U.tl(t)}</div>`; }).join('')}</div>`; };
  /** créneaux spéciaux d'un jour pour ces techniciens, par heure */
  Views.specialMap = (date, techIds) => Store.extraTimesOn(date, techIds);

  function decoRow(d) {
    const canEdit = Store.can('edit');
    const t = Store.decoType(d.type), st = Store.status(d.status), city = Store.cityTag(d);
    return `<div class="deco-row st-${d.status} ${G.App.isFlash(d.id) ? 'flash' : ''}" data-id="${d.id}" data-kind="deco" data-hc="${d.id}" data-action="open-deco" ${canEdit ? 'data-drag="deco"' : ''} style="--sc:${st.color || 'var(--cell)'};--si:${st.color ? U.ink(st.color) : 'var(--text)'};--ty:${t.color}">
      <span class="c-v">${esc(city.v)}</span><span class="c-a"><span class="a-t">${esc(d.address || d.name)}</span></span><span class="c-n"><span class="n-t">${d.address ? esc(d.name) : ''}</span></span><span class="c-t"><b>${esc(t.short || t.code)}</b></span></div>`;
  }
  Views.decoRow = decoRow;

  /* ================================================================ PLANNING (vue semaine, fidèle à l'original) */
  function weekBanner(days) {
    const hols = days.map(d => H.get(d) && { d, h: H.get(d) }).filter(Boolean);
    if (!hols.length) return '';
    return `<div class="wk-banner">${hols.map(x => `<span class="hb">${x.h.icon} <b>${U.dayLong(x.d)} ${U.dm(x.d)}</b> · ${esc(x.h.name)} — journée bloquée pour tous les techniciens</span>`).join('')}</div>`;
  }
  Views.weekBanner = weekBanner;

  function techCard(t, days) {
    const canEdit = Store.can('edit');
    const showDeco = Store.prefs.showDeco;
    let nIt = 0, nDone = 0, nDeco = 0, nUrg = 0;
    const rows = days.map(d => {
      const hol = H.get(d);
      const items = Store.itemsOn(d, t.id), blocks = Store.blocksOn(d, t.id), decos = Store.decosOn(d, t.id);
      nIt += items.length; nDone += items.filter(i => i.status === 'realise' || i.status === 'valide').length; nDeco += decos.length; nUrg += items.filter(i => i.urgent).length;
      const slots = Store.daySlots(d, [t.id]);
      const special = Views.specialMap(d, [t.id]);
      const isToday = d === U.today();
      const fill = Math.max(0, slots.length - 1 - decos.length);
      return `<div class="drow ${hol ? 'is-hol' : ''} ${isToday ? 'is-today' : ''}" style="--ns:${slots.length}">
        <div class="dlabel"><b>${U.dayShort(d)}</b><span>${U.dm(d)}</span>${canEdit && !hol ? `<button class="blk-btn" data-action="block" data-tech="${t.id}" data-date="${d}" data-tip="Bloquer ${esc(t.name)} (absence, congé, quelques heures…)">${U.ic('ban')}<span>Bloquer</span></button><button class="blk-btn xs-btn" data-action="xslot-new" data-tech="${t.id}" data-date="${d}" data-tip="Créneau spécial pour ${esc(t.name)} : une heure, un après-midi, une journée…">${U.ic('clock')}<span>Créneau</span></button>` : ''}</div>
        <div class="dmain">${Views.timesCol(slots, special)}${Views.slotsBlock({ techId: t.id, date: d, slots, items, blocks, hol, variant: 'plan', special: new Set(special.keys()) })}</div>
        ${showDeco ? `<div class="ddeco ${hol ? 'is-hol' : ''}" data-drop="deco" data-tech="${t.id}" data-date="${d}"${hol ? ' data-hol="1"' : ''}>
          ${canEdit && !hol ? `<button class="deco-add" data-action="deco-new" data-tech="${t.id}" data-date="${d}">${U.ic('plus')} Ajout</button>` : `<div class="deco-add ro">${hol ? esc(hol.name) : ''}</div>`}
          ${decos.map(decoRow).join('')}${'<div class="deco-row dr-empty">–</div>'.repeat(fill)}
        </div>` : ''}
      </div>`;
    }).join('');
    const pct = nIt ? Math.round(nDone / nIt * 100) : 0;
    return `<section class="tcard" style="--tc:${t.color}" data-tech="${t.id}">
      <header class="tcard-h">
        ${avatar(t, 'lg')}
        <div class="tn"><small><span class="tm">${esc(t.team || '')}</span>${t.external ? `<span class="ext" data-tip="${esc(t.company || 'Prestataire')} — accès en lecture seule">${U.ic('lock')}<span>${esc(t.company || 'Prestataire')}</span></span>` : ''}</small><b data-tip="${esc(t.name)}">${esc(t.name)}</b></div>
        <div class="tc-stats">
          <span class="st" data-tip="Rendez-vous de la semaine"><b>${nIt}</b><small>rdv</small></span>
          ${showDeco ? `<span class="st" data-tip="Déco / Reco / Autre"><b>${nDeco}</b><small>déco</small></span>` : ''}
          ${nUrg ? `<span class="st u" data-tip="Urgentes"><b>${nUrg}</b><small>${U.ic('zap')}</small></span>` : ''}
          <span class="ring" style="--p:${pct}" data-tip="${pct}% réalisés"><i></i></span>
        </div>
        <button class="btn icon sm ghost" data-action="edt-of" data-tech="${t.id}" data-tip="Emploi du temps de ${esc(t.name)}">${U.ic('edt')}</button>
      </header>
      <div class="tgrid">
        <div class="thead"><div></div><div class="th-main"><span class="h-h">Heure</span><span class="h-v">V</span><span class="h-n">Nom/S</span><span class="h-a">Adresse</span><span class="h-t">Type</span></div>${showDeco ? '<div class="th-deco"><span class="h-v">V</span><span class="h-a">Adresse/S</span><span class="h-n">Nom</span><span class="h-t">Type</span></div>' : ''}</div>
        ${rows}
      </div>
    </section>`;
  }

  Views.planning = {
    id: 'planning', label: 'Planning', icon: 'grid', key: '1',
    render() {
      const mon = U.monday(G.App.cur), days = Cal.weekDays(mon), techs = Store.visibleTechs();
      const p = Store.prefs;
      if (!techs.length) return `<div class="view v-planning"><div class="empty">${U.ic('users')}<h3>Aucun technicien affiché</h3><p>Réaffichez des techniciens via « Affichage ».</p></div></div>`;
      return `<div class="view v-planning ${p.fit ? 'fit' : ''}">${weekBanner(days)}<div class="board ${p.showDeco ? '' : 'no-deco'}" data-cols="${p.boardCols}">${techs.map(t => techCard(t, days)).join('')}</div></div>`;
    },
    after() { G.App.fitPlanning(); }
  };

  /* ================================================================ JOUR (dispatch : tous les techniciens côte à côte) */
  Views.jour = {
    id: 'jour', label: 'Jour', icon: 'cols', key: '2',
    render() {
      const d = G.App.cur, mon = U.monday(d), days = Cal.weekDays(mon), techs = Store.visibleTechs();
      const hol = H.get(d);
      const all = Store.itemsOn(d);
      const slots = Store.daySlots(d, techs.map(t => t.id));
      const special = Views.specialMap(d, techs.map(t => t.id));
      const canEdit = Store.can('edit');
      const tabs = days.map(x => { const n = Store.itemsOn(x).length; const h = H.get(x); return `<button class="dtab ${x === d ? 'on' : ''} ${h ? 'hol' : ''} ${x === U.today() ? 'today' : ''}" data-action="goto-day" data-date="${x}"><b>${U.dayShort(x)}</b><span>${U.dm(x)}</span><i>${h ? h.icon : n}</i></button>`; }).join('');
      const cols = techs.map(t => {
        const items = Store.itemsOn(d, t.id), blocks = Store.blocksOn(d, t.id), decos = Store.decosOn(d, t.id);
        // lignes qui n'existent que pour d'autres techniciens (créneau spécial…) : grisées ici
        const own = new Set(Store.daySlots(d, [t.id])), off = new Set(slots.filter(x => !own.has(x)));
        const mine = Views.specialMap(d, [t.id]);
        return `<div class="dg-col" style="--tc:${t.color}">
          <div class="dg-h">${avatar(t)}<div class="tn"><b>${esc(t.name)}</b><small>${esc(t.team || '')}</small></div><span class="grow"></span><span class="cnt">${items.length}</span>
            ${canEdit && !hol ? `<button class="btn icon xs ghost" data-action="xslot-new" data-tech="${t.id}" data-date="${d}" data-tip="Ajouter un créneau spécial">${U.ic('clock')}</button><button class="btn icon xs ghost" data-action="block" data-tech="${t.id}" data-date="${d}" data-tip="Bloquer">${U.ic('ban')}</button>` : ''}</div>
          ${Views.slotsBlock({ techId: t.id, date: d, slots, items, blocks, hol, variant: 'day', off, special: new Set(mine.keys()) })}
          <div class="dg-deco ${hol ? 'is-hol' : ''}" data-drop="deco" data-tech="${t.id}" data-date="${d}"${hol ? ' data-hol="1"' : ''}>
            <div class="dg-deco-h">Déco / Reco / Autre${canEdit && !hol ? `<button class="btn icon xs ghost" data-action="deco-new" data-tech="${t.id}" data-date="${d}" data-tip="Ajouter">${U.ic('plus')}</button>` : ''}</div>
            ${decos.map(decoRow).join('') || '<div class="dg-none">—</div>'}
          </div>
        </div>`;
      }).join('');
      return `<div class="view v-jour">
        <div class="day-head"><div class="dtabs">${tabs}</div>
          <h2>${U.cap(U.fmtLong(d))}${hol ? ` <span class="pill hol">${hol.icon} ${esc(hol.name)} — férié</span>` : ''}</h2>
          <div class="day-kpi"><span><b>${all.length}</b> rendez-vous</span><span><b>${all.filter(i => i.urgent).length}</b> urgent(s)</span><span><b>${Store.decosOn(d).length}</b> déco/reco</span></div></div>
        <div class="day-grid" style="--nt:${techs.length}">
          <div class="dg-times"><div class="dg-h sp"></div>${Views.timesCol(slots, special)}</div>
          ${cols}
        </div></div>`;
    }
  };

  /* ================================================================ EMPLOI DU TEMPS (style ENT / Pronote / Mon Bureau Numérique) */
  Views.edt = {
    id: 'edt', label: 'Emploi du temps', icon: 'edt', key: '3',
    tech() {
      const want = G.App.edtTech || Store.prefs.edtTech;
      const ok = Store.allowedTechIds(), w = Store.tech(want);
      return (w && (!ok || ok.has(w.id)) ? w : null) || Store.findUserTech() || Store.activeTechs()[0] || null;
    },
    render() {
      const t = this.tech();
      if (!t) return '<div class="view"><div class="empty"><h3>Aucun technicien</h3></div></div>';
      const mon = U.monday(G.App.cur), days = Cal.weekDays(mon);
      const extra = []; days.forEach(d => Store.daySlots(d, [t.id]).forEach(x => extra.push(x)));
      const slots = Array.from(new Set(Cal.allSlots().concat(extra))).sort((a, b) => U.tmin(a) - U.tmin(b));
      const ro = Store.user.role === 'tech';
      // un prestataire peut passer d'un emploi du temps à l'autre parmi les plannings qu'il a le droit de voir
      const techs = Store.activeTechs().length > 1 || !ro ? Store.activeTechs() : [];
      const { week } = U.isoWeek(mon);
      let total = 0;
      const cols = days.map(d => {
        const hol = H.get(d);
        const items = Store.itemsOn(d, t.id); total += items.length;
        const worked = new Set(Store.daySlots(d, [t.id]));
        const off = new Set(slots.filter(x => !worked.has(x)));
        return `<div class="edt-col ${hol ? 'hol' : ''} ${d === U.today() ? 'today' : ''}">${Views.slotsBlock({ techId: t.id, date: d, slots, items, blocks: Store.blocksOn(d, t.id), hol, variant: 'edt', off, special: new Set(Views.specialMap(d, [t.id]).keys()) })}</div>`;
      }).join('');
      const heads = days.map(d => { const h = H.get(d); return `<div class="edt-dh ${d === U.today() ? 'today' : ''} ${h ? 'hol' : ''}" data-action="goto-day" data-date="${d}"><b>${U.dayLong(d)}</b><span>${U.fmtMed(d).replace(/^\S+ /, '')}</span>${h ? `<em>${h.icon} ${esc(h.name)}</em>` : ''}</div>`; }).join('');
      const pm = Cal.pmIndex(slots);
      const times = `<div class="edt-times">${slots.map((x, i) => `<div class="tl ${i === pm && pm > 0 ? 'pm1' : ''}"><b>${U.tl(x)}</b></div>`).join('')}${pm > 0 && pm < slots.length ? `<div class="lunch" style="--i:${pm}">Pause déjeuner</div>` : ''}</div>`;
      const decos = []; days.forEach(d => Store.decosOn(d, t.id).forEach(x => decos.push(x)));
      const list = days.map(d => {
        const h = H.get(d); const items = Store.itemsOn(d, t.id).slice().sort((a, b) => U.tmin(a.time) - U.tmin(b.time)); const bl = Store.blocksOn(d, t.id);
        return `<div class="ag-day ${d === U.today() ? 'today' : ''}"><div class="ag-dh"><b>${U.dayLong(d)} ${U.dm(d)}</b>${h ? `<span class="pill hol">${h.icon} ${esc(h.name)}</span>` : ''}${bl.map(b => `<span class="pill abs">${U.ic('ban')} ${esc(b.reason)}${b.period === 'slots' ? ' · ' + esc(Store.blockLabel(b)) : ''}</span>`).join('')}</div>
          ${items.map(i => { const ty = Store.type(i.type); const sl = Store.itemSlots(i); const ix = sl.indexOf(i.time); return `<div class="ag-it ${i.urgent ? 'urgent' : ''} ${i.procable ? 'procable' : ''}" data-action="open-item" data-id="${i.id}" style="--ty:${ty.color}"><div class="ag-t"><b>${U.tl(i.time)}</b><small>${U.tl(Cal.endTime(sl, ix, i.span || 1))}</small></div><div class="ag-b"><b>${esc(i.name)}</b><span>${esc(i.address)}${i.commune ? ', ' + esc(i.commune) : ''}</span><small>${esc(ty.label)}${i.techIds.length > 1 ? ' · duo' : ''}${i.procable ? ' · <b class="pro-t">saisi dans Procable</b>' : ''}</small></div>${(i.address || i.commune) ? `<a class="btn icon sm" href="${U.mapsUrl(i.address, i.commune)}" target="_blank" rel="noopener" data-tip="Itinéraire">${U.ic('nav')}</a>` : ''}</div>`; }).join('') || '<div class="ag-none">Aucun rendez-vous</div>'}</div>`;
      }).join('');
      return `<div class="view vw-edt" style="--tc:${t.color}">
        <aside class="edt-side">
          <div class="edt-me" data-tilt="10">${avatar(t, 'xl')}<div><small>${esc(t.team || '')}</small><h2>${esc(t.name)}</h2><span>${t.external ? U.ic('lock') + ' ' + esc(t.company || 'Prestataire') : 'Technicien ' + esc(G.Store.db.settings.company || '')}</span></div></div>
          ${techs.length ? `<div class="edt-pick">${techs.map(x => `<button class="${x.id === t.id ? 'on' : ''}" data-action="edt-of" data-tech="${x.id}" style="--c:${x.color}">${avatar(x, 'sm')}<span>${esc(x.name)}</span><small>${Cal.weekDays(mon).reduce((n, d) => n + Store.itemsOn(d, x.id).length, 0)}</small></button>`).join('')}</div>` : ''}
          <div class="edt-sum"><div><b>${total}</b><span>rendez-vous</span></div><div><b>${decos.length}</b><span>déco/reco</span></div><div><b>${days.filter(d => H.get(d)).length}</b><span>férié(s)</span></div></div>
          <div class="edt-actions"><button class="btn ghost" data-action="ics" data-tech="${t.id}">${U.ic('ics')} Exporter (.ics)</button><button class="btn ghost" data-action="print">${U.ic('printer')} Imprimer</button></div>
        </aside>
        <section class="edt-main">
          <div class="edt-title"><h2>Emploi du temps <span>· semaine ${week}</span></h2><small>${U.rangeLabel(days[0], days[days.length - 1])}</small></div>
          <div class="edt-grid" style="--nd:${days.length}"><div class="edt-corner">${U.ic('clock')}</div>${heads}${times}${cols}</div>
          <div class="edt-list">${list}</div>
          ${decos.length ? `<div class="edt-deco"><h3>${U.ic('refresh')} Déco / Reco / Autre de la semaine</h3><div class="ed-list">${decos.map(x => { const ty = Store.decoType(x.type); return `<div class="ed-it" data-action="open-deco" data-id="${x.id}" style="--ty:${ty.color}"><span class="tchip sm" style="--ty:${ty.color}">${esc(ty.short || ty.code)}</span><b>${esc(x.name)}</b><span>${esc(x.address)}${x.commune ? ' · ' + esc(x.commune) : ''}</span><small>${U.dayShort(x.date)} ${U.dm(x.date)}</small></div>`; }).join('')}</div></div>` : ''}
        </section></div>`;
    }
  };

  /* ================================================================ carte de survol */
  Views.hoverHtml = (id, kind) => {
    if (kind === 'deco') {
      const d = Store.db.decos.find(x => x.id === id); if (!d) return '';
      const t = Store.decoType(d.type), st = Store.status(d.status);
      return `<div class="hc-h" style="--ty:${t.color}"><span class="tchip" style="--ty:${t.color}">${esc(t.short || t.code)}</span><b>${esc(t.label)}</b></div>
        <div class="hc-b"><h4>${esc(d.name || '—')}</h4><p>${U.ic('pin')} ${esc(d.address || '—')}${d.commune ? ', ' + esc(d.commune) : ''}</p>
        <p>${U.ic('user')} ${esc(Store.techName(d.techId))} · ${U.dayLong(d.date)} ${U.dm(d.date)}</p>
        <p><span class="st-dot" style="--c:${st.color || 'var(--line)'}"></span>${esc(st.label)}</p>${d.notes ? `<p class="hc-n">${esc(d.notes)}</p>` : ''}</div>`;
    }
    const it = Store.db.interventions.find(x => x.id === id); if (!it) return '';
    const ty = Store.type(it.type), st = Store.status(it.status);
    const slots = Store.itemSlots(it); const ix = slots.indexOf(it.time);
    return `<div class="hc-h" style="--ty:${ty.color}"><span class="tchip" style="--ty:${ty.color}">${esc(ty.code)}</span><b>${esc(ty.label)}</b>${it.urgent ? `<span class="pill urg">${U.ic('zap')} URGENTE</span>` : ''}${it.procable ? `<span class="pill pro">${U.ic('check')} Procable</span>` : ''}</div>
      <div class="hc-b"><h4>${esc(it.name || '—')}</h4>
      <p>${U.ic('pin')} ${esc(it.address || '—')}${it.commune ? ', <b>' + esc(it.commune) + '</b>' : ''}</p>
      <p>${U.ic('clock')} ${U.dayLong(it.date)} ${U.dm(it.date)} · ${U.tl(it.time)} – ${U.tl(Cal.endTime(slots, ix, it.span || 1))}</p>
      <p class="hc-techs">${it.techIds.map(tid => { const t = Store.tech(tid); return t ? `<span class="hc-t" style="--c:${t.color}">${avatar(t, 'sm')}${esc(t.name)}</span>` : ''; }).join('')}${it.techIds.length > 1 ? '<span class="pill duo-p">duo</span>' : ''}</p>
      <p><span class="st-dot" style="--c:${st.color || 'var(--line)'}"></span>${esc(st.label)}${it.procable ? ` · <span class="st-dot" style="--c:${Store.PROCABLE_COLOR}"></span>Saisie dans Procable` : ''}</p>
      ${it.phone ? `<p>${U.ic('phone')} ${esc(it.phone)}</p>` : ''}${it.ref ? `<p>${U.ic('tag')} ${esc(it.ref)}</p>` : ''}
      ${it.notes ? `<p class="hc-n">${esc(it.notes)}</p>` : ''}
      <p class="hc-meta">${it.updatedBy ? `Modifié par ${esc(it.updatedBy)} ${U.timeAgo(it.updatedAt)}` : ''}</p></div>`;
  };
})(window);
