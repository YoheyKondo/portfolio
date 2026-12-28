/* トメドキ予報：MySQL（InnoDB）の文の判定。INSTANT・INPLACE・COPY と同時の書き込みの可否を、操作ごとと版ごとに決める。
   根拠は MySQL の資料「Online DDL Operations」「Online DDL Performance and Concurrency」。Node からも require して試せる。 */
(function (root) {
'use strict';
const {CHARSET_BYTES, S, V, act, addDoc, addFix, addTable, charsetOf, fmtSec, has, hasSeq, headOf, idx, isP, isW, myDoc, parseType, q, readCreateColumns, readType, text} = (typeof module !== 'undefined' && module.exports) ? require('./rules-core.js') : root.TomedokiCore;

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
  const first = parts.find(p => !isW(p[0], 'ALGORITHM', 'LOCK'));
  if (first) it.head += ' ' + text(first.slice(0, 5)) + (first.length > 5 || parts.length > 1 ? ' …' : '');
  const ops = [];
  const opt = {};
  for (const p of parts) {
    if (isW(p[0], 'ALGORITHM') || (isW(p[0], 'LOCK'))) { Object.assign(opt, parseAlgoLock([{t: 'w', u: 'X', v: 'X'}].concat(p))); continue; }
    const o = myAlterAction(p, it, ctx, table);
    if (o) ops.push(o);
  }
  if (!ops.length) return act(it, {verdict: V.UNK, time: 'unknown', reason: 'ALTER TABLE の中身が読み取れませんでした。'});
  myApply(it, ctx, ops, opt);
}

function myAlterAction(p, it, ctx, table) {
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

const API = {judgeMy};
if (typeof module !== 'undefined' && module.exports) module.exports = API;
else root.TomedokiMy = API;
})(typeof window !== 'undefined' ? window : this);
