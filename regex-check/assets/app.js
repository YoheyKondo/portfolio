/* 正規表現チェッカー：画面のつなぎ込み。式の読み取りと実行は core.js（window.RegexCheck）、
   重い実行は worker.js、共通の処理は devkit.js（window.Devkit） */
(function () {
  'use strict';
  var D = window.Devkit, RC = window.RegexCheck;
  var KEY = 'dk-regex-check-v1';
  var TABLE_ROWS = 200;
  var SYNC_TEXT = 20000;
  var FLAG_ORDER = 'dgimsuvy';

  // 保存するのは「JavaScript と PHP のどちらか」と「フラグの選び方」だけ。式や文字列は保存しない
  var st = D.load(KEY, null, D.isObj) || {};
  var settings = { flavor: st.flavor === 'php' ? 'php' : 'js', flags: cleanFlags(st.flags) };

  function cleanFlags(f) {
    if (typeof f !== 'string' || f.length > 16 || !/^[dgimsuvy]*$/.test(f)) return 'gu';
    var out = FLAG_ORDER.split('').filter(function (c) { return f.indexOf(c) >= 0; }).join('');
    if (out.indexOf('u') >= 0 && out.indexOf('v') >= 0) out = out.replace('v', '');
    return out;
  }
  function persist() { D.save(KEY, settings); }

  var SAMPLE = '受付番号 2026-12 と ２０２６-１２\n次回：2027-01（予定）\r\nお問い合わせ：hello@example.com\n';
  // 画面を開いているあいだだけ、それぞれの式を覚えておく
  var mem = {
    js: { pattern: '(?<year>\\d{4})-(\\d{2})', replacement: '$2/$<year>' },
    php: { pattern: '/(?P<year>\\d{4})-(\\d{2})/u', replacement: '$2/$1' },
  };
  var dirty = false;

  var patEl = D.$('#pattern'), textEl = D.$('#text'), repEl = D.$('#replacement');
  var hlEl = D.$('#hl'), rowsEl = D.$('#rows'), replacedEl = D.$('#replaced');
  var patMsg = D.$('#pat-msg'), runMsg = D.$('#run-msg'), tableMsg = D.$('#table-msg');
  var approxEl = D.$('#approx');
  var flagBoxes = D.$$('#js-flags input[data-flag]');

  patEl.value = mem[settings.flavor].pattern;
  repEl.value = mem[settings.flavor].replacement;
  textEl.value = SAMPLE;

  var flavor = D.switchGroup(D.$('#flavor'), settings.flavor, function (v) {
    if (v === settings.flavor) return;
    var from = settings.flavor;
    if (dirty) convertInto(from, v);
    else mem[from] = { pattern: patEl.value, replacement: repEl.value };
    settings.flavor = v;
    persist();
    patEl.value = mem[v].pattern;
    repEl.value = mem[v].replacement;
    dirty = false;
    run();
  });

  // いまの式を、もう一方の書き方に直して覚えておく（直せないときは前の式のまま）
  function convertInto(from, to) {
    mem[from] = { pattern: patEl.value, replacement: repEl.value };
    if (!patEl.value) return false;
    if (from === 'js') {
      var j = RC.parseJsInput(patEl.value, settings.flags);
      var r = RC.jsToPhp(j.source, j.flags, repEl.value);
      if (!r.ok) return false;
      mem[to] = { pattern: r.pattern, replacement: r.replacement === null ? (repEl.value ? mem[to].replacement : '') : r.replacement };
      return true;
    }
    var p = RC.phpToJs(patEl.value, repEl.value);
    if (!p.ok) return false;
    mem[to] = { pattern: p.source, replacement: p.replacement === null ? '' : p.replacement };
    var keepD = settings.flags.indexOf('d') >= 0 ? 'd' : '';
    settings.flags = cleanFlags(keepD + p.flags);
    return true;
  }

  /* ---------- 表示のための小さな道具 ---------- */
  function vis(s, max) {
    var t = String(s);
    var cut = max && t.length > max;
    if (cut) t = t.slice(0, max);
    t = t.replace(/\r/g, '␍').replace(/\n/g, '↵').replace(/\t/g, '⇥');
    return cut ? t + '…' : t;
  }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }

  /* ---------- フラグと説明 ---------- */
  function currentJs() { return RC.parseJsInput(patEl.value, settings.flags); }

  function renderControls() {
    var php = settings.flavor === 'php';
    D.$('#js-flags').classList.toggle('dk-hidden', php);
    D.$('#pat-label').textContent = php ? '正規表現（区切り文字と修飾子ごと）' : '正規表現';
    patEl.placeholder = php ? '例：/(?P<year>\\d{4})-(\\d{2})/u' : '例：(?<year>\\d{4})-(\\d{2}) または /…/gu';
    D.$('#pat-help').textContent = php
      ? '区切り文字は / # ~ { } など。使える修飾子：i m s x u U D A n J。日本語を扱うなら u を付けます（' + RC.PCRE_VERSION + ' の動きに合わせています）'
      : '/…/gi のように前後の / とフラグごと書くこともできます';
    D.$('#rep-label').textContent = php ? '置換文字列（preg_replace）' : '置換文字列（String.prototype.replace）';
    D.$('#rep-help').textContent = php
      ? '$1・\\1・${1} がグループ、$0 が一致全体です。$ そのものは \\$ と書きます'
      : '$1・$<名前> がグループ、$& が一致全体、$$ が $ そのものです';
    var j = currentJs();
    flagBoxes.forEach(function (b) {
      var f = b.getAttribute('data-flag');
      b.checked = (j.literal ? j.flags : settings.flags).indexOf(f) >= 0;
      b.disabled = j.literal;
    });
    D.$('#text-count').textContent = countText();
  }
  function countText() {
    var t = textEl.value;
    if (!t) return '';
    var s = t.length.toLocaleString() + ' 文字';
    if (settings.flavor === 'php') s += '・' + RC.utf8Length(t).toLocaleString() + ' バイト（UTF-8）';
    return s;
  }

  function renderDiff() {
    var list = D.$('#diff-list'), other = D.$('#other'), snippet = D.$('#snippet'), otherMsg = D.$('#other-msg');
    var php = settings.flavor === 'php';
    clear(list);
    D.msg(otherMsg, '');
    D.$('#other-label').textContent = php ? 'JavaScript で書くと（正規表現リテラル）' : 'PHP で書くと（単一引用符の文字列）';
    D.$('#use-other').textContent = php ? 'JavaScript に切り替えて試す' : 'PHP に切り替えて試す';
    other.textContent = '';
    snippet.textContent = '';
    if (!patEl.value) { D.$('#diff-lead').textContent = '正規表現を入れると、ここに違いと書き直した式を示します。'; return; }
    var r;
    if (php) r = RC.phpToJs(patEl.value, repEl.value);
    else { var j = currentJs(); r = RC.jsToPhp(j.source, j.flags, repEl.value); }
    var notes = r.notes || [];
    notes.forEach(function (n) {
      var li = el('li');
      li.appendChild(el('span', 'dk-chip', n.token));
      li.appendChild(document.createTextNode(' ' + n.text));
      list.appendChild(li);
    });
    (r.unsupported || []).forEach(function (u) {
      var li = el('li', 'dk-warn');
      li.appendChild(el('span', 'dk-chip warn', '書き直せない'));
      li.appendChild(document.createTextNode(' ' + u.text));
      list.appendChild(li);
    });
    D.$('#diff-lead').textContent = notes.length
      ? 'この式で、JavaScript と PHP の意味がずれるところや書き方が違うところ（' + notes.length + ' 件）'
      : 'この式では、書き方や意味の違いは見つかりませんでした。';
    if (!r.ok) {
      D.msg(otherMsg, r.error ? r.error.msg : 'この式は書き直せませんでした', r.error ? 'ng' : 'warn');
      return;
    }
    other.textContent = php ? r.literal : r.quoted;
    snippet.textContent = r.snippet;
    var extra = [];
    if (php && r.groupShift) extra.push('(?>…) などを書き直したため、グループの番号が変わります（PHP → JavaScript：' + r.groupShift + '）');
    if (php && r.approx && r.approx.length) extra = extra.concat(r.approx);
    if (php && r.flags.indexOf('y') >= 0) extra.push('A 修飾子（または先頭の \\G）は y フラグにしています。matchAll では続けて一致する分だけ見つかります');
    D.msg(otherMsg, extra.join(' '), extra.length ? 'warn' : '');
  }

  /* ---------- 実行（Worker で動かし、時間がかかりすぎたら止める） ---------- */
  var worker = null, workerBroken = typeof Worker === 'undefined';
  var jobId = 0, pending = null, timer = null, busyTimer = null;

  function stopWorker() {
    if (worker) { worker.terminate(); worker = null; }
    pending = null;
    clearTimeout(timer);
    clearTimeout(busyTimer);
  }
  function getWorker() {
    if (workerBroken) return null;
    if (worker) return worker;
    try {
      worker = new Worker('assets/worker.js');
    } catch (e) {
      workerBroken = true;
      return null;
    }
    worker.onmessage = function (e) {
      var data = e.data || {};
      if (!pending || data.id !== pending.id) return;
      var req = pending.req;
      pending = null;
      clearTimeout(timer);
      clearTimeout(busyTimer);
      showResult(data.res, req);
    };
    worker.onerror = function (e) {
      if (e && e.preventDefault) e.preventDefault();
      // ファイルを直接開いたときなど、Worker を読めない環境では画面の中で動かす
      workerBroken = true;
      stopWorker();
      run();
    };
    return worker;
  }

  function run() {
    renderControls();
    renderDiff();
    var req = { flavor: settings.flavor, pattern: patEl.value, flags: settings.flags, text: textEl.value, replacement: repEl.value };
    // 前の実行が終わっていなければ、Worker ごと止めて作り直す
    if (pending) stopWorker();
    if (!req.pattern) { showEmpty('正規表現を入れると、ここに一致した部分を示します'); return; }
    jobId += 1;
    req.id = jobId;
    var w = getWorker();
    if (!w) {
      var limited = req.text.length > SYNC_TEXT && req.text.length <= RC.LIMITS.text;
      if (limited) req.text = req.text.slice(0, SYNC_TEXT);
      var res;
      try { res = RC.execute(req); } catch (e) { res = { ok: false, error: { kind: 'internal', msg: String((e && e.message) || e) } }; }
      if (limited && res.ok) res.warnings = (res.warnings || []).concat(['この環境では途中で止める仕組みが使えないため、最初の ' + SYNC_TEXT.toLocaleString() + ' 文字だけで試しています。']);
      showResult(res, req);
      return;
    }
    var id = jobId;
    pending = { id: id, req: req };
    busyTimer = setTimeout(function () { if (pending && pending.id === id) D.msg(runMsg, '探しています…', ''); }, 200);
    timer = setTimeout(function () {
      if (!pending || pending.id !== id) return;
      stopWorker();
      showEmpty('');
      D.msg(runMsg, RC.LIMITS.timeoutMs / 1000 + ' 秒たっても終わらないため止めました。(a+)+ のように、くり返しの中にくり返しがある式は、一致しない文字列で時間が急に増えることがあります（PHP でも preg_* がエラーで false を返すことがあります）', 'ng');
    }, RC.LIMITS.timeoutMs);
    w.postMessage(req);
  }

  function showEmpty(message) {
    clear(hlEl);
    hlEl.textContent = textEl.value;
    clear(rowsEl);
    clear(approxEl);
    replacedEl.textContent = '';
    D.msg(tableMsg, '');
    D.msg(patMsg, '');
    D.msg(runMsg, message, '');
  }

  function showResult(res, req) {
    clearTimeout(busyTimer);
    clear(approxEl);
    if (!res || !res.ok) {
      showEmpty('');
      var e = (res && res.error) || { msg: '一致を探せませんでした' };
      var errText = e.msg;
      if (e.kind === 'php' && e.en) errText += '（PHP では警告「preg_match_all(): ' + (/^(Unknown modifier|No ending|Delimiter|Empty regular|The \/e)/.test(e.en) ? '' : 'Compilation failed: ') + e.en + '」が出て false が返ります）';
      if (e.kind === 'unsupported') errText = 'この書き方はブラウザでは再現できないため、試せません。' + e.msg;
      D.msg(patMsg, errText, e.kind === 'unsupported' ? 'warn' : 'ng');
      return;
    }
    D.msg(patMsg, '');
    var text = req && typeof req.text === 'string' ? req.text : textEl.value;
    renderHighlight(text, res.matches);
    renderTable(res);
    replacedEl.textContent = res.replaced === null ? '' : res.replaced;
    var n = res.matches.length;
    var head = n ? n.toLocaleString() + ' 件一致しました' + (res.truncated ? '（' + RC.LIMITS.matches.toLocaleString() + ' 件で打ち切りました）' : '') : '一致しませんでした';
    if (settings.flavor === 'js' && n === 1 && !res.global) head += '（g フラグがないので、最初の 1 件だけです）';
    D.msg(runMsg, head, n ? 'ok' : '');
    (res.approx || []).forEach(function (k) { if (RC.APPROX[k]) approxEl.appendChild(el('li', 'dk-warn', RC.APPROX[k])); });
    (res.warnings || []).forEach(function (w) { approxEl.appendChild(el('li', 'dk-warn', w)); });
    if (res.replaceTruncated) approxEl.appendChild(el('li', 'dk-warn', '置換した結果は、打ち切った件数までのものです。'));
  }

  function renderHighlight(text, matches) {
    clear(hlEl);
    var frag = document.createDocumentFragment();
    var cur = 0;
    matches.forEach(function (m, i) {
      var s = Math.max(m.start, cur), e = Math.max(m.end, s);
      if (s > cur) frag.appendChild(document.createTextNode(text.slice(cur, s)));
      if (e === s) {
        var z = el('span', 'rc-empty');
        z.title = (i + 1) + ' 件目：空の一致（位置 ' + m.start + '）';
        frag.appendChild(z);
      } else {
        var mk = el('mark', i % 2 ? 'rc-alt' : '');
        var piece = text.slice(s, e);
        mk.textContent = piece.replace(/\r/g, '␍').replace(/\n/g, '↵\n');
        mk.title = (i + 1) + ' 件目（位置 ' + m.start + '〜' + m.end + '）';
        frag.appendChild(mk);
      }
      cur = e;
    });
    if (cur < text.length) frag.appendChild(document.createTextNode(text.slice(cur)));
    hlEl.appendChild(frag);
  }

  function renderTable(res) {
    clear(rowsEl);
    var php = settings.flavor === 'php';
    var frag = document.createDocumentFragment();
    res.matches.slice(0, TABLE_ROWS).forEach(function (m) {
      var tr = el('tr');
      tr.appendChild(el('td', '', String(m.n)));
      var pos = m.start + '〜' + m.end;
      if (php) pos += '（バイト ' + m.bstart + '）';
      tr.appendChild(el('td', 'dk-mono', pos));
      var td = el('td', 'dk-mono');
      if (m.text === '') td.appendChild(el('span', 'dk-sub', '（空）'));
      else td.textContent = vis(m.text, 200);
      tr.appendChild(td);
      var g = el('td', 'rc-groups');
      if (!m.groups.length) g.appendChild(el('span', 'dk-sub', 'なし'));
      m.groups.forEach(function (x, k) {
        var row = el('div');
        var label = (k + 1) + (res.groupNames && res.groupNames[k + 1] ? ' ' + res.groupNames[k + 1] : '');
        row.appendChild(el('span', 'dk-chip', label));
        if (!x) row.appendChild(el('span', 'dk-sub', ' 未一致'));
        else if (x.text === '') row.appendChild(el('span', 'dk-sub', ' （空）'));
        else row.appendChild(el('code', '', vis(x.text, 120)));
        g.appendChild(row);
      });
      tr.appendChild(g);
      frag.appendChild(tr);
    });
    rowsEl.appendChild(frag);
    D.msg(tableMsg, res.matches.length > TABLE_ROWS ? '一覧には最初の ' + TABLE_ROWS + ' 件だけを示しています（ハイライトはすべて）' : '', '');
  }

  /* ---------- 入力のつなぎ込み ---------- */
  var debounced = D.debounce(run, 120);
  patEl.addEventListener('input', function () { dirty = true; debounced(); });
  repEl.addEventListener('input', function () { dirty = true; debounced(); });
  textEl.addEventListener('input', function () { D.$('#text-count').textContent = countText(); debounced(); });
  flagBoxes.forEach(function (b) {
    b.addEventListener('change', function () {
      var f = b.getAttribute('data-flag');
      var flags = settings.flags.replace(f, '');
      if (b.checked) {
        flags += f;
        if (f === 'u') flags = flags.replace('v', '');
        if (f === 'v') flags = flags.replace('u', '');
      }
      settings.flags = cleanFlags(flags);
      persist();
      dirty = true;
      run();
    });
  });
  D.$('#sample').addEventListener('click', function () { textEl.value = SAMPLE; run(); });
  D.$('#clear').addEventListener('click', function () { textEl.value = ''; run(); textEl.focus(); });
  D.$('#copy-replaced').addEventListener('click', function (e) { D.copy(replacedEl.textContent, e.currentTarget); });
  D.$('#copy-other').addEventListener('click', function (e) { D.copy(D.$('#other').textContent, e.currentTarget); });
  D.$('#copy-snippet').addEventListener('click', function (e) { D.copy(D.$('#snippet').textContent, e.currentTarget); });
  D.$('#use-other').addEventListener('click', function () {
    var to = settings.flavor === 'php' ? 'js' : 'php';
    if (!convertInto(settings.flavor, to)) { D.msg(D.$('#other-msg'), 'この式は書き直せないため、切り替えられません', 'warn'); return; }
    dirty = false;
    flavor.set(to);
  });

  run();
})();
