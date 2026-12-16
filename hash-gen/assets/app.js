/* ハッシュ計算：画面のつなぎ込み。計算は core.js（window.HashGen）、共通の処理は devkit.js（window.Devkit） */
(function () {
  'use strict';
  var D = window.Devkit, H = window.HashGen;
  var KEY = 'dk-hash-gen-v1';
  var FORMATS = ['lower', 'upper', 'b64'];
  var CHUNK = 4 * 1024 * 1024; // 大きなファイルは 4MB ずつ計算して、そのあいだに画面を描かせる

  // 保存するのは設定（表示の形・HMAC にするか・鍵の書き方）だけ。文字列・ファイル・鍵は保存しない
  var st = D.load(KEY, null, D.isObj) || {};
  var opts = {
    fmt: FORMATS.indexOf(st.fmt) >= 0 ? st.fmt : 'lower',
    hmac: st.hmac === true,
    keyFmt: st.keyFmt === 'hex' ? 'hex' : 'text'
  };
  function persist() { D.save(KEY, opts); }

  var subtle = window.crypto && window.crypto.subtle ? window.crypto.subtle : null;
  var inEl = D.$('#in'), keyEl = D.$('#key'), fileEl = D.$('#file');
  var msgEl = D.$('#msg'), countEl = D.$('#in-count'), body = D.$('#out tbody');
  var expectEl = D.$('#expect'), expectMsg = D.$('#expect-msg');
  var file = null; // { name, bytes }
  var results = [];
  var gen = 0;

  if (!subtle) {
    D.msg(D.$('#subtle-msg'), 'このページは安全な接続（https）で開かれていないため、ブラウザが crypto.subtle を使わせません。SHA-1・SHA-256・SHA-384・SHA-512 は計算できず、自前で計算する MD5 と CRC32（HMAC では HMAC-MD5）だけを示します。', 'warn');
  }

  D.$('#opt-hmac').checked = opts.hmac;
  function syncHmac() {
    D.$('#hmac-opts').classList.toggle('dk-hidden', !opts.hmac);
  }
  syncHmac();

  D.switchGroup(D.$('#fmt'), opts.fmt, function (v) { opts.fmt = v; persist(); renderRows(); });
  D.switchGroup(D.$('#key-fmt'), opts.keyFmt, function (v) { opts.keyFmt = v; persist(); run(); });

  function wait0() { return new Promise(function (r) { setTimeout(r, 0); }); }

  // 自前の計算（MD5・HMAC-MD5・CRC32）を少しずつ進める。途中で入力が変わったら null を返してやめる
  function chunked(bytes, me, step) {
    var off = 0;
    function loop() {
      if (me !== gen) return Promise.resolve(false);
      var end = Math.min(off + CHUNK, bytes.length);
      step(bytes.subarray(off, end));
      off = end;
      if (off >= bytes.length) return Promise.resolve(true);
      if (bytes.length > CHUNK) D.msg(msgEl, '計算しています… ' + Math.floor(off / bytes.length * 100) + '%');
      return wait0().then(loop);
    }
    return loop();
  }

  function keyBytes() {
    if (opts.keyFmt === 'hex') return H.parseHexKey(keyEl.value);
    return { bytes: H.utf8(keyEl.value) };
  }

  function run() {
    var me = ++gen;
    var bytes;
    if (file) {
      bytes = file.bytes;
      countEl.textContent = file.name + '（' + bytes.length.toLocaleString() + ' バイト）';
    } else {
      var text = inEl.value;
      if (text.length > H.MAX_TEXT_CHARS) {
        results = []; renderRows();
        D.msg(msgEl, '文字が多すぎます（' + H.MAX_TEXT_CHARS.toLocaleString() + ' 文字まで）。長いものはファイルにして選んでください', 'ng');
        return;
      }
      bytes = H.utf8(text);
      countEl.textContent = text.length.toLocaleString() + ' 文字・' + bytes.length.toLocaleString() + ' バイト（UTF-8）';
    }
    var key = null;
    if (opts.hmac) {
      var k = keyBytes();
      if (k.error) { results = []; renderRows(); D.msg(msgEl, '鍵：' + k.error, 'ng'); return; }
      key = k.bytes;
    }
    D.msg(msgEl, '');
    var prefix = key ? 'HMAC-' : '';
    var list = [{ name: prefix + 'MD5', alg: 'MD5', bytes: null, weak: true }];
    H.SHA_ALGS.forEach(function (a) { list.push({ name: prefix + a, alg: a, bytes: null, weak: a === 'SHA-1', sha: true }); });
    if (!key) list.push({ name: 'CRC32', alg: 'CRC32', bytes: null, crc: true });
    results = list;
    renderRows();

    var jobs = [];
    var md = key ? new H.HmacMd5(key) : new H.Md5();
    var crc = 0;
    jobs.push(chunked(bytes, me, function (part) {
      md.update(part);
      if (!key) crc = H.crc32(part, crc);
    }).then(function (done) {
      if (!done) return;
      list[0].bytes = md.digest();
      if (!key) list[list.length - 1].bytes = H.crc32Bytes(crc);
    }));
    list.forEach(function (r) {
      if (!r.sha) return;
      if (!subtle) { r.unavailable = true; return; }
      var p = key ? H.shaHmac(subtle, r.alg, key, bytes) : H.shaDigest(subtle, r.alg, bytes);
      jobs.push(p.then(function (out) { r.bytes = out; }, function () { r.failed = true; }));
    });
    Promise.all(jobs).then(function () {
      if (me !== gen) return;
      renderRows();
      if (file && file.bytes.length > CHUNK) D.msg(msgEl, '計算が終わりました', 'ok');
    });
  }

  function renderRows() {
    body.textContent = '';
    var cmp = compareNow();
    results.forEach(function (r) {
      var tr = document.createElement('tr');
      var th = document.createElement('th');
      th.scope = 'row';
      th.textContent = r.name;
      var bitsEl = document.createElement('span');
      bitsEl.className = 'hg-bits';
      bitsEl.textContent = H.DIGEST_BYTES[r.alg] * 8 + ' ビット';
      th.appendChild(bitsEl);
      var td = document.createElement('td');
      td.className = 'dk-mono';
      var value = r.bytes ? H.format(r.bytes, opts.fmt) : '';
      td.textContent = r.bytes ? value : r.unavailable ? '—（このページでは使えません）' : r.failed ? '計算できませんでした' : '計算しています…';
      var chips = [];
      if (cmp.matches.indexOf(r.name) >= 0) chips.push(['ok', '期待する値と一致']);
      if (r.weak) chips.push(['warn', '安全性の確認には使わない']);
      if (r.crc) chips.push(['', '誤り検出用']);
      chips.forEach(function (c) {
        var s = document.createElement('span');
        s.className = 'dk-chip ' + c[0];
        s.textContent = c[1];
        td.appendChild(document.createTextNode(' '));
        td.appendChild(s);
      });
      var tdBtn = document.createElement('td');
      if (r.bytes) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'dk-btn ghost';
        b.textContent = 'コピー';
        b.setAttribute('aria-label', r.name + ' の値をコピー');
        b.addEventListener('click', function () { D.copy(value, b); });
        tdBtn.appendChild(b);
      }
      tr.appendChild(th);
      tr.appendChild(td);
      tr.appendChild(tdBtn);
      body.appendChild(tr);
    });
    renderCompare(cmp);
  }

  function compareNow() { return H.compare(expectEl.value, results); }
  function renderCompare(cmp) {
    if (cmp.empty) { D.msg(expectMsg, ''); return; }
    var pending = results.some(function (r) { return !r.bytes && !r.unavailable && !r.failed; });
    var head = cmp.note ? cmp.note + '。' : '';
    if (cmp.matches.length) D.msg(expectMsg, head + cmp.matches.join('・') + ' と一致しました', 'ok');
    else if (pending) D.msg(expectMsg, head + '計算が終わるのを待っています');
    else D.msg(expectMsg, head + (cmp.kind === 'hex' ? '16 進数' : 'Base64') + 'として比べましたが、どれとも一致しません', 'ng');
  }

  inEl.addEventListener('input', D.debounce(function () { file = null; fileEl.value = ''; run(); }, 150));
  keyEl.addEventListener('input', D.debounce(run, 150));
  expectEl.addEventListener('input', D.debounce(renderRows, 60));
  D.$('#opt-hmac').addEventListener('change', function (e) { opts.hmac = e.target.checked; persist(); syncHmac(); run(); });
  D.$('#clear').addEventListener('click', function () { inEl.value = ''; file = null; fileEl.value = ''; run(); inEl.focus(); });
  D.$('#pick').addEventListener('click', function () { fileEl.click(); });
  fileEl.addEventListener('change', function () {
    var f = fileEl.files && fileEl.files[0];
    if (!f) return;
    if (f.size > H.MAX_FILE_BYTES) { D.msg(msgEl, 'ファイルが大きすぎます（200MB まで）', 'ng'); fileEl.value = ''; return; }
    var me = ++gen;
    D.msg(msgEl, 'ファイルを読んでいます…');
    var reader = new FileReader();
    reader.onload = function () {
      if (me !== gen) return;
      file = { name: f.name, bytes: new Uint8Array(reader.result) };
      inEl.value = '';
      run();
    };
    reader.onerror = function () { D.msg(msgEl, 'ファイルを読めませんでした', 'ng'); };
    reader.readAsArrayBuffer(f);
  });

  run();
})();
