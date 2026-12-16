/* UUID生成：画面のつなぎ込み。生成と読み取りは core.js（window.UuidGen）、共通の処理は devkit.js（window.Devkit） */
(function () {
  'use strict';
  var D = window.Devkit, G = window.UuidGen;
  var KEY = 'dk-uuid-gen-v1';
  var KINDS = ['v4', 'v7', 'ulid'], LAYOUTS = ['lines', 'json', 'sql'];

  // 保存するのは設定だけ。作った ID や読み取りに貼った値は保存しない
  var st = D.load(KEY, null, D.isObj) || {};
  var opts = {
    kind: KINDS.indexOf(st.kind) >= 0 ? st.kind : 'v4',
    count: typeof st.count === 'number' && st.count >= 1 && st.count <= G.MAX_COUNT ? Math.floor(st.count) : 5,
    upper: st.upper === true,
    noHyphen: st.noHyphen === true,
    braces: st.braces === true,
    layout: LAYOUTS.indexOf(st.layout) >= 0 ? st.layout : 'lines'
  };
  function persist() { D.save(KEY, opts); }

  var outEl = D.$('#out'), msgEl = D.$('#msg'), countEl = D.$('#count');
  var nohyEl = D.$('#opt-nohyphen'), braceEl = D.$('#opt-braces');
  countEl.value = String(opts.count);
  nohyEl.checked = opts.noHyphen;
  braceEl.checked = opts.braces;

  var cryptoObj = window.crypto;
  var canRandom = !!(cryptoObj && typeof cryptoObj.getRandomValues === 'function');
  function randomBytes(n) { return cryptoObj.getRandomValues(new Uint8Array(n)); }
  function now() { return Date.now(); }
  // v7 と ULID は、ページを開いているあいだ同じ生成器を使う（続けて押しても順に並ぶように）
  var nextV7 = G.createV7(randomBytes, now);
  var nextUlid = G.createUlid(randomBytes, now);

  var ids = [], text = '';

  function generate() {
    ids = [];
    if (!canRandom) { D.msg(msgEl, 'このブラウザは安全な乱数（crypto.getRandomValues）を使えないため、作れません', 'ng'); render(); return; }
    var n = G.clampCount(countEl.value);
    if (String(n) !== countEl.value.trim()) countEl.value = String(n);
    opts.count = n;
    persist();
    try {
      for (var i = 0; i < n; i++) {
        if (opts.kind === 'v7') ids.push(nextV7());
        else if (opts.kind === 'ulid') ids.push(nextUlid());
        else ids.push(typeof cryptoObj.randomUUID === 'function' ? cryptoObj.randomUUID() : G.v4(randomBytes));
      }
    } catch (e) {
      D.msg(msgEl, e.message, 'ng');
    }
    render();
  }

  function render() {
    var ulid = opts.kind === 'ulid';
    nohyEl.disabled = ulid;
    braceEl.disabled = ulid;
    var formatted = ids.map(function (id) {
      return G.formatId(id, { kind: opts.kind, upper: opts.upper, noHyphen: opts.noHyphen, braces: opts.braces });
    });
    text = G.layout(formatted, opts.layout);
    outEl.textContent = text;
    if (!ids.length) return;
    var label = { v4: 'UUID v4', v7: 'UUID v7', ulid: 'ULID' }[opts.kind];
    var note = ulid && (opts.noHyphen || opts.braces) ? '。ULID にはハイフンと波かっこを付けません' : '';
    D.msg(msgEl, label + ' を ' + ids.length.toLocaleString() + ' 個作りました' + note, 'ok');
  }

  D.switchGroup(D.$('#kind'), opts.kind, function (v) { opts.kind = v; persist(); generate(); });
  D.switchGroup(D.$('#case'), opts.upper ? 'upper' : 'lower', function (v) { opts.upper = v === 'upper'; persist(); render(); });
  D.switchGroup(D.$('#layout'), opts.layout, function (v) { opts.layout = v; persist(); render(); });
  nohyEl.addEventListener('change', function () { opts.noHyphen = nohyEl.checked; persist(); render(); });
  braceEl.addEventListener('change', function () { opts.braces = braceEl.checked; persist(); render(); });
  countEl.addEventListener('change', function () {
    var n = G.clampCount(countEl.value);
    if (Number(countEl.value) > G.MAX_COUNT) D.msg(msgEl, '一度に作れるのは ' + G.MAX_COUNT.toLocaleString() + ' 個までです', 'warn');
    countEl.value = String(n);
  });
  D.$('#gen').addEventListener('click', generate);
  D.$('#copy').addEventListener('click', function (e) { D.copy(text, e.currentTarget); });
  D.$('#save').addEventListener('click', function () {
    if (!text) return;
    var ext = opts.layout === 'json' ? 'json' : opts.layout === 'sql' ? 'sql' : 'txt';
    D.download('ids.' + ext, text + '\n', opts.layout === 'json' ? 'application/json' : 'text/plain;charset=utf-8');
  });

  // ---------- 読み取り ----------
  var readEl = D.$('#read'), readMsg = D.$('#read-msg'), readBody = D.$('#read-out tbody');
  function row(label, value) {
    var tr = document.createElement('tr');
    var th = document.createElement('th');
    th.scope = 'row';
    th.textContent = label;
    var td = document.createElement('td');
    td.className = 'dk-mono';
    td.textContent = value;
    tr.appendChild(th);
    tr.appendChild(td);
    readBody.appendChild(tr);
  }
  function renderRead() {
    readBody.textContent = '';
    if (!readEl.value.trim()) { D.msg(readMsg, ''); return; }
    var r = G.parse(readEl.value);
    if (r.error) { D.msg(readMsg, r.error, 'ng'); return; }
    if (r.kind === 'ulid') {
      D.msg(readMsg, 'ULID として読めます', 'ok');
      row('正規の形', r.canonical);
      row('16 進数（128 ビット）', r.hex);
      row('時刻（UTC）', r.time ? r.time.utc : '日付として表せません');
      row('時刻（日本時間）', r.time ? r.time.jst : '—');
      row('乱数の部分（80 ビット）', r.randomHex);
      return;
    }
    row('正規の形', r.canonical);
    if (r.special === 'nil') { D.msg(readMsg, 'Nil UUID（128 ビットすべて 0）です。「値がない」ことを表す特別な値です', 'ok'); return; }
    if (r.special === 'max') { D.msg(readMsg, 'Max UUID（128 ビットすべて 1）です。番兵などに使う特別な値です', 'ok'); return; }
    row('バリアント', r.variant.bits + '（' + r.variant.name + '）');
    if (r.version === undefined) {
      D.msg(readMsg, '形は正しい UUID ですが、RFC 9562 のバリアントではないため、バージョンは決まっていません', 'warn');
      return;
    }
    row('バージョン', r.version + '（' + r.versionName + '）');
    if (r.time) {
      row('時刻（UTC）', r.time.utc);
      row('時刻（日本時間）', r.time.jst);
    }
    if (r.clockSeq !== undefined) {
      row('クロックシーケンス', String(r.clockSeq));
      row('ノード', r.node + (r.nodeRandom ? '（マルチキャストのビットが立っているので、MAC アドレスではなく乱数）' : '（MAC アドレスの可能性があります）'));
    }
    var known = r.version >= 1 && r.version <= 8;
    var tail = r.version === 4 ? '。v4 は乱数だけで、時刻は入っていません' : (r.version === 3 || r.version === 5) ? '。名前から作った値なので、元の名前は取り出せません' : '';
    D.msg(readMsg, (known ? '正しい UUID です' : '形は正しいものの、定められていないバージョンです') + tail, known ? 'ok' : 'warn');
  }
  readEl.addEventListener('input', D.debounce(renderRead, 60));
  D.$('#read-first').addEventListener('click', function () {
    if (!ids.length) return;
    readEl.value = ids[0];
    renderRead();
  });

  generate();
})();
