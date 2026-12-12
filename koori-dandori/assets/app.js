(() => {
'use strict';
const R = window.KD_RECIPES, SETS = window.KD_SETS;
const KEY = 'koori-dandori-v1';
const LN = {hand:'手もと', mw:'レンジ', cool:'冷ます'};
const KN = {cut:'下ごしらえ', fry:'炒める・焼く', simmer:'煮る・ゆでる', mw:'レンジ', cool:'冷ます', pack:'袋詰め'};
const SEASON = new Set(['大さじ','小さじ','少々']);

let st = {sel:['tori','meat','kinoko','aona'], b:2, s:2, mw:true, done:[]};
try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); if (v && Array.isArray(v.sel)) st = Object.assign(st, v); } catch (e) {}
st.sel = st.sel.filter(id => R.some(r => r.id === id));
if (![1,2,3].includes(st.b)) st.b = 2;
if (![2,4].includes(st.s)) st.s = 2;
st.mw = st.mw !== false;
if (!Array.isArray(st.done)) st.done = [];
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} };
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = m => `${Math.floor(m/60)}:${String(m%60).padStart(2,'0')}`;
const picked = () => R.filter(r => st.sel.includes(r.id));

// レンジがない場合はレンジの作業をコンロでゆでる作業に置き換える
const stepsOf = r => r.steps.map(([k,d,l]) => (k === 'mw' && !st.mw) ? ['simmer', d + 2, l.replace('レンジで加熱','鍋でゆでる')] : [k,d,l]);

// 貪欲法: 各料理の次の作業のうち、いちばん早く始められるものから順に割り当てる
function plan() {
  let hand = 0, mw = 0; const stove = Array(st.b).fill(0); const out = [];
  const q = picked().map(r => ({r, steps: stepsOf(r), i:0, t:0}));
  while (q.some(s => s.i < s.steps.length)) {
    let best = null;
    for (const s of q) {
      if (s.i >= s.steps.length) continue;
      const [k,d,l] = s.steps[s.i]; let t = s.t, bi = -1;
      if (k === 'cut' || k === 'pack' || k === 'fry') t = Math.max(t, hand);
      if (k === 'fry' || k === 'simmer') { bi = stove.indexOf(Math.min(...stove)); t = Math.max(t, stove[bi]); }
      if (k === 'mw') t = Math.max(t, mw);
      const rem = s.steps.slice(s.i).reduce((a,x) => a + x[1], 0);
      if (!best || t < best.t || (t === best.t && rem > best.rem)) best = {s,t,k,d,l,bi,rem};
    }
    const {s,t,k,d,l,bi} = best, e = t + d;
    if (k === 'cut' || k === 'pack' || k === 'fry') hand = e;
    if (bi >= 0) stove[bi] = e;
    if (k === 'mw') mw = e;
    const lane = bi >= 0 ? 's' + bi : (k === 'mw' ? 'mw' : k === 'cool' ? 'cool' : 'hand');
    out.push({r:s.r, k, l, t, e, lane}); s.t = e; s.i++;
  }
  return out;
}
const seqTotal = () => picked().reduce((a,r) => a + stepsOf(r).reduce((b,x) => b + x[1], 0), 0);

