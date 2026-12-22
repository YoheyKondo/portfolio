// ケイカクヨミの読み取りと診断 (assets/plan.js) のテスト。node --test keikaku-yomi/tests/ で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const P = require('../assets/plan.js')
const S = require('../assets/samples.js')

const codes = (r) => r.result.findings.map((f) => [f.sev, f.code, f.table])
const ddl = (r) => r.result.suggestions.list.map((s) => s.ddl.replace(/\s+/g, ' '))

test('5つの書式を、貼った文字から見分ける', () => {
  assert.equal(P.detect(S.TABLE), 'table')
  assert.equal(P.detect(S.VERTICAL), 'vertical')
  assert.equal(P.detect(S.JSON1), 'json')
  assert.equal(P.detect(S.TREE_BEFORE), 'tree')
  assert.equal(P.detect('id\tselect_type\ttable\ttype\n1\tSIMPLE\tt\tALL'), 'tsv')
  assert.equal(P.detect(''), 'empty')
  assert.equal(P.detect('こんにちは'), 'unknown')
})

test('mysql クライアントの枠や「EXPLAIN:」の見出しが付いたままでも読める', () => {
  const boxed = '+----------+\n| EXPLAIN |\n+----------+\n| -> Table scan on t  (cost=10 rows=100)\n |\n+----------+\n1 row in set (0.00 sec)'
  const r1 = P.parsePlan(boxed)
  assert.equal(r1.ok, true)
  assert.equal(r1.root.op, 'scan')
  assert.equal(r1.root.estRows, 100)
  const g = '*************************** 1. row ***************************\nEXPLAIN: -> Filter: (t.a = 1)  (cost=10 rows=10)\n    -> Table scan on t  (cost=10 rows=100)\n'
  const r2 = P.parsePlan(g)
  assert.equal(r2.format, 'tree')
  assert.equal(r2.root.op, 'filter')
  assert.equal(r2.root.children[0].table, 't')
})

test('EXPLAIN ANALYZE の行数・くり返し・時間を読み、処理だけの時間を引き算で出す', () => {
  const r = P.parsePlan(S.TREE_BEFORE)
  assert.equal(r.format, 'analyze')
  assert.equal(r.hasActual, true)
  assert.equal(r.totalMs, 838)
  const scan = r.nodes.find((n) => n.op === 'scan')
  assert.deepEqual([scan.table, scan.estRows, scan.actRows, scan.actLoops, scan.ms], ['o', 812400, 812400, 1, 640])
  const look = r.nodes.find((n) => n.op === 'ref')
  assert.deepEqual([look.table, look.key, look.rowsTotal], ['i', 'idx_order_id', 3720])
  const filt = r.nodes.find((n) => n.op === 'filter')
  assert.equal(filt.selfMs, 140)
  assert.equal(r.root.op, 'sort')
  assert.equal(r.root.sortKeys, 'o.created_at DESC')
  // 実行されなかった処理
  const never = P.parsePlan('-> Filter: (t.a = 1)  (cost=1 rows=1) (never executed)')
  assert.equal(never.root.never, true)
})

test('表形式：前の表の「行数 × filtered」をくり返し回数とし、join buffer の表は1回読みとみなす', () => {
  const r = P.parsePlan(S.TABLE)
  const [o, i] = r.nodes.filter((n) => n.op === 'scan')
  assert.deepEqual([o.table, o.estLoops, o.rowsTotal], ['o', 1, 812400])
  assert.deepEqual([i.table, i.estLoops, i.rowsTotal], ['i', 1, 98000])
  // Using temporary・Using filesort は結合の上の処理として並べる
  assert.deepEqual(r.root.children.map((n) => n.op), ['sort'])
  assert.equal(r.root.children[0].children[0].op, 'temp')
  const nl = P.parsePlan('| id | select_type | table | type | key | rows | filtered | Extra |\n| 1 | SIMPLE | a | ALL | NULL | 100 | 50.00 | NULL |\n| 1 | SIMPLE | b | ref | k | 3 | 100.00 | NULL |')
  const b = nl.nodes.find((n) => n.table === 'b')
  assert.equal(b.estLoops, 50)
  assert.equal(b.rowsTotal, 150)
})

