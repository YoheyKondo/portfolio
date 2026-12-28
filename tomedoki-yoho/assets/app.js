(() => {
'use strict';
const R = window.TomedokiRules;
const KEY = 'tomedoki-yoho-v1';
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const fmt = n => Number(n).toLocaleString('ja-JP');

/* 例のマイグレーション（表・列の名前は架空） */
const SAMPLES = [
  {n: '注文の表に手を入れる（PostgreSQL）', d: 'pg', v: 17, rows: {orders: 20000000, customers: 800000}, sql: `-- 注文の表に、金額の型の変更と索引を足す
ALTER TABLE orders ALTER COLUMN amount TYPE bigint;

CREATE INDEX idx_orders_customer ON orders (customer_id);

ALTER TABLE orders ADD COLUMN note text;

CREATE INDEX CONCURRENTLY idx_orders_created ON orders (created_at);
`},
  {n: 'ありがちな危ない書き方（PostgreSQL）', d: 'pg', v: 16, rows: {orders: 20000000, customers: 800000}, sql: `BEGIN;
ALTER TABLE orders ADD COLUMN public_id uuid DEFAULT gen_random_uuid();
ALTER TABLE orders ALTER COLUMN customer_id SET NOT NULL;
ALTER TABLE orders ADD CONSTRAINT orders_customer_fk
  FOREIGN KEY (customer_id) REFERENCES customers (id);
UPDATE orders SET status = 'open' WHERE status IS NULL;
COMMIT;

DROP INDEX idx_orders_old;
`},
  {n: '止めない書き方に直した例（PostgreSQL）', d: 'pg', v: 17, rows: {orders: 20000000, customers: 800000}, sql: `SET lock_timeout = '3s';

ALTER TABLE orders ADD COLUMN public_id uuid;
ALTER TABLE orders ALTER COLUMN public_id SET DEFAULT gen_random_uuid();

ALTER TABLE orders ADD CONSTRAINT orders_customer_fk
  FOREIGN KEY (customer_id) REFERENCES customers (id) NOT VALID;
ALTER TABLE orders VALIDATE CONSTRAINT orders_customer_fk;

CREATE INDEX CONCURRENTLY idx_orders_customer ON orders (customer_id);
DROP INDEX CONCURRENTLY idx_orders_old;
`},
  {n: '会員の表を変える（MySQL 8.0）', d: 'mysql', v: 80028, rows: {members: 5000000}, sql: `CREATE TABLE members (
  id BIGINT PRIMARY KEY,
  nickname VARCHAR(50) NOT NULL,
  plan ENUM('free', 'pro') NOT NULL
);

ALTER TABLE members ADD COLUMN bio TEXT AFTER nickname;
ALTER TABLE members MODIFY nickname VARCHAR(60) NOT NULL;
ALTER TABLE members MODIFY nickname VARCHAR(100) NOT NULL;
ALTER TABLE members MODIFY plan ENUM('free', 'pro', 'team') NOT NULL;
ALTER TABLE members ADD INDEX idx_members_plan (plan), ALGORITHM=INPLACE, LOCK=NONE;
ALTER TABLE members DROP COLUMN legacy_flag, ALGORITHM=INSTANT;
`}
];

const st = {r: null, cur: 0, rows: {}};

/* ---------- 保存と読み込み ---------- */
function load() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!v || typeof v !== 'object' || typeof v.sql !== 'string') return null;
    return {sql: v.sql.slice(0, 300000), dialect: v.dialect === 'mysql' ? 'mysql' : 'pg', version: Number(v.version) || null,
      rows: (v.rows && typeof v.rows === 'object') ? v.rows : {}, longTx: Number(v.longTx), timeout: Number(v.timeout)};
  } catch (e) {
    return null;
  }
}
function save() {
  try {
    if (!$('#keep').checked) { localStorage.removeItem(KEY); return; }
    localStorage.setItem(KEY, JSON.stringify({sql: $('#sql').value, dialect: dialect(), version: Number($('#version').value), rows: st.rows, longTx: Number($('#longTx').value), timeout: Number($('#timeout').value)}));
  } catch (e) { /* 保存できない環境では保存しない */ }
}

