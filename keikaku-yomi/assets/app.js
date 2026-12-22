/* ケイカクヨミの画面：貼り付け・診断結果・前後比較の表示と、この端末への保存 */
(() => {
'use strict';
const P = window.KeikakuPlan, S = window.KeikakuSamples;
const KEY = 'keikaku-yomi-v1';
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const VIEWS = ['top', 'yomu', 'kekka', 'kuraberu'];

/* 保存した状態（壊れた値なら既定値に戻す）。貼った内容は「残す」がオンのときだけ保存する */
const DEF = () => ({keep: false, fmt: 'auto', plan: S.SAMPLES[0].plan, sql: S.SAMPLES[0].sql, a: '', b: ''});
let st = DEF();
try {
  const v = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    if (typeof v.keep === 'boolean') st.keep = v.keep;
    if (typeof v.fmt === 'string' && ['auto', 'table', 'vertical', 'json', 'tree'].includes(v.fmt)) st.fmt = v.fmt;
    if (st.keep) for (const k of ['plan', 'sql', 'a', 'b']) if (typeof v[k] === 'string' && v[k].length <= P.MAX_CHARS) st[k] = v[k];
  }
} catch (e) { st = DEF(); }
function save() {
  const o = {keep: st.keep, fmt: st.fmt};
  if (st.keep) Object.assign(o, {plan: st.plan, sql: st.sql, a: st.a, b: st.b});
  try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) { /* 保存できない環境では保存しない */ }
}

let last = null;  // 直近の診断 {plan, result}

/* ---------- 画面の切り替え（# で切り替える1ページ） ---------- */
const hist = [];
function show() {
  let v = (location.hash || '#top').slice(1);
  if (!VIEWS.includes(v)) v = 'top';
  if (v === 'kekka' && !last) { diagnose(true); if (!last) { location.replace('#yomu'); return; } }
  for (const n of VIEWS) $('#v-' + n).classList.toggle('on', n === v);
  for (const a of $$('[data-nav]')) { if (a.dataset.nav === v) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }
  if (v === 'kuraberu' && !$('#cA').value.trim()) $('#cA').value = $('#plan').value;
  if (hist[hist.length - 1] !== v) hist.push(v);
  window.scrollTo(0, 0);
  const h = $('#v-' + v + ' h1');
  if (h && document.activeElement && document.activeElement !== document.body) { h.setAttribute('tabindex', '-1'); h.focus({preventScroll: true}); }
}
addEventListener('hashchange', show);
$$('[data-back]').forEach(b => b.addEventListener('click', () => {
  if (hist.length > 1) { hist.pop(); location.hash = '#' + hist.pop(); } else location.hash = '#top';
}));

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('on');
  clearTimeout(toast.tm); toast.tm = setTimeout(() => t.classList.remove('on'), 2200);
}
async function copy(text, btn) {
  try { await navigator.clipboard.writeText(text); toast('コピーしました'); }
  catch (e) {
    toast('コピーできませんでした。選んでコピーしてください');
    if (btn) { const pre = btn.closest('.sug') && btn.closest('.sug').querySelector('pre'); if (pre) { const r = document.createRange(); r.selectNodeContents(pre); const s = getSelection(); s.removeAllRanges(); s.addRange(r); } }
  }
}

