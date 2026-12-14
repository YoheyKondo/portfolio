(() => {
'use strict';
const {CATS, PROBLEMS} = window.SabunProblems;
const S = window.SabunDrill;
const KEY = 'sabun-drill-v1';
const N = PROBLEMS.length;
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
/* 解説文の `...` だけをコード表示にする（中身は先にエスケープ済み） */
const rich = s => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>');
/* "constructor" や "__proto__" などの名前で既定のプロパティを拾わないよう、プロトタイプなしの入れ物と Object.hasOwn で引く */
const byId = S.problemMap(PROBLEMS);
const problemById = id => S.has(byId, id) ? byId[id] : null;

/* 保存した状態を読む（壊れた値でも既定値に戻す） */
let st = S.emptyState();
try { st = S.cleanState(JSON.parse(localStorage.getItem(KEY) || 'null'), PROBLEMS); } catch (e) { st = S.emptyState(); }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { /* 保存できない環境では保存しない */ } };

const today = () => S.jstDateStr(Date.now());
const todayProblem = () => PROBLEMS[S.indexForDate(today(), N)];

/* 解いている途中の指摘（保存しない） */
let draft = {id: null, picks: {}};
function startDraft(id) { draft = {id: id, picks: {}}; }

let tt;
function toast(m) { const el = $('#toast'); el.textContent = m; el.hidden = false; clearTimeout(tt); tt = setTimeout(() => { el.hidden = true; }, 2600); }

function metaPills(p) {
  return ['JavaScript'].concat(p.tags).map(t => `<span class="pill">${esc(t)}</span>`).join('') + `<span class="pill">目安 ${p.minutes}分</span>`;
}
function statusPill(p) {
  const r = st.rec[p.id];
  if (!r) return '<span class="pill">未回答</span>';
  return r.first.perfect ? '<span class="pill ok">正解</span>' : '<span class="pill ng">見逃し・誤指摘あり</span>';
}

/* ---------- トップ ---------- */
function renderTop() {
  const d = today(), p = todayProblem(), r = st.rec[p.id];
  const done = st.days[d];
  $('#todayCard').innerHTML = `<span class="no">今日の1問　No.${p.no}</span> <span class="small">${esc(S.formatJa(d))}</span>
    <h2>${esc(p.title)}。マージして大丈夫？</h2>
    <div class="meta">${metaPills(p)}${r ? statusPill(p) : ''}</div>
    ${done || r ? `<div class="row2"><a class="btn" href="#result/${esc(p.id)}">答え合わせを見る</a><a class="btn line" href="#q/${esc(p.id)}" data-retry="${esc(p.id)}">もう一度解く</a></div>`
      : `<a class="btn wide" href="#q/${esc(p.id)}">問題を解く</a>`}`;
  const n = S.streak(st.days, d);
  $('#streakNum').textContent = `連続 ${n}日`;
  const cells = [];
  for (let i = 13; i >= 0; i--) {
    const day = S.addDays(d, -i), x = st.days[day];
    cells.push(`<i class="${x ? (x.perfect ? 'on' : 'miss') : ''}${i === 0 ? ' today' : ''}" title="${esc(S.formatJa(day))}"></i>`);
  }
  $('#streak').innerHTML = cells.join('');
  $('#streak').setAttribute('aria-label', `直近14日のうち ${cells.filter(c => /"(on|miss)/.test(c)).length}日 取り組みました`);
  $('#themeChips').innerHTML = usedCats().map(c => `<a class="chip" href="#archive/${CATS.indexOf(c)}">${esc(c)}</a>`).join('') + '<a class="chip" href="#archive/ok">問題なしの回</a>';
}
function usedCats() {
  const s = new Set();
  PROBLEMS.forEach(p => p.answers.forEach(a => a.cats.forEach(c => s.add(c))));
  return CATS.filter(c => s.has(c));
}

/* ---------- 差分の表示 ---------- */
const SIGN = {'+': '+', '-': '−', ' ': ''};
const KIND = {'+': 'add', '-': 'del', ' ': 'ctx'};
const KIND_JA = {'+': '足した行', '-': '消した行'};
function diffHTML(p, mode, g) {
  const ansLines = new Set(), hitLines = new Set(), missLines = new Set(), wrong = new Set(g ? g.wrongLines : []);
  if (g) g.items.forEach(it => { if (it.hit) hitLines.add(it.hitLine); else missLines.add(it.line); });
  p.answers.forEach(a => ansLines.add(a.line));
  const rows = p.lines.map((l, i) => {
    const n = i + 1;
    let cls = 'dl ' + KIND[l.t], tag = '';
    if (mode === 'q' && draft.picks[n]) cls += ' sel';
    if (mode === 'r') {
      if (hitLines.has(n)) { cls += ' hit'; tag = '<span class="tag">指摘できた</span>'; }
      else if (missLines.has(n)) { cls += ' miss'; tag = '<span class="tag">見逃し</span>'; }
      else if (wrong.has(n)) { cls += ' wrongpick'; tag = '<span class="tag">誤指摘</span>'; }
    }
    const inner = `<span class="n">${n}</span><span class="s">${SIGN[l.t]}</span><code>${esc(l.code)}</code>${tag}`;
    if (mode === 'q' && l.t !== ' ') {
      const picked = draft.picks[n] ? `、指摘中：${draft.picks[n].join('・')}` : '';
      return `<button type="button" class="${cls}" data-n="${n}" aria-label="${n}行目（${KIND_JA[l.t]}）${esc(picked)}：${esc(l.code.trim())}">${inner}</button>`;
    }
    return `<div class="${cls}">${inner}</div>`;
  });
  return `<div class="dfile">${esc(p.file)}</div>` + rows.join('');
}

/* ---------- 問題 ---------- */
let qp = null;
function renderQ(p) {
  qp = p;
  if (draft.id !== p.id) startDraft(p.id);
  const isToday = p.id === todayProblem().id;
  $('#qCrumb').textContent = isToday ? `今日の1問　No.${p.no}` : `過去の問題　No.${p.no}`;
  $('#qTitle').textContent = p.title;
  $('#qMeta').innerHTML = metaPills(p);
  $('#qRule').textContent = p.rule;
  $('#qDiff').innerHTML = diffHTML(p, 'q');
  renderPicked();
  document.title = `No.${p.no} ${p.title}｜差分ドリル`;
}
function renderPicked() {
  const ks = Object.keys(draft.picks).map(Number).sort((a, b) => a - b);
  $('#picked').innerHTML = ks.length
    ? ks.map(k => `<div><b>${k}行目</b>：${esc(draft.picks[k].join('、'))}</div>`).join('')
    : 'まだ指摘はありません。問題がないと思えば、そのまま「承認する」を押せます。';
}

/* 理由を選ぶシート */
let sheetLine = null, sheetFrom = null;
function openSheet(n, from) {
  sheetLine = n; sheetFrom = from || null;
  $('#sheetTitle').textContent = `${n}行目の指摘理由`;
  const sel = draft.picks[n] || [];
  $('#cats').innerHTML = CATS.map(c => `<button type="button" class="cat" aria-pressed="${sel.includes(c)}">${esc(c)}</button>`).join('');
  $('#sheet').hidden = false;
  const first = $('#cats .cat'); if (first) first.focus();
}
function closeSheet(remove) {
  if (sheetLine === null) return;
  const sel = $$('#cats .cat[aria-pressed=true]').map(b => b.textContent);
  if (remove || !sel.length) delete draft.picks[sheetLine];
  else draft.picks[sheetLine] = sel;
  const n = sheetLine;
  sheetLine = null;
  $('#sheet').hidden = true;
  if (qp) { $('#qDiff').innerHTML = diffHTML(qp, 'q'); renderPicked(); }
  returnFocus(n);
}
function cancelSheet() {
  if (sheetLine === null) return;
  const n = sheetLine; sheetLine = null; $('#sheet').hidden = true;
  returnFocus(n);
}
/* シートを閉じたら、開いた行のボタンへフォーカスを戻す（描き直していれば同じ行番号のボタンへ） */
function returnFocus(n) {
  const from = sheetFrom; sheetFrom = null;
  const back = from && from.isConnected ? from : $(`#qDiff [data-n="${n}"]`);
  if (back) back.focus();
}
/* 開いている間はフォーカスをシートの中に閉じ込める */
const sheetFocusables = () => $$('#sheet button, #sheet [href], #sheet [tabindex]:not([tabindex="-1"])').filter(el => !el.disabled && !el.hidden);
function trapTab(e) {
  const f = sheetFocusables();
  if (!f.length) return;
  const first = f[0], last = f[f.length - 1], cur = document.activeElement;
  const inside = $('#sheet').contains(cur);
  if (e.shiftKey && (cur === first || !inside)) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && (cur === last || !inside)) { e.preventDefault(); first.focus(); }
}

