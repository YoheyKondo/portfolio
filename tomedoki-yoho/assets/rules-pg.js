/* トメドキ予報：PostgreSQL の文の判定（ALTER TABLE 以外の索引・表・VACUUM・DML、トランザクションと lock_timeout）。
   Node からも require して試せる。 */
(function (root) {
'use strict';
const {S, V, act, addDoc, addFix, addTable, fmtSec, has, headOf, idx, isP, isW, lockRank, pgDoc, pgVerdict, q, readCreateColumns, text} = (typeof module !== 'undefined' && module.exports) ? require('./rules-core.js') : root.TomedokiCore;
const {pgAlterTable} = (typeof module !== 'undefined' && module.exports) ? require('./rules-pg-alter.js') : root.TomedokiPgAlter;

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

const API = {judgePg, pgDuration};
if (typeof module !== 'undefined' && module.exports) module.exports = API;
else root.TomedokiPg = API;
})(typeof window !== 'undefined' ? window : this);
