/* 文字数カウント：画面のつなぎ込み。数えるのは core.js（window.CharCount）、共通の処理は devkit.js（window.Devkit） */
(function () {
  'use strict';
  var D = window.Devkit, C = window.CharCount;
  var KEY = 'dk-char-count-v1';
  var UNITS = ['grapheme', 'codepoint', 'utf16', 'utf8'];
  var UNIT_NAME = { grapheme: '文字', codepoint: 'コードポイント', utf16: '単位', utf8: 'バイト' };
  var CHUNK = 100000;   // 1 回に数える長さ。あいだで画面に処理を返して、固まらないようにする
  var MAX_LIMIT = 100000000;
  var MAX_FILE = 8 * 1024 * 1024;

  // 保存するのは上限の設定だけ。入力した文章は保存しない
  var st = D.load(KEY, null, D.isObj) || {};
  var opts = {
    limit: Number.isInteger(st.limit) && st.limit >= 0 && st.limit <= MAX_LIMIT ? st.limit : 0,
    unit: UNITS.indexOf(st.unit) >= 0 ? st.unit : 'grapheme'
  };

  var inEl = D.$('#in'), statsEl = D.$('#stats'), busyEl = D.$('#busy');
  var limitEl = D.$('#limit'), unitEl = D.$('#unit'), limitOut = D.$('#limit-out'), limitBtn = D.$('#limit-select');
  var issuesEl = D.$('#issues'), eolEl = D.$('#eol');
  var job = 0;          // 数え直すたびに増やし、古い計算の続きを捨てる
  var last = null;      // 直前の結果
  var lastText = '';
  // 読み込んだファイルの中身。入力欄に入れると CRLF が LF に変わることがあるため、
  // 入力欄が読み込んだときのままなら、こちらを数える（改行の種類を確かめられるように）
  var fileText = null, fileShown = null, fileName = '';

  limitEl.value = opts.limit ? String(opts.limit) : '';
  unitEl.value = opts.unit;

  function persist() { D.save(KEY, opts); }
  function n(x) { return x.toLocaleString('ja-JP'); }

  function stat(label, value, note) {
    var div = document.createElement('div');
    var dt = document.createElement('dt');
    dt.textContent = label;
    var dd = document.createElement('dd');
    dd.textContent = value;
    div.appendChild(dt);
    div.appendChild(dd);
    if (note) {
      var p = document.createElement('dd');
      p.className = 'cc-note';
      p.textContent = note;
      div.appendChild(p);
    }
    statsEl.appendChild(div);
  }

  // 数えた文字列の位置を、入力欄の中の位置に直す（ファイルの CRLF が入力欄で LF になった分だけずれる）
  function shownIndex(index) {
    if (lastText === inEl.value) return index;
    var re = /\r\n/g, m, shift = 0;
    while ((m = re.exec(lastText)) !== null && m.index < index) shift++;
    return index - shift;
  }
  function select(index, length) {
    var a = shownIndex(index), b = shownIndex(index + length);
    inEl.focus();
    try { inEl.setSelectionRange(a, b); } catch (e) {}
  }

  function renderStats(r) {
    statsEl.textContent = '';
    stat('文字（見た目）', n(r.graphemes), r.approx ? 'おおよその数' : '書記素クラスタ');
    stat('コードポイント', n(r.codePoints));
    stat('UTF-16 の単位', n(r.utf16), 'JavaScript の length');
    stat('バイト（UTF-8）', n(r.utf8));
    stat('バイト（UTF-16）', n(r.utf16Bytes), 'BOM なし');
    stat('行', n(r.lines), '改行 ' + n(r.breaks) + ' 個');
    stat('空でない行', n(r.nonEmptyLines));
    stat('空白・改行を除く', n(r.noSpace), '文字（見た目）');
    stat('半角', n(r.half));
    stat('全角', n(r.full));
    stat('単語', n(r.words), '空白で区切った数');
    stat('段落', n(r.paragraphs), '空行で区切った数');
    D.msg(D.$('#approx'), r.approx ? 'このブラウザには Intl.Segmenter がないため、「文字（見た目）」はおおよその数です（一部の文字の組み合わせを正しく区切れません）' : '');
  }

  function renderLimit(r) {
    limitBtn.classList.add('dk-hidden');
    if (!r || !r.limit) { D.msg(limitOut, opts.limit ? '' : '上限を入れると、残りと超えた位置を示します'); return; }
    var L = r.limit, u = UNIT_NAME[L.unit];
    if (!L.over) { D.msg(limitOut, n(L.total) + ' / ' + n(L.max) + ' ' + u + '。あと ' + n(L.remaining) + ' ' + u + ' 入ります', 'ok'); return; }
    var where = L.cut >= 0 ? '。' + L.line + ' 行目の ' + L.col + ' 文字目から先が超えています（先頭から ' + n(L.fitted) + ' ' + u + 'までが上限の内側）' : '';
    D.msg(limitOut, n(L.total) + ' / ' + n(L.max) + ' ' + u + '。' + n(-L.remaining) + ' ' + u + ' 多すぎます' + where, 'ng');
    if (L.cut >= 0) limitBtn.classList.remove('dk-hidden');
  }

  function renderIssues(r, text) {
    issuesEl.textContent = '';
    var eol = r.lineEndings;
    if (eol.mixed) {
      var counts = { CRLF: r.crlf, LF: r.lf, CR: r.cr };
      var minor = eol.kinds.slice().sort(function (a, b) { return counts[a] - counts[b]; })[0];
      var pos = C.lineEndingPositions(text, minor, 20);
      D.msg(eolEl, '改行の種類が混ざっています（CRLF ' + n(r.crlf) + '・LF ' + n(r.lf) + '・CR ' + n(r.cr) + '）。少ない ' + minor + ' は ' + pos.map(function (p) { return p.line; }).join('・') + ' 行目' + (counts[minor] > pos.length ? 'ほか' : '') + 'の終わりにあります', 'warn');
    } else if (eol.kinds.length) {
      D.msg(eolEl, '改行はすべて ' + eol.kinds[0] + (eol.kinds[0] === 'CRLF' ? '（Windows の形）' : eol.kinds[0] === 'LF' ? '（Linux・macOS の形）' : '（古い Mac の形）') + 'です', 'ok');
    } else D.msg(eolEl, '');

    var any = false;
    Object.keys(C.KINDS).forEach(function (k) {
      var it = r.issues[k];
      if (!it.count) return;
      any = true;
      var box = document.createElement('details');
      box.className = 'cc-issue';
      if (k !== 'astral') box.open = true;
      var sum = document.createElement('summary');
      sum.textContent = C.KINDS[k].label + '：' + n(it.count) + ' 個';
      box.appendChild(sum);
      var hint = document.createElement('p');
      hint.className = 'dk-sub';
      hint.textContent = C.KINDS[k].hint;
      box.appendChild(hint);
      var ul = document.createElement('ul');
      it.items.forEach(function (x) {
        var li = document.createElement('li');
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'dk-btn ghost small';
        b.textContent = '選ぶ';
        b.setAttribute('aria-label', x.line + ' 行目 ' + x.col + ' 文字目の ' + x.codes + ' を選ぶ');
        b.addEventListener('click', function () { select(x.index, x.length); });
        var pos2 = document.createElement('span');
        pos2.textContent = x.line + ' 行 ' + x.col + ' 文字目';
        var code = document.createElement('code');
        code.textContent = x.codes;
        li.appendChild(b);
        li.appendChild(pos2);
        li.appendChild(code);
        if (k === 'astral') {
          var shown = document.createElement('span');
          shown.className = 'cc-glyph';
          shown.textContent = x.text;
          li.appendChild(shown);
        }
        ul.appendChild(li);
      });
      box.appendChild(ul);
      if (it.count > it.items.length) {
        var more = document.createElement('p');
        more.className = 'dk-sub';
        more.textContent = '先頭の ' + it.items.length + ' 個だけを示しています';
        box.appendChild(more);
      }
      issuesEl.appendChild(box);
    });
    if (!any && text) {
      var ok = document.createElement('p');
      ok.className = 'dk-msg ok';
      ok.textContent = '4 バイトの文字・見えない文字・特殊な空白・制御文字は見つかりませんでした';
      issuesEl.appendChild(ok);
    }
  }

  function show(r, text) {
    last = r;
    lastText = text;
    D.msg(busyEl, '');
    renderStats(r);
    renderLimit(r);
    renderIssues(r, text);
  }

  // 長い文章は CHUNK ごとに区切って数え、あいだで画面に処理を返す
  function count() {
    var my = ++job;
    var usingFile = fileText !== null && inEl.value === fileShown;
    if (!usingFile) fileText = null;
    var text = usingFile ? fileText : inEl.value;
    if (text.length > C.MAX_UNITS) {
      statsEl.textContent = '';
      stat('UTF-16 の単位', n(text.length), 'JavaScript の length');
      issuesEl.textContent = '';
      D.msg(eolEl, '');
      D.msg(limitOut, '');
      D.msg(busyEl, '長すぎるため、詳しくは数えません（' + n(C.MAX_UNITS) + ' 単位まで）', 'warn');
      last = null;
      return;
    }
    var counter = C.createCounter({ limit: opts.limit, unit: opts.unit });
    var cuts = text.length > CHUNK ? C.safeCuts(text, CHUNK) : [];
    var ends = cuts.concat([text.length]), i = 0, pos = 0;
    if (ends.length > 1) D.msg(busyEl, '数えています…');
    (function step() {
      if (my !== job) return;
      var end = ends[i++];
      counter.feed(text.slice(pos, end), pos);
      pos = end;
      if (i < ends.length) { setTimeout(step, 0); return; }
      show(counter.result(), text);
      if (usingFile) D.msg(busyEl, fileName + ' の中身を数えています（入力欄を書き換えると、入力欄の文章を数えます）');
    })();
  }

  var countSoon = D.debounce(count, 150);
  var countLater = D.debounce(count, 400);
  inEl.addEventListener('input', function () { (inEl.value.length > CHUNK ? countLater : countSoon)(); });

  limitEl.addEventListener('input', D.debounce(function () {
    var v = limitEl.value.trim();
    var num = v === '' ? 0 : Number(v);
    if (!Number.isInteger(num) || num < 0 || num > MAX_LIMIT) { D.msg(limitOut, '上限は 0〜' + n(MAX_LIMIT) + ' の整数で入れてください', 'ng'); return; }
    opts.limit = num;
    persist();
    count();
  }, 200));
  unitEl.addEventListener('change', function () {
    if (UNITS.indexOf(unitEl.value) < 0) return;
    opts.unit = unitEl.value;
    persist();
    count();
  });
  limitBtn.addEventListener('click', function () {
    if (last && last.limit && last.limit.cut >= 0) select(last.limit.cut, lastText.length - last.limit.cut);
  });
  D.$('#clear').addEventListener('click', function () { inEl.value = ''; fileText = null; D.msg(D.$('#paste-msg'), ''); count(); inEl.focus(); });

  // 貼り付けた文章の CR が、入力欄に入ったあとで消えていたら知らせる
  inEl.addEventListener('paste', function (e) {
    var pasted = '';
    try { pasted = e.clipboardData ? e.clipboardData.getData('text/plain') : ''; } catch (err) { pasted = ''; }
    if (pasted.indexOf('\r') < 0) return;
    setTimeout(function () {
      if (inEl.value.indexOf('\r') < 0) D.msg(D.$('#paste-msg'), '貼り付けた文章の改行には CR（CRLF など）がありましたが、入力欄では LF になりました。改行の種類を確かめるときは「ファイルを読む」を使ってください', 'warn');
    }, 0);
  });

  var fileEl = D.$('#file');
  D.$('#pick').addEventListener('click', function () { fileEl.click(); });
  fileEl.addEventListener('change', function () {
    var f = fileEl.files && fileEl.files[0];
    if (!f) return;
    if (f.size > MAX_FILE) { D.msg(busyEl, 'ファイルが大きすぎます（8MB まで）', 'ng'); return; }
    var reader = new FileReader();
    reader.onload = function () {
      fileText = String(reader.result);
      fileName = f.name;
      inEl.value = fileText;
      fileShown = inEl.value;
      D.msg(D.$('#paste-msg'), '');
      fileEl.value = '';
      count();
    };
    reader.onerror = function () { D.msg(busyEl, 'ファイルを読めませんでした', 'ng'); };
    reader.readAsText(f, 'utf-8');
  });
  D.$('#copy').addEventListener('click', function (e) {
    if (!last) return;
    var r = last;
    var text = ['文字（見た目）：' + r.graphemes, 'コードポイント：' + r.codePoints, 'UTF-16 の単位：' + r.utf16, 'バイト（UTF-8）：' + r.utf8,
      'バイト（UTF-16）：' + r.utf16Bytes, '行：' + r.lines, '空でない行：' + r.nonEmptyLines, '空白・改行を除く：' + r.noSpace,
      '半角：' + r.half, '全角：' + r.full, '単語：' + r.words, '段落：' + r.paragraphs].join('\n');
    D.copy(text, e.currentTarget);
  });

  count();
})();