function submit(approved) {
  const p = qp;
  if (!p) return;
  if (approved && Object.keys(draft.picks).length && !window.confirm('選んだ指摘を外して承認します。よろしいですか？')) return;
  const g = S.grade(p, draft.picks, approved);
  const d = today();
  if (!st.rec[p.id]) {
    st.rec[p.id] = {first: {found: g.found, total: g.total, wrong: g.wrong, reasonOk: g.reasonOk, hits: g.hits, approved: g.approved, perfect: g.perfect, date: d}, last: null};
  }
  st.rec[p.id].last = {picks: approved ? {} : Object.assign({}, draft.picks), approved: !!approved};
  if (p.id === todayProblem().id && !st.days[d]) st.days[d] = {id: p.id, perfect: g.perfect};
  save();
  startDraft(null);
  location.hash = '#result/' + p.id;
}

/* ---------- 答え合わせ ---------- */
const MARU = '<svg viewBox="0 0 100 100" aria-hidden="true"><path d="M50 8 C80 6 94 30 92 52 C90 78 66 94 44 92 C18 90 6 66 9 44 C12 22 30 9 55 10" fill="none" stroke="currentColor" stroke-width="6" stroke-linecap="round"/></svg>';
const GUIDE = {
  'tax-rounding': ['guide/tax-rounding.html', '消費税の端数処理でつまずくところ'],
  'review-business-logic': ['guide/review-business-logic.html', 'AI が書いたコードを業務ロジックの目でレビューする']
};
function renderResult(p) {
  const r = st.rec[p.id];
  $('#rCrumb').textContent = `No.${p.no}　${p.title}`;
  document.title = `答え合わせ No.${p.no}｜差分ドリル`;
  if (!r || !r.last) {
    $('#rTitle').textContent = 'まだ回答していません';
    $('#rBody').innerHTML = `<p>この問題はまだ解いていません。先に問題を解くと、答え合わせが見られます。</p><a class="btn" href="#q/${esc(p.id)}">問題を解く</a>`;
    return;
  }
  const g = S.grade(p, r.last.picks, r.last.approved);
  let num, msg;
  if (p.noBug) {
    num = g.approved ? '正解' : '惜しい';
    msg = g.approved ? 'この差分は問題のない変更でした。承認で正解です' : `この差分は問題のない変更でした（誤指摘 ${g.wrong}件）`;
  } else {
    num = `${g.found} / ${g.total}`;
    msg = g.approved ? '承認してしまいました。赤ペンの指摘を確かめましょう'
      : g.perfect ? '見逃しなし。よくできました'
      : g.found === g.total ? `全部指摘できました（誤指摘 ${g.wrong}件）`
      : '惜しい。見逃した行を確かめましょう';
  }
  $('#rTitle').textContent = g.perfect ? '答え合わせ：見逃しなし' : '答え合わせ';
  const reason = !p.noBug && g.found ? `<div class="small">理由まで合っていた行：${g.reasonOk} / ${g.found}</div>` : '';
  const first = r.first;
  const firstNote = (first.found !== g.found || first.wrong !== g.wrong || first.approved !== g.approved)
    ? `<p class="small">成績には最初の回答（${p.noBug ? (first.approved ? '承認' : '修正を依頼') : first.found + ' / ' + first.total}）で数えています。</p>` : '';
  const notes = p.notes.map(n => `<div class="redpen${p.noBug ? ' okpen' : ''}"><h3>${p.noBug ? '' : '指摘：'}${esc(n.title)}${p.noBug ? '' : `（${n.line}行目）`}</h3><p>${rich(n.body)}</p></div>`).join('');
  const wrongNote = g.wrongLines.length ? `<p class="small">誤指摘の行（${g.wrongLines.join('・')}行目）は、背景のルールに照らすと問題のない行です。</p>` : '';
  const fixed = p.fixedCode ? `<h2>直した書き方の例</h2><pre class="fix"><code>${esc(p.fixedCode)}</code></pre>` : '';
  const gd = GUIDE[p.guide];
  $('#rBody').innerHTML = `
    <div class="score"><div class="maru" style="color:var(${g.perfect ? '--red' : '--sub'})">${MARU}</div>
      <div><b class="${g.perfect ? '' : 'gray'}">${esc(num)}</b><div class="sub">${esc(msg)}</div>${reason}</div></div>
    ${firstNote}
    <div class="diff">${diffHTML(p, 'r', g)}</div>
    ${notes}${wrongNote}${fixed}
    <div class="box"><b>この問題のポイント</b>${esc(p.point)}</div>
    <p class="small">金額や税の扱いは、この問題の社内ルールに沿った例です。実際の扱いは自社のルールや専門家に確かめてください。</p>
    ${gd ? `<p>くわしく：<a href="${gd[0]}">${esc(gd[1])}</a></p>` : ''}
    <div class="stack"><a class="btn line" href="#q/${esc(p.id)}" data-retry="${esc(p.id)}">もう一度解く</a><a class="btn line" href="#archive">ほかの問題を解く</a><a class="btn" href="#stats">成績を見る</a></div>`;
}

