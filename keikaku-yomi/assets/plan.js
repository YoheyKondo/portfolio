/* ケイカクヨミのロジック：EXPLAIN の出力を読み取り、木の形にそろえ、危ない箇所と索引の候補を出す。
   画面（app.js）からは window.KeikakuPlan、テストからは require で使う。
   入力はブラウザの中だけで扱い、どこにも送らない。 */
(function (root) {
'use strict';

const MAX_CHARS = 400000;

/* ---------- 小さな道具 ---------- */
const num = s => {
  if (s === null || s === undefined || s === '' || s === 'NULL') return null;
  const n = Number(String(s).replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
};
const isVirtual = t => !t || /^</.test(t);
const fmtInt = n => n === null || n === undefined ? '—' : Math.round(n).toLocaleString('en-US');
function fmtRows(n) {
  if (n === null || n === undefined) return '—';
  if (n !== 0 && Math.abs(n) < 10 && Math.round(n) !== n) return String(Math.round(n * 100) / 100);
  return fmtInt(n);
}
function fmtMs(ms) {
  if (ms === null || ms === undefined) return '—';
  if (ms >= 1000) return (Math.round(ms / 10) / 100).toFixed(2) + ' 秒';
  if (ms >= 10) return Math.round(ms).toLocaleString('en-US') + ' ms';
  return (Math.round(ms * 100) / 100) + ' ms';
}

/* ---------- 前処理：mysql クライアントの枠・見出し・件数の行を外す ---------- */
function clean(text) {
  let s = String(text || '').replace(/\r\n?/g, '\n').replace(/\t/g, '\t');
  let lines = s.split('\n');
  lines = lines.filter(l => !/^\s*\d+ rows? in set\b/i.test(l) && !/^\s*(Empty set|Query OK)\b/i.test(l) && !/^\s*mysql>\s*$/.test(l));
  lines = lines.map(l => l.replace(/^\s*mysql>\s?/, ''));
  // EXPLAIN の結果が1列の枠に入っている（| EXPLAIN | の見出し）とき、枠を外して中身だけにする
  const hd = lines.findIndex(l => /^\s*\|\s*EXPLAIN\s*\|\s*$/i.test(l));
  if (hd >= 0) {
    lines = lines.slice(hd + 1).filter(l => !/^\s*\+[-+]+\+\s*$/.test(l)).map(l => l.replace(/^\s*\|\s?/, '').replace(/\s?\|\s*$/, ''));
  }
  // \G で出した EXPLAIN ANALYZE / FORMAT=JSON（「EXPLAIN: 」で始まる）
  const g = lines.findIndex(l => /^\s*EXPLAIN:\s*(->|\{)/.test(l));
  if (g >= 0) {
    lines = lines.slice(g);
    lines[0] = lines[0].replace(/^\s*EXPLAIN:\s*/, '');
  }
  return lines.join('\n').trim();
}

/* ---------- 書式の見分け ---------- */
function detect(text) {
  const s = clean(text);
  if (!s) return 'empty';
  if (/^[[{]/.test(s)) return 'json';
  if (/^\s*->\s/m.test(s)) return 'tree';
  if (/\*{5,}\s*\d+\.\s*row\s*\*{5,}/i.test(s)) return 'vertical';
  if (/^\s*\|.*\bselect_type\b.*\|/im.test(s) || /^\s*\|\s*id\s*\|.*\btable\b/im.test(s)) return 'table';
  if (/^.*\bselect_type\b.*\t/m.test(s)) return 'tsv';
  return 'unknown';
}
const FORMAT_JA = {table: '表形式', tsv: '表形式（タブ区切り）', vertical: '縦並び（\\G）', json: 'FORMAT=JSON', json2: 'FORMAT=JSON（形式バージョン2）', tree: 'FORMAT=TREE', analyze: 'EXPLAIN ANALYZE'};

/* ---------- 節（node）を作る ---------- */
let seq = 0;
function mk(o) {
  return Object.assign({id: 'n' + (++seq), label: '', raw: '', op: 'other', table: null, key: null, keyParts: null,
    estRows: null, estLoops: null, actRows: null, actLoops: null, actFirst: null, actLast: null, cost: null,
    filtered: null, cond: null, extra: [], children: [], never: false, dependent: false, selectType: null, sortKeys: null}, o);
}

/* 表形式・\G の type 列 → 節の種類 */
const TYPE_OP = {ALL: 'scan', index: 'index_scan', range: 'range', ref: 'ref', ref_or_null: 'ref', fulltext: 'ref', index_merge: 'range',
  unique_subquery: 'eq_ref', index_subquery: 'ref', eq_ref: 'eq_ref', const: 'const', system: 'const'};

/* ---------- 表形式・タブ区切り・\G ---------- */
function splitPipe(line) {
  const t = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return t.split('|').map(c => c.trim());
}
function rowsFromTable(s) {
  const lines = s.split('\n').filter(l => l.trim() && !/^\s*\+[-+]+\+\s*$/.test(l));
  const hi = lines.findIndex(l => /\|/.test(l) && /\btable\b/i.test(l) && /\b(type|select_type)\b/i.test(l));
  if (hi < 0) return null;
  const head = splitPipe(lines[hi]).map(h => h.toLowerCase());
  const out = [];
  for (const l of lines.slice(hi + 1)) {
    if (!/^\s*\|/.test(l)) continue;
    const cells = splitPipe(l);
    if (cells.length < head.length) continue;
    // Extra に「|」が入っていた場合は、余った分を Extra につなげる
    if (cells.length > head.length) cells.splice(head.length - 1, cells.length - head.length + 1, cells.slice(head.length - 1).join(' | '));
    const r = {};
    head.forEach((h, k) => { r[h] = cells[k] === 'NULL' ? null : cells[k]; });
    out.push(r);
  }
  return out;
}
function rowsFromTsv(s) {
  const lines = s.split('\n').filter(l => l.trim());
  const hi = lines.findIndex(l => /\bselect_type\b/.test(l) && /\t/.test(l));
  if (hi < 0) return null;
  const head = lines[hi].split('\t').map(h => h.trim().toLowerCase());
  return lines.slice(hi + 1).filter(l => /\t/.test(l)).map(l => {
    const cells = l.split('\t'), r = {};
    head.forEach((h, k) => { const v = (cells[k] || '').trim(); r[h] = v === 'NULL' || v === '' ? null : v; });
    return r;
  });
}
function rowsFromVertical(s) {
  const out = [];
  let cur = null;
  for (const l of s.split('\n')) {
    if (/\*{5,}\s*\d+\.\s*row\s*\*{5,}/i.test(l)) { cur = {}; out.push(cur); continue; }
    const m = /^\s*([A-Za-z_]+):\s?(.*)$/.exec(l);
    if (cur && m) cur[m[1].toLowerCase()] = m[2].trim() === 'NULL' || m[2].trim() === '' ? null : m[2].trim();
  }
  return out;
}

function nodeFromRow(r) {
  const type = r.type || null;
  const extra = String(r.extra || '').split(/;\s*/).map(x => x.trim()).filter(Boolean);
  const op = type && TYPE_OP[type] ? TYPE_OP[type] : 'other';
  const table = r.table || null;
  const n = mk({op, table, key: r.key || null, estRows: num(r.rows), filtered: num(r.filtered), extra, selectType: r.select_type || null,
    raw: [table, type && 'type=' + type, r.key && 'key=' + r.key, r.ref && 'ref=' + r.ref, r.rows && 'rows=' + r.rows, r.filtered && 'filtered=' + r.filtered, r.extra].filter(Boolean).join('  '),
    possibleKeys: r.possible_keys || null});
  if (op === 'other' && extra.length) n.raw = extra.join('; ');
  return n;
}

function treeFromRows(rows) {
  const blocks = [], byId = new Map();
  for (const r of rows) {
    const id = r.id === null || r.id === undefined ? 'NULL' : String(r.id);
    if (!byId.has(id)) { const b = {id, rows: []}; byId.set(id, b); blocks.push(b); }
    byId.get(id).rows.push(r);
  }
  const top = mk({op: 'block', label: 'クエリ全体', raw: 'query'});
  let outerOut = null;
  for (const b of blocks) {
    const st = b.rows[0].select_type || '';
    const blk = mk({op: 'block', selectType: st, dependent: /DEPENDENT/i.test(st), raw: 'SELECT #' + b.id + (st ? ' (' + st + ')' : '')});
    const tables = b.rows.map(nodeFromRow);
    // 推定のくり返し回数：前の表までの「行数 × filtered」の積
    let loops = 1;
    tables.forEach(t => {
      // ハッシュ結合・ブロック入れ子ループ（Using join buffer）の表は、行をためてまとめて突き合わせるので1回読みとみなす
      t.estLoops = t.extra.some(x => /join buffer/i.test(x)) ? 1 : loops;
      if (t.estRows !== null) loops = Math.max(1, loops * t.estRows * ((t.filtered === null ? 100 : t.filtered) / 100));
    });
    // 相関サブクエリ（DEPENDENT）は、外側の SELECT の行ごとに実行される
    if (/DEPENDENT/i.test(st) && outerOut !== null) tables.forEach(t => { t.estLoops *= outerOut; });
    if (outerOut === null) outerOut = loops;
    let body;
    if (tables.length > 1) {
      body = mk({op: 'join', raw: 'nested loop', children: tables, estRows: loops});
    } else body = tables[0];
    const first = tables[0];
    const fx = first.extra.map(x => x.toLowerCase());
    if (fx.includes('using temporary')) body = mk({op: 'temp', raw: 'Using temporary', children: [body], estRows: loops});
    if (fx.includes('using filesort')) body = mk({op: 'sort', raw: 'Using filesort', children: [body], estRows: loops});
    blk.children = [body];
    top.children.push(blk);
  }
  return top.children.length === 1 ? top.children[0] : top;
}

/* ---------- FORMAT=JSON（形式バージョン1） ---------- */
function tableFromJson(t) {
  const n = mk({op: TYPE_OP[t.access_type] || 'other', table: t.table_name || null, key: t.key || null,
    keyParts: Array.isArray(t.used_key_parts) ? t.used_key_parts.map(String) : null,
    estRows: num(t.rows_examined_per_scan), filtered: num(t.filtered), cond: t.attached_condition || null, possibleKeys: Array.isArray(t.possible_keys) ? t.possible_keys.join(',') : null});
  n.produced = num(t.rows_produced_per_join);
  if (t.using_index) n.extra.push('Using index');
  if (t.using_join_buffer) n.extra.push('Using join buffer (' + t.using_join_buffer + ')');
  if (t.index_condition) n.extra.push('Using index condition');
  if (t.message) n.extra.push(t.message);
  n.raw = [n.table, t.access_type && 'access_type=' + t.access_type, n.key && 'key=' + n.key, n.estRows !== null && 'rows_examined_per_scan=' + n.estRows, n.filtered !== null && 'filtered=' + n.filtered].filter(Boolean).join('  ');
  if (t.materialized_from_subquery) {
    const q = t.materialized_from_subquery.query_block || t.materialized_from_subquery;
    n.children.push(blockFromJson(q, false));
  }
  for (const k of ['attached_subqueries']) if (Array.isArray(t[k])) for (const s of t[k]) n.children.push(subFromJson(s));
  return n;
}
function subFromJson(s) {
  const qb = s.query_block || s;
  const b = blockFromJson(qb, !!s.dependent);
  return b;
}
function bodyFromJson(o) {
  if (!o || typeof o !== 'object') return [];
  const out = [];
  if (o.ordering_operation) {
    const inner = bodyFromJson(o.ordering_operation);
    if (o.ordering_operation.using_filesort) out.push(mk({op: 'sort', raw: 'ordering_operation (using_filesort)', children: inner}));
    else out.push(...inner);
  }
  if (o.grouping_operation || o.duplicates_removal || o.windowing) {
    const g = o.grouping_operation || o.duplicates_removal || o.windowing;
    let inner = bodyFromJson(g);
    if (g.using_temporary_table) inner = [mk({op: 'temp', raw: 'using_temporary_table', children: inner})];
    if (g.using_filesort) inner = [mk({op: 'sort', raw: 'using_filesort', children: inner})];
    out.push(...inner);
  }
  if (Array.isArray(o.nested_loop)) {
    const ts = o.nested_loop.map(x => x.table ? tableFromJson(x.table) : null).filter(Boolean);
    let loops = 1;
    ts.forEach(t => { t.estLoops = t.extra.some(x => /join buffer/i.test(x)) ? 1 : loops; loops = Math.max(1, t.produced !== null ? t.produced : loops * (t.estRows || 1)); });
    out.push(ts.length > 1 ? mk({op: 'join', raw: 'nested_loop', children: ts}) : ts[0]);
  }
  if (o.table) { const t = tableFromJson(o.table); t.estLoops = 1; out.push(t); }
  if (o.union_result) {
    const u = o.union_result;
    const specs = (u.query_specifications || []).map(q => blockFromJson(q.query_block || q, !!q.dependent));
    out.push(mk({op: u.using_temporary_table ? 'temp' : 'other', raw: 'union_result', children: specs, unionTemp: !!u.using_temporary_table}));
  }
  for (const k of ['optimized_away_subqueries', 'attached_subqueries', 'order_by_subqueries', 'group_by_subqueries', 'having_subqueries', 'select_list_subqueries']) {
    if (Array.isArray(o[k])) for (const s of o[k]) out.push(subFromJson(s));
  }
  if (o.message && !o.table) out.push(mk({op: 'other', raw: String(o.message), extra: [String(o.message)]}));
  return out;
}
function blockFromJson(qb, dependent) {
  const b = mk({op: 'block', raw: 'SELECT #' + (qb.select_id === undefined ? '?' : qb.select_id) + (dependent ? ' (dependent)' : ''), dependent});
  b.children = bodyFromJson(qb);
  return b;
}

/* ---------- FORMAT=JSON（形式バージョン2）：TREE と同じ文を operation に持つ ---------- */
function fromJson2(o) {
  const n = treeLineNode(String(o.operation || o.access_type || ''));
  if (o.table_name && !n.table) n.table = o.table_name;
  if (o.index_name && !n.key) n.key = o.index_name;
  n.estRows = num(o.estimated_rows);
  n.cost = num(o.estimated_total_cost);
  if (o.actual_rows !== undefined) {
    n.actRows = num(o.actual_rows); n.actLoops = num(o.actual_loops);
    n.actFirst = num(o.actual_first_row_ms); n.actLast = num(o.actual_last_row_ms);
    if (n.actLoops === 0) n.never = true;
  }
  if (o.condition && !n.cond) n.cond = String(o.condition);
  if (o.dependent) n.dependent = true;
  n.children = (Array.isArray(o.inputs) ? o.inputs : []).map(fromJson2);
  return n;
}

/* ---------- FORMAT=TREE と EXPLAIN ANALYZE ---------- */
const NUM = '([0-9.]+(?:e[+-]?[0-9]+)?)';
const RE_COST = new RegExp('\\(cost=' + NUM + '(?:\\.\\.' + NUM + ')?\\s+rows=' + NUM + '\\)', 'i');
const RE_ACT = new RegExp('\\(actual time=' + NUM + '\\.\\.' + NUM + '\\s+rows=' + NUM + '\\s+loops=' + NUM + '\\)', 'i');
const RE_ACT2 = new RegExp('\\(actual rows=' + NUM + '\\s+loops=' + NUM + '\\)', 'i');
const RE_STATS = /\s+\((?:cost=|rows=|actual |never executed)/i;
const tbl = s => s ? s.replace(/[`"]/g, '') : s;

function treeLineNode(text) {
  const m0 = RE_STATS.exec(text);
  const label = (m0 ? text.slice(0, m0.index) : text).trim();
  const n = mk({raw: label});
  let m;
  if ((m = RE_COST.exec(text))) { n.cost = num(m[2] || m[1]); n.estRows = num(m[3]); }
  if ((m = RE_ACT.exec(text))) { n.actFirst = num(m[1]); n.actLast = num(m[2]); n.actRows = num(m[3]); n.actLoops = num(m[4]); }
  else if ((m = RE_ACT2.exec(text))) { n.actRows = num(m[1]); n.actLoops = num(m[2]); }
  if (/\(never executed\)/i.test(text)) n.never = true;
  classifyTree(n, label);
  return n;
}
function classifyTree(n, L) {
  let m;
  if ((m = /^Table scan on (\S+)/i.exec(L))) { n.op = 'scan'; n.table = tbl(m[1]); }
  else if ((m = /^(?:Covering )?index skip scan (?:for grouping )?on (\S+)(?: using (\S+))?/i.exec(L))) { n.op = 'range'; n.table = tbl(m[1]); n.key = m[2] || null; }
  else if ((m = /^(?:Covering )?index range scan on (\S+)(?: using (\S+))?/i.exec(L)) || (m = /^Index range scan \(Multi-Range Read\) on (\S+)(?: using (\S+))?/i.exec(L))) { n.op = 'range'; n.table = tbl(m[1]); n.key = m[2] || null; }
  else if ((m = /^(?:Covering )?index scan on (\S+)(?: using (\S+))?/i.exec(L))) { n.op = 'index_scan'; n.table = tbl(m[1]); n.key = m[2] || null; }
  else if ((m = /^Single-row (?:covering )?index lookup on (\S+)(?: using (\S+))?/i.exec(L))) { n.op = 'eq_ref'; n.table = tbl(m[1]); n.key = m[2] || null; }
  else if ((m = /^(?:Covering )?index lookup on (\S+)(?: using (\S+))?/i.exec(L)) || (m = /^Full-text index search on (\S+)(?: using (\S+))?/i.exec(L))) { n.op = 'ref'; n.table = tbl(m[1]); n.key = m[2] || null; }
  else if ((m = /^Constant row from (\S+)/i.exec(L))) { n.op = 'const'; n.table = tbl(m[1]); }
  else if ((m = /^Filter: (.*)$/i.exec(L))) { n.op = 'filter'; n.cond = m[1]; }
  else if ((m = /^Sort(?: row IDs)?(?: with duplicate removal)?:\s*(.*)$/i.exec(L))) { n.op = 'sort'; n.sortKeys = m[1]; }
  else if (/^(Temporary table|Aggregate using temporary table|Materialize)/i.test(L)) n.op = 'temp';
  else if ((m = /^Select #(\d+) \(subquery in ([^;)]+)(; dependent)?/i.exec(L))) { n.op = 'subquery'; n.dependent = !!m[3]; n.subNo = m[1]; }
  else if (/\bjoin\b|semijoin|antijoin/i.test(L)) { n.op = 'join'; n.hash = /hash/i.test(L); }
  else if ((m = /^Limit(?:\/Offset)?: (\d+)/i.exec(L))) { n.op = 'limit'; n.limit = Number(m[1]); }
  else if (/^(Group aggregate|Aggregate|Window|Stream results|Group \(no aggregates\))/i.test(L)) n.op = 'agg';
  else n.op = 'other';
}
function parseTree(s) {
  const roots = [], stack = [];
  for (const line of s.split('\n')) {
    const m = /^(\s*)->\s?(.*)$/.exec(line);
    if (!m) continue;
    const ind = m[1].length;
    const n = treeLineNode(m[2]);
    while (stack.length && stack[stack.length - 1].ind >= ind) stack.pop();
    if (stack.length) stack[stack.length - 1].n.children.push(n);
    else roots.push(n);
    stack.push({ind, n});
  }
  if (!roots.length) return null;
  return roots.length === 1 ? roots[0] : mk({op: 'block', raw: 'query', children: roots});
}

/* ---------- 計算：くり返し回数、読んだ行、時間 ---------- */
const ACCESS = new Set(['scan', 'index_scan', 'range', 'ref', 'eq_ref', 'const']);
function walk(n, f, parent, depth) { f(n, parent, depth || 0); n.children.forEach(c => walk(c, f, n, (depth || 0) + 1)); }
function flatten(rootN) { const a = []; walk(rootN, (n, p, d) => { n.parent = p || null; n.depth = d; a.push(n); }); return a; }

function computeLoops(n, loops) {
  if (n.estLoops === null) n.estLoops = loops;
  const L = n.estLoops;
  if (n.op === 'join' && !n.hash && n.children.length >= 2) {
    computeLoops(n.children[0], L);
    let acc = L * Math.max(1, outRows(n.children[0]) || 1);
    for (const c of n.children.slice(1)) { computeLoops(c, acc); }
  } else n.children.forEach(c => computeLoops(c, n.op === 'subquery' && n.dependent ? L * 1 : L));
}
function outRows(n) {
  if (n.estRows !== null) return n.estRows;
  for (const c of n.children) { const r = outRows(c); if (r !== null) return r; }
  return null;
}
/* その節の行数（合計）：実測があれば rows × loops、なければ推定 */
function totalRows(n) {
  if (n.actRows !== null && n.actLoops !== null) return n.actRows * n.actLoops;
  if (n.estRows !== null) return n.estRows * (n.estLoops || 1);
  return null;
}
function inclMs(n) { return n.actLast !== null && n.actLoops !== null ? n.actLast * n.actLoops : null; }

/* ---------- 読み取りの入口 ---------- */
function parsePlan(text, forced) {
  seq = 0;
  if (String(text || '').length > MAX_CHARS) return {ok: false, error: '長すぎます（' + MAX_CHARS.toLocaleString('en-US') + ' 文字まで）'};
  const s = clean(text);
  let fmt = forced && forced !== 'auto' ? forced : detect(text);
  if (fmt === 'empty') return {ok: false, error: 'EXPLAIN の出力を貼り付けてください'};
  let rootN = null;
  try {
    if (fmt === 'json') {
      let o;
      try { o = JSON.parse(s); } catch (e) { return {ok: false, error: 'JSON として読めませんでした（' + e.message + '）。FORMAT=JSON の出力を、最初の { から最後の } までそのまま貼ってください'}; }
      if (Array.isArray(o)) o = o[0];
      if (o && o.query_block) rootN = blockFromJson(o.query_block, false);
      else if (o && (o.operation || o.inputs)) { rootN = fromJson2(o); fmt = 'json2'; }
      else return {ok: false, error: 'FORMAT=JSON の形（query_block か operation）が見つかりませんでした'};
    } else if (fmt === 'tree') {
      rootN = parseTree(s);
      if (!rootN) return {ok: false, error: '「->」で始まる行が見つかりませんでした'};
    } else if (fmt === 'table' || fmt === 'tsv' || fmt === 'vertical') {
      const rows = fmt === 'table' ? rowsFromTable(s) : fmt === 'tsv' ? rowsFromTsv(s) : rowsFromVertical(s);
      if (!rows || !rows.length) return {ok: false, error: '表の見出し（id・select_type・table・type など）と行が見つかりませんでした'};
      rootN = treeFromRows(rows);
    } else {
      return {ok: false, error: '書式を見分けられませんでした。EXPLAIN の表、\\G の縦並び、FORMAT=JSON、FORMAT=TREE、EXPLAIN ANALYZE のどれかを、出力のまま貼ってください'};
    }
  } catch (e) {
    return {ok: false, error: '読み取りの途中で止まりました（' + e.message + '）'};
  }
  computeLoops(rootN, 1);
  const nodes = flatten(rootN);
  const hasActual = nodes.some(n => n.actRows !== null);
  if (fmt === 'tree' && hasActual) fmt = 'analyze';
  nodes.forEach(n => { n.label = labelOf(n); n.rowsTotal = totalRows(n); n.ms = inclMs(n); });
  nodes.forEach(n => {
    if (n.ms === null) return;
    const kids = n.children.reduce((a, c) => a + (c.ms || 0), 0);
    n.selfMs = Math.max(0, n.ms - kids);
  });
  const totalMs = rootN.ms !== null ? rootN.ms : (hasActual ? Math.max(0, ...nodes.map(n => n.ms || 0)) : null);
  return {ok: true, format: fmt, root: rootN, nodes, hasActual, totalMs};
}

function labelOf(n) {
  const t = n.table, k = n.key;
  switch (n.op) {
    case 'scan': return (t || '表') + ' を全件走査';
    case 'index_scan': return (t || '表') + ' を索引' + (k ? ' ' + k : '') + ' で全部読む';
    case 'range': return (t || '表') + ' を索引' + (k ? ' ' + k : '') + ' で範囲を読む';
    case 'ref': return (t || '表') + ' を索引' + (k ? ' ' + k : '') + ' で引く';
    case 'eq_ref': return (t || '表') + ' を索引' + (k ? ' ' + k : '') + ' で1行ずつ引く';
    case 'const': return (t || '表') + ' から1行だけ読む';
    case 'filter': return '条件で絞り込み';
    case 'sort': return '並べ替え（ファイルソート）';
    case 'temp': return '一時テーブル';
    case 'join': return n.hash ? '結合（ハッシュ結合）' : '結合（入れ子ループ）';
    case 'limit': return '先頭 ' + n.limit + ' 行だけ';
    case 'subquery': return 'サブクエリ #' + n.subNo + (n.dependent ? '（外側の行ごとに実行）' : '');
    case 'agg': return '集計';
    case 'block': return n.raw === 'query' ? 'クエリ全体' : n.raw.replace(/^SELECT/, 'SELECT') + (n.dependent ? '' : '');
    default: return n.raw || '処理';
  }
}

/* ---------- 条件・SQL の字句 ---------- */
const KW = new Set(['AND', 'OR', 'NOT', 'IN', 'IS', 'NULL', 'BETWEEN', 'LIKE', 'TRUE', 'FALSE', 'INTERVAL', 'DAY', 'HOUR', 'MINUTE', 'SECOND', 'MONTH', 'YEAR', 'WEEK', 'QUARTER',
  'CURRENT_DATE', 'CURRENT_TIMESTAMP', 'CURRENT_TIME', 'LOCALTIME', 'LOCALTIMESTAMP', 'UTC_DATE', 'UTC_TIMESTAMP', 'ASC', 'DESC', 'ESCAPE', 'BINARY', 'COLLATE', 'XOR', 'DIV', 'MOD', 'REGEXP', 'RLIKE', 'SOUNDS',
  'SELECT', 'FROM', 'WHERE', 'GROUP', 'BY', 'ORDER', 'HAVING', 'LIMIT', 'OFFSET', 'JOIN', 'INNER', 'LEFT', 'RIGHT', 'OUTER', 'CROSS', 'STRAIGHT_JOIN', 'NATURAL', 'ON', 'USING', 'AS', 'UNION', 'ALL', 'DISTINCT',
  'EXISTS', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'WINDOW', 'FOR', 'UPDATE', 'DELETE', 'SET', 'USE', 'FORCE', 'IGNORE', 'INDEX', 'KEY', 'PARTITION', 'LATERAL', 'WITH', 'INTO', 'LOCK', 'SHARE', 'MODE', 'EXPLAIN', 'ANALYZE', 'FORMAT']);
const isKw = (tk, w) => tk && tk.t === 'id' && !tk.q && tk.parts.length === 1 && tk.up === w;

function lex(src) {
  const s = String(src || '').replace(/<(?:cache|in_optimizer|exists|is_not_null_test|if)>/gi, '');
  const out = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '-' && s[i + 1] === '-' && (/\s/.test(s[i + 2] || ' '))) { while (i < s.length && s[i] !== '\n') i++; continue; }
    if (c === '#') { while (i < s.length && s[i] !== '\n') i++; continue; }
    if (c === '/' && s[i + 1] === '*') { const e = s.indexOf('*/', i + 2); i = e < 0 ? s.length : e + 2; continue; }
    if (c === "'" || c === '"') {
      let j = i + 1, v = '';
      while (j < s.length) {
        if (s[j] === '\\') { v += s[j + 1] || ''; j += 2; continue; }
        if (s[j] === c) { if (s[j + 1] === c) { v += c; j += 2; continue; } break; }
        v += s[j]; j++;
      }
      out.push({t: 'str', v}); i = j + 1; continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(s[i + 1] || ''))) {
      const m = /^(?:0x[0-9a-f]+|[0-9]*\.?[0-9]+(?:e[+-]?[0-9]+)?)/i.exec(s.slice(i));
      out.push({t: 'num', v: m[0]}); i += m[0].length; continue;
    }
    if (c === '`' || /[A-Za-z_$\u0080-\uffff]/.test(c)) {
      const parts = [];
      let q = false;
      for (;;) {
        if (s[i] === '`') {
          const e = s.indexOf('`', i + 1);
          parts.push(s.slice(i + 1, e < 0 ? s.length : e)); i = e < 0 ? s.length : e + 1; q = true;
        } else {
          const m = /^[A-Za-z0-9_$\u0080-\uffff]+/.exec(s.slice(i));
          if (!m) break;
          parts.push(m[0]); i += m[0].length;
        }
        if (s[i] === '.' && (s[i + 1] === '`' || /[A-Za-z_$\u0080-\uffff]/.test(s[i + 1] || ''))) { i++; continue; }
        break;
      }
      if (!parts.length) { i++; continue; }
      // _utf8mb4'abc' のような文字コード付きの文字列は、文字列として扱う
      if (parts.length === 1 && /^_[a-z0-9]+$/i.test(parts[0]) && (s[i] === "'" || s[i] === '"')) continue;
      out.push({t: 'id', parts, q, up: parts[parts.length - 1].toUpperCase()});
      continue;
    }
    if (c === '?' || c === '@' || c === ':') {
      const m = /^(?:\?|@@?[A-Za-z0-9_.$]+|:[A-Za-z_][A-Za-z0-9_]*)/.exec(s.slice(i));
      if (m) { out.push({t: 'param', v: m[0]}); i += m[0].length; continue; }
    }
    const op = /^(?:<=>|<>|!=|<=|>=|:=|\|\||&&|[=<>+\-*/%,();!|&^~])/.exec(s.slice(i));
    if (op) { out.push({t: op[0] === '(' || op[0] === ')' || op[0] === ',' || op[0] === ';' ? op[0] : 'op', v: op[0]}); i += op[0].length; continue; }
    i++;
  }
  return out;
}
function tokText(toks) {
  let out = '';
  toks.forEach((t, k) => {
    const v = t.t === 'str' ? "'" + t.v.replace(/'/g, "''") + "'" : t.t === 'id' ? t.parts.join('.') : t.v || t.t;
    const prev = toks[k - 1];
    // 関数名と「(」、「(」の直後、「)」「,」の直前には空白を入れない
    const tight = !prev || t.t === ')' || t.t === ',' || prev.t === '(' || (t.t === '(' && prev.t === 'id' && !KW.has(prev.up));
    out += (tight ? '' : ' ') + v;
  });
  return out;
}

/* 列の参照か（キーワードや関数名ではない識別子） */
function colRef(toks, k) {
  const tk = toks[k];
  if (!tk || tk.t !== 'id') return null;
  if (toks[k + 1] && toks[k + 1].t === '(') return null;
  if (tk.parts.length === 1 && !tk.q && KW.has(tk.up)) return null;
  const p = tk.parts;
  return {t: p.length >= 2 ? p[p.length - 2] : null, c: p[p.length - 1]};
}
function hasCol(toks) { for (let k = 0; k < toks.length; k++) if (colRef(toks, k)) return true; return false; }
function soleCol(toks) {
  let a = toks;
  while (a.length >= 3 && a[0].t === '(' && a[a.length - 1].t === ')' && wrapped(a)) a = a.slice(1, -1);
  return a.length === 1 ? colRef(a, 0) : null;
}
function wrapped(a) {
  let d = 0;
  for (let k = 0; k < a.length; k++) {
    if (a[k].t === '(') d++;
    else if (a[k].t === ')') { d--; if (d === 0 && k < a.length - 1) return false; }
  }
  return true;
}
function stripParens(a) { while (a.length >= 2 && a[0].t === '(' && a[a.length - 1].t === ')' && wrapped(a)) a = a.slice(1, -1); return a; }

/* AND でつながった条件を1つずつに分ける（OR を含むまとまりは1つのまま） */
function conjuncts(toks) {
  const a = stripParens(toks);
  const parts = [];
  let d = 0, cur = [], between = false, hasOr = false;
  for (const tk of a) {
    if (tk.t === '(') d++;
    if (tk.t === ')') d--;
    if (d === 0 && isKw(tk, 'BETWEEN')) between = true;
    if (d === 0 && (isKw(tk, 'AND') || (tk.t === 'op' && tk.v === '&&'))) {
      if (between) { between = false; cur.push(tk); continue; }
      parts.push(cur); cur = []; continue;
    }
    if (d === 0 && (isKw(tk, 'OR') || (tk.t === 'op' && tk.v === '||'))) hasOr = true;
    cur.push(tk);
  }
  parts.push(cur);
  if (parts.length === 1) {
    if (hasOr) return [{or: true, toks: a}];
    const inner = stripParens(a);
    if (inner.length !== a.length) return conjuncts(inner);
    return [{toks: a}];
  }
  return parts.filter(p => p.length).flatMap(p => conjuncts(p));
}

const CMP = new Set(['=', '<=>', '<', '>', '<=', '>=', '!=', '<>']);
const FLIP = {'<': '>', '>': '<', '<=': '>=', '>=': '<='};
/* 1つの条件を、索引に使える形かどうかで分類する */
function classify(part) {
  const text = tokText(part.toks);
  if (part.or) return {kind: 'or', text};
  const a = part.toks;
  let d = 0, at = -1, op = null;
  for (let k = 0; k < a.length; k++) {
    const tk = a[k];
    if (tk.t === '(') d++;
    else if (tk.t === ')') d--;
    else if (d === 0 && at < 0) {
      if (tk.t === 'op' && CMP.has(tk.v)) { at = k; op = tk.v; }
      else if (isKw(tk, 'IN') || isKw(tk, 'BETWEEN') || isKw(tk, 'LIKE') || isKw(tk, 'IS')) { at = k; op = tk.up; }
    }
  }
  if (at < 0) return {kind: 'other', text};
  let L = a.slice(0, at), R = a.slice(at + 1);
  let neg = false;
  if (L.length && isKw(L[L.length - 1], 'NOT')) { neg = true; L = L.slice(0, -1); }
  const lc = soleCol(L), rc = soleCol(R);
  const lWrap = !lc && hasCol(L), rWrap = !rc && hasCol(R);
  if (op === 'IS') {
    const not = isKw(R[0], 'NOT');
    if (lc && !not && isKw(R[R.length - 1], 'NULL')) return {kind: 'eq', col: lc, text, isnull: true};
    return {kind: 'other', text};
  }
  if (op === 'IN') {
    if (neg) return {kind: 'other', text};
    if (R.some(t => isKw(t, 'SELECT'))) return {kind: 'other', text};
    if (lc && !hasCol(R)) return {kind: 'in', col: lc, text};
    if (lWrap) return {kind: 'fn', text};
    return {kind: 'other', text};
  }
  if (op === 'BETWEEN') {
    if (neg) return {kind: 'other', text};
    if (lc && !hasCol(R)) return {kind: 'range', col: lc, text};
    if (lWrap) return {kind: 'fn', text};
    return {kind: 'other', text};
  }
  if (op === 'LIKE') {
    if (neg) return {kind: 'other', text};
    if (lc && R[0] && R[0].t === 'str') {
      if (/^[%_]/.test(R[0].v)) return {kind: 'lead', col: lc, text};
      return {kind: 'range', col: lc, text};
    }
    if (lc && !hasCol(R)) return {kind: 'range', col: lc, text};
    if (lWrap) return {kind: 'fn', text};
    return {kind: 'other', text};
  }
  // 比較演算子
  if (op === '!=' || op === '<>') return {kind: 'other', text};
  if (lc && rc) {
    if (op === '=' || op === '<=>') return {kind: 'join', col: lc, other: rc, text};
    return {kind: 'other', text};
  }
  let col = null, o = op;
  if (lc && !hasCol(R)) col = lc;
  else if (rc && !hasCol(L)) { col = rc; o = FLIP[op] || op; }
  if (col) return {kind: o === '=' || o === '<=>' ? 'eq' : 'range', col, text};
  if ((lWrap && !hasCol(R)) || (rWrap && !hasCol(L))) return {kind: 'fn', text};
  return {kind: 'other', text};
}
function parseCond(text) { return conjuncts(lex(text)).map(classify); }

/* ORDER BY / GROUP BY / Sort: の並び */
function parseOrderList(toks) {
  const items = [];
  let d = 0, cur = [];
  const push = () => {
    if (!cur.length) return;
    let desc = false, c = cur;
    if (isKw(c[c.length - 1], 'DESC')) { desc = true; c = c.slice(0, -1); }
    else if (isKw(c[c.length - 1], 'ASC')) c = c.slice(0, -1);
    const col = soleCol(c);
    items.push(col ? Object.assign({desc}, col) : {expr: tokText(c), desc});
    cur = [];
  };
  for (const tk of toks) {
    if (tk.t === '(') d++;
    if (tk.t === ')') d--;
    if (d === 0 && tk.t === ',') { push(); continue; }
    cur.push(tk);
  }
  push();
  return items;
}

/* ---------- SQL を読む（SELECT・UPDATE・DELETE の WHERE、FROM、ORDER BY、GROUP BY） ---------- */
const CLAUSE = ['FROM', 'WHERE', 'GROUP', 'HAVING', 'ORDER', 'LIMIT', 'WINDOW', 'UNION', 'FOR', 'SET', 'INTO', 'LOCK'];
function parseSql(sql) {
  let toks = lex(sql);
  const semi = toks.findIndex(t => t.t === ';');
  if (semi >= 0) toks = toks.slice(0, semi);
  const res = parseStmt(toks, 0);
  if (!res.ok) return res;
  // かっこの中の SELECT（サブクエリ）も読み、表の別名と条件を足す。並べ替えは外側の文のものだけを使う
  const subs = [];
  (function find(a) {
    for (let k = 0; k < a.length; k++) {
      if (a[k].t !== '(' || !isKw(a[k + 1], 'SELECT')) continue;
      let d = 0, j = k;
      for (; j < a.length; j++) { if (a[j].t === '(') d++; else if (a[j].t === ')') { d--; if (d === 0) break; } }
      subs.push(a.slice(k + 1, j));
      find(a.slice(k + 1, j));
      k = j;
    }
  })(toks.slice(res.start + 1));
  for (const sub of subs.slice(0, 20)) {
    const r = parseStmt(sub, 1);
    if (!r.ok) continue;
    for (const a of r.aliases) if (!Object.prototype.hasOwnProperty.call(res.tables, a)) { res.tables[a] = r.tables[a]; res.aliases.push(a); }
    res.conds.push(...r.conds.map(c => Object.assign(c, {from: 'sub'})));
  }
  return res;
}
function parseStmt(toks, depthLimit) {
  const res = {ok: false, tables: {}, aliases: [], conds: [], order: [], group: [], notes: [], start: 0};
  if (!toks.length) return res;
  let k = 0;
  while (k < toks.length && (isKw(toks[k], 'EXPLAIN') || isKw(toks[k], 'ANALYZE') || isKw(toks[k], 'FORMAT') || (toks[k].t === 'op' && toks[k].v === '=') || (toks[k].t === 'id' && /^(TREE|JSON|TRADITIONAL)$/.test(toks[k].up)))) k++;
  if (isKw(toks[k], 'WITH')) res.notes.push('WITH 句（共通テーブル式）の中は読み取りません');
  // 深さ0の句の位置
  const pos = {};
  let d = 0, first = null;
  for (let j = k; j < toks.length; j++) {
    const tk = toks[j];
    if (tk.t === '(') { d++; continue; }
    if (tk.t === ')') { d--; continue; }
    if (d !== 0 || tk.t !== 'id' || tk.parts.length !== 1 || tk.q) continue;
    if (!first && /^(SELECT|UPDATE|DELETE)$/.test(tk.up)) { first = tk.up; pos.START = j; continue; }
    if (CLAUSE.includes(tk.up) && pos[tk.up] === undefined) {
      if ((tk.up === 'GROUP' || tk.up === 'ORDER') && !isKw(toks[j + 1], 'BY')) continue;
      if (tk.up === 'FOR' && first !== 'SELECT') continue;
      pos[tk.up] = j;
      if (tk.up === 'UNION') break;
    }
  }
  if (!first) { res.notes.push('SELECT・UPDATE・DELETE の文として読めませんでした'); return res; }
  res.start = pos.START;
  const ends = Object.values(pos).concat([toks.length]).sort((x, y) => x - y);
  const seg = (name, skip) => {
    if (pos[name] === undefined) return [];
    const st = pos[name] + (skip || 1);
    const en = ends.find(e => e > pos[name]);
    return toks.slice(st, en);
  };
  let fromT = [];
  if (first === 'UPDATE') fromT = toks.slice(pos.START + 1, pos.SET !== undefined ? pos.SET : toks.length);
  else fromT = seg('FROM');
  readFrom(fromT, res);
  for (const c of conjuncts(seg('WHERE'))) res.conds.push(Object.assign(classify(c), {from: 'where'}));
  res.order = seg('ORDER', 2).length ? parseOrderList(seg('ORDER', 2)) : [];
  res.group = seg('GROUP', 2).length ? parseOrderList(seg('GROUP', 2).filter(t => !(isKw(t, 'WITH') || t.up === 'ROLLUP'))) : [];
  if (pos.UNION !== undefined && !depthLimit) res.notes.push('UNION のあとの SELECT は読み取りません');
  // 表名のない列：表が1つだけなら、その表の列とみなす
  const only = res.aliases.length === 1 ? res.aliases[0] : null;
  const fix = col => { if (col && !col.t && only) col.t = only; };
  res.conds.forEach(c => { fix(c.col); fix(c.other); });
  res.order.forEach(fix); res.group.forEach(fix);
  res.ok = true;
  return res;
}
function readFrom(toks, res) {
  let k = 0;
  const JOINW = new Set(['JOIN', 'INNER', 'LEFT', 'RIGHT', 'OUTER', 'CROSS', 'STRAIGHT_JOIN', 'NATURAL']);
  while (k < toks.length) {
    const tk = toks[k];
    if (tk.t === ',' || (tk.t === 'id' && !tk.q && tk.parts.length === 1 && JOINW.has(tk.up))) { k++; continue; }
    let name = null, derived = false;
    if (tk.t === '(') {
      let d = 0, j = k;
      for (; j < toks.length; j++) { if (toks[j].t === '(') d++; else if (toks[j].t === ')') { d--; if (d === 0) break; } }
      derived = true; k = j + 1;
    } else if (tk.t === 'id') { name = tk.parts[tk.parts.length - 1]; k++; }
    else { k++; continue; }
    if (isKw(toks[k], 'AS')) k++;
    let alias = null;
    if (toks[k] && toks[k].t === 'id' && (toks[k].q || !KW.has(toks[k].up))) { alias = toks[k].parts[0]; k++; }
    // 索引のヒント（USE INDEX (...) など）を飛ばす
    while (toks[k] && (isKw(toks[k], 'USE') || isKw(toks[k], 'FORCE') || isKw(toks[k], 'IGNORE'))) {
      while (toks[k] && toks[k].t !== '(') k++;
      let d = 0;
      for (; k < toks.length; k++) { if (toks[k].t === '(') d++; else if (toks[k].t === ')') { d--; if (d === 0) { k++; break; } } }
    }
    const a = alias || name;
    if (a && !derived) { res.tables[a] = name; res.aliases.push(a); }
    else if (a && derived) { res.tables[a] = null; res.aliases.push(a); }
    if (isKw(toks[k], 'ON')) {
      k++;
      const st = k;
      let d = 0;
      for (; k < toks.length; k++) {
        const t = toks[k];
        if (t.t === '(') d++; else if (t.t === ')') d--;
        else if (d === 0 && (t.t === ',' || (t.t === 'id' && !t.q && t.parts.length === 1 && JOINW.has(t.up)))) break;
      }
      for (const c of conjuncts(toks.slice(st, k))) res.conds.push(Object.assign(classify(c), {from: 'on'}));
    } else if (isKw(toks[k], 'USING')) {
      k++;
      const st = k;
      let d = 0;
      for (; k < toks.length; k++) { if (toks[k].t === '(') d++; else if (toks[k].t === ')') { d--; if (d === 0) { k++; break; } } }
      const prev = res.aliases[res.aliases.length - 2] || null;
      toks.slice(st, k).filter(t => t.t === 'id').forEach(t => res.conds.push({kind: 'join', col: {t: a, c: t.parts[0]}, other: {t: prev, c: t.parts[0]}, text: 'USING (' + t.parts[0] + ')', from: 'on'}));
    }
  }
}

/* ---------- 診断 ---------- */
const SEV = {bad: '要注意', mid: '注意', info: '参考'};
function within(n, op) { for (let p = n.parent; p; p = p.parent) if (p.op === op) return p; return null; }
function accessOrder(plan) {
  const order = [];
  walk(plan.root, n => { if (ACCESS.has(n.op) && n.table && !isVirtual(n.table)) order.push(n); });
  return order;
}

function analyze(plan, sqlText) {
  const findings = [];
  const sql = sqlText && String(sqlText).trim() ? parseSql(sqlText) : null;
  // クエリがあれば、計画に出ている別名を「表の名前（別名）」で見せる
  const disp = t => {
    if (!t || !sql || !sql.ok || !Object.prototype.hasOwnProperty.call(sql.tables, t)) return t;
    const r = sql.tables[t];
    return r && r !== t ? r + '（' + t + '）' : t;
  };
  const tidy = x => String(x).replace(/）\s+/g, '）');
  for (const n of plan.nodes) if (n.table && !isVirtual(n.table)) n.label = tidy(labelOf(Object.assign({}, n, {table: disp(n.table)})));
  const add = (sev, code, node, title, body, table) => findings.push({sev, code, node: node ? node.id : null, table: table || (node && node.table) || null, title: tidy(title), body: tidy(body)});
  const T = n => disp(n.table);
  const N = plan.nodes, act = plan.hasActual;
  const rootMs = plan.totalMs;
  const share = n => rootMs && n.ms !== null ? n.ms / rootMs : null;
  const pct = x => x === null ? '' : '（時間の ' + Math.round(x * 100) + '%）';
  const est = act ? '' : '（推定）';

  for (const n of N) {
    const rows = n.rowsTotal;
    const per = act && n.actRows !== null ? n.actRows : n.estRows;
    const loops = act && n.actLoops !== null ? n.actLoops : n.estLoops;
    if (n.never) continue;
    if (n.op === 'scan' && !isVirtual(n.table)) {
      const filt = n.parent && n.parent.op === 'filter' ? n.parent : null;
      let ratio = null;
      if (filt && filt.rowsTotal !== null && rows) ratio = filt.rowsTotal / rows;
      else if (n.filtered !== null) ratio = n.filtered / 100;
      const big = rows !== null && (rows >= 10000 || (loops > 1 && rows >= 1000));
      const sev = big ? 'bad' : rows !== null && rows >= 1000 ? 'mid' : 'info';
      let body = (per !== null ? fmtRows(per) + ' 行' + est + 'の表を' : '表を') + (loops > 1 ? ' ' + fmtInt(loops) + ' 回くり返して' : '') + '頭から最後まで読んでいます' + (loops > 1 && rows !== null ? '（合計 約 ' + fmtInt(rows) + ' 行）' : '') + pct(share(n)) + '。';
      if (ratio !== null && ratio < 0.5) body += 'そのうち条件に合うのは約 ' + (ratio < 0.001 ? '0.1% 未満' : Math.round(ratio * 1000) / 10 + '%') + 'です。';
      body += sev === 'info' ? '小さな表なので、今のところ問題になりにくい読み方です。' : 'WHERE や結合で絞る列に使える索引がないか、索引があっても使えない書き方になっている可能性があります。';
      add(sev, 'scan', n, T(n) + ' を全件読んでいます', body);
    }
    if (n.op === 'index_scan' && !isVirtual(n.table) && !within(n, 'limit')) {
      if (rows !== null && rows >= 10000) add('mid', 'index_scan', n, T(n) + ' の索引を端から端まで読んでいます',
        '索引' + (n.key ? ' ' + n.key : '') + ' を使っていますが、絞り込みではなく全部の読み出しです（約 ' + fmtInt(rows) + ' 行' + est + '）' + pct(share(n)) + '。並べ替えを省くためや、索引だけで足りる（カバリング）ために選ばれることがあります。WHERE の列から始まる索引があると、範囲だけを読めます。');
    }
    if (n.op === 'sort') {
      const r = n.rowsTotal !== null ? n.rowsTotal : outRows(n);
      const sev = r !== null && r >= 1000 ? 'mid' : 'info';
      add(sev, 'sort', n, '並べ替えを別に行っています',
        (r !== null ? '約 ' + fmtInt(r) + ' 行' + est + 'を' : '') + '読んだあとで並べ替えています' + pct(n.selfMs !== undefined ? share({ms: n.selfMs}) : null) + '（EXPLAIN では Using filesort と表示されます。ファイルを使うとは限らず、メモリで済むこともあります）。ORDER BY の列が、絞り込みに使う索引の続きに並んでいると、並べ替えを省ける場合があります。');
    }
    if (n.op === 'temp' && !(n.unionTemp)) {
      const r = outRows(n);
      add(r !== null && r >= 1000 ? 'mid' : 'info', 'temp', n, '一時テーブルを作っています',
        'GROUP BY・DISTINCT・UNION・サブクエリの結果をためるために、内部で一時テーブルを使っています' + (r !== null ? '（約 ' + fmtInt(r) + ' 行' + est + '）' : '') + '。行が多いとメモリに収まらず、ディスクに書き出されて遅くなります。GROUP BY の列を索引の順に並べると、一時テーブルなしで集計できる場合があります。');
    }
    if (act && (ACCESS.has(n.op) || n.op === 'filter') && n.estRows !== null && n.actRows !== null && !isVirtual(n.table)) {
      const e = n.estRows, a = n.actRows, hi = Math.max(e, a), lo = Math.max(Math.min(e, a), 1);
      if (hi >= 100 && hi / lo >= 10) add('mid', 'estimate', n, (n.table ? T(n) + ' の' : '') + '推定と実測が ' + fmtInt(hi / lo) + ' 倍ずれています',
        'オプティマイザは1回あたり ' + fmtRows(e) + ' 行と見込みましたが、実際は ' + fmtRows(a) + ' 行でした。統計が古い、値の偏りが大きいなどで見込みを外すと、結合の順番や索引の選び方を誤ることがあります。ANALYZE TABLE で統計を取り直す、偏りの大きい列にヒストグラムを作る（MySQL 8.0 以降の ANALYZE TABLE … UPDATE HISTOGRAM）などを試します。');
    }
    if (n.op === 'filter' && n.children[0] && !['scan'].includes(n.children[0].op)) {
      const inR = n.children[0].rowsTotal, outR = n.rowsTotal;
      if (inR !== null && outR !== null && inR >= 1000 && outR / inR <= 0.1) add('mid', 'filter', n, '読んだ行の多くを条件で捨てています',
        '約 ' + fmtInt(inR) + ' 行を読んで、条件に合ったのは約 ' + fmtInt(outR) + ' 行（' + (Math.round(outR / inR * 1000) / 10) + '%）です。今の索引では絞り切れていない条件があります：' + (n.cond || '') + '。その列も索引に含めると、読む行を減らせる場合があります。');
    }
    if ((n.op === 'subquery' || n.op === 'block') && n.dependent) {
      add('mid', 'dependent', n, '外側の行ごとにサブクエリをくり返しています',
        (n.actLoops !== null && n.actLoops > 1 ? fmtInt(n.actLoops) + ' 回実行されています。' : '') + '相関サブクエリ（DEPENDENT SUBQUERY）は、外側の1行ごとに実行されます。JOIN や EXISTS への書き換え、サブクエリ側の条件の列への索引で軽くなることがあります。');
    }
    if (n.extra && n.extra.some(x => /join buffer/i.test(x))) {
      add(rows !== null && rows >= 1000 ? 'mid' : 'info', 'join_buffer', n, T(n) + ' を結合するときに索引を使っていません',
        '結合の条件に使える索引がないため、行をメモリにためてまとめて突き合わせています（' + n.extra.find(x => /join buffer/i.test(x)).replace(/^Using /i, '') + '）。結合に使う列に索引があると、1行ずつ索引で引けるようになります。');
    }
    if (ACCESS.has(n.op) && n.op === 'scan' && n.possibleKeys && !n.key) {
      add('info', 'unused_key', n, T(n) + ' の索引の候補を使わなかった',
        '使えそうな索引（' + n.possibleKeys + '）がありますが、オプティマイザは全件読むほうが速いと判断しました。条件に合う行が多い、統計が古い、などが考えられます。');
    }
    if (n.extra && n.extra.some(x => /impossible where|no matching (min\/max )?row/i.test(x))) {
      add('info', 'impossible', n, '条件に合う行がないと分かっています', '「' + n.extra.find(x => /impossible where|no matching/i.test(x)) + '」：表を読む前に、結果が空だと判断されています。条件の書き間違いがないか確かめます。');
    }
  }

  // 条件の書き方（関数で包んだ列、前方が % の LIKE）
  const conds = condsFor(plan, sql);
  const seen = new Set();
  for (const c of conds) {
    if (seen.has(c.text)) continue;
    seen.add(c.text);
    if (c.kind === 'fn') add('mid', 'fn', null, '列を関数や計算で包んだ条件があります',
      c.text + '：列そのままではない式で比べているため、その列の索引で絞れません。列をそのまま残し、値の側を計算する形（例：DATE(列) = 日付 → 列 >= 日付 AND 列 < 翌日）にすると使えるようになります。MySQL 8.0.13 以降なら関数インデックスも選べます。');
    if (c.kind === 'lead') add('info', 'lead', null, '先頭が % の LIKE は索引で絞れません',
      c.text + '：途中一致は索引の並びを使えないため、全件を確かめることになります。前方一致にできないか、全文検索（FULLTEXT 索引）を使えないかを検討します。');
  }

  findings.sort((x, y) => ['bad', 'mid', 'info'].indexOf(x.sev) - ['bad', 'mid', 'info'].indexOf(y.sev));
  const counts = {bad: 0, mid: 0, info: 0};
  findings.forEach(f => counts[f.sev]++);
  const suggestions = suggest(plan, findings, sql, conds);
  return {findings, counts, suggestions, sql, headline: tidy(headline(plan, findings, disp))};
}

function condsFor(plan, sql) {
  if (sql && sql.ok) return sql.conds;
  const out = [];
  for (const n of plan.nodes) {
    if (!n.cond) continue;
    for (const c of parseCond(n.cond)) {
      // 計画の条件では、表名のない列は、その節（または下の表）の列とみなす
      const t = n.table || (n.children[0] && n.children[0].table) || null;
      if (c.col && !c.col.t) c.col.t = t;
      out.push(Object.assign(c, {from: 'plan'}));
    }
  }
  return out;
}

function headline(plan, findings, disp) {
  const top = findings[0];
  if (!top || top.sev === 'info') return findings.length ? '大きな問題は見つかりませんでした（参考の指摘が ' + findings.length + ' 件あります）' : '目立った問題は見つかりませんでした';
  const n = plan.nodes.find(x => x.id === top.node);
  if (top.code === 'scan' && n && plan.totalMs && n.ms !== null) {
    const p = n.ms / plan.totalMs;
    if (p >= 0.5) return disp(top.table) + ' の全件走査が、時間の ' + Math.round(p * 100) + '% を占めています';
  }
  return top.title;
}

/* ---------- 複合索引の候補 ---------- */
const sameCol = (a, b) => a && b && a.c.toLowerCase() === b.c.toLowerCase();
function ident(s) { return /^[A-Za-z_][A-Za-z0-9_$]*$/.test(s) ? s : '`' + String(s).replace(/`/g, '``') + '`'; }

function suggest(plan, findings, sql, conds) {
  const order = accessOrder(plan);
  const accessByAlias = new Map();
  order.forEach((n, k) => { if (!accessByAlias.has(n.table)) accessByAlias.set(n.table, {n, k}); });
  const real = a => sql && sql.ok && Object.prototype.hasOwnProperty.call(sql.tables, a) ? sql.tables[a] : a;
  // 並べ替え：SQL の ORDER BY（なければ GROUP BY）、なければ計画の Sort: の並び
  let sortCols = [];
  if (sql && sql.ok) sortCols = sql.order.length ? sql.order : sql.group;
  else {
    const s = plan.nodes.find(n => n.op === 'sort' && n.sortKeys);
    if (s) sortCols = parseOrderList(lex(s.sortKeys));
  }
  const sortTable = sortCols.length && sortCols.every(c => !c.expr && c.t && c.t === sortCols[0].t) ? sortCols[0].t : null;
  const hasSortFinding = findings.some(f => f.code === 'sort' || f.code === 'temp');

  const targets = [];
  for (const f of findings) {
    if (!['scan', 'index_scan', 'filter', 'join_buffer'].includes(f.code) || f.sev === 'info' && f.code !== 'join_buffer') continue;
    let t = f.table;
    if (!t && f.code === 'filter') { const n = plan.nodes.find(x => x.id === f.node); t = n && n.children[0] && n.children[0].table; }
    if (t && !targets.includes(t)) targets.push(t);
  }
  if (hasSortFinding && sortTable && !targets.includes(sortTable)) targets.push(sortTable);

  const out = [], skipped = [];
  for (const t of targets) {
    const mine = conds.filter(c => c.col && c.col.t && c.col.t === t);
    const acc = accessByAlias.get(t);
    const inner = acc ? acc.k > 0 : false;
    const cols = [], why = [];
    const addCol = (c, desc) => { if (!cols.some(x => sameCol(x, c))) { cols.push({c: c.c, desc: !!desc}); return true; } return false; };
    const eqs = mine.filter(c => c.kind === 'eq'), ins = mine.filter(c => c.kind === 'in'), ranges = mine.filter(c => c.kind === 'range');
    eqs.forEach(c => addCol(c.col) && why.push(c.col.c + '：等号で絞る（' + c.text + '）'));
    ins.forEach(c => addCol(c.col) && why.push(c.col.c + '：IN で絞る（' + c.text + '）'));
    // 結合の列（あとから読まれる側の表だけ）
    const joins = conds.filter(c => c.kind === 'join' && ((c.col && c.col.t === t) || (c.other && c.other.t === t)));
    if (inner) joins.forEach(c => { const me = c.col.t === t ? c.col : c.other; if (addCol(me)) why.push(me.c + '：結合の条件（' + c.text + '）'); });
    const notes = [];
    const wantSort = hasSortFinding && sortTable === t && sortCols.length && !inner;
    const rangeCol = ranges[0] ? ranges[0].col : null;
    if (wantSort && !ins.length && (!rangeCol || sameCol(rangeCol, sortCols[0]))) {
      const dirs = sortCols.map(c => c.desc);
      const mixed = dirs.some(x => x !== dirs[0]);
      sortCols.forEach(c => { if (addCol(c, mixed && c.desc)) why.push(c.c + '：並べ替えの列（' + (c.desc ? '降順' : '昇順') + '）'); });
      notes.push('並べ替えの列を最後に置いたので、並べ替え（ファイルソート）も省ける可能性があります。');
      if (mixed) notes.push('昇順と降順が混ざっているため、降順の列に DESC を付けています（降順の索引は MySQL 8.0 以降で使えます）。');
      if (rangeCol && !cols.some(x => sameCol(x, rangeCol))) addCol(rangeCol);
    } else if (rangeCol) {
      addCol(rangeCol);
      why.push(rangeCol.c + '：範囲で絞る（' + ranges[0].text + '）。範囲の列は1つだけ、等号の列の後ろに置きます');
      if (ranges.length > 1) notes.push('範囲の条件がほかにもありますが（' + ranges.slice(1).map(r => r.col.c).join('、') + '）、複合索引で範囲に使えるのは基本的に1列までなので入れていません。');
      if (wantSort) notes.push('範囲の条件があるため、並べ替えまでは省けない見込みです。');
    } else if (wantSort && ins.length) notes.push('IN の条件があるため、並べ替えまでは省けない見込みです。');
    if (!cols.length) { skipped.push(t); continue; }
    // すでに同じ並びで始まる索引を使っているなら出さない
    if (acc && acc.n.keyParts && cols.every((c, k) => acc.n.keyParts[k] && acc.n.keyParts[k].toLowerCase() === c.c.toLowerCase())) continue;
    const name = real(t) || t;
    const iname = ('idx_' + cols.map(c => c.c).join('_')).replace(/[^A-Za-z0-9_$]/g, '_').slice(0, 64);
    const ddl = 'ALTER TABLE ' + ident(name) + '\n  ADD INDEX ' + ident(iname) + ' (' + cols.map(c => ident(c.c) + (c.desc ? ' DESC' : '')).join(', ') + ');';
    if (!(sql && sql.ok) || name === t && sql && sql.ok && sql.tables[t] === undefined) notes.push('表の名前は計画に出ている名前です（別名のことがあります）。元のクエリも貼ると、別名を表の名前に直します。');
    if (cols.length > 1 && eqs.length + ins.length > 1) notes.push('等号の列どうしの順番は、このクエリの速さにはほとんど影響しません。ほかのクエリでも使いやすい順に入れ替えてかまいません。');
    out.push({table: name, alias: t, cols, ddl, why, notes});
  }
  return {list: out, skipped, sortTable, usedSql: !!(sql && sql.ok)};
}

/* ---------- 改善前後の比較 ---------- */
function summary(plan) {
  const acc = plan.nodes.filter(n => ACCESS.has(n.op) && n.table && !isVirtual(n.table));
  const reads = acc.reduce((a, n) => a + (n.rowsTotal || 0), 0);
  return {reads, ms: plan.totalMs, acc};
}
function compare(a, b) {
  const A = summary(a.plan), B = summary(b.plan);
  const tables = [];
  const key = n => n.table;
  for (const n of A.acc.concat(B.acc)) if (!tables.includes(key(n))) tables.push(key(n));
  const rows = tables.map(t => {
    const x = A.acc.filter(n => n.table === t), y = B.acc.filter(n => n.table === t);
    const sum = arr => arr.length ? arr.reduce((s, n) => s + (n.rowsTotal || 0), 0) : null;
    const ms = arr => arr.length && arr.every(n => n.ms !== null) ? arr.reduce((s, n) => s + n.ms, 0) : null;
    return {table: t, before: x.map(n => n.label).join('・') || 'なし', after: y.map(n => n.label).join('・') || 'なし', readsBefore: sum(x), readsAfter: sum(y), msBefore: ms(x), msAfter: ms(y)};
  });
  const fk = f => f.code + ':' + (f.table || '');
  const kb = new Set(b.result.findings.filter(f => f.sev !== 'info').map(fk));
  const ka = new Set(a.result.findings.filter(f => f.sev !== 'info').map(fk));
  const solved = a.result.findings.filter(f => f.sev !== 'info' && !kb.has(fk(f)));
  const added = b.result.findings.filter(f => f.sev !== 'info' && !ka.has(fk(f)));
  let head;
  if (A.ms !== null && B.ms !== null && A.ms > 0) {
    const r = B.ms / A.ms;
    head = r < 0.95 ? '時間が ' + fmtMs(A.ms) + ' から ' + fmtMs(B.ms) + ' に減りました' : r > 1.05 ? '時間が ' + fmtMs(A.ms) + ' から ' + fmtMs(B.ms) + ' に増えました' : '時間はほぼ変わりません（' + fmtMs(A.ms) + ' → ' + fmtMs(B.ms) + '）';
  } else if (A.reads > 0 && B.reads > 0) {
    head = B.reads < A.reads * 0.95 ? '読む行の目安が ' + fmtInt(A.reads) + ' から ' + fmtInt(B.reads) + ' に減りました' : B.reads > A.reads * 1.05 ? '読む行の目安が ' + fmtInt(A.reads) + ' から ' + fmtInt(B.reads) + ' に増えました' : '読む行の目安はほぼ変わりません';
  } else head = '2つの計画を並べました';
  return {before: A, after: B, rows, solved, added, headline: head};
}

/* 計画を読んで診断までまとめて行う */
function run(text, opts) {
  const o = opts || {};
  const plan = parsePlan(text, o.format);
  if (!plan.ok) return plan;
  const result = analyze(plan, o.sql || '');
  return {ok: true, plan, result};
}

const API = {MAX_CHARS, clean, detect, parsePlan, analyze, parseSql, parseCond, lex, compare, run, fmtInt, fmtRows, fmtMs, FORMAT_JA, SEV, ACCESS};
if (typeof module !== 'undefined' && module.exports) module.exports = API;
else root.KeikakuPlan = API;
})(typeof window !== 'undefined' ? window : this);
