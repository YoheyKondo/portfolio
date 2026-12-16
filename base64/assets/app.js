/* Base64変換：画面のつなぎ込み。変換は core.js（window.B64）、共通の処理は devkit.js（window.Devkit） */
(function () {
  'use strict';
  var D = window.Devkit, B = window.B64;
  var KEY = 'dk-base64-v1';
  // 保存するのは設定だけ。入力した文字列やファイルは保存しない
  var st = D.load(KEY, null, D.isObj) || {};
  var opts = { mode: st.mode === 'dec' ? 'dec' : 'enc', url: st.url === true, nopad: st.nopad === true, wrap: st.wrap === true };

  var inEl = D.$('#in'), outEl = D.$('#out'), msgEl = D.$('#msg');
  var fileEl = D.$('#file'), saveBtn = D.$('#save'), countEl = D.$('#in-count');
  var lastBytes = null, lastMime = 'application/octet-stream';
  var fileInfo = null; // { name, mime, bytes }

  D.$('#opt-url').checked = opts.url;
  D.$('#opt-nopad').checked = opts.nopad;
  D.$('#opt-wrap').checked = opts.wrap;

  var mode = D.switchGroup(D.$('#mode'), opts.mode, function (v) { opts.mode = v; fileInfo = null; persist(); render(); });

  function persist() { D.save(KEY, opts); }

  function encOpt() { return { urlSafe: opts.url, pad: !opts.nopad, wrap: opts.wrap ? 76 : 0 }; }

  function render() {
    var enc = opts.mode === 'enc';
    D.$('#enc-opts').classList.toggle('dk-hidden', !enc);
    D.$('#in-label').textContent = enc ? '変換する文字列' : 'Base64 の文字列';
    D.$('#out-label').textContent = enc ? 'Base64' : '元に戻した内容';
    saveBtn.classList.add('dk-hidden');
    lastBytes = null;
    D.msg(msgEl, '');

    if (fileInfo && enc) {
      var b64 = B.encodeBytes(fileInfo.bytes, encOpt());
      outEl.textContent = b64;
      countEl.textContent = fileInfo.name + '（' + fileInfo.bytes.length.toLocaleString() + ' バイト）';
      D.msg(msgEl, 'data URL：data:' + fileInfo.mime + ';base64,… の形でも使えます（「結果をコピー」の下のボタン）', '');
      showDataUrlButton(true);
      return;
    }
    showDataUrlButton(false);
    var text = inEl.value;
    if (enc) {
      var bytes = B.utf8Encode(text);
      countEl.textContent = text ? text.length.toLocaleString() + ' 文字・' + bytes.length.toLocaleString() + ' バイト（UTF-8）' : '';
      outEl.textContent = B.encodeBytes(bytes, encOpt());
      return;
    }
    countEl.textContent = text ? text.replace(/\s+/g, '').length.toLocaleString() + ' 文字' : '';
    if (!text.trim()) { outEl.textContent = ''; return; }
    var r = B.decodeText(text);
    if (r.error) { outEl.textContent = ''; D.msg(msgEl, r.error, 'ng'); return; }
    lastBytes = r.bytes;
    var notes = [];
    if (r.info.dataUrl) notes.push('data URL（' + r.info.dataUrl + '）の頭を外しました');
    if (r.info.urlSafe) notes.push('URL-safe の形として読みました');
    if (r.info.padAdded) notes.push('末尾に = を ' + r.info.padAdded + ' 個補いました');
    if (r.text === null) {
      var kind = B.sniff(r.bytes);
      lastMime = r.info.dataUrl || kind.mime;
      outEl.textContent = B.toHex(r.bytes, 256);
      notes.unshift(r.bytes.length.toLocaleString() + ' バイト。UTF-8 の文字として読めないため、先頭を 16 進数で示しています（形式の目安：' + kind.ext + '）');
      saveBtn.classList.remove('dk-hidden');
      D.msg(msgEl, notes.join('。'), 'warn');
    } else {
      lastMime = r.info.dataUrl || 'text/plain';
      outEl.textContent = r.text;
      notes.unshift(r.bytes.length.toLocaleString() + ' バイト（UTF-8）');
      saveBtn.classList.remove('dk-hidden');
      D.msg(msgEl, notes.join('。'), 'ok');
    }
  }

  var dataBtn = null;
  function showDataUrlButton(on) {
    if (!dataBtn) {
      dataBtn = document.createElement('button');
      dataBtn.type = 'button';
      dataBtn.className = 'dk-btn ghost small';
      dataBtn.textContent = 'data URL をコピー';
      dataBtn.addEventListener('click', function () { if (fileInfo) D.copy(B.dataUrl(fileInfo.mime, fileInfo.bytes), dataBtn); });
      D.$('#copy').insertAdjacentElement('afterend', dataBtn);
    }
    dataBtn.classList.toggle('dk-hidden', !on);
  }

  inEl.addEventListener('input', D.debounce(function () { fileInfo = null; render(); }, 60));
  ['url', 'nopad', 'wrap'].forEach(function (k) {
    D.$('#opt-' + k).addEventListener('change', function (e) { opts[k] = e.target.checked; persist(); render(); });
  });
  D.$('#clear').addEventListener('click', function () { inEl.value = ''; fileInfo = null; fileEl.value = ''; render(); inEl.focus(); });
  D.$('#copy').addEventListener('click', function (e) { D.copy(outEl.textContent, e.currentTarget); });
  D.$('#swap').addEventListener('click', function () {
    if (fileInfo || (opts.mode === 'dec' && lastBytes && B.utf8Decode(lastBytes) === null)) {
      D.msg(msgEl, 'ファイルやバイナリの結果は入力欄に移せません。コピーか保存を使ってください', 'warn');
      return;
    }
    inEl.value = outEl.textContent;
    mode.set(opts.mode === 'enc' ? 'dec' : 'enc');
  });
  saveBtn.addEventListener('click', function () {
    if (!lastBytes) return;
    var ext = lastMime === 'text/plain' ? 'txt' : B.sniff(lastBytes).ext;
    var blob = new Blob([lastBytes], { type: lastMime });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'decoded.' + ext;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  });
  D.$('#pick').addEventListener('click', function () { fileEl.click(); });
  fileEl.addEventListener('change', function () {
    var f = fileEl.files && fileEl.files[0];
    if (!f) return;
    if (f.size > B.MAX_BYTES) { D.msg(msgEl, 'ファイルが大きすぎます（20MB まで）', 'ng'); return; }
    var reader = new FileReader();
    reader.onload = function () {
      if (opts.mode === 'dec') {
        inEl.value = String(new TextDecoder().decode(new Uint8Array(reader.result)));
        fileInfo = null;
      } else {
        fileInfo = { name: f.name, mime: f.type || 'application/octet-stream', bytes: new Uint8Array(reader.result) };
        inEl.value = '';
      }
      render();
    };
    reader.onerror = function () { D.msg(msgEl, 'ファイルを読めませんでした', 'ng'); };
    reader.readAsArrayBuffer(f);
  });

  render();
})();
