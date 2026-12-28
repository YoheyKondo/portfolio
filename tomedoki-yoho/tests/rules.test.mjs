// トメドキ予報の判定 (assets/rules.js) のテスト。node --test tomedoki-yoho/tests/ で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const R = require('../assets/rules.js')
const { V } = R

const pg = (sql, version = 17, rows = {}) => R.analyze({ dialect: 'pg', version, sql, rows })
const my = (sql, version = 80400, rows = {}) => R.analyze({ dialect: 'mysql', version, sql, rows })
const one = (r) => r.items.filter((it) => it.kind !== 'control' && it.kind !== 'setting')[0]

test('空の入力や長すぎる入力は、理由を添えて判定しない', () => {
  assert.equal(pg('  ').ok, false)
  assert.match(pg('x'.repeat(300001)).error, /長すぎ/)
})

test('PostgreSQL: 既定値なしの列の追加は全て停止だが一瞬', () => {
  const it = one(pg('ALTER TABLE orders ADD COLUMN note text;'))
  assert.equal(it.verdict, V.ALL)
  assert.equal(it.time, 'instant')
  assert.equal(it.lock, 'ACCESS EXCLUSIVE')
})

test('PostgreSQL: 呼ぶたびに変わる既定値の列は表を書き直し、分けて足す案を出す', () => {
  const it = one(pg('ALTER TABLE orders ADD COLUMN token uuid DEFAULT gen_random_uuid();'))
  assert.equal(it.time, 'rewrite')
  assert.ok(it.fixes.some((f) => /分ける/.test(f.title)))
})

test('PostgreSQL: 変わらない既定値は 11 から書き直さないが、10 では書き直す', () => {
  const sql = 'ALTER TABLE orders ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();'
  assert.equal(one(pg(sql, 11)).time, 'instant')
  assert.equal(one(pg(sql, 10)).time, 'rewrite')
})

test('PostgreSQL: serial・識別列・保存する生成列は書き直す。18 からの仮想の生成列は書き直さない', () => {
  assert.equal(one(pg('ALTER TABLE t ADD COLUMN n bigserial;')).time, 'rewrite')
  assert.equal(one(pg('ALTER TABLE t ADD COLUMN n int GENERATED ALWAYS AS IDENTITY;')).time, 'rewrite')
  assert.equal(one(pg('ALTER TABLE t ADD COLUMN n int GENERATED ALWAYS AS (a * 2) STORED;')).time, 'rewrite')
  assert.equal(one(pg('ALTER TABLE t ADD COLUMN n int GENERATED ALWAYS AS (a * 2);', 18)).time, 'instant')
})

test('PostgreSQL: CONCURRENTLY なしの索引は書き込み停止、ありは止めない', () => {
  const a = one(pg('CREATE INDEX idx ON orders (customer_id);'))
  assert.equal(a.verdict, V.WRITE)
  assert.equal(a.lock, 'SHARE')
  assert.ok(a.fixes[0].sql.includes('INDEX CONCURRENTLY'))
  const b = one(pg('CREATE INDEX CONCURRENTLY idx ON orders (customer_id);'))
  assert.equal(b.verdict, V.NONE)
  assert.equal(b.lock, 'SHARE UPDATE EXCLUSIVE')
})

test('PostgreSQL: CONCURRENTLY の文がトランザクションの中にあれば注意を出す', () => {
  const it = one(pg('BEGIN;\nCREATE INDEX CONCURRENTLY idx ON orders (a);\nCOMMIT;'))
  assert.equal(it.inTx, true)
  assert.ok(it.errors.some((e) => /トランザクションの中/.test(e)))
})

test('PostgreSQL: 型の変更は書き直すが、CREATE TABLE で元の型が分かり、varchar を伸ばすだけなら一瞬', () => {
  assert.equal(one(pg('ALTER TABLE orders ALTER COLUMN amount TYPE bigint;')).time, 'rewrite')
  const r = pg('CREATE TABLE users (id bigint, email varchar(100));\nALTER TABLE users ALTER COLUMN email TYPE varchar(200);')
  assert.equal(r.items[1].time, 'instant')
  const r2 = pg('CREATE TABLE users (id bigint, email varchar(100));\nALTER TABLE users ALTER COLUMN email TYPE varchar(50);')
  assert.equal(r2.items[1].time, 'rewrite')
})

