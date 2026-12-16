/* テキスト差分：画面のつなぎ込み。比較は core.js（window.TextDiff）、共通の処理は devkit.js（window.Devkit） */
(function () {
  'use strict';
  var D = window.Devkit, T = window.TextDiff;
  var KEY = 'dk-text-diff-v1';
  var FOLD = T.CONTEXT; // 変わっていない行が続くときに、前後に残す行の数
  var FIRST_ROWS = 3000; // 最初に描く行の数（多いと DOM が重くなるので、残りはボタンで出す）

  // 保存するのは設定だけ。入力した文章は保存しない
  var st = D.load(KEY, null, D.isObj) || {};
  var opts = {
    view: st.view === 'uni' ? 'uni' : 'sbs',
    ws: st.ws === true,
    icase: st.icase === true,
    blank: st.blank === true,
    patch: st.patch === true
  };
  function persist() { D.save(KEY, opts); }

  var aEl = D.$('#a'), bEl = D.$('#b'), diffEl = D.$('#diff'), statusEl = D.$('#status'), statsEl = D.$('#stats');
  var patchBox = D.$('#patch-box'), patchEl = D.$('#patch');
  var res = null, patchText = '';

  var CHECKS = { ws: '#opt-ws', icase: '#opt-case', blank: '#opt-blank', patch: '#opt-patch' };
  Object.keys(CHECKS).forEach(function (k) {
    var box = D.$(CHECKS[k]);
    box.checked = opts[k];
    box.addEventListener('change', function () { opts[k] = box.checked; persist(); render(); });
  });
  D.switchGroup(D.$('#view'), opts.view, function (v) { opts.view = v; persist(); draw(); });

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function counts() {
    [['#a', '#a-count'], ['#b', '#b-count']].forEach(function (p) {
      var v = D.$(p[0]).value;
      var lines = T.splitLines(v).lines.length;
      D.$(p[1]).textContent = v ? lines.toLocaleString() + ' 行・' + v.length.toLocaleString() + ' 文字' : '';
    });
  }

  function render() {
    counts();
    res = null;
    patchText = '';
    statsEl.textContent = '';
    diffEl.textContent = '';
    patchBox.classList.add('dk-hidden');
    var a = aEl.value, b = bEl.value;
    if (!a && !b) { D.msg(statusEl, '変更前と変更後の文章を入れてください'); return; }
    var r = T.compare(a, b, { ignoreWhitespace: opts.ws, ignoreCase: opts.icase, ignoreBlank: opts.blank });
    if (r.error) { D.msg(statusEl, r.error, 'warn'); return; }
    res = r;
    var s = r.stats;
    var ignoredBy = [opts.ws && '空白の量', opts.icase && '大文字と小文字', opts.blank && '空行'].filter(Boolean);
    if (r.identical) {
      D.msg(statusEl, '違いはありません' + (ignoredBy.length ? '（' + ignoredBy.join('・') + 'の違いを無視した結果）' : ''), 'ok');
    } else {
      D.msg(statusEl, '違いがあります' + (ignoredBy.length ? '（' + ignoredBy.join('・') + 'の違いは無視）' : ''), '');
      statsEl.appendChild(chip('追加 ' + s.added.toLocaleString() + ' 行', 'ok'));
      statsEl.appendChild(chip('削除 ' + s.removed.toLocaleString() + ' 行', 'ng'));
      statsEl.appendChild(chip('変更 ' + s.changed.toLocaleString() + ' 行', 'warn'));
      if (s.ignored) statsEl.appendChild(chip('無視した空行 ' + s.ignored.toLocaleString() + ' 行', ''));
      if (r.a.noEol !== r.b.noEol && !opts.ws && r.a.lines.length && r.b.lines.length) statsEl.appendChild(chip('最後の行の改行の有無が違います', ''));
    }
    patchText = T.unified(r);
    if (opts.patch) {
      patchEl.textContent = patchText || '（違いがないので、diff -u は何も出しません）';
      patchBox.classList.remove('dk-hidden');
    }
    draw();
  }

  function chip(text, kind) { return el('span', 'dk-chip' + (kind ? ' ' + kind : ''), text); }

  /* ---------- 表示 ---------- */

  function segsInto(parent, segs, text, tag) {
    if (!segs) { parent.textContent = text; return; }
    segs.forEach(function (sg) {
      if (sg.changed) parent.appendChild(el(tag, '', sg.text));
      else parent.appendChild(document.createTextNode(sg.text));
    });
  }

  // 1 つの側（変更前か変更後）のセル
  function cell(no, mark, text, segs, tag, cls) {
    var c = el('div', 'td-cell ' + cls);
    c.appendChild(el('span', 'td-no', no === undefined ? '' : String(no)));
    c.appendChild(el('span', 'td-mark', mark));
    var t = el('span', 'td-text');
    if (text !== undefined) segsInto(t, segs, text, tag);
    c.appendChild(t);
    return c;
  }

  function sbsRow(r) {
    var row = el('div', 'td-row td-' + r.type + (r.ignorable ? ' td-ign' : ''));
    if (r.aNo === undefined) row.appendChild(el('div', 'td-cell td-a td-empty'));
    else row.appendChild(cell(r.aNo, r.type === 'eq' ? ' ' : '-', r.aText, r.aSegs, 'del', 'td-a'));
    if (r.bNo === undefined) row.appendChild(el('div', 'td-cell td-b td-empty'));
    else row.appendChild(cell(r.bNo, r.type === 'eq' ? ' ' : '+', r.bText, r.bSegs, 'ins', 'td-b'));
    return row;
  }

  // 1 列の表示では、diff -u と同じく、変わった区切りごとに削除の行を先に、追加の行をあとに並べる
  function uniLines(rows) {
    var out = [];
    var i = 0;
    while (i < rows.length) {
      var r = rows[i];
      if (r.type === 'eq') { out.push({ kind: 'eq', r: r }); i++; continue; }
      var j = i;
      while (j < rows.length && rows[j].block === r.block) j++;
      var k;
      for (k = i; k < j; k++) if (rows[k].aNo !== undefined) out.push({ kind: 'del', r: rows[k] });
      for (k = i; k < j; k++) if (rows[k].bNo !== undefined) out.push({ kind: 'ins', r: rows[k] });
      i = j;
    }
    return out;
  }

  function uniRow(line) {
    var r = line.r;
    var row = el('div', 'td-row td-uni td-' + line.kind + (r.ignorable ? ' td-ign' : ''));
    var c = el('div', 'td-cell');
    var aNo = line.kind === 'ins' ? '' : String(r.aNo);
    var bNo = line.kind === 'del' ? '' : String(r.bNo);
    c.appendChild(el('span', 'td-no', aNo));
    c.appendChild(el('span', 'td-no', bNo));
    c.appendChild(el('span', 'td-mark', line.kind === 'eq' ? ' ' : line.kind === 'del' ? '-' : '+'));
    var t = el('span', 'td-text');
    if (line.kind === 'ins') segsInto(t, r.bSegs, r.bText, 'ins');
    else segsInto(t, r.aSegs, r.aText, line.kind === 'del' ? 'del' : 'span');
    c.appendChild(t);
    row.appendChild(c);
    return row;
  }

  /* 変わっていない行が長く続くところは、前後の FOLD 行だけを残して畳む。
     items は { eq: bool, make: () => 要素 } の配列 */
  function fold(items) {
    var out = [];
    var i = 0;
    while (i < items.length) {
      if (!items[i].eq) { out.push(items[i]); i++; continue; }
      var j = i;
      while (j < items.length && items[j].eq) j++;
      var keepHead = i === 0 ? 0 : FOLD, keepTail = j === items.length ? 0 : FOLD;
      if (j - i > keepHead + keepTail + 1) {
        out.push.apply(out, items.slice(i, i + keepHead));
        out.push({ folded: items.slice(i + keepHead, j - keepTail) });
        out.push.apply(out, items.slice(j - keepTail, j));
      } else out.push.apply(out, items.slice(i, j));
      i = j;
    }
    return out;
  }

  function foldButton(hidden) {
    var b = el('button', 'td-fold', '変わっていない ' + hidden.length.toLocaleString() + ' 行を表示');
    b.type = 'button';
    b.addEventListener('click', function () {
      var frag = document.createDocumentFragment();
      hidden.forEach(function (it) { frag.appendChild(it.make()); });
      b.parentNode.replaceChild(frag, b);
    });
    return b;
  }

  function moreButton(rest, box) {
    var b = el('button', 'td-fold', '残りの ' + rest.length.toLocaleString() + ' 行を表示');
    b.type = 'button';
    b.addEventListener('click', function () {
      b.parentNode.removeChild(b);
      append(rest, box);
    });
    return b;
  }

  function append(items, box) {
    var frag = document.createDocumentFragment();
    var n = 0;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (n >= FIRST_ROWS) { frag.appendChild(moreButton(items.slice(i), box)); break; }
      if (it.folded) frag.appendChild(foldButton(it.folded));
      else frag.appendChild(it.make());
      n++;
    }
    box.appendChild(frag);
  }

  function draw() {
    diffEl.textContent = '';
    if (!res || res.identical) return;
    var rows = T.rows(res);
    var items;
    if (opts.view === 'sbs') {
      items = rows.map(function (r) { return { eq: r.type === 'eq', make: function () { return sbsRow(r); } }; });
    } else {
      items = uniLines(rows).map(function (l) { return { eq: l.kind === 'eq', make: function () { return uniRow(l); } }; });
    }
    var box = el('div', opts.view === 'sbs' ? 'td-sbs' : 'td-unified');
    if (opts.view === 'sbs') {
      var head = el('div', 'td-row td-head');
      head.appendChild(el('div', 'td-cell td-a', '変更前'));
      head.appendChild(el('div', 'td-cell td-b', '変更後'));
      box.appendChild(head);
    }
    append(fold(items), box);
    diffEl.appendChild(box);
  }

  /* ---------- 操作 ---------- */

  var SAMPLE_A = '# 設定ファイル\nserver.port = 8080\nserver.host = localhost\nlog.level = info\n\ncache.enabled = true\ncache.ttl = 300\n';
  var SAMPLE_B = '# 設定ファイル\nserver.port = 8443\nserver.host = localhost\nserver.tls = on\nlog.level = warn\n\ncache.enabled = true\n';

  var later = D.debounce(render, 250);
  aEl.addEventListener('input', later);
  bEl.addEventListener('input', later);
  D.$('#swap').addEventListener('click', function () { var t = aEl.value; aEl.value = bEl.value; bEl.value = t; render(); });
  D.$('#sample').addEventListener('click', function () { aEl.value = SAMPLE_A; bEl.value = SAMPLE_B; render(); });
  D.$('#clear').addEventListener('click', function () { aEl.value = ''; bEl.value = ''; render(); aEl.focus(); });
  D.$('#copy').addEventListener('click', function (e) { if (patchText) D.copy(patchText, e.currentTarget); });
  D.$('#save').addEventListener('click', function () { if (patchText) D.download('changes.diff', patchText, 'text/x-diff;charset=utf-8'); });

  render();
})();
