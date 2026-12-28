/* トメドキ予報：判定に共通の定数と道具（段階・時間の性質・ロックの強さ・語の扱い・列の型・表示の文字列）。
   rules-pg.js・rules-my.js・rules.js が使う。Node からも require して試せる。 */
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
/* 語の並びを文字に戻す。元の空白のあり・なしに従い、改行や連続した空白は 1 つにまとめる */
const text = tokens => tokens.map((t, k) => (k > 0 && t.sp !== false ? ' ' : '') + t.v).join('');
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
const API = {CHARSET_BYTES, COL_STOP, CONCURRENT_FACTOR, DEFAULTS, MY_VERSIONS, PG_LOCKS, PG_VERSIONS, RATES, S, T_JA, T_ORDER, V, V_JA, V_KEY, act, addDoc, addFix, addTable, charsetOf, fmtRange, fmtSec, has, hasSeq, headOf, idx, isP, isW, lockRank, mergeActions, myDoc, myDocVer, parseType, pgBlocksReads, pgBlocksWrites, pgDoc, pgVerdict, q, readCreateColumns, readType, text, versionLabel};
if (typeof module !== 'undefined' && module.exports) module.exports = API;
else root.TomedokiCore = API;
})(typeof window !== 'undefined' ? window : this);
