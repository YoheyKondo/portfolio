/* パーミッション計算：画面のつなぎ込み。計算は core.js（window.ChmodCalc）、共通の処理は devkit.js（window.Devkit） */
(function () {
  'use strict';
  var D = window.Devkit, C = window.ChmodCalc;
  var KEY = 'dk-chmod-calc-v1';
  // 保存するのは設定（対象と umask）だけ。入力したモードは保存しない
  var st = D.load(KEY, null, D.isObj) || {};
  var opts = {
    target: st.target === 'dir' ? 'dir' : 'file',
    umask: typeof st.umask === 'string' && /^[0-7]{1,4}$/.test(st.umask) ? st.umask : '022'
  };

  var inEl = D.$('#in'), msgEl = D.$('#msg'), outBody = D.$('#out tbody');
  var boxes = D.$$('input[data-bit]');
  var umaskEl = D.$('#umask');
  var mode = 0o755;
  var base = mode; // 足し引きの形（a+x など）を当てはめる元。入力欄を数字で書き直したときと、足し引きでない形を読んだときに更新する

  function persist() { D.save(KEY, opts); }
  function isDir() { return opts.target === 'dir'; }
  function name() { return isDir() ? 'dir' : 'file'; }

  function outRow(label, value) {
    var tr = document.createElement('tr');
    var th = document.createElement('th');
    th.scope = 'row';
    th.textContent = label;
    var td = document.createElement('td');
    var code = document.createElement('code');
    code.textContent = value;
    td.appendChild(code);
    var td2 = document.createElement('td');
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'dk-btn ghost small';
    b.textContent = 'コピー';
    b.setAttribute('aria-label', label + 'をコピー');
    b.addEventListener('click', function () { D.copy(value, b); });
    td2.appendChild(b);
    tr.appendChild(th);
    tr.appendChild(td);
    tr.appendChild(td2);
    outBody.appendChild(tr);
  }

  function list(el, items) {
    el.textContent = '';
    items.forEach(function (it) {
      var li = document.createElement('li');
      if (it.who) {
        var b = document.createElement('strong');
        b.textContent = it.who + '：';
        li.appendChild(b);
        li.appendChild(document.createTextNode(it.text));
      } else {
        li.textContent = it;
      }
      el.appendChild(li);
    });
  }

  // 画面全体をいまの mode に合わせる。fromInput のときは入力欄を書き換えない（入力中の文字を壊さないため）
  function render(fromInput) {
    boxes.forEach(function (b) { b.checked = (mode & Number(b.getAttribute('data-bit'))) !== 0; });
    if (!fromInput) { inEl.value = C.toShortOctal(mode); base = mode; }
    outBody.textContent = '';
    outRow('8 進数', C.toShortOctal(mode));
    outRow('8 進数（4 桁）', C.toOctal(mode));
    outRow('記号（ls -l）', (isDir() ? 'd' : '-') + C.toSymbolic(mode));
    outRow('chmod（数字）', 'chmod ' + C.toShortOctal(mode) + ' ' + name());
    outRow('chmod（記号）', 'chmod ' + C.toChmodSymbolic(mode) + ' ' + name());
    var ex = C.explain(mode, isDir());
    list(D.$('#explain'), ex.lines);
    list(D.$('#explain-notes'), ex.notes);
    D.$('#warn').textContent = ex.warn.join('。');
    D.$('#warn').className = 'dk-msg warn';
  }

  function readInput() {
    var r = C.parse(inEl.value, base, { isDir: isDir(), umask: C.umask(opts.umask).mask });
    if (r.empty) { D.msg(msgEl, 'モードを入れてください'); return; }
    if (r.error) { D.msg(msgEl, r.error, 'ng'); return; }
    var notes = [];
    if (r.type === 'd' && !isDir()) { opts.target = 'dir'; targetSw.set('dir'); notes.push('先頭が d なので、ディレクトリとして説明します'); }
    else if (r.type && r.type !== 'd' && isDir()) { opts.target = 'file'; targetSw.set('file'); notes.push('先頭が ' + r.type + ' なので、ファイルとして説明します'); }
    if (r.form === 'symbolic' && r.relative) notes.push('足し引きする形なので、元のモード ' + C.toShortOctal(base) + ' に当てはめました');
    if (r.form === 'symbolic' && r.implicit) notes.push('u・g・o・a を省いた部分は、umask ' + opts.umask + ' で立っているビットを変えずに計算しました（GNU chmod と同じ）');
    if (r.leadingZero) notes.push('先頭に 0 を足した書き方は、GNU chmod ではディレクトリの setuid・setgid も消す指定になります');
    mode = r.mode;
    if (!(r.form === 'symbolic' && r.relative)) base = mode;
    render(true);
    D.msg(msgEl, notes.join('。'), notes.length ? '' : 'ok');
  }

  function renderUmask() {
    var body = D.$('#umask-out tbody'), m = D.$('#umask-msg');
    body.textContent = '';
    var r = C.umask(umaskEl.value);
    if (r.error) { D.msg(m, r.error, 'ng'); return; }
    opts.umask = umaskEl.value.trim();
    persist();
    [['新しいファイル', '666', r.file], ['新しいディレクトリ', '777', r.dir]].forEach(function (x) {
      var tr = document.createElement('tr');
      var th = document.createElement('th');
      th.scope = 'row';
      th.textContent = x[0];
      tr.appendChild(th);
      [x[1] + ' − ' + C.toShortOctal(r.mask).slice(-3) + ' → ' + C.toShortOctal(x[2]), C.toSymbolic(x[2])].forEach(function (t) {
        var td = document.createElement('td');
        td.className = 'dk-mono';
        td.textContent = t;
        tr.appendChild(td);
      });
      var td = document.createElement('td');
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'dk-btn ghost small';
      b.textContent = 'これを見る';
      b.setAttribute('aria-label', x[0] + 'のモード ' + C.toShortOctal(x[2]) + ' を上で見る');
      b.addEventListener('click', function () {
        mode = x[2];
        if (x[0] === '新しいディレクトリ') targetSw.set('dir'); else targetSw.set('file');
        render(false);
        D.msg(msgEl, '');
      });
      td.appendChild(b);
      tr.appendChild(td);
      body.appendChild(tr);
    });
    D.msg(m, '「−」は引き算ではなく、umask で立っているビットを落とす計算です（666 と umask 033 なら 644）。umask -S の形では ' + C.toChmodSymbolic(r.dir) + (r.ignoredHigh ? '。4 桁目は umask では使われません' : ''));
  }

  var targetSw = D.switchGroup(D.$('#target'), opts.target, function (v) { opts.target = v; persist(); render(true); });

  boxes.forEach(function (b) {
    b.addEventListener('change', function () {
      var bit = Number(b.getAttribute('data-bit'));
      mode = b.checked ? mode | bit : mode & ~bit;
      render(false);
      D.msg(msgEl, '');
    });
  });
  inEl.addEventListener('input', D.debounce(readInput, 250));
  umaskEl.value = opts.umask;
  umaskEl.addEventListener('input', D.debounce(renderUmask, 120));

  var presetEl = D.$('#presets');
  C.PRESETS.forEach(function (p) {
    var li = document.createElement('li');
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'dk-btn' + (p.warn ? ' ghost cm-danger' : ' ghost');
    b.textContent = C.toShortOctal(p.mode) + '（' + C.toSymbolic(p.mode) + '）';
    b.addEventListener('click', function () { mode = p.mode; render(false); D.msg(msgEl, ''); });
    var span = document.createElement('span');
    span.textContent = p.note;
    if (p.warn) span.className = 'dk-warn';
    li.appendChild(b);
    li.appendChild(span);
    presetEl.appendChild(li);
  });

  readInput();
  renderUmask();
})();
