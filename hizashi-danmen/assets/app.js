(() => {
'use strict';
const HZ = window.HZ, CITIES = window.HZ_CITIES;
const KEY = 'hizashi-danmen-v1';
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

const DIRS = {180:'南',135:'南東',225:'南西',90:'東',270:'西',45:'北東',315:'北西',0:'北'};
const SEASONS = {winter:{name:'冬至',m:12,d:22}, equinox:{name:'春分',m:3,d:21}, summer:{name:'夏至',m:6,d:21}};
const WHY = {night:'日が出ていない時間', behind:'太陽が窓の向きと反対側か、ほぼ真横', building:'前の建物の影', wall:'バルコニーの腰壁の影', over:'上の階のバルコニーの陰'};
const DEF = {city:'tokyo', dir:180, floor:3, balc:1.2, bh:12, bd:14, season:'winter', custom:'', t:12, win:'haki', head:2.0, fh:2.9, room:6, over:true, wall:true};
const NUM = {floor:[1,60,1], balc:[0,3,0.1], bh:[0,200,0.5], bd:[0.5,200,0.5], t:[4,20,1/60], head:[1.2,3.5,0.1], fh:[2.5,4.5,0.1], room:[2,15,0.5]};
const WALL_H = 1.1;

// 保存値を読み込み、壊れた値は既定値に戻す
function sanitize(v) {
  const s = {...DEF};
  if (!v || typeof v !== 'object') return s;
  if (CITIES.some(c => c.id === v.city)) s.city = v.city;
  if (Object.hasOwn(DIRS, String(v.dir))) s.dir = +v.dir;
  for (const k of Object.keys(NUM)) {
    const n = Number(v[k]);
    if (Number.isFinite(n)) s[k] = Math.min(NUM[k][1], Math.max(NUM[k][0], n));
  }
  s.floor = Math.round(s.floor);
  if ((typeof v.season === 'string' && Object.hasOwn(SEASONS, v.season)) || v.season === 'custom') s.season = v.season;
  if (typeof v.custom === 'string' && parseDate(v.custom)) s.custom = v.custom;
  if (s.season === 'custom' && !s.custom) s.season = 'winter';
  if (v.win === 'haki' || v.win === 'koshi') s.win = v.win;
  if (typeof v.over === 'boolean') s.over = v.over;
  if (typeof v.wall === 'boolean') s.wall = v.wall;
  s.head = Math.min(s.head, s.fh - HZ.SLAB - 0.05);
  if (s.win === 'koshi') s.head = Math.max(s.head, 1.2);
  return s;
}
function parseDate(str) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str || '');
  if (!m) return null;
  const y = +m[1], mo = +m[2], d = +m[3];
  if (y < 1901 || y > 2099 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCMonth() !== mo - 1) return null;
  return {y, m:mo, d};
}
let S;
try { S = sanitize(JSON.parse(localStorage.getItem(KEY) || 'null')); } catch (e) { S = sanitize(null); }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} };

