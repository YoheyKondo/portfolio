// トメドキ予報の SQL の分解 (assets/sql.js) のテスト。node --test tomedoki-yoho/tests/ で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const S = require('../assets/sql.js')

test('文字列・コメント・関数本体の中の「;」では文を分けない', () => {
  const sql = "SELECT 'a;b';\n-- c;d\nDO $$ BEGIN RAISE NOTICE 'x;y'; END $$;\n/* e; /* 入れ子; */ f; */ SELECT 1;"
  const st = S.splitStatements(sql, 'pg')
  assert.equal(st.length, 3)
  assert.match(st[1].text, /^DO \$\$/)
  assert.equal(st[2].text, 'SELECT 1')
  assert.equal(st[2].line, 4)
})

test('文の始まりの行は、前の空行やコメントの行を飛ばして数える', () => {
  const st = S.splitStatements('SELECT 1;\n\n-- 説明\nALTER TABLE t ADD COLUMN a int;\n', 'pg')
  assert.deepEqual(st.map((s) => s.line), [1, 4])
})

test('MySQL の # のコメント・バッククォート・DELIMITER を扱う', () => {
  const sql = "# 説明;\nALTER TABLE `a;b` ADD COLUMN c INT;\nDELIMITER //\nCREATE PROCEDURE p() BEGIN SELECT 1; SELECT 2; END //\nDELIMITER ;\nSELECT 3;"
  const st = S.splitStatements(sql, 'mysql')
  assert.equal(st.length, 3)
  assert.match(st[0].text, /`a;b`/)
  assert.match(st[1].text, /^CREATE PROCEDURE/)
  assert.equal(st[2].text, 'SELECT 3')
})

test('MySQL の文字列の中のバックスラッシュで、引用の終わりを読み違えない', () => {
  const st = S.splitStatements("INSERT INTO t VALUES ('a\\';b');SELECT 1;", 'mysql')
  assert.equal(st.length, 2)
})

test('語に分けると、キーワードは大文字、引用した名前は引用を外して返す', () => {
  const tk = S.tokenize('alter table "Order Items" add column note text', 'pg')
  assert.deepEqual(tk.map((t) => t.u), ['ALTER', 'TABLE', 'Order Items', 'ADD', 'COLUMN', 'NOTE', 'TEXT'])
  assert.equal(tk[2].t, 'id')
})

test('修飾つきの名前は、最後の部分を表の名前として読む', () => {
  const tk = S.tokenize('public.Orders x', 'pg')
  const n = S.readName(tk, 0, 'pg')
  assert.equal(n.name, 'orders')
  assert.equal(n.full, 'public.orders')
  assert.equal(n.next, 3)
})

test('括弧の深さ 0 の「,」だけで分ける', () => {
  const parts = S.splitTop(S.tokenize('ADD COLUMN a numeric(10,2), DROP COLUMN b', 'pg'))
  assert.equal(parts.length, 2)
})