test('\\G の縦並び：相関サブクエリの表は、外側の行の数だけくり返すとみなす', () => {
  const r = P.parsePlan(S.VERTICAL)
  const o = r.nodes.find((n) => n.table === 'o')
  assert.equal(o.estLoops, 52000)
  assert.equal(r.nodes.find((n) => n.op === 'block' && n.dependent).selectType, 'DEPENDENT SUBQUERY')
})

test('FORMAT=JSON（形式バージョン1）の並べ替え・入れ子ループ・使った索引の列を読む', () => {
  const r = P.parsePlan(S.JSON1)
  assert.equal(r.format, 'json')
  const sort = r.nodes.find((n) => n.op === 'sort')
  assert.ok(sort)
  const p = r.nodes.find((n) => n.table === 'p')
  assert.deepEqual([p.op, p.key, p.keyParts, p.estRows, p.filtered], ['ref', 'idx_category_id', ['category_id'], 4200, 33])
  assert.match(p.cond, /between 1000 and 3000/)
  const s = r.nodes.find((n) => n.table === 's')
  assert.deepEqual([s.op, s.estLoops], ['eq_ref', 1386])
})

test('FORMAT=JSON（形式バージョン2）は operation の文と inputs をたどる', () => {
  const j = JSON.stringify({
    query: 'select ...', operation: 'Filter: (t.a = 5)', access_type: 'filter', condition: '(t.a = 5)', estimated_rows: 10, actual_rows: 12, actual_loops: 1, actual_first_row_ms: 0.1, actual_last_row_ms: 50,
    inputs: [{ operation: 'Table scan on t', access_type: 'table', table_name: 't', estimated_rows: 50000, actual_rows: 50000, actual_loops: 1, actual_first_row_ms: 0.05, actual_last_row_ms: 40 }],
  })
  const r = P.run(j)
  assert.equal(r.plan.format, 'json2')
  assert.equal(r.plan.totalMs, 50)
  assert.deepEqual(r.plan.nodes.map((n) => n.op), ['filter', 'scan'])
  assert.deepEqual(codes(r)[0], ['bad', 'scan', 't'])
})

test('全件走査・並べ替え・一時テーブル・join buffer・相関サブクエリ・関数で包んだ列を指摘する', () => {
  assert.deepEqual(codes(P.run(S.TREE_BEFORE, { sql: S.SQL_ORDERS })), [['bad', 'scan', 'o'], ['mid', 'sort', null]])
  assert.deepEqual(codes(P.run(S.TABLE, { sql: S.SQL_TABLE })), [
    ['bad', 'scan', 'o'], ['bad', 'scan', 'i'], ['mid', 'sort', null], ['mid', 'temp', null], ['mid', 'join_buffer', 'i'],
  ])
  assert.deepEqual(codes(P.run(S.VERTICAL, { sql: S.SQL_VERTICAL })), [
    ['bad', 'scan', 'c'], ['bad', 'scan', 'o'], ['mid', 'dependent', null], ['mid', 'fn', null],
  ])
  // 小さな表の全件走査は「参考」にとどめる
  assert.deepEqual(codes(P.run('-> Table scan on t  (cost=1 rows=20)')), [['info', 'scan', 't']])
})

test('推定と実測が10倍以上ずれた処理と、読んだ行の大半を捨てる絞り込みを指摘する', () => {
  const t = `-> Filter: (o.created_at >= '2026-01-01')  (cost=900 rows=120) (actual time=0.1..90 rows=300 loops=1)
    -> Index lookup on o using idx_shop_id (shop_id=3)  (cost=900 rows=200) (actual time=0.05..80 rows=45000 loops=1)`
  const r = P.run(t)
  const est = r.result.findings.find((f) => f.code === 'estimate')
  assert.equal(est.table, 'o')
  assert.match(est.title, /225 倍/)
  const fil = r.result.findings.find((f) => f.code === 'filter')
  assert.equal(fil.sev, 'mid')
  assert.match(fil.body, /45,000 行を読んで.*300 行/)
})