const dialect = () => ($('input[name=dialect]:checked') || {}).value === 'mysql' ? 'mysql' : 'pg';
function fillVersions(d, want) {
  const sel = $('#version');
  sel.textContent = '';
  const list = d === 'pg' ? R.PG_VERSIONS.map(v => ({v, label: String(v)})) : R.MY_VERSIONS;
  for (const x of list) {
    const o = document.createElement('option');
    o.value = x.v; o.textContent = (d === 'pg' ? 'PostgreSQL ' : 'MySQL ') + x.label;
    sel.append(o);
  }
  sel.value = list.some(x => x.v === want) ? want : R.DEFAULTS[d];
}

/* SQL に出てくる表を拾って、行数の入力欄を並べる */
let rowsTimer = 0;
function refreshRows() {
  const sql = $('#sql').value;
  let names = [];
  if (sql.trim() && sql.length <= 300000) {
    const r = R.analyze({sql, dialect: dialect(), version: Number($('#version').value)});
    if (r.ok) names = r.tables.slice(0, 30);
  }
  const box = $('#rowsBox');
  box.textContent = '';
  if (!names.length) { const p = document.createElement('p'); p.className = 'small'; p.textContent = 'SQL を貼ると、ここに表が並びます。'; box.append(p); return; }
  names.forEach((n, k) => {
    const lab = document.createElement('label');
    const span = document.createElement('span'); span.textContent = n; span.className = 'tn';
    const wrap = document.createElement('span'); wrap.className = 'num';
    const inp = document.createElement('input');
    inp.type = 'text'; inp.inputMode = 'numeric'; inp.autocomplete = 'off'; inp.id = 'rows-' + k; inp.placeholder = '例: 1000000';
    const key = n.toLowerCase();
    if (st.rows[key] != null) inp.value = fmt(st.rows[key]);
    inp.addEventListener('input', () => {
      const v = Number(inp.value.replace(/[,_\s]/g, ''));
      if (inp.value.trim() === '' || !Number.isFinite(v) || v < 0) delete st.rows[key]; else st.rows[key] = v;
      save();
    });
    const em = document.createElement('em'); em.textContent = '行';
    wrap.append(inp, em);
    lab.append(span, wrap);
    box.append(lab);
  });
}

/* ---------- 判定 ---------- */
function showError(msg) { const e = $('#err'); e.hidden = !msg; e.textContent = msg || ''; }
function run() {
  const r = R.analyze({sql: $('#sql').value, dialect: dialect(), version: Number($('#version').value), rows: st.rows});
  if (!r.ok) { showError(r.error); return; }
  showError('');
  st.r = r; st.cur = firstInteresting(r);
  save();
  renderResult();
  if (location.hash === '#result') show(); else location.hash = 'result';
}
const judged = r => r.items.filter(it => it.kind !== 'control' && it.kind !== 'setting');
function firstInteresting(r) {
  const j = judged(r);
  const k = j.findIndex(it => it.verdict === R.V.ALL || it.verdict === R.V.WRITE);
  return Math.max(0, k);
}

function wx(v) { const i = document.createElement('span'); i.className = 'wx'; i.dataset.wx = R.V_KEY[v]; i.setAttribute('aria-hidden', 'true'); return i; }

