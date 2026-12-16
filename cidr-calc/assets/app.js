/* サブネット計算：画面のつなぎ込み。計算は core.js（window.CidrCalc）、共通の処理は devkit.js（window.Devkit） */
(function () {
  'use strict';
  var D = window.Devkit, C = window.CidrCalc;
  var KEY = 'dk-cidr-calc-v1';
  // 保存するのは設定だけ。入力したアドレスは保存しない
  var st = D.load(KEY, null, D.isObj) || {};
  var opts = { mode: st.mode === 'aws' ? 'aws' : 'std', splitBy: st.splitBy === 'prefix' ? 'prefix' : 'count' };

  var inEl = D.$('#in'), msgEl = D.$('#msg'), fixBtn = D.$('#fix');
  var resultBody = D.$('#result tbody'), binEl = D.$('#bin');
  var awsBox = D.$('#aws-box'), awsBody = D.$('#aws tbody'), awsMsg = D.$('#aws-msg');
  var splitN = D.$('#split-n'), splitMsg = D.$('#split-msg'), splitBody = D.$('#split tbody');
  var current = null;   // analyze の結果
  var summary = [];     // コピー用の行

  function persist() { D.save(KEY, opts); }
  function fmt(r, value) { return C.format(r.v, value); }
  function num(n) { return C.groupDigits(n); }

  function addRow(label, value, note) {
    var tr = document.createElement('tr');
    var th = document.createElement('th');
    th.scope = 'row';
    th.textContent = label;
    var td = document.createElement('td');
    var code = document.createElement('span');
    code.className = 'dk-mono';
    code.textContent = value;
    td.appendChild(code);
    if (note) {
      var small = document.createElement('span');
      small.className = 'cc-note';
      small.textContent = note;
      td.appendChild(small);
    }
    tr.appendChild(th);
    tr.appendChild(td);
    resultBody.appendChild(tr);
    summary.push(label + '：' + value + (note ? '（' + note + '）' : ''));
  }

  function kindText(kind, v) {
    if (kind.within) return kind.within.label + '（' + kind.within.cidr + '、' + kind.within.rfc + '）';
    if (kind.contains.length) {
      var names = kind.contains.slice(0, 4).map(function (k) { return k.cidr; });
      return '特別な用途の範囲を含みます：' + names.join('、') + (kind.contains.length > 4 ? ' ほか ' + (kind.contains.length - 4) + ' 件' : '');
    }
    return v === 4 ? '特別な用途の範囲に当たりません（グローバルアドレス）' : '特別な用途の範囲に当たりません';
  }

  function renderBinary(r) {
    binEl.textContent = '';
    var bits = C.bitString(r.v, r.addr), step = r.v === 4 ? 8 : 16, sep = r.v === 4 ? '.' : ':';
    var net = document.createElement('span'), host = document.createElement('span');
    net.className = 'cc-net';
    host.className = 'cc-host';
    var a = [], b = [];
    for (var i = 0; i < bits.length; i++) {
      var ch = (i > 0 && i % step === 0 ? sep : '') + bits[i];
      if (i < r.prefix) a.push(ch); else b.push(ch);
    }
    net.textContent = a.join('');
    host.textContent = b.join('');
    binEl.appendChild(net);
    binEl.appendChild(host);
  }

  function renderAws(r) {
    var on = opts.mode === 'aws';
    awsBox.classList.toggle('dk-hidden', !on);
    awsBody.textContent = '';
    if (!on) return null;
    var a = C.aws(r.v, r.network, r.prefix);
    if (!a.ok) { D.msg(awsMsg, a.error, 'ng'); return a; }
    D.msg(awsMsg, '');
    a.reserved.forEach(function (x) {
      var tr = document.createElement('tr');
      var td1 = document.createElement('td');
      td1.className = 'dk-mono';
      td1.textContent = fmt(r, x.addr);
      var td2 = document.createElement('td');
      td2.textContent = x.use;
      tr.appendChild(td1);
      tr.appendChild(td2);
      awsBody.appendChild(tr);
    });
    return a;
  }

  function render() {
    resultBody.textContent = '';
    binEl.textContent = '';
    summary = [];
    current = null;
    fixBtn.classList.add('dk-hidden');
    var p = C.parseInput(inEl.value);
    if (p.empty || p.error) {
      D.msg(msgEl, p.error || 'アドレスを入れてください', p.error ? 'ng' : '');
      awsBox.classList.add('dk-hidden');
      renderSplit();
      renderChecks();
      return;
    }
    var r = C.analyze(p.v, p.addr, p.prefix);
    current = r;
    var notes = p.notes.slice();
    if (r.hostBitsSet) {
      notes.push(fmt(r, r.addr) + ' はネットワークアドレス（範囲の先頭）ではありません。この範囲の CIDR は ' + r.cidr + ' です');
      fixBtn.classList.remove('dk-hidden');
    }
    D.msg(msgEl, notes.join('。'), r.hostBitsSet ? 'warn' : '');

    if (r.v === 6) addRow('入力したアドレス（短縮形）', C.formatIPv6(r.addr), C.explodeIPv6(r.addr));
    addRow('CIDR', r.cidr);
    addRow('ネットワークアドレス', fmt(r, r.network));
    var awsInfo = renderAws(r);
    var awsOk = awsInfo && awsInfo.ok;
    if (r.v === 4) {
      if (awsOk) {
        addRow('使えるホストの範囲', fmt(r, awsInfo.firstHost) + ' 〜 ' + fmt(r, awsInfo.lastHost), 'AWS が予約する 5 つを除く');
        addRow('使えるホストの数', num(awsInfo.usable), '総数 − 5（AWS の予約）');
      } else {
        addRow('ブロードキャストアドレス', r.broadcast === null ? 'なし' : fmt(r, r.broadcast), r.special === 31 ? '/31 は RFC 3021 で 2 つともホストに使う' : r.special === 32 ? '/32 はこのアドレス 1 つだけ' : '');
        addRow('使えるホストの範囲', fmt(r, r.firstHost) + ' 〜 ' + fmt(r, r.lastHost));
        addRow('使えるホストの数', num(r.usable), r.special === 31 ? '/31（2 点間のリンク用、RFC 3021）' : r.special === 32 ? '/32（1 つだけ）' : '総数 − 2（ネットワークとブロードキャスト）');
      }
      addRow('アドレスの総数', num(r.total), '2^' + (32 - r.prefix));
      addRow('ネットマスク', fmt(r, r.mask));
      addRow('ワイルドカードマスク', fmt(r, r.wildcard));
      addRow('プライベートアドレス（RFC 1918）', r.kind.privateUse ? 'はい' : 'いいえ');
    } else {
      addRow('範囲の最後', fmt(r, r.last));
      addRow('アドレスの数', num(r.total), '2^' + (128 - r.prefix));
      if (awsOk) addRow('使えるアドレスの数', num(awsInfo.usable), '総数 − 5（AWS の予約）');
      if (r.kind.within && r.kind.within.kind === 'mapped') addRow('中の IPv4 アドレス', C.formatIPv4(r.addr & 0xffffffffn));
    }
    addRow('種類', kindText(r.kind, r.v));
    renderBinary(r);
    renderSplit();
    renderChecks();
  }

  function renderSplit() {
    splitBody.textContent = '';
    var isCount = opts.splitBy === 'count';
    D.$('#split-label').textContent = isCount ? '分ける数' : '長さ（/のあとの数）';
    splitN.max = isCount ? String(C.MAX_SPLIT_COUNT) : current ? String(C.bitsOf(current.v)) : '128';
    splitN.min = isCount ? '1' : '0';
    if (!current) { D.msg(splitMsg, '上の欄に正しいアドレスを入れると分割できます'); return; }
    var raw = splitN.value.trim();
    if (raw === '') { D.msg(splitMsg, isCount ? '分ける数を入れてください' : '長さを入れてください'); return; }
    var n = Number(raw);
    var r = C.split(current.v, current.network, current.prefix, opts.splitBy, n);
    if (r.error) { D.msg(splitMsg, r.error, 'ng'); return; }
    var aws = opts.mode === 'aws';
    var usable = C.usableOf(current.v, r.newPrefix, aws);
    var lines = [current.cidr + ' を /' + r.newPrefix + ' で ' + num(r.count) + ' 個に分けます（1 つ ' + num(r.size) + ' アドレス）'];
    if (r.note) lines.push(r.note);
    if (r.truncated) lines.push('先頭の ' + r.rows.length + ' 件だけを示しています');
    if (aws && usable === null) lines.push('/' + r.newPrefix + ' は AWS のサブネットに使えない大きさです');
    D.msg(splitMsg, lines.join('。'), aws && usable === null ? 'warn' : '');
    D.$('#split-usable-h').textContent = aws ? '使える数（AWS）' : current.v === 4 ? '使えるホストの数' : 'アドレスの数';
    var frag = document.createDocumentFragment();
    r.rows.forEach(function (row, i) {
      var tr = document.createElement('tr');
      [String(i + 1), row.cidr, fmt(current, row.network) + ' 〜 ' + fmt(current, row.last),
        usable === null ? (current.v === 6 && !aws ? num(r.size) : '—') : num(usable)].forEach(function (text, k) {
        var td = document.createElement('td');
        if (k > 0) td.className = 'dk-mono';
        td.textContent = text;
        tr.appendChild(td);
      });
      frag.appendChild(tr);
    });
    splitBody.appendChild(frag);
  }

  function renderChecks() {
    var addrMsg = D.$('#check-addr-msg'), cidrMsg = D.$('#check-cidr-msg');
    var a = D.$('#check-addr').value.trim(), b = D.$('#check-cidr').value.trim();
    if (!current) { D.msg(addrMsg, ''); D.msg(cidrMsg, ''); return; }
    if (!a) D.msg(addrMsg, '');
    else {
      var c = C.contains(current, a);
      if (c.error) D.msg(addrMsg, c.error, 'ng');
      else D.msg(addrMsg, fmt(current, c.value) + ' は ' + current.cidr + (c.inside ? ' に入ります' : ' に入りません'), c.inside ? 'ok' : 'warn');
    }
    if (!b) { D.msg(cidrMsg, ''); return; }
    var p = C.parseInput(b);
    if (p.empty || p.error) { D.msg(cidrMsg, p.error || '', 'ng'); return; }
    var other = C.analyze(p.v, p.addr, p.prefix);
    var rel = C.relation(current, other);
    var text = {
      version: 'IPv4 と IPv6 は重なりません',
      disjoint: current.cidr + ' と ' + other.cidr + ' は重なりません',
      same: current.cidr + ' と ' + other.cidr + ' は同じ範囲です',
      'a-contains-b': other.cidr + ' は ' + current.cidr + ' の中に丸ごと入ります（重なります）',
      'b-contains-a': current.cidr + ' は ' + other.cidr + ' の中に丸ごと入ります（重なります）'
    }[rel];
    if (other.hostBitsSet) text += '。比べる側は ' + other.cidr + ' として扱いました';
    D.msg(cidrMsg, text, rel === 'disjoint' || rel === 'version' ? 'ok' : 'warn');
  }

  D.switchGroup(D.$('#mode'), opts.mode, function (v) { opts.mode = v; persist(); render(); });
  D.switchGroup(D.$('#split-by'), opts.splitBy, function (v) {
    opts.splitBy = v;
    persist();
    if (current) splitN.value = v === 'count' ? '4' : String(Math.min(C.bitsOf(current.v), current.prefix + 2));
    renderSplit();
  });
  inEl.addEventListener('input', D.debounce(render, 80));
  splitN.addEventListener('input', D.debounce(renderSplit, 120));
  D.$('#check-addr').addEventListener('input', D.debounce(renderChecks, 80));
  D.$('#check-cidr').addEventListener('input', D.debounce(renderChecks, 80));
  fixBtn.addEventListener('click', function () {
    if (!current) return;
    inEl.value = current.cidr;
    render();
    inEl.focus();
  });
  D.$('#copy').addEventListener('click', function (e) { D.copy(summary.join('\n'), e.currentTarget); });

  render();
})();