/* ---------- 過去の問題 ---------- */
function renderArchive(filter) {
  const d = today();
  const sch = S.schedule(d, N);
  const cats = usedCats();
  const chips = [['', 'すべて']].concat(cats.map(c => [String(CATS.indexOf(c)), c]), [['ok', '問題なしの回']]);
  $('#archChips').innerHTML = chips.map(([k, label]) => `<a class="chip" href="#archive${k ? '/' + k : ''}" aria-current="${k === filter}">${esc(label)}</a>`).join('');
  const cat = /^\d+$/.test(filter) ? CATS[+filter] : null;
  const list = sch.map(x => ({date: x.date, p: PROBLEMS[x.index]})).filter(({p}) => {
    if (filter === 'ok') return !!p.noBug;
    if (cat) return p.answers.some(a => a.cats.includes(cat));
    return true;
  });
  $('#archList').innerHTML = list.length ? list.map(({date, p}) => `<li><a href="#q/${esc(p.id)}" data-retry="${esc(p.id)}">
      <span class="d">${date === d ? '今日' : esc(S.formatJa(date))}　No.${p.no}</span>
      <span class="t">${esc(p.title)}</span>
      <span class="meta" style="margin:0">${statusPill(p)}${p.tags.map(t => `<span class="pill">${esc(t)}</span>`).join('')}</span></a></li>`).join('')
    : '<li class="sub">このテーマの問題はまだありません。</li>';
}

