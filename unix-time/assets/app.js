/* UNIX時間変換：画面のつなぎ込み。変換は core.js（window.UnixTime）、共通の処理は devkit.js（window.Devkit） */
(function () {
  'use strict';
  var D = window.Devkit, U = window.UnixTime;
  var KEY = 'dk-unix-time-v1';
  var UNITS = ['auto', 's', 'ms', 'us', 'ns'];
  var tzSel = D.$('#tz');

  // このブラウザの時間帯が一覧になければ足す（Intl が名前を返さない古い端末では足さない）
  var localTz = '';
  try { localTz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { localTz = ''; }
  function hasOption(v) { return D.$$('option', tzSel).some(function (o) { return o.value === v; }); }
  if (localTz && !hasOption(localTz) && U.isTimeZone(localTz)) {
    var o = document.createElement('option');
    o.value = localTz;
    o.textContent = localTz + '（このブラウザ）';
    tzSel.appendChild(o);
  }

  // 保存するのは設定（単位の選び方と時間帯）だけ。入力した値は保存しない
  var st = D.load(KEY, null, D.isObj) || {};
  var opts = {
    unit: UNITS.indexOf(st.unit) >= 0 ? st.unit : 'auto',
    tz: typeof st.tz === 'string' && hasOption(st.tz) ? st.tz : 'Asia/Tokyo'
  };
  tzSel.value = opts.tz;
  function persist() { D.save(KEY, opts); }

  // ---------- いまの UNIX 時間 ----------
  var nowS = D.$('#now-s'), nowMs = D.$('#now-ms'), pauseBtn = D.$('#pause');
  var paused = false, timer = null, shownMs = Date.now();
  function tick() {
    shownMs = Date.now();
    nowS.textContent = String(Math.floor(shownMs / 1000));
    nowMs.textContent = String(shownMs);
    // 表を作り直すとコピーのボタンからフォーカスが外れるので、相対表記の欄だけを書き換える
    if (relCell && relMs !== null) relCell.textContent = U.relative(relMs, shownMs);
  }
  function start() {
    tick();
    // 秒の変わり目に合わせて動かす（setInterval だけだと表示が最大 1 秒ずれる）
    timer = setTimeout(function loop() { tick(); timer = setTimeout(loop, 1000 - (Date.now() % 1000)); }, 1000 - (Date.now() % 1000));
  }
  function stop() { clearTimeout(timer); timer = null; }
  pauseBtn.addEventListener('click', function () {
    paused = !paused;
    pauseBtn.setAttribute('aria-pressed', paused ? 'true' : 'false');
    pauseBtn.textContent = paused ? '再開する' : '一時停止';
    if (paused) stop(); else start();
  });
  D.$('#copy-now-s').addEventListener('click', function (e) { D.copy(nowS.textContent, e.currentTarget); });
  D.$('#copy-now-ms').addEventListener('click', function (e) { D.copy(nowMs.textContent, e.currentTarget); });
  D.$('#use-now').addEventListener('click', function () {
    epochEl.value = nowS.textContent;
    renderEpoch();
    epochEl.focus();
  });

  // ---------- 表を作る ----------
  function fillTable(tbody, rows) {
    var cells = {};
    tbody.textContent = '';
    rows.forEach(function (r) {
      var tr = document.createElement('tr');
      var th = document.createElement('th');
      th.scope = 'row';
      th.textContent = r[0];
      var td = document.createElement('td');
      td.className = 'dk-mono';
      td.textContent = r[1];
      cells[r[0]] = td;
      if (r[2]) {
        var chip = document.createElement('span');
        chip.className = 'dk-chip ' + r[2].kind;
        chip.textContent = r[2].text;
        td.appendChild(document.createTextNode(' '));
        td.appendChild(chip);
      }
      var tdBtn = document.createElement('td');
      if (r[3] !== false) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'dk-btn ghost';
        b.textContent = 'コピー';
        b.setAttribute('aria-label', r[0] + 'をコピー');
        b.addEventListener('click', function () { D.copy(r[1], b); });
        tdBtn.appendChild(b);
      }
      tr.appendChild(th);
      tr.appendChild(td);
      tr.appendChild(tdBtn);
      tbody.appendChild(tr);
    });
    return cells;
  }

  // ---------- UNIX 時間 → 日時 ----------
  var epochEl = D.$('#epoch'), epochMsg = D.$('#epoch-msg'), epochBody = D.$('#epoch-out tbody');
  var relCell = null, relMs = null;
  var y2038 = {
    ok: null,
    over: { kind: 'warn', text: '32 ビット符号付きの秒の上限 2147483647 を超えています' },
    under: { kind: 'warn', text: '32 ビット符号付きの秒の下限 -2147483648 を下回っています' }
  };
  function renderEpoch() {
    var raw = epochEl.value;
    relCell = null;
    relMs = null;
    if (!raw.trim()) { epochBody.textContent = ''; D.msg(epochMsg, ''); return; }
    var p = U.parseEpoch(raw, opts.unit);
    if (p.error) { epochBody.textContent = ''; D.msg(epochMsg, p.error, 'ng'); return; }
    var r = U.describe(p.ns, { unit: p.unit, tz: opts.tz, now: Date.now() });
    if (r.error) { epochBody.textContent = ''; D.msg(epochMsg, r.error, 'ng'); return; }
    var head = U.UNIT_NAMES[p.unit] + 'として読みました' + (p.auto ? '（桁数から自動で判断。違うときは単位を選んでください）' : '');
    D.msg(epochMsg, head, p.auto ? '' : 'ok');
    var rows = [
      ['日本時間', r.jst.text + '（' + r.jst.weekday + '）'],
      ['UTC', r.utc.text + '（' + r.utc.weekday + '）']
    ];
    if (r.zone) rows.push([r.zone.tz, r.zone.text + '（' + r.zone.weekday + '） ' + r.zone.offsetText]);
    rows.push(
      ['ISO 8601（日本時間）', r.jst.iso],
      ['ISO 8601（UTC）', r.utc.iso]
    );
    if (r.zone) rows.push(['ISO 8601（' + r.zone.tz + '）', r.zone.iso]);
    rows.push(
      ['RFC 2822（日本時間）', r.jst.rfc2822 || 'この形では書けません（4 桁の年の範囲外か、時差に秒の端数があります）', null, !!r.jst.rfc2822],
      ['HTTP-date', r.httpDate || '4 桁の年の範囲外のため書けません', null, !!r.httpDate],
      ['いまから', r.relative, null, false],
      ['秒', r.seconds, y2038[r.int32]],
      ['ミリ秒', r.millis],
      ['マイクロ秒', r.micros],
      ['ナノ秒', r.nanos]
    );
    relCell = fillTable(epochBody, rows)['いまから'];
    relMs = Number(r.millis);
  }
  epochEl.addEventListener('input', D.debounce(renderEpoch, 60));
  D.switchGroup(D.$('#unit'), opts.unit, function (v) { opts.unit = v; persist(); renderEpoch(); });

  // ---------- 日時 → UNIX 時間 ----------
  var dtEl = D.$('#dt'), dtMsg = D.$('#dt-msg'), dtBody = D.$('#dt-out tbody');
  function renderDate() {
    var raw = dtEl.value;
    if (!raw.trim()) { dtBody.textContent = ''; D.msg(dtMsg, ''); return; }
    var p = U.parseDateTime(raw, opts.tz);
    if (p.error) { dtBody.textContent = ''; D.msg(dtMsg, p.error, 'ng'); return; }
    var unit = p.fracDigits > 6 ? 'ns' : p.fracDigits > 3 ? 'us' : p.fracDigits > 0 ? 'ms' : 's';
    var r = U.describe(p.ns, { unit: unit });
    if (r.error) { dtBody.textContent = ''; D.msg(dtMsg, r.error, 'ng'); return; }
    var notes = [p.explicitOffset ? '書かれた時差（' + p.zoneUsed + '）で読みました。時間帯の選択は使っていません' : p.zoneUsed + ' の時刻として読みました'];
    if (p.dateOnly) notes.push('時刻がないので 0:00:00 としました');
    if (p.note) notes.push(p.note);
    D.msg(dtMsg, notes.join('。'), p.note ? 'warn' : 'ok');
    fillTable(dtBody, [
      ['秒', U.secondsText(p.ns), y2038[r.int32]],
      ['ミリ秒', r.millis + (p.fracDigits > 3 ? '（ミリ秒未満は切り捨て）' : ''), null, true],
      ['ISO 8601（UTC）', r.utc.iso],
      ['ISO 8601（日本時間）', r.jst.iso]
    ]);
  }
  dtEl.addEventListener('input', D.debounce(renderDate, 60));
  tzSel.addEventListener('change', function () {
    opts.tz = hasOption(tzSel.value) ? tzSel.value : 'Asia/Tokyo';
    persist();
    renderDate();
    renderEpoch();
    renderBatch();
  });
  D.$('#dt-now').addEventListener('click', function () {
    // 選んでいる時間帯の、いまの壁時計の時刻を入れる
    var ms = Date.now();
    var off = U.offsetSec(ms, opts.tz);
    dtEl.value = new Date(Math.floor(ms / 1000) * 1000 + off * 1000).toISOString().slice(0, 19).replace('T', ' ');
    renderDate();
    dtEl.focus();
  });

  // ---------- まとめて変換 ----------
  var batchEl = D.$('#batch'), batchOut = D.$('#batch-out'), batchMsg = D.$('#batch-msg');
  var lastTsv = '';
  function renderBatch() {
    var text = batchEl.value;
    lastTsv = '';
    if (!text.trim()) { batchOut.textContent = ''; D.msg(batchMsg, ''); return; }
    var t = U.batch(text, { unit: opts.unit, tz: opts.tz });
    if (t.error) { batchOut.textContent = ''; D.msg(batchMsg, t.error, 'ng'); return; }
    lastTsv = U.toTsv(t);
    batchOut.textContent = lastTsv;
    var n = t.rows.filter(function (r) { return r[0].trim() !== ''; }).length;
    D.msg(batchMsg, n.toLocaleString() + ' 行を変換しました' + (t.errors ? '（うち ' + t.errors + ' 行は読めませんでした）' : '') + '。タブ区切りなので、表計算ソフトにそのまま貼れます', t.errors ? 'warn' : 'ok');
  }
  batchEl.addEventListener('input', D.debounce(renderBatch, 200));
  D.$('#batch-copy').addEventListener('click', function (e) { D.copy(lastTsv, e.currentTarget); });
  D.$('#batch-save').addEventListener('click', function () { if (lastTsv) D.download('unix-time.tsv', lastTsv, 'text/tab-separated-values;charset=utf-8'); });
  D.$('#batch-clear').addEventListener('click', function () { batchEl.value = ''; renderBatch(); batchEl.focus(); });

  start();
  renderDate();
})();
