(() => {
'use strict';
const C = window.JobCron;
const KEY = 'job-jikokuhyo-v1';
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const TNAME = {crontab:'crontab', gha:'GitHub Actions', ebs:'EventBridge Scheduler', k8s:'Kubernetes CronJob', cf:'Cloudflare Cron Triggers'};

/* 保存した状態を読む（壊れた値でも既定値に戻す） */
let st = C.normalize(null);
let rd = {expr:'30 0 * * 1-5', src:'auto', tz:'utc'};
try {
  const v = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (v && typeof v === 'object') {
    st = C.normalize(v.st);
    if (v.rd && typeof v.rd === 'object') {
      if (typeof v.rd.expr === 'string' && v.rd.expr.length <= 300) rd.expr = v.rd.expr;
      if (['auto','std','cf','eb'].includes(v.rd.src)) rd.src = v.rd.src;
      if (['utc','jst'].includes(v.rd.tz)) rd.tz = v.rd.tz;
    }
  }
} catch (e) { /* 読めないときは既定値のまま */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify({st, rd})); } catch (e) {} };

/* よく使う例 */
const PRESETS = [
  {n:'平日 9:00', d:'朝の定例処理', s:{f:'weekday', tm:'09:00'}},
  {n:'毎日 3:00', d:'夜間のバックアップ', s:{f:'daily', tm:'03:00'}},
  {n:'毎週月曜 8:00', d:'週次のレポート', s:{f:'weekly', tm:'08:00', wd:[1]}},
  {n:'毎月1日 7:30', d:'月初の集計', s:{f:'monthly', tm:'07:30', dom:1}},
  {n:'平日 9〜18時台 15分ごと', d:'営業時間中の監視', s:{f:'everyMin', ev:15, from:9, to:18, scope:'weekday'}},
  {n:'6時間ごと', d:'定期的な同期', s:{f:'everyHour', eh:6, ehm:10, scope:'all'}}
];
function renderPresets() {
  $('#presets').innerHTML = PRESETS.map((p, i) => {
    const o = C.exportAll(Object.assign({}, C.normalize(null), p.s));
    return `<button type="button" class="preset" data-preset="${i}"><b>${esc(p.n)}</b><span class="sub">${esc(p.d)}</span><br><code>${esc(o.jstLine)}</code></button>`;
  }).join('');
}