/* ---------- 成績 ---------- */
function renderStats() {
  const s = S.stats(st, PROBLEMS, CATS);
  if (!s.solved) {
    $('#sTitle').textContent = '成績';
    $('#sBody').innerHTML = `<p>まだ記録がありません。今日の1問から始めましょう。</p><a class="btn" href="#q/${esc(todayProblem().id)}">今日の1問を解く</a>`;
    $('#resetBtn').hidden = true;
    return;
  }
  $('#resetBtn').hidden = false;
  $('#sTitle').textContent = s.weak ? `見逃しが多いのは「${s.weak.cat}」` : '今のところ見逃しなし';
  const pct = v => v === null ? '−' : Math.round(v * 100) + '%';
  $('#sBody').innerHTML = `
    <div class="kp"><div><span class="small">解いた問題</span><b>${s.solved}<span class="small"> / ${N}</span></b></div><div><span class="small">指摘できた割合</span><b>${pct(s.rate)}</b></div><div><span class="small">誤指摘</span><b>${s.wrong}</b></div></div>
    <p class="small">見逃しなしで解けた問題：${s.perfect}問。連続 ${S.streak(st.days, today())}日。</p>
    <h2>テーマ別の指摘できた割合</h2>
    <div class="bars">${s.list.map(x => `<div class="r${s.weak && s.weak.cat === x.cat ? ' weak' : ''}"><span>${esc(x.cat)}</span><div class="t"><i style="width:${Math.round(x.rate * 100)}%"></i></div><span class="v">${x.found}/${x.total}</span></div>`).join('')}</div>
    ${s.weak ? `<p><a href="#archive/${CATS.indexOf(s.weak.cat)}">「${esc(s.weak.cat)}」の問題を解き直す</a></p>` : ''}`;
}