function renderResult() {
  const r = st.r;
  if (!r) return;
  $('#rMeta').textContent = r.versionLabel + ' ・ ' + r.total + ' 文' + (Object.keys(st.rows).length ? '' : ' ・ 行数を入れると所要時間の目安が出ます');
  $('#nAll').textContent = r.counts.all; $('#nWrite').textContent = r.counts.write; $('#nNone').textContent = r.counts.none;
  const notes = $('#rNotes');
  notes.textContent = '';
  for (const n of r.notes) { const p = document.createElement('p'); p.className = 'warn'; p.textContent = n; notes.append(p); }
  if (r.counts.unk) { const p = document.createElement('p'); p.className = 'small'; p.textContent = 'このツールが知らない文が ' + r.counts.unk + ' つあります（判定できない）。公式文書で確かめてください。'; notes.append(p); }
  const ol = $('#slist');
  ol.textContent = '';
  const j = judged(r);
  for (const it of r.items) {
    const li = document.createElement('li');
    if (it.kind === 'control' || it.kind === 'setting') {
      li.className = 'ctl';
      const s = document.createElement('span'); s.className = 'small';
      s.textContent = it.line + ' 行目 ・ ' + it.head + (it.timeoutSet ? '（ロック待ちの上限 ' + R.fmtSec(it.timeoutValue) + '）' : '');
      li.append(s); ol.append(li); continue;
    }
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'si ' + R.V_KEY[it.verdict];
    b.dataset.i = j.indexOf(it);
    const head = document.createElement('span'); head.className = 'sh';
    const code = document.createElement('code'); code.textContent = it.head;
    const meta = document.createElement('small');
    meta.textContent = it.line + ' 行目 ・ ' + R.T_JA[it.time] + ' ・ ' + R.estText(it) + (it.inTx ? ' ・ トランザクションの中' : '');
    head.append(code, meta);
    const tag = document.createElement('b'); tag.textContent = R.V_JA[it.verdict];
    b.append(wx(it.verdict), head, tag);
    if (it.errors.length) { const e = document.createElement('span'); e.className = 'flag'; e.textContent = '注意 ' + it.errors.length; b.append(e); }
    li.append(b);
    ol.append(li);
  }
}