/* 入力欄の準備 */
const opt = (v, t, sel) => `<option value="${v}"${sel ? ' selected' : ''}>${esc(t)}</option>`;
function fillSelects() {
  $('#dom').innerHTML = Array.from({length:31}, (_, i) => opt(i + 1, (i + 1) + '日')).join('');
  $('#ev').innerHTML = C.MIN_STEPS.map(n => opt(n, n + '分ごと')).join('');
  $('#from').innerHTML = Array.from({length:24}, (_, i) => opt(i, i + '時台')).join('');
  $('#to').innerHTML = Array.from({length:24}, (_, i) => opt(i, i + '時台')).join('');
  $('#eh').innerHTML = C.HOUR_STEPS.map(n => opt(n, n + '時間ごと（0時から）')).join('');
  $('#ehm').innerHTML = Array.from({length:60}, (_, i) => opt(i, i + '分')).join('');
  $('#wd').innerHTML = [1, 2, 3, 4, 5, 6, 0].map(w => `<button type="button" class="chip" data-w="${w}">${C.WD_JA[w]}</button>`).join('');
}
function syncForm() {
  $$('#freq .chip').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.f === st.f)));
  $$('#wd .chip').forEach(b => b.setAttribute('aria-pressed', String(st.wd.includes(+b.dataset.w))));
  $$('#tg .chip').forEach(b => b.setAttribute('aria-pressed', String(st.t.includes(b.dataset.t))));
  $('#tm').value = st.tm; $('#dom').value = st.dom; $('#ev').value = st.ev; $('#from').value = st.from; $('#to').value = st.to;
  $('#eh').value = st.eh; $('#ehm').value = st.ehm; $('#scope').value = st.scope;
  const f = st.f, timed = ['daily','weekday','weekly','monthly'].includes(f);
  $('#tmBox').hidden = !timed; $('#wdBox').hidden = f !== 'weekly'; $('#domBox').hidden = f !== 'monthly';
  $('#evBox').hidden = $('#fromBox').hidden = $('#toBox').hidden = f !== 'everyMin';
  $('#ehBox').hidden = $('#ehmBox').hidden = f !== 'everyHour';
  $('#scopeBox').hidden = !(f === 'everyMin' || f === 'everyHour');
  const dn = $('#domNote');
  dn.hidden = !(f === 'monthly' && st.dom >= 29);
  dn.textContent = st.dom >= 29 ? `${st.dom}日がない月（${st.dom === 31 ? '2・4・6・9・11月' : st.dom === 30 ? '2月' : 'うるう年でない年の2月'}）には動きません。月末に動かしたいときは、Cloudflare や EventBridge の L（末日）を使う方法もあります。` : '';
}
function readForm() {
  st.tm = $('#tm').value || st.tm; st.dom = +$('#dom').value; st.ev = +$('#ev').value;
  st.from = +$('#from').value; st.to = +$('#to').value; st.eh = +$('#eh').value; st.ehm = +$('#ehm').value; st.scope = $('#scope').value;
  st = C.normalize(st);
}
function bar(hours, prev) {
  return Array.from({length:24}, (_, h) => `<i class="${hours.has(h) ? 'hit' : ''}${prev && h >= 15 ? ' prev' : ''}" title="${h}時"></i>`).join('');
}
function preview() {
  const o = C.exportAll(st);
  $('#pvSum').textContent = o.label;
  $('#pvJst').textContent = o.jstLine;
  const u = o.utc, uh = new Set();
  u.lines.forEach(l => l.hour.vals.forEach(h => uh.add(h)));
  let t;
  if (u.unsupported || !u.lines.length) t = 'UTC：うまく変換できません。';
  else {
    const desc = u.lines.map(l => C.describe(l)).join(' ／ ');
    const everyDay = o.spec.dom.star && o.spec.dow.star;
    t = `UTC では ${esc(desc)}` + (u.dayShift === -1 ? (everyDay ? '。毎日動くので、曜日や日付のずれは気にしなくて大丈夫です。' : '。<b>曜日や日付が日本時間より1つ前</b>になる時間帯があります。') : '。曜日や日付は日本時間と同じです。');
    if (u.lines.length > 1) t += ` UTC の式は${u.lines.length}行に分かれます。`;
    if (!u.exact) t += ' 5欄の UTC の式では正確に書けない日があります（書き出し結果で説明します）。';
  }
  $('#pvUtc').innerHTML = t;
  $('#barJ').innerHTML = bar(o.spec.hour.vals, false);
  $('#barU').innerHTML = bar(uh, true);
}