/* ---------- 貼り付け ---------- */
const planTa = $('#plan'), sqlTa = $('#sql');
planTa.value = st.plan; sqlTa.value = st.sql;
$('#fmt').value = st.fmt; $('#keep').checked = st.keep;
$('#cA').value = st.a; $('#cB').value = st.b;
$('#samples').innerHTML = S.SAMPLES.map((s, k) => `<button type="button" class="chip" data-k="${k}">${esc(s.name)}</button>`).join('');
$('#samples').addEventListener('click', e => {
  const b = e.target.closest('[data-k]');
  if (!b) return;
  const s = S.SAMPLES[Number(b.dataset.k)];
  planTa.value = s.plan; sqlTa.value = s.sql; $('#fmt').value = 'auto';
  sync(); showErr(null);
  toast('「' + s.name + '」を入れました');
});
function fmtHint() {
  const f = P.detect(planTa.value);
  const ja = {table: '表形式', tsv: '表形式（タブ区切り）', vertical: '\\G の縦並び', json: 'FORMAT=JSON', tree: 'FORMAT=TREE または EXPLAIN ANALYZE'}[f];
  $('#fmtNow').textContent = ja ? '貼った文字からは「' + ja + '」と見分けました' : f === 'empty' ? '' : '書式を見分けられません';
}
function sync() {
  st.plan = planTa.value; st.sql = sqlTa.value; st.fmt = $('#fmt').value; st.keep = $('#keep').checked;
  st.a = $('#cA').value; st.b = $('#cB').value;
  save(); fmtHint();
}
[planTa, sqlTa, $('#cA'), $('#cB')].forEach(t => t.addEventListener('input', sync));
$('#fmt').addEventListener('change', sync);
$('#keep').addEventListener('change', sync);
$('#clear').addEventListener('click', () => { planTa.value = ''; sqlTa.value = ''; sync(); showErr(null); planTa.focus(); });
fmtHint();

function showErr(msg, box) {
  const b = box || $('#err');
  b.hidden = !msg; b.innerHTML = msg ? '<b>読み込めませんでした</b>：' + esc(msg) : '';
}
function diagnose(quiet) {
  const r = P.run(planTa.value, {format: $('#fmt').value, sql: sqlTa.value});
  if (!r.ok) { last = null; if (!quiet) { showErr(r.error); planTa.focus(); } return false; }
  showErr(null);
  last = r;
  render(r);
  return true;
}
$('#go').addEventListener('click', () => { if (diagnose(false)) location.hash = '#kekka'; });