/* ---------- 画面の切り替え ---------- */
const VIEWS = ['top', 'q', 'result', 'archive', 'stats'];
function route() {
  const h = (location.hash || '').slice(1);
  const [v0, arg] = h.split('/');
  let v = VIEWS.includes(v0) ? v0 : 'top';
  let p = null;
  if (v === 'q' || v === 'result') {
    p = arg ? problemById(arg) : todayProblem();
    if (!p) { v = 'top'; }  /* 知らない id は今日の画面へ */
  }
  $('#sheet').hidden = true; sheetLine = null; sheetFrom = null;
  document.title = '差分ドリル｜AIが書いたコードの差分を1日1問で添削する練習';
  if (v === 'top') renderTop();
  else if (v === 'q') renderQ(p);
  else if (v === 'result') renderResult(p);
  else if (v === 'archive') renderArchive(arg || '');
  else if (v === 'stats') renderStats();
  VIEWS.forEach(x => $('#v-' + x).classList.toggle('on', x === v));
  const tabOf = v === 'q' || v === 'result' ? null : v;
  $$('.tabbar a').forEach(a => { if (a.dataset.tab === tabOf) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  window.scrollTo(0, 0);
  const h1 = $('#v-' + v + ' h1');
  if (h1 && route.ran) h1.focus({preventScroll: true});
  route.ran = true;
}

document.addEventListener('click', e => {
  const line = e.target.closest('#qDiff button.dl');
  if (line) { openSheet(+line.dataset.n, line); return; }
  const cat = e.target.closest('#cats .cat');
  if (cat) { cat.setAttribute('aria-pressed', String(cat.getAttribute('aria-pressed') !== 'true')); return; }
  const retry = e.target.closest('[data-retry]');
  if (retry) startDraft(retry.dataset.retry);
  if (e.target.closest('[data-back]')) { if (history.length > 1) history.back(); else location.hash = '#top'; }
});
$('#sheetOk').addEventListener('click', () => closeSheet(false));
$('#sheetRemove').addEventListener('click', () => closeSheet(true));
$('#approveBtn').addEventListener('click', () => submit(true));
$('#requestBtn').addEventListener('click', () => {
  if (!Object.keys(draft.picks).length) { toast('修正を依頼するには、怪しい行をタップして指摘を選んでください'); return; }
  submit(false);
});
$('#resetBtn').addEventListener('click', () => {
  if (!window.confirm('この端末に保存した成績をすべて消します。よろしいですか？')) return;
  st = S.emptyState(); save(); renderStats(); toast('成績を消しました');
});
document.addEventListener('keydown', e => {
  if ($('#sheet').hidden) return;
  if (e.key === 'Escape') cancelSheet();
  else if (e.key === 'Tab') trapTab(e);
});
document.addEventListener('focusin', e => {
  if ($('#sheet').hidden || $('#sheet').contains(e.target)) return;
  const f = sheetFocusables(); if (f.length) f[0].focus();
});
window.addEventListener('hashchange', route);
route();
})();