test('PostgreSQL: 中身の形が変わらない型の組み合わせ', () => {
  const t = (s) => R.parseType(require('../assets/sql.js').tokenize(s, 'pg'))
  assert.equal(R.pgCoercible(t('varchar(10)'), t('text')), true)
  assert.equal(R.pgCoercible(t('character varying(10)'), t('varchar(20)')), true)
  assert.equal(R.pgCoercible(t('numeric(10,2)'), t('numeric(12,2)')), true)
  assert.equal(R.pgCoercible(t('numeric(10,2)'), t('numeric(12,3)')), false)
  assert.equal(R.pgCoercible(t('integer'), t('bigint')), false)
})

test('PostgreSQL: SET NOT NULL は全件を読む。確かめ済みの CHECK 制約が先にあれば 12 からは一瞬', () => {
  const a = one(pg('ALTER TABLE orders ALTER COLUMN customer_id SET NOT NULL;'))
  assert.equal(a.time, 'scan')
  assert.ok(a.fixes.some((f) => /CHECK/.test(f.title)))
  const r = pg("ALTER TABLE orders ADD CONSTRAINT c CHECK (customer_id IS NOT NULL);\nALTER TABLE orders ALTER COLUMN customer_id SET NOT NULL;")
  assert.equal(r.items[1].time, 'instant')
  const r11 = pg("ALTER TABLE orders ADD CONSTRAINT c CHECK (customer_id IS NOT NULL);\nALTER TABLE orders ALTER COLUMN customer_id SET NOT NULL;", 11)
  assert.equal(r11.items[1].time, 'scan')
})

test('PostgreSQL: 外部キーは両方の表の書き込み停止。NOT VALID なら一瞬、VALIDATE は止めない', () => {
  const a = one(pg('ALTER TABLE orders ADD CONSTRAINT fk FOREIGN KEY (customer_id) REFERENCES customers (id);'))
  assert.equal(a.verdict, V.WRITE)
  assert.equal(a.time, 'fk')
  assert.ok(a.tables.some((t) => t.name === 'customers' && t.role === '参照先'))
  const b = one(pg('ALTER TABLE orders ADD CONSTRAINT fk FOREIGN KEY (customer_id) REFERENCES customers (id) NOT VALID;'))
  assert.equal(b.time, 'instant')
  const c = one(pg('ALTER TABLE orders VALIDATE CONSTRAINT fk;'))
  assert.equal(c.verdict, V.NONE)
})

test('PostgreSQL: 複数の変更は、いちばん強いロックといちばん長い処理で判定する', () => {
  const it = one(pg('ALTER TABLE orders ADD COLUMN a text, ADD CONSTRAINT pk PRIMARY KEY (id);'))
  assert.equal(it.verdict, V.ALL)
  assert.equal(it.time, 'build')
})

test('PostgreSQL: lock_timeout がなければ書き換え案に足し、あれば足さない', () => {
  const a = one(pg('DROP INDEX idx;'))
  assert.ok(a.fixes.some((f) => /lock_timeout/.test(f.title)))
  const r = pg("SET lock_timeout = '3s';\nDROP INDEX idx;")
  assert.equal(r.timeoutValue, 3)
  assert.ok(!one(r).fixes.some((f) => /lock_timeout/.test(f.title)))
  assert.equal(r.notes.length, 0)
})

test('PostgreSQL: lock_timeout の値は単位つきで読む（単位なしはミリ秒）', () => {
  assert.equal(R.pgDuration('3s'), 3)
  assert.equal(R.pgDuration('3000'), 3)
  assert.equal(R.pgDuration('1min'), 60)
  assert.equal(R.pgDuration('abc'), null)
})

test('PostgreSQL: トランザクションの中の強いロックは、後に続く文の時間も COMMIT まで続く', () => {
  const r = pg("BEGIN;\nALTER TABLE orders ADD COLUMN a text;\nUPDATE orders SET a = 'x';\nCOMMIT;", 17, { orders: 1000000 })
  const alter = r.items[1]
  assert.ok(alter.notes.some((n) => /COMMIT まで/.test(n)))
  assert.ok(alter.txHold && alter.txHold.hi > 1)
})

test('PostgreSQL: WHERE のない UPDATE は止めないが、行を書き換え、小分けにする案を出す', () => {
  const it = one(pg("UPDATE orders SET status = 'open';"))
  assert.equal(it.verdict, V.NONE)
  assert.equal(it.time, 'rows')
  assert.ok(it.fixes.some((f) => /小分け/.test(f.title)))
})

test('PostgreSQL: 版より新しい命令は注意を出す', () => {
  assert.ok(one(pg('REINDEX TABLE CONCURRENTLY orders;', 11)).errors.length > 0)
  assert.ok(one(pg('ALTER TABLE p DETACH PARTITION p1 CONCURRENTLY;', 13)).errors.length > 0)
})

