/* トメドキ予報：マイグレーションの文ごとに「止めない／書き込み停止／全て停止」を判定する
   判定のもとは PostgreSQL と MySQL の公式文書（ALTER TABLE・Explicit Locking・InnoDB の Online DDL）。
   ロックの強さ、表の書き直しや全件の読み取りの有無、行数からの所要時間の目安、ロック待ちの行列の時間軸、
   安全な書き換え案を作る。すべてブラウザの中で動き、外部へは何も送らない。Node からも require して試せる。 */
(function (root) {
'use strict';

const {CONCURRENT_FACTOR, DEFAULTS, MY_VERSIONS, PG_VERSIONS, RATES, S, T_JA, T_ORDER, V, V_JA, V_KEY, fmtSec, parseType, addFix, fmtRange, mergeActions, pgBlocksReads, pgBlocksWrites, versionLabel} = (typeof module !== 'undefined' && module.exports) ? require('./rules-core.js') : root.TomedokiCore;
const {judgePg, pgDuration} = (typeof module !== 'undefined' && module.exports) ? require('./rules-pg.js') : root.TomedokiPg;
const {judgeMy} = (typeof module !== 'undefined' && module.exports) ? require('./rules-my.js') : root.TomedokiMy;
const {pgCoercible, volatility} = (typeof module !== 'undefined' && module.exports) ? require('./rules-pg-alter.js') : root.TomedokiPgAlter;

/* ---------- 解析の本体 ---------- */
function analyze(input) {
  const dialect = input.dialect === 'mysql' ? 'mysql' : 'pg';
  const allowed = dialect === 'pg' ? PG_VERSIONS : MY_VERSIONS.map(x => x.v);
  const version = allowed.includes(Number(input.version)) ? Number(input.version) : DEFAULTS[dialect];
  const src = String(input.sql || '');
  if (!src.trim()) return {ok: false, error: 'SQL が空です。マイグレーションの SQL を貼ってください。'};
  if (src.length > S.MAX_CHARS) return {ok: false, error: 'SQL が長すぎます（' + S.MAX_CHARS.toLocaleString('ja-JP') + ' 字まで）。ファイルを分けて点検してください。'};
  const stmts = S.splitStatements(src, dialect);
  if (!stmts.length) return {ok: false, error: '文が見つかりませんでした。コメントだけになっていないか確かめてください。'};
  if (stmts.length > S.MAX_STATEMENTS) return {ok: false, error: '文が多すぎます（' + S.MAX_STATEMENTS + ' 文まで）。ファイルを分けて点検してください。'};

  const rows = normRows(input.rows);
  const ctx = {dialect, version, schema: {}, timeout: null, fkChecksOff: false, inTx: false, txNo: 0, notNullChecks: {}};
  const items = stmts.map((st, k) => {
    const tokens = S.tokenize(st.text, dialect);
    const it = baseItem(k + 1, st, dialect);
    try {
      if (dialect === 'pg') judgePg(tokens, it, ctx); else judgeMy(tokens, it, ctx);
    } catch (e) {
      it.verdict = V.UNK; it.time = 'unknown'; it.reasons.push('この文は読み取れませんでした。');
    }
    finishItem(it, ctx, rows);
    return it;
  });
  linkTransactions(items, dialect);
  let timeoutSeen = false;
  for (const it of items) {
    if (it.kind === 'setting' && it.timeoutSet) timeoutSeen = true;
    if (it.kind === 'control' || it.kind === 'setting' || !it.waits || timeoutSeen || it.verdict === V.UNK) continue;
    const stmt = it.text.trim().replace(/;?\s*$/, ';');
    if (dialect === 'pg') addFix(it, '先に lock_timeout を設定する', "SET lock_timeout = '3s';\n" + stmt, 'ロックを 3 秒待っても取れなければ諦めてエラーにし、後から来た問い合わせを長く止めないようにします。エラーになったら、少し間を空けてやり直します。');
    else addFix(it, '先に lock_wait_timeout を短くする', 'SET SESSION lock_wait_timeout = 5;\n' + stmt, 'メタデータロックを 5 秒待っても取れなければ諦めてエラーにし、後から来た問い合わせを長く止めないようにします（既定は 1 年）。エラーになったら、少し間を空けてやり直します。');
  }

  const judged = items.filter(it => it.kind !== 'control' && it.kind !== 'setting');
  const counts = {all: 0, write: 0, none: 0, unk: 0};
  for (const it of judged) counts[V_KEY[it.verdict]]++;
  const tables = [];
  for (const it of items) for (const t of it.tables) if (t.role !== 'index' && !tables.includes(t.name)) tables.push(t.name);
  const waiting = judged.filter(it => it.waits);
  const notes = [];
  if (waiting.length && !items.some(it => it.kind === 'setting' && it.timeoutSet)) {
    notes.push(dialect === 'pg'
      ? 'ロックを待つ文があるのに lock_timeout を設定していません。先に動いている長いトランザクションがあると、待っている間に後から来た問い合わせも止まります。'
      : 'メタデータロックを待つ文があるのに lock_wait_timeout を短くしていません。先に動いている長いトランザクションがあると、待っている間に後から来た問い合わせも止まります。');
  }
  return {ok: true, dialect, version, versionLabel: versionLabel(dialect, version), items, counts, tables, notes,
    total: judged.length, timeoutValue: ctx.firstTimeout == null ? null : ctx.firstTimeout};
}

function normRows(r) {
  const out = {};
  if (r && typeof r === 'object') {
    for (const [k, v] of Object.entries(r)) {
      const n = Number(String(v).replace(/[,_\s]/g, ''));
      if (Number.isFinite(n) && n >= 0 && n < 1e13) out[String(k).toLowerCase()] = n;
    }
  }
  return out;
}

function baseItem(no, st, dialect) {
  return {no, line: st.line, text: st.text, dialect, kind: 'ddl', head: '', verdict: V.UNK, time: 'unknown', lock: '', lockNote: '',
    tables: [], reasons: [], notes: [], fixes: [], docs: [], errors: [], waits: false, concurrent: false, maybeFast: false,
    est: null, estNote: '', inTx: false, txNo: 0, timeoutSet: false, actions: []};
}

/* ---------- 共通の仕上げ ---------- */
function finishItem(it, ctx, rows) {
  mergeActions(it);
  if (it.kind === 'control' || it.kind === 'setting') return;
  if (it.dialect === 'pg') {
    it.waits = it.waits || (it.lock && pgBlocksWrites(it.lock));
    if (it.lock) it.lockNote = pgBlocksReads(it.lock) ? '読み取りも書き込みも待たせる' : pgBlocksWrites(it.lock) ? '書き込みを待たせ、読み取りは通す' : '普段の読み書きとはぶつからない';
  } else {
    it.lockNote = it.verdict === V.ALL ? '読み取りも書き込みも待たせる' : it.verdict === V.WRITE ? '書き込みを待たせ、読み取りは通す' : '実行中の読み書きは通す（始めと終わりに一瞬、排他のメタデータロック）';
  }
  // 所要時間の目安
  const main = it.tables.find(t => t.role === '対象' || t.role === 'パーティション');
  const name = main ? main.name.toLowerCase() : '';
  const n = name && rows[name] != null ? rows[name] : null;
  it.rowsUsed = n;
  if (it.time === 'instant') it.est = {min: 0, max: 1, instant: true};
  else if (it.time === 'unknown') it.est = null;
  else if (n == null) { it.est = null; it.estNote = name ? '「' + name + '」の行数を入れると目安を出します。' : ''; }
  else if (it.rowsPartial) { it.est = null; it.estNote = '条件に合う行の数によります。'; }
  else {
    let key = it.time;
    if (it.dialect === 'mysql' && it.time === 'rewrite') key = it.myAlgo === 'COPY' ? 'myCopy' : 'myRebuild';
    const r = RATES[key] || RATES.rewrite;
    let lo = n / r[1], hi = n / r[0];
    if (it.concurrent && it.time === 'build') { lo *= CONCURRENT_FACTOR[0]; hi *= CONCURRENT_FACTOR[1]; }
    it.est = {min: lo, max: hi};
  }
}

/* PostgreSQL では、BEGIN … COMMIT の中で取ったロックは COMMIT まで続く。MySQL は DDL の前後で暗黙に COMMIT する */
function linkTransactions(items, dialect) {
  let tx = null, no = 0;
  for (const it of items) {
    if (it.kind === 'control' && it.control === 'begin') { tx = {no: ++no, items: []}; continue; }
    if (it.kind === 'control' && it.control === 'end') { if (tx) closeTx(tx); tx = null; continue; }
    if (!tx) continue;
    if (dialect === 'mysql' && it.kind === 'ddl') { closeTx(tx); tx = null; it.notes.push('MySQL の DDL は、前のトランザクションを暗黙に COMMIT してから動きます。BEGIN … COMMIT で包んでも、まとめて取り消せません。'); continue; }
    it.inTx = true; it.txNo = tx.no;
    tx.items.push(it);
    if (it.noTx) it.errors.push(it.noTx + ' はトランザクションの中（BEGIN … COMMIT）では実行できません。この文だけトランザクションの外に出します。');
  }
  if (tx) closeTx(tx);
}
function closeTx(tx) {
  const strong = tx.items.filter(it => it.verdict > V.NONE);
  if (!strong.length || tx.items.length < 2) return;
  let lo = 0, hi = 0, known = true;
  for (const it of tx.items) { if (it.est) { lo += it.est.min; hi += it.est.max; } else if (it.time !== 'instant') known = false; }
  strong.forEach(it => {
    const later = tx.items.slice(tx.items.indexOf(it) + 1).filter(x => x.time !== 'instant');
    let msg = 'この文のロックはトランザクションの COMMIT まで続きます。';
    if (later.length) msg += '後に続く文（' + later.map(x => x.no).join('・') + ' 番目）の時間も、止まる時間に足されます。';
    if (known && hi > 1) msg += '同じトランザクションの文の合計は ' + fmtRange(lo, hi) + 'の見込みです。';
    it.notes.push(msg);
    it.txHold = {lo, hi, known};
  });
}

/* ---------- 時間軸（ロック待ちの行列） ---------- */
/* opt: {longTx: 先に動いている長いトランザクションの残り秒, timeout: lock_timeout（秒、0 か null なら待ち続ける）, arrive: この文が来る時刻} */
function timeline(it, opt) {
  if (!it || it.kind === 'control' || it.kind === 'setting' || it.kind === 'dml' || it.verdict === V.UNK) return null;
  const T = clampNum(opt && opt.longTx, 0, 86400, 30);
  const timeout = clampNum(opt && opt.timeout, 0, 86400, 0);
  const a = Math.min(2, T / 4);
  let D = 0.5, assumed = false;
  if (it.est && !it.est.instant) D = Math.max(0.5, it.est.max);
  else if (!it.est && it.time !== 'instant') { D = 60; assumed = true; }
  if (it.txHold && it.txHold.known && it.txHold.hi > D) D = it.txHold.hi;
  const my = it.dialect === 'mysql';
  let blocksR, blocksW, waits;
  if (my) {
    waits = !!it.waits;
    blocksR = it.verdict === V.ALL;
    blocksW = it.verdict >= V.WRITE;
  } else {
    waits = !!it.lock && pgBlocksWrites(it.lock);
    blocksR = !!it.lock && pgBlocksReads(it.lock);
    blocksW = !!it.lock && pgBlocksWrites(it.lock);
  }
  // 新しい表を作るだけのような、何ともぶつからない一瞬の文は図にしない
  if (!waits && !blocksR && !blocksW && it.time === 'instant') return null;
  const lanes = [];
  const gaveUp = waits && timeout > 0 && T - a > timeout;
  const waitEnd = waits ? (gaveUp ? a + timeout : T) : a;
  const runStart = waitEnd;
  const runEnd = gaveUp ? waitEnd : runStart + D;
  const total = Math.max(T, runEnd) * 1.08 + 1;
  lanes.push({key: 'long', label: '先に動いている長いトランザクション', segs: [{from: 0, to: T, kind: 'run'}]});
  const me = [];
  if (waits && waitEnd > a) me.push({from: a, to: waitEnd, kind: 'wait'});
  if (gaveUp) me.push({from: waitEnd, to: waitEnd, kind: 'fail'});
  else me.push({from: runStart, to: runEnd, kind: blocksR ? 'holdAll' : blocksW ? 'holdWrite' : 'holdNone'});
  lanes.push({key: 'me', label: 'この文', segs: me});
  // 後から来る問い合わせ: 待っている間は、MySQL では読み書きとも（排他のメタデータロックの行列）、PostgreSQL ではこの文とぶつかるものが止まる
  const readStop = [], writeStop = [];
  if (waits && waitEnd > a) {
    if (my || blocksR) readStop.push({from: a, to: waitEnd});
    if (my || blocksW) writeStop.push({from: a, to: waitEnd});
  }
  if (!gaveUp) {
    if (blocksR) readStop.push({from: runStart, to: runEnd});
    if (blocksW) writeStop.push({from: runStart, to: runEnd});
    if (my && !blocksR) readStop.push({from: runEnd, to: runEnd + 0.3, brief: true});
    if (my && !blocksW) writeStop.push({from: runEnd, to: runEnd + 0.3, brief: true});
  }
  const toSegs = (stops) => {
    const merged = mergeRanges(stops);
    const segs = [];
    let cur = 0;
    for (const s of merged) { if (s.from > cur) segs.push({from: cur, to: s.from, kind: 'ok'}); segs.push({from: s.from, to: s.to, kind: 'blocked'}); cur = s.to; }
    if (cur < total) segs.push({from: cur, to: total, kind: 'ok'});
    return segs;
  };
  lanes.push({key: 'read', label: '後から来た読み取り（SELECT）', segs: toSegs(readStop)});
  lanes.push({key: 'write', label: '後から来た書き込み（INSERT・UPDATE・DELETE）', segs: toSegs(writeStop)});
  const sum = arr => mergeRanges(arr).reduce((s, r) => s + (r.to - r.from), 0);
  return {total, T, arrive: a, D, assumed, gaveUp, timeout, waits, readStop: sum(readStop), writeStop: sum(writeStop), lanes};
}
function mergeRanges(rs) {
  const s = rs.filter(r => r.to > r.from).sort((x, y) => x.from - y.from);
  const out = [];
  for (const r of s) { const last = out[out.length - 1]; if (last && r.from <= last.to) last.to = Math.max(last.to, r.to); else out.push({from: r.from, to: r.to}); }
  return out;
}
function clampNum(x, lo, hi, def) { const n = Number(x); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def; }

function estText(it) {
  if (!it.est) return it.time === 'unknown' ? '分からない' : it.rowsPartial ? '条件に合う行の数による' : '行数が必要';
  if (it.est.instant) return '一瞬（ロックが取れれば）';
  return fmtRange(it.est.min, it.est.max);
}

/* 結果を Markdown にする（チケットやプルリクエストに貼る用） */
function toMarkdown(r) {
  const cell = s => String(s).replace(/\|/g, '\\|').replace(/\n/g, ' ');
  const L = [];
  L.push('# マイグレーションの止まり方（トメドキ予報）', '');
  L.push('- データベース: ' + r.versionLabel);
  L.push('- 判定: 全て停止 ' + r.counts.all + ' / 書き込み停止 ' + r.counts.write + ' / 止めない ' + r.counts.none + (r.counts.unk ? ' / 判定できない ' + r.counts.unk : ''));
  L.push('', '> 公式文書をもとにした目安です。実際のロックや時間は、表の大きさ・索引・同時に動く処理・設定で変わります。本番の前に、同じ大きさの環境で確かめてください。', '');
  for (const n of r.notes) L.push('- ' + n);
  if (r.notes.length) L.push('');
  L.push('| # | 行 | 文 | 判定 | ロック | 時間の性質 | 所要時間の目安 |', '| --- | --- | --- | --- | --- | --- | --- |');
  for (const it of r.items) {
    if (it.kind === 'control' || it.kind === 'setting') continue;
    L.push('| ' + it.no + ' | ' + it.line + ' | `' + cell(it.head) + '` | ' + V_JA[it.verdict] + ' | ' + cell(it.lock || '-') + ' | ' + T_JA[it.time] + ' | ' + cell(estText(it)) + ' |');
  }
  for (const it of r.items) {
    if (it.kind === 'control' || it.kind === 'setting') continue;
    if (it.verdict <= V.NONE && !it.fixes.length && !it.errors.length) continue;
    L.push('', '## ' + it.no + '. ' + it.head + '（' + V_JA[it.verdict] + '）', '');
    for (const e of it.errors) L.push('- ⚠ ' + e);
    for (const x of it.reasons) L.push('- ' + x);
    for (const x of it.notes) L.push('- ' + x);
    for (const f of it.fixes) L.push('', '**書き換え案: ' + f.title + '**', '', '```sql', f.sql, '```', '', f.why);
    if (it.docs.length) L.push('', '根拠: ' + it.docs.map(d => '[' + d.label + '](' + d.url + ')').join('、'));
  }
  return L.join('\n') + '\n';
}
const API = {analyze, timeline, toMarkdown, fmtSec, fmtRange, estText, pgCoercible, parseType, volatility, pgDuration, mergeRanges,
  V, V_JA, V_KEY, T_JA, T_ORDER, PG_VERSIONS, MY_VERSIONS, DEFAULTS, RATES, versionLabel};
if (typeof module !== 'undefined' && module.exports) module.exports = API;
else root.TomedokiRules = API;
})(typeof window !== 'undefined' ? window : this);