test('条件を、索引に使える形かどうかで分ける', () => {
  const k = (s) => P.parseCond(s).map((c) => [c.kind, c.col ? (c.col.t ? c.col.t + '.' : '') + c.col.c : null])
  assert.deepEqual(k("o.a = 1 AND 5 > o.b AND o.c BETWEEN 1 AND 9 AND o.d IN (1, 2) AND o.e LIKE 'ab%' AND o.f LIKE '%ab' AND o.g IS NULL"), [
    ['eq', 'o.a'], ['range', 'o.b'], ['range', 'o.c'], ['in', 'o.d'], ['range', 'o.e'], ['lead', 'o.f'], ['eq', 'o.g'],
  ])
  assert.deepEqual(k("DATE(o.created_at) = '2026-12-01' AND o.x + 1 = 3 AND o.id = i.order_id AND (o.a = 1 OR o.b = 2) AND o.s <> 3 AND o.t NOT IN (1)"), [
    ['fn', null], ['fn', null], ['join', 'o.id'], ['or', null], ['other', null], ['other', null],
  ])
  // 計画の条件（バッククォート・データベース名・文字コード付きの文字列）
  assert.deepEqual(k("((`shop`.`o`.`status` = _utf8mb4'shipped') and (`shop`.`o`.`created_at` > <cache>((now() - interval 7 day))))"), [['eq', 'o.status'], ['range', 'o.created_at']])
})

test('SQL から別名・結合の条件・サブクエリの条件・並べ替えの向きを読む', () => {
  const s = P.parseSql(`SELECT c.id FROM shop.customers AS c LEFT JOIN orders o USE INDEX (idx_x) ON o.customer_id = c.id
    JOIN points p USING (customer_id)
    WHERE c.pref = 'Kanagawa' AND EXISTS (SELECT 1 FROM coupons k WHERE k.customer_id = c.id AND used = 0)
    ORDER BY c.created_at DESC, c.id;`)
  assert.equal(s.ok, true)
  assert.deepEqual(s.tables, { c: 'customers', o: 'orders', p: 'points', k: 'coupons' })
  assert.deepEqual(s.order, [{ t: 'c', c: 'created_at', desc: true }, { t: 'c', c: 'id', desc: false }])
  const kinds = s.conds.filter((c) => c.col).map((c) => c.kind + ':' + c.col.t + '.' + c.col.c)
  assert.deepEqual(kinds, ['join:o.customer_id', 'join:p.customer_id', 'eq:c.pref', 'join:k.customer_id', 'eq:k.used'])
  // 表が1つなら、表名のない列もその表の列とみなす
  const one = P.parseSql('DELETE FROM logs WHERE created_at < NOW() - INTERVAL 30 DAY')
  assert.deepEqual(one.conds.map((c) => [c.kind, c.col]), [['range', { t: 'logs', c: 'created_at' }]])
})

test('索引の候補：等号の列、結合の列、並べ替えの列（範囲があれば範囲の列）の順に並べる', () => {
  assert.deepEqual(ddl(P.run(S.TREE_BEFORE, { sql: S.SQL_ORDERS })), ['ALTER TABLE orders ADD INDEX idx_shop_id_status_created_at (shop_id, status, created_at);'])
  assert.deepEqual(ddl(P.run(S.JSON1, { sql: S.SQL_JSON1 })), ['ALTER TABLE products ADD INDEX idx_category_id_price (category_id, price);'])
  assert.deepEqual(ddl(P.run(S.TABLE, { sql: S.SQL_TABLE })), ['ALTER TABLE orders ADD INDEX idx_created_at (created_at);', 'ALTER TABLE order_items ADD INDEX idx_order_id (order_id);'])
  assert.deepEqual(ddl(P.run(S.VERTICAL, { sql: S.SQL_VERTICAL })), ['ALTER TABLE orders ADD INDEX idx_customer_id (customer_id);'])
  // 昇順と降順が混ざった並べ替えには DESC を付ける
  const mixed = P.run('-> Sort: t.a, t.b DESC  (cost=1 rows=5000)\n    -> Filter: (t.k = 1)  (cost=1 rows=5000)\n        -> Table scan on t  (cost=1 rows=90000)')
  assert.deepEqual(ddl(mixed), ['ALTER TABLE t ADD INDEX idx_k_a_b (k, a, b DESC);'])
  // 範囲の条件が並べ替えの列と違えば、並べ替えまでは省けない
  const rng = P.run(S.TREE_BEFORE, { sql: "SELECT * FROM orders o JOIN order_items i ON i.order_id = o.id WHERE o.shop_id = 17 AND o.total > 100 ORDER BY o.created_at DESC" })
  assert.deepEqual(ddl(rng), ['ALTER TABLE orders ADD INDEX idx_shop_id_total (shop_id, total);'])
  assert.ok(rng.result.suggestions.list[0].notes.some((n) => /並べ替えまでは省けない/.test(n)))
})