// これから来るその季節の日付（今日を過ぎていれば来年）
function seasonDate(key) {
  const now = new Date(); const s = SEASONS[key];
  let y = now.getFullYear();
  const today = now.getMonth() * 100 + now.getDate(), that = (s.m - 1) * 100 + s.d;
  if (today > that) y++;
  return {y, m:s.m, d:s.d};
}
const dateOf = st => (st.season === 'custom' && parseDate(st.custom)) || seasonDate(st.season === 'custom' ? 'winter' : st.season);
const ymd = d => `${d.y}-${String(d.m).padStart(2,'0')}-${String(d.d).padStart(2,'0')}`;
const md = d => `${d.m}月${d.d}日`;
const cityOf = st => CITIES.find(c => c.id === st.city) || CITIES[0];
const params = st => ({floor:st.floor, fh:st.fh, sill: st.win === 'koshi' ? 0.9 : 0, head:st.head, balc:st.balc, over:st.over, wall:st.wall, wallH:WALL_H, bh:st.bh, bd:st.bd, room:st.room});
const hm = h => { let m = Math.round(h * 60); m = Math.max(0, Math.min(1440, m)); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2,'0')}`; };
const f1 = x => (Math.round(x * 10) / 10).toFixed(1);
const seasonLabel = st => st.season === 'custom' ? md(dateOf(st)) : SEASONS[st.season].name;

function at(st, h) {
  const c = cityOf(st), date = dateOf(st);
  const s = HZ.sunPos(date, h, c.lat, c.lon);
  const r = HZ.section(params(st), s.alt, HZ.relAngle(s.az, st.dir));
  return {sun:s, r};
}
function dayInfo(st) {
  const c = cityOf(st), date = dateOf(st);
  const d = HZ.daySpans(date, c, st.dir, params(st));
  const tr = HZ.transit(date, c.lon);
  const noon = at(st, tr);
  return {...d, tr, noon};
}
const spansText = sp => sp.length ? sp.map(([a, b]) => `${hm(a)}〜${hm(b)}`).join('、') : 'なし';
const depthText = r => !r.lit ? '届かない' : (r.near >= r.room ? '奥の壁だけ' : (r.far >= r.room ? `${f1(r.room)}m（奥の壁まで）` : `${f1(r.far)}m`));

// ---- 断面図 ----
function draw(svg, st, h) {
  const W = svg.clientWidth || 600, H = svg.clientHeight || 360;
  const {sun, r} = at(st, h); const p = params(st);
  const hf = (st.floor - 1) * st.fh, SL = HZ.SLAB;
  const L = st.bh > 0 ? -(st.bd + 3.5) : -Math.max(6, st.balc + 4), R = st.room + 0.8;
  const topY = Math.max(st.bh, hf + 2 * st.fh) + 2.5;
  const k = Math.min(W / (R - L), (H - 30) / topY);
  const ox = W - R * k - 4, gy = H - 22;
  const X = x => +(ox + x * k).toFixed(1), Y = y => +(gy - y * k).toFixed(1), K = v => +(v * k).toFixed(1);
  let g = '';
  const fig = svg.parentNode; if (fig && fig.classList) fig.classList.toggle('night', sun.alt <= 0);
  // 地面
  g += `<rect x="0" y="${gy}" width="${W}" height="${H - gy}" fill="#5b6b52"/>`;
  // 前の建物
  if (st.bh > 0) {
    const bx = X(-st.bd - 6);
    g += `<rect x="${bx}" y="${Y(st.bh)}" width="${K(6)}" height="${K(st.bh)}" fill="#a9a59c"/>`;
    for (let y = 1; y + 1.4 < st.bh; y += 3) g += `<rect x="${X(-st.bd - 5)}" y="${Y(y + 1.4)}" width="${K(4)}" height="${K(1.2)}" fill="#8d897f"/>`;
    g += `<text x="${Math.max(4, bx)}" y="${Math.max(16, Y(st.bh) - 8)}">前の建物 ${st.bh}m</text>`;
    g += `<line x1="${X(-st.bd)}" y1="${gy + 9}" x2="${X(0)}" y2="${gy + 9}" stroke="#fff" stroke-width="1.5"/><text x="${(X(-st.bd) + X(0)) / 2}" y="${H - 4}" text-anchor="middle">距離 ${st.bd}m</text>`;
  }
  // 自分の建物
  const nTop = st.floor + 1, bTop = nTop * st.fh;
  g += `<rect x="${X(0)}" y="${Y(bTop)}" width="${K(R)}" height="${K(bTop)}" fill="#c9c6bf"/>`;
  for (let f = 1; f <= nTop; f++) g += `<rect x="${X(0)}" y="${Y(f * st.fh)}" width="${K(R)}" height="${Math.max(1, K(SL))}" fill="#a9a59c"/>`;
  // 部屋
  g += `<rect x="${X(0.2)}" y="${Y(hf + st.fh - SL)}" width="${K(st.room - 0.2)}" height="${K(st.fh - SL)}" fill="#f4efe6"/>`;
  g += `<rect x="${X(-0.02)}" y="${Y(hf + st.head)}" width="${Math.max(3, K(0.24))}" height="${K(st.head - p.sill)}" fill="#9fd3ff" opacity=".9"/>`;
  // バルコニー（各階）
  if (st.balc > 0) {
    for (let f = 1; f <= nTop; f++) {
      if (f > st.floor && !st.over) break;
      const y0 = (f - 1) * st.fh;
      if (f > 1) g += `<rect x="${X(-st.balc)}" y="${Y(y0)}" width="${K(st.balc)}" height="${Math.max(2, K(SL))}" fill="#a9a59c"/>`;
      if (st.wall) g += `<rect x="${X(-st.balc)}" y="${Y(y0 + WALL_H)}" width="${Math.max(2, K(0.12))}" height="${K(WALL_H)}" fill="#a9a59c"/>`;
      else g += `<path d="M${X(-st.balc)} ${Y(y0 + WALL_H)} H${X(0)} M${X(-st.balc)} ${Y(y0)} V${Y(y0 + WALL_H)}" stroke="#7d796f" stroke-width="2" fill="none"/>`;
    }
  }
  // 光
  const front = sun.alt > 0 && Math.abs(HZ.relAngle(sun.az, st.dir)) < HZ.GRAZE;
  if (front) {
    const tp = Math.tan(sun.alt * Math.PI / 180) / Math.cos(HZ.relAngle(sun.az, st.dir) * Math.PI / 180); // 見かけの高度の正接
    const outY = (y0) => y0 + (0 - L) * tp; // 左端での高さ
    if (r.lit) {
      const yT = hf + r.hi, yB = hf + r.lo;
      const endT = r.far <= st.room ? [r.far, hf] : [st.room, hf + r.hi - st.room * tp];
      const endB = r.near <= st.room ? [r.near, hf] : [st.room, hf + r.lo - st.room * tp];
      const inside = [[0, yT], endT];
      if (endT[0] === st.room && endB[0] !== st.room) inside.push([st.room, hf]);
      inside.push(endB, [0, yB]);
      const pts = a => a.map(([x, y]) => `${X(x)},${Y(y)}`).join(' ');
      g += `<polygon points="${pts([[L, outY(yT)], [0, yT], [0, yB], [L, outY(yB)]])}" fill="#ffc83d" opacity=".2"/>`;
      g += `<polygon points="${pts(inside)}" fill="#ffc83d" opacity=".38"/>`;
      g += `<line x1="${X(L)}" y1="${Y(outY(yT))}" x2="${X(endT[0])}" y2="${Y(endT[1])}" stroke="#ffc83d" stroke-width="2.5"/>`;
      g += `<line x1="${X(L)}" y1="${Y(outY(yB))}" x2="${X(endB[0])}" y2="${Y(endB[1])}" stroke="#ffc83d" stroke-width="1.5" stroke-dasharray="5 4"/>`;
      if (r.near < st.room) g += `<rect x="${X(r.near)}" y="${Y(hf) - 6}" width="${Math.max(2, X(Math.min(r.far, st.room)) - X(r.near))}" height="6" fill="#ffc83d"/>`;
      g += `<text x="${Math.min(W - 80, Math.max(60, (X(Math.min(r.near, st.room)) + X(Math.min(r.far, st.room))) / 2))}" y="${Y(hf) + 18}" text-anchor="middle">${r.near >= st.room ? '奥の壁に当たる' : '床の ' + depthText(r) + ' 先まで'}</text>`;
    } else {
      const y0 = hf + st.head;
      g += `<line x1="${X(L)}" y1="${Y(outY(y0))}" x2="${X(0)}" y2="${Y(y0)}" stroke="#ffc83d" stroke-width="1.5" stroke-dasharray="4 5" opacity=".8"/>`;
    }
    // 太陽
    const ang = Math.atan(tp), dx = -Math.cos(ang), dy = -Math.sin(ang); // 画面上の向き（左上）
    const sx = X(0), sy = Y(hf + (r.lit ? r.hi : st.head));
    let d = Math.min(dx < 0 ? (sx - 22) / -dx : 1e9, dy < 0 ? (sy - 22) / -dy : 1e9, 260);
    d = Math.max(0, d);
    g += `<circle cx="${(sx + dx * d).toFixed(1)}" cy="${(sy + dy * d).toFixed(1)}" r="13" fill="#ffc83d"/>`;
    g += `<text x="${Math.min(W - 6, X(0) - 8)}" y="${Math.max(16, Y(hf + st.fh) - 6)}" text-anchor="end">見かけの高度 ${Math.round(ang * 180 / Math.PI)}°</text>`;
  }
  if (!r.lit) g += `<text x="${X(st.room / 2)}" y="${Y(hf) - 14}" text-anchor="middle">直射なし（${WHY[r.why] || ''}）</text>`;
  g += `<text x="${X(st.room / 2)}" y="${Y(hf + st.fh - SL) + 18}" text-anchor="middle">${st.floor}階の部屋</text>`;
  svg.innerHTML = g;
  return r;
}

// ---- 画面 ----
function heroFigs(el, st) {
  const d = dayInfo(st);
  el.innerHTML = `<div><b>${f1(d.hours)}時間</b><span>${esc(seasonLabel(st))}に窓へ直射</span></div><div><b>${esc(depthText(d.noon.r))}</b><span>南中時の床の奥行き</span></div><div><b>${Math.round(d.noon.sun.alt)}°</b><span>南中高度（${hm(d.tr)}）</span></div>`;
}
function condText(st) {
  const c = cityOf(st);
  return `${c.name}・${DIRS[st.dir]}向き・${st.floor}階・前の建物 ${st.bh > 0 ? `高さ${st.bh}m／距離${st.bd}m` : 'なし'}・バルコニー${st.balc}m`;
}
function renderTop() {
  const st = {...DEF};
  const tr = HZ.transit(dateOf(st), cityOf(st).lon);
  draw($('svgTop'), st, tr); heroFigs($('heroFigs'), st);
  $('topCond').textContent = `図の条件：${condText(st)}、冬至の南中時（${hm(tr)}）。`;
}
function fillForm() {
  $('city').value = S.city; $('dir').value = String(S.dir);
  for (const k of ['floor','balc','bh','bd','head','fh','room']) $(k).value = S[k];
  $('win').value = S.win; $('over').checked = S.over; $('wall').checked = S.wall;
  $('t').value = S.t; $('date').value = ymd(dateOf(S));
  for (const b of $('season').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.s === S.season));
}
function renderTool() {
  $('tLabel').textContent = hm(S.t);
  const r = draw($('svgTool'), S, S.t);
  const {sun} = at(S, S.t); const d = dayInfo(S);
  $('tSun').textContent = sun.alt > 0 ? `／太陽の高度 ${Math.round(sun.alt)}°・方位 ${Math.round(sun.az)}°（北=0°）` : '／太陽は地平線の下';
  $('liveFigs').innerHTML = `<div><b>${f1(d.hours)}時間</b><span>${esc(seasonLabel(S))}に窓へ直射</span></div><div><b>${esc(depthText(r))}</b><span>${hm(S.t)} の床の奥行き</span></div>`;
  const c = cityOf(S), rs = HZ.riseSet(dateOf(S), c.lat, c.lon);
  $('dayNote').textContent = `${md(dateOf(S))}の${c.name}：日の出 ${rs.rise == null ? '—' : hm(rs.rise)}・南中 ${hm(rs.transit)}・日の入り ${rs.set == null ? '—' : hm(rs.set)}`;
}
function readForm() {
  const v = {...S};
  v.city = $('city').value; v.dir = +$('dir').value;
  for (const k of ['floor','balc','bh','bd','head','fh','room']) { const x = $(k).value; if (x !== '') v[k] = +x; }
  v.win = $('win').value; v.over = $('over').checked; v.wall = $('wall').checked; v.t = +$('t').value;
  S = sanitize(v); save(); renderTool();
}
function rowsFor(st) {
  const keys = ['winter','equinox','summer'];
  const list = keys.map(k => ({label: SEASONS[k].name + `（${md(seasonDate(k))}）`, short: SEASONS[k].name, st: {...st, season:k}}));
  if (st.season === 'custom') list.push({label: md(dateOf(st)) + '（指定日）', short: md(dateOf(st)), st});
  return list.map(o => ({...o, d: dayInfo(o.st)}));
}
function renderSummary() {
  const rows = rowsFor(S);
  $('sumTitle').textContent = `冬至の直射は1日 約${f1(rows[0].d.hours)}時間`;
  $('sumCond').textContent = condText(S);
  const pos = h => Math.max(0, Math.min(100, (h - 4) / 16 * 100));
  $('tlRows').innerHTML = rows.map(o => `<div class="tl"><b>${esc(o.short)}</b><div class="bar">${o.d.spans.map(([a, b]) => `<i style="left:${pos(a)}%;width:${Math.max(0.5, pos(b) - pos(a))}%"></i>`).join('')}<u style="left:${pos(o.d.tr)}%"></u></div><span class="v">${f1(o.d.hours)}時間</span></div>`).join('');
  $('sumRows').innerHTML = rows.map(o => `<tr><td>${esc(o.label)}</td><td class="wrapc">${esc(spansText(o.d.spans))}</td><td>${f1(o.d.hours)}時間</td><td>${hm(o.d.tr)}</td><td>${f1(o.d.noon.sun.alt)}°</td><td>${esc(depthText(o.d.noon.r))}</td></tr>`).join('');
  const w = rows[0].d, s = rows[2].d; let note = '';
  if (s.hours < w.hours && S.balc > 0 && S.over && S.dir >= 135 && S.dir <= 225) note = `夏至は太陽が高く、上の階のバルコニー（奥行き${S.balc}m）が窓への直射を遮る時間が長くなります。夏の日差しを遮るのは、冷房の負担を減らす面では利点です。`;
  if (w.hours === 0 && w.noon.r.why === 'building') note = '冬至は南中時でも前の建物の影に入ります。階が上がるか、前の建物との距離が広がると変わります。';
  $('sumNote').textContent = note;
  $('memo').textContent = `【日当たりメモ】${condText(S)}\n` + rows.map(o => `${o.label}: 直射 ${spansText(o.d.spans)}（計${f1(o.d.hours)}時間）／南中 ${hm(o.d.tr)}・高度${Math.round(o.d.noon.sun.alt)}°・床の奥行き ${depthText(o.d.noon.r)}`).join('\n') + '\n※ヒザシ断面による簡易計算の目安。左右の建物・樹木などは含まない';
}

// ---- 画面切り替え ----
const VIEWS = ['top','tool','summary'];
const cur = () => { const v = location.hash.slice(1); return VIEWS.includes(v) ? v : 'top'; };
function paint() {
  const v = cur();
  if (v === 'top') renderTop();
  if (v === 'tool') { fillForm(); renderTool(); }
  if (v === 'summary') renderSummary();
}
function show() {
  const v = cur();
  for (const id of VIEWS) $('v-' + id).classList.toggle('on', id === v);
  for (const a of document.querySelectorAll('#nav a[data-v]')) { if (a.dataset.v === v) a.setAttribute('aria-current','page'); else a.removeAttribute('aria-current'); }
  paint(); window.scrollTo(0, 0);
}

$('city').innerHTML = CITIES.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
for (const id of ['city','dir','floor','balc','bh','bd','t','win','head','fh','room','over','wall']) $(id).addEventListener(id === 't' ? 'input' : 'change', readForm);
for (const id of ['floor','balc','bh','bd']) $(id).addEventListener('input', () => { if ($(id).value !== '' && $(id).checkValidity()) readForm(); });
$('season').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; S.season = b.dataset.s; save(); fillForm(); renderTool(); });
$('date').addEventListener('change', () => { if (parseDate($('date').value)) { S.season = 'custom'; S.custom = $('date').value; save(); } fillForm(); renderTool(); });
$('toTransit').addEventListener('click', () => { S.t = Math.round(HZ.transit(dateOf(S), cityOf(S).lon) * 60) / 60; save(); fillForm(); renderTool(); });
$('resetBtn').addEventListener('click', () => { S = {...DEF}; save(); fillForm(); renderTool(); });
$('copyMemo').addEventListener('click', () => {
  const txt = $('memo').textContent;
  Promise.resolve().then(() => navigator.clipboard.writeText(txt)).then(() => { $('copied').textContent = 'コピーしました'; }, () => { $('copied').textContent = 'コピーできませんでした。メモを長押しして選択してください'; });
});
document.addEventListener('click', e => { if (e.target.closest('[data-back]')) { if (history.length > 1) history.back(); else location.hash = 'top'; } });
window.addEventListener('hashchange', show);
let rt = null; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(paint, 120); });
show();
})();
