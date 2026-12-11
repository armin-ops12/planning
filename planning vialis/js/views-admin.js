/* PlanTech — Administration : techniciens, comptes, types, statuts, créneaux, jours fériés, données */
(function (G) {
  'use strict';
  const U = G.U, Cal = G.Cal, H = G.H, Store = G.Store, UI = G.UI;
  const esc = U.esc;
  const Views = G.Views;
  const PALETTE = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#ec4899', '#8b5cf6', '#14b8a6', '#f97316', '#84cc16', '#06b6d4', '#a855f7', '#f43f5e', '#64748b', '#eab308', '#22c55e'];

  const TABS = [
    ['techniciens', 'Techniciens', 'users'], ['comptes', 'Comptes & accès', 'shield'], ['types', "Types d'intervention", 'tag'],
    ['statuts', 'Statuts & codes', 'check'], ['creneaux', 'Créneaux & jours', 'clock'], ['feries', 'Jours fériés', 'star'], ['donnees', 'Données & options', 'db']
  ];

  async function saveSettings(patch, text) {
    const next = Object.assign(U.clone(Store.db.settings), patch);
    const ok = await Store.commit([{ op: 'set', col: 'settings', item: next }], { log: { kind: 'settings', text: text || 'Paramètres modifiés' } });
    if (ok) UI.toast('Paramètres enregistrés', 'success', { action: { label: 'Annuler', fn: Store.undo } });
    return ok;
  }
  const colorField = (name, val) => `<span class="colorf"><input type="color" name="${name}" value="${val || '#6366f1'}"></span>`;

  /* ---------------------------------------------------------------- techniciens */
  function tabTechs() {
    const techs = Store.techs();
    const cnt = id => Store.db.interventions.filter(i => i.techIds.includes(id)).length;
    return `<div class="ad-head"><div><h3>Techniciens</h3><p class="muted">Ordre d'affichage, équipe, couleur, prestataires. Un technicien archivé disparaît du planning mais son historique est conservé.</p></div><button class="btn primary" data-action="tech-new">${U.ic('plus')} Ajouter un technicien</button></div>
      <div class="ad-list">${techs.map((t, i) => `<div class="ad-row ${t.active === false ? 'muted-row' : ''}" style="--c:${t.color}">
        <div class="ord"><button class="btn icon xs ghost" data-action="tech-move" data-id="${t.id}" data-d="-1" ${i === 0 ? 'disabled' : ''}>▲</button><button class="btn icon xs ghost" data-action="tech-move" data-id="${t.id}" data-d="1" ${i === techs.length - 1 ? 'disabled' : ''}>▼</button></div>
        ${Views.avatar(t, 'lg')}
        <div class="ad-main"><b>${esc(t.name)}</b><small>${esc(t.team || '—')}${t.external ? ` · ${U.ic('lock')} ${esc(t.company || 'Prestataire')}` : ''}${t.phone ? ' · ' + esc(t.phone) : ''}</small></div>
        <span class="pill">${cnt(t.id)} rdv</span>
        ${t.active === false ? '<span class="pill">Archivé</span>' : ''}
        ${(() => { const u = Store.db.users.find(x => x.techId === t.id); return u ? `<span class="pill">${U.ic('user')} ${esc(u.username)}</span>` : '<span class="pill warn-p">sans compte</span>'; })()}
        <button class="btn sm ghost" data-action="tech-edit" data-id="${t.id}">${U.ic('edit')} Modifier</button>
      </div>`).join('')}</div>`;
  }
  Views.techForm = id => {
    const s = Store.db.settings;
    const t = id ? U.clone(Store.tech(id)) : { id: U.uid('t'), name: '', team: s.teams[0] || '', color: PALETTE[Store.db.technicians.length % PALETTE.length], external: false, company: '', active: true, order: Store.db.technicians.length + 1, phone: '' };
    UI.modal({
      title: id ? 'Modifier le technicien' : 'Nouveau technicien', icon: 'user', cls: 'small',
      body: `<form class="form">
        <label class="fld"><span>Prénom / nom affiché</span><input name="name" class="big" value="${esc(t.name)}" maxlength="40" autofocus></label>
        <div class="f-grid g2"><label class="fld"><span>Équipe / pôle</span><input name="team" list="teams-dl" value="${esc(t.team || '')}" maxlength="30" style="text-transform:uppercase"></label>
        <label class="fld"><span>Téléphone</span><input name="phone" value="${esc(t.phone || '')}" maxlength="30"></label></div>
        <datalist id="teams-dl">${s.teams.map(x => `<option value="${esc(x)}">`).join('')}</datalist>
        <div class="fld"><span>Couleur</span><div class="swatches">${PALETTE.map(c => `<button type="button" class="swb ${c === t.color ? 'on' : ''}" style="--c:${c}" data-c="${c}"></button>`).join('')}${colorField('color', t.color)}</div></div>
        <label class="chk"><input type="checkbox" name="external" ${t.external ? 'checked' : ''}><span>Prestataire externe <small>(ex. José, Jérôme : leurs comptes sont en lecture seule)</small></span></label>
        <label class="fld"><span>Société du prestataire</span><input name="company" value="${esc(t.company || '')}" maxlength="40" placeholder="Prestataire"></label>
        <label class="chk"><input type="checkbox" name="active" ${t.active !== false ? 'checked' : ''}><span>Actif <small>(décocher = archiver)</small></span></label>
      </form>`,
      footer: `${id ? `<button class="btn danger ghost" data-del>${U.ic('trash')} Supprimer</button>` : ''}<span class="grow"></span><button class="btn ghost" data-close>Annuler</button><button class="btn primary" data-save>${U.ic('check')} Enregistrer</button>`,
      onMount(el, m) {
        const f = el.querySelector('form');
        el.querySelectorAll('.swb').forEach(b => b.addEventListener('click', () => { f.elements.color.value = b.dataset.c; el.querySelectorAll('.swb').forEach(x => x.classList.toggle('on', x === b)); }));
        el.querySelector('[data-save]').addEventListener('click', async () => {
          t.name = f.elements.name.value.trim(); if (!t.name) return UI.toast('Nom obligatoire', 'warn');
          t.team = f.elements.team.value.trim().toUpperCase(); t.phone = f.elements.phone.value.trim(); t.color = f.elements.color.value;
          t.external = f.elements.external.checked; t.company = f.elements.company.value.trim(); t.active = f.elements.active.checked;
          const ops = [{ op: 'put', col: 'technicians', item: t }];
          if (t.team && !Store.db.settings.teams.includes(t.team)) ops.push({ op: 'set', col: 'settings', item: Object.assign(U.clone(Store.db.settings), { teams: Store.db.settings.teams.concat(t.team) }) });
          if (await Store.commit(ops, { log: { kind: 'settings', text: `${id ? 'Technicien modifié' : 'Technicien ajouté'} : ${t.name} (${t.team})` } })) { m.close(); UI.toast('Technicien enregistré', 'success'); }
        });
        const del = el.querySelector('[data-del]');
        if (del) del.addEventListener('click', async () => {
          const n = Store.db.interventions.filter(i => i.techIds.includes(id)).length;
          if (n) { if (await UI.confirm(`${esc(t.name)} a ${n} rendez-vous dans l'historique. Pour les conserver, le technicien sera <b>archivé</b> (masqué du planning) plutôt que supprimé.`, { ok: 'Archiver' })) { await Store.commit([{ op: 'put', col: 'technicians', item: Object.assign(U.clone(Store.tech(id)), { active: false }) }], { log: { kind: 'settings', text: 'Technicien archivé : ' + t.name } }); m.close(); } return; }
          if (await UI.confirm(`Supprimer définitivement ${esc(t.name)} ?`, { danger: true, ok: 'Supprimer' })) {
            await Store.commit([{ op: 'del', col: 'technicians', id }].concat(Store.db.decos.filter(d => d.techId === id).map(d => ({ op: 'del', col: 'decos', id: d.id }))).concat(Store.db.blocks.filter(b => b.techId === id).map(b => ({ op: 'del', col: 'blocks', id: b.id }))), { log: { kind: 'settings', text: 'Technicien supprimé : ' + t.name } });
            m.close();
          }
        });
      }
    });
  };

  /* ---------------------------------------------------------------- comptes */
  function tabUsers() {
    if (!Store.can('admin')) return '<p class="muted">Réservé aux administrateurs.</p>';
    const roles = { admin: ['Administrateur', 'Tout gérer : planning, comptes, paramètres'], planif: ['Planificateur', 'Créer, modifier, déplacer, supprimer des interventions'], tech: ['Technicien (lecture seule)', 'Consulter le planning et son emploi du temps, sans rien modifier'] };
    return `<div class="ad-head"><div><h3>Comptes & accès</h3><p class="muted">${Store.mode === 'server' ? 'Mode serveur partagé : chaque personne se connecte avec son compte, les droits sont vérifiés par le serveur.' : 'Mode local (ce poste uniquement) : lancez le serveur pour partager le planning entre plusieurs postes.'}</p></div><button class="btn primary" data-action="user-new">${U.ic('plus')} Créer un compte</button></div>
      <div class="roles">${Object.entries(roles).map(([k, v]) => `<div class="role r-${k}"><b>${v[0]}</b><small>${v[1]}</small></div>`).join('')}</div>
      <div class="presta-scope"><label class="fld inline"><span>${U.ic('lock')} Les comptes en lecture seule (prestataires) voient</span><select class="sel" name="prestaScope">${[['prestataires', 'le planning des prestataires uniquement'], ['soi', 'uniquement leur propre planning'], ['tous', 'tout le planning']].map(([k, l]) => `<option value="${k}" ${(Store.db.settings.prestaScope || 'prestataires') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <button class="btn sm primary" data-action="save-presta">${U.ic('check')} Enregistrer</button>
        <small class="muted">Prestataires actuels : ${esc(Store.techs().filter(t => t.external).map(t => t.name).join(', ') || 'aucun')} (case « Prestataire » dans Techniciens).${Store.mode === 'server' ? ' Le serveur ne leur envoie que ces plannings.' : ''}</small></div>
      <div class="ad-list">${Store.db.users.map(u => { const t = Store.tech(u.techId); return `<div class="ad-row ${u.disabled ? 'muted-row' : ''}">
        <span class="av lg" style="--c:${u.color || '#64748b'}">${esc(U.initials(u.name))}</span>
        <div class="ad-main"><b>${esc(u.name)} ${u.id === Store.user.id ? '<span class="pill">vous</span>' : ''}</b><small>identifiant : <code>${esc(u.username)}</code>${t ? ' · technicien ' + esc(t.name) : ''}</small></div>
        <span class="pill r-${u.role}">${esc(Store.roleLabel(u.role))}</span>
        ${u.mustChange ? '<span class="pill warn-p">mot de passe à changer</span>' : ''}${u.disabled ? '<span class="pill">désactivé</span>' : ''}
        <button class="btn sm ghost" data-action="user-edit" data-id="${u.id}">${U.ic('edit')} Modifier</button>
        <button class="btn sm ghost" data-action="user-pass" data-id="${u.id}">${U.ic('key')} Mot de passe</button>
      </div>`; }).join('')}</div>`;
  }
  Views.savePresta = el => saveSettings({ prestaScope: el.querySelector('[name="prestaScope"]').value }, 'Visibilité des prestataires modifiée');
  Views.userForm = id => {
    const u = id ? Store.db.users.find(x => x.id === id) : null;
    const d = u ? U.clone(u) : { name: '', username: '', role: 'planif', techId: '', color: PALETTE[Store.db.users.length % PALETTE.length] };
    const suggest = (() => { const a = 'abcdefghjkmnpqrstuvwxyz23456789', r = crypto.getRandomValues(new Uint32Array(8)); return Array.from(r, (x, i) => (i === 4 ? '-' : '') + a[x % a.length]).join(''); })(); // tiré au hasard (cryptographique)
    UI.modal({
      title: u ? 'Modifier le compte' : 'Créer un compte', icon: 'shield', cls: 'small',
      body: `<form class="form" autocomplete="off">
        <div class="f-grid g2"><label class="fld"><span>Nom affiché</span><input name="name" value="${esc(d.name)}" maxlength="50" autofocus></label>
        <label class="fld"><span>Identifiant de connexion</span><input name="username" value="${esc(d.username)}" maxlength="40" autocapitalize="off"></label></div>
        <div class="fld"><span>Rôle</span><div class="seg wide">${[['admin', 'Administrateur'], ['planif', 'Planificateur'], ['tech', 'Lecture seule']].map(([k, l]) => `<button type="button" data-r="${k}" class="${d.role === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
        <label class="fld"><span>Technicien associé (pour « Mon emploi du temps »)</span><select name="techId"><option value="">— aucun —</option>${Store.techs().map(t => `<option value="${t.id}" ${d.techId === t.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>
        <div class="fld"><span>Couleur</span><div class="swatches">${PALETTE.slice(0, 12).map(c => `<button type="button" class="swb ${c === d.color ? 'on' : ''}" style="--c:${c}" data-c="${c}"></button>`).join('')}<input type="hidden" name="color" value="${d.color}"></div></div>
        ${u ? `<label class="chk"><input type="checkbox" name="disabled" ${d.disabled ? 'checked' : ''}><span>Compte désactivé</span></label>` : `<label class="fld"><span>Mot de passe initial (à changer à la 1re connexion)</span><input name="password" value="${suggest}" maxlength="60"></label>`}
      </form>`,
      footer: `${u && u.id !== Store.user.id ? `<button class="btn danger ghost" data-del>${U.ic('trash')} Supprimer</button>` : ''}<span class="grow"></span><button class="btn ghost" data-close>Annuler</button><button class="btn primary" data-save>${U.ic('check')} Enregistrer</button>`,
      onMount(el, m) {
        const f = el.querySelector('form');
        f.elements.techId.addEventListener('change', () => { const t = Store.tech(f.elements.techId.value); if (t && !f.elements.name.value) { f.elements.name.value = t.name; f.elements.username.value = U.norm(t.name).replace(/[^a-z0-9]/g, ''); } });
        el.querySelectorAll('[data-r]').forEach(b => b.addEventListener('click', () => { d.role = b.dataset.r; el.querySelectorAll('[data-r]').forEach(x => x.classList.toggle('on', x === b)); }));
        el.querySelectorAll('.swb').forEach(b => b.addEventListener('click', () => { f.elements.color.value = b.dataset.c; el.querySelectorAll('.swb').forEach(x => x.classList.toggle('on', x === b)); }));
        el.querySelector('[data-save]').addEventListener('click', async () => {
          const data = { name: f.elements.name.value.trim(), username: f.elements.username.value.trim().toLowerCase(), role: d.role, techId: f.elements.techId.value || null, color: f.elements.color.value };
          if (!data.name || !data.username) return UI.toast('Nom et identifiant obligatoires', 'warn');
          try {
            if (u) { if (f.elements.disabled) data.disabled = f.elements.disabled.checked; await Store.userApi.update(u.id, data); }
            else { data.password = f.elements.password.value; await Store.userApi.create(data); }
            m.close(); UI.toast(u ? 'Compte mis à jour' : `Compte créé : ${data.username}`, 'success');
          } catch (e) { UI.toast(e.message, 'error'); }
        });
        const del = el.querySelector('[data-del]');
        if (del) del.addEventListener('click', async () => {
          if (!(await UI.confirm(`Supprimer le compte <b>${esc(u.name)}</b> ? Cette personne ne pourra plus se connecter.`, { danger: true, ok: 'Supprimer' }))) return;
          try { await Store.userApi.remove(u.id); m.close(); UI.toast('Compte supprimé', 'info'); } catch (e) { UI.toast(e.message, 'error'); }
        });
      }
    });
  };
  Views.passwordForm = (id, forced) => {
    const self = !id || id === Store.user.id;
    const u = self ? Store.user : Store.db.users.find(x => x.id === id);
    UI.modal({
      title: self ? (forced ? 'Choisissez votre mot de passe' : 'Changer mon mot de passe') : `Réinitialiser le mot de passe de ${esc(u.name)}`,
      subtitle: forced ? 'Première connexion : remplacez le mot de passe initial par le vôtre.' : '', icon: 'key', cls: 'small', locked: forced,
      body: `<form class="form" autocomplete="off">${self ? '<label class="fld"><span>Mot de passe actuel</span><input type="password" name="old" autocomplete="current-password" autofocus></label>' : ''}
        <label class="fld"><span>Nouveau mot de passe</span><input type="password" name="nw" autocomplete="new-password" ${self ? '' : 'autofocus'}></label>
        <label class="fld"><span>Confirmer</span><input type="password" name="nw2" autocomplete="new-password"></label>
        ${self ? '' : '<p class="muted">La personne devra le changer à sa prochaine connexion.</p>'}</form>`,
      footer: `${forced ? `<button type="button" class="btn ghost" data-logout>${U.ic('logout')} Se déconnecter</button>` : ''}<span class="grow"></span>${forced ? '' : '<button type="button" class="btn ghost" data-close>Annuler</button>'}<button type="button" class="btn primary" data-save>${U.ic('check')} Valider</button>`,
      onMount(el, m) {
        const f = el.querySelector('form');
        const lo = el.querySelector('[data-logout]'); if (lo) lo.addEventListener('click', () => G.App.logout());
        const go = async () => {
          if (f.elements.nw.value !== f.elements.nw2.value) return UI.toast('Les deux mots de passe ne correspondent pas', 'warn');
          try { await Store.changePassword(f.elements.old ? f.elements.old.value : '', f.elements.nw.value, self ? undefined : id); m.close(); UI.toast('Mot de passe modifié', 'success'); G.App.render(); }
          catch (e) { UI.toast(e.message, 'error'); }
        };
        el.querySelector('[data-save]').addEventListener('click', go);
        f.addEventListener('submit', e => { e.preventDefault(); go(); });
        f.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
      }
    });
  };

  /* ---------------------------------------------------------------- éditeur de lignes générique */
  /** badge (facultatif) : html affiché en bout de ligne, ex. nombre de rendez-vous qui utilisent ce type */
  function rowsEditor(key, rows, cols, addLabel, badge) {
    const row = r => `<div class="re-row">${cols.map(c => c.type === 'color' ? colorField(c.k, r[c.k] || '#94a3b8') : `<input class="inp" name="${c.k}" value="${esc(r[c.k] == null ? '' : r[c.k])}" placeholder="${esc(c.ph || '')}" style="${c.w ? `width:${c.w}` : ''}" ${c.lock && r._lock ? 'readonly' : ''} maxlength="${c.max || 40}">`).join('')}${badge ? `<span class="re-badge">${badge(r)}</span>` : ''}<button type="button" class="btn icon sm ghost" data-re-del>${U.ic('trash')}</button></div>`;
    return `<div class="re" data-re="${key}"><div class="re-h">${cols.map(c => `<span style="${c.w ? `width:${c.w}` : ''}">${c.label}</span>`).join('')}${badge ? '<span class="re-badge">Utilisation</span>' : ''}<span></span></div>
      <div class="re-body">${rows.map(row).join('')}</div>
      <template>${row({})}</template>
      <button type="button" class="btn sm ghost" data-re-add>${U.ic('plus')} ${addLabel || 'Ajouter'}</button></div>`;
  }
  function readRows(root, key) {
    return U.$$(`[data-re="${key}"] .re-body .re-row`, root).map(r => { const o = {}; U.$$('input', r).forEach(i => { o[i.name] = i.value.trim(); }); return o; });
  }
  Views.adminBind = el => {
    el.querySelectorAll('[data-re]').forEach(re => {
      re.querySelector('[data-re-add]').addEventListener('click', () => { re.querySelector('.re-body').appendChild(re.querySelector('template').content.firstElementChild.cloneNode(true)); });
      re.addEventListener('click', e => { const d = e.target.closest('[data-re-del]'); if (d) d.closest('.re-row').remove(); });
    });
  };

  /* ---------------------------------------------------------------- types */
  function tabTypes() {
    const s = Store.db.settings;
    const used = {}; Store.db.interventions.forEach(i => { used[i.type] = (used[i.type] || 0) + 1; });
    const useBadge = r => !r.code ? '<i class="pill">nouveau</i>' : used[r.code] ? `<i class="pill">${used[r.code]} rdv</i>` : '<i class="pill muted">aucun rdv</i>';
    return `<div class="ad-head"><div><h3>Types d'intervention</h3><p class="muted">Créez vos propres types avec « Ajouter un type » (ou « + Nouveau » directement dans la fiche d'un rendez-vous). Code court affiché dans la colonne « Type » (6 caractères maximum), libellé complet et couleur. Chaque type apparaît aussitôt dans les statistiques, par commune et par technicien.</p></div></div>
      ${rowsEditor('types', s.types, [{ k: 'code', label: 'Code', w: '90px', max: 6, ph: 'RAC' }, { k: 'label', label: 'Libellé', ph: 'Raccordement' }, { k: 'color', label: 'Couleur', type: 'color' }], 'Ajouter un type', useBadge)}
      <div class="ad-head sub"><div><h3>Types Déco / Reco / Autre</h3><p class="muted">Liste proposée dans la colonne Déco/Reco (déco, avisé, filtre −, filtre +, impayé, reconnexion).</p></div></div>
      ${rowsEditor('decoTypes', s.decoTypes, [{ k: 'code', label: 'Code', w: '110px', max: 12 }, { k: 'short', label: 'Affiché', w: '110px', max: 8 }, { k: 'label', label: 'Libellé' }, { k: 'color', label: 'Couleur', type: 'color' }], 'Ajouter')}
      <div class="ad-save"><button class="btn primary" data-action="save-types">${U.ic('check')} Enregistrer les types</button></div>`;
  }
  Views.saveTypes = async el => {
    const types = readRows(el, 'types').filter(r => r.code).map(r => ({ code: r.code.toUpperCase(), label: r.label || r.code.toUpperCase(), color: r.color }));
    const decoTypes = readRows(el, 'decoTypes').filter(r => r.code).map(r => ({ code: r.code.toUpperCase(), short: r.short || r.code.toUpperCase(), label: r.label || r.code, color: r.color }));
    if (!types.length || !decoTypes.length) return UI.toast('Il faut au moins un type dans chaque liste', 'warn');
    if (new Set(types.map(t => t.code)).size !== types.length) return UI.toast('Deux types ont le même code', 'warn');
    const bad = types.find(t => !Store.TYPE_CODE.test(t.code) && !Store.db.settings.types.some(x => x.code === t.code)); // les anciens codes restent acceptés
    if (bad) return UI.toast(`Code « ${bad.code} » : lettres, chiffres, + ou - seulement (6 caractères maximum)`, 'warn');
    // un type retiré (ou dont le code a changé) qui sert encore : prévenir avant d'enregistrer
    const gone = Store.db.settings.types.filter(t => !types.some(x => x.code === t.code)).map(t => ({ t, n: Store.db.interventions.filter(i => i.type === t.code).length })).filter(x => x.n);
    if (gone.length && !(await UI.confirm(`${gone.map(x => `<b>${esc(x.t.code)}</b> (${esc(x.t.label)}) : ${x.n} rendez-vous`).join('<br>')}<br><br>Ces rendez-vous garderont leur code, mais il s'affichera en gris et comptera dans « Autres codes » des statistiques. Enregistrer quand même ?`, { ok: 'Enregistrer quand même' }))) return;
    await saveSettings({ types, decoTypes }, "Types d'intervention modifiés");
  };

  /* ---------------------------------------------------------------- statuts & codes */
  function tabStatus() {
    const s = Store.db.settings;
    return `<div class="ad-head"><div><h3>Statuts</h3><p class="muted">Couleur de fond de la ligne sur le planning : « Réalisé » en jaune, « Planifié » en blanc (laissez la couleur blanche pour « aucun fond »). La case « Saisie dans Procable » de la fiche met le rendez-vous en vert.</p></div></div>
      ${rowsEditor('statuses', s.statuses.map(x => Object.assign({}, x, { color: x.color || '#ffffff', _lock: true })), [{ k: 'code', label: 'Code interne', w: '120px', lock: true, max: 20 }, { k: 'label', label: 'Libellé' }, { k: 'color', label: 'Fond', type: 'color' }], 'Ajouter un statut')}
      <label class="fld inline"><span>Statut par défaut d'un nouveau rendez-vous</span><select class="sel" name="defaultStatus">${s.statuses.map(x => `<option value="${x.code}" ${s.defaultStatus === x.code ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select></label>
      <div class="ad-head sub"><div><h3>Communes du menu déroulant</h3><p class="muted">Proposées dans la fiche d'une intervention. Leur lettre s'affiche dans la colonne V du planning (C = Colmar…). Les autres villages, écrits à la main, s'affichent en 3 lettres.</p></div></div>
      ${rowsEditor('mainCommunes', Store.mainCommunes(), [{ k: 'name', label: 'Commune', max: 60 }, { k: 'letter', label: 'Lettre V', w: '90px', max: 2 }], 'Ajouter une commune')}
      <div class="ad-head sub"><div><h3>Équipes & motifs d'absence</h3></div></div>
      <div class="f-grid g2"><label class="fld"><span>Équipes / pôles (une par ligne)</span><textarea class="inp" name="teams" rows="5">${esc(s.teams.join('\n'))}</textarea></label>
      <label class="fld"><span>Motifs de blocage (un par ligne)</span><textarea class="inp" name="blockReasons" rows="5">${esc(s.blockReasons.join('\n'))}</textarea></label></div>
      <div class="ad-save"><button class="btn primary" data-action="save-status">${U.ic('check')} Enregistrer</button></div>`;
  }
  Views.saveStatus = async el => {
    const statuses = readRows(el, 'statuses').filter(r => r.label).map(r => ({ code: r.code || U.norm(r.label).replace(/[^a-z0-9]/g, '_'), label: r.label, color: /^#fff(fff)?$/i.test(r.color) ? '' : r.color }));
    const mainCommunes = readRows(el, 'mainCommunes').filter(r => r.name).map(r => ({ name: r.name, letter: (r.letter || U.abbr3(r.name).charAt(0)).toUpperCase() }));
    const lines = n => el.querySelector(`[name="${n}"]`).value.split('\n').map(x => x.trim()).filter(Boolean);
    if (!statuses.length || !mainCommunes.length) return UI.toast('Listes incomplètes', 'warn');
    await saveSettings({ statuses, mainCommunes, defaultStatus: el.querySelector('[name="defaultStatus"]').value, teams: lines('teams').map(x => x.toUpperCase()), blockReasons: lines('blockReasons') }, 'Statuts et codes modifiés');
  };

  /* ---------------------------------------------------------------- créneaux & jours */
  function tabSlots() {
    const s = Store.db.settings;
    const modes = [['full', 'Journée'], ['am', 'Matin seul'], ['pm', 'Après-midi seul'], ['off', 'Non travaillé']];
    return `<div class="ad-head"><div><h3>Créneaux horaires</h3><p class="muted">Repris de l'ancien planning : 08h15, 09h15, 10h15, 11h15 puis 13h30, 14h30, 15h30, 16h30. Les rendez-vous existants restent à leur heure.</p></div></div>
      <div class="slot-edit">${Cal.allSlots().map(t => `<span class="se"><input type="time" class="inp" value="${t}" step="300"><button type="button" class="btn icon xs ghost" data-se-del>${U.ic('x')}</button></span>`).join('')}<button type="button" class="btn sm ghost" data-se-add>${U.ic('plus')} Créneau</button></div>
      <label class="fld inline"><span>Durée d'un créneau (minutes)</span><input class="inp" type="number" name="slotMinutes" min="15" max="240" step="5" value="${s.slotMinutes || 60}" style="width:110px"></label>
      <div class="ad-head sub"><div><h3>Jours travaillés</h3><p class="muted">Par défaut, le vendredi ne compte que la matinée, comme sur l'ancien planning.</p></div></div>
      <div class="days-edit">${[1, 2, 3, 4, 5, 6, 0].map(d => `<label class="de"><b>${U.cap(U.JOURS[d])}</b><select class="sel" name="day-${d}">${modes.map(([k, l]) => `<option value="${k}" ${(s.dayConfig[d] || 'off') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`).join('')}</div>
      <div class="ad-save"><button class="btn primary" data-action="save-slots">${U.ic('check')} Enregistrer</button></div>
      <div class="ad-head sub"><div><h3>Créneaux spéciaux</h3><p class="muted">Lignes en plus pour certains techniciens seulement (tôt le matin, entre midi et deux, en soirée…). On peut aussi les ajouter depuis le planning avec le bouton « Créneau » sous le jour.</p></div><button class="btn sm primary" data-action="xslot-new">${U.ic('plus')} Ajouter</button></div>
      <div class="ad-list">${(Store.db.extraSlots || []).slice().sort((a, b) => (b.from || '').localeCompare(a.from || '') || U.tmin(a.time) - U.tmin(b.time)).map(x => `<div class="ad-row ${x.until && x.until < U.today() ? 'muted-row' : ''}">
        <span class="xs-time">${U.tl(x.time)}</span>
        <div class="ad-main"><b>${esc(x.techIds.map(Store.techName).join(', '))}${x.label ? ` <span class="pill">${esc(x.label)}</span>` : ''}</b><small>${x.until === x.from ? 'le ' + U.dmy(x.from) : `du ${U.dmy(x.from)} ${x.until ? 'au ' + U.dmy(x.until) : '— sans fin'}`}</small></div>
        <button class="btn sm ghost" data-action="open-xslot" data-id="${x.id}">${U.ic('edit')} Modifier</button></div>`).join('') || '<p class="muted pad">Aucun créneau spécial pour le moment.</p>'}</div>`;
  }
  Views.slotsBind = el => {
    const box = el.querySelector('.slot-edit'); if (!box) return;
    box.addEventListener('click', e => {
      if (e.target.closest('[data-se-del]')) e.target.closest('.se').remove();
      if (e.target.closest('[data-se-add]')) { const sp = document.createElement('span'); sp.className = 'se'; sp.innerHTML = `<input type="time" class="inp" value="17:30" step="300"><button type="button" class="btn icon xs ghost" data-se-del>${U.ic('x')}</button>`; box.insertBefore(sp, e.target.closest('[data-se-add]')); }
    });
  };
  Views.saveSlots = async el => {
    const slots = Array.from(new Set(U.$$('.slot-edit input', el).map(i => i.value).filter(Boolean))).sort((a, b) => U.tmin(a) - U.tmin(b));
    if (!slots.length) return UI.toast('Il faut au moins un créneau', 'warn');
    const dayConfig = {}; [0, 1, 2, 3, 4, 5, 6].forEach(d => { dayConfig[d] = el.querySelector(`[name="day-${d}"]`).value; });
    if (!Object.values(dayConfig).some(v => v !== 'off')) return UI.toast('Il faut au moins un jour travaillé', 'warn');
    await saveSettings({ slots, dayConfig, slotMinutes: +el.querySelector('[name="slotMinutes"]').value || 60 }, 'Créneaux et jours modifiés');
  };

  /* ---------------------------------------------------------------- jours fériés */
  function tabHolidays() {
    const s = Store.db.settings; const y = G.App.adminYear || +U.today().slice(0, 4);
    const cfg = s.holidays || {};
    const list = H.listYear(y);
    return `<div class="ad-head"><div><h3>Jours fériés</h3><p class="muted">Calculés automatiquement pour chaque année (Pâques, Ascension, Pentecôte…). Ils bloquent toute la journée de tous les techniciens et s'affichent en rouge « ABSENT ».</p></div>
        <div class="yr"><button class="btn icon sm ghost" data-action="admin-year" data-d="-1">${U.ic('chev-l')}</button><b>${y}</b><button class="btn icon sm ghost" data-action="admin-year" data-d="1">${U.ic('chev-r')}</button></div></div>
      <label class="chk"><input type="checkbox" data-change="hol-am" ${cfg.alsaceMoselle !== false ? 'checked' : ''}><span>Inclure les jours fériés d'<b>Alsace-Moselle</b> (Vendredi saint, Saint-Étienne le 26 décembre)</span></label>
      <div class="hol-tbl">${list.map(h => `<div class="hr ${h.off ? 'off' : ''} ${h.custom ? 'cu' : ''}"><span class="h-ic">${h.icon}</span><b>${esc(h.name)}</b><span>${U.cap(U.fmtLong(h.date))}</span>${h.local ? '<span class="pill">Alsace-Moselle</span>' : ''}${h.custom ? '<span class="pill">fermeture</span>' : ''}
        <span class="grow"></span>${h.custom ? `<button class="btn sm ghost" data-action="hol-del-custom" data-date="${h.date}">${U.ic('trash')}</button>` : `<label class="switch" data-tip="${h.off ? 'Réactiver' : 'Travaillé cette année (ex. journée de solidarité)'}"><input type="checkbox" data-change="hol-toggle" data-date="${h.date}" ${h.off ? '' : 'checked'}><i></i></label>`}</div>`).join('')}</div>
      <div class="ad-head sub"><div><h3>Ajouter une fermeture / un pont</h3><p class="muted">Bloque la journée pour tous, comme un jour férié.</p></div></div>
      <div class="inline-form"><input class="inp" type="date" name="cdate" value="${y}-${U.today().slice(5)}"><input class="inp" name="cname" placeholder="ex. Pont de l'Ascension" maxlength="40"><button class="btn primary" data-action="hol-add-custom">${U.ic('plus')} Ajouter</button></div>`;
  }

  /* ---------------------------------------------------------------- données & options */
  function tabData() {
    const s = Store.db.settings, db = Store.db;
    const years = Array.from(new Set(db.interventions.map(i => i.date.slice(0, 4)))).sort();
    const size = new Blob([JSON.stringify(db)]).size;
    return `<div class="ad-head"><div><h3>Données</h3><p class="muted">${Store.mode === 'server' ? `Serveur partagé · base <code>data/db.json</code> · sauvegarde automatique chaque jour (60 jours conservés).` : `Mode local · données enregistrées dans ce navigateur. Pensez à faire une sauvegarde régulière, ou utilisez le serveur pour partager.`}</p></div></div>
      <div class="data-kpis"><div><b>${db.interventions.length}</b><span>interventions</span></div><div><b>${db.decos.length}</b><span>déco/reco</span></div><div><b>${db.blocks.length}</b><span>absences</span></div><div><b>${db.technicians.length}</b><span>techniciens</span></div><div><b>${db.users.length}</b><span>comptes</span></div><div><b>${(size / 1024).toFixed(0)} Ko</b><span>${years.length ? years[0] + ' → ' + years[years.length - 1] : '—'}</span></div></div>
      <div class="data-actions">
        <button class="btn primary" data-action="backup">${U.ic('download')} Télécharger une sauvegarde (.json)</button>
        <label class="btn ghost">${U.ic('upload')} Restaurer une sauvegarde<input type="file" accept=".json,application/json" data-change="restore" hidden></label>
        <button class="btn ghost" data-action="export-csv" data-range="all">${U.ic('download')} Exporter tout en CSV (Excel)</button>
        ${db.interventions.some(i => i.demo) ? `<button class="btn ghost" data-action="purge-demo">${U.ic('trash')} Effacer les données d'exemple (semaines 44 et 50)</button>` : ''}
      </div>
      <div class="ad-head sub"><div><h3>Options générales</h3></div></div>
      <div class="f-grid g2">
        <label class="fld"><span>Nom de l'application</span><input class="inp" name="appName" value="${esc(s.appName || 'PlanTech')}" maxlength="30"></label>
        <label class="fld"><span>Entreprise</span><input class="inp" name="company" value="${esc(s.company || '')}" maxlength="40"></label>
      </div>
      <label class="chk"><input type="checkbox" name="showProfiles" ${s.showProfiles !== false ? 'checked' : ''}><span>Afficher les profils sur l'écran de connexion</span></label>
      <label class="chk"><input type="checkbox" name="wx" ${s.weather.enabled ? 'checked' : ''}><span>Afficher la météo (Open-Meteo, gratuit, sans compte)</span></label>
      <div class="f-grid g3"><label class="fld"><span>Ville</span><input class="inp" name="city" value="${esc(s.weather.city || '')}"></label><label class="fld"><span>Latitude</span><input class="inp" name="lat" value="${s.weather.lat}"></label><label class="fld"><span>Longitude</span><input class="inp" name="lon" value="${s.weather.lon}"></label></div>
      <label class="fld"><span>Autres villages proposés en saisie libre (un par ligne) — affichés en 3 lettres sur le planning. Les communes du menu déroulant se règlent dans « Statuts & codes ».</span><textarea class="inp" name="communes" rows="6">${esc((s.communes || []).join('\n'))}</textarea></label>
      <div class="ad-save"><button class="btn primary" data-action="save-options">${U.ic('check')} Enregistrer les options</button></div>
      <div class="ad-head sub"><div><h3>Purge</h3><p class="muted">Supprime définitivement les interventions, déco/reco et absences antérieures à une date (faites une sauvegarde avant).</p></div></div>
      <div class="inline-form"><input class="inp" type="date" name="purgeBefore" value="${(+U.today().slice(0, 4) - 3)}-01-01"><button class="btn danger ghost" data-action="purge-before">${U.ic('trash')} Purger avant cette date</button></div>`;
  }
  Views.saveOptions = async el => {
    const v = n => el.querySelector(`[name="${n}"]`);
    await saveSettings({
      appName: v('appName').value.trim() || 'PlanTech', company: v('company').value.trim(), showProfiles: v('showProfiles').checked,
      weather: { enabled: v('wx').checked, city: v('city').value.trim(), lat: parseFloat(v('lat').value) || 48.0794, lon: parseFloat(v('lon').value) || 7.3585 },
      communes: v('communes').value.split('\n').map(x => x.trim()).filter(Boolean)
    }, 'Options générales modifiées');
    G.App.weather = null; G.App.loadWeather();
  };

  Views.admin = {
    id: 'admin', label: 'Administration', icon: 'gear', key: '7',
    render() {
      if (!Store.can('admin')) return '<div class="view"><div class="empty">' + U.ic('lock') + '<h3>Accès réservé aux administrateurs</h3></div></div>';
      const tab = G.App.adminTab || 'techniciens';
      const content = { techniciens: tabTechs, comptes: tabUsers, types: tabTypes, statuts: tabStatus, creneaux: tabSlots, feries: tabHolidays, donnees: tabData }[tab] || tabTechs;
      return `<div class="view v-admin"><nav class="ad-nav"><h2>${U.ic('gear')} Administration</h2>${TABS.map(([k, l, ic]) => `<button class="${k === tab ? 'on' : ''}" data-action="admin-tab" data-tab="${k}">${U.ic(ic)}<span>${l}</span></button>`).join('')}
        <div class="ad-mode">${Store.mode === 'server' ? `${U.ic('wifi')} Serveur partagé<small>v${esc((Store.serverInfo || {}).version || '')}</small>` : `${U.ic('db')} Mode local<small>ce navigateur</small>`}</div></nav>
        <section class="ad-body card">${content()}</section></div>`;
    },
    after(el) { Views.adminBind(el); Views.slotsBind(el); }
  };
})(window);