/* ---------- 詳細 ---------- */
function el(tag, cls, txt) { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
function renderDetail() {
  const r = st.r;
  const box = $('#detail');
  box.textContent = '';
  if (!r) return;
  const j = judged(r);
  if (!j.length) { box.append(el('p', 'card', '判定する文がありませんでした。')); return; }
  st.cur = Math.min(Math.max(0, st.cur), j.length - 1);
  const it = j[st.cur];
  $('#prev').disabled = st.cur === 0;
  $('#next').disabled = st.cur === j.length - 1;
  const key = R.V_KEY[it.verdict];
  const top = el('div', 'dtop ' + key);
  const badge = el('div', 'badge');
  badge.append(wx(it.verdict), el('b', null, R.V_JA[it.verdict]));
  const ttl = el('div', 'dttl');
  ttl.append(el('p', 'small', (st.cur + 1) + ' / ' + j.length + ' 文 ・ ' + it.line + ' 行目 ・ ' + r.versionLabel));
  const h1 = el('h1', null); h1.append(el('code', null, it.head)); ttl.append(h1);
  top.append(badge, ttl);
  box.append(top);

  const facts = el('dl', 'facts');
  const fact = (k, v) => { const d = el('div'); d.append(el('dt', null, k), el('dd', null, v)); facts.append(d); };
  fact(r.dialect === 'pg' ? 'ロック' : 'やり方', (it.lock || 'なし') + (it.lockNote ? '（' + it.lockNote + '）' : ''));
  fact('時間の性質', R.T_JA[it.time] + (it.maybeFast ? '（元の定義によっては一瞬）' : ''));
  fact('所要時間の目安', R.estText(it) + (it.rowsUsed != null && it.est && !it.est.instant ? '（' + fmt(it.rowsUsed) + ' 行）' : ''));
  const tbs = it.tables.filter(t => t.role !== 'index').map(t => t.name + (t.role === '対象' ? '' : '（' + t.role + '）'));
  if (tbs.length) fact('表', tbs.join('、'));
  box.append(facts);
  if (it.estNote) box.append(el('p', 'small', it.estNote));

  for (const e of it.errors) { const p = el('p', 'err'); p.append(el('b', null, '注意 '), document.createTextNode(e)); box.append(p); }

  box.append(el('h2', null, 'なぜこの予報か'));
  const ul = el('ul', 'why');
  for (const x of it.reasons) ul.append(el('li', null, x));
  for (const x of it.notes) ul.append(el('li', 'nt', x));
  box.append(ul);

  const tl1 = R.timeline(it, {longTx: Number($('#longTx').value), timeout: 0});
  if (tl1) {
    box.append(el('h2', null, 'ロック待ちの行列（時間軸）'));
    const lt = Number($('#longTx').value);
    box.append(el('p', 'small', 'この表に書き込んだまま ' + R.fmtSec(lt) + '動き続けるトランザクションがあるところに、この文が来たときの様子です。' + (tl1.assumed ? '行数が分からないので、この文の処理を仮に 60 秒として描いています。' : '') + (it.txHold && it.txHold.known && it.txHold.hi > 1 ? 'トランザクションの COMMIT までロックが続くとして描いています。' : '')));
    box.append(tlFigure(tl1, '上限なしで待つとき'));
    const to = r.timeoutValue != null ? r.timeoutValue : Number($('#timeout').value);
    if (tl1.waits && to > 0) {
      const tl2 = R.timeline(it, {longTx: lt, timeout: to});
      box.append(tlFigure(tl2, (r.dialect === 'pg' ? 'lock_timeout' : 'lock_wait_timeout') + ' を ' + R.fmtSec(to) + 'にしたとき'));
    } else if (!tl1.waits) {
      box.append(el('p', 'small', 'この文のロックは普段の読み書きとぶつからないので、長いトランザクションの後ろで行列はできません。'));
    }
  }

  if (it.fixes.length) {
    box.append(el('h2', null, '安全な書き換え案'));
    it.fixes.forEach((f, k) => {
      const card = el('div', 'fix');
      card.append(el('h3', null, f.title));
      const pre = el('pre'); pre.tabIndex = 0; pre.append(el('code', null, f.sql));
      card.append(pre, el('p', null, f.why));
      const b = el('button', 'btn sm line', 'この案をコピー'); b.type = 'button'; b.dataset.fix = k;
      card.append(b);
      box.append(card);
    });
  }
  box.append(el('h2', null, '貼った文'));
  const src = el('pre', 'src'); src.tabIndex = 0; src.append(el('code', null, it.text)); box.append(src);

  if (it.docs.length) {
    box.append(el('h2', null, '根拠の公式文書'));
    const dl = el('ul', 'docs');
    for (const d of it.docs) { const li = el('li'); const a = el('a', null, d.label); a.href = d.url; a.rel = 'noopener'; li.append(a); dl.append(li); }
    box.append(dl);
  }
  box.append(el('p', 'caution', 'この予報は公式文書をもとにした目安で、保証するものではありません。版の細かな違い・拡張機能・設定で変わることがあります。本番の前に、同じ大きさの環境で確かめてください。'));
  box.querySelectorAll('[data-fix]').forEach(b => b.addEventListener('click', () => copyText(it.fixes[Number(b.dataset.fix)].sql)));
}

/* 時間軸の図（SVG）。色だけに頼らないよう、止まっている帯には斜線も付ける */
const SVGNS = 'http://www.w3.org/2000/svg';
function sv(tag, attrs, txt) { const e = document.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, v); if (txt != null) e.textContent = txt; return e; }
function tlFigure(tl, caption) {
  const fig = el('figure', 'tl');
  fig.append(el('figcaption', null, caption));
  // 狭い画面では、図を縮めるより描く幅を狭めて、文字の大きさを保つ
  const W = Math.round(Math.max(320, Math.min(720, window.innerWidth - 64))), left = 8, right = W - 8, laneH = 46, top = 8;
  const H = top + tl.lanes.length * laneH + 30;
  const x = t => left + (right - left) * Math.min(1, t / tl.total);
  const svg = sv('svg', {viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': tlSummary(tl)});
  const defs = sv('defs');
  const pat = sv('pattern', {id: 'hatch-' + Math.random().toString(36).slice(2, 8), width: 8, height: 8, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)'});
  pat.append(sv('rect', {width: 3, height: 8, class: 'hatch'}));
  defs.append(pat); svg.append(defs);
  const hatch = 'url(#' + pat.getAttribute('id') + ')';
  tl.lanes.forEach((lane, k) => {
    const y = top + k * laneH;
    svg.append(sv('text', {x: left, y: y + 13, class: 'tll'}, lane.label));
    for (const s of lane.segs) {
      if (s.kind === 'fail') {
        const cx = x(s.from);
        svg.append(sv('path', {d: 'M' + (cx - 7) + ' ' + (y + 19) + 'l14 14M' + (cx + 7) + ' ' + (y + 19) + 'l-14 14', class: 'tlfail'}));
        svg.append(sv('text', {x: Math.min(cx + 10, right - 80), y: y + 31, class: 'tls'}, '諦めてエラー'));
        continue;
      }
      const w = Math.max(3, x(s.to) - x(s.from));
      svg.append(sv('rect', {x: x(s.from), y: y + 18, width: w, height: 16, rx: 2, class: 'seg ' + s.kind}));
      if (s.kind === 'blocked') svg.append(sv('rect', {x: x(s.from), y: y + 18, width: w, height: 16, fill: hatch, class: 'hatchfill'}));
    }
  });
  // 時間の目盛り
  const ay = top + tl.lanes.length * laneH + 6;
  svg.append(sv('line', {x1: left, x2: right, y1: ay, y2: ay, class: 'axis'}));
  const step = niceStep(tl.total);
  for (let t = 0; t <= tl.total; t += step) {
    svg.append(sv('line', {x1: x(t), x2: x(t), y1: ay, y2: ay + 5, class: 'axis'}));
    svg.append(sv('text', {x: Math.min(x(t), right - 30), y: ay + 19, class: 'tls'}, R.fmtSec(t).replace('1 秒未満', '0')));
  }
  fig.append(svg);
  const sum = el('p', 'tlsum', tlSummary(tl));
  fig.append(sum);
  const lg = el('p', 'tllg');
  [['run', '動いている'], ['wait', 'ロックを待っている'], ['holdAll', 'ロックを持って処理中'], ['blocked', '止まっている（行列）'], ['ok', '通る']].forEach(([k, t]) => {
    const s = el('span'); s.append(el('span', 'sw ' + k), document.createTextNode(t)); lg.append(s);
  });
  fig.append(lg);
  return fig;
}
function niceStep(total) {
  const raw = total / 6;
  const steps = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14400, 28800, 86400];
  return steps.find(s => s >= raw) || 86400;
}
function tlSummary(tl) {
  const parts = [];
  parts.push(tl.readStop > 0.05 ? '後から来た読み取りは合わせて約 ' + R.fmtSec(tl.readStop) + '止まります' : '後から来た読み取りは止まりません');
  parts.push(tl.writeStop > 0.05 ? '書き込みは約 ' + R.fmtSec(tl.writeStop) + '止まります' : '書き込みも止まりません');
  let s = parts.join('。') + '。';
  if (tl.gaveUp) s += 'この文は ' + R.fmtSec(tl.timeout) + '待って諦めるので、やり直しが要ります。';
  return s;
}

/* ---------- コピー・トースト ---------- */
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 1800); }
function copyText(text) {
  const done = () => toast('コピーしました');
  if (navigator.clipboard && window.isSecureContext) { navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done)); return; }
  fallbackCopy(text, done);
}
function fallbackCopy(text, done) {
  const ta = document.createElement('textarea');
  ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.append(ta); ta.select();
  try { document.execCommand('copy'); done(); } catch (e) { toast('コピーできませんでした'); }
  ta.remove();
}