test('PostgreSQL: 知らない文は判定できないとする', () => {
  const it = one(pg("DO $$ BEGIN PERFORM 1; END $$;"))
  assert.equal(it.verdict, V.UNK)
})

test('所要時間の目安は、行数と処理の性質から幅で出す', () => {
  const it = one(pg('ALTER TABLE orders ALTER COLUMN amount TYPE bigint;', 17, { orders: 20000000 }))
  assert.ok(it.est.min < it.est.max)
  assert.equal(Math.round(it.est.min), Math.round(20000000 / R.RATES.rewrite[1]))
  const none = one(pg('ALTER TABLE orders ALTER COLUMN amount TYPE bigint;'))
  assert.equal(none.est, null)
  assert.match(none.estNote, /行数/)
})

test('MySQL: 列の追加は 8.0.29 から場所を問わず INSTANT、それより前の途中への追加は INPLACE', () => {
  assert.equal(one(my('ALTER TABLE m ADD COLUMN bio TEXT AFTER id;')).myAlgo, 'INSTANT')
  const a = one(my('ALTER TABLE m ADD COLUMN bio TEXT AFTER id;', 80028))
  assert.equal(a.myAlgo, 'INPLACE')
  assert.equal(a.verdict, V.NONE)
  assert.equal(a.time, 'rewrite')
  assert.equal(one(my('ALTER TABLE m ADD COLUMN bio TEXT;', 80012)).myAlgo, 'INSTANT')
  assert.equal(one(my('ALTER TABLE m ADD COLUMN bio TEXT;', 57000)).myAlgo, 'INPLACE')
})

test('MySQL: 型の変更は COPY で書き込み停止', () => {
  const it = one(my('ALTER TABLE m MODIFY amount BIGINT;'))
  assert.equal(it.myAlgo, 'COPY')
  assert.equal(it.verdict, V.WRITE)
})

test('MySQL: VARCHAR を伸ばすのは長さバイトが変わらなければ INPLACE、255 バイトをまたげば COPY', () => {
  const base = 'CREATE TABLE m (id BIGINT, nick VARCHAR(50) NOT NULL);\n'
  assert.equal(my(base + 'ALTER TABLE m MODIFY nick VARCHAR(60) NOT NULL;').items[1].myAlgo, 'INPLACE')
  assert.equal(my(base + 'ALTER TABLE m MODIFY nick VARCHAR(100) NOT NULL;').items[1].myAlgo, 'COPY')
  const latin = 'CREATE TABLE m (nick VARCHAR(100) CHARACTER SET latin1);\nALTER TABLE m MODIFY nick VARCHAR(200) CHARACTER SET latin1;'
  assert.equal(my(latin).items[1].myAlgo, 'INPLACE')
})

test('MySQL: ENUM の末尾に値を足すのは INSTANT、途中に入れるのは COPY', () => {
  const base = "CREATE TABLE m (plan ENUM('free', 'pro'));\n"
  assert.equal(my(base + "ALTER TABLE m MODIFY plan ENUM('free', 'pro', 'team');").items[1].myAlgo, 'INSTANT')
  assert.equal(my(base + "ALTER TABLE m MODIFY plan ENUM('free', 'team', 'pro');").items[1].myAlgo, 'COPY')
})

test('MySQL: INSTANT でできない変更と同じ文にまとめると、文全体が INSTANT でなくなる', () => {
  const it = one(my('ALTER TABLE m ADD COLUMN a INT, ADD INDEX i (b);'))
  assert.equal(it.myAlgo, 'INPLACE')
})

test('MySQL: 指定した ALGORITHM・LOCK でできないときは、エラーになると注意を出す', () => {
  assert.ok(one(my('ALTER TABLE m DROP COLUMN a, ALGORITHM=INSTANT;', 80028)).errors.length > 0)
  assert.ok(one(my('ALTER TABLE m MODIFY a BIGINT, ALGORITHM=INPLACE;')).errors.length > 0)
  assert.ok(one(my('ALTER TABLE m MODIFY a BIGINT, LOCK=NONE;')).errors.length > 0)
  assert.equal(one(my('ALTER TABLE m ADD INDEX i (a), LOCK=EXCLUSIVE;')).verdict, V.ALL)
})

test('MySQL: 外部キーは foreign_key_checks を切っていれば INPLACE、入っていれば COPY', () => {
  assert.equal(one(my('ALTER TABLE m ADD CONSTRAINT fk FOREIGN KEY (u) REFERENCES users (id);')).myAlgo, 'COPY')
  const r = my('SET foreign_key_checks = 0;\nALTER TABLE m ADD CONSTRAINT fk FOREIGN KEY (u) REFERENCES users (id);')
  assert.equal(one(r).myAlgo, 'INPLACE')
})

