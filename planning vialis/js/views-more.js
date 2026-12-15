/* PlanTech — Accueil (bureau numérique), Mois, Statistiques, Historique, Recherche, Aide */
(function (G) {
  'use strict';
  const U = G.U, Cal = G.Cal, H = G.H, Store = G.Store, UI = G.UI;
  const esc = U.esc;
  const Views = G.Views;
  const MOIS_C = ['Janv.', 'Févr.', 'Mars', 'Avr.', 'Mai', 'Juin', 'Juil.', 'Août', 'Sept.', 'Oct.', 'Nov.', 'Déc.'];
  const avatar = (t, c) => Views.avatar(t, c);
  const done = i => i.status === 'realise' || i.status === 'valide';

  /* ================================================================ ACCUEIL — « bureau numérique » */
  Views.accueil = {
    id: 'accueil', label: 'Accueil', icon: 'home', key: '0',
    render() {
      const u = Store.user, today = U.today(), me = Store.findUserTech();
      const hr = new Date().getHours();
      const hello = hr < 5 ? 'Bonne nuit' : hr < 12 ? 'Bonjour' : hr < 18 ? 'Bon après-midi' : 'Bonsoir';
      const mon = U.monday(today), sun = U.addDays(mon, 6), wdays = Cal.weekDays(mon);
      const weekItems = Store.itemsBetween(mon, sun);
      const mine = me ? Store.itemsOn(today, me.id) : [];
      const todayAll = Store.itemsOn(today);
      const urg = Store.db.interventions.filter(i => i.urgent && i.date >= today && i.status !== 'annule' && i.status !== 'valide' && !i.procable).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)).slice(0, 6);
      const hols = H.upcoming(today, 5);
      const abs = Store.db.blocks.filter(b => b.date >= mon && b.date <= sun).sort((a, b) => a.date.localeCompare(b.date));
      const memos = Store.db.memos.slice().sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || String(b.createdAt).localeCompare(String(a.createdAt)));
      const canEdit = Store.can('edit');
      const w = G.App.weather && G.App.weather[today];
      const hol = H.get(today);
      const maxDay = Math.max(1, ...wdays.map(d => Store.itemsOn(d).length));
      const listItem = (i, showTech) => { const ty = Store.type(i.type); return `<div class="li-it ${i.urgent ? 'urgent' : ''} ${i.procable ? 'procable' : ''} st-${i.status}" data-action="open-item" data-id="${i.id}" style="--ty:${ty.color}"><b class="li-t">${U.tl(i.time)}</b><span class="tchip sm" style="--ty:${ty.color}">${esc(i.type)}</span><span class="li-n"><b>${esc(i.name)}</b><small>${esc(i.address)}${i.commune ? ' · ' + esc(i.commune) : ''}</small></span>${showTech ? `<span class="li-av">${i.techIds.map(t => avatar(Store.tech(t), 'xs')).join('')}</span>` : ''}${done(i) ? `<span class="li-ok">${U.ic('check')}</span>` : ''}</div>`; };
      const sortT = a => a.slice().sort((x, y) => U.tmin(x.time) - U.tmin(y.time));
      const hasDemo = Store.db.interventions.some(i => i.demo);
      return `<div class="view v-home">
        <section class="hero" data-tilt="3">
          <div class="hero-bg"><i></i><i></i><i></i></div>
          <div class="hero-l">
            <small>${U.cap(U.fmtLong(today))} · semaine ${U.isoWeek(today).week}</small>
            <h1>${hello}, ${esc(u.name)} <span class="wave">👋</span></h1>
            <p>${hol ? `${hol.icon} Aujourd'hui c'est <b>${esc(hol.name)}</b> : journée fériée, planning bloqué.` : me ? `Vous avez <b>${U.plural(mine.length, 'rendez-vous')}</b> aujourd'hui${mine.filter(i => i.urgent).length ? `, dont <b class="red">${mine.filter(i => i.urgent).length} urgent(s)</b>` : ''}.` : `<b>${todayAll.length}</b> rendez-vous planifiés aujourd'hui pour l'équipe.`}</p>
            <div class="hero-act">
              ${canEdit ? `<button class="btn primary" data-action="new">${U.ic('plus')} Nouvelle intervention</button>` : ''}
              <button class="btn glass" data-action="nav" data-view="planning">${U.ic('grid')} Planning de la semaine</button>
              ${me ? `<button class="btn glass" data-action="edt-of" data-tech="${me.id}">${U.ic('edt')} Mon emploi du temps</button>` : ''}
            </div>
          </div>
          <div class="hero-r">${w ? `<div class="wx-big"><span>${U.wmo(w.code)}</span><b>${Math.round(w.max)}°</b><small>${Math.round(w.min)}° · ${esc(Store.db.settings.weather.city || '')}</small></div>` : `<div class="cube3d"><div class="c-f f1">RAC</div><div class="c-f f2">REG</div><div class="c-f f3">TV</div><div class="c-f f4">AUT</div><div class="c-f f5">P3P</div><div class="c-f f6">REC</div></div>`}</div>
        </section>
        ${hasDemo ? `<div class="demo-note">${U.ic('sparkle')}<span>Rendez-vous d'exemple, tous fictifs : la <b>semaine 44</b> montre la présentation de l'ancien planning, la <b>semaine 50</b> les communes, les urgences et la saisie dans Procable.</span><button class="btn sm glass" data-action="goto-date" data-date="2026-10-26" data-view="planning">Voir la semaine 44</button><button class="btn sm glass" data-action="goto-date" data-date="2026-12-07" data-view="planning">Voir la semaine 50</button>${Store.can('admin') ? '<button class="btn sm ghost" data-action="purge-demo">Effacer l\'exemple</button>' : ''}</div>` : ''}
        <div class="tiles">
          <section class="tile t-today" data-tilt="4"><h3>${U.ic('clock')} ${me ? 'Ma journée' : "Aujourd'hui"}<button class="btn xs ghost" data-action="goto-date" data-date="${today}" data-view="jour">Vue jour ${U.ic('chev-r')}</button></h3>
            <div class="li">${(me ? sortT(mine) : sortT(todayAll)).slice(0, 9).map(i => listItem(i, !me)).join('') || `<div class="li-empty">${hol ? hol.icon + ' Jour férié' : 'Aucun rendez-vous aujourd\'hui'}</div>`}</div>
            ${me && todayAll.length > mine.length ? `<p class="t-foot">${todayAll.length - mine.length} autre(s) rendez-vous dans l'équipe</p>` : ''}</section>
          <section class="tile t-week" data-tilt="4"><h3>${U.ic('chart')} Cette semaine</h3>
            <div class="kpis"><div><b>${weekItems.length}</b><span>rendez-vous</span></div><div><b>${weekItems.length ? Math.round(weekItems.filter(done).length / weekItems.length * 100) : 0}%</b><span>réalisés</span></div><div><b>${weekItems.filter(i => i.techIds.length > 1).length}</b><span>en duo</span></div></div>
            <div class="mini-bars">${wdays.map(d => { const n = Store.itemsOn(d).length; const h = H.get(d); return `<div class="mb ${d === today ? 'today' : ''} ${h ? 'hol' : ''}" data-action="goto-date" data-date="${d}" data-view="jour" data-tip="${U.dayLong(d)} : ${h ? esc(h.name) : n + ' rdv'}"><i style="--h:${h ? 100 : Math.round(n / maxDay * 100)}%"></i><span>${U.dayShort(d)}</span><b>${h ? h.icon : n}</b></div>`; }).join('')}</div></section>
          <section class="tile t-urg" data-tilt="4"><h3>${U.ic('zap')} Urgences à venir</h3>
            <div class="li">${urg.map(i => `<div class="li-it urgent" data-action="open-item" data-id="${i.id}"><b class="li-t">${U.dayShort(i.date)} ${U.dm(i.date)}</b><span class="li-n"><b>${esc(i.name)}</b><small>${U.tl(i.time)} · ${esc(i.address)}</small></span><span class="li-av">${i.techIds.map(t => avatar(Store.tech(t), 'xs')).join('')}</span></div>`).join('') || '<div class="li-empty ok">' + U.ic('check') + ' Aucune urgence en attente</div>'}</div></section>
          <section class="tile t-hol" data-tilt="4"><h3>${U.ic('star')} Prochains jours fériés</h3>
            <div class="hol-list">${hols.map(h => { const n = U.diffDays(today, h.date); return `<div class="hl" data-action="goto-date" data-date="${h.date}" data-view="planning"><span class="hl-ic">${h.icon}</span><span><b>${esc(h.name)}</b><small>${U.cap(U.fmtLong(h.date))}</small></span><em>${n === 0 ? "aujourd'hui" : n === 1 ? 'demain' : 'J-' + n}</em></div>`; }).join('')}</div></section>
          <section class="tile t-abs" data-tilt="4"><h3>${U.ic('ban')} Absences de la semaine</h3>
            <div class="li">${abs.map(b => { const t = Store.tech(b.techId); return `<div class="li-it abs" data-action="open-block" data-id="${b.id}">${avatar(t, 'xs')}<span class="li-n"><b>${esc(t ? t.name : '?')}</b><small>${U.dayLong(b.date)} ${U.dm(b.date)} · ${esc(Store.blockLabel(b))}</small></span><span class="pill abs">${esc(b.reason)}</span></div>`; }).join('') || '<div class="li-empty ok">' + U.ic('check') + ' Toute l\'équipe est disponible</div>'}</div></section>
          <section class="tile t-memo"><h3>${U.ic('note')} Mémo d'équipe${canEdit ? `<button class="btn xs ghost" data-action="memo-new">${U.ic('plus')} Ajouter</button>` : ''}</h3>
            <div class="memos">${memos.map(m => { const edited = m.updatedAt && m.createdAt && m.updatedAt !== m.createdAt; return `<div class="memo ${m.pinned ? 'pinned' : ''} ${canEdit ? 'editable' : ''}" style="--mc:${esc(m.color || '#fde68a')}"${canEdit ? ` data-action="memo-edit" data-id="${esc(m.id)}"` : ''}><p>${esc(m.text).replace(/\n/g, '<br>')}</p><small>${esc(m.author || '')} · ${U.timeAgo(m.createdAt)}${edited ? ` · <span data-tip="Modifié par ${esc(m.updatedBy || '?')} ${esc(U.timeAgo(m.updatedAt))}">modifié</span>` : ''}</small>${canEdit ? `<span class="m-acts"><button class="m-btn" data-action="memo-edit" data-id="${esc(m.id)}" data-tip="Modifier">${U.ic('edit')}</button><button class="m-btn" data-action="memo-del" data-id="${esc(m.id)}" data-tip="Retirer">${U.ic('x')}</button></span>` : ''}</div>`; }).join('') || '<div class="li-empty">Aucun mémo</div>'}</div></section>
          <section class="tile t-links" data-tilt="4"><h3>${U.ic('sparkle')} Accès rapides</h3>
            <div class="qlinks">
              ${['planning', 'jour', 'edt', 'mois', 'stats'].map(v => `<button data-action="nav" data-view="${v}" data-tilt="12"><span>${U.ic(Views[v].icon)}</span>${Views[v].label}</button>`).join('')}
              ${Store.can('edit') ? `<button data-action="nav" data-view="historique" data-tilt="12"><span>${U.ic('history')}</span>Historique</button>` : ''}
            </div></section>
        </div></div>`;
    }
  };

  /* ================================================================ MOIS */
  Views.mois = {
    id: 'mois', label: 'Mois', icon: 'month', key: '4',
    render() {
      const cur = G.App.cur, y = +cur.slice(0, 4), m = +cur.slice(5, 7);
      const first = `${y}-${U.pad(m)}-01`, last = `${y}-${U.pad(m)}-${U.pad(new Date(y, m, 0).getDate())}`;
      const start = U.monday(first), end = U.addDays(U.monday(last), 6);
      const vis = new Set(Store.visibleTechs().map(t => t.id));
      const today = U.today();
      let html = '', k = 0, total = 0;
      for (let wk = start; wk <= end; wk = U.addDays(wk, 7)) {
        html += `<button class="mo-wk" data-action="goto-date" data-date="${wk}" data-view="planning" data-tip="Ouvrir la semaine">S${U.isoWeek(wk).week}</button>`;
        for (let i = 0; i < 7; i++) {
          const d = U.addDays(wk, i), h = H.get(d), out = d.slice(5, 7) !== U.pad(m), we = !Cal.isWorkDay(d);
          const items = Store.itemsOn(d).filter(it => it.techIds.some(t => vis.has(t)));
          if (!out) total += items.length;
          const byType = {}; items.forEach(it => { byType[it.type] = (byType[it.type] || 0) + 1; });
          const tops = Object.entries(byType).sort((a, b) => b[1] - a[1]);
          const techsOn = Store.visibleTechs().map(t => ({ t, n: items.filter(it => it.techIds.includes(t.id)).length })).filter(x => x.n);
          const bl = Store.blocksOn(d).filter(b => vis.has(b.techId));
          const urg = items.filter(it => it.urgent).length;
          html += `<div class="mo-cell ${out ? 'out' : ''} ${we ? 'we' : ''} ${h ? 'hol' : ''} ${d === today ? 'today' : ''}" style="--k:${k++}" ${we && !items.length ? '' : `data-action="goto-date" data-date="${d}" data-view="jour"`}>
            <div class="mo-d"><b>${+d.slice(8)}</b>${urg ? `<span class="mo-u" data-tip="${urg} urgente(s)">${U.ic('zap')}${urg}</span>` : ''}${items.length ? `<span class="mo-n">${items.length}</span>` : ''}</div>
            ${h ? `<div class="mo-hol">${h.icon} ${esc(h.name)}</div>` : ''}
            ${items.length ? `<div class="mo-bar">${tops.map(([c, n]) => `<i style="flex:${n};--ty:${Store.type(c).color}" data-tip="${esc(Store.type(c).label)} : ${n}"></i>`).join('')}</div>` : ''}
            ${techsOn.length ? `<div class="mo-techs">${techsOn.slice(0, 8).map(x => `<span style="--c:${x.t.color}" data-tip="${esc(x.t.name)} : ${x.n} rdv">${esc(U.initials(x.t.name))}<b>${x.n}</b></span>`).join('')}</div>` : ''}
            ${bl.length ? `<div class="mo-abs">${U.ic('ban')} ${bl.map(b => esc(Store.techName(b.techId))).join(', ')}</div>` : ''}
          </div>`;
        }
      }
      const months = U.MOIS.map((n, i) => { const ms = `${y}-${U.pad(i + 1)}`; const c = Store.db.interventions.filter(x => x.date.startsWith(ms)).length; return `<button class="${i + 1 === m ? 'on' : ''}" data-action="goto-date" data-date="${ms}-01" data-view="mois"><b>${MOIS_C[i]}</b><small>${c || ''}</small></button>`; }).join('');
      const hols = H.listYear(y).filter(h => !h.off && h.date.slice(5, 7) === U.pad(m));
      return `<div class="view v-mois">
        <div class="mo-head"><h2>${U.monthLabel(first)}</h2><span class="muted">${total} rendez-vous · ${hols.length ? hols.map(h => `${h.icon} ${esc(h.name)} (${U.dm(h.date)})`).join(' · ') : 'aucun jour férié'}</span>
          <div class="mo-years"><button class="btn icon sm ghost" data-action="goto-date" data-date="${y - 1}-${U.pad(m)}-01" data-view="mois">${U.ic('chev-l')}</button><b>${y}</b><button class="btn icon sm ghost" data-action="goto-date" data-date="${y + 1}-${U.pad(m)}-01" data-view="mois">${U.ic('chev-r')}</button></div></div>
        <div class="mo-months">${months}</div>
        <div class="mo-grid"><div class="mo-h">Sem.</div>${['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'].map((n, i) => `<div class="mo-h ${i > 4 ? 'we' : ''}">${n}</div>`).join('')}${html}</div>
      </div>`;
    }
  };

  /* ================================================================ STATISTIQUES */
  const SEQ = ['#cce3fd', '#b6d5f8', '#9dc8f7', '#84b9f3', '#6aabf1', '#519ced', '#338ced', '#257de0', '#2370cd', '#1b64be', '#1757ac', '#0f4a96', '#0e3d7e'];
  const seq = (v, max) => { if (!v) return null; const i = Math.min(SEQ.length - 1, Math.round((v / max) * (SEQ.length - 1))); return SEQ[Math.max(0, i)]; };
  function statRange(period, cur) {
    const y = cur.slice(0, 4);
    if (period === 'semaine') { const m = U.monday(cur); return [m, U.addDays(m, 6), `Semaine ${U.isoWeek(m).week} · ${U.rangeLabel(m, U.addDays(m, 4))}`]; }
    if (period === 'mois') { const a = cur.slice(0, 8) + '01'; const b = cur.slice(0, 8) + U.pad(new Date(+y, +cur.slice(5, 7), 0).getDate()); return [a, b, U.monthLabel(a)]; }
    if (period === 'annee') return [`${y}-01-01`, `${y}-12-31`, `Année ${y}`];
    if (period === '12m') { const b = cur; const a = U.addDays(U.addMonths(cur, -12), 1); return [a, b, `12 mois glissants · ${U.dmy(a)} → ${U.dmy(b)}`]; }
    return ['0000-01-01', '9999-12-31', 'Toutes les données'];
  }
  function hbars(rows, opt) {
    opt = opt || {};
    const max = Math.max(1, ...rows.map(r => r.v));
    const tot = rows.reduce((s, r) => s + r.v, 0) || 1;
    return `<div class="hbars">${rows.map((r, i) => `<div class="hb-row" style="--k:${i}" data-tip="${esc(r.tip || r.label)} : <b>${r.v}</b> (${Math.round(r.v / tot * 100)} %)">
      <span class="hb-l">${r.chip || ''}<span>${esc(r.label)}</span></span>
      <span class="hb-track"><i style="--w:${(r.v / max * 100).toFixed(1)}%"></i></span>
      <span class="hb-v"><b>${r.v}</b><small>${Math.round(r.v / tot * 100)} %</small></span></div>`).join('') || '<p class="muted">Aucune donnée sur la période</p>'}</div>`;
  }
  function columns(cols) {
    const max = Math.max(1, ...cols.map(c => c.v));
    const step = max <= 5 ? 1 : Math.ceil(max / 4);
    const ticks = []; for (let v = 0; v <= max + step - 1; v += step) ticks.push(v);
    const top = ticks[ticks.length - 1] || 1;
    return `<div class="cols-chart"><div class="cc-y">${ticks.slice().reverse().map(t => `<span>${t}</span>`).join('')}</div>
      <div class="cc-plot">${ticks.map(t => `<i class="cc-g" style="--y:${(t / top).toFixed(3)}"></i>`).join('')}
      <div class="cc-bars">${cols.map((c, i) => `<div class="cc-b ${c.cls || ''}" data-tip="${esc(c.tip)} : <b>${c.v}</b>" ${c.action || ''}><i style="--h:${(c.v / top).toFixed(3)};--k:${i}"></i><span>${esc(c.label)}</span></div>`).join('')}</div></div></div>`;
  }
  /** filtres de l'écran Statistiques : période + technicien (base), puis commune et type (détail) */
  function statData() {
    const p = G.App.statPeriod || 'mois', tf = G.App.statTech || '', cf = G.App.statCommune || '', yf = G.App.statType || '';
    const [a, b, label] = statRange(p, G.App.cur);
    const memo = new WeakMap();
    const grp = o => { let v = memo.get(o); if (v === undefined) { v = Store.communeGroup(o); memo.set(o, v); } return v; };
    const keep = i => (!cf || grp(i) === cf) && (!yf || i.type === yf);
    const inPeriod = Store.db.interventions.filter(i => i.date >= a && i.date <= b && (!tf || i.techIds.includes(tf)));
    const baseItems = inPeriod.filter(i => i.status !== 'annule');
    const baseDecos = Store.db.decos.filter(d => d.date >= a && d.date <= b && (!tf || d.techId === tf));
    return { p, tf, cf, yf, a, b, label, grp, keep, inPeriod, baseItems, baseDecos, items: baseItems.filter(keep), decos: cf ? baseDecos.filter(d => grp(d) === cf) : baseDecos };
  }
  /** lignes du tableau par commune : communes principales, autres villages, puis « non renseignée » s'il y en a */
  function communeRows(D) {
    const keys = Store.mainCommunes().map(c => c.name).concat(Store.OTHER_COMMUNES, Store.NO_COMMUNE);
    return keys.filter((k, i) => keys.indexOf(k) === i).map(k => ({ k, label: Store.communeGroupLabel(k), main: Store.mainCommune(k), items: D.baseItems.filter(i => D.grp(i) === k), decos: D.baseDecos.filter(d => D.grp(d) === k) }))
      .filter(r => r.k !== Store.NO_COMMUNE || r.items.length || r.decos.length || D.cf === r.k);
  }
  /** colonnes : tous les types définis (même à zéro, pour voir les nouveaux), plus les anciens codes encore utilisés */
  function typeCols(items) {
    const s = Store.db.settings;
    const unknown = Array.from(new Set(items.map(i => i.type).filter(c => c && !s.types.some(t => t.code === c)))).sort();
    return s.types.concat(unknown.map(c => Store.type(c)));
  }
  function communeCard(D) {
    const s = Store.db.settings, rows = communeRows(D), cols = typeCols(D.baseItems);
    const total = D.baseItems.length || 0;
    const mtx = rows.map(r => cols.map(t => r.items.filter(i => i.type === t.code).length));
    const mmax = Math.max(1, ...mtx.flat());
    const colTot = cols.map((t, c) => mtx.reduce((x, row) => x + row[c], 0));
    const others = r => { if (r.k !== Store.OTHER_COMMUNES) return ''; const n = {}; r.items.forEach(i => { const c = String(i.commune || '').trim(); n[c] = (n[c] || 0) + 1; }); const top = Object.entries(n).sort((x, y) => y[1] - x[1]).slice(0, 6); return top.length ? '<br>' + top.map(([c, v]) => `${esc(c)} : ${v}`).join('<br>') : ''; };
    const tiles = rows.map((r, i) => {
      const top = cols.map((t, c) => ({ t, v: mtx[i][c] })).filter(x => x.v).sort((x, y) => y.v - x.v).slice(0, 3);
      const on = D.cf === r.k;
      return `<button type="button" class="city-t ${on ? 'on' : ''} ${r.items.length ? '' : 'empty'}" data-action="stat-cell" data-c="${esc(r.k)}" data-t="" data-tip="${esc(r.label)} : <b>${r.items.length}</b> rendez-vous${r.decos.length ? ` · ${r.decos.length} déco/reco` : ''}${others(r)}" style="--k:${i}">
        <span class="ct-h">${r.main ? `<i class="ct-l">${esc(Store.communeLetter(r.main))}</i>` : `<i class="ct-l o">${U.ic(r.k === Store.NO_COMMUNE ? 'help' : 'pin')}</i>`}<span>${esc(r.label)}</span></span>
        <b class="ct-n">${r.items.length}<small>${total ? Math.round(r.items.length / total * 100) + ' %' : ''}</small></b>
        <span class="ct-top">${top.map(x => `<em style="--ty:${x.t.color}">${esc(x.t.code)} <b>${x.v}</b></em>`).join('') || '<em class="none">—</em>'}</span></button>`;
    }).join('');
    const cell = (v, r, t) => { const bg = seq(v, mmax), on = (D.cf === r.k && (!D.yf || D.yf === t.code)) || (!D.cf && D.yf === t.code); return `<td class="${on ? 'on' : ''}" style="${bg ? `background:${bg};color:${U.ink(bg)}` : ''}" data-action="stat-cell" data-c="${esc(r.k)}" data-t="${esc(t.code)}" data-tip="${esc(r.label)} · ${esc(t.code)} — ${esc(t.label)} : <b>${v}</b>">${v || ''}</td>`; };
    const table = total ? `<div class="heat-wrap"><table class="heat city-heat"><thead><tr><th></th>${cols.map(t => `<th class="${D.yf === t.code ? 'on' : ''}" data-action="stat-cell" data-c="" data-t="${esc(t.code)}" data-tip="${esc(t.label)} : toutes les communes"><span class="tchip sm" style="--ty:${t.color}">${esc(t.code)}</span></th>`).join('')}<th>Total</th></tr></thead>
      <tbody>${rows.map((r, i) => `<tr class="${D.cf === r.k ? 'on' : ''}"><th data-action="stat-cell" data-c="${esc(r.k)}" data-t="">${esc(r.label)}</th>${mtx[i].map((v, c) => cell(v, r, cols[c])).join('')}<td class="tot">${r.items.length}</td></tr>`).join('')}
      <tr class="sum"><th>Total</th>${colTot.map(v => `<td class="tot">${v || ''}</td>`).join('')}<td class="tot">${total}</td></tr></tbody></table></div>` : '<p class="muted">Aucun rendez-vous sur la période</p>';
    // déco / reco par commune
    const dcols = s.decoTypes, nd = D.baseDecos.length;
    const dm = rows.map(r => dcols.map(t => r.decos.filter(d => d.type === t.code).length));
    const dmax = Math.max(1, ...dm.flat());
    const dtable = nd ? `<h4 class="city-sub">Déco / Reco / Autre par commune <small>${nd} élément(s)</small></h4><div class="heat-wrap"><table class="heat city-heat"><thead><tr><th></th>${dcols.map(t => `<th><span class="tchip sm" style="--ty:${t.color}" data-tip="${esc(t.label)}">${esc(t.short || t.code)}</span></th>`).join('')}<th>Total</th></tr></thead>
      <tbody>${rows.map((r, i) => `<tr class="${D.cf === r.k ? 'on' : ''}"><th data-action="stat-cell" data-c="${esc(r.k)}" data-t="">${esc(r.label)}</th>${dm[i].map((v, c) => { const bg = seq(v, dmax); return `<td style="${bg ? `background:${bg};color:${U.ink(bg)}` : ''}" data-tip="${esc(r.label)} · ${esc(dcols[c].label)} : <b>${v}</b>">${v || ''}</td>`; }).join('')}<td class="tot">${r.decos.length}</td></tr>`).join('')}</tbody></table></div>` : '';
    return `<section class="card c-city"><div class="city-head"><div><h3>Par commune et type d'intervention</h3><p class="sub">Cliquez une commune, un type ou une case pour filtrer toute la page · un nouveau type apparaît ici dès sa création</p></div>
      ${Store.can('admin') ? `<button class="btn sm ghost" data-action="stat-types">${U.ic('tag')} Gérer les types</button>` : ''}</div>
      <div class="city-tiles">${tiles}</div>${table}${dtable}</section>`;
  }
  Views.stats = {
    id: 'stats', label: 'Statistiques', icon: 'chart', key: '5',
    render() {
      const D = statData(), { p, tf, cf, yf, a, b, label, items, decos } = D;
      const s = Store.db.settings;
      let blocks = Store.db.blocks.filter(x => x.date >= a && x.date <= b);
      if (tf) blocks = blocks.filter(x => x.techId === tf);
      const n = items.length, nd = items.filter(done).length;
      // durée précise : part de la journée (nombre de créneaux bloqués / créneaux du jour)
      const absDays = Math.round(blocks.reduce((t, x) => t + (x.period === 'day' ? 1 : x.period === 'slots' ? Math.min(1, (x.span || 1) / Math.max(1, Cal.slotsFor(x.date).length)) : 0.5), 0) * 10) / 10;
      // par type
      const byType = s.types.map(t => ({ label: t.label === t.code ? t.code : `${t.code} — ${t.label}`, v: items.filter(i => i.type === t.code).length, chip: `<span class="sw" style="--ty:${t.color}"></span>` }));
      const other = items.filter(i => !s.types.some(t => t.code === i.type)).length;
      if (other) byType.push({ label: 'Autres codes', v: other, chip: '<span class="sw" style="--ty:#94a3b8"></span>' });
      byType.sort((x, y) => y.v - x.v);
      // par technicien
      const techs = Store.techs().filter(t => t.active !== false || items.some(i => i.techIds.includes(t.id)));
      const byTech = techs.map(t => ({ label: t.name, v: items.filter(i => i.techIds.includes(t.id)).length, chip: avatar(t, 'xs'), tip: t.name })).sort((x, y) => y.v - x.v);
      // évolution
      let cols = [];
      const today = U.today();
      if (p === 'semaine' || p === 'mois') {
        for (let d = a; d <= b; d = U.addDays(d, 1)) { if (!Cal.isWorkDay(d)) continue; const h = H.get(d); cols.push({ label: p === 'semaine' ? U.dayShort(d) : String(+d.slice(8)), v: items.filter(i => i.date === d).length, tip: `${U.dayLong(d)} ${U.dm(d)}${h ? ' (' + h.name + ')' : ''}`, cls: (h ? 'hol ' : '') + (d === today ? 'today' : ''), action: `data-action="goto-date" data-date="${d}" data-view="jour"` }); }
      } else if (p === 'annee' || p === '12m') {
        for (let w = U.monday(a); w <= b; w = U.addDays(w, 7)) { const e = U.addDays(w, 6); cols.push({ label: String(U.isoWeek(w).week), v: items.filter(i => i.date >= w && i.date <= e).length, tip: `Semaine ${U.isoWeek(w).week} (${U.dm(w)})`, cls: today >= w && today <= e ? 'today' : '', action: `data-action="goto-date" data-date="${w}" data-view="planning"` }); }
      } else {
        const ms = Array.from(new Set(Store.db.interventions.map(i => i.date.slice(0, 7)))).sort();
        cols = ms.slice(-24).map(m => ({ label: m.slice(5) + '/' + m.slice(2, 4), v: items.filter(i => i.date.startsWith(m)).length, tip: U.monthLabel(m + '-01'), action: `data-action="goto-date" data-date="${m}-01" data-view="mois"` }));
      }
      // tableau technicien × type (carte de chaleur)
      const usedTypes = typeCols(items).filter(t => items.some(i => i.type === t.code));
      const mtx = techs.map(t => usedTypes.map(ty => items.filter(i => i.techIds.includes(t.id) && i.type === ty.code).length));
      const mmax = Math.max(1, ...mtx.flat());
      const heat = usedTypes.length ? `<div class="heat-wrap"><table class="heat"><thead><tr><th></th>${usedTypes.map(t => `<th><span class="tchip sm" style="--ty:${t.color}">${esc(t.code)}</span></th>`).join('')}<th>Total</th></tr></thead>
        <tbody>${techs.map((t, r) => `<tr><th>${avatar(t, 'xs')} ${esc(t.name)}</th>${mtx[r].map((v, c) => { const bg = seq(v, mmax); return `<td style="${bg ? `background:${bg};color:${U.ink(bg)}` : ''}" data-tip="${esc(t.name)} · ${esc(usedTypes[c].label)} : <b>${v}</b>">${v || ''}</td>`; }).join('')}<td class="tot">${mtx[r].reduce((x, y) => x + y, 0)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">Aucune donnée</p>';
      // charge par créneau
      const slots = Cal.allSlots(); const dows = [1, 2, 3, 4, 5, 6].filter(d => (s.dayConfig || {})[d] !== 'off');
      const load = dows.map(dw => slots.map(t => items.filter(i => U.dow(i.date) === dw && i.time === t).length));
      const lmax = Math.max(1, ...load.flat());
      const loadT = `<table class="heat slot-heat"><thead><tr><th></th>${slots.map(t => `<th>${U.tl(t)}</th>`).join('')}</tr></thead><tbody>${dows.map((dw, r) => `<tr><th>${U.JC[dw]}</th>${load[r].map((v, c) => { const bg = seq(v, lmax); return `<td style="${bg ? `background:${bg};color:${U.ink(bg)}` : ''}" data-tip="${U.JOURS[dw]} ${U.tl(slots[c])} : <b>${v}</b> rdv">${v || ''}</td>`; }).join('')}</tr>`).join('')}</tbody></table>`;
      const byDeco = s.decoTypes.map(t => ({ label: t.label, v: decos.filter(d => d.type === t.code).length, chip: `<span class="sw" style="--ty:${t.color}"></span>` })).sort((x, y) => y.v - x.v);
      const byStatus = s.statuses.map(st => ({ label: st.label, v: D.inPeriod.filter(i => D.keep(i) && i.status === st.code).length, chip: `<span class="sw st" style="--ty:${st.color || 'var(--panel)'}"></span>` }));
      const periods = [['semaine', 'Semaine'], ['mois', 'Mois'], ['annee', 'Année'], ['12m', '12 mois'], ['tout', 'Tout']];
      const cLabel = cf ? Store.communeGroupLabel(cf) : '', ty = yf ? Store.type(yf) : null;
      const tyLabel = ty ? (ty.label === ty.code ? ty.code : `${ty.code} — ${ty.label}`) : '';
      const hasNone = D.baseItems.some(i => D.grp(i) === Store.NO_COMMUNE) || cf === Store.NO_COMMUNE;
      const answer = cf || yf ? `<div class="st-answer">${U.ic('chart')}<span><span class="sa-main"><b>${n}</b> rendez-vous${ty ? ` « ${esc(tyLabel)} »` : ''}${cf ? (cf === Store.OTHER_COMMUNES ? ' dans les autres villages' : cf === Store.NO_COMMUNE ? ' sans commune renseignée' : ` à ${esc(cLabel)}`) : ' dans toutes les communes'}${tf ? ` pour ${esc(Store.techName(tf))}` : ''} · ${esc(label)}</span><small>${nd} réalisé(s) · ${items.filter(i => i.urgent).length} urgent(s)${cf ? ` · ${decos.length} déco/reco` : ''}</small></span><button class="btn sm ghost" data-action="stat-clear">${U.ic('x')} Effacer les filtres</button></div>` : '';
      return `<div class="view v-stats">
        <div class="st-head"><div><h2>Statistiques</h2><span class="muted">${esc(label)}${tf ? ' · ' + esc(Store.techName(tf)) : ''}${cf ? ' · ' + esc(cLabel) : ''}${ty ? ' · ' + esc(ty.code) : ''}</span></div>
          <div class="seg">${periods.map(([k, l]) => `<button class="${p === k ? 'on' : ''}" data-action="stat-period" data-p="${k}">${l}</button>`).join('')}</div>
          <select class="sel" data-change="stat-tech"><option value="">Tous les techniciens</option>${Store.techs().map(t => `<option value="${t.id}" ${tf === t.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select>
          <select class="sel" data-change="stat-commune"><option value="">Toutes les communes</option>${Store.mainCommunes().map(c => `<option value="${esc(c.name)}" ${cf === c.name ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}<option value="${Store.OTHER_COMMUNES}" ${cf === Store.OTHER_COMMUNES ? 'selected' : ''}>Autres villages</option>${hasNone ? `<option value="${Store.NO_COMMUNE}" ${cf === Store.NO_COMMUNE ? 'selected' : ''}>Commune non renseignée</option>` : ''}</select>
          <select class="sel" data-change="stat-type"><option value="">Tous les types</option>${typeCols(D.baseItems).map(t => `<option value="${esc(t.code)}" ${yf === t.code ? 'selected' : ''}>${esc(t.label === t.code ? t.code : `${t.code} — ${t.label}`)}</option>`).join('')}</select>
          <button class="btn ghost" data-action="stats-csv">${U.ic('download')} CSV</button></div>
        ${answer}
        <div class="kpi-row">
          ${[['Interventions', n, 'tag'], ['Réalisées', n ? Math.round(nd / n * 100) + ' %' : '—', 'check'], ['Urgentes', items.filter(i => i.urgent).length, 'zap'], ['En duo', items.filter(i => i.techIds.length > 1).length, 'users'], ['Déco / Reco', decos.length, 'refresh'], ["Jours d'absence", String(absDays).replace('.', ','), 'ban']].map(([l, v, ic], i) => `<div class="kpi" data-tilt="8" style="--k:${i}"><span class="k-ic">${U.ic(ic)}</span><b>${v}</b><small>${l}</small></div>`).join('')}
        </div>
        <div class="charts">
          ${communeCard(D)}
          <section class="card c-type"><h3>Par type d'intervention</h3><p class="sub">Nombre de rendez-vous (hors annulés)${cf ? ' · ' + esc(cLabel) : ''} · survolez pour le détail</p>${hbars(byType.filter(r => r.v || n === 0))}</section>
          <section class="card c-evo"><h3>Évolution</h3><p class="sub">${p === 'semaine' || p === 'mois' ? 'Rendez-vous par jour' : p === 'tout' ? 'Rendez-vous par mois' : 'Rendez-vous par semaine'} · cliquez une barre pour l'ouvrir</p>${columns(cols)}</section>
          <section class="card c-tech"><h3>Par technicien</h3><p class="sub">Un rendez-vous en duo compte pour chacun</p>${hbars(byTech)}</section>
          <section class="card c-status"><h3>Par statut</h3><p class="sub">Y compris annulés</p>${hbars(byStatus)}</section>
          <section class="card c-heat"><h3>Technicien × type</h3><p class="sub">Plus la case est foncée, plus le volume est élevé</p>${heat}</section>
          <section class="card c-load"><h3>Charge par créneau</h3><p class="sub">Répartition des rendez-vous par jour de la semaine et horaire</p>${loadT}</section>
          <section class="card c-deco"><h3>Déco / Reco / Autre par type</h3><p class="sub">${decos.length} élément(s)${cf ? ' · ' + esc(cLabel) : ''}</p>${hbars(byDeco)}</section>
        </div></div>`;
    }
  };
  Views.statsCsv = () => {
    const D = statData(), s = Store.db.settings;
    const techs = Store.techs();
    const flt = [D.tf ? Store.techName(D.tf) : '', D.cf ? Store.communeGroupLabel(D.cf) : '', D.yf || ''].filter(Boolean).join(' · ');
    const rows = [[`Statistiques — ${D.label}${flt ? ' — ' + flt : ''}`], [], ['Par type et technicien' + (D.cf || D.yf ? ' (filtres appliqués)' : '')], ['Type', 'Libellé', 'Total'].concat(techs.map(t => t.name))];
    typeCols(D.items).filter(t => !D.yf || t.code === D.yf).forEach(t => rows.push([t.code, t.label, D.items.filter(i => i.type === t.code).length].concat(techs.map(x => D.items.filter(i => i.type === t.code && i.techIds.includes(x.id)).length))));
    const cr = communeRows(D), cols = typeCols(D.baseItems);
    rows.push([], ['Par commune et type'], ['Commune'].concat(cols.map(t => t.code), ['Total']));
    cr.forEach(r => rows.push([r.label].concat(cols.map(t => r.items.filter(i => i.type === t.code).length), [r.items.length])));
    rows.push(['Total'].concat(cols.map(t => D.baseItems.filter(i => i.type === t.code).length), [D.baseItems.length]));
    rows.push([], ['Déco / Reco / Autre par commune'], ['Commune'].concat(s.decoTypes.map(t => t.short || t.code), ['Total']));
    cr.forEach(r => rows.push([r.label].concat(s.decoTypes.map(t => r.decos.filter(d => d.type === t.code).length), [r.decos.length])));
    const tag = [D.cf ? U.norm(Store.communeGroupLabel(D.cf)).replace(/[^a-z0-9]+/g, '-') : '', D.yf ? U.norm(D.yf).replace(/[^a-z0-9]+/g, '-') : ''].filter(Boolean).join('-');
    U.download(`stats-${D.p}-${D.a}${tag ? '-' + tag : ''}.csv`, '\ufeff' + rows.map(r => r.map(c => `"${U.csvCell(c).replace(/"/g, '""')}"`).join(';')).join('\r\n'), 'text/csv;charset=utf-8');
  };

  /* ================================================================ HISTORIQUE */
  Views.historique = {
    id: 'historique', label: 'Historique', icon: 'history', key: '6',
    render() {
      const f = G.App.histFilter || { q: '', kind: '', by: '' };
      const lim = G.App.histLimit || 150;
      const q = U.norm(f.q);
      const all = Store.db.log.slice().reverse().filter(e => (!f.kind || e.kind === f.kind) && (!f.by || e.by === f.by) && (!q || U.norm(e.text + ' ' + e.by).includes(q)));
      const kinds = { create: ['Création', 'plus', '#10b981'], edit: ['Modification', 'edit', '#3b82f6'], move: ['Déplacement', 'move', '#8b5cf6'], delete: ['Suppression', 'trash', '#ef4444'], block: ['Blocage', 'ban', '#f97316'], undo: ['Annulation', 'undo', '#64748b'], redo: ['Rétabli', 'redo', '#64748b'], user: ['Compte', 'user', '#0ea5e9'], settings: ['Paramètres', 'gear', '#a855f7'], system: ['Système', 'db', '#64748b'] };
      const by = Array.from(new Set(Store.db.log.map(e => e.by))).filter(Boolean).sort();
      let lastDay = '';
      const rows = all.slice(0, lim).map(e => {
        const k = kinds[e.kind] || ['Action', 'sparkle', '#64748b'];
        const day = String(e.t).slice(0, 10); const sep = day !== lastDay ? `<div class="h-day">${U.cap(U.fmtLong(day))}</div>` : ''; lastDay = day;
        const u = Store.db.users.find(x => x.name === e.by);
        return `${sep}<div class="h-row" ${e.ref && e.ref.date ? `data-action="goto-ref" data-date="${esc(e.ref.date)}" data-id="${esc(e.ref.id || '')}"` : ''}>
          <span class="h-ic" style="--c:${k[2]}">${U.ic(k[1])}</span>
          <span class="h-t">${new Date(e.t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</span>
          <span class="h-by"><span class="av xs" style="--c:${(u && u.color) || '#64748b'}">${esc(U.initials(e.by))}</span>${esc(e.by)}</span>
          <span class="h-k" style="--c:${k[2]}">${k[0]}</span><span class="h-txt">${esc(e.text)}</span>
          ${e.ref && e.ref.date ? `<span class="h-go">${U.ic('chev-r')}</span>` : ''}</div>`;
      }).join('');
      const more = Store.mode === 'server' && Store.db.logTotal > Store.db.log.length;
      return `<div class="view v-hist">
        <div class="st-head"><div><h2>Historique des modifications</h2><span class="muted">${all.length} action(s) · qui a fait quoi, et quand</span></div>
          <input class="inp" placeholder="Filtrer…" value="${esc(f.q)}" data-input="hist-q">
          <select class="sel" data-change="hist-kind"><option value="">Toutes les actions</option>${Object.entries(kinds).map(([k, v]) => `<option value="${k}" ${f.kind === k ? 'selected' : ''}>${v[0]}</option>`).join('')}</select>
          <select class="sel" data-change="hist-by"><option value="">Tout le monde</option>${by.map(n => `<option ${f.by === n ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></div>
        <div class="h-list card">${rows || '<p class="muted pad">Aucune action</p>'}
          ${all.length > lim ? `<button class="btn ghost wide" data-action="hist-more">Afficher plus (${all.length - lim} restantes)</button>` : ''}
          ${more ? `<button class="btn ghost wide" data-action="hist-older">${U.ic('download')} Charger l'historique plus ancien</button>` : ''}</div></div>`;
    }
  };

  /* ================================================================ RECHERCHE (Ctrl+K) */
  Views.openSearch = () => {
    if (document.querySelector('.m-search')) return;
    UI.modal({
      title: 'Rechercher', icon: 'search', cls: 'm-search',
      body: `<div class="srch"><input class="inp big" placeholder="Nom, adresse, commune, téléphone, n° de dossier, « sem 12 », « 25/12 »…" autofocus><div class="srch-r"></div><div class="srch-h"><kbd>↑</kbd><kbd>↓</kbd> naviguer · <kbd>⏎</kbd> ouvrir la fiche · <kbd>Échap</kbd> fermer</div></div>`,
      onMount(el, m) {
        const inp = el.querySelector('input'), box = el.querySelector('.srch-r');
        let res = [], sel = 0;
        const today = U.today();
        const run = () => {
          const q = U.norm(inp.value); res = [];
          if (q) {
            const wk = q.match(/^s(?:em(?:aine)?)?\.?\s*(\d{1,2})(?:\s+(\d{4}))?$/);
            if (wk) { const y = wk[2] ? +wk[2] : +G.App.cur.slice(0, 4); const w = +wk[1]; if (w >= 1 && w <= U.weeksInYear(y)) res.push({ cmd: true, label: `Aller à la semaine ${w} (${y})`, go: () => G.App.go('planning', U.weekMonday(y, w)) }); }
            const dt = q.match(/^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?$/);
            if (dt) { let y = dt[3] ? +dt[3] : +G.App.cur.slice(0, 4); if (y < 100) y += 2000; const d = `${y}-${U.pad(+dt[2])}-${U.pad(+dt[1])}`; if (!isNaN(U.parse(d))) res.push({ cmd: true, label: `Aller au ${U.fmtLong(d)}`, go: () => G.App.go('jour', d) }); }
            const toks = q.split(/\s+/).filter(Boolean);
            const hay = (o, extra) => U.norm([o.name, o.address, o.commune, o.phone, o.ref, o.notes, o.type, extra].join(' '));
            Store.db.interventions.forEach(i => { const h = hay(i, Store.type(i.type).label + ' ' + i.techIds.map(Store.techName).join(' ')); if (toks.every(t => h.includes(t))) res.push({ it: i }); });
            Store.db.decos.forEach(d => { const h = hay(d, Store.decoType(d.type).label + ' ' + Store.techName(d.techId)); if (toks.every(t => h.includes(t))) res.push({ deco: d }); });
            res.sort((x, y) => { if (x.cmd || y.cmd) return x.cmd ? -1 : 1; const a = (x.it || x.deco).date, b = (y.it || y.deco).date; const fa = a >= today, fb = b >= today; if (fa !== fb) return fa ? -1 : 1; return fa ? a.localeCompare(b) : b.localeCompare(a); });
            res = res.slice(0, 60);
          }
          sel = 0; draw();
        };
        const draw = () => {
          box.innerHTML = res.map((r, i) => {
            if (r.cmd) return `<div class="sr ${i === sel ? 'on' : ''}" data-i="${i}"><span class="sr-ic">${U.ic('chev-r')}</span><b>${esc(r.label)}</b></div>`;
            const o = r.it || r.deco; const ty = r.it ? Store.type(o.type) : Store.decoType(o.type);
            return `<div class="sr ${i === sel ? 'on' : ''} ${o.date < today ? 'past' : ''}" data-i="${i}"><span class="tchip sm" style="--ty:${ty.color}">${esc(r.it ? o.type : (ty.short || ty.code))}</span><span class="sr-m"><b>${esc(o.name || '—')}</b><small>${esc(o.address)}${o.commune ? ' · ' + esc(o.commune) : ''}</small></span><span class="sr-d">${U.dayShort(o.date)} ${U.dmy(o.date)}${r.it ? ' · ' + U.tl(o.time) : ''}<small>${esc(r.it ? o.techIds.map(Store.techName).join(' + ') : Store.techName(o.techId))}</small></span></div>`;
          }).join('') || (inp.value ? '<p class="muted pad">Aucun résultat</p>' : '<p class="muted pad">Tapez pour rechercher dans tout le planning (toutes les années).</p>');
          const on = box.querySelector('.sr.on'); if (on) on.scrollIntoView({ block: 'nearest' });
        };
        // un résultat trouvé s'ouvre directement dans sa fiche (comme pour le modifier), le planning se place sur son jour derrière
        const open = i => {
          const r = res[i]; if (!r) return; m.close(); if (r.cmd) return r.go();
          const o = r.it || r.deco;
          G.App.go(G.App.view === 'jour' || G.App.view === 'edt' ? G.App.view : 'planning', o.date);
          setTimeout(() => { G.App.flash(o.id, true); if (r.it) G.Forms.item({ id: o.id }); else G.Forms.deco({ id: o.id }); }, 50);
        };
        inp.addEventListener('input', U.debounce(run, 90));
        inp.addEventListener('keydown', e => { if (e.key === 'ArrowDown') { sel = Math.min(res.length - 1, sel + 1); draw(); e.preventDefault(); } else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); draw(); e.preventDefault(); } else if (e.key === 'Enter') { open(sel); e.preventDefault(); } });
        box.addEventListener('click', e => { const r = e.target.closest('.sr'); if (r) open(+r.dataset.i); });
        draw();
      }
    });
  };

  /* ================================================================ AIDE */
  Views.openHelp = () => {
    const k = (a, b) => `<div class="kb"><span>${a}</span><span>${b}</span></div>`;
    UI.modal({
      title: 'Raccourcis & astuces', icon: 'help', wide: true,
      body: `<div class="help-grid"><div><h4>Clavier</h4>
        ${k('<kbd>←</kbd> <kbd>→</kbd>', 'Période précédente / suivante')}${k('<kbd>T</kbd>', "Revenir à aujourd'hui")}${k('<kbd>N</kbd>', 'Nouvelle intervention')}
        ${k('<kbd>Ctrl</kbd> <kbd>K</kbd> ou <kbd>Ctrl</kbd> <kbd>F</kbd>', 'Rechercher')}${k('<kbd>Ctrl</kbd> <kbd>Z</kbd> / <kbd>Ctrl</kbd> <kbd>Y</kbd>', 'Annuler / rétablir')}
        ${k('<kbd>0</kbd> … <kbd>7</kbd>', 'Changer de vue')}${k('<kbd>D</kbd>', 'Mode sombre / clair')}${k('<kbd>Ctrl</kbd> <kbd>⏎</kbd>', 'Enregistrer une fiche')}</div>
        <div><h4>Souris</h4>
        ${k('Clic sur une case vide', 'Créer un rendez-vous à ce créneau')}${k('Glisser un rendez-vous', 'Le déplacer (autre jour, heure ou technicien)')}
        ${k('<kbd>Ctrl</kbd> + glisser', 'Copier au lieu de déplacer')}${k('Tirer le bas d\'un rendez-vous', 'Changer sa durée')}
        ${k('Clic droit', 'Menu rapide : statut, urgent, supprimer…')}${k('Survol', 'Fiche détaillée')}</div>
        <div><h4>Bon à savoir</h4><ul>
        <li>Un rendez-vous en <b>duo</b> (2 techniciens ou plus) se déplace pour tous ses techniciens.</li>
        <li>Les <b>jours fériés</b> (France + Alsace-Moselle : Vendredi saint, 26 décembre) sont calculés pour toutes les années et bloqués automatiquement.</li>
        <li>La commune s'affiche en <b>3 lettres</b> dans la colonne Adresse ; le nom complet apparaît au survol.</li>
        <li>La taille du texte se règle dans « Affichage ».</li></ul></div></div>`
    });
  };
})(window);
