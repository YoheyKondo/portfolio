(() => {
'use strict';
const D = window.SH_DATA, P = window.SH_PLAN;
const AREAS = D.AREAS, CHEM = D.CHEM;
const KEY = 'susuharai-cho-v1';
const WK = '日月火水木金土';
const MINS = [5,10,15,20,25,30,40,45,50,60,75,90,120,150,180];

// ---- 保存と読み込み（壊れた値は捨てて既定値に戻す） ----
const base = () => ({sel: D.DEFAULT_SEL.slice(), cust: {}, wd: 30, we: 120, keepNYE: true, yearEndOff: true, start: null, plan: null, done: {y: null, ids: []}});
const isArea = id => AREAS.some(a => a.id === id);
const okNum = (v, lo, hi, d) => (typeof v === 'number' && isFinite(v) && v >= lo && v <= hi) ? Math.round(v) : d;
function load() {
  const st = base();
  let v = null;
  try { v = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { v = null; }
  if (!v || typeof v !== 'object') return st;
  if (Array.isArray(v.sel)) st.sel = [...new Set(v.sel.filter(x => typeof x === 'string' && isArea(x)))];
  if (v.cust && typeof v.cust === 'object') for (const id of Object.keys(v.cust)) {
    const c = v.cust[id];
    if (!isArea(id) || !c || typeof c !== 'object') continue;
    const o = {};
    if (MINS.includes(c.m)) o.m = c.m;
    if (typeof c.c === 'string' && CHEM[c.c]) o.c = c.c;
    st.cust[id] = o;
  }
  st.wd = okNum(v.wd, 0, 180, st.wd);
  st.we = okNum(v.we, 0, 360, st.we);
  if (typeof v.keepNYE === 'boolean') st.keepNYE = v.keepNYE;
  if (typeof v.yearEndOff === 'boolean') st.yearEndOff = v.yearEndOff;
  if (typeof v.start === 'string' && P.parseYmd(v.start)) st.start = v.start;
  if (v.done && typeof v.done === 'object' && Array.isArray(v.done.ids)) st.done = {y: typeof v.done.y === 'number' ? v.done.y : null, ids: v.done.ids.filter(x => typeof x === 'string' && isArea(x))};
  st.plan = validPlan(v.plan) ? v.plan : null;
  return st;
}
function validItem(t) { return t && typeof t === 'object' && isArea(t.id) && typeof t.m === 'number' && typeof t.c === 'string' && !!CHEM[t.c]; }
const okFin = v => typeof v === 'number' && isFinite(v) && v >= 0;
function validPlan(p) {
  try {
    if (!p || typeof p !== 'object' || typeof p.y !== 'number' || !Array.isArray(p.days) || !Array.isArray(p.left)) return false;
    if (!P.parseYmd(p.start) || !P.parseYmd(p.end)) return false;
    for (const d of p.days) if (!d || !P.parseYmd(d.date) || !okFin(d.cap) || !okFin(d.used) || typeof d.off !== 'boolean' || !Array.isArray(d.items) || !d.items.every(validItem)) return false;
    if (!p.left.every(validItem)) return false;
    if (p.moved && !Array.isArray(p.moved)) return false;
    return true;
  } catch (e) { return false; }
}
let st = load();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} };

// ---- 小さな道具 ----
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = m => !(typeof m === 'number' && isFinite(m)) ? '' : m >= 60 ? `${Math.floor(m/60)}時間${m%60 ? m%60 + '分' : ''}` : `${m}分`;
const md = s => { const d = P.parseYmd(s); return d ? `${d.getMonth()+1}月${d.getDate()}日（${WK[d.getDay()]}）` : ''; };
const now = () => new Date();
const areaOf = id => AREAS.find(a => a.id === id);
const taskOf = id => { const a = areaOf(id), c = st.cust[id] || {}; return {id, n: a.n, m: c.m || a.m, c: c.c || a.c, o: a.o}; };
const win = () => P.targetWindow(now(), st.keepNYE);
const startOf = w => P.resolveStart(st.start, now(), w);
const doneIds = y => (st.done.y === y ? st.done.ids : []);
const chip = c => `<span class="chem ${c}">${esc(CHEM[c].s)}</span>`;

// ---- 段取りを作る ----
// 場所・時間・洗剤・持ち時間の設定が変わったら、前の段取りを作り直すための目印
const sig = () => JSON.stringify([st.sel, st.cust, st.wd, st.we, st.yearEndOff]);
function generate(fromToday) {
  const w = win();
  if (fromToday) st.start = null;
  const s = fromToday ? (w.today > w.start ? w.today : w.start) : startOf(w);
  if (st.done.y !== w.year) st.done = {y: w.year, ids: []};
  const done = new Set(st.done.ids);
  const tasks = st.sel.filter(id => !done.has(id)).map(taskOf);
  const days = P.buildDays(s, w.end, {wd: st.wd, we: st.we, yearEndOff: st.yearEndOff});
  const r = P.schedule(tasks, days);
  const strip = t => ({id: t.id, n: t.n, m: t.m, c: t.c});
  st.plan = {y: w.year, made: w.today, start: s, end: w.end, days: r.days.map(d => ({date: d.date, dow: d.dow, off: d.off, cap: d.cap, used: d.used, items: d.items.map(strip)})), left: r.left.map(strip), moved: r.moved, kept: st.sel.filter(id => done.has(id)), sig: sig()};
  save();
}

// ---- トップ ----
function renderTop() {
  const w = win(), t = P.parseYmd(w.today);
  const left = P.diffDays(t, P.parseYmd(w.nye));
  $('#count').innerHTML = (left === 0 || w.today.slice(5) === '12-31')
    ? `<span>今日 ${esc(md(w.today))} は</span><b>大晦日</b>`
    : `<span>今日 ${esc(md(w.today))} から</span><b>${left}</b><span>日で大晦日${w.nextYear ? `（${w.year}年）` : ''}</span>`;
  const p = st.plan, box = $('#todayBox');
  if (p && p.y === w.year) {
    const day = p.days.find(d => d.date === w.today);
    const done = new Set(doneIds(p.y));
    const all = p.days.flatMap(d => d.items);
    const rest = all.filter(x => !done.has(x.id)).length;
    let html = '<h2>今日の段取り</h2>';
    if (day && day.items.length) html += `<ul class="mini">${day.items.map(x => `<li class="${done.has(x.id) ? 'dn' : ''}">${esc(x.n)}${chip(x.c)}<em>${esc(fmt(x.m))}</em></li>`).join('')}</ul>`;
    else html += '<p class="sub">今日の予定はありません。</p>';
    html += `<p class="sub">残り ${rest} か所 / 全 ${all.length} か所</p><a class="btn sec" href="#result">段取り表をひらく</a>`;
    box.innerHTML = html; box.hidden = false;
  } else { box.hidden = true; box.innerHTML = ''; }
}

// ---- 場所と時間 ----
function renderAreas() {
  let g = '';
  $('#areas').innerHTML = AREAS.map(a => {
    const on = st.sel.includes(a.id), t = taskOf(a.id);
    const head = a.g !== g ? `<p class="grp">${esc(a.g)}</p>` : ''; g = a.g;
    return `${head}<button type="button" class="area${on ? ' on' : ''}" data-a="${a.id}" aria-pressed="${on}"><b>${esc(a.n)}</b><small>${fmt(t.m)}・${esc(CHEM[t.c].s)}</small></button>`;
  }).join('');
  const sel = AREAS.filter(a => st.sel.includes(a.id));
  $('#selList').innerHTML = sel.length ? sel.map(a => {
    const t = taskOf(a.id);
    return `<li><span class="nm">${esc(a.n)}</span>
      <label><span class="vh">${esc(a.n)}の時間</span><select data-m="${a.id}">${MINS.map(m => `<option value="${m}"${m === t.m ? ' selected' : ''}>${fmt(m)}</option>`).join('')}</select></label>
      <label><span class="vh">${esc(a.n)}の洗剤の系統</span><select data-c="${a.id}">${Object.keys(CHEM).map(k => `<option value="${k}"${k === t.c ? ' selected' : ''}>${esc(CHEM[k].n)}</option>`).join('')}</select></label></li>`;
  }).join('') : '<li class="sub">場所を1つ以上えらんでください。</li>';
}
function renderSettings() {
  const w = win(), s = startOf(w);
  $('#wd').value = st.wd; $('#we').value = st.we;
  $('#wdo').textContent = fmt(st.wd); $('#weo').textContent = fmt(st.we);
  $('#nye').checked = st.keepNYE; $('#yeo').checked = st.yearEndOff;
  const sd = $('#sd'); sd.min = w.today; sd.max = w.end; sd.value = s;
  const days = P.buildDays(s, w.end, {wd: st.wd, we: st.we, yearEndOff: st.yearEndOff});
  const cap = days.reduce((a, d) => a + d.cap, 0);
  const need = st.sel.map(taskOf).reduce((a, t) => a + t.m, 0);
  $('#period').innerHTML = `期間：<b>${esc(md(s))}〜${esc(md(w.end))}</b>（${days.length}日間${w.nextYear ? `・${w.year}年の年末` : ''}）<br>持ち時間の合計 ${fmt(cap)} ／ 選んだ場所の合計 ${fmt(need)}`
    + (need > cap ? '<br><span class="ng">持ち時間より多いため、入りきらない場所が出ます。</span>' : '');
  $('#make').disabled = !st.sel.length;
}
function renderPlanView() { renderAreas(); renderSettings(); }

// ---- 段取り表 ----
function renderResult() {
  const w = win();
  if (!st.plan || st.plan.y !== w.year || st.plan.end !== w.end || st.plan.sig !== sig()) {
    if (!st.sel.length) { location.hash = 'plan'; return; }
    generate(false);
  }
  const p = st.plan, done = new Set(doneIds(p.y)), today = w.today;
  const act = p.days.filter(d => d.items.length);
  const all = act.flatMap(d => d.items);
  const rest = all.filter(x => !done.has(x.id)).length;
  $('#nDays').textContent = act.length;
  $('#nDaysLbl').textContent = act.length ? '日で終わる段取りです' : '日（予定はありません）';
  $('#sum').textContent = act.length
    ? `${all.length}か所・合計 ${fmt(all.reduce((a, x) => a + x.m, 0))}。最終日は ${md(act[act.length - 1].date)}。いま ${all.length - rest} か所済み。`
    : '場所をえらび直すか、使える時間を増やしてください。';
  let wn = '';
  if (w.nextYear) wn += `<div class="note">今年の段取りの期間は過ぎたため、${w.year}年の年末に向けた段取りです。今日も掃除するなら、「場所と時間を直す」で「大晦日は空けておく」を外してください。</div>`;
  const behind = p.days.filter(d => d.date < today && d.items.some(x => !done.has(x.id)));
  if (behind.length) wn += `<div class="note"><b>済んでいない場所が前の日に残っています。</b><br>終わっていない場所だけを、今日からの日程で組み直せます。<br><button type="button" class="sec" id="replan">今日から組み直す</button></div>`;
  if (p.moved && p.moved.length) wn += `<div class="warn"><b>塩素系と酸性タイプなどを別の日に分けました。</b><ul>${p.moved.map(m => `<li>「${esc(m.n)}」（${esc(CHEM[m.c] ? CHEM[m.c].s : '')}）は、${esc(md(m.from))}の「${esc(m.withN)}」（${esc(CHEM[m.withC] ? CHEM[m.withC].s : '')}）と同じ日にならないよう、${esc(md(m.to))}に移しました。</li>`).join('')}</ul></div>`;
  if (p.left.length) wn += `<div class="warn"><b>期間内に入りきりません。</b><br>${p.left.map(x => esc(x.n) + `（${esc(fmt(x.m))}）`).join('、')} は入れられませんでした。使える時間を増やすか、場所を減らしてください。</div>`;
  if (all.some(x => x.c === 'cl') || all.some(x => x.c === 'ac') || all.some(x => x.c === 'unk')) wn += `<div class="warn"><b>まぜるな危険：塩素系と酸性タイプは同じ日に入れていません。</b><br>それでも、使う日には窓を開けるなどして換気し、製品の表示と注意書きに従ってください。前に使った洗剤は水で十分に流し、ちがう洗剤を続けて使わないでください。<a href="guide/cleaner-safety.html">くわしく</a></div>`;
  if (all.length && !rest) wn += '<div class="note ok"><b>すべて済みました。おつかれさまでした。</b></div>';
  $('#warn').innerHTML = wn;
  $('#days').innerHTML = act.map(d => {
    const dt = P.parseYmd(d.date);
    const cls = ['day', d.off ? 'off' : '', d.date === today ? 'today' : '', d.date < today ? 'past' : ''].join(' ');
    return `<li class="${cls}"><div class="d">${dt.getDate()}<small>${dt.getMonth()+1}月・${WK[dt.getDay()]}${d.off ? '・休' : ''}</small>${d.date === today ? '<span class="tag">今日</span>' : ''}</div><div>
      <ul class="tasks">${d.items.map(x => `<li class="${done.has(x.id) ? 'dn' : ''}"><label><input type="checkbox" data-done="${x.id}"${done.has(x.id) ? ' checked' : ''}><span class="tx">${esc(x.n)}</span>${chip(x.c)}</label><em>${esc(fmt(x.m))}</em></li>`).join('')}</ul>
      <div class="meter" role="img" aria-label="持ち時間${esc(fmt(d.cap))}のうち${esc(fmt(d.used))}を使用"><i style="width:${d.cap ? Math.min(100, Math.round(d.used / d.cap * 100)) : 0}%"></i></div>
      <div class="cap">${esc(fmt(d.used))} ／ 持ち時間 ${esc(fmt(d.cap))}</div></div></li>`;
  }).join('');
  const kept = (p.kept || []).filter(id => isArea(id));
  $('#kept').innerHTML = kept.length ? `<h2>前に済ませた場所</h2><ul class="tasks">${kept.map(id => { const t = taskOf(id); return `<li class="${done.has(id) ? 'dn' : ''}"><label><input type="checkbox" data-done="${id}"${done.has(id) ? ' checked' : ''}><span class="tx">${esc(t.n)}</span></label></li>`; }).join('')}</ul><p class="sub">チェックを外して「段取り表を作り直す」と、もう一度予定に入ります。</p>` : '';
}

// ---- 画面の切り替え ----
const VIEWS = ['top', 'plan', 'result'];
function show() {
  const v = VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'top';
  document.querySelectorAll('section.view').forEach(s => s.classList.toggle('on', s.id === 'v-' + v));
  document.querySelectorAll('nav a[data-v]').forEach(a => { if (a.dataset.v === v) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  if (v === 'top') renderTop();
  if (v === 'plan') renderPlanView();
  if (v === 'result') renderResult();
  window.scrollTo(0, 0);
}

document.addEventListener('click', e => {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.back !== undefined) { if (history.length > 1) history.back(); else location.hash = 'top'; return; }
  if (t.dataset.a) {
    const id = t.dataset.a;
    st.sel = st.sel.includes(id) ? st.sel.filter(x => x !== id) : [...st.sel, id];
    save(); renderPlanView(); return;
  }
  if (t.id === 'make') {
    if (!st.sel.length) return;
    generate(false);
    if (location.hash === '#result') renderResult(); else location.hash = 'result';
    return;
  }
  if (t.id === 'replan') { generate(true); renderResult(); return; }
  if (t.id === 'print') { window.print(); return; }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.done) {
    const id = t.dataset.done, y = st.plan ? st.plan.y : win().year;
    if (st.done.y !== y) st.done = {y, ids: []};
    st.done.ids = t.checked ? [...new Set([...st.done.ids, id])] : st.done.ids.filter(x => x !== id);
    save();
    const li = t.closest('li'); if (li) li.classList.toggle('dn', t.checked);
    if (location.hash === '#result') { renderResult(); const f = document.querySelector(`#v-result input[data-done="${id}"]`); if (f) f.focus(); }
    return;
  }
  if (t.dataset.m) { const v = +t.value; if (MINS.includes(v)) { st.cust[t.dataset.m] = Object.assign({}, st.cust[t.dataset.m], {m: v}); save(); renderPlanView(); } return; }
  if (t.dataset.c) { if (CHEM[t.value]) { st.cust[t.dataset.c] = Object.assign({}, st.cust[t.dataset.c], {c: t.value}); save(); renderPlanView(); } return; }
  if (t.id === 'nye') { st.keepNYE = t.checked; save(); renderSettings(); return; }
  if (t.id === 'yeo') { st.yearEndOff = t.checked; save(); renderSettings(); return; }
  if (t.id === 'sd') { const w = win(); const v = P.parseYmd(t.value) ? t.value : null; st.start = (v && v >= w.today && v <= w.end) ? v : null; save(); renderSettings(); return; }
});
document.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'wd') { st.wd = okNum(+t.value, 0, 180, st.wd); save(); renderSettings(); }
  if (t.id === 'we') { st.we = okNum(+t.value, 0, 360, st.we); save(); renderSettings(); }
});
window.addEventListener('hashchange', show);
show();
})();