test('MySQL: lock_wait_timeout がなければ注意を出し、書き換え案に足す', () => {
  const r = my('ALTER TABLE m ADD COLUMN a INT;')
  assert.equal(r.notes.length, 1)
  assert.ok(one(r).fixes.some((f) => /lock_wait_timeout/.test(f.title)))
  const r2 = my('SET SESSION lock_wait_timeout = 5;\nALTER TABLE m ADD COLUMN a INT;')
  assert.equal(r2.notes.length, 0)
  assert.equal(r2.timeoutValue, 5)
})

test('時間軸: 上限なしでは、長いトランザクションが終わるまで後から来た読み書きが止まる', () => {
  const it = one(pg('ALTER TABLE orders ADD COLUMN a text;'))
  const tl = R.timeline(it, { longTx: 30, timeout: 0 })
  assert.equal(tl.waits, true)
  assert.equal(tl.gaveUp, false)
  assert.ok(tl.readStop >= 28 && tl.readStop < 29)
})

test('時間軸: 上限を付けると、その時間で諦め、止まるのも上限の時間だけになる', () => {
  const it = one(pg('ALTER TABLE orders ADD COLUMN a text;'))
  const tl = R.timeline(it, { longTx: 30, timeout: 3 })
  assert.equal(tl.gaveUp, true)
  assert.equal(Math.round(tl.readStop), 3)
})

test('時間軸: 書き込み停止のロックは読み取りを止めず、止めないロックは行列を作らない', () => {
  const a = R.timeline(one(pg('CREATE INDEX i ON orders (a);', 17, { orders: 1000000 })), { longTx: 10, timeout: 0 })
  assert.equal(a.readStop, 0)
  assert.ok(a.writeStop > 8)
  const b = R.timeline(one(pg('CREATE INDEX CONCURRENTLY i ON orders (a);')), { longTx: 10, timeout: 0 })
  assert.equal(b.waits, false)
  assert.equal(b.readStop + b.writeStop, 0)
})

test('時間軸: MySQL の INSTANT でも、メタデータロックを待つ間は読み書きが止まる', () => {
  const tl = R.timeline(one(my('ALTER TABLE m ADD COLUMN a INT;')), { longTx: 20, timeout: 0 })
  assert.ok(tl.readStop >= 18)
})

test('時間軸: 新しい表を作るだけの文は図にしない', () => {
  assert.equal(R.timeline(one(pg('CREATE TABLE t (id bigint);')), { longTx: 30 }), null)
  assert.equal(R.timeline(one(my('CREATE TABLE t (id BIGINT);')), { longTx: 30 }), null)
})

test('一覧の見出しには最初の変更の頭の数語を入れ、元の空白のあり・なしを保つ', () => {
  const it = one(pg('ALTER TABLE orders ADD COLUMN token uuid DEFAULT gen_random_uuid(), DROP COLUMN x;'))
  assert.equal(it.head, 'ALTER TABLE orders ADD COLUMN token uuid DEFAULT …')
  assert.match(it.reasons[0], /gen_random_uuid\(\)/)
  assert.equal(one(my('ALTER TABLE m ADD COLUMN a INT, ALGORITHM=INSTANT;')).head, 'ALTER TABLE m ADD COLUMN a INT …')
})

test('条件つきの UPDATE の所要時間は、行数ではなく条件に合う行の数によると示す', () => {
  assert.equal(R.estText(one(pg('UPDATE orders SET a = 1 WHERE b IS NULL;', 17, { orders: 1000 }))), '条件に合う行の数による')
})

test('時間の表示は秒・分・時間で丸める', () => {
  assert.equal(R.fmtSec(0.2), '1 秒未満')
  assert.equal(R.fmtSec(42), '42 秒')
  assert.equal(R.fmtSec(400), '6.7 分')
  assert.equal(R.fmtRange(40, 400), '約 40 秒〜6.7 分')
})

test('Markdown には判定の表と書き換え案と根拠を入れ、表の中の縦線をエスケープする', () => {
  const md = R.toMarkdown(pg("CREATE INDEX idx ON orders ((a || '|' || b));"))
  assert.match(md, /\| # \| 行 \| 文 \|/)
  assert.match(md, /書き込み停止/)
  assert.match(md, /```sql/)
  assert.match(md, /postgresql\.org\/docs\/17\//)
})
