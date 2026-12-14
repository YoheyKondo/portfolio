(() => {
'use strict';
const S = window.SZ;
const KEY = 'shizuku-yomi-v1';
const LV = {warn: '結露しやすい', mid: '結露に注意', safe: '結露しにくい'};
const DEF = () => ({to: 2, cur: 0, rooms: [{n: '寝室', ti: 18, rh: 55, win: 'single'}, {n: 'リビング', ti: 21, rh: 45, win: 'double'}]});
const MAX_ROOMS = 12;

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const f1 = x => (Math.round(x * 10) / 10).toFixed(1).replace('-0.0', '0.0');
const num = x => String(Math.round(x * 10) / 10);
const inR = (x, k) => typeof x === 'number' && isFinite(x) && x >= S.LIMITS[k][0] && x <= S.LIMITS[k][1];

// 保存値を読み込み、壊れている部分は既定値で補う
function load() {
  const d = DEF();
  let v = null;
  try { v = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { v = null; }
  if (!v || typeof v !== 'object') return d;
  const rooms = Array.isArray(v.rooms) ? v.rooms.filter(r => r && typeof r === 'object').slice(0, MAX_ROOMS).map((r, i) => ({
    n: (typeof r.n === 'string' && r.n.trim()) ? r.n.trim().slice(0, 20) : '部屋' + (i + 1),
    ti: inR(r.ti, 'ti') ? r.ti : 20,
    rh: inR(r.rh, 'rh') ? r.rh : 50,
    win: S.GLASS.some(g => g.id === r.win) ? r.win : 'single'
  })) : [];
  const st = {
    to: inR(v.to, 'to') ? v.to : d.to,
    rooms: rooms.length ? rooms : d.rooms,
    cur: 0
  };
  st.cur = Number.isInteger(v.cur) && v.cur >= 0 && v.cur < st.rooms.length ? v.cur : 0;
  return st;
}
let st = load();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} };
const cur = () => st.rooms[st.cur] || st.rooms[0];
const calc = r => S.judge(r.ti, r.rh, st.to, r.win);

/* ---------- トップ ---------- */
function renderTop() {
  $('#roomsHead').textContent = `保存した部屋 · 今夜の最低 ${num(st.to)}℃ で判定`;
  $('#rooms').innerHTML = st.rooms.map((r, i) => {
    const c = calc(r);
    return `<button class="room" type="button" data-room="${i}"><b>${esc(r.n)}</b><small>${esc(c.glass.n)} · ${num(r.ti)}℃ ${num(r.rh)}% · 上限の目安 ${Math.floor(c.safe)}%</small><span class="tag ${c.lv}">${LV[c.lv]}</span></button>`;
  }).join('');
}

/* ---------- 入力 ---------- */
function fillForm() {
  const r = cur();
  $('#room').innerHTML = st.rooms.map((x, i) => `<option value="${i}">${esc(x.n)}</option>`).join('');
  $('#room').value = String(st.cur);
  $('#win').innerHTML = S.GLASS.map(g => `<option value="${g.id}">${esc(g.n)}（U値 ${esc(g.range)}）</option>`).join('');
  $('#rname').value = r.n;
  $('#ti').value = num(r.ti); $('#rh').value = num(r.rh); $('#to').value = num(st.to);
  $('#win').value = r.win;
  $('#addRoom').disabled = st.rooms.length >= MAX_ROOMS;
  $('#delRoom').disabled = st.rooms.length <= 1;
  ['#ti', '#rh', '#to', '#rname'].forEach(s => $(s).removeAttribute('aria-invalid'));
  ['#eTi', '#eRh', '#eTo', '#eName'].forEach(s => { $(s).textContent = ''; });
}
const MSG = {
  ti: '室温は 0〜40℃ の数字で入れてください。',
  rh: '湿度は 1〜100% の数字で入れてください。',
  to: '最低気温は −30〜30℃ の数字で入れてください。'
};
// フォームの値を読み、正しければ部屋に書き込んで true を返す
function readForm() {
  const vals = {ti: S.parseNum($('#ti').value), rh: S.parseNum($('#rh').value), to: S.parseNum($('#to').value)};
  let ok = true;
  for (const k of ['ti', 'rh', 'to']) {
    const good = inR(vals[k], k);
    const box = $('#' + k), err = $('#e' + k[0].toUpperCase() + k.slice(1));
    if (good) { box.removeAttribute('aria-invalid'); err.textContent = ''; }
    else { box.setAttribute('aria-invalid', 'true'); err.textContent = MSG[k]; if (ok) box.focus(); ok = false; }
  }
  const name = $('#rname').value.trim().slice(0, 20);
  if (!name) { $('#rname').setAttribute('aria-invalid', 'true'); $('#eName').textContent = '部屋の名前を入れてください。'; ok = false; }
  else { $('#rname').removeAttribute('aria-invalid'); $('#eName').textContent = ''; }
  if (!ok) return false;
  const r = cur();
  r.n = name; r.ti = vals.ti; r.rh = vals.rh; r.win = $('#win').value; st.to = vals.to;
  save();
  return true;
}

/* ---------- 結果 ---------- */
function drawPane(r, c) {
  const W = 384, H = 380, gx = 14, gy = 14, gw = 200, gh = H - 28;
  const fog = c.lv === 'warn' ? 0.8 : c.lv === 'mid' ? 0.38 : 0.05;
  let s = 7; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647;
  let g = `<defs><linearGradient id="gl" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1b5a6b"/><stop offset="1" stop-color="#0b2f3a"/></linearGradient></defs>`;
  g += `<rect x="${gx}" y="${gy}" width="${gw}" height="${gh}" rx="6" fill="url(#gl)" stroke="#e8f4f7" stroke-width="6"/>`;
  g += `<line x1="${gx + gw / 2}" y1="${gy}" x2="${gx + gw / 2}" y2="${gy + gh}" stroke="#e8f4f7" stroke-width="5"/>`;
  for (let i = 0; i < 5; i++) {
    const bx = gx + 8 + i * gw / 5, bh = gh * (0.12 + rnd() * 0.12);
    g += `<rect x="${(bx).toFixed(1)}" y="${(gy + gh - bh - 3).toFixed(1)}" width="${(gw / 5 - 8).toFixed(1)}" height="${bh.toFixed(1)}" fill="#08232c"/><rect x="${(bx + 6).toFixed(1)}" y="${(gy + gh - bh + 6).toFixed(1)}" width="6" height="6" fill="#f2b544" opacity=".8"/>`;
  }
  g += `<circle cx="${gx + gw * 0.74}" cy="${gy + gh * 0.18}" r="13" fill="#e8f4f7" opacity=".8"/>`;
  g += `<rect x="${gx + 3}" y="${(gy + gh * (1 - fog)).toFixed(1)}" width="${gw - 6}" height="${(gh * fog - 3).toFixed(1)}" fill="#e8f4f7" opacity=".55"/>`;
  const n = Math.round(fog * 26);
  for (let i = 0; i < n; i++) {
    const x = gx + 10 + rnd() * (gw - 20), y = gy + gh * (1 - fog) + rnd() * gh * fog * 0.9, rr = 2 + rnd() * 4;
    g += `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="${rr.toFixed(1)}" ry="${(rr * 1.3).toFixed(1)}" fill="#e8f4f7" opacity=".9"/>`;
    if (rnd() > .6) g += `<line x1="${x.toFixed(1)}" y1="${y.toFixed(1)}" x2="${x.toFixed(1)}" y2="${Math.min(gy + gh - 4, y + 10 + rnd() * 30).toFixed(1)}" stroke="#e8f4f7" stroke-width="1.5" opacity=".7"/>`;
  }
  // 温度の目盛り
  const lo = Math.min(-5, Math.floor(Math.min(c.ts, c.td, st.to) / 5) * 5), hi = Math.max(25, Math.ceil(r.ti / 5) * 5);
  const sx = 262, ty = t => gy + gh - (t - lo) / (hi - lo) * gh;
  g += `<line x1="${sx}" y1="${gy}" x2="${sx}" y2="${gy + gh}" stroke="#e8f4f7" stroke-width="3"/>`;
  for (let t = lo; t <= hi; t += 5) g += `<line x1="${sx - 6}" y1="${ty(t).toFixed(1)}" x2="${sx}" y2="${ty(t).toFixed(1)}" stroke="#e8f4f7"/><text x="${sx - 10}" y="${(ty(t) + 5).toFixed(1)}" text-anchor="end" font-size="13" fill="#9fc4cd">${t}</text>`;
  // ラベルが重ならないよう上下にずらす
  const marks = [{t: r.ti, col: '#e8f4f7', lab: '室温'}, {t: c.ts, col: '#4fd1bd', lab: '窓'}, {t: c.td, col: '#ff8a6a', lab: '露点'}]
    .map(m => ({...m, y: ty(m.t)})).sort((a, b) => a.y - b.y);
  let last = -Infinity;
  marks.forEach(m => { m.ly = Math.max(m.y + 5, last + 18); last = m.ly; });
  g += marks.map(m => `<circle cx="${sx}" cy="${m.y.toFixed(1)}" r="7" fill="${m.col}"/><text x="${sx + 12}" y="${m.ly.toFixed(1)}" font-size="14" font-weight="700" fill="${m.col}">${m.lab} ${f1(m.t)}℃</text>`).join('');
  $('#pane').innerHTML = `<svg viewBox="0 0 ${W} ${H}">${g}</svg>`;
}

function drawChart(r) {
  const W = 640, H = 300, ml = 46, mr = 120, mt = 14, mb = 34, x0 = -10, x1 = 15, y0 = 20;
  const X = t => ml + (t - x0) / (x1 - x0) * (W - ml - mr), Y = h => mt + (100 - h) / (100 - y0) * (H - mt - mb);
  let g = '';
  for (let h = y0; h <= 100; h += 20) g += `<line x1="${ml}" x2="${W - mr}" y1="${Y(h)}" y2="${Y(h)}" stroke="var(--line)"/><text x="${ml - 6}" y="${Y(h) + 4}" text-anchor="end">${h}%</text>`;
  for (let t = x0; t <= x1; t += 5) g += `<text x="${X(t)}" y="${H - 12}" text-anchor="middle">${t}℃</text>`;
  const labels = [];
  S.GLASS.forEach(w => {
    const me = w.id === r.win; let d = '';
    for (let t = x0; t <= x1 + 1e-9; t += 0.5) {
      const h = Math.max(y0, S.rhLimit(r.ti, S.surfaceTemp(r.ti, t, w.u)));
      d += (d ? 'L' : 'M') + X(t).toFixed(1) + ' ' + Y(h).toFixed(1);
    }
    const hEnd = Math.max(y0, S.rhLimit(r.ti, S.surfaceTemp(r.ti, x1, w.u)));
    g += `<path d="${d}" fill="none" stroke="${me ? 'var(--warn)' : 'var(--sub)'}" stroke-width="${me ? 3.5 : 1.5}" opacity="${me ? 1 : .6}"/>`;
    labels.push({y: Y(hEnd) + 4, me, s: w.s});
  });
  // 線の右端のラベルが重ならないよう上下にずらす
  labels.sort((a, b) => a.y - b.y);
  let ly = -Infinity;
  labels.forEach(l => { l.y = Math.max(l.y, ly + 15); ly = l.y; });
  g += labels.map(l => `<text x="${X(x1) + 6}" y="${l.y.toFixed(1)}" style="fill:${l.me ? 'var(--warn)' : 'var(--sub)'};font-weight:${l.me ? 700 : 400}">${esc(l.s)}</text>`).join('');
  const px = X(Math.max(x0, Math.min(x1, st.to))), py = Y(Math.max(y0, r.rh));
  const out = st.to < x0 || st.to > x1 ? '（範囲外）' : '';
  g += `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="7" style="fill:var(--ink)"/><text x="${(px + 10).toFixed(1)}" y="${(py - 10).toFixed(1)}" style="fill:var(--ink);font-weight:700;font-size:13px">今夜 ${num(r.rh)}%${out}</text>`;
  $('#chart').innerHTML = `<svg viewBox="0 0 ${W} ${H}">${g}</svg>`;
}

function renderResult() {
  const r = cur(), c = calc(r);
  $('#verdict').className = 'big ' + c.lv;
  $('#verdict').textContent = `${r.n}：${LV[c.lv]}`;
  $('#vsub').textContent = `${c.glass.n} · 室温 ${num(r.ti)}℃ · 湿度 ${num(r.rh)}% · 外 ${num(st.to)}℃ の場合（目安）`;
  const diff = (c.gap >= 0 ? '+' : '') + f1(c.gap);
  $('#vexp').textContent = c.lv === 'warn'
    ? `窓ガラスの表面が露点以下まで冷える見込みです（差 ${diff}℃）。今の湿度のままだと、ガラスの中央部まで結露しやすい状態です。`
    : c.lv === 'mid'
      ? `窓ガラスの表面と露点の差が ${diff}℃ しかありません。推定の誤差を考えると、結露することがあります。`
      : `窓ガラスの表面は露点より ${f1(c.gap)}℃ 高い見込みです。ガラスの中央部は結露しにくい状態です。`;
  $('#fTs').textContent = f1(c.ts) + '℃';
  $('#fTd').textContent = f1(c.td) + '℃';
  $('#fOn').textContent = c.onset >= 100 ? '100%' : Math.floor(c.onset) + '%';
  $('#fMax').textContent = Math.floor(c.safe) + '%';

  const tips = [];
  const lim = Math.floor(c.safe);
  if (c.lv !== 'safe') {
    tips.push(`<li><b>湿度を ${lim}% 以下に近づける</b>加湿器を使っている場合は、寝る前に設定を下げるか止めると、ガラス中央部の結露は起きにくくなる見込みです。開放型のストーブの上でやかんを沸かす、洗濯物を部屋干しするなども湿気を増やします。</li>`);
    if (lim < 40) tips.push(`<li><b>湿度だけで防ぐのは難しい条件です</b>上限の目安が ${lim}% と、乾燥しすぎの目安（40%）を下回ります。湿度を下げすぎず、換気や窓の断熱と組み合わせてください。</li>`);
  } else {
    tips.push(`<li><b>湿度は ${lim}% までが目安</b>夜に加湿器を強めたり、部屋干しをしたりして湿度が上がると、結露しやすくなります。</li>`);
  }
  tips.push(`<li><b>寝る前に5分ほど窓を開けて換気</b>室内の湿った空気を入れかえると、結露が軽くなります。料理中や入浴後も換気扇を回しましょう。</li>`);
  if (c.lv !== 'safe') tips.push(`<li><b>ついた水はこまめに拭き取る</b>サッシの下にある、水を流す溝の流れもよくしておきましょう。</li>`);
  if ((r.win === 'single' || r.win === 'double') && c.lv !== 'safe') {
    const alt = S.judge(r.ti, r.rh, st.to, 'lowe');
    tips.push(`<li><b>窓の断熱を強めると根本的に減らせます</b>内窓（二重窓）の設置やガラスの交換で、窓の表面温度が上がります。同じ条件で Low-E複層ガラスなら、結露しはじめる湿度は約 ${Math.floor(alt.onset)}% の計算です（<a href="guide/why-windows-fog.html">ガラスの種類で比べる</a>）。</li>`);
  }
  $('#tips').innerHTML = tips.join('');
  drawPane(r, c);
  drawChart(r);
}

/* ---------- 画面切り替え ---------- */
const VIEWS = ['top', 'check', 'result'];
function show() {
  const h = location.hash.slice(1);
  const v = VIEWS.includes(h) ? h : 'top';
  document.querySelectorAll('section.view').forEach(s => s.classList.toggle('on', s.id === 'v-' + v));
  document.querySelectorAll('nav a[data-v]').forEach(a => {
    if (a.dataset.v === (v === 'result' ? 'check' : v)) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  if (v === 'top') renderTop();
  if (v === 'check') fillForm();
  if (v === 'result') renderResult();
  window.scrollTo(0, 0);
}

document.addEventListener('click', e => {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.back !== undefined) { if (history.length > 1) history.back(); else location.hash = 'top'; return; }
  if (t.dataset.room !== undefined) { st.cur = +t.dataset.room; save(); location.hash = 'result'; return; }
  if (t.id === 'addRoom') {
    if (st.rooms.length >= MAX_ROOMS) return;
    const r = cur();
    st.rooms.push({n: '部屋' + (st.rooms.length + 1), ti: r.ti, rh: r.rh, win: r.win});
    st.cur = st.rooms.length - 1; save(); fillForm(); $('#rname').focus(); return;
  }
  if (t.id === 'delRoom') {
    if (st.rooms.length <= 1) return;
    let ok = true;
    try { ok = window.confirm(`「${cur().n}」を削除しますか？`); } catch (err) { ok = true; }
    if (!ok) return;
    st.rooms.splice(st.cur, 1); st.cur = Math.max(0, st.cur - 1); save(); fillForm();
  }
});
$('#room').addEventListener('change', () => { st.cur = +$('#room').value || 0; save(); fillForm(); });
$('#form').addEventListener('submit', e => { e.preventDefault(); if (readForm()) location.hash = 'result'; });

window.addEventListener('hashchange', show);
show();
})();