/* ---------- 診断結果 ---------- */
const SEVJA = P.SEV;
function sevOf(node, findings) {
  const fs = findings.filter(f => f.node === node.id);
  for (const s of ['bad', 'mid', 'info']) if (fs.some(f => f.sev === s)) return s;
  if (P.ACCESS.has(node.op) && ['eq_ref', 'const', 'ref', 'range'].includes(node.op)) return 'good';
  return '';
}
function metaOf(n, plan) {
  const out = [];
  if (n.estRows !== null) out.push('推定 ' + P.fmtRows(n.estRows) + ' 行' + (n.estLoops > 1 && !plan.hasActual ? ' × ' + P.fmtInt(n.estLoops) + ' 回' : ''));
  if (n.actRows !== null) out.push('実測 ' + P.fmtRows(n.actRows) + ' 行' + (n.actLoops > 1 ? ' × ' + P.fmtInt(n.actLoops) + ' 回' : ''));
  if (n.never) out.push('実行されませんでした');
  if (n.ms !== null) out.push(P.fmtMs(n.ms) + (n.children.length && n.selfMs !== undefined ? '（この処理だけで ' + P.fmtMs(n.selfMs) + '）' : ''));
  if (n.filtered !== null && P.ACCESS.has(n.op)) out.push('filtered ' + n.filtered + '%');
  if (n.cond && n.op !== 'filter') out.push('条件 ' + n.cond);
  return out;
}
function barOf(n, plan, maxReads) {
  if (plan.hasActual) {
    if (n.ms === null || !plan.totalMs) return null;
    const v = (n.selfMs !== undefined ? n.selfMs : n.ms) / plan.totalMs;
    return v;
  }
  if (!P.ACCESS.has(n.op) || n.rowsTotal === null || !maxReads) return null;
  return n.rowsTotal / maxReads;
}
function treeHtml(n, plan, findings, maxReads, pre) {
  const px = pre || 'node-';
  const sev = sevOf(n, findings);
  const tag = sev ? `<span class="tag ${sev}">${sev === 'good' ? '良好' : esc(SEVJA[sev])}</span>` : '';
  const bar = barOf(n, plan, maxReads);
  const pct = bar === null ? null : Math.max(0.5, Math.min(100, bar * 100));
  const meta = metaOf(n, plan);
  const raw = n.raw && n.raw !== n.label ? `<code class="raw">${esc(n.raw)}</code>` : '';
  return `<li class="node ${sev}" id="${px}${esc(n.id)}"><div class="t"><b>${esc(n.label)}</b>${tag}</div>` +
    (meta.length ? `<div class="meta">${meta.map(esc).join(' ・ ')}</div>` : '') +
    (pct !== null ? `<div class="bar" role="img" aria-label="${esc((plan.hasActual ? '時間の ' : '読む行の ') + Math.round(bar * 100) + '%')}"><i style="width:${pct.toFixed(1)}%"></i></div>` : '') + raw +
    (n.children.length ? `<ul>${n.children.map(c => treeHtml(c, plan, findings, maxReads, px)).join('')}</ul>` : '') + '</li>';
}
function render(r) {
  const {plan, result} = r;
  $('#rFmt').textContent = '書式：' + (P.FORMAT_JA[plan.format] || plan.format) + (plan.hasActual ? '（実測あり）' : '（推定だけ。実測は EXPLAIN ANALYZE で取れます）');
  $('#rHead').textContent = result.headline;
  const reads = plan.nodes.filter(n => P.ACCESS.has(n.op) && n.table && !/^</.test(n.table)).reduce((a, n) => a + (n.rowsTotal || 0), 0);
  const c = result.counts;
  $('#kpi').innerHTML = (plan.totalMs !== null ? `<div><span>実測の合計</span><b class="big">${esc(P.fmtMs(plan.totalMs))}</b></div>` : '') +
    `<div><span>表から読む行の目安${plan.hasActual ? '' : '（推定）'}</span><b class="big">${esc(P.fmtInt(reads))}</b></div>` +
    `<div><span>指摘</span><b class="big">${c.bad + c.mid + c.info} 件</b><span class="small">要注意 ${c.bad}・注意 ${c.mid}・参考 ${c.info}</span></div>`;
  const maxReads = Math.max(0, ...plan.nodes.filter(n => P.ACCESS.has(n.op)).map(n => n.rowsTotal || 0));
  $('#barNote').textContent = plan.hasActual ? '棒は、その処理だけにかかった時間の割合です（下の処理の時間は含みません）。' : '棒は、表から読む行の目安（推定の行数 × くり返し回数）の大きさです。';
  $('#tree').innerHTML = treeHtml(plan.root, plan, result.findings, maxReads);
  // 処理ごとの数字（表を読む処理・絞り込み・並べ替え・一時テーブル）
  const rows = plan.nodes.filter(n => P.ACCESS.has(n.op) || ['filter', 'sort', 'temp'].includes(n.op));
  $('#nums tbody').innerHTML = rows.map(n => {
    const sev = sevOf(n, result.findings);
    return `<tr><th scope="row">${esc(n.label)}</th><td data-l="推定の行">${esc(n.estRows === null ? '—' : P.fmtRows(n.estRows) + (n.estLoops > 1 && !plan.hasActual ? ' × ' + P.fmtInt(n.estLoops) : ''))}</td>` +
      `<td data-l="実測の行">${esc(n.actRows === null ? '—' : P.fmtRows(n.actRows) + (n.actLoops > 1 ? ' × ' + P.fmtInt(n.actLoops) : ''))}</td>` +
      `<td data-l="時間">${esc(n.ms === null ? '—' : P.fmtMs(n.ms))}</td><td data-l="判定">${sev ? `<span class="tag ${sev}">${sev === 'good' ? '良好' : esc(SEVJA[sev])}</span>` : ''}</td></tr>`;
  }).join('');
  $('#flags').innerHTML = result.findings.length ? result.findings.map((f, k) =>
    `<div class="flag ${f.sev}"><h3><span class="tag ${f.sev}">${esc(SEVJA[f.sev])}</span> ${k + 1}. ${esc(f.title)}</h3><p>${esc(f.body)}</p>` +
    (f.node ? `<button type="button" class="link" data-node="${esc(f.node)}">木の中で見る</button>` : '') + '</div>').join('')
    : '<p class="card">目立った問題は見つかりませんでした。行数が増えたときにもう一度確かめると安心です。</p>';
  const sg = result.suggestions;
  let h = '';
  if (!sg.usedSql) h += '<p class="small">元のクエリを貼っていないため、計画に出ている条件と並べ替えの列から考えています。</p>';
  if (result.sql && result.sql.notes.length) h += '<p class="small">' + result.sql.notes.map(esc).join('。') + '。</p>';
  h += sg.list.map((s, k) => `<div class="sug"><h3>${esc(s.table)} に複合索引を足す案</h3>` +
    `<div class="pre-wrap"><button type="button" class="btn ghost copy" data-copy="${k}">コピー</button><pre>${esc(s.ddl)}</pre></div>` +
    `<ul class="why">${s.why.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` +
    s.notes.map(n => `<p class="small">${esc(n)}</p>`).join('') +
    `<p class="try"><b>検証環境で試す</b>：本番に入れる前に、同じくらいのデータの検証環境で索引を足し、EXPLAIN ANALYZE で前後を比べてください。足す前に SHOW INDEX FROM ${esc(s.table)} で同じ列から始まる索引がないかも確かめます。索引が増えると INSERT・UPDATE は少し遅くなり、大きな表への追加には時間がかかります。</p></div>`).join('');
  if (!sg.list.length) h += '<p class="card">' + (result.findings.some(f => f.sev !== 'info') ? '条件から索引の候補を作れませんでした。元のクエリを貼ると、WHERE・JOIN・ORDER BY から考えます。' + (sg.skipped.length ? '（' + sg.skipped.map(esc).join('、') + ' は、索引に使える形の条件が見つかりませんでした）' : '') : '足したほうがよさそうな索引は見つかりませんでした。') + '</p>';
  $('#idx').innerHTML = h;
  $$('#idx [data-copy]').forEach(b => b.addEventListener('click', () => copy(sg.list[Number(b.dataset.copy)].ddl, b)));
  $$('#flags [data-node]').forEach(b => b.addEventListener('click', () => {
    const el = document.getElementById('node-' + b.dataset.node);
    if (!el) return;
    el.scrollIntoView({block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
    el.classList.remove('hl'); void el.offsetWidth; el.classList.add('hl');
  }));
}
function asText(r) {
  const {plan, result} = r, out = [];
  out.push('■ ' + result.headline, '書式：' + (P.FORMAT_JA[plan.format] || plan.format) + (plan.totalMs !== null ? '　実測の合計：' + P.fmtMs(plan.totalMs) : ''), '', '■ 実行計画');
  plan.nodes.forEach(n => out.push('  '.repeat(n.depth) + '- ' + n.label + (n.rowsTotal !== null ? '（' + P.fmtInt(n.rowsTotal) + ' 行）' : '') + (n.ms !== null ? ' ' + P.fmtMs(n.ms) : '')));
  out.push('', '■ 指摘');
  result.findings.forEach((f, k) => out.push((k + 1) + '. [' + P.SEV[f.sev] + '] ' + f.title, '   ' + f.body));
  if (result.suggestions.list.length) {
    out.push('', '■ 索引の候補（検証環境で試してから本番へ）');
    result.suggestions.list.forEach(s => out.push(s.ddl));
  }
  out.push('', 'ケイカクヨミの診断（出力の文字から読み取った目安）');
  return out.join('\n');
}
$('#copyAll').addEventListener('click', e => { if (last) copy(asText(last), e.currentTarget); });

/* ---------- 前後比較 ---------- */
$('#cSwap').addEventListener('click', () => { const a = $('#cA').value; $('#cA').value = $('#cB').value; $('#cB').value = a; sync(); });
$('#cSample').addEventListener('click', () => { $('#cA').value = S.TREE_BEFORE; $('#cB').value = S.TREE_AFTER; sync(); toast('前と後の例を入れました'); });
function cmpBar(label, v, max, good) {
  const p = max ? Math.max(v ? 0.5 : 0, Math.min(100, v / max * 100)) : 0;
  return `<div class="cbar"><span>${esc(label)}</span><div class="bar wide${good ? ' ok' : ''}" role="img" aria-label="${esc(label)}"><i style="width:${p.toFixed(1)}%"></i></div></div>`;
}
$('#cGo').addEventListener('click', () => {
  const box = $('#cErr');
  const sql = sqlTa.value;
  const A = P.run($('#cA').value, {sql}), B = P.run($('#cB').value, {sql});
  if (!A.ok || !B.ok) { showErr((!A.ok ? '前の計画：' + A.error : '') + (!A.ok && !B.ok ? ' ／ ' : '') + (!B.ok ? '後の計画：' + B.error : ''), box); $('#cOut').innerHTML = ''; return; }
  showErr(null, box);
  const c = P.compare(A, B);
  const kpi = (lab, a, b, f) => `<div><span>${esc(lab)}</span><b class="big">${esc(f(b))}</b><span class="small">前 ${esc(f(a))}</span></div>`;
  let h = `<h2>${esc(c.headline)}</h2><div class="kpi">`;
  if (c.before.ms !== null && c.after.ms !== null) h += kpi('実測の合計', c.before.ms, c.after.ms, P.fmtMs);
  h += kpi('表から読む行の目安', c.before.reads, c.after.reads, P.fmtInt);
  const cnt = r => r.result.counts.bad + '・' + r.result.counts.mid;
  h += `<div><span>要注意・注意の数</span><b class="big">${esc(cnt(B))}</b><span class="small">前 ${esc(cnt(A))}</span></div></div>`;
  h += '<div class="two">' + [['前', A, 'ca-'], ['後', B, 'cb-']].map(([lab, r, px]) => {
    const mx = Math.max(0, ...r.plan.nodes.filter(n => P.ACCESS.has(n.op)).map(n => n.rowsTotal || 0));
    return `<div class="panel"><h3>${lab}の計画</h3><ul class="tree">${treeHtml(r.plan.root, r.plan, r.result.findings, mx, px)}</ul></div>`;
  }).join('') + '</div>';
  h += '<h2>表ごとの読み方</h2><div class="panel">';
  const maxR = Math.max(1, ...c.rows.flatMap(x => [x.readsBefore || 0, x.readsAfter || 0]));
  h += c.rows.map(x => `<div class="crow"><h3>${esc(x.table)}</h3><p class="small">前：${esc(x.before)}／後：${esc(x.after)}</p>` +
    cmpBar('前 ' + (x.readsBefore === null ? '—' : P.fmtInt(x.readsBefore) + ' 行') + (x.msBefore !== null ? '・' + P.fmtMs(x.msBefore) : ''), x.readsBefore || 0, maxR, false) +
    cmpBar('後 ' + (x.readsAfter === null ? '—' : P.fmtInt(x.readsAfter) + ' 行') + (x.msAfter !== null ? '・' + P.fmtMs(x.msAfter) : ''), x.readsAfter || 0, maxR, true) + '</div>').join('');
  h += '</div>';
  if (c.solved.length) h += '<h2>なくなった指摘</h2><ul class="why">' + c.solved.map(f => `<li>${esc(f.title)}</li>`).join('') + '</ul>';
  if (c.added.length) h += '<h2>新しく出た指摘</h2><ul class="why">' + c.added.map(f => `<li>${esc(f.title)}</li>`).join('') + '</ul>';
  h += '<p class="small">読む行は、計画の行数から求めた目安です。実測がない計画どうしでは、オプティマイザの見込みどうしの比較になります。</p>';
  $('#cOut').innerHTML = h;
});

show();
})();
