/* JWTデコード：画面のつなぎ込み。分解と検証は core.js（window.JwtDec）、共通の処理は devkit.js（window.Devkit） */
(function () {
  'use strict';
  var D = window.Devkit, J = window.JwtDec;
  var KEY = 'dk-jwt-decode-v1';
  // 保存するのはシークレットの書き方の設定だけ。トークンと鍵は保存しない
  var st = D.load(KEY, null, D.isObj) || {};
  var opts = { secretEnc: st.secretEnc === 'b64' ? 'b64' : 'text' };
  function persist() { D.save(KEY, opts); }

  var SAMPLE = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEwMjQiLCJuYW1lIjoi5bGx55SwIOWkqumDjiIsInNjb3BlIjoicmVhZDppdGVtcyB3cml0ZTppdGVtcyIsImlhdCI6MTc2NDU0NzIwMCwiZXhwIjoxODkzNDIzNjAwfQ.WCSKCYojKzmfZbpSJppiXZuGim2_H-QB_s9259zC6aM';
  var SAMPLE_SECRET = 'devkit-sample-secret-for-trying-hs256';

  var inEl = D.$('#in'), keyEl = D.$('#key');
  var statusEl = D.$('#status'), warnsEl = D.$('#warns'), resultEl = D.$('#result');
  var verifyMsg = D.$('#verify-msg'), verifyNotes = D.$('#verify-notes');
  var dec = null; // decode() の結果
  var verified = null; // 検証の結果（トークンが変わったら消す）
  var ticket = 0; // 検証の途中でトークンが変わったときに、古い結果を出さないための番号

  D.switchGroup(D.$('#secret-enc'), opts.secretEnc, function (v) { opts.secretEnc = v; persist(); clearVerify(); });

  var LEVEL = { ng: { cls: 'dk-ng', label: '危険' }, warn: { cls: 'dk-warn', label: '注意' }, ok: { cls: 'dk-ok', label: '確認済み' }, info: { cls: '', label: 'メモ' } };

  function el(tag, text, cls) {
    var e = document.createElement(tag);
    if (text !== undefined) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  }
  function addRow(tbody, cells, headFirst) {
    var tr = document.createElement('tr');
    cells.forEach(function (c, i) {
      var cell = el(headFirst && i === 0 ? 'th' : 'td');
      if (headFirst && i === 0) cell.scope = 'row';
      if (c && typeof c === 'object') { cell.textContent = c.text; if (c.cls) cell.className = c.cls; } else cell.textContent = c;
      tr.appendChild(cell);
    });
    tbody.appendChild(tr);
  }
  function short(v) {
    var s = typeof v === 'string' ? v : JSON.stringify(v);
    return s.length > 120 ? s.slice(0, 120) + '…' : s;
  }

  function render() {
    var text = inEl.value;
    D.$('#in-count').textContent = text ? text.length.toLocaleString() + ' 文字' : '';
    warnsEl.textContent = '';
    resultEl.classList.add('dk-hidden');
    clearVerify();
    dec = null;
    if (!text.trim()) { D.msg(statusEl, ''); setVerifyUi(); return; }
    var r = J.decode(text);
    if (r.kind === 'error') { D.msg(statusEl, r.error, 'ng'); setVerifyUi(); return; }
    dec = r;
    var notes = r.notes.length ? '（' + r.notes.join('。') + '）' : '';
    if (r.kind === 'jwe') D.msg(statusEl, 'JWE（暗号化されたトークン）のヘッダーを読みました' + notes, 'warn');
    else D.msg(statusEl, 'JWT を読みました。alg：' + String(r.header.alg) + notes, 'ok');
    showWarnings();
    showParts(r);
    showSummary(r);
    showTimes(r);
    D.$('#header').textContent = JSON.stringify(r.header, null, 2);
    showPayload(r);
    resultEl.classList.remove('dk-hidden');
    setVerifyUi();
  }

  function showWarnings() {
    warnsEl.textContent = '';
    dec.warnings.forEach(function (w) {
      var lv = w.level;
      var text = w.text;
      if (w.key === 'unverified' && verified && verified.ok) { lv = 'ok'; text = '署名を確かめました。入れた鍵で作られ、そのあと書き換えられていません（鍵が本物かどうかは、鍵の入手先で決まります）'; }
      var li = el('li', LEVEL[lv].label + '：' + text, LEVEL[lv].cls);
      warnsEl.appendChild(li);
    });
  }

  function showParts(r) {
    var box = D.$('#parts');
    box.textContent = '';
    var names = r.kind === 'jwe' ? ['ヘッダー', '暗号化した鍵', '初期化ベクトル', '暗号文', '認証タグ'] : ['ヘッダー', 'ペイロード', '署名'];
    r.parts.forEach(function (p, i) {
      if (i) box.appendChild(el('span', '.', 'jw-dot'));
      var s = el('span', p.length > 400 ? p.slice(0, 400) + '…' : p, 'jw-p' + i);
      s.title = names[i] + '（' + p.length.toLocaleString() + ' 文字）';
      box.appendChild(s);
    });
    var legend = el('span', '', 'jw-legend');
    names.forEach(function (n, i) { legend.appendChild(el('span', n, 'jw-p' + i)); });
    box.appendChild(legend);
  }

  function showSummary(r) {
    var tb = D.$('#summary tbody');
    tb.textContent = '';
    ['alg', 'enc', 'typ', 'kid', 'cty', 'zip'].forEach(function (k) {
      if (k in r.header) addRow(tb, [k + '（' + J.HEADER_LABELS[k] + '）', { text: short(r.header[k]), cls: 'dk-mono' }], true);
    });
    if (r.kind === 'jws') addRow(tb, ['署名の長さ', r.signature.length + ' バイト'], true);
  }

  function showTimes(r) {
    var tb = D.$('#times tbody');
    tb.textContent = '';
    D.$('#times-box').classList.toggle('dk-hidden', !r.times.length);
    r.times.forEach(function (t) {
      addRow(tb, [t.claim + '（' + t.label + '）', { text: t.jst, cls: 'dk-mono' }, { text: t.utc, cls: 'dk-mono' }, { text: t.status + '・' + t.rel, cls: t.level ? 'dk-' + t.level : '' }], true);
    });
  }

  function showPayload(r) {
    var box = D.$('#payload-box');
    box.classList.toggle('dk-hidden', r.kind !== 'jws');
    if (r.kind !== 'jws') return;
    var out = D.$('#payload');
    if (r.payload) out.textContent = JSON.stringify(r.payload, null, 2);
    else if (r.payloadText !== null) out.textContent = r.payloadText;
    else out.textContent = '（バイナリ・' + r.parts[1].length + ' 文字の base64url）';
    var tb = D.$('#claims tbody');
    tb.textContent = '';
    if (!r.payload) return;
    Object.keys(r.payload).forEach(function (k) {
      if (Object.prototype.hasOwnProperty.call(J.CLAIM_LABELS, k)) addRow(tb, [k, J.CLAIM_LABELS[k], { text: short(r.payload[k]), cls: 'dk-mono' }], true);
    });
  }

  /* ---------- 検証 ---------- */

  function setVerifyUi() {
    var alg = dec && dec.kind === 'jws' ? dec.header.alg : null;
    var info = alg ? J.algInfo(alg) : null;
    var hs = !!(info && info.family === 'HS');
    D.$('#secret-opts').classList.toggle('dk-hidden', !hs);
    var lead = D.$('#verify-lead'), label = D.$('#key-label');
    if (!dec) { lead.textContent = 'トークンを入れると、その alg に合った鍵の入れ方を示します。'; label.textContent = 'シークレットまたは公開鍵'; }
    else if (dec.kind === 'jwe') { lead.textContent = 'JWE は暗号化されたトークンなので、ここでは検証できません。'; label.textContent = 'シークレットまたは公開鍵'; }
    else if (typeof alg === 'string' && alg.toLowerCase() === 'none') { lead.textContent = 'alg が none のトークンには署名がありません。'; label.textContent = 'シークレットまたは公開鍵'; }
    else if (!info) { lead.textContent = 'alg「' + String(alg) + '」の検証には対応していません。'; label.textContent = 'シークレットまたは公開鍵'; }
    else if (hs) { lead.textContent = alg + ' は、発行した側と同じシークレットで確かめます。'; label.textContent = 'シークレット（' + alg + '）'; }
    else { lead.textContent = alg + ' は、発行した側の公開鍵で確かめます。PEM か JWK を入れてください。'; label.textContent = '公開鍵（' + alg + '、PEM か JWK）'; }
    D.$('#verify').disabled = !(dec && dec.kind === 'jws' && info);
  }

  function clearVerify() {
    ticket++;
    verified = null;
    D.msg(verifyMsg, '');
    verifyNotes.textContent = '';
    if (dec) showWarnings();
  }

  function runVerify() {
    if (!dec || dec.kind !== 'jws') return;
    clearVerify();
    var mine = ticket;
    D.msg(verifyMsg, '確かめています…');
    J.verify(dec, keyEl.value, { secretEnc: opts.secretEnc }).then(function (r) {
      if (mine !== ticket) return;
      verified = r;
      D.msg(verifyMsg, (r.ok ? '一致：' : '不一致：') + r.message, r.level);
      r.notes.forEach(function (n) { verifyNotes.appendChild(el('li', n)); });
      showWarnings();
    });
  }

  /* ---------- 操作 ---------- */

  inEl.addEventListener('input', D.debounce(render, 100));
  keyEl.addEventListener('input', function () { if (verified) clearVerify(); });
  D.$('#sample').addEventListener('click', function () {
    inEl.value = SAMPLE;
    keyEl.value = SAMPLE_SECRET;
    D.$('#secret-enc button[data-value="text"]').click();
    render();
  });
  D.$('#clear').addEventListener('click', function () { inEl.value = ''; render(); inEl.focus(); });
  D.$('#clear-key').addEventListener('click', function () { keyEl.value = ''; clearVerify(); keyEl.focus(); });
  D.$('#verify').addEventListener('click', runVerify);
  D.$('#copy-header').addEventListener('click', function (e) { D.copy(D.$('#header').textContent, e.currentTarget); });
  D.$('#copy-payload').addEventListener('click', function (e) { D.copy(D.$('#payload').textContent, e.currentTarget); });

  render();
})();