function renderSets() {
  $('#sets').innerHTML = SETS.map((s,i) => `<button class="set" data-set="${i}"><b>${esc(s.n)}</b><span class="sub">${esc(s.d)}</span></button>`).join('');
}
function renderPick() {
  $('#reclist').innerHTML = R.map(r => {
    const t = r.steps.reduce((a,x) => a + x[1], 0);
    const fire = r.steps.some(x => x[0] === 'fry' || x[0] === 'simmer');
    const on = st.sel.includes(r.id);
    return `<label class="rec${on?' sel':''}"><input type="checkbox" data-r="${r.id}" ${on?'checked':''}><span><span class="nm">${esc(r.name)}</span><span class="chips"><span class="chip">${esc(r.kind)}</span><span class="chip">作業 ${t}分</span>${fire?'<span class="chip fire">コンロを使う</span>':''}${r.steps.some(x=>x[0]==='mw')?'<span class="chip">レンジ</span>':''}</span></span></label>`;
  }).join('');
  document.getElementById('b' + st.b).checked = true;
  document.getElementById('s' + st.s).checked = true;
  $('#mw').checked = st.mw;
  const p = plan(); const end = p.length ? Math.max(...p.map(x => x.e)) : 0;
  $('#pickSum').innerHTML = st.sel.length ? `<b>${st.sel.length}品</b>・順番に作ると${seqTotal()}分 → 並行で<b>約${end}分</b>` : '料理を1つ以上えらんでください';
  $('#go').disabled = !st.sel.length;
}
function renderPlan() {
  if (!st.sel.length) { location.hash = 'pick'; return; }
  const p = plan(); const end = Math.max(1, ...p.map(x => x.e)); const seq = seqTotal();
  $('#big').innerHTML = `<div><b>${end}分</b>全体の時間の目安</div><div><b>${Math.max(0, seq - end)}分</b>順番に作るより短縮</div><div><b>${st.sel.length}品</b>コンロ${st.b}口${st.mw?'・レンジあり':''}</div>`;
  const lanes = ['hand', ...Array.from({length:st.b}, (_,i) => 's' + i), ...(st.mw ? ['mw'] : []), 'cool'];
  const step = end > 60 ? 15 : 10; const ticks = []; for (let m = 0; m <= end; m += step) ticks.push(m);
  $('#gantt').innerHTML = lanes.map(ln => {
    const bars = p.filter(x => x.lane === ln).map(x => `<div class="bar" style="left:${x.t/end*100}%;width:${(x.e-x.t)/end*100}%;background:${x.r.c}" title="${esc(x.r.name)}：${esc(x.l)}">${esc(x.l)}</div>`).join('');
    const name = ln[0] === 's' ? 'コンロ' + (+ln.slice(1) + 1) : LN[ln];
    return `<div class="lane"><span class="ln">${name}</span><div class="track">${bars}</div></div>`;
  }).join('') + `<div class="axis"><span></span><div class="tk">${ticks.map(m => `<span style="left:${m/end*100}%">${m}分</span>`).join('')}</div></div>`;
  const items = p.slice().sort((a,b) => a.t - b.t || a.lane.localeCompare(b.lane));
  $('#todo').innerHTML = items.map(x => {
    const id = x.r.id + '-' + x.k + '-' + x.t; const dn = st.done.includes(id);
    const tm = (x.k === 'simmer' || x.k === 'mw' || x.k === 'cool' || x.k === 'fry');
    return `<li class="${dn?'dn':''}"><button class="tbtn" data-done="${id}" aria-pressed="${dn}" aria-label="${fmt(x.t)}の作業を終わりにする"><time>${fmt(x.t)}</time></button><span><span class="tx">${esc(x.l)}</span><br><span class="k">${esc(x.r.name)}・${KN[x.k]}・${x.e-x.t}分</span></span>${tm ? `<button class="tbtn" data-tm="${x.e-x.t}" data-tn="${esc(x.r.name)}：${esc(x.l)}">タイマー</button>` : '<span></span>'}</li>`;
  }).join('');
}
const addDays = (d,n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const md = d => `${d.getMonth()+1}/${d.getDate()}`;
const nice = (q,u) => u === 'g' ? Math.round(q) + 'g' : (Math.round(q*100)/100) + ' ' + u;
function shopList() {
  const k = st.s / 2; const m = new Map();
  picked().forEach(r => r.ing.forEach(([n,q,u]) => { const key = n + '|' + u; m.set(key, (m.get(key) || 0) + q * k); }));
  const all = [...m].map(([key,q]) => { const [n,u] = key.split('|'); return {n, q: nice(q,u), season: SEASON.has(u)}; });
  return {food: all.filter(x => !x.season), season: all.filter(x => x.season)};
}
function renderDone() {
  if (!st.sel.length) { location.hash = 'pick'; return; }
  const rs = picked(); const {food, season} = shopList();
  $('#shop').innerHTML = food.map(x => `<li><span>${esc(x.n)}</span><span>${esc(x.q)}</span></li>`).join('');
  $('#season').innerHTML = season.map(x => `<li><span>${esc(x.n)}</span><span>${esc(x.q)}</span></li>`).join('');
  $('#shopNote').textContent = `${rs.length}品・${st.s}人分ずつ。同じ食材はまとめて合計しています。`;
  const today = new Date();
  $('#labels').innerHTML = rs.map(r => `<div class="lbl"><b>${esc(r.name)}</b>冷凍 ${md(today)}<br>食べ切り目安 <span class="soon">${md(addDays(today,21))}</span></div>`).join('');
}

const VIEWS = ['top','pick','plan','done'];
function show() {
  const v = VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'top';
  document.querySelectorAll('section.view').forEach(s => s.classList.toggle('on', s.id === 'v-' + v));
  document.querySelectorAll('nav a[data-v]').forEach(a => { if (a.dataset.v === (v === 'top' ? 'top' : 'pick')) a.setAttribute('aria-current','page'); else a.removeAttribute('aria-current'); });
  if (v === 'pick') renderPick(); if (v === 'plan') renderPlan(); if (v === 'done') renderDone();
  window.scrollTo(0,0);
}

let tmr = null;
function beep() {
  try { const a = new (window.AudioContext || window.webkitAudioContext)(); [0, .35, .7].forEach(t => { const o = a.createOscillator(), g = a.createGain(); o.frequency.value = 880; o.connect(g); g.connect(a.destination); g.gain.setValueAtTime(.2, a.currentTime + t); o.start(a.currentTime + t); o.stop(a.currentTime + t + .2); }); } catch (e) {}
  try { navigator.vibrate && navigator.vibrate([300,150,300]); } catch (e) {}
}
function startTimer(min, name) {
  let left = min * 60; const box = $('#timer'); box.hidden = false; box.classList.remove('end'); $('#tname').textContent = name; clearInterval(tmr);
  const tick = () => {
    $('#tleft').textContent = `${Math.floor(left/60)}:${String(left%60).padStart(2,'0')}`;
    if (left <= 0) { clearInterval(tmr); box.classList.add('end'); $('#tname').textContent = name + '（時間です）'; beep(); return; }
    left--;
  };
  tick(); tmr = setInterval(tick, 1000);
}

document.addEventListener('click', e => {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.back !== undefined) { if (history.length > 1) history.back(); else location.hash = 'top'; return; }
  if (t.dataset.go) { location.hash = t.dataset.go; return; }
  if (t.dataset.set) { st.sel = SETS[+t.dataset.set].ids.slice(); st.done = []; save(); location.hash = 'pick'; return; }
  if (t.id === 'go') { st.done = []; save(); location.hash = 'plan'; return; }
  if (t.dataset.done) { const id = t.dataset.done; st.done = st.done.includes(id) ? st.done.filter(x => x !== id) : [...st.done, id]; save(); renderPlan(); return; }
  if (t.dataset.tm) { startTimer(+t.dataset.tm, t.dataset.tn); return; }
  if (t.id === 'tstop') { clearInterval(tmr); $('#timer').hidden = true; return; }
  if (t.id === 'print') { window.print(); return; }
  if (t.id === 'copy') {
    const {food, season} = shopList();
    const txt = ['【買い物リスト】', ...food.map(x => `・${x.n} ${x.q}`), '', '【調味料（家にあるか確認）】', ...season.map(x => `・${x.n} ${x.q}`)].join('\n');
    Promise.resolve().then(() => navigator.clipboard.writeText(txt)).then(() => { $('#copied').textContent = 'コピーしました'; }, () => { $('#copied').textContent = 'コピーできませんでした（長押しで選択してください）'; });
  }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.r) { st.sel = t.checked ? [...st.sel, t.dataset.r] : st.sel.filter(x => x !== t.dataset.r); save(); renderPick(); return; }
  if (t.name === 'b') { st.b = +t.value; save(); renderPick(); return; }
  if (t.name === 's') { st.s = +t.value; save(); return; }
  if (t.id === 'mw') { st.mw = t.checked; save(); renderPick(); }
});
renderSets();
window.addEventListener('hashchange', show);
show();
})();
