/* トメドキ予報：PostgreSQL の ALTER TABLE の判定（列の追加・型の変更・NOT NULL・制約・パーティション）。
   根拠は PostgreSQL の資料「ALTER TABLE」「Explicit Locking」。Node からも require して試せる。 */
(function (root) {
'use strict';
const {S, V, act, addDoc, addFix, addTable, has, hasSeq, idx, isP, isW, parseType, pgDoc, q, readType, text} = (typeof module !== 'undefined' && module.exports) ? require('./rules-core.js') : root.TomedokiCore;

const VOLATILE = ['RANDOM', 'CLOCK_TIMESTAMP', 'TIMEOFDAY', 'GEN_RANDOM_UUID', 'UUID_GENERATE_V1', 'UUID_GENERATE_V1MC', 'UUID_GENERATE_V4', 'UUIDV4', 'UUIDV7', 'NEXTVAL', 'SETSEED', 'RANDOM_NORMAL'];
const NON_VOLATILE_FN = ['NOW', 'CURRENT_TIMESTAMP', 'CURRENT_DATE', 'CURRENT_TIME', 'LOCALTIMESTAMP', 'LOCALTIME', 'STATEMENT_TIMESTAMP', 'TRANSACTION_TIMESTAMP',
  'CURRENT_USER', 'SESSION_USER', 'COALESCE', 'NULLIF', 'LOWER', 'UPPER', 'CAST', 'ARRAY', 'ROW', 'JSONB_BUILD_OBJECT', 'JSON_BUILD_OBJECT', 'MAKE_DATE', 'TO_TIMESTAMP', 'TO_DATE', 'CONCAT', 'GREATEST', 'LEAST', 'ABS', 'ROUND'];
const SERIAL = ['SERIAL', 'BIGSERIAL', 'SMALLSERIAL', 'SERIAL2', 'SERIAL4', 'SERIAL8'];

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
  it.head += ' ' + actionHead(parts);
  for (const p of parts) pgAlterAction(p, it, ctx, table);
}

/* 一覧で文を見分けられるよう、見出しに最初の変更の頭の数語を足す */
function actionHead(parts) {
  const words = parts[0].slice(0, 5);
  return text(words) + (parts[0].length > 5 || parts.length > 1 ? ' …' : '');
}

function pgAlterAction(p, it, ctx, table) {
  const v = ctx.version;
  const AE = 'ACCESS EXCLUSIVE';
  const u0 = p[0] ? p[0].u : '';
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

const API = {pgAlterTable, pgCoercible, volatility};
if (typeof module !== 'undefined' && module.exports) module.exports = API;
else root.TomedokiPgAlter = API;
})(typeof window !== 'undefined' ? window : this);