/* ---------- ファイル ---------- */
function loadFile(file) {
  if (!file) return;
  if (file.size > 300000 * 3) { showError('ファイルが大きすぎます（約 900KB まで）。'); return; }
  const fr = new FileReader();
  fr.onload = () => { $('#sql').value = String(fr.result || ''); showError(''); refreshRows(); save(); };
  fr.onerror = () => showError('ファイルを読めませんでした。');
  fr.readAsText(file);
}

/* ---------- 画面の切り替え ---------- */
function show() {
  let v = (location.hash || '#top').slice(1);
  if (!['top', 'check', 'result', 'detail'].includes(v)) v = 'top';
  if ((v === 'result' || v === 'detail') && !st.r) {
    const box = $('#noRes'); box.hidden = false; box.textContent = '予報を出すには、SQL を貼って「判定する」を押してください。';
    v = 'check';
  } else if (v === 'check') $('#noRes').hidden = true;
  if (v === 'detail') renderDetail();
  $$('.view').forEach(s => s.classList.toggle('on', s.id === 'v-' + v));
  $$('[data-nav]').forEach(a => { if (a.dataset.nav === v) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  window.scrollTo(0, 0);
}
function openDetail(i) { st.cur = i; if (location.hash === '#detail') show(); else location.hash = 'detail'; }

function init() {
  const saved = load();
  const s0 = SAMPLES[0];
  const d = saved ? saved.dialect : s0.d;
  $$('input[name=dialect]').forEach(r => { r.checked = r.value === d; });
  fillVersions(d, saved ? saved.version : s0.v);
  $('#sql').value = saved ? saved.sql : s0.sql;
  st.rows = {};
  const srcRows = saved ? saved.rows : s0.rows;
  for (const [k, v] of Object.entries(srcRows || {})) { const n = Number(v); if (Number.isFinite(n) && n >= 0) st.rows[String(k).toLowerCase()] = n; }
  $('#longTx').value = saved && Number.isFinite(saved.longTx) && saved.longTx >= 0 ? saved.longTx : 30;
  $('#timeout').value = saved && Number.isFinite(saved.timeout) && saved.timeout >= 0 ? saved.timeout : 3;
  $('#keep').checked = !!saved;
  const chips = $('#samples');
  SAMPLES.forEach(s => {
    const b = el('button', 'chip', s.n); b.type = 'button';
    b.addEventListener('click', () => {
      $$('input[name=dialect]').forEach(r => { r.checked = r.value === s.d; });
      fillVersions(s.d, s.v);
      $('#sql').value = s.sql;
      st.rows = Object.assign({}, s.rows);
      showError(''); refreshRows(); save();
      toast('例を読み込みました');
    });
    chips.append(b);
  });
  refreshRows();
  $$('input[name=dialect]').forEach(r => r.addEventListener('change', () => { fillVersions(dialect(), null); refreshRows(); save(); }));
  $('#version').addEventListener('change', save);
  $('#sql').addEventListener('input', () => { clearTimeout(rowsTimer); rowsTimer = setTimeout(() => { refreshRows(); save(); }, 400); });
  ['#longTx', '#timeout'].forEach(s => $(s).addEventListener('change', save));
  $('#keep').addEventListener('change', save);
  $('#go').addEventListener('click', run);
  $('#clear').addEventListener('click', () => { $('#sql').value = ''; st.rows = {}; showError(''); refreshRows(); save(); $('#sql').focus(); });
  $('#file').addEventListener('change', e => loadFile(e.target.files[0]));
  const ta = $('#sql');
  ta.addEventListener('dragover', e => { e.preventDefault(); ta.classList.add('drop'); });
  ta.addEventListener('dragleave', () => ta.classList.remove('drop'));
  ta.addEventListener('drop', e => { e.preventDefault(); ta.classList.remove('drop'); loadFile(e.dataTransfer.files[0]); });
  $('#slist').addEventListener('click', e => { const b = e.target.closest('.si'); if (b) openDetail(Number(b.dataset.i)); });
  $('#copyMd').addEventListener('click', () => { if (st.r) copyText(R.toMarkdown(st.r)); });
  $('#toList').addEventListener('click', () => { location.hash = 'result'; });
  $('#prev').addEventListener('click', () => { st.cur--; renderDetail(); window.scrollTo(0, 0); });
  $('#next').addEventListener('click', () => { st.cur++; renderDetail(); window.scrollTo(0, 0); });
  document.addEventListener('click', e => { if (e.target.closest('[data-back]')) { if (history.length > 1) history.back(); else location.hash = 'top'; } });
  window.addEventListener('hashchange', show);
  show();
}
init();
})();
