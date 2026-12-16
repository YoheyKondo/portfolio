/* JSON整形：画面のつなぎ込み。読み取りと書き出しは core.js（window.JsonFmt）、共通の処理は devkit.js（window.Devkit） */
(function () {
  'use strict';
  var D = window.Devkit, J = window.JsonFmt;
  var KEY = 'dk-json-format-v1';
  var TREE_MAX = 3000; // ツリーに出す値の数の上限（DOM が重くなりすぎないように）
  var INDENTS = ['2', '4', 'tab', 'min'];

  // 保存するのは設定だけ。入力した JSON や文字列は保存しない
  var st = D.load(KEY, null, D.isObj) || {};
  var opts = {
    indent: INDENTS.indexOf(st.indent) >= 0 ? st.indent : '2',
    sort: st.sort === true,
    ascii: st.ascii === true,
    view: st.view === 'tree' ? 'tree' : 'text',
    escMode: st.escMode === 'unesc' ? 'unesc' : 'esc',
    escAscii: st.escAscii === true
  };
  function persist() { D.save(KEY, opts); }

  var inEl = D.$('#in'), outEl = D.$('#out'), statusEl = D.$('#status'), sizeEl = D.$('#size');
  var errBox = D.$('#err-box'), errLine = D.$('#err-line'), errHint = D.$('#err-hint');
  var warnsEl = D.$('#warns'), treeBox = D.$('#tree-box'), treeEl = D.$('#tree');
  var countEl = D.$('#in-count');
  var last = null; // 直近の結果（{ ok, output, value, error }）

  D.$('#opt-sort').checked = opts.sort;
  D.$('#opt-ascii').checked = opts.ascii;
  D.$('#esc-ascii').checked = opts.escAscii;

  D.switchGroup(D.$('#indent'), opts.indent, function (v) { opts.indent = v; persist(); render(); });
  D.switchGroup(D.$('#view'), opts.view, function (v) { opts.view = v; persist(); showView(); });
  D.switchGroup(D.$('#esc-mode'), opts.escMode, function (v) { opts.escMode = v; persist(); renderEscape(); });

  function fmtBytes(n) { return n.toLocaleString() + ' バイト'; }
  function at(line, col) { return line + ' 行目 ' + col + ' 文字目'; }

  function showView() {
    var tree = opts.view === 'tree' && last && last.ok;
    outEl.classList.toggle('dk-hidden', opts.view === 'tree');
    treeBox.classList.toggle('dk-hidden', !tree);
    if (tree && !treeEl.firstChild) buildTree(last.value);
  }

  function render() {
    var text = inEl.value;
    countEl.textContent = text ? text.length.toLocaleString() + ' 文字' : '';
    warnsEl.textContent = '';
    treeEl.textContent = '';
    errBox.classList.add('dk-hidden');
    sizeEl.textContent = '';
    outEl.textContent = '';
    last = null;
    if (!text.trim()) { D.msg(statusEl, ''); showView(); return; }

    var r = J.format(text, { indent: opts.indent, sortKeys: opts.sort, ascii: opts.ascii });
    last = r;
    if (r.ok) {
      outEl.textContent = r.output;
      D.msg(statusEl, '正しい JSON です。' + J.describe(r.value) + '・値 ' + r.stats.values.toLocaleString() + ' 個・深さ ' + r.stats.depth, 'ok');
      var before = J.byteLength(text), after = J.byteLength(r.output);
      sizeEl.textContent = '入力 ' + fmtBytes(before) + ' → 結果 ' + fmtBytes(after) + '（UTF-8、' + (before ? Math.round(after / before * 100) : 0) + '%）';
    } else {
      var e = r.error;
      D.msg(statusEl, at(e.line, e.col) + '：' + e.message, 'ng');
      showExcerpt(text, e);
    }
    showWarnings(r.warnings, r.warnCut);
    showView();
  }

  function showExcerpt(text, e) {
    var x = J.excerpt(text, e.line, e.col);
    errLine.textContent = '';
    errLine.appendChild(document.createTextNode(x.before));
    var mark = document.createElement('mark');
    mark.className = 'jf-at';
    mark.textContent = x.at || ' ';
    errLine.appendChild(mark);
    errLine.appendChild(document.createTextNode(x.after));
    D.msg(errHint, e.hint);
    errBox.classList.remove('dk-hidden');
  }

  function showWarnings(list, cut) {
    list.forEach(function (w) {
      var li = document.createElement('li');
      li.textContent = at(w.line, w.col) + '：' + w.message;
      warnsEl.appendChild(li);
    });
    if (cut) {
      var li = document.createElement('li');
      li.textContent = 'ほかに ' + cut + ' 件の注意があります';
      warnsEl.appendChild(li);
    }
  }

  /* ---------- ツリー ---------- */

  function leafText(v) {
    if (v.t === 's') { var q = J.quote(v.v); return q.length > 300 ? q.slice(0, 300) + '…"' : q; }
    if (v.t === 'n') return v.raw;
    if (v.t === 'b') return v.v ? 'true' : 'false';
    return 'null';
  }

  function buildTree(root) {
    var budget = { left: TREE_MAX };
    var wrap = document.createElement('div');
    wrap.appendChild(node(root, null, 0, budget));
    treeEl.appendChild(wrap);
    if (budget.left < 0) {
      var p = document.createElement('p');
      p.className = 'dk-msg warn';
      p.textContent = '大きいため、先頭の ' + TREE_MAX.toLocaleString() + ' 個の値までを表示しています。全体はテキスト表示で見てください';
      treeEl.appendChild(p);
    }
  }

  function keyLabel(key) {
    var k = document.createElement('span');
    k.className = 'jf-k';
    k.textContent = typeof key === 'number' ? key + ':' : J.quote(key) + ':';
    return k;
  }

  function node(v, key, depth, budget) {
    budget.left--;
    var container = v.t === 'o' || v.t === 'a';
    if (!container) {
      var row = document.createElement('div');
      row.className = 'jf-leaf';
      if (key !== null) { row.appendChild(keyLabel(key)); row.appendChild(document.createTextNode(' ')); }
      var val = document.createElement('span');
      val.className = 'jf-v jf-' + v.t + (v.issue ? ' jf-issue' : '');
      val.textContent = leafText(v);
      row.appendChild(val);
      if (v.issue) {
        var note = document.createElement('span');
        note.className = 'dk-chip warn';
        note.textContent = 'JavaScript では丸めあり';
        row.appendChild(document.createTextNode(' '));
        row.appendChild(note);
      }
      return row;
    }
    var det = document.createElement('details');
    det.open = depth < 2;
    var sum = document.createElement('summary');
    if (key !== null) { sum.appendChild(keyLabel(key)); sum.appendChild(document.createTextNode(' ')); }
    var count = v.t === 'o' ? v.m.length : v.v.length;
    var tag = document.createElement('span');
    tag.className = 'jf-type';
    tag.textContent = v.t === 'o' ? '{ ' + count + ' }' : '[ ' + count + ' ]';
    sum.appendChild(tag);
    det.appendChild(sum);
    var kids = document.createElement('div');
    kids.className = 'jf-kids';
    var list = v.t === 'o' ? (opts.sort ? v.m.slice().sort(function (a, b) { return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0; }) : v.m) : v.v;
    for (var i = 0; i < list.length; i++) {
      if (budget.left <= 0) {
        budget.left = -1;
        var more = document.createElement('div');
        more.className = 'jf-leaf dk-sub';
        more.textContent = '…（残り ' + (list.length - i).toLocaleString() + ' 個は省略）';
        kids.appendChild(more);
        break;
      }
      kids.appendChild(v.t === 'o' ? node(list[i][1], list[i][0], depth + 1, budget) : node(list[i], i, depth + 1, budget));
    }
    det.appendChild(kids);
    return det;
  }

  /* ---------- 文字列のエスケープ ---------- */

  var escIn = D.$('#esc-in'), escOut = D.$('#esc-out'), escMsg = D.$('#esc-msg');
  function renderEscape() {
    var esc = opts.escMode === 'esc';
    D.$('#esc-in-label').textContent = esc ? '文字列' : 'JSON の文字列（"…" で囲んでも、中身だけでも）';
    D.$('#esc-out-label').textContent = esc ? 'JSON の文字列' : '元に戻した文字列';
    D.$('#esc-ascii').closest('label').classList.toggle('dk-hidden', !esc);
    D.msg(escMsg, '');
    var text = escIn.value;
    if (!text) { escOut.textContent = ''; return; }
    if (text.length > J.MAX_CHARS) { escOut.textContent = ''; D.msg(escMsg, '大きすぎます（' + J.MAX_CHARS.toLocaleString() + ' 文字まで）', 'ng'); return; }
    if (esc) { escOut.textContent = J.escapeText(text, opts.escAscii); return; }
    var r = J.unescapeText(text);
    if (!r.ok) { escOut.textContent = ''; D.msg(escMsg, at(r.error.line, r.error.col) + '：' + r.error.message + (r.error.hint ? '。' + r.error.hint : ''), 'ng'); return; }
    escOut.textContent = r.value;
    if (r.warnings.length) D.msg(escMsg, r.warnings[0].message, 'warn');
  }

  /* ---------- 操作 ---------- */

  var SAMPLE = '{"id":9007199254740993,"name":"山田 太郎","tags":["admin","ops"],"active":true,"score":98.50,"profile":{"city":"横浜","zip":"220-0012"},"note":null}';

  inEl.addEventListener('input', D.debounce(render, 150));
  D.$('#opt-sort').addEventListener('change', function (e) { opts.sort = e.target.checked; persist(); render(); });
  D.$('#opt-ascii').addEventListener('change', function (e) { opts.ascii = e.target.checked; persist(); render(); });
  D.$('#sample').addEventListener('click', function () { inEl.value = SAMPLE; render(); });
  D.$('#clear').addEventListener('click', function () { inEl.value = ''; render(); inEl.focus(); });
  D.$('#copy').addEventListener('click', function (e) { if (last && last.ok) D.copy(last.output, e.currentTarget); });
  D.$('#save').addEventListener('click', function () {
    if (last && last.ok) D.download('formatted.json', last.output, 'application/json;charset=utf-8');
    else D.msg(statusEl, '保存できる結果がありません。正しい JSON を入力してください', 'warn');
  });
  D.$('#to-input').addEventListener('click', function () { if (last && last.ok) { inEl.value = last.output; render(); } });
  D.$('#goto').addEventListener('click', function () {
    if (!last || last.ok) return;
    var o = Math.min(last.error.offset, inEl.value.length);
    inEl.focus();
    inEl.setSelectionRange(o, Math.min(o + 1, inEl.value.length));
  });
  D.$('#expand').addEventListener('click', function () { D.$$('details', treeEl).forEach(function (d) { d.open = true; }); });
  D.$('#collapse').addEventListener('click', function () { D.$$('details', treeEl).forEach(function (d) { d.open = false; }); });
  escIn.addEventListener('input', D.debounce(renderEscape, 100));
  D.$('#esc-ascii').addEventListener('change', function (e) { opts.escAscii = e.target.checked; persist(); renderEscape(); });
  D.$('#esc-copy').addEventListener('click', function (e) { D.copy(escOut.textContent, e.currentTarget); });

  render();
  renderEscape();
})();
