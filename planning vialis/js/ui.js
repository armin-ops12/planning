/* PlanTech — composants d'interface : toasts, modales, menus, popovers, info-bulles, effet 3D, glisser-déposer */
(function (G) {
  'use strict';
  const U = G.U;
  const UI = {};

  /* ================================================================ toasts */
  UI.toast = (msg, kind, opt) => {
    kind = kind || 'info'; opt = opt || {};
    const box = document.getElementById('toasts'); if (!box) return;
    const icons = { info: 'check', success: 'check', warn: 'alert', error: 'alert', remote: 'refresh' };
    const el = document.createElement('div');
    el.className = `toast t-${kind}`;
    el.innerHTML = `<span class="t-ic">${U.ic(icons[kind] || 'check')}</span><span class="t-msg">${opt.html ? msg : U.esc(msg)}</span>` +
      (opt.action ? `<button class="t-act">${U.esc(opt.action.label)}</button>` : '') + '<button class="t-x" aria-label="Fermer">' + U.ic('x') + '</button>';
    box.appendChild(el);
    while (box.children.length > 5) box.firstChild.remove();
    const close = () => { el.classList.add('out'); setTimeout(() => el.remove(), 300); };
    el.querySelector('.t-x').onclick = close;
    if (opt.action) el.querySelector('.t-act').onclick = () => { close(); opt.action.fn(); };
    setTimeout(close, opt.ms || (opt.action ? 6500 : 4200));
    return close;
  };

  /* ================================================================ modales */
  const stack = [];
  UI.modal = o => {
    const host = document.getElementById('modals');
    const bd = document.createElement('div');
    bd.className = 'modal-bd';
    bd.innerHTML = `<div class="modal ${o.wide ? 'wide' : ''} ${o.cls || ''}" role="dialog" aria-modal="true">
      <div class="modal-h">${o.icon ? `<span class="mh-ic" style="${o.iconColor ? `--c:${o.iconColor}` : ''}">${U.ic(o.icon)}</span>` : ''}<div class="mh-t"><h3>${o.title || ''}</h3>${o.subtitle ? `<small>${o.subtitle}</small>` : ''}</div>
      ${o.locked ? '' : `<button type="button" class="btn icon ghost m-x" data-close aria-label="Fermer">${U.ic('x')}</button>`}</div>
      <div class="modal-b">${o.body || ''}</div>${o.footer ? `<div class="modal-f">${o.footer}</div>` : ''}</div>`;
    host.appendChild(bd);
    const el = bd.querySelector('.modal');
    let closed = false;
    const close = v => {
      if (closed) return; closed = true;
      bd.classList.add('out');
      const i = stack.indexOf(api); if (i >= 0) stack.splice(i, 1);
      setTimeout(() => bd.remove(), 220);
      o.onClose && o.onClose(v);
    };
    const api = { el, close, bd, locked: !!o.locked };
    stack.push(api);
    bd.addEventListener('mousedown', e => { if (e.target === bd) bd._down = true; });
    bd.addEventListener('mouseup', e => { if (e.target === bd && bd._down && !o.sticky && !o.locked) close(); bd._down = false; });
    el.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => close()));
    o.onMount && o.onMount(el, api);
    setTimeout(() => { const f = el.querySelector('[autofocus]') || el.querySelector('input:not([type=hidden]):not([disabled]),select,textarea'); if (f && !o.noFocus) f.focus(); }, 60);
    return api;
  };
  UI.topModal = () => stack[stack.length - 1] || null;
  UI.closeTop = () => { const m = UI.topModal(); if (m) { if (!m.locked) m.close(); return true; } return false; };
  UI.closeAll = () => { stack.slice().forEach(m => m.close()); };
  UI.confirm = (text, opt) => new Promise(res => {
    opt = opt || {};
    UI.modal({
      title: opt.title || 'Confirmation', icon: opt.danger || opt.warn ? 'alert' : 'help', iconColor: opt.danger ? '#ef4444' : opt.warn ? '#f59e0b' : undefined, cls: 'small',
      body: `<p class="confirm-t">${text}</p>`,
      footer: `<button class="btn ghost" data-close>Annuler</button><button class="btn ${opt.danger ? 'danger' : 'primary'}" data-ok>${opt.ok || 'Confirmer'}</button>`,
      onMount: (el, m) => { const b = el.querySelector('[data-ok]'); b.onclick = () => { m.close(true); }; setTimeout(() => b.focus(), 80); },
      onClose: v => res(v === true)
    });
  });

  /* ================================================================ menus & popovers */
  let pop = null;
  UI.closePop = () => { if (pop) { pop.el.remove(); pop.onClose && pop.onClose(); pop = null; } };
  UI.popover = (anchor, html, opt) => {
    opt = opt || {};
    UI.closePop();
    const el = document.createElement('div');
    el.className = 'pop ' + (opt.cls || '');
    el.innerHTML = html;
    document.getElementById('layer').appendChild(el);
    let x, y;
    if (anchor && anchor.getBoundingClientRect) {
      const r = anchor.getBoundingClientRect();
      x = opt.alignRight ? r.right - el.offsetWidth : r.left; y = r.bottom + 6;
      if (y + el.offsetHeight > innerHeight - 8) y = Math.max(8, r.top - el.offsetHeight - 6);
    } else { x = anchor.x; y = anchor.y; if (y + el.offsetHeight > innerHeight - 8) y = Math.max(8, innerHeight - el.offsetHeight - 8); }
    x = U.clamp(x, 8, innerWidth - el.offsetWidth - 8);
    el.style.left = x + 'px'; el.style.top = y + 'px';
    pop = { el, anchor, onClose: opt.onClose };
    opt.onMount && opt.onMount(el);
    return el;
  };
  UI.menu = (anchor, items, opt) => {
    const html = items.filter(Boolean).map((it, i) => it.sep ? '<div class="m-sep"></div>' : it.head ? `<div class="m-head">${it.head}</div>` :
      `<button class="m-item ${it.danger ? 'danger' : ''} ${it.checked ? 'on' : ''}" data-i="${i}" ${it.disabled ? 'disabled' : ''}>${it.icon ? U.ic(it.icon) : (it.swatch ? `<i class="sw" style="background:${it.swatch}"></i>` : '<i class="sp"></i>')}<span>${it.label}</span>${it.kbd ? `<kbd>${it.kbd}</kbd>` : ''}${it.checked ? U.ic('check', 'm-ck') : ''}</button>`).join('');
    const list = items.filter(Boolean);
    return UI.popover(anchor, `<div class="menu">${html}</div>`, Object.assign({}, opt, {
      onMount: el => el.querySelectorAll('.m-item').forEach(b => b.addEventListener('click', e => {
        const it = list[+b.dataset.i]; if (!it.keep) UI.closePop(); it.fn && it.fn(e);
      }))
    }));
  };
  document.addEventListener('mousedown', e => { if (pop && !pop.el.contains(e.target) && !(pop.anchor && pop.anchor.contains && pop.anchor.contains(e.target))) UI.closePop(); }, true);
  window.addEventListener('resize', () => UI.closePop());

  /* ================================================================ info-bulles & carte de survol */
  const tip = document.createElement('div'); tip.className = 'tip';
  let tipT = null;
  document.addEventListener('mouseover', e => {
    const t = e.target.closest && e.target.closest('[data-tip]');
    if (!t || (G.DnD && G.DnD.active)) return;
    clearTimeout(tipT);
    tipT = setTimeout(() => {
      if (!document.body.contains(t)) return;
      tip.innerHTML = U.tipHtml(t.dataset.tip); document.body.appendChild(tip);
      const r = t.getBoundingClientRect();
      let x = r.left + r.width / 2 - tip.offsetWidth / 2, y = r.top - tip.offsetHeight - 8;
      if (y < 4) y = r.bottom + 8;
      tip.style.left = U.clamp(x, 6, innerWidth - tip.offsetWidth - 6) + 'px'; tip.style.top = y + 'px';
      tip.classList.add('on');
    }, 280);
  });
  UI.hideTip = () => { clearTimeout(tipT); tip.classList.remove('on'); tip.remove(); };
  document.addEventListener('mouseout', e => { const t = e.target.closest && e.target.closest('[data-tip]'); if (t) UI.hideTip(); });

  const hc = document.createElement('div'); hc.className = 'hovercard';
  let hcT = null, hcFor = null;
  UI.hideHC = () => { clearTimeout(hcT); hc.classList.remove('on'); hcFor = null; };
  document.addEventListener('mouseover', e => {
    const t = e.target.closest && e.target.closest('[data-hc]');
    if (!t) return;
    if (!G.Store.prefs.hover || (G.DnD && G.DnD.active) || t === hcFor) return;
    clearTimeout(hcT);
    hcT = setTimeout(() => {
      if (!document.body.contains(t) || (G.DnD && G.DnD.active)) return;
      const html = G.Views && G.Views.hoverHtml ? G.Views.hoverHtml(t.dataset.hc, t.dataset.kind) : '';
      if (!html) return;
      hcFor = t; hc.innerHTML = html; document.body.appendChild(hc);
      const r = t.getBoundingClientRect();
      let x = r.right + 10, y = r.top;
      if (x + hc.offsetWidth > innerWidth - 8) x = r.left - hc.offsetWidth - 10;
      if (x < 8) x = U.clamp(r.left, 8, innerWidth - hc.offsetWidth - 8);
      y = U.clamp(y, 8, innerHeight - hc.offsetHeight - 8);
      hc.style.left = x + 'px'; hc.style.top = y + 'px';
      hc.classList.add('on');
    }, 450);
  });
  document.addEventListener('mouseout', e => {
    const t = e.target.closest && e.target.closest('[data-hc]');
    if (t && (!e.relatedTarget || !t.contains(e.relatedTarget))) UI.hideHC();
  });
  document.addEventListener('mousedown', UI.hideHC, true);

  /* ================================================================ inclinaison 3D (tuiles) */
  let tiltEl = null;
  document.addEventListener('pointermove', e => {
    if (!document.body.classList.contains('fx-on') || e.pointerType === 'touch') return;
    const t = e.target.closest && e.target.closest('[data-tilt]');
    if (tiltEl && tiltEl !== t) { tiltEl.style.removeProperty('--rx'); tiltEl.style.removeProperty('--ry'); tiltEl.classList.remove('tilting'); tiltEl = null; }
    if (!t || (G.DnD && G.DnD.active)) return;
    tiltEl = t; t.classList.add('tilting');
    const r = t.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
    const k = +(t.dataset.tilt || 7);
    t.style.setProperty('--rx', ((0.5 - py) * k).toFixed(2) + 'deg');
    t.style.setProperty('--ry', ((px - 0.5) * k).toFixed(2) + 'deg');
    t.style.setProperty('--gx', (px * 100).toFixed(1) + '%');
    t.style.setProperty('--gy', (py * 100).toFixed(1) + '%');
  }, { passive: true });

  /* ================================================================ glisser-déposer (souris + tactile) */
  const DnD = { active: false };
  let st = null;
  const THRESH = 6;

  function dropInfo(x, y) {
    const el = document.elementFromPoint(x, y);
    if (!el) return null;
    const z = el.closest('[data-drop]');
    if (!z) return null;
    return { el: z, kind: z.dataset.drop, tech: z.dataset.tech, date: z.dataset.date, time: z.dataset.time, hol: z.dataset.hol === '1', off: z.dataset.off === '1' };
  }
  function clearHi() { U.$$('.drop-hi').forEach(e => e.classList.remove('drop-hi', 'bad', 'warn')); }
  function scroller(el) { let p = el; while (p && p !== document.body) { const s = getComputedStyle(p); if (/(auto|scroll)/.test(s.overflowY + s.overflowX) && (p.scrollHeight > p.clientHeight || p.scrollWidth > p.clientWidth)) return p; p = p.parentElement; } return document.getElementById('view'); }

  function onDown(e) {
    if (e.button !== 0 || !G.Store.can('edit')) return;
    const rs = e.target.closest('[data-resize]');
    const el = e.target.closest('[data-drag]');
    if (!el) return;
    if (e.target.closest('a,button,input,select,textarea')) return;
    st = { x: e.clientX, y: e.clientY, el, kind: el.dataset.drag, id: el.dataset.id, srcTech: el.dataset.srcTech, resize: !!rs, pid: e.pointerId, started: false, lx: e.clientX };
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointercancel', cancel);
    if (rs) e.preventDefault();
  }
  function begin() {
    st.started = true; DnD.active = true;
    UI.hideHC(); UI.closePop(); tip.remove();
    document.body.classList.add(st.resize ? 'is-resizing' : 'is-dragging');
    if (st.resize) { st.box = st.el.parentElement; st.origH = st.el.style.getPropertyValue('--n'); st.el.classList.add('resizing'); return; }
    const r = st.el.getBoundingClientRect();
    const g = st.el.cloneNode(true);
    g.classList.add('drag-ghost'); g.removeAttribute('data-hc');
    g.style.width = r.width + 'px'; g.style.height = Math.min(r.height, 120) + 'px';
    // le fantôme garde la taille de texte et les colonnes de sa carte (vue ajustée, carte étroite…)
    const cs = getComputedStyle(st.el);
    ['--rh', '--lg', '--cols-it', '--cols-deco'].forEach(k => { const val = cs.getPropertyValue(k); if (val) g.style.setProperty(k, val); });
    g.style.fontSize = cs.fontSize;
    Array.from(st.el.children).forEach((c, i) => { if (getComputedStyle(c).display === 'none' && g.children[i]) g.children[i].style.display = 'none'; });
    st.offX = st.x - r.left; st.offY = st.y - r.top;
    document.body.appendChild(g);
    st.ghost = g;
    st.el.classList.add('drag-src');
    st.label = document.createElement('div'); st.label.className = 'drag-label'; document.body.appendChild(st.label);
    st.scroll = scroller(st.el);
  }
  function onMove(e) {
    if (!st) return;
    if (!st.started) { if (Math.hypot(e.clientX - st.x, e.clientY - st.y) < THRESH) return; begin(); }
    e.preventDefault();
    if (st.resize) return resizeMove(e);
    const vx = U.clamp((e.clientX - st.lx) * 1.4, -14, 14); st.lx = e.clientX;
    st.ghost.style.transform = `translate3d(${e.clientX - st.offX}px,${e.clientY - st.offY}px,0) rotate(${vx * 0.35}deg) rotateY(${vx}deg) rotateX(8deg) scale(1.04)`;
    clearHi();
    const d = dropInfo(e.clientX, e.clientY);
    st.target = null;
    const want = st.kind === 'deco' ? 'deco' : 'slot';
    if (d && d.kind === want) {
      st.target = d;
      const bad = d.hol || d.off;
      let blk = null;  // technicien bloqué à cet endroit (absence) : on prévient, le dépôt reste possible
      if (want === 'slot') {
        const box = d.el.parentElement; const slots = U.$$('[data-drop="slot"]', box);
        const it = G.Store.db.interventions.find(x => x.id === st.id);
        const i0 = slots.indexOf(d.el); const n = Math.min((it && it.span) || 1, slots.length - i0);
        const times = slots.map(s => s.dataset.time);
        if (!bad) blk = G.Store.blocksOn(d.date, d.tech).find(b => { const r = G.Cal.blockRange(times, b); return r && r[0] < i0 + n && i0 < r[0] + r[1]; }) || null;
        for (let i = i0; i < i0 + n; i++) slots[i].classList.add('drop-hi'), bad && slots[i].classList.add('bad'), blk && slots[i].classList.add('warn');
      } else { d.el.classList.add('drop-hi'); if (bad) d.el.classList.add('bad'); }
      const t = G.Store.tech(d.tech);
      st.label.innerHTML = `${bad ? '⛔ ' : blk ? '⚠ ' : ''}${U.esc(t ? t.name : '')} · ${U.dayShort(d.date)} ${U.dm(d.date)}${d.time ? ' · ' + U.tl(d.time) : ''}${blk ? ` · <b>bloqué (${U.esc(blk.reason || 'absent')})</b>` : ''}${(e.ctrlKey || e.altKey) ? ' · <b>copie</b>' : ''}`;
      st.label.style.transform = `translate3d(${e.clientX + 16}px,${e.clientY + 18}px,0)`;
      st.label.classList.add('on');
    } else st.label.classList.remove('on');
    autoScroll(e);
  }
  function autoScroll(e) {
    const s = st.scroll; if (!s) return;
    const r = s.getBoundingClientRect(); const m = 60;
    let dy = 0, dx = 0;
    if (e.clientY < r.top + m) dy = -(r.top + m - e.clientY) / 3; else if (e.clientY > r.bottom - m) dy = (e.clientY - (r.bottom - m)) / 3;
    if (e.clientX < r.left + m) dx = -(r.left + m - e.clientX) / 3; else if (e.clientX > r.right - m) dx = (e.clientX - (r.right - m)) / 3;
    if (dx || dy) s.scrollBy(dx, dy);
  }
  function resizeMove(e) {
    const slots = U.$$('[data-drop="slot"]', st.box);
    const it = G.Store.db.interventions.find(x => x.id === st.id); if (!it) return;
    const i0 = slots.findIndex(s => s.dataset.time === it.time); if (i0 < 0) return;
    let last = i0;
    slots.forEach((s, i) => { const r = s.getBoundingClientRect(); if (i >= i0 && e.clientY >= r.top) last = i; });
    const n = Math.max(1, last - i0 + 1);
    st.newSpan = n;
    const pm = slots.findIndex(s => s.classList.contains('pm1'));
    st.el.style.setProperty('--n', n);
    st.el.style.setProperty('--gin', pm > 0 && i0 < pm && i0 + n > pm ? 1 : 0);
  }
  function cleanup() {
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerup', onUp);
    document.removeEventListener('pointercancel', cancel);
    clearHi();
    if (st) { if (st.ghost) st.ghost.remove(); if (st.label) st.label.remove(); st.el.classList.remove('drag-src', 'resizing'); }
    document.body.classList.remove('is-dragging', 'is-resizing');
    DnD.active = false;  // aussitôt : le planning se redessine dès le lâcher, sans attente
  }
  function cancel() {
    if (st && st.resize && st.origH != null) st.el.style.setProperty('--n', st.origH);
    cleanup(); st = null;
  }
  function onUp(e) {
    const s = st; if (!s) return;
    const started = s.started;
    if (started) { DnD.suppressClick = true; setTimeout(() => { DnD.suppressClick = false; }, 50); }
    cleanup(); st = null;
    if (!started) return;
    if (s.resize) { if (s.newSpan) G.Actions.resize(s.id, s.newSpan); return; }
    if (!s.target) return;
    const copy = e.ctrlKey || e.altKey;
    if (s.kind === 'deco') G.Actions.moveDeco(s.id, s.target, copy);
    else G.Actions.moveItem(s.id, s.srcTech, s.target, copy);
  }
  document.addEventListener('pointerdown', onDown);
  document.addEventListener('click', e => { if (DnD.suppressClick) { e.stopPropagation(); e.preventDefault(); DnD.suppressClick = false; } }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && st && st.started) { cancel(); } });
  DnD.cancel = () => { if (st) cancel(); };

  G.UI = UI; G.DnD = DnD;
})(window);
