// おりかたの画面：作品の一覧、一手ずつの折り図（canvas）、ボタンとキーボードの操作、保存。
// 折りの計算は geom.js、動きと案内の位置は view.js、作品の手順は models.js。
(function () {
  'use strict';

  const G = window.OrikataGeom;
  const V = window.OrikataView;
  const S = window.OrikataSolid;
  const { MODELS, LEVELS } = window.OrikataModels;

  const PAPER_WHITE = '#fbf7ee';
  const EDGE = 'rgba(70, 52, 30, 0.55)';
  const VALLEY = '#1f5fae';
  const MOUNTAIN = '#c2402b';
  const MARGIN = 0.1;
  const DUR = { fold: 1700, crease: 2000, turn: 1300, rotate: 1100 };

  // ---- 保存（使えないブラウザでも動くように、失敗は黙って無視する） ----
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* 保存できなくても折れる */ } }
  };
  function doneSet() {
    try { const a = JSON.parse(store.get('orikata:done') || '[]'); return new Set(Array.isArray(a) ? a.filter((x) => typeof x === 'string') : []); } catch (e) { return new Set(); }
  }
  function markDone(id) { const s = doneSet(); s.add(id); store.set('orikata:done', JSON.stringify([...s])); }

  const reduceMq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const reduced = () => !!(reduceMq && reduceMq.matches);

  const built = new Map();
  function getBuilt(m) {
    if (!built.has(m.id)) built.set(m.id, G.build(m));
    return built.get(m.id);
  }
  function colorsOf(m) { return m.start === 'white' ? { A: PAPER_WHITE, B: m.color } : { A: m.color, B: PAPER_WHITE }; }
  function shadeHex(hex, k) {
    const n = parseInt(hex.slice(1), 16);
    const r = Math.round(((n >> 16) & 255) * k), g = Math.round(((n >> 8) & 255) * k), b = Math.round((n & 255) * k);
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }

  // ---- 描く ----
  function toScreen(view, w, h) { return (q) => [w / 2 + (q[0] - view.cx) * view.s, h / 2 + (q[1] - view.cy) * view.s]; }
  function drawFacets(ctx, facets, colors, view, w, h, lw) {
    const tr = toScreen(view, w, h);
    ctx.lineJoin = 'round';
    ctx.lineWidth = lw;
    ctx.strokeStyle = EDGE;
    for (const f of facets) {
      ctx.beginPath();
      f.pts.forEach((q, i) => { const p = tr(q); if (i) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); });
      ctx.closePath();
      ctx.fillStyle = shadeHex(f.color || (f.front ? colors.A : colors.B), f.shade);
      ctx.fill();
      ctx.stroke();
    }
  }
  function drawGuide(ctx, guide, view, w, h, unit) {
    const tr = toScreen(view, w, h);
    ctx.save();
    ctx.lineCap = 'round';
    for (const l of guide.lines) {
      const a = tr(l.a), b = tr(l.b);
      ctx.strokeStyle = l.mode === 'm' ? MOUNTAIN : VALLEY;
      ctx.lineWidth = 2.2 * unit;
      ctx.setLineDash(l.mode === 'm' ? [10 * unit, 4 * unit, 2 * unit, 4 * unit] : [8 * unit, 6 * unit]);
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    }
    ctx.setLineDash([]);
    for (const ar of guide.arrows) {
      const a = tr(ar.from), b = tr(ar.to);
      const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy);
      if (d < 6 * unit) continue;
      // 少し内側から始めて内側で止め、弧にする
      const k = 0.3;
      const c = [(a[0] + b[0]) / 2 - dy * k, (a[1] + b[1]) / 2 + dx * k];
      const color = ar.mode === 'm' ? MOUNTAIN : VALLEY;
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.6 * unit;
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.quadraticCurveTo(c[0], c[1], b[0], b[1]); ctx.stroke();
      head(ctx, c, b, color, ar.mode === 'm', unit);
      if (ar.back) head(ctx, c, a, color, ar.mode === 'm', unit);
    }
    ctx.restore();
  }
  function head(ctx, from, to, color, hollow, unit) {
    const ang = Math.atan2(to[1] - from[1], to[0] - from[0]);
    const L = 13 * unit, W = 0.45;
    ctx.beginPath();
    ctx.moveTo(to[0], to[1]);
    ctx.lineTo(to[0] - L * Math.cos(ang - W), to[1] - L * Math.sin(ang - W));
    ctx.lineTo(to[0] - L * Math.cos(ang + W), to[1] - L * Math.sin(ang + W));
    ctx.closePath();
    if (hollow) { ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = color; ctx.lineWidth = 2 * unit; ctx.stroke(); } else { ctx.fillStyle = color; ctx.fill(); }
  }
  function boundsOf(facets) { return V.bounds(facets.map((f) => f.pts)); }
  // 立体の枠：どの向きに回しても大きさが変わらないように、形を囲む球から決める
  const solids = new Map();
  function solidOf(m) {
    if (!solids.has(m.id)) {
      const faces = S.solidOf(m.solid);
      let r = 0;
      for (const f of faces) for (const p of f.pts) r = Math.max(r, Math.hypot(p[0], p[1], p[2]));
      r *= 1.12; // 手前に来た所は遠近で少し大きく描く
      solids.set(m.id, { faces, box: { x0: -r, y0: -r, x1: r, y1: r } });
    }
    return solids.get(m.id);
  }
  function guideBounds(b, guide) {
    const pts = [];
    for (const l of guide.lines) pts.push(l.a, l.b);
    for (const a of guide.arrows) {
      pts.push(a.from, a.to);
      const dx = a.to[0] - a.from[0], dy = a.to[1] - a.from[1];
      pts.push([(a.from[0] + a.to[0]) / 2 - dy * 0.3, (a.from[1] + a.to[1]) / 2 + dx * 0.3]);
    }
    return pts.length ? V.union(b, V.bounds([pts])) : b;
  }

  // ---- 作品の一覧 ----
  const $ = (id) => document.getElementById(id);
  const listView = $('list-view');
  const foldView = $('fold-view');
  const cards = $('cards');
  let filter = 'all';

  function stars(n) { return '★'.repeat(n) + '☆'.repeat(3 - n); }

  function thumb(m, size) {
    const c = document.createElement('canvas');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = size * dpr; c.height = size * dpr;
    c.style.width = size + 'px'; c.style.height = size + 'px';
    c.setAttribute('aria-hidden', 'true');
    const ctx = c.getContext('2d');
    let facets, view;
    if (m.solid) {
      const so = solidOf(m);
      facets = S.project(so.faces, S.START);
      view = V.fit(so.box, c.width, c.height, 0.04, Infinity);
    } else {
      const b = getBuilt(m);
      facets = V.still(b.states[b.states.length - 1]);
      view = V.fit(boundsOf(facets), c.width, c.height, 0.1, Infinity);
    }
    drawFacets(ctx, facets, colorsOf(m), view, c.width, c.height, dpr);
    return c;
  }

  function renderList() {
    const done = doneSet();
    cards.textContent = '';
    for (const m of MODELS) {
      if (filter !== 'all' && String(m.level) !== filter) continue;
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.className = 'card';
      a.href = '#/' + m.id;
      a.style.setProperty('--paper', m.color);
      const art = document.createElement('span');
      art.className = 'card-art';
      art.appendChild(thumb(m, 112));
      const body = document.createElement('span');
      body.className = 'card-body';
      const name = document.createElement('span');
      name.className = 'card-name';
      name.textContent = m.name;
      const meta = document.createElement('span');
      meta.className = 'card-meta';
      const lv = document.createElement('span');
      lv.className = 'card-level';
      lv.textContent = stars(m.level);
      lv.setAttribute('aria-label', 'むずかしさ ' + LEVELS[m.level]);
      const st = document.createElement('span');
      st.textContent = LEVELS[m.level] + '・' + m.steps.length + '手';
      meta.append(lv, st);
      const desc = document.createElement('span');
      desc.className = 'card-desc';
      desc.textContent = m.desc;
      body.append(name, meta, desc);
      if (done.has(m.id)) {
        const ok = document.createElement('span');
        ok.className = 'card-done';
        ok.textContent = '折った';
        body.appendChild(ok);
      }
      a.append(art, body);
      li.appendChild(a);
      cards.appendChild(li);
    }
  }
  for (const btn of document.querySelectorAll('.filter')) {
    btn.addEventListener('click', () => {
      filter = btn.dataset.level;
      for (const b of document.querySelectorAll('.filter')) b.setAttribute('aria-pressed', String(b === btn));
      renderList();
    });
  }

  // ---- 折り図 ----
  const canvas = $('stage');
  const ctx = canvas.getContext('2d');
  const countEl = $('count');
  const barEl = $('bar');
  const textEl = $('text');
  const badgeEl = $('badge');
  const prevBtn = $('prev');
  const againBtn = $('again');
  const nextBtn = $('next');
  const doneEl = $('done');
  const titleEl = $('fold-title');
  const levelEl = $('fold-level');
  const controls = $('controls');

  let model = null;
  let data = null;
  let cur = 0;
  let anim = null; // { i, dir, start, dur, vb, vu, va }
  let spin = { yaw: S.START.yaw, pitch: S.START.pitch }; // 立体を見る向き
  // 立体の作品を折り終えたら、平らな形の代わりに立体を描き、指（マウス）で回せるようにする
  const solidShown = () => !!(model && model.solid && !anim && cur >= model.steps.length);
  let W = 0, H = 0, DPR = 1;

  function resize() {
    const wrap = canvas.parentElement;
    const w = wrap.clientWidth;
    if (!w) return;
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = Math.round(w * DPR); H = Math.round(w * DPR);
    canvas.width = W; canvas.height = H;
    draw();
  }
  function maxScale() { return W * (1 - 2 * MARGIN) / Math.SQRT2 * 2.2; }
  function restView(i) {
    const facets = V.still(data.states[i]);
    let b = boundsOf(facets);
    if (i < data.anims.length) b = guideBounds(b, V.guide(data.anims[i]));
    return V.fit(b, W, H, MARGIN, maxScale());
  }

  function draw(now) {
    if (!model || !W) return;
    ctx.clearRect(0, 0, W, H);
    const colors = colorsOf(model);
    if (anim) {
      const t = Math.min(1, ((now || performance.now()) - anim.start) / anim.dur);
      const tt = anim.dir > 0 ? t : 1 - t;
      const a = data.anims[anim.i];
      const facets = V.frame(a, V.foldT(tt));
      const view = V.viewAt(anim.vb, anim.vu, anim.va, tt);
      drawFacets(ctx, facets, colors, view, W, H, DPR);
      if (t >= 1) {
        cur = anim.dir > 0 ? anim.i + 1 : anim.i;
        anim = null;
        afterStep();
        return;
      }
      requestAnimationFrame(draw);
      return;
    }
    canvas.classList.toggle('is-solid', solidShown());
    if (solidShown()) {
      const so = solidOf(model);
      drawFacets(ctx, S.project(so.faces, spin), colors, V.fit(so.box, W, H, MARGIN, Infinity), W, H, DPR);
      return;
    }
    const facets = V.still(data.states[cur]);
    const view = restView(cur);
    drawFacets(ctx, facets, colors, view, W, H, DPR);
    if (cur < data.anims.length) drawGuide(ctx, V.guide(data.anims[cur]), view, W, H, DPR);
  }

  function startAnim(i, dir) {
    const a = data.anims[i];
    if (a.kind === 'note' || a.kind === 'form' || reduced()) {
      cur = dir > 0 ? i + 1 : i;
      afterStep();
      return;
    }
    // 動いている間に枠からはみ出さないように、途中の形も含めた枠を作る
    let b = V.union(boundsOf(V.still(data.states[i])), boundsOf(V.still(data.states[i + 1])));
    for (const t of [0.25, 0.5, 0.75]) b = V.union(b, boundsOf(V.frame(a, t)));
    const vu = V.fit(b, W, H, MARGIN, maxScale());
    const vi = restView(i), vn = restView(i + 1);
    anim = { i, dir, start: performance.now(), dur: DUR[a.kind] || DUR.fold, vb: vi, vu, va: vn };
    updatePanel(true);
    requestAnimationFrame(draw);
  }

  function updatePanel(moving) {
    const n = model.steps.length;
    const fin = cur >= n;
    const showing = moving && anim ? anim.i : cur;
    countEl.textContent = fin && !moving ? '完成' : '手順 ' + (showing + 1) + ' / ' + n;
    barEl.style.width = (100 * (moving && anim ? anim.i + (anim.dir > 0 ? 1 : 0) : cur) / n) + '%';
    const step = model.steps[showing];
    textEl.textContent = fin && !moving ? model.name + 'の完成です。' : step.text;
    const badge = !fin || moving ? ({ turn: '裏返す', rotate: '向きを変える', note: '形はそのまま', form: '立体にする' })[step.kind] : (model.solid ? '指で回せます' : null);
    badgeEl.hidden = !badge;
    badgeEl.textContent = badge || '';
    prevBtn.disabled = cur === 0 && !moving;
    againBtn.disabled = cur === 0 && !moving;
    nextBtn.hidden = fin && !moving;
    controls.classList.toggle('is-done', fin && !moving);
    doneEl.hidden = !(fin && !moving);
    canvas.setAttribute('aria-label', fin ? model.name + 'の完成した形' + (model.solid ? '（立体。ドラッグか、上下の矢印キーとシフトキーを押しながらの左右の矢印キーで回せます）' : '') : '手順 ' + (cur + 1) + ' の折り図。' + step.text);
  }
  function afterStep() {
    if (cur >= model.steps.length) markDone(model.id);
    store.set('orikata:step:' + model.id, String(cur));
    updatePanel(false);
    draw();
  }
  function finishAnim() {
    if (!anim) return false;
    cur = anim.dir > 0 ? anim.i + 1 : anim.i;
    anim = null;
    afterStep();
    return true;
  }
  function next() { if (!model) return; if (finishAnim()) return; if (cur < model.steps.length) startAnim(cur, 1); }
  function prev() { if (!model) return; if (finishAnim()) return; if (cur > 0) startAnim(cur - 1, -1); }
  function again() {
    if (!model) return;
    if (finishAnim()) return;
    if (cur === 0) return;
    cur -= 1;
    startAnim(cur, 1);
  }
  function restart() { anim = null; cur = 0; afterStep(); nextBtn.focus(); }

  nextBtn.addEventListener('click', next);
  prevBtn.addEventListener('click', prev);
  againBtn.addEventListener('click', again);
  $('restart').addEventListener('click', restart);
  canvas.addEventListener('click', () => { if (dragged) { dragged = false; return; } next(); });
  // 立体を回す：横に動かすと縦の軸まわり、縦に動かすと横の軸まわりに回る
  let drag = null, dragged = false;
  function turnBy(dyaw, dpitch) {
    spin = { yaw: spin.yaw + dyaw, pitch: S.clampPitch(spin.pitch + dpitch) };
    draw();
  }
  canvas.addEventListener('pointerdown', (e) => {
    dragged = false;
    if (!solidShown()) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0 };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.x = e.clientX; drag.y = e.clientY;
    drag.moved += Math.abs(dx) + Math.abs(dy);
    const k = 3.2 / Math.max(canvas.clientWidth, 1); // 画面の幅を動かすと約半周
    turnBy(dx * k, dy * k);
  });
  const endDrag = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    dragged = drag.moved > 4;
    drag = null;
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  document.addEventListener('keydown', (e) => {
    if (foldView.hidden || e.altKey || e.ctrlKey || e.metaKey) return;
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'BUTTON' && (e.key === ' ' || e.key === 'Enter')) return;
    if (solidShown()) {
      const step = 0.2;
      if (e.key === 'ArrowUp') { e.preventDefault(); turnBy(0, -step); return; }
      if (e.key === 'ArrowDown') { e.preventDefault(); turnBy(0, step); return; }
      if (e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); turnBy(e.key === 'ArrowLeft' ? -step : step, 0); return; }
    }
    if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); next(); } else if (e.key === 'ArrowLeft') { e.preventDefault(); prev(); }
  });

  function openModel(m) {
    model = m;
    data = getBuilt(m);
    anim = null;
    spin = { yaw: S.START.yaw, pitch: S.START.pitch };
    const saved = parseInt(store.get('orikata:step:' + m.id) || '0', 10);
    cur = Number.isInteger(saved) && saved >= 0 && saved <= m.steps.length ? saved : 0;
    if (cur >= m.steps.length) cur = 0;
    titleEl.textContent = m.name;
    levelEl.textContent = stars(m.level) + ' ' + LEVELS[m.level] + '・' + m.steps.length + '手';
    foldView.style.setProperty('--paper', m.color);
    document.title = m.name + 'の折り方｜おりかた';
    listView.hidden = true;
    foldView.hidden = false;
    store.set('orikata:last', m.id);
    resize();
    updatePanel(false);
    draw();
  }
  function showList() {
    model = null; anim = null;
    foldView.hidden = true;
    listView.hidden = false;
    document.title = 'おりかた｜一手ずつ動く折り紙の折り方';
    renderList();
  }
  function route() {
    const id = decodeURIComponent(location.hash.replace(/^#\/?/, ''));
    const m = MODELS.find((x) => x.id === id);
    if (m) { openModel(m); window.scrollTo(0, 0); titleEl.focus({ preventScroll: true }); } else showList();
  }
  window.addEventListener('hashchange', route);
  if (window.ResizeObserver) new ResizeObserver(() => { if (!foldView.hidden) resize(); }).observe(canvas.parentElement);
  else window.addEventListener('resize', resize);
  route();
})();