/* 書き出し結果 */
let copies = [];
function codeBlock(b) {
  copies.push(b.code);
  return `<div class="blk"><p>${esc(b.title)}</p><pre>${esc(b.code)}</pre><button type="button" class="copy" data-copy="${copies.length - 1}">コピー</button></div>`;
}
function renderResult() {
  const o = C.exportAll(st);
  copies = [];
  $('#rTitle').textContent = `${o.label}（日本時間）の書き出し結果`;
  const cards = st.t.map(k => {
    const T = o.targets[k];
    const tz = T.blocks.some(b => b.tz === 'jst');
    const inexact = T.blocks.some(b => b.exact === false);
    return `<div class="card"><h3>${esc(TNAME[k])}<span class="tag ${tz ? 'ok' : ''}">${tz ? '日本時間で指定できる' : 'UTC で書く'}</span></h3>`
      + (inexact ? `<div class="warn">UTC の5欄の式では、この予定を正確に1つの式で表せません。下の注意を読んでください。</div>` : '')
      + T.blocks.map(codeBlock).join('')
      + (T.notes.length ? `<ul class="notes">${T.notes.map(n => `<li>${esc(n).replace(/`([^`]+)`/g, '<code>$1</code>')}</li>`).join('')}</ul>` : '')
      + `</div>`;
  });
  $('#outs').innerHTML = cards.join('') || '<div class="card">書き出し先を1つ以上選んでください。</div>';
  const runs = C.nextRuns(o.spec, C.JST, Date.now(), 10);
  $('#runs').innerHTML = `<li class="head"><span></span><span>日本時間</span><span>UTC</span></li>` + runs.map((t, i) => {
    const j = C.parts(t, C.JST), u = C.parts(t, 0), diff = j.d !== u.d;
    return `<li><span class="n">${i + 1}</span><span>${C.fmt(t, C.JST)}</span><span class="u">${C.fmt(t, 0)}${diff ? '<small>前日</small>' : ''}</span></li>`;
  }).join('');
  $('#runsNote').textContent = 'いまの時刻から計算しています。日本時間は UTC+9 として計算します。「前日」は、UTC では日本時間の前の日付にあたる回です。';
}

/* 式を読む */
function renderRead() {
  const dialect = rd.src === 'auto' ? C.detect(rd.expr) : rd.src;
  const r = C.parse(rd.expr, dialect), box = $('#rdOut');
  if (!r.ok) { box.innerHTML = `<p class="err">${esc(r.error)}</p><p class="sub">例：<code>30 0 * * 1-5</code>（分 時 日 月 曜日）</p>`; return; }
  const p = r.spec, off = rd.tz === 'jst' ? C.JST : 0, tzName = rd.tz === 'jst' ? '日本時間' : 'UTC';
  let h = `<p class="sub" style="margin:0">${esc(C.DIALECTS[dialect].label)}・${tzName}で読みました</p>`;
  h += `<p class="summary">${esc(C.describe(p))}（${tzName}）</p>`;
  // もう一方のタイムゾーンでの意味
  const sh = C.shift(p, rd.tz === 'jst' ? -C.JST : C.JST, {allowL: dialect !== 'std'});
  const other = rd.tz === 'jst' ? 'UTC' : '日本時間';
  const render = dialect === 'eb' ? C.toEB : dialect === 'cf' ? C.toCF : C.toStd;
  if (sh.unsupported) h += `<p class="kv">${other}では：${esc(sh.reason)}</p>`;
  else {
    let lines = [];
    try { lines = sh.lines.map(l => render(l)); } catch (e) { lines = []; }
    h += `<p class="kv">${other}では：<b>${esc(sh.lines.map(l => C.describe(l)).join(' ／ '))}</b>`
      + (sh.dayShift ? `（曜日や日付が${sh.dayShift > 0 ? '1つ後ろ' : '1つ前'}にずれます）` : '') + '</p>';
    if (lines.length) h += `<p class="kv">${other}の式：${lines.map(x => `<code>${esc(x)}</code>`).join(' と ')}</p>`;
    if (!sh.exact && sh.reason) h += `<div class="warn">${esc(sh.reason)}</div>`;
  }
  const warns = C.warnings(p).concat(p.notes);
  if (warns.length) h += `<ul class="notes">${warns.map(w => `<li>${esc(w)}</li>`).join('')}</ul>`;
  const names = dialect === 'eb' ? ['分', '時', '日', '月', '曜日', '年'] : ['分', '時', '日', '月', '曜日'];
  h += `<div class="tbl"><table><thead><tr><th>欄</th><th>書いた値</th></tr></thead><tbody>${p.fields.map((f, i) => `<tr><td>${names[i]}</td><td><code>${esc(f)}</code></td></tr>`).join('')}</tbody></table></div>`;
  const runs = C.nextRuns(p, off, Date.now(), 10);
  h += `<h2 style="margin-top:6px">次に動く10回</h2>`;
  h += runs.length ? `<ul class="runs"><li class="head"><span></span><span>日本時間</span><span>UTC</span></li>${runs.map((t, i) => `<li><span class="n">${i + 1}</span><span>${C.fmt(t, C.JST)}</span><span class="u">${C.fmt(t, 0)}</span></li>`).join('')}</ul>`
    : '<p class="err">これから先には動かない式です（年の指定などを確かめてください）。</p>';
  box.innerHTML = h;
}
function syncRead() { $('#expr').value = rd.expr; $('#src').value = rd.src; $('#tz').value = rd.tz; }

/* 画面の切り替え */
const VIEWS = ['top', 'make', 'result', 'read'];
function show() {
  let v = location.hash.slice(1);
  if (!VIEWS.includes(v)) v = 'top';
  if (v === 'make') { syncForm(); preview(); }
  if (v === 'result') renderResult();
  if (v === 'read') { syncRead(); renderRead(); }
  VIEWS.forEach(x => $('#v-' + x).classList.toggle('on', x === v));
  const nv = v === 'result' ? 'make' : v;
  $$('nav a[data-v]').forEach(a => a.dataset.v === nv ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  try { window.scrollTo(0, 0); } catch (e) {}
}

/* 操作 */
$('#freq').addEventListener('click', e => { const b = e.target.closest('[data-f]'); if (!b) return; st.f = b.dataset.f; st = C.normalize(st); save(); syncForm(); preview(); });
$('#wd').addEventListener('click', e => {
  const b = e.target.closest('[data-w]'); if (!b) return;
  const w = +b.dataset.w;
  if (st.wd.includes(w)) { if (st.wd.length > 1) st.wd = st.wd.filter(x => x !== w); } else st.wd = st.wd.concat(w);
  st = C.normalize(st); save(); syncForm(); preview();
});
$('#tg').addEventListener('click', e => {
  const b = e.target.closest('[data-t]'); if (!b) return;
  const k = b.dataset.t;
  st.t = st.t.includes(k) ? st.t.filter(x => x !== k) : C.TARGETS.filter(x => x === k || st.t.includes(x));
  save(); syncForm();
});
['#tm', '#dom', '#ev', '#from', '#to', '#eh', '#ehm', '#scope'].forEach(s => $(s).addEventListener('change', () => { readForm(); save(); syncForm(); preview(); }));
$('#tm').addEventListener('input', () => { if ($('#tm').value) { readForm(); preview(); } });
$('#mf').addEventListener('submit', e => { e.preventDefault(); readForm(); save(); location.hash = 'result'; });
$('#presets').addEventListener('click', e => {
  const b = e.target.closest('[data-preset]'); if (!b) return;
  st = C.normalize(Object.assign({}, st, PRESETS[+b.dataset.preset].s)); save(); location.hash = 'make';
});
$('#rf').addEventListener('submit', e => { e.preventDefault(); rd.expr = $('#expr').value.slice(0, 300); rd.src = $('#src').value; rd.tz = $('#tz').value; save(); renderRead(); });
['#src', '#tz'].forEach(s => $(s).addEventListener('change', () => { rd.src = $('#src').value; rd.tz = $('#tz').value; save(); renderRead(); }));
$('#expr').addEventListener('input', () => { rd.expr = $('#expr').value.slice(0, 300); save(); renderRead(); });

function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
  return new Promise((res, rej) => {
    const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    let okk = false; try { okk = document.execCommand('copy'); } catch (e) {}
    ta.remove(); okk ? res() : rej();
  });
}
document.addEventListener('click', e => {
  const c = e.target.closest('[data-copy]');
  if (c) { const t = copies[+c.dataset.copy]; if (t != null) copyText(t).then(() => { c.textContent = 'コピーしました'; }, () => { c.textContent = 'コピーできませんでした。選んでコピーしてください'; }); }
  const g = e.target.closest('[data-go]');
  if (g) location.hash = g.dataset.go;
  if (e.target.closest('[data-back]')) { if (history.length > 1) history.back(); else location.hash = 'top'; }
});

fillSelects(); renderPresets();
window.addEventListener('hashchange', show);
show();
})();