test('クエリがあれば、計画の別名を「表の名前（別名）」で見せる', () => {
  const r = P.run(S.TREE_BEFORE, { sql: S.SQL_ORDERS })
  assert.equal(r.result.headline, 'orders（o）の全件走査が、時間の 76% を占めています')
  assert.equal(r.result.findings[0].title, 'orders（o）を全件読んでいます')
  assert.equal(r.plan.nodes.find((n) => n.op === 'ref').label, 'order_items（i）を索引 idx_order_id で引く')
  // クエリがなければ計画の名前のまま
  assert.equal(P.run(S.TREE_BEFORE).result.findings[0].title, 'o を全件読んでいます')
})

test('クエリがないときは計画の条件と別名で考え、そのことを書き添える', () => {
  const r = P.run(S.TREE_BEFORE)
  assert.equal(r.result.suggestions.usedSql, false)
  assert.deepEqual(ddl(r), ['ALTER TABLE o ADD INDEX idx_shop_id_status_created_at (shop_id, status, created_at);'])
  assert.ok(r.result.suggestions.list[0].notes.some((n) => /別名のことがあります/.test(n)))
})

test('同じ列から始まる索引をすでに使っているときは、候補に出さない', () => {
  const j = JSON.stringify({ query_block: { select_id: 1, table: { table_name: 'x', access_type: 'index', key: 'idx_a', used_key_parts: ['a'], rows_examined_per_scan: 90000, filtered: '100.00', attached_condition: '(`x`.`a` = 1)' } } })
  const r = P.run(j)
  assert.equal(r.result.findings[0].code, 'index_scan')
  assert.deepEqual(r.result.suggestions.list, [])
})

test('前後の比較で、時間・読む行・なくなった指摘を出す', () => {
  const c = P.compare(P.run(S.TREE_BEFORE), P.run(S.TREE_AFTER))
  assert.equal(c.headline, '時間が 838 ms から 28 ms に減りました')
  assert.equal(c.before.reads, 816120)
  assert.equal(c.after.reads, 4960)
  assert.deepEqual(c.solved.map((f) => f.code), ['scan', 'sort'])
  assert.deepEqual(c.added, [])
  assert.deepEqual(c.rows.map((x) => x.table), ['o', 'i'])
})

test('読めない入力は、止まらずに日本語の理由を返す', () => {
  assert.match(P.run('').error, /貼り付けて/)
  assert.match(P.run('{"a":').error, /JSON として読めません/)
  assert.match(P.run('{"a":1}').error, /query_block/)
  assert.match(P.run('ふつうの文章').error, /見分けられません/)
  assert.match(P.run('x'.repeat(P.MAX_CHARS + 1)).error, /長すぎます/)
  assert.match(P.run('| a | b |', { format: 'table' }).error, /見出し/)
})

test('時間と行数を読みやすく整える', () => {
  assert.equal(P.fmtMs(0.0234), '0.02 ms')
  assert.equal(P.fmtMs(27.8), '28 ms')
  assert.equal(P.fmtMs(1834), '1.83 秒')
  assert.equal(P.fmtRows(0.5), '0.5')
  assert.equal(P.fmtRows(812400), '812,400')
})
