/* トメドキ予報：マイグレーションの文ごとに「止めない／書き込み停止／全て停止」を判定する
   判定のもとは PostgreSQL と MySQL の公式文書（ALTER TABLE・Explicit Locking・InnoDB の Online DDL）。
   ロックの強さ、表の書き直しや全件の読み取りの有無、行数からの所要時間の目安、ロック待ちの行列の時間軸、
   安全な書き換え案を作る。すべてブラウザの中で動き、外部へは何も送らない。Node からも require して試せる。 */
(function (root) {
'use strict';

const S = (typeof module !== 'undefined' && module.exports) ? require('./sql.js') : root.TomedokiSql;

/* 判定の段階 */
const V = {UNK: -1, NONE: 0, WRITE: 1, ALL: 2};
const V_JA = {'-1': '判定できない', 0: '止めない', 1: '書き込み停止', 2: '全て停止'};
const V_KEY = {'-1': 'unk', 0: 'none', 1: 'write', 2: 'all'};

/* 時間の性質（右ほど長くかかる） */
const T_ORDER = ['instant', 'scan', 'fk', 'build', 'rows', 'rewrite', 'unknown'];
const T_JA = {
  instant: '一瞬（中身を書き換えない）',
  scan: '全件を読む',
  fk: '全件を読み、参照先と照らし合わせる',
  build: '索引を作る',
  rows: '行を書き換える',
  rewrite: '表を丸ごと書き直す',
  unknown: '分からない'
};

/* 1 秒あたりに処理できる行数の幅（このツールの仮定）。
   行の幅・索引の数・ディスクの速さ・同時に動く処理で何倍も変わるので、幅のある目安として出す */
const RATES = {
  scan: [300000, 3000000],
  fk: [100000, 1000000],
  build: [100000, 1000000],
  rows: [20000, 200000],
  rewrite: [50000, 500000],
  myRebuild: [30000, 300000],
  myCopy: [20000, 200000]
};
/* CREATE INDEX CONCURRENTLY は表を 2 回読み、古いトランザクションの終わりも待つ（PostgreSQL の CREATE INDEX の資料） */
const CONCURRENT_FACTOR = [2, 3];

const PG_VERSIONS = [19, 18, 17, 16, 15, 14, 13, 12, 11, 10];
const MY_VERSIONS = [
  {v: 80400, label: '8.4・9.x'},
  {v: 80029, label: '8.0.29 以降の 8.0'},
  {v: 80028, label: '8.0.28'},
  {v: 80012, label: '8.0.12〜8.0.27'},
  {v: 57000, label: '5.7'}
];
const DEFAULTS = {pg: 17, mysql: 80400};

/* PostgreSQL の表のロックの強さ（弱い順） */
const PG_LOCKS = ['ACCESS SHARE', 'ROW SHARE', 'ROW EXCLUSIVE', 'SHARE UPDATE EXCLUSIVE', 'SHARE', 'SHARE ROW EXCLUSIVE', 'EXCLUSIVE', 'ACCESS EXCLUSIVE'];
const lockRank = l => PG_LOCKS.indexOf(l);
/* 通常の読み取り（ACCESS SHARE）・書き込み（ROW EXCLUSIVE）と、どのロックがぶつかるか（Explicit Locking の表） */
const pgBlocksReads = l => l === 'ACCESS EXCLUSIVE';
const pgBlocksWrites = l => lockRank(l) >= lockRank('SHARE');
function pgVerdict(l) {
  if (pgBlocksReads(l)) return V.ALL;
  if (pgBlocksWrites(l)) return V.WRITE;
  return V.NONE;
}

function versionLabel(dialect, v) {
  if (dialect === 'pg') return 'PostgreSQL ' + v;
  const m = MY_VERSIONS.find(x => x.v === v);
  return 'MySQL ' + (m ? m.label : v);
}

/* 根拠の公式文書 */
function pgDoc(v, page, label) { return {label: label + '（PostgreSQL ' + v + '）', url: 'https://www.postgresql.org/docs/' + v + '/' + page}; }
function myDocVer(v) { return v >= 80400 ? '8.4' : v >= 80000 ? '8.0' : '5.7'; }
function myDoc(v, page, label) { return {label: label + '（MySQL ' + myDocVer(v) + '）', url: 'https://dev.mysql.com/doc/refman/' + myDocVer(v) + '/en/' + page}; }

/* ---------- 語の扱い ---------- */
const isW = (tk, ...words) => !!tk && tk.t === 'w' && words.includes(tk.u);
const isP = (tk, ch) => !!tk && tk.t === 'p' && tk.u === ch;
function idx(tokens, word, from) {
  let d = 0;
  for (let k = from || 0; k < tokens.length; k++) {
    if (isP(tokens[k], '(')) d++;
    else if (isP(tokens[k], ')')) d--;
    else if (d === 0 && isW(tokens[k], word)) return k;
  }
  return -1;
}
const has = (tokens, word) => idx(tokens, word) >= 0;
function hasSeq(tokens, ...words) {
  for (let k = 0; k + words.length <= tokens.length; k++) {
    if (words.every((w, j) => isW(tokens[k + j], w))) return k;
  }
  return -1;
}
const text = tokens => tokens.map(t => t.v).join(' ').replace(/\s+([,)])/g, '$1').replace(/\(\s+/g, '(').replace(/\s*\.\s*/g, '.');
/* 見出し用に、文の頭の数語（括弧の前まで） */
function headOf(tokens, n) {
  const out = [];
  for (const t of tokens) { if (isP(t, '(') || out.length >= n) break; out.push(t); }
  return text(out);
}
/* 名前を SQL に書くとき（書き換え案）。引用が必要な名前だけ引用する */
function q(name, dialect) {
  if (/^[a-z_][a-z0-9_]*$/.test(name) && dialect !== 'mysql') return name;
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && dialect === 'mysql') return name;
  return dialect === 'mysql' ? '`' + name.replace(/`/g, '``') + '`' : '"' + name.replace(/"/g, '""') + '"';
}

/* ---------- 列の型（CREATE TABLE を一緒に貼ったとき、型の変更が軽いかを見分けるため） ---------- */
const COL_STOP = ['DEFAULT', 'NOT', 'NULL', 'CONSTRAINT', 'PRIMARY', 'UNIQUE', 'CHECK', 'REFERENCES', 'GENERATED', 'COLLATE',
  'AUTO_INCREMENT', 'COMMENT', 'FIRST', 'AFTER', 'AS', 'USING', 'CHARACTER', 'CHARSET', 'ON', 'INVISIBLE', 'VISIBLE', 'SRID', 'STORED', 'VIRTUAL', 'KEY'];
function readType(tokens, k) {
  const tt = [];
  let d = 0;
  for (; k < tokens.length; k++) {
    const tk = tokens[k];
    if (isP(tk, '(')) d++;
    if (isP(tk, ')')) d--;
    if (d === 0 && tt.length && tk.t === 'w' && COL_STOP.includes(tk.u) && !(tk.u === 'CHARACTER' && isW(tokens[k + 1], 'VARYING'))) break;
    if (d === 0 && tt.length && tk.t === 'w' && (tk.u === 'UNSIGNED' || tk.u === 'ZEROFILL' || tk.u === 'VARYING' || tk.u === 'PRECISION' || tk.u === 'WITH' || tk.u === 'WITHOUT' || tk.u === 'TIME' || tk.u === 'ZONE')) { tt.push(tk); continue; }
    if (d === 0 && tt.length && tk.t === 'w' && !isP(tokens[k - 1], '(') && tt[tt.length - 1].t !== 'p') break;
    if (d === 0 && isP(tk, ',')) break;
    tt.push(tk);
  }
  return {tokens: tt, next: k};
}
/* 型を {base, len, scale, items} にする。base は大文字（CHARACTER VARYING は VARCHAR に、INT4 は INTEGER にそろえる） */
function parseType(tokens) {
  const words = [];
  const nums = [];
  const items = [];
  let d = 0;
  for (const tk of tokens) {
    if (isP(tk, '(')) { d++; continue; }
    if (isP(tk, ')')) { d--; continue; }
    if (d === 0 && tk.t === 'w') words.push(tk.u);
    if (d > 0 && tk.t === 'n') nums.push(Number(tk.u));
    if (d > 0 && tk.t === 's') items.push(tk.u);
  }
  let base = words.join(' ');
  const alias = {'CHARACTER VARYING': 'VARCHAR', 'CHAR VARYING': 'VARCHAR', 'INT': 'INTEGER', 'INT4': 'INTEGER', 'INT8': 'BIGINT', 'INT2': 'SMALLINT',
    'DECIMAL': 'NUMERIC', 'CHARACTER': 'CHAR', 'TIMESTAMP WITHOUT TIME ZONE': 'TIMESTAMP', 'TIMESTAMP WITH TIME ZONE': 'TIMESTAMPTZ', 'BOOL': 'BOOLEAN'};
  base = alias[base] || base;
  if (/ UNSIGNED/.test(base)) base = base.replace(/ UNSIGNED.*/, '') + ' UNSIGNED';
  return {base, len: nums.length ? nums[0] : null, scale: nums.length > 1 ? nums[1] : null, items, src: text(tokens)};
}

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

function addTable(it, name, role) {
  if (name && !it.tables.some(t => t.name === name && t.role === role)) it.tables.push({name, role});
}
function addDoc(it, d) { if (!it.docs.some(x => x.url === d.url)) it.docs.push(d); }
function addFix(it, title, sql, why) { if (!it.fixes.some(f => f.title === title)) it.fixes.push({title, sql, why}); }

/* 動作ごとの判定をまとめる（ALTER TABLE は、いちばん強いロックといちばん長い処理が文全体の判定になる） */
function act(it, a) {
  it.actions.push(a);
  if (a.reason) it.reasons.push(a.reason);
}
function mergeActions(it) {
  if (!it.actions.length) return;
  // 分かる動作の中でいちばん強い判定。分からない動作があり、分かる動作が止めないだけなら「判定できない」にする
  let v = V.NONE, t = 'instant', lock = '';
  const unknown = it.actions.some(a => a.verdict === V.UNK);
  for (const a of it.actions) {
    if (a.verdict > v) v = a.verdict;
    if (T_ORDER.indexOf(a.time) > T_ORDER.indexOf(t)) t = a.time;
    if (a.lock && (!lock || lockRank(a.lock) > lockRank(lock))) lock = a.lock;
  }
  if (unknown && v === V.NONE) v = V.UNK;
  it.verdict = v; it.time = t; if (lock && !it.lock) it.lock = lock;
}

/* ================= PostgreSQL ================= */
const VOLATILE = ['RANDOM', 'CLOCK_TIMESTAMP', 'TIMEOFDAY', 'GEN_RANDOM_UUID', 'UUID_GENERATE_V1', 'UUID_GENERATE_V1MC', 'UUID_GENERATE_V4', 'UUIDV4', 'UUIDV7', 'NEXTVAL', 'SETSEED', 'RANDOM_NORMAL'];
const NON_VOLATILE_FN = ['NOW', 'CURRENT_TIMESTAMP', 'CURRENT_DATE', 'CURRENT_TIME', 'LOCALTIMESTAMP', 'LOCALTIME', 'STATEMENT_TIMESTAMP', 'TRANSACTION_TIMESTAMP',
  'CURRENT_USER', 'SESSION_USER', 'COALESCE', 'NULLIF', 'LOWER', 'UPPER', 'CAST', 'ARRAY', 'ROW', 'JSONB_BUILD_OBJECT', 'JSON_BUILD_OBJECT', 'MAKE_DATE', 'TO_TIMESTAMP', 'TO_DATE', 'CONCAT', 'GREATEST', 'LEAST', 'ABS', 'ROUND'];
const SERIAL = ['SERIAL', 'BIGSERIAL', 'SMALLSERIAL', 'SERIAL2', 'SERIAL4', 'SERIAL8'];

function judgePg(tk, it, ctx) {
  const v = ctx.version;
  const w0 = tk[0] ? tk[0].u : '';
  const docLock = pgDoc(v, 'explicit-locking.html', 'Explicit Locking（表のロックの強さ）');

  // トランザクション・設定
  if (isW(tk[0], 'BEGIN', 'START', 'COMMIT', 'ROLLBACK', 'END', 'ABORT') && !(isW(tk[0], 'END') && tk.length > 2)) {
    it.kind = 'control';
    it.head = text(tk).toUpperCase();
    it.verdict = V.NONE; it.time = 'instant';
    if (isW(tk[0], 'BEGIN', 'START')) { it.control = 'begin'; } else if (isW(tk[0], 'ROLLBACK') && has(tk, 'TO')) { it.control = 'savepoint'; } else it.control = 'end';
    return;
  }
  if (isW(tk[0], 'SAVEPOINT', 'RELEASE')) { it.kind = 'control'; it.control = 'savepoint'; it.head = text(tk); it.verdict = V.NONE; it.time = 'instant'; return; }
  if (isW(tk[0], 'SET', 'RESET')) {
    it.kind = 'setting'; it.head = text(tk); it.verdict = V.NONE; it.time = 'instant';
    const k = tk.findIndex(t => isW(t, 'LOCK_TIMEOUT', 'STATEMENT_TIMEOUT'));
    if (isW(tk[0], 'SET') && k >= 0 && isW(tk[k], 'LOCK_TIMEOUT')) {
      const val = tk.slice(k + 1).find(t => t.t === 'n' || t.t === 's');
      const sec = val ? pgDuration(val.u) : null;
      if (sec !== null && sec > 0) { it.timeoutSet = true; it.timeoutValue = sec; if (ctx.firstTimeout == null) ctx.firstTimeout = sec; }
      it.reasons.push(sec ? 'lock_timeout を ' + fmtSec(sec) + 'にしています。ロックを待つ文は、この時間で諦めてエラーになります。' : 'lock_timeout を 0（待ち続ける）にしています。');
      addDoc(it, pgDoc(v, 'runtime-config-client.html#GUC-LOCK-TIMEOUT', 'lock_timeout'));
    }
    return;
  }

  if (w0 === 'ALTER' && isW(tk[1], 'TABLE')) return pgAlterTable(tk, it, ctx);
  if (w0 === 'CREATE' && (isW(tk[1], 'INDEX') || (isW(tk[1], 'UNIQUE') && isW(tk[2], 'INDEX')))) return pgCreateIndex(tk, it, ctx);
  if (w0 === 'DROP' && isW(tk[1], 'INDEX')) return pgDropIndex(tk, it, ctx);
  if (w0 === 'REINDEX') return pgReindex(tk, it, ctx);
  if (w0 === 'CREATE' && (idx(tk, 'TABLE') > 0 && idx(tk, 'TABLE') <= 4) && !has(tk, 'TRIGGER')) return pgCreateTable(tk, it, ctx);

  addDoc(it, docLock);
  if (w0 === 'DROP' && isW(tk[1], 'TABLE')) {
    const n = S.readName(tk, isW(tk[2], 'IF') ? 4 : 2, 'pg');
    it.head = 'DROP TABLE ' + n.full; addTable(it, n.name, '対象');
    return act(it, {verdict: V.ALL, time: 'instant', lock: 'ACCESS EXCLUSIVE', reason: '表を消すので ACCESS EXCLUSIVE ロックを取ります。消すこと自体は一瞬ですが、ロックを取れるまで待ち、その間は後から来た読み書きも止まります。'});
  }
  if (w0 === 'TRUNCATE') {
    let k = 1; if (isW(tk[k], 'TABLE')) k++; if (isW(tk[k], 'ONLY')) k++;
    const n = S.readName(tk, k, 'pg');
    it.head = 'TRUNCATE ' + n.full; addTable(it, n.name, '対象');
    addDoc(it, pgDoc(v, 'sql-truncate.html', 'TRUNCATE'));
    return act(it, {verdict: V.ALL, time: 'instant', lock: 'ACCESS EXCLUSIVE', reason: 'TRUNCATE は ACCESS EXCLUSIVE ロックを取ります。中身を消すのは一瞬ですが、ロックを取れるまで待ちます。'});
  }
  if (w0 === 'VACUUM' || w0 === 'CLUSTER' || w0 === 'REPACK') {
    const full = w0 === 'CLUSTER' || (w0 === 'VACUUM' && (has(tk, 'FULL') || anyParenWord(tk, 'FULL'))) || (w0 === 'REPACK');
    const conc = w0 === 'REPACK' && (has(tk, 'CONCURRENTLY') || anyParenWord(tk, 'CONCURRENTLY'));
    const n = lastName(tk);
    it.head = headOf(tk, 6);
    if (n) addTable(it, n, '対象');
    addDoc(it, pgDoc(v, w0 === 'CLUSTER' ? 'sql-cluster.html' : 'sql-vacuum.html', w0 === 'CLUSTER' ? 'CLUSTER' : 'VACUUM'));
    if (w0 === 'REPACK' && v < 19) it.errors.push('REPACK は PostgreSQL 19 からの命令です。選んだ版では使えません。');
    if (conc) return act(it, {verdict: V.NONE, time: 'rewrite', lock: 'SHARE UPDATE EXCLUSIVE', reason: 'REPACK CONCURRENTLY は表を作り直しますが、ACCESS EXCLUSIVE ロックを取るのは表と索引のファイルを入れ替える間だけです（Explicit Locking）。', waitsBrief: true});
    if (full) {
      act(it, {verdict: V.ALL, time: 'rewrite', lock: 'ACCESS EXCLUSIVE', reason: (w0 === 'VACUUM' ? 'VACUUM FULL' : w0) + ' は表を丸ごと作り直し、その間ずっと ACCESS EXCLUSIVE ロックを持ちます。読み取りも止まります。'});
      addFix(it, v >= 19 ? 'REPACK CONCURRENTLY で作り直す' : '表を止めずに作り直す方法を使う',
        v >= 19 ? 'REPACK (CONCURRENTLY) ' + q(n || 'テーブル名', 'pg') + ';' : '-- 表を止めずに作り直す拡張機能（pg_repack など）を使うか、\n-- 普段の VACUUM で十分かをまず確かめる\nVACUUM (VERBOSE, ANALYZE) ' + q(n || 'テーブル名', 'pg') + ';',
        v >= 19 ? 'ACCESS EXCLUSIVE ロックはファイルの入れ替えの間だけになります。' : 'ふくらんだ表を縮めたいだけなら、止めない方法を先に検討します。普段の VACUUM は表を止めません。');
      return;
    }
    return act(it, {verdict: V.NONE, time: 'scan', lock: 'SHARE UPDATE EXCLUSIVE', reason: 'VACUUM（FULL なし）・ANALYZE は SHARE UPDATE EXCLUSIVE ロックで、普段の読み書きと並んで動きます。'});
  }
  if (w0 === 'ANALYZE') {
    const n = lastName(tk); if (n) addTable(it, n, '対象');
    it.head = text(tk);
    return act(it, {verdict: V.NONE, time: 'scan', lock: 'SHARE UPDATE EXCLUSIVE', reason: 'ANALYZE は SHARE UPDATE EXCLUSIVE ロックで、読み書きを止めません。'});
  }
  if (w0 === 'REFRESH') {
    const conc = has(tk, 'CONCURRENTLY');
    const k = idx(tk, 'VIEW');
    const n = S.readName(tk, conc ? k + 2 : k + 1, 'pg');
    it.head = 'REFRESH MATERIALIZED VIEW ' + (conc ? 'CONCURRENTLY ' : '') + n.full; addTable(it, n.name, '対象');
    addDoc(it, pgDoc(v, 'sql-refreshmaterializedview.html', 'REFRESH MATERIALIZED VIEW'));
    if (conc) return act(it, {verdict: V.NONE, time: 'rewrite', lock: 'EXCLUSIVE', reason: 'CONCURRENTLY を付けると EXCLUSIVE ロックになり、作り直している間もマテリアライズドビューを読めます（書き込みはもともとできません）。'});
    act(it, {verdict: V.ALL, time: 'rewrite', lock: 'ACCESS EXCLUSIVE', reason: 'CONCURRENTLY なしの REFRESH は ACCESS EXCLUSIVE ロックを取り、作り直している間はマテリアライズドビューを読めません。'});
    addFix(it, 'CONCURRENTLY を付ける', 'REFRESH MATERIALIZED VIEW CONCURRENTLY ' + q(n.name, 'pg') + ';', '一意の索引がマテリアライズドビューにあることが条件です。作り直している間も読めます。');
    return;
  }
  if (w0 === 'LOCK') {
    let k = 1; if (isW(tk[k], 'TABLE')) k++; if (isW(tk[k], 'ONLY')) k++;
    const n = S.readName(tk, k, 'pg');
    const kin = idx(tk, 'IN'), km = idx(tk, 'MODE');
    let mode = 'ACCESS EXCLUSIVE';
    if (kin > 0 && km > kin) mode = tk.slice(kin + 1, km).map(t => t.u).join(' ');
    if (lockRank(mode) < 0) mode = 'ACCESS EXCLUSIVE';
    it.head = 'LOCK ' + n.full; addTable(it, n.name, '対象');
    addDoc(it, pgDoc(v, 'sql-lock.html', 'LOCK'));
    return act(it, {verdict: pgVerdict(mode), time: 'instant', lock: mode, reason: mode + ' ロックを明示して取ります。COMMIT するまで持ち続けます。'});
  }
  if (w0 === 'CREATE' && (has(tk, 'TRIGGER'))) {
    const k = idx(tk, 'ON'); const n = S.readName(tk, k + 1, 'pg');
    it.head = 'CREATE TRIGGER … ON ' + n.full; addTable(it, n.name, '対象');
    addDoc(it, pgDoc(v, 'sql-createtrigger.html', 'CREATE TRIGGER'));
    return act(it, {verdict: V.WRITE, time: 'instant', lock: 'SHARE ROW EXCLUSIVE', reason: 'CREATE TRIGGER は SHARE ROW EXCLUSIVE ロックを取ります。一瞬ですが、取れるまでの間は書き込みが止まります。'});
  }
  if (w0 === 'DROP' && isW(tk[1], 'TRIGGER')) {
    const k = idx(tk, 'ON'); const n = S.readName(tk, k + 1, 'pg');
    it.head = 'DROP TRIGGER … ON ' + n.full; addTable(it, n.name, '対象');
    return act(it, {verdict: V.ALL, time: 'instant', lock: 'ACCESS EXCLUSIVE', reason: 'DROP TRIGGER は表に ACCESS EXCLUSIVE ロックを取ります。一瞬ですが、取れるまで待ちます。'});
  }
  if (w0 === 'UPDATE' || w0 === 'DELETE' || w0 === 'INSERT' || w0 === 'MERGE') return pgDml(tk, it, ctx);
  if (w0 === 'SELECT' || w0 === 'WITH' || w0 === 'COPY' || w0 === 'EXPLAIN' || w0 === 'SHOW') {
    it.kind = 'dml'; it.head = headOf(tk, 5);
    return act(it, {verdict: V.NONE, time: 'instant', lock: 'ACCESS SHARE', reason: '読み取り（またはデータの出し入れ）で、表の構造は変えません。'});
  }
  if ((w0 === 'CREATE' || w0 === 'DROP' || w0 === 'ALTER' || w0 === 'COMMENT' || w0 === 'GRANT' || w0 === 'REVOKE') &&
      tk[1] && !isW(tk[1], 'TABLE', 'INDEX', 'MATERIALIZED')) {
    it.head = headOf(tk, 4);
    if (w0 === 'ALTER' && isW(tk[1], 'TYPE') && has(tk, 'ADD') && has(tk, 'VALUE')) {
      return act(it, {verdict: V.NONE, time: 'instant', reason: '列挙型に値を足すだけで、表のロックは取りません。'});
    }
    return act(it, {verdict: V.NONE, time: 'instant', reason: '表ではないもの（ビュー・関数・型・シーケンスなど）の変更です。表の読み書きは止めませんが、そのものを使う問い合わせは一瞬待つことがあります。'});
  }
  it.head = headOf(tk, 4);
  act(it, {verdict: V.UNK, time: 'unknown', reason: 'このツールが知らない文です。ロックの強さは公式文書で確かめてください。'});
}

function anyParenWord(tk, word) {
  if (!isP(tk[1], '(')) return false;
  for (let k = 2; k < tk.length && !isP(tk[k], ')'); k++) if (isW(tk[k], word)) return true;
  return false;
}
function lastName(tk) {
  for (let k = tk.length - 1; k > 0; k--) {
    if (isP(tk[k], ')')) return '';
    if (tk[k].t === 'w' || tk[k].t === 'id') {
      if (tk[k].t === 'w' && ['VACUUM', 'FULL', 'ANALYZE', 'VERBOSE', 'FREEZE', 'CLUSTER', 'REPACK', 'CONCURRENTLY', 'TABLE'].includes(tk[k].u)) return '';
      return tk[k].t === 'id' ? tk[k].u : tk[k].v.toLowerCase();
    }
  }
  return '';
}

function pgDuration(s) {
  const m = /^\s*([0-9.]+)\s*(ms|s|min|h|d)?\s*$/i.exec(String(s));
  if (!m) return null;
  const n = Number(m[1]);
  const unit = (m[2] || 'ms').toLowerCase();
  return n * ({ms: 0.001, s: 1, min: 60, h: 3600, d: 86400}[unit]);
}

function pgAlterTable(tk, it, ctx) {
  const v = ctx.version;
  let k = 2;
  if (isW(tk[k], 'IF') && isW(tk[k + 1], 'EXISTS')) k += 2;
  if (isW(tk[k], 'ONLY')) k++;
  const n = S.readName(tk, k, 'pg');
  k = n.next;
  if (isP(tk[k], '*')) k++;
  const table = n.name;
  it.table = table;
  it.head = 'ALTER TABLE ' + n.full;
  addTable(it, table, '対象');
  addDoc(it, pgDoc(v, 'sql-altertable.html', 'ALTER TABLE'));
  addDoc(it, pgDoc(v, 'explicit-locking.html', 'Explicit Locking（表のロックの強さ）'));
  const parts = S.splitTop(tk.slice(k));
  if (!parts.length) return act(it, {verdict: V.UNK, time: 'unknown', reason: 'ALTER TABLE の中身が読み取れませんでした。'});
  for (const p of parts) pgAlterAction(p, it, ctx, table);
}

function pgAlterAction(p, it, ctx, table) {
  const v = ctx.version;
  const AE = 'ACCESS EXCLUSIVE';
  const u0 = p[0] ? p[0].u : '';
  const cols = ctx.schema[table] || {};
  // ADD …
  if (u0 === 'ADD') {
    let k = 1;
    if (isW(p[k], 'CONSTRAINT')) { k += 2; }
    if (isW(p[k], 'PRIMARY', 'UNIQUE', 'CHECK', 'FOREIGN', 'EXCLUDE', 'NOT') && !(isW(p[k], 'NOT') && !isW(p[k + 1], 'NULL'))) return pgAddConstraint(p, k, it, ctx, table);
    if (isW(p[k], 'COLUMN')) k++;
    if (isW(p[k], 'IF') && isW(p[k + 1], 'NOT')) k += 3;
    return pgAddColumn(p, k, it, ctx, table);
  }
  if (u0 === 'DROP') {
    if (isW(p[1], 'CONSTRAINT')) {
      return act(it, {verdict: V.ALL, time: 'instant', lock: AE, reason: '制約を外す（DROP CONSTRAINT）は ACCESS EXCLUSIVE ロックを取りますが、中身は読みません。一瞬で終わります。'});
    }
    let k = 1; if (isW(p[k], 'COLUMN')) k++; if (isW(p[k], 'IF')) k += 2;
    const c = S.readName(p, k, 'pg').name;
    act(it, {verdict: V.ALL, time: 'instant', lock: AE, reason: '列「' + c + '」を消します。ACCESS EXCLUSIVE ロックを取りますが、表は書き直さず一瞬で終わります（場所は後の書き込みや VACUUM で空きます）。'});
    it.notes.push('列を消す前に、アプリがその列を読み書きしないように先にリリースしておきます。古いアプリが動いている間に消すとエラーになります。');
    return;
  }
  if (u0 === 'ALTER') {
    let k = 1; if (isW(p[k], 'COLUMN')) k++;
    const cn = S.readName(p, k, 'pg');
    const c = cn.name; k = cn.next;
    const r = p.slice(k);
    if ((isW(r[0], 'TYPE')) || (isW(r[0], 'SET') && isW(r[1], 'DATA') && isW(r[2], 'TYPE'))) return pgAlterType(r, isW(r[0], 'TYPE') ? 1 : 3, it, ctx, table, c);
    if (isW(r[0], 'SET') && isW(r[1], 'NOT') && isW(r[2], 'NULL')) return pgSetNotNull(it, ctx, table, c);
    if (isW(r[0], 'DROP') && isW(r[1], 'NOT')) return act(it, {verdict: V.ALL, time: 'instant', lock: AE, reason: '「' + c + '」の NOT NULL を外すのは一瞬ですが、ACCESS EXCLUSIVE ロックを取ります。'});
    if (isW(r[0], 'SET', 'DROP') && isW(r[1], 'DEFAULT')) return act(it, {verdict: V.ALL, time: 'instant', lock: AE, reason: '「' + c + '」の既定値の変更は、すでにある行を書き換えないので一瞬です（ACCESS EXCLUSIVE ロック）。'});
    if (isW(r[0], 'SET') && isW(r[1], 'STATISTICS')) return act(it, {verdict: V.NONE, time: 'instant', lock: 'SHARE UPDATE EXCLUSIVE', reason: 'SET STATISTICS は SHARE UPDATE EXCLUSIVE ロックで、読み書きを止めません。'});
    if (isW(r[0], 'SET') && isW(r[1], 'STORAGE', 'COMPRESSION')) return act(it, {verdict: V.ALL, time: 'instant', lock: AE, reason: '保存のしかたの設定は、すでにある行を書き換えません（ACCESS EXCLUSIVE ロック）。'});
    if (isW(r[0], 'ADD') && isW(r[1], 'GENERATED')) return act(it, {verdict: V.ALL, time: 'instant', lock: AE, reason: 'すでにある列を識別列（IDENTITY）にするのは一瞬ですが、ACCESS EXCLUSIVE ロックを取ります。'});
    if (isW(r[0], 'SET') && isW(r[1], 'EXPRESSION')) return act(it, {verdict: V.ALL, time: 'rewrite', lock: AE, reason: '生成列の式を変えると、表を書き直します（ACCESS EXCLUSIVE ロック）。'});
    return act(it, {verdict: V.ALL, time: 'unknown', lock: AE, reason: '列の変更（' + text(r.slice(0, 3)) + '）。特に書かれていない ALTER TABLE は ACCESS EXCLUSIVE ロックを取ります。時間は資料で確かめてください。'});
  }
  if (u0 === 'RENAME') {
    act(it, {verdict: V.ALL, time: 'instant', lock: AE, reason: '名前の変更は一瞬ですが、ACCESS EXCLUSIVE ロックを取ります。'});
    it.notes.push('名前を変えると、古い名前を使うアプリはその瞬間からエラーになります。新旧どちらの名前でも動くようにしてから変えるか、ビューで古い名前を残します。');
    return;
  }
  if (u0 === 'VALIDATE') {
    return act(it, {verdict: V.NONE, time: 'scan', lock: 'SHARE UPDATE EXCLUSIVE', reason: 'VALIDATE CONSTRAINT は全件を読みますが、SHARE UPDATE EXCLUSIVE ロックなので読み書きを止めません（外部キーなら参照先に ROW SHARE ロック）。'});
  }
  if (u0 === 'ENABLE' || u0 === 'DISABLE') {
    if (has(p, 'TRIGGER')) return act(it, {verdict: V.WRITE, time: 'instant', lock: 'SHARE ROW EXCLUSIVE', reason: 'トリガーの有効・無効の切り替えは SHARE ROW EXCLUSIVE ロックです。一瞬ですが、取れるまで書き込みが止まります。'});
    return act(it, {verdict: V.ALL, time: 'instant', lock: AE, reason: text(p.slice(0, 4)) + ' は ACCESS EXCLUSIVE ロックを取ります（一瞬）。'});
  }
  if (u0 === 'ATTACH') {
    const pn = S.readName(p, 2, 'pg').name;
    addTable(it, pn, 'パーティション');
    if (v >= 12) return act(it, {verdict: V.NONE, time: 'scan', lock: 'SHARE UPDATE EXCLUSIVE', reason: '親の表は SHARE UPDATE EXCLUSIVE ロックで止めません。ただし付けるパーティション「' + pn + '」（と既定のパーティション）には ACCESS EXCLUSIVE ロックを取り、範囲に合うかを全件読んで確かめます（同じ条件の CHECK 制約が先にあれば読まずに済みます）。'});
    return act(it, {verdict: V.ALL, time: 'scan', lock: AE, reason: 'PostgreSQL 11 までは、パーティションを付けると親の表にも ACCESS EXCLUSIVE ロックを取ります。'});
  }
  if (u0 === 'DETACH') {
    const pn = S.readName(p, 2, 'pg').name;
    addTable(it, pn, 'パーティション');
    if (has(p, 'CONCURRENTLY')) {
      if (v < 14) it.errors.push('DETACH PARTITION … CONCURRENTLY は PostgreSQL 14 からです。選んだ版では使えません。');
      it.concurrent = true; it.noTx = 'DETACH PARTITION … CONCURRENTLY';
      return act(it, {verdict: V.NONE, time: 'instant', lock: 'SHARE UPDATE EXCLUSIVE', reason: 'CONCURRENTLY を付けると、親とパーティションには SHARE UPDATE EXCLUSIVE ロックで進め、終わりにパーティションだけ ACCESS EXCLUSIVE ロックを取ります。'});
    }
    act(it, {verdict: V.ALL, time: 'instant', lock: AE, reason: 'パーティションを外すと、親の表とパーティションに ACCESS EXCLUSIVE ロックを取ります。'});
    if (v >= 14) addFix(it, 'CONCURRENTLY を付ける', 'ALTER TABLE ' + q(table, 'pg') + ' DETACH PARTITION ' + q(pn, 'pg') + ' CONCURRENTLY;', 'トランザクションの外で実行します。既定のパーティションがある表では使えません。');
    return;
  }
  if (u0 === 'SET') {
    if (isW(p[1], 'TABLESPACE')) return act(it, {verdict: V.ALL, time: 'rewrite', lock: AE, reason: '表領域を移すと、表を丸ごと書き直します（ACCESS EXCLUSIVE ロック）。'});
    if (isW(p[1], 'LOGGED', 'UNLOGGED')) return act(it, {verdict: V.ALL, time: 'rewrite', lock: AE, reason: 'LOGGED と UNLOGGED の切り替えは、表を丸ごと書き直します（ACCESS EXCLUSIVE ロック）。'});
    if (isW(p[1], 'ACCESS')) return act(it, {verdict: V.ALL, time: 'rewrite', lock: AE, reason: 'アクセスメソッドの変更は、表を丸ごと書き直します（ACCESS EXCLUSIVE ロック）。'});
    if (isP(p[1], '(')) {
      const params = p.filter(t => t.t === 'w').map(t => t.u);
      const light = params.every(x => /^(SET|FILLFACTOR|PARALLEL_WORKERS|TOAST|AUTOVACUUM_.*|TOAST_TUPLE_TARGET|LOG_AUTOVACUUM_MIN_DURATION|VACUUM_.*|USER_CATALOG_TABLE)$/.test(x) || x.startsWith('AUTOVACUUM') || x.startsWith('TOAST'));
      if (light) return act(it, {verdict: V.NONE, time: 'instant', lock: 'SHARE UPDATE EXCLUSIVE', reason: 'fillfactor・autovacuum・TOAST の設定と parallel_workers は SHARE UPDATE EXCLUSIVE ロックで、読み書きを止めません。'});
    }
    return act(it, {verdict: V.ALL, time: 'instant', lock: AE, reason: text(p.slice(0, 3)) + ' は ACCESS EXCLUSIVE ロックを取ります（中身は書き直しません）。'});
  }
  if (u0 === 'OWNER' || u0 === 'INHERIT' || u0 === 'NO' || u0 === 'REPLICA' || u0 === 'CLUSTER' || u0 === 'OF' || u0 === 'NOT' || u0 === 'RESET' || u0 === 'FORCE') {
    return act(it, {verdict: V.ALL, time: 'instant', lock: AE, reason: text(p.slice(0, 3)) + ' は中身を書き直しませんが、ACCESS EXCLUSIVE ロックを取ります。'});
  }
  act(it, {verdict: V.ALL, time: 'unknown', lock: AE, reason: '「' + text(p.slice(0, 3)) + '」は、資料に特に書かれていない限り ACCESS EXCLUSIVE ロックを取ります。時間は資料で確かめてください。'});
}

function splitColumnDef(p, k) {
  // 列の名前・型・残り（制約）に分ける
  const cn = S.readName(p, k, 'pg');
  const ty = readType(p, cn.next);
  return {name: cn.name, type: parseType(ty.tokens), typeTokens: ty.tokens, rest: p.slice(ty.next)};
}

/* DEFAULT の式（次の制約の語まで） */
function defaultExpr(rest) {
  const k = idx(rest, 'DEFAULT');
  if (k < 0) return null;
  const out = [];
  let d = 0;
  for (let j = k + 1; j < rest.length; j++) {
    const t = rest[j];
    if (isP(t, '(')) d++;
    if (isP(t, ')')) d--;
    if (d === 0 && t.t === 'w' && ['NOT', 'NULL', 'CONSTRAINT', 'PRIMARY', 'UNIQUE', 'CHECK', 'REFERENCES', 'GENERATED', 'COLLATE', 'COMMENT', 'ON', 'AFTER', 'FIRST', 'AUTO_INCREMENT'].includes(t.u) && out.length) break;
    out.push(t);
  }
  return out;
}

function volatility(expr) {
  if (!expr || !expr.length) return 'none';
  if (expr.length === 1 && isW(expr[0], 'NULL')) return 'none';
  let unknownFn = false;
  for (let j = 0; j < expr.length; j++) {
    const t = expr[j];
    if (t.t === 'w' && VOLATILE.includes(t.u)) return 'volatile';
    if (t.t === 'w' && isP(expr[j + 1], '(') && !NON_VOLATILE_FN.includes(t.u)) unknownFn = true;
  }
  return unknownFn ? 'maybe' : 'stable';
}

function pgAddColumn(p, k, it, ctx, table) {
  const v = ctx.version;
  const AE = 'ACCESS EXCLUSIVE';
  const d = splitColumnDef(p, k);
  const c = d.name;
  const rest = d.rest;
  const expr = defaultExpr(rest);
  const vol = volatility(expr);
  const hasDefault = expr && !(expr.length === 1 && isW(expr[0], 'NULL'));
  const notNull = hasSeq(rest, 'NOT', 'NULL') >= 0;
  const gen = idx(rest, 'GENERATED');
  const identity = gen >= 0 && hasSeq(rest, 'AS', 'IDENTITY') >= 0;
  const stored = has(rest, 'STORED');
  const serial = SERIAL.includes(d.type.base);
  const ctype = text(d.typeTokens);
  (ctx.schema[table] = ctx.schema[table] || {})[c] = d.type;

  let time = 'instant';
  let reason = '列「' + c + '」を足します。ACCESS EXCLUSIVE ロックを取りますが、すでにある行は書き直しません。';
  let fixKind = '';
  if (serial || identity) {
    time = 'rewrite'; fixKind = 'serial';
    reason = '列「' + c + '」を ' + (serial ? d.type.base.toLowerCase() + '（番号を順に振る列）' : '識別列（IDENTITY）') + 'で足すと、すでにある全行に番号を入れるため、表と索引を丸ごと書き直します。その間ずっと ACCESS EXCLUSIVE ロックです。';
  } else if (gen >= 0 && (stored || v < 18)) {
    time = 'rewrite';
    reason = '保存する生成列（STORED）を足すと、全行の値を計算して表を書き直します（ACCESS EXCLUSIVE ロック）。';
    if (!stored) it.errors.push('PostgreSQL 17 までは生成列に STORED が必要です。');
  } else if (gen >= 0) {
    reason = 'PostgreSQL 18 から、生成列は読むときに計算する仮想の列が既定です。足しても表は書き直しません（ACCESS EXCLUSIVE ロック）。';
  } else if (hasDefault && vol === 'volatile') {
    time = 'rewrite'; fixKind = 'volatile';
    reason = '列「' + c + '」の既定値が呼ぶたびに変わる関数（' + text(expr) + '）なので、全行に別々の値を入れるため表と索引を丸ごと書き直します。その間ずっと ACCESS EXCLUSIVE ロックです。';
  } else if (hasDefault && v < 11) {
    time = 'rewrite'; fixKind = 'volatile';
    reason = 'PostgreSQL 10 までは、既定値つきで列を足すと全行に値を書き込むため表を丸ごと書き直します（11 からは、呼ぶたびに変わらない既定値なら書き直しません）。';
  } else if (hasDefault && vol === 'maybe') {
    it.maybeFast = false;
    reason = '列「' + c + '」を既定値（' + text(expr) + '）つきで足します。式の関数が VOLATILE（呼ぶたびに変わる）なら表を丸ごと書き直し、そうでなければ一瞬です。関数の性質を確かめてください。';
    it.notes.push('既定値の式の関数が VOLATILE かは、関数の定義（CREATE FUNCTION の VOLATILE・STABLE・IMMUTABLE）で分かります。書かれていなければ VOLATILE です。');
  } else if (hasDefault) {
    reason = '列「' + c + '」を既定値（' + text(expr) + '）つきで足します。既定値は呼ぶたびに変わらない式なので、表は書き直さず一瞬で終わります（PostgreSQL 11 から）。ACCESS EXCLUSIVE ロックは取ります。';
  }
  if (d.type.base === 'TIMESTAMPTZ' || d.type.base === 'TIMESTAMP') { /* 型による違いはない */ }
  act(it, {verdict: V.ALL, time, lock: AE, reason});
  if (notNull && !hasDefault && !serial && !identity && gen < 0) {
    it.errors.push('NOT NULL の列を既定値なしで足すと、行が 1 件でもある表ではエラーになります。');
  }
  if (has(rest, 'PRIMARY') || has(rest, 'UNIQUE')) {
    act(it, {verdict: V.ALL, time: 'build', lock: AE, reason: '同じ文で一意の索引（' + (has(rest, 'PRIMARY') ? 'PRIMARY KEY' : 'UNIQUE') + '）を作るので、索引ができるまで ACCESS EXCLUSIVE ロックが続きます。'});
    addFix(it, '索引を別に CONCURRENTLY で作る',
      'ALTER TABLE ' + q(table, 'pg') + ' ADD COLUMN ' + q(c, 'pg') + ' ' + ctype + ';\n-- 値を入れ終えてから（トランザクションの外で）\nCREATE UNIQUE INDEX CONCURRENTLY ' + q(table + '_' + c + '_key', 'pg') + ' ON ' + q(table, 'pg') + ' (' + q(c, 'pg') + ');\nALTER TABLE ' + q(table, 'pg') + ' ADD CONSTRAINT ' + q(table + '_' + c + '_key', 'pg') + ' UNIQUE USING INDEX ' + q(table + '_' + c + '_key', 'pg') + ';',
      '列を足す文と索引を作る文を分けると、ACCESS EXCLUSIVE ロックは一瞬で済み、索引は読み書きを止めずに作れます。');
  }
  if (has(rest, 'REFERENCES')) {
    const rk = idx(rest, 'REFERENCES');
    const rn = S.readName(rest, rk + 1, 'pg').name;
    addTable(it, rn, '参照先');
    act(it, {verdict: V.ALL, time: hasDefault ? 'fk' : 'instant', lock: AE, reason: '外部キーも同時に付けるので、参照先の表「' + rn + '」にも SHARE ROW EXCLUSIVE ロックを取り、参照先への書き込みも止まります。'});
  }
  if (has(rest, 'CHECK')) act(it, {verdict: V.ALL, time: hasDefault ? 'scan' : 'instant', lock: AE, reason: 'CHECK 制約も同時に付けるので、既定値が入る全行を確かめます。'});
  if (fixKind) {
    const type = serial ? ({SERIAL: 'integer', SERIAL4: 'integer', BIGSERIAL: 'bigint', SERIAL8: 'bigint', SMALLSERIAL: 'smallint', SERIAL2: 'smallint'}[d.type.base] || 'bigint') : ctype;
    const tq = q(table, 'pg'), cq = q(c, 'pg');
    const def = fixKind === 'volatile' ? text(expr) : 'nextval(\'' + table + '_' + c + '_seq\')';
    addFix(it, '列を足す・既定値を付ける・値を入れるを分ける',
      (fixKind === 'serial' ? 'CREATE SEQUENCE ' + q(table + '_' + c + '_seq', 'pg') + ';\n' : '') +
      'ALTER TABLE ' + tq + ' ADD COLUMN ' + cq + ' ' + type + ';\n' +
      'ALTER TABLE ' + tq + ' ALTER COLUMN ' + cq + ' SET DEFAULT ' + def + ';  -- これから入る行だけに効く\n' +
      '-- すでにある行は、少しずつ（例: 1 万行ずつ）値を入れる\n' +
      'UPDATE ' + tq + ' SET ' + cq + ' = ' + def + '\n WHERE ' + cq + ' IS NULL AND id BETWEEN 1 AND 10000;  -- id の範囲をずらしながら繰り返す',
      '最初の 2 文はどちらも一瞬で終わります。既定値を後から付けると、すでにある行は書き換えられません。値は小分けの UPDATE で入れ、1 回のロックを短くします（id は主キーの列に読み替えてください）。');
  }
}

function pgAddConstraint(p, k, it, ctx, table) {
  const v = ctx.version;
  const AE = 'ACCESS EXCLUSIVE';
  const nameK = isW(p[1], 'CONSTRAINT') ? 2 : -1;
  const cname = nameK > 0 ? S.readName(p, nameK, 'pg').name : '';
  const notValid = hasSeq(p, 'NOT', 'VALID') >= 0;
  const kind = p[k].u;
  const tq = q(table, 'pg');
  if (kind === 'FOREIGN') {
    const rk = idx(p, 'REFERENCES');
    const rn = S.readName(p, rk + 1, 'pg').name;
    addTable(it, rn, '参照先');
    if (notValid) return act(it, {verdict: V.WRITE, time: 'instant', lock: 'SHARE ROW EXCLUSIVE', reason: '外部キーを NOT VALID で付けると、すでにある行は確かめないので一瞬です。ただし「' + table + '」と参照先「' + rn + '」の両方に SHARE ROW EXCLUSIVE ロックを取るので、取れるまでの間は両方の書き込みが止まります。'});
    act(it, {verdict: V.WRITE, time: 'fk', lock: 'SHARE ROW EXCLUSIVE', reason: '外部キーを付けると、「' + table + '」と参照先「' + rn + '」の両方に SHARE ROW EXCLUSIVE ロックを取り、全行が参照先にあるかを確かめ終えるまで両方の書き込みが止まります（読み取りは止めません）。'});
    const nm = cname || table + '_' + rn + '_fkey';
    const def = text(p.slice(k)).replace(/\s+NOT\s+VALID\b/i, '');
    addFix(it, 'NOT VALID で付けてから VALIDATE する',
      'ALTER TABLE ' + tq + ' ADD CONSTRAINT ' + q(nm, 'pg') + ' ' + def + ' NOT VALID;\nALTER TABLE ' + tq + ' VALIDATE CONSTRAINT ' + q(nm, 'pg') + ';',
      '1 文目は一瞬で終わり、これから入る行には制約が効きます。2 文目はすでにある行を確かめますが、SHARE UPDATE EXCLUSIVE ロック（参照先は ROW SHARE）なので読み書きを止めません。2 つは別のトランザクションで実行します。');
    it.notes.push('外部キーの列に索引がないと、参照先の行を消したり更新したりするたびに全件を読みます。必要なら CREATE INDEX CONCURRENTLY で先に作ります。');
    return;
  }
  if (kind === 'CHECK') {
    if (notValid) return act(it, {verdict: V.ALL, time: 'instant', lock: AE, reason: 'CHECK 制約を NOT VALID で付けると、すでにある行は確かめないので一瞬です（ACCESS EXCLUSIVE ロック）。'});
    act(it, {verdict: V.ALL, time: 'scan', lock: AE, reason: 'CHECK 制約を付けると、全行が条件に合うかを確かめ終えるまで ACCESS EXCLUSIVE ロックが続き、読み取りも止まります。'});
    const nm = cname || table + '_check';
    addFix(it, 'NOT VALID で付けてから VALIDATE する',
      'ALTER TABLE ' + tq + ' ADD CONSTRAINT ' + q(nm, 'pg') + ' ' + text(p.slice(k)) + ' NOT VALID;\nALTER TABLE ' + tq + ' VALIDATE CONSTRAINT ' + q(nm, 'pg') + ';',
      '1 文目は一瞬です。2 文目は全件を読みますが SHARE UPDATE EXCLUSIVE ロックなので読み書きを止めません。');
    const cm = /\(\s*"?([A-Za-z_][A-Za-z0-9_]*)"?\s+IS\s+NOT\s+NULL\s*\)/i.exec(text(p.slice(k)));
    if (cm) (ctx.notNullChecks[table] = ctx.notNullChecks[table] || {})[cm[1].toLowerCase()] = notValid ? 'notvalid' : 'valid';
    return;
  }
  if (kind === 'NOT') {
    // PostgreSQL 18 から: ADD CONSTRAINT 名前 NOT NULL 列 [NOT VALID]
    if (v < 18) it.errors.push('NOT NULL を表の制約として足す書き方は PostgreSQL 18 からです。');
    if (notValid) return act(it, {verdict: V.ALL, time: 'instant', lock: AE, reason: 'NOT NULL 制約を NOT VALID で付けると、すでにある行は確かめないので一瞬です（ACCESS EXCLUSIVE ロック）。後から VALIDATE CONSTRAINT で確かめます。'});
    return act(it, {verdict: V.ALL, time: 'scan', lock: AE, reason: 'NOT NULL 制約を付けると、全件を読んで確かめ終えるまで ACCESS EXCLUSIVE ロックが続きます。'});
  }
  if (kind === 'PRIMARY' || kind === 'UNIQUE') {
    const using = hasSeq(p, 'USING', 'INDEX') >= 0;
    if (using) return act(it, {verdict: V.ALL, time: kind === 'PRIMARY' ? 'scan' : 'instant', lock: AE, reason: 'すでにある一意の索引を制約にするだけなので、索引は作りません。' + (kind === 'PRIMARY' ? '主キーの列が NOT NULL でなければ、NOT NULL を確かめるため全件を読みます。' : '一瞬です。') + '（ACCESS EXCLUSIVE ロック）'});
    act(it, {verdict: V.ALL, time: 'build', lock: AE, reason: (kind === 'PRIMARY' ? '主キー' : '一意制約') + 'を付けると、索引を作り終えるまで ACCESS EXCLUSIVE ロックが続き、読み取りも止まります。'});
    const open = p.findIndex((t, j) => j > k && isP(t, '('));
    const close = p.findIndex((t, j) => j > open && isP(t, ')'));
    const colsTxt = open > 0 && close > open ? text(p.slice(open + 1, close)) : '列';
    const nm = cname || table + (kind === 'PRIMARY' ? '_pkey' : '_' + colsTxt.replace(/[^A-Za-z0-9_]+/g, '_') + '_key');
    addFix(it, '索引を CONCURRENTLY で作ってから制約にする',
      '-- トランザクションの外で\nCREATE UNIQUE INDEX CONCURRENTLY ' + q(nm, 'pg') + ' ON ' + tq + ' (' + colsTxt + ');\nALTER TABLE ' + tq + ' ADD CONSTRAINT ' + q(nm, 'pg') + ' ' + (kind === 'PRIMARY' ? 'PRIMARY KEY' : 'UNIQUE') + ' USING INDEX ' + q(nm, 'pg') + ';',
      '索引は読み書きを止めずに作れます。最後の文は索引を制約に付け替えるだけで一瞬です' + (kind === 'PRIMARY' ? '（主キーの列が NOT NULL でないと、NOT NULL を確かめるため全件を読みます）' : '') + '。');
    return;
  }
  act(it, {verdict: V.ALL, time: 'build', lock: AE, reason: '排他制約（EXCLUDE）を付けると、索引を作り終えるまで ACCESS EXCLUSIVE ロックが続きます。'});
}

/* PostgreSQL で書き直さずに済む型の変更（ALTER TABLE の資料「binary coercible」）。元の型が分かるときだけ判定する */
function pgCoercible(from, to) {
  if (!from || !to) return null;
  const textLike = ['VARCHAR', 'TEXT'];
  if (from.base === 'VARCHAR' && to.base === 'VARCHAR') return to.len == null || (from.len != null && to.len >= from.len);
  if (from.base === 'VARCHAR' && to.base === 'TEXT') return true;
  if (from.base === 'TEXT' && to.base === 'VARCHAR') return to.len == null;
  if (from.base === 'NUMERIC' && to.base === 'NUMERIC') return to.len == null || (from.len != null && to.len >= from.len && (to.scale || 0) === (from.scale || 0));
  if (from.base === 'VARBIT' && to.base === 'VARBIT') return to.len == null || (from.len != null && to.len >= from.len);
  if (textLike.includes(from.base) && from.base === to.base) return true;
  if (from.base === to.base && from.len === to.len && from.scale === to.scale) return true;
  return false;
}

function pgAlterType(r, k, it, ctx, table, c) {
  const AE = 'ACCESS EXCLUSIVE';
  const ty = readType(r, k);
  const to = parseType(ty.tokens);
  const using = idx(r, 'USING') >= 0;
  const from = (ctx.schema[table] || {})[c];
  const co = using ? false : pgCoercible(from, to);
  const tq = q(table, 'pg'), cq = q(c, 'pg');
  if (co === true) {
    act(it, {verdict: V.ALL, time: 'instant', lock: AE, reason: '「' + c + '」の型を ' + from.src + ' から ' + to.src + ' に変えます。中身の形が変わらない組み合わせなので表は書き直しませんが、ACCESS EXCLUSIVE ロックを取り、索引を作り直すことがあります。'});
  } else if (co === null && !using && ['VARCHAR', 'TEXT', 'NUMERIC', 'VARBIT'].includes(to.base)) {
    it.maybeFast = true;
    act(it, {verdict: V.ALL, time: 'rewrite', lock: AE, reason: '「' + c + '」の型を ' + to.src + ' に変えます。元が varchar で長さを伸ばす・text にするなど中身の形が変わらない組み合わせなら書き直しませんが、それ以外は表と索引を丸ごと書き直し、その間ずっと ACCESS EXCLUSIVE ロックです（元の型は、CREATE TABLE も一緒に貼ると見分けます）。'});
  } else {
    act(it, {verdict: V.ALL, time: 'rewrite', lock: AE, reason: '「' + c + '」の型を ' + (from ? from.src + ' から ' : '') + to.src + ' に変えると、表と索引を丸ごと書き直します。その間ずっと ACCESS EXCLUSIVE ロックで、読み取りも止まります。'});
  }
  if (co !== true) {
    const nc = c + '_new';
    addFix(it, '新しい列を足して段階的に移す',
      '-- 1. 新しい型の列を足す（一瞬）\nALTER TABLE ' + tq + ' ADD COLUMN ' + q(nc, 'pg') + ' ' + to.src + ';\n' +
      '-- 2. アプリ（またはトリガー）で、両方の列に書くようにする\n' +
      '-- 3. すでにある行を少しずつ写す（範囲をずらしながら繰り返す）\nUPDATE ' + tq + ' SET ' + q(nc, 'pg') + ' = ' + cq + '::' + to.src + '\n WHERE ' + q(nc, 'pg') + ' IS NULL AND id BETWEEN 1 AND 10000;\n' +
      '-- 4. 短いトランザクションで名前を入れ替える\nBEGIN;\nSET LOCAL lock_timeout = \'3s\';\nALTER TABLE ' + tq + ' RENAME COLUMN ' + cq + ' TO ' + q(c + '_old', 'pg') + ';\nALTER TABLE ' + tq + ' RENAME COLUMN ' + q(nc, 'pg') + ' TO ' + cq + ';\nCOMMIT;\n' +
      '-- 5. 古い列を読む処理がなくなってから消す\nALTER TABLE ' + tq + ' DROP COLUMN ' + q(c + '_old', 'pg') + ';',
      'どの段階も ACCESS EXCLUSIVE ロックは一瞬で済みます。索引・制約・既定値・NOT NULL は新しい列に付け直します（索引は CREATE INDEX CONCURRENTLY で）。id は主キーの列に読み替えてください。');
  }
  (ctx.schema[table] = ctx.schema[table] || {})[c] = to;
}

function pgSetNotNull(it, ctx, table, c) {
  const v = ctx.version;
  const AE = 'ACCESS EXCLUSIVE';
  const chk = (ctx.notNullChecks[table] || {})[c];
  const tq = q(table, 'pg'), cq = q(c, 'pg');
  if (v >= 12 && chk === 'valid') {
    return act(it, {verdict: V.ALL, time: 'instant', lock: AE, reason: '「' + c + '」に NOT NULL を付けます。先に確かめ済みの CHECK（' + c + ' IS NOT NULL）制約があるので、全件を読まずに一瞬で終わります（PostgreSQL 12 から）。ACCESS EXCLUSIVE ロックは取ります。'});
  }
  act(it, {verdict: V.ALL, time: 'scan', lock: AE, reason: '「' + c + '」に NOT NULL を付けると、NULL がないかを全件読んで確かめ終えるまで ACCESS EXCLUSIVE ロックが続き、読み取りも止まります。'});
  const nm = table + '_' + c + '_not_null';
  if (v >= 12) {
    addFix(it, 'CHECK 制約で先に確かめてから NOT NULL にする',
      'ALTER TABLE ' + tq + ' ADD CONSTRAINT ' + q(nm, 'pg') + ' CHECK (' + cq + ' IS NOT NULL) NOT VALID;\n' +
      'ALTER TABLE ' + tq + ' VALIDATE CONSTRAINT ' + q(nm, 'pg') + ';\n' +
      'ALTER TABLE ' + tq + ' ALTER COLUMN ' + cq + ' SET NOT NULL;  -- 確かめ済みの CHECK があるので全件を読まない\n' +
      'ALTER TABLE ' + tq + ' DROP CONSTRAINT ' + q(nm, 'pg') + ';',
      '1・3・4 文目は一瞬、2 文目は全件を読みますが読み書きを止めません（PostgreSQL 12 から、確かめ済みの CHECK 制約があれば SET NOT NULL は全件を読みません）。' + (v >= 18 ? '18 からは NOT NULL 制約そのものを NOT VALID で足し、VALIDATE CONSTRAINT で確かめる書き方もあります。' : ''));
  } else {
    addFix(it, 'NOT NULL の代わりに CHECK 制約にする',
      'ALTER TABLE ' + tq + ' ADD CONSTRAINT ' + q(nm, 'pg') + ' CHECK (' + cq + ' IS NOT NULL) NOT VALID;\nALTER TABLE ' + tq + ' VALIDATE CONSTRAINT ' + q(nm, 'pg') + ';',
      'PostgreSQL 11 までは、SET NOT NULL は必ず全件を読みます。CHECK 制約なら、確かめる間も読み書きを止めません。');
  }
}

function pgCreateIndex(tk, it, ctx) {
  const v = ctx.version;
  const unique = isW(tk[1], 'UNIQUE');
  const conc = has(tk, 'CONCURRENTLY');
  const on = idx(tk, 'ON');
  let k = on + 1; if (isW(tk[k], 'ONLY')) k++;
  const n = S.readName(tk, k, 'pg');
  it.table = n.name;
  it.head = 'CREATE ' + (unique ? 'UNIQUE ' : '') + 'INDEX ' + (conc ? 'CONCURRENTLY ' : '') + 'ON ' + n.full;
  addTable(it, n.name, '対象');
  addDoc(it, pgDoc(v, 'sql-createindex.html#SQL-CREATEINDEX-CONCURRENTLY', 'CREATE INDEX（Building Indexes Concurrently）'));
  if (conc) {
    it.concurrent = true; it.noTx = 'CREATE INDEX CONCURRENTLY';
    act(it, {verdict: V.NONE, time: 'build', lock: 'SHARE UPDATE EXCLUSIVE', reason: 'CONCURRENTLY を付けているので SHARE UPDATE EXCLUSIVE ロックで作り、読み書きを止めません。表を 2 回読み、古いトランザクションの終わりも待つので、普通に作るより時間はかかります。'});
    it.notes.push('途中で失敗すると、使えない（INVALID）索引が残ります。DROP INDEX CONCURRENTLY で消してから作り直します。');
    return;
  }
  act(it, {verdict: V.WRITE, time: 'build', lock: 'SHARE', reason: 'CONCURRENTLY なしで索引を作ると SHARE ロックを取り、作り終えるまで書き込み（INSERT・UPDATE・DELETE）が止まります。読み取りは止めません。'});
  const fixed = it.text.replace(/\bINDEX\b/i, 'INDEX CONCURRENTLY');
  addFix(it, 'CONCURRENTLY を付ける', fixed.trim().replace(/;?\s*$/, ';'), '読み書きを止めずに作れます。トランザクションの中（BEGIN … COMMIT）では実行できないので、マイグレーションの道具の「トランザクションで包む」設定を、この文だけ外します。');
}

function pgDropIndex(tk, it, ctx) {
  const v = ctx.version;
  const conc = has(tk, 'CONCURRENTLY');
  let k = 2; if (conc) k++; if (isW(tk[k], 'IF')) k += 2;
  const n = S.readName(tk, k, 'pg');
  it.head = 'DROP INDEX ' + (conc ? 'CONCURRENTLY ' : '') + n.full;
  addTable(it, n.name, 'index');
  addDoc(it, pgDoc(v, 'sql-dropindex.html', 'DROP INDEX'));
  if (conc) {
    it.concurrent = true; it.noTx = 'DROP INDEX CONCURRENTLY';
    return act(it, {verdict: V.NONE, time: 'instant', lock: 'SHARE UPDATE EXCLUSIVE', reason: 'CONCURRENTLY を付けているので、索引を使う問い合わせが終わるのを待ってから消し、読み書きを止めません。'});
  }
  act(it, {verdict: V.ALL, time: 'instant', lock: 'ACCESS EXCLUSIVE', reason: 'CONCURRENTLY なしで索引を消すと、その索引の表に ACCESS EXCLUSIVE ロックを取ります。一瞬ですが、取れるまで待ち、その間は後から来た読み書きも止まります。'});
  addFix(it, 'CONCURRENTLY を付ける', 'DROP INDEX CONCURRENTLY ' + (has(tk, 'IF') ? 'IF EXISTS ' : '') + n.full + ';', '索引 1 つだけ、CASCADE なしで、トランザクションの外で実行します。');
}

function pgReindex(tk, it, ctx) {
  const v = ctx.version;
  let k = 1;
  if (isP(tk[k], '(')) { while (k < tk.length && !isP(tk[k], ')')) k++; k++; }
  const what = tk[k] ? tk[k].u : '';
  k++;
  const conc = isW(tk[k], 'CONCURRENTLY') || anyParenWord(tk, 'CONCURRENTLY');
  if (isW(tk[k], 'CONCURRENTLY')) k++;
  const n = S.readName(tk, k, 'pg');
  it.head = 'REINDEX ' + what + ' ' + (conc ? 'CONCURRENTLY ' : '') + n.full;
  addTable(it, n.name, what === 'INDEX' ? 'index' : '対象');
  addDoc(it, pgDoc(v, 'sql-reindex.html', 'REINDEX'));
  if (conc) {
    if (v < 12) it.errors.push('REINDEX … CONCURRENTLY は PostgreSQL 12 からです。選んだ版では使えません。');
    it.concurrent = true; it.noTx = 'REINDEX CONCURRENTLY';
    return act(it, {verdict: V.NONE, time: 'build', lock: 'SHARE UPDATE EXCLUSIVE', reason: 'CONCURRENTLY を付けているので、新しい索引を作ってから入れ替え、読み書きを止めません。'});
  }
  act(it, {verdict: V.ALL, time: 'build', lock: 'ACCESS EXCLUSIVE', reason: 'REINDEX は表への書き込みを止め、作り直している索引にも ACCESS EXCLUSIVE ロックを取るので、その索引を使う読み取りも止まります。'});
  if (v >= 12) addFix(it, 'CONCURRENTLY を付ける', 'REINDEX ' + what + ' CONCURRENTLY ' + n.full + ';', '読み書きを止めずに作り直せます。トランザクションの外で実行します。');
}

function pgCreateTable(tk, it, ctx) {
  const v = ctx.version;
  const k0 = idx(tk, 'TABLE');
  let k = k0 + 1; if (isW(tk[k], 'IF')) k += 3;
  const n = S.readName(tk, k, 'pg');
  it.head = 'CREATE TABLE ' + n.full;
  addTable(it, n.name, '新しい表');
  addDoc(it, pgDoc(v, 'sql-createtable.html', 'CREATE TABLE'));
  readCreateColumns(tk, n.next, n.name, ctx, 'pg');
  const refs = [];
  for (let j = 0; j < tk.length; j++) if (isW(tk[j], 'REFERENCES')) { const r = S.readName(tk, j + 1, 'pg').name; if (r && !refs.includes(r)) refs.push(r); }
  if (refs.length) {
    for (const r of refs) addTable(it, r, '参照先');
    return act(it, {verdict: V.WRITE, time: 'instant', lock: 'SHARE ROW EXCLUSIVE', reason: '新しい表を作ります。外部キーがあるので、参照先の表（' + refs.join('・') + '）に SHARE ROW EXCLUSIVE ロックを取ります。新しい表は空なので一瞬ですが、取れるまでの間は参照先への書き込みが止まります。'});
  }
  act(it, {verdict: V.NONE, time: 'instant', lock: '', reason: '新しい表を作るだけで、すでにある表には触れません。'});
}

function readCreateColumns(tk, k, table, ctx, dialect) {
  if (!isP(tk[k], '(')) return;
  let d = 0, end = k;
  for (let j = k; j < tk.length; j++) { if (isP(tk[j], '(')) d++; if (isP(tk[j], ')')) { d--; if (d === 0) { end = j; break; } } }
  const body = tk.slice(k + 1, end);
  const sch = ctx.schema[table] = ctx.schema[table] || {};
  for (const part of S.splitTop(body)) {
    if (isW(part[0], 'CONSTRAINT', 'PRIMARY', 'UNIQUE', 'CHECK', 'FOREIGN', 'EXCLUDE', 'KEY', 'INDEX', 'FULLTEXT', 'SPATIAL', 'LIKE')) continue;
    const cn = S.readName(part, 0, dialect);
    const ty = readType(part, cn.next);
    const t = parseType(ty.tokens);
    t.notNull = hasSeq(part, 'NOT', 'NULL') >= 0;
    t.charset = charsetOf(part);
    sch[dialect === 'mysql' ? cn.name.toLowerCase() : cn.name] = t;
  }
}

function pgDml(tk, it, ctx) {
  const v = ctx.version;
  const w0 = tk[0].u;
  it.kind = 'dml';
  let k = 1;
  if (w0 === 'DELETE' || w0 === 'INSERT' || w0 === 'MERGE') k = 2;
  if (isW(tk[k], 'ONLY')) k++;
  const n = S.readName(tk, k, 'pg');
  it.table = n.name;
  it.head = w0 + ' ' + n.full;
  addTable(it, n.name, '対象');
  addDoc(it, pgDoc(v, 'explicit-locking.html', 'Explicit Locking（表のロックの強さ）'));
  if (w0 === 'INSERT') return act(it, {verdict: V.NONE, time: has(tk, 'SELECT') ? 'rows' : 'instant', lock: 'ROW EXCLUSIVE', reason: '行を足すだけで、表の読み書きは止めません（ROW EXCLUSIVE ロック）。'});
  const where = has(tk, 'WHERE');
  if (!where) {
    act(it, {verdict: V.NONE, time: 'rows', lock: 'ROW EXCLUSIVE', reason: '表のロックは ROW EXCLUSIVE で読み書きを止めませんが、WHERE がないので全行を書き換え、COMMIT まで全行に行ロックがかかります。その行を更新しようとする処理は待たされます。'});
    if (w0 === 'UPDATE') {
      addFix(it, '小分けに更新する', 'UPDATE ' + q(n.name, 'pg') + ' SET …\n WHERE id BETWEEN 1 AND 10000;  -- id の範囲をずらしながら、1 回ずつ COMMIT する',
        '1 回の行ロックとトランザクションを短くします。一度に全行を書き換えると、表がふくらみ、レプリカの遅れも大きくなります（id は主キーの列に読み替えてください）。');
    }
    return;
  }
  act(it, {verdict: V.NONE, time: 'rows', lock: 'ROW EXCLUSIVE', reason: '条件に合う行だけを書き換えます。表の読み書きは止めませんが、書き換えた行は COMMIT まで行ロックがかかります。'});
  it.rowsPartial = true;
}

/* ================= MySQL ================= */
/* 動作ごとの性質: instant（INSTANT で済む）・inplace（INPLACE で済む）・rebuild（INPLACE のとき表を作り直す）・dml（同時の書き込みを許す）・build（索引を作る） */
function myOp(o) { return Object.assign({instant: false, inplace: true, rebuild: false, dml: true, build: false, meta: false}, o); }

function judgeMy(tk, it, ctx) {
  const v = ctx.version;
  const w0 = tk[0] ? tk[0].u : '';
  if (isW(tk[0], 'BEGIN', 'START', 'COMMIT', 'ROLLBACK') && tk.length <= 3) {
    it.kind = 'control'; it.head = text(tk).toUpperCase(); it.verdict = V.NONE; it.time = 'instant';
    it.control = isW(tk[0], 'BEGIN', 'START') ? 'begin' : 'end';
    return;
  }
  if (isW(tk[0], 'SAVEPOINT', 'RELEASE')) { it.kind = 'control'; it.control = 'savepoint'; it.head = text(tk); it.verdict = V.NONE; it.time = 'instant'; return; }
  if (w0 === 'SET') {
    it.kind = 'setting'; it.head = text(tk); it.verdict = V.NONE; it.time = 'instant';
    const k = tk.findIndex(t => isW(t, 'LOCK_WAIT_TIMEOUT'));
    if (k >= 0) {
      const val = tk.slice(k + 1).find(t => t.t === 'n');
      const sec = val ? Number(val.u) : null;
      if (sec) { it.timeoutSet = true; it.timeoutValue = sec; if (ctx.firstTimeout == null) ctx.firstTimeout = sec; }
      it.reasons.push(sec ? 'lock_wait_timeout を ' + fmtSec(sec) + 'にしています。メタデータロックを待つ文は、この時間で諦めてエラーになります。' : 'lock_wait_timeout を設定しています。');
      addDoc(it, myDoc(v, 'server-system-variables.html#sysvar_lock_wait_timeout', 'lock_wait_timeout'));
    }
    const f = tk.findIndex(t => isW(t, 'FOREIGN_KEY_CHECKS'));
    if (f >= 0) {
      const val = tk.slice(f + 1).find(t => t.t === 'n' || isW(t, 'ON', 'OFF'));
      ctx.fkChecksOff = !!val && (val.u === '0' || val.u === 'OFF');
      it.reasons.push(ctx.fkChecksOff ? 'foreign_key_checks を切っています。この間に付ける外部キーは INPLACE で作れますが、すでにある行は確かめません。' : 'foreign_key_checks を入れています。');
    }
    return;
  }
  if (w0 === 'ALTER' && idx(tk, 'TABLE') > 0 && idx(tk, 'TABLE') <= 3) return myAlterTable(tk, it, ctx);
  if (w0 === 'CREATE' && has(tk, 'INDEX') && idx(tk, 'INDEX') <= 3) return myCreateIndex(tk, it, ctx);
  addDoc(it, myDoc(v, 'innodb-online-ddl-performance.html', 'Online DDL のロックと性能（メタデータロック）'));
  if (w0 === 'DROP' && isW(tk[1], 'INDEX')) {
    const n = S.readName(tk, 2, 'mysql');
    const t = S.readName(tk, idx(tk, 'ON') + 1, 'mysql');
    it.head = 'DROP INDEX ' + n.full + ' ON ' + t.full; addTable(it, t.name, '対象'); it.table = t.name;
    return myApply(it, ctx, [myOp({meta: true, reason: '索引を消すのは、表の定義を変えるだけで一瞬です（INPLACE、書き込みも止めない）。'})], parseAlgoLock(tk));
  }
  if (w0 === 'CREATE' && has(tk, 'TABLE') && idx(tk, 'TABLE') <= 3) {
    const k = idx(tk, 'TABLE');
    let j = k + 1; if (isW(tk[j], 'IF')) j += 3;
    const n = S.readName(tk, j, 'mysql');
    it.head = 'CREATE TABLE ' + n.full; addTable(it, n.name, '新しい表');
    readCreateColumns(tk, n.next, n.name.toLowerCase(), ctx, 'mysql');
    return act(it, {verdict: V.NONE, time: 'instant', reason: '新しい表を作るだけで、すでにある表には触れません。'});
  }
  if (w0 === 'DROP' && isW(tk[1], 'TABLE')) {
    const n = S.readName(tk, isW(tk[2], 'IF') ? 4 : 2, 'mysql');
    it.head = 'DROP TABLE ' + n.full; addTable(it, n.name, '対象');
    it.waits = true;
    return act(it, {verdict: V.ALL, time: 'instant', reason: '表を消すには排他のメタデータロックが要ります。消すのは一瞬ですが、取れるまで待ち、その間は後から来た読み書きも止まります。'});
  }
  if (w0 === 'TRUNCATE') {
    const n = S.readName(tk, isW(tk[1], 'TABLE') ? 2 : 1, 'mysql');
    it.head = 'TRUNCATE ' + n.full; addTable(it, n.name, '対象'); it.waits = true;
    addDoc(it, myDoc(v, 'truncate-table.html', 'TRUNCATE TABLE'));
    return act(it, {verdict: V.ALL, time: 'instant', reason: 'TRUNCATE は表を作り直すのと同じで、排他のメタデータロックを取ります。一瞬ですが、取れるまで待ちます。'});
  }
  if (w0 === 'RENAME' && isW(tk[1], 'TABLE')) {
    const n = S.readName(tk, 2, 'mysql');
    it.head = 'RENAME TABLE ' + n.full; addTable(it, n.name, '対象'); it.waits = true;
    act(it, {verdict: V.NONE, time: 'instant', reason: '表の名前の変更は一瞬で、データは写しません。ただし排他のメタデータロックが要るので、長いトランザクションがあると待ちます。'});
    it.notes.push('名前を変えると、古い名前を使うアプリはその瞬間からエラーになります。');
    return;
  }
  if (w0 === 'OPTIMIZE') {
    const n = S.readName(tk, 2, 'mysql');
    it.head = 'OPTIMIZE TABLE ' + n.full; addTable(it, n.name, '対象'); it.table = n.name;
    addDoc(it, myDoc(v, 'innodb-online-ddl-operations.html', 'Online DDL の操作ごとの表'));
    return myApply(it, ctx, [myOp({rebuild: true, reason: 'OPTIMIZE TABLE は表を作り直しますが、INPLACE で書き込みも止めません（FULLTEXT 索引がある表は COPY になります）。'})], {});
  }
  if (w0 === 'ANALYZE') {
    const n = S.readName(tk, 2, 'mysql');
    it.head = 'ANALYZE TABLE ' + n.full; addTable(it, n.name, '対象');
    return act(it, {verdict: V.NONE, time: 'scan', reason: '統計情報を取り直すだけで、読み書きを止めません。'});
  }
  if (w0 === 'LOCK' && isW(tk[1], 'TABLES', 'TABLE')) {
    const n = S.readName(tk, 2, 'mysql');
    const write = has(tk, 'WRITE');
    it.head = 'LOCK TABLES ' + n.full; addTable(it, n.name, '対象'); it.waits = true;
    addDoc(it, myDoc(v, 'lock-tables.html', 'LOCK TABLES'));
    return act(it, {verdict: write ? V.ALL : V.WRITE, time: 'instant', reason: write ? 'WRITE ロックを取るので、UNLOCK TABLES まで他の読み書きが止まります。' : 'READ ロックを取るので、UNLOCK TABLES まで他の書き込みが止まります。'});
  }
  if (w0 === 'UPDATE' || w0 === 'DELETE' || w0 === 'INSERT' || w0 === 'REPLACE') {
    it.kind = 'dml';
    let k = 1; while (isW(tk[k], 'LOW_PRIORITY', 'IGNORE', 'QUICK', 'INTO', 'FROM', 'DELAYED', 'HIGH_PRIORITY')) k++;
    const n = S.readName(tk, k, 'mysql');
    it.head = w0 + ' ' + n.full; addTable(it, n.name, '対象'); it.table = n.name;
    if (w0 === 'INSERT' || w0 === 'REPLACE') return act(it, {verdict: V.NONE, time: has(tk, 'SELECT') ? 'rows' : 'instant', reason: '行を足すだけで、表の読み書きは止めません。'});
    if (!has(tk, 'WHERE')) {
      act(it, {verdict: V.NONE, time: 'rows', reason: '表の読み書きは止めませんが、WHERE がないので全行を書き換え、COMMIT まで全行に行ロックがかかります。'});
      if (w0 === 'UPDATE') addFix(it, '小分けに更新する', 'UPDATE ' + q(n.name, 'mysql') + ' SET …\n WHERE id BETWEEN 1 AND 10000;  -- id の範囲をずらしながら、1 回ずつ COMMIT する', '1 回の行ロックとトランザクションを短くし、レプリカの遅れを抑えます（id は主キーの列に読み替えてください）。');
      return;
    }
    it.rowsPartial = true;
    return act(it, {verdict: V.NONE, time: 'rows', reason: '条件に合う行だけを書き換えます。書き換えた行は COMMIT まで行ロックがかかります。'});
  }
  if (w0 === 'SELECT' || w0 === 'WITH' || w0 === 'SHOW' || w0 === 'EXPLAIN') {
    it.kind = 'dml'; it.head = headOf(tk, 5);
    return act(it, {verdict: V.NONE, time: 'instant', reason: '読み取りで、表の構造は変えません。'});
  }
  if ((w0 === 'CREATE' || w0 === 'DROP' || w0 === 'ALTER' || w0 === 'GRANT' || w0 === 'REVOKE') && tk[1]) {
    it.head = headOf(tk, 4);
    return act(it, {verdict: V.NONE, time: 'instant', reason: '表ではないもの（ビュー・ストアドプログラム・ユーザーなど）の変更です。表の読み書きは止めません。'});
  }
  it.head = headOf(tk, 4);
  act(it, {verdict: V.UNK, time: 'unknown', reason: 'このツールが知らない文です。ロックは公式文書で確かめてください。'});
}

function parseAlgoLock(tk) {
  const o = {};
  for (let k = 0; k < tk.length; k++) {
    if (isW(tk[k], 'ALGORITHM')) { const j = isP(tk[k + 1], '=') ? k + 2 : k + 1; if (tk[j]) o.algorithm = tk[j].u; }
    if (isW(tk[k], 'LOCK') && k > 0) { const j = isP(tk[k + 1], '=') ? k + 2 : k + 1; if (tk[j]) o.lock = tk[j].u; }
  }
  return o;
}

function charsetOf(tokens) {
  for (let k = 0; k < tokens.length; k++) {
    if ((isW(tokens[k], 'CHARACTER') && isW(tokens[k + 1], 'SET')) || isW(tokens[k], 'CHARSET')) {
      const j = isW(tokens[k], 'CHARSET') ? k + 1 : k + 2;
      const t = tokens[isP(tokens[j], '=') ? j + 1 : j];
      if (t) return t.u.toLowerCase();
    }
  }
  return null;
}
const CHARSET_BYTES = {utf8mb4: 4, utf8mb3: 3, utf8: 3, latin1: 1, ascii: 1, binary: 1, sjis: 2, cp932: 2, ujis: 3, eucjpms: 3, ucs2: 2, utf16: 4, utf32: 4};

function myAlterTable(tk, it, ctx) {
  const v = ctx.version;
  const k0 = idx(tk, 'TABLE');
  const n = S.readName(tk, k0 + 1, 'mysql');
  const table = n.name.toLowerCase();
  it.table = n.name;
  it.head = 'ALTER TABLE ' + n.full;
  addTable(it, n.name, '対象');
  addDoc(it, myDoc(v, 'innodb-online-ddl-operations.html', 'Online DDL の操作ごとの表'));
  addDoc(it, myDoc(v, 'innodb-online-ddl-performance.html', 'Online DDL のロックと性能（メタデータロック）'));
  const parts = S.splitTop(tk.slice(n.next));
  const ops = [];
  const opt = {};
  for (const p of parts) {
    if (isW(p[0], 'ALGORITHM') || (isW(p[0], 'LOCK'))) { Object.assign(opt, parseAlgoLock([{t: 'w', u: 'X', v: 'X'}].concat(p))); continue; }
    const o = myAlterAction(p, it, ctx, table, n.name);
    if (o) ops.push(o);
  }
  if (!ops.length) return act(it, {verdict: V.UNK, time: 'unknown', reason: 'ALTER TABLE の中身が読み取れませんでした。'});
  myApply(it, ctx, ops, opt);
}

function myAlterAction(p, it, ctx, table, rawTable) {
  const v = ctx.version;
  const u0 = p[0] ? p[0].u : '';
  const sch = ctx.schema[table] || {};
  const inst8 = v >= 80012;
  if (u0 === 'ADD') {
    let k = 1;
    if (isW(p[k], 'CONSTRAINT')) { k++; if (!isW(p[k], 'PRIMARY', 'UNIQUE', 'FOREIGN', 'CHECK')) k++; }
    if (isW(p[k], 'PRIMARY')) return myOp({rebuild: true, build: true, reason: '主キーを足すと表（クラスタ索引）を作り直します。INPLACE で書き込みも止めませんが、時間は表の大きさに比例します（SQL_MODE が strict のときだけ INPLACE）。'});
    if (isW(p[k], 'FOREIGN')) {
      const rk = idx(p, 'REFERENCES'); const rn = S.readName(p, rk + 1, 'mysql').name; addTable(it, rn, '参照先');
      if (ctx.fkChecksOff) return myOp({meta: true, reason: 'foreign_key_checks を切っているので、外部キーは INPLACE で一瞬です。すでにある行は確かめません。'});
      return myOp({inplace: false, dml: false, rebuild: true, reason: '外部キーを足すと、foreign_key_checks が入っている間は COPY でしか作れず、表を写し終えるまで書き込みが止まります。', fix: 'fk'});
    }
    if (isW(p[k], 'FULLTEXT')) return myOp({dml: false, build: true, rebuild: true, reason: 'FULLTEXT 索引を足す間は書き込みが止まります（最初の FULLTEXT 索引は、FTS_DOC_ID 列がなければ表を作り直します）。'});
    if (isW(p[k], 'SPATIAL')) return myOp({dml: false, build: true, reason: 'SPATIAL 索引を足す間は書き込みが止まります（LOCK=SHARED）。'});
    if (isW(p[k], 'INDEX', 'KEY', 'UNIQUE')) return myOp({build: true, reason: '副索引を足します。INPLACE で、作っている間も読み書きできます。時間は表の大きさに比例します。'});
    if (isW(p[k], 'CHECK')) return myOp({inplace: false, dml: false, rebuild: true, reason: 'CHECK 制約を足すと、全行を確かめるため COPY になり、書き込みが止まります。'});
    if (isW(p[k], 'PARTITION')) return myOp({inplace: true, rebuild: false, dml: true, reason: 'パーティションを足します（RANGE・LIST なら INPLACE で、すでにある行は動きません）。'});
    if (isW(p[k], 'COLUMN')) k++;
    if (isP(p[k], '(')) {
      // ADD COLUMN (a INT, b INT)
      const inner = []; let d = 0;
      for (let j = k; j < p.length; j++) { if (isP(p[j], '(')) { d++; if (d === 1) continue; } if (isP(p[j], ')')) { d--; if (d === 0) break; } inner.push(p[j]); }
      const subs = S.splitTop(inner).map(s => myAddColumn(s, 0, it, ctx, table));
      return subs.reduce((a, b) => myOp({instant: a.instant && b.instant, inplace: a.inplace && b.inplace, rebuild: a.rebuild || b.rebuild, dml: a.dml && b.dml, reason: a.reason + ' ' + b.reason}));
    }
    return myAddColumn(p, k, it, ctx, table);
  }
  if (u0 === 'DROP') {
    if (isW(p[1], 'PRIMARY')) return myOp({inplace: false, dml: false, rebuild: true, reason: '主キーを消すだけ（新しい主キーを同じ文で足さない）なら COPY でしかできず、表を写し終えるまで書き込みが止まります。'});
    if (isW(p[1], 'INDEX', 'KEY')) return myOp({meta: true, reason: '索引を消すのは表の定義を変えるだけで一瞬です（INPLACE）。'});
    if (isW(p[1], 'FOREIGN')) return myOp({meta: true, reason: '外部キーを外すのは一瞬です（INPLACE）。'});
    if (isW(p[1], 'CHECK', 'CONSTRAINT')) return myOp({meta: true, reason: '制約を外すのは一瞬です。'});
    if (isW(p[1], 'PARTITION')) return myOp({inplace: true, dml: true, reason: 'パーティションを消すと、その中の行も消えます。'});
    let k = 1; if (isW(p[k], 'COLUMN')) k++;
    const c = S.readName(p, k, 'mysql').name;
    it.notes.push('列を消す前に、アプリがその列を読み書きしないように先にリリースしておきます。');
    if (v >= 80029) return myOp({instant: true, rebuild: true, reason: '列「' + c + '」を消します。8.0.29 からは INSTANT で一瞬です（INPLACE を指定すると表を作り直します）。'});
    return myOp({rebuild: true, reason: '列「' + c + '」を消すと表を作り直します。INPLACE で書き込みも止めませんが、時間は表の大きさに比例します（INSTANT で消せるのは 8.0.29 から）。'});
  }
  if (u0 === 'MODIFY' || u0 === 'CHANGE') {
    let k = 1; if (isW(p[k], 'COLUMN')) k++;
    const oldN = S.readName(p, k, 'mysql');
    let newN = oldN;
    if (u0 === 'CHANGE') newN = S.readName(p, oldN.next, 'mysql');
    const ty = readType(p, newN.next);
    const to = parseType(ty.tokens);
    to.notNull = hasSeq(p, 'NOT', 'NULL') >= 0;
    to.charset = charsetOf(p);
    const rest = p.slice(ty.next);
    const moved = has(rest, 'FIRST') || has(rest, 'AFTER');
    const from = sch[oldN.name.toLowerCase()];
    const renamed = oldN.name.toLowerCase() !== newN.name.toLowerCase();
    if (renamed) { delete sch[oldN.name.toLowerCase()]; }
    (ctx.schema[table] = sch)[newN.name.toLowerCase()] = to;
    return myModify(it, ctx, table, oldN.name, newN.name, from, to, renamed, moved);
  }
  if (u0 === 'RENAME') {
    if (isW(p[1], 'COLUMN')) {
      const a = S.readName(p, 2, 'mysql').name;
      if (v >= 80028) return myOp({instant: true, meta: true, reason: '列「' + a + '」の名前の変更は 8.0.28 から INSTANT で一瞬です。'});
      return myOp({meta: true, reason: '列「' + a + '」の名前の変更は INPLACE で一瞬です（表は作り直しません）。'});
    }
    if (isW(p[1], 'INDEX', 'KEY')) return myOp({meta: true, reason: '索引の名前の変更は一瞬です（INPLACE）。'});
    it.notes.push('名前を変えると、古い名前を使うアプリはその瞬間からエラーになります。');
    return myOp({instant: inst8, meta: true, reason: '表の名前の変更はデータを写さず一瞬です。'});
  }
  if (u0 === 'ALTER') {
    if (isW(p[1], 'INDEX')) return myOp({meta: true, reason: '索引の見える・見えないの切り替えは一瞬です。'});
    let k = 1; if (isW(p[k], 'COLUMN')) k++;
    const c = S.readName(p, k, 'mysql').name;
    return myOp({instant: inst8, meta: true, reason: '列「' + c + '」の既定値などの変更は、表の定義だけを変えるので一瞬です' + (inst8 ? '（INSTANT）' : '（INPLACE）') + '。'});
  }
  if (u0 === 'CONVERT') return myOp({dml: false, rebuild: true, reason: '文字コードの変換（CONVERT TO CHARACTER SET）は表を作り直し、その間は書き込みが止まります。'});
  if (u0 === 'DEFAULT' || u0 === 'CHARACTER' || u0 === 'CHARSET' || u0 === 'COLLATE') return myOp({rebuild: true, reason: '表の既定の文字コードを変えます。中身の符号化が変わる場合は表を作り直します（書き込みは止めません）。'});
  if (u0 === 'ROW_FORMAT' || u0 === 'KEY_BLOCK_SIZE' || u0 === 'FORCE' || u0 === 'ENGINE') return myOp({rebuild: true, reason: text(p.slice(0, 3)) + ' は表を作り直します。INPLACE で書き込みも止めませんが、時間は表の大きさに比例します。'});
  if (u0 === 'AUTO_INCREMENT') return myOp({meta: true, reason: 'AUTO_INCREMENT の次の値の変更は、メモリ上の値を変えるだけで一瞬です。'});
  if (u0 === 'COMMENT' || u0 === 'STATS_PERSISTENT' || u0 === 'STATS_AUTO_RECALC' || u0 === 'STATS_SAMPLE_PAGES') return myOp({meta: true, reason: '表の設定だけを変えるので一瞬です。'});
  return myOp({inplace: false, dml: false, rebuild: true, unknown: true, reason: '「' + text(p.slice(0, 3)) + '」はこのツールが知らない変更です。最悪の場合（COPY）として判定しました。資料で確かめてください。'});
}

function myAddColumn(p, k, it, ctx, table) {
  const v = ctx.version;
  const cn = S.readName(p, k, 'mysql');
  const ty = readType(p, cn.next);
  const t = parseType(ty.tokens);
  const rest = p.slice(ty.next);
  t.notNull = hasSeq(rest, 'NOT', 'NULL') >= 0;
  t.charset = charsetOf(rest);
  (ctx.schema[table] = ctx.schema[table] || {})[cn.name.toLowerCase()] = t;
  const c = cn.name;
  const moved = has(rest, 'FIRST') || has(rest, 'AFTER');
  const generated = has(rest, 'GENERATED') || (has(rest, 'AS') && isP(rest[idx(rest, 'AS') + 1], '('));
  if (has(rest, 'AUTO_INCREMENT')) return myOp({dml: false, rebuild: true, reason: '列「' + c + '」を AUTO_INCREMENT で足すと、全行に番号を入れるため表を作り直し、その間は書き込みが止まります（INPLACE, LOCK=SHARED 以上）。'});
  if (generated && has(rest, 'STORED')) return myOp({inplace: false, dml: false, rebuild: true, reason: '保存する生成列（STORED）を足すと、全行の値を計算するため COPY になり、書き込みが止まります。'});
  if (generated) return myOp({instant: v >= 80012, meta: true, reason: '仮想の生成列（VIRTUAL）を足すのは、表の定義を変えるだけで一瞬です。'});
  if (has(rest, 'PRIMARY')) return myOp({rebuild: true, build: true, reason: '主キーつきで列を足すと表を作り直します（INPLACE で書き込みは止めません）。'});
  if (v >= 80029) return myOp({instant: true, rebuild: true, reason: '列「' + c + '」を足します。8.0.29 からは場所を問わず INSTANT で一瞬です（INPLACE を指定すると表を作り直します）。'});
  if (v >= 80012 && !moved) return myOp({instant: true, rebuild: true, reason: '列「' + c + '」を末尾に足します。8.0.12 からは INSTANT で一瞬です。'});
  if (v >= 80012) return myOp({rebuild: true, reason: '列「' + c + '」を途中（FIRST・AFTER）に足します。8.0.29 より前は INSTANT で足せるのは末尾だけなので、INPLACE で表を作り直します（書き込みは止めません）。', fix: 'tail'});
  return myOp({rebuild: true, reason: '列「' + c + '」を足すと、5.7 では INPLACE で表を作り直します。書き込みは止めませんが、時間は表の大きさに比例します。'});
}

function myModify(it, ctx, table, oldName, newName, from, to, renamed, moved) {
  const v = ctx.version;
  const label = '「' + oldName + '」' + (renamed ? '（新しい名前「' + newName + '」）' : '');
  if (!from) {
    return myOp({inplace: false, dml: false, rebuild: true, maybe: true,
      reason: '列' + label + 'を ' + to.src + ' に変えます。元の定義が分からないので、型の変更（COPY、書き込みが止まる）として判定しました。名前の変更・NULL の付け外し・VARCHAR を同じ長さのバイト数の範囲で伸ばすだけなら軽く済みます（CREATE TABLE も一緒に貼ると見分けます）。', fix: 'type'});
  }
  const same = from.base === to.base && from.len === to.len && from.scale === to.scale && (from.charset || null) === (to.charset || null);
  if (same && from.base !== 'ENUM' && from.base !== 'SET') {
    if (from.notNull !== to.notNull) return myOp({rebuild: true, reason: '列' + label + 'の NULL・NOT NULL を切り替えます。INPLACE で表を作り直しますが、書き込みは止めません' + (to.notNull ? '（NOT NULL にするには SQL_MODE が strict で、NULL が入っていないことが条件）' : '') + '。'});
    if (moved) return myOp({rebuild: true, reason: '列' + label + 'の並びを変えると、INPLACE で表を作り直します（書き込みは止めません）。'});
    if (renamed) {
      if (v >= 80028) return myOp({instant: true, meta: true, reason: '列' + label + 'の名前だけを変えます。8.0.28 から INSTANT で一瞬です。'});
      return myOp({meta: true, reason: '列' + label + 'の名前だけを変えます。INPLACE で一瞬です。'});
    }
    return myOp({instant: v >= 80012, meta: true, reason: '列' + label + 'の定義は型が変わらないので、表の定義だけの変更です。'});
  }
  if (from.base === 'VARCHAR' && to.base === 'VARCHAR' && from.len != null && to.len != null && (from.charset || null) === (to.charset || null)) {
    const bytes = CHARSET_BYTES[(to.charset || 'utf8mb4')] || 4;
    const b1 = from.len * bytes, b2 = to.len * bytes;
    if (to.len >= from.len && (b1 <= 255) === (b2 <= 255) && from.notNull === to.notNull && !moved) {
      return myOp({meta: true, reason: '列' + label + 'を VARCHAR(' + from.len + ') から VARCHAR(' + to.len + ') に伸ばします。長さを表すバイト数（255 バイト以下は 1、256 以上は 2）が変わらないので、INPLACE で一瞬です（文字コードは ' + (to.charset || 'utf8mb4 と仮定') + '、1 字 ' + bytes + ' バイト）。'});
    }
    if (to.len >= from.len) return myOp({inplace: false, dml: false, rebuild: true, reason: '列' + label + 'を VARCHAR(' + from.len + ') から VARCHAR(' + to.len + ') に伸ばすと、長さを表すバイト数が 1 から 2 に変わる（255 バイトをまたぐ）ので COPY になり、書き込みが止まります（文字コードは ' + (to.charset || 'utf8mb4 と仮定') + '）。', fix: 'type'});
  }
  if ((from.base === 'ENUM' || from.base === 'SET') && from.base === to.base) {
    const prefix = from.items.every((x, j) => to.items[j] === x);
    const size = (n, b) => b === 'ENUM' ? (n <= 255 ? 1 : 2) : Math.ceil(n / 8);
    if (prefix && size(from.items.length, from.base) === size(to.items.length, to.base)) return myOp({instant: v >= 80012, meta: true, reason: from.base + ' の最後に値を足すだけなので、表の定義だけの変更で一瞬です。'});
    return myOp({inplace: false, dml: false, rebuild: true, reason: from.base + ' の途中に値を入れる・保存の大きさが変わる変更は COPY になり、書き込みが止まります。', fix: 'type'});
  }
  return myOp({inplace: false, dml: false, rebuild: true, reason: '列' + label + 'の型を ' + from.src + ' から ' + to.src + ' に変えると、COPY でしかできず、表を写し終えるまで書き込みが止まります。', fix: 'type'});
}

/* MySQL の動作をまとめ、文全体のアルゴリズム（INSTANT・INPLACE・COPY）と判定を決める */
function myApply(it, ctx, ops, opt) {
  const v = ctx.version;
  const canInstant = v >= 80012 && ops.every(o => o.instant);
  const canInplace = ops.every(o => o.inplace);
  let algo = canInstant ? 'INSTANT' : canInplace ? 'INPLACE' : 'COPY';
  let dml = algo !== 'COPY' && ops.every(o => o.dml);
  let rebuild = algo === 'COPY' || (algo === 'INPLACE' && ops.some(o => o.rebuild && !(o.meta && !o.instant)));
  if (algo === 'INPLACE' && ops.every(o => o.meta)) rebuild = false;
  const build = ops.some(o => o.build);
  const want = (opt.algorithm || '').toUpperCase();
  const lockOpt = (opt.lock || '').toUpperCase();
  if (want === 'INSTANT' && algo !== 'INSTANT') it.errors.push('ALGORITHM=INSTANT を指定していますが、この変更は INSTANT ではできないため、このままではエラーで止まります。');
  if (want === 'INPLACE' && algo === 'COPY') it.errors.push('ALGORITHM=INPLACE を指定していますが、この変更は COPY でしかできないため、このままではエラーで止まります。');
  if (want === 'COPY') { algo = 'COPY'; dml = false; rebuild = true; }
  if (want === 'INPLACE' && algo === 'INSTANT') { algo = 'INPLACE'; rebuild = ops.some(o => o.rebuild); }
  if (lockOpt === 'NONE' && !dml) it.errors.push('LOCK=NONE を指定していますが、この変更は同時の書き込みを許さないため、このままではエラーで止まります。');
  let verdict = dml ? V.NONE : V.WRITE;
  if (lockOpt === 'SHARED') verdict = Math.max(verdict, V.WRITE);
  if (lockOpt === 'EXCLUSIVE') verdict = V.ALL;
  let time = 'instant';
  if (algo === 'COPY') time = 'rewrite';
  else if (algo === 'INPLACE' && rebuild) time = 'rewrite';
  else if (algo === 'INPLACE' && build) time = 'build';
  if (ops.some(o => o.unknown)) time = 'unknown';
  it.myAlgo = algo; it.myRebuild = rebuild;
  it.lock = algo + (algo === 'INSTANT' ? '' : lockOpt ? ', LOCK=' + lockOpt : dml ? '（LOCK=NONE 相当）' : algo === 'COPY' ? '（書き込みを止める）' : '（LOCK=SHARED 相当）');
  it.waits = true;
  for (const o of ops) it.reasons.push(o.reason);
  if (ops.length > 1 && !canInstant && ops.some(o => o.instant)) it.reasons.push('INSTANT でできない変更と同じ文にまとめているので、文全体が ' + algo + ' になります。');
  if (ops.some(o => o.maybe)) it.maybeFast = true;
  it.actions.push({verdict, time});
  it.verdict = verdict; it.time = time;
  const t = q(it.table || 'テーブル名', 'mysql');
  // 書き換え案
  if (algo !== 'COPY' && !want) {
    const clause = algo === 'INSTANT' ? 'ALGORITHM=INSTANT' : 'ALGORITHM=INPLACE, LOCK=' + (dml ? 'NONE' : 'SHARED');
    if (/^ALTER\s/i.test(it.text)) addFix(it, clause + ' を明示する', it.text.trim().replace(/;?\s*$/, '') + ', ' + clause + ';', '期待どおりのやり方でできないとき、黙って重いやり方（COPY）に切り替わらず、エラーで止まるようにします。');
  }
  if (ops.some(o => o.fix === 'fk')) {
    addFix(it, 'foreign_key_checks を切って INPLACE で付ける', 'SET SESSION foreign_key_checks = 0;\n' + it.text.trim().replace(/;?\s*$/, '') + ', ALGORITHM=INPLACE, LOCK=NONE;\nSET SESSION foreign_key_checks = 1;',
      'INPLACE で一瞬になりますが、すでにある行が参照先にあるかは確かめません。先に、参照先にない行がないことを SELECT で確かめておきます。');
  }
  if (ops.some(o => o.fix === 'tail')) addFix(it, '列を末尾に足す', it.text.replace(/\s+(FIRST|AFTER\s+[`"]?[A-Za-z0-9_]+[`"]?)/i, '').trim().replace(/;?\s*$/, '') + ', ALGORITHM=INSTANT;', '列の並びにこだわらなければ、末尾に足すと INSTANT で一瞬です。');
  if (ops.some(o => o.fix === 'type')) {
    addFix(it, '新しい列を足して段階的に移す（またはオンラインでスキーマを変える道具を使う）',
      '-- 1. 新しい型の列を足す（INSTANT）\nALTER TABLE ' + t + ' ADD COLUMN 新しい列 新しい型, ALGORITHM=INSTANT;\n-- 2. アプリで両方の列に書くようにする\n-- 3. すでにある行を少しずつ写す（範囲をずらしながら繰り返す）\nUPDATE ' + t + ' SET 新しい列 = 古い列 WHERE id BETWEEN 1 AND 10000;\n-- 4. 読み書きを新しい列に切り替え、古い列を消す',
      '型の変更は COPY でしかできません。段階的に移すか、表の写しを作って入れ替える道具（gh-ost・pt-online-schema-change など）を使うと、書き込みを止める時間を短くできます。');
  }
}

function myCreateIndex(tk, it, ctx) {
  const v = ctx.version;
  const kind = isW(tk[1], 'FULLTEXT') ? 'FULLTEXT' : isW(tk[1], 'SPATIAL') ? 'SPATIAL' : isW(tk[1], 'UNIQUE') ? 'UNIQUE' : '';
  const on = idx(tk, 'ON');
  const n = S.readName(tk, on + 1, 'mysql');
  it.table = n.name;
  it.head = 'CREATE ' + (kind ? kind + ' ' : '') + 'INDEX ON ' + n.full;
  addTable(it, n.name, '対象');
  addDoc(it, myDoc(v, 'innodb-online-ddl-operations.html', 'Online DDL の操作ごとの表'));
  addDoc(it, myDoc(v, 'innodb-online-ddl-performance.html', 'Online DDL のロックと性能（メタデータロック）'));
  let op;
  if (kind === 'FULLTEXT') op = myOp({dml: false, build: true, rebuild: true, reason: 'FULLTEXT 索引を作る間は書き込みが止まります（最初の FULLTEXT 索引は、FTS_DOC_ID 列がなければ表を作り直します）。'});
  else if (kind === 'SPATIAL') op = myOp({dml: false, build: true, reason: 'SPATIAL 索引を作る間は書き込みが止まります（LOCK=SHARED）。'});
  else op = myOp({build: true, reason: '副索引を作ります。INPLACE で、作っている間も読み書きできます。時間は表の大きさに比例します。'});
  myApply(it, ctx, [op], parseAlgoLock(tk));
  // CREATE INDEX の書き換え案は ALTER TABLE と書き方が違う
  it.fixes = it.fixes.filter(f => !/明示する$/.test(f.title));
  if (!kind && !parseAlgoLock(tk).algorithm) addFix(it, 'ALGORITHM=INPLACE, LOCK=NONE を明示する', it.text.trim().replace(/;?\s*$/, '') + ' ALGORITHM=INPLACE LOCK=NONE;', '同時の書き込みを許せないときは、黙って重いやり方に切り替わらず、エラーで止まるようにします。');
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

/* ---------- 表示の文字列 ---------- */
function fmtSec(s) {
  if (s < 1) return '1 秒未満';
  if (s < 60) return Math.round(s) + ' 秒';
  if (s < 3600) return (s / 60 < 10 ? Math.round(s / 6) / 10 : Math.round(s / 60)) + ' 分';
  if (s < 86400) return (s / 3600 < 10 ? Math.round(s / 360) / 10 : Math.round(s / 3600)) + ' 時間';
  return Math.round(s / 8640) / 10 + ' 日';
}
function fmtRange(lo, hi) {
  if (hi < 1) return '1 秒未満';
  const a = fmtSec(lo), b = fmtSec(hi);
  if (a === b) return '約 ' + a;
  return '約 ' + (lo < 1 ? '1 秒未満' : a) + '〜' + b;
}
function estText(it) {
  if (!it.est) return it.time === 'unknown' ? '分からない' : '行数が必要';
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
