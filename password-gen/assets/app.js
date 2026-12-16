/* パスワード生成：画面のつなぎ込み。生成は core.js（window.PassGen）、共通の処理は devkit.js（window.Devkit） */
(function () {
  'use strict';
  var D = window.Devkit, P = window.PassGen;
  var KEY = 'dk-password-gen-v1';

  // 保存するのは設定だけ。作ったパスワードは保存しない（変数にだけ持ち、作り直すと捨てる）
  var st = D.load(KEY, null, D.isObj) || {};
  function int(v, min, max, def) { return Number.isInteger(v) && v >= min && v <= max ? v : def; }
  function bool(v, def) { return typeof v === 'boolean' ? v : def; }
  var opts = {
    length: int(st.length, P.MIN_LENGTH, P.MAX_LENGTH, 16),
    count: int(st.count, 1, P.MAX_COUNT, 5),
    upper: bool(st.upper, true), lower: bool(st.lower, true), digits: bool(st.digits, true), symbols: bool(st.symbols, true),
    symbolList: typeof st.symbolList === 'string' && st.symbolList.length <= 64 ? P.cleanSymbols(st.symbolList).symbols : P.SYMBOLS,
    excludeLookalike: bool(st.excludeLookalike, false),
    requireEach: bool(st.requireEach, true)
  };

  var lenEl = D.$('#len'), rangeEl = D.$('#len-range'), countEl = D.$('#count'), symEl = D.$('#symbols');
  var listEl = D.$('#list'), msgEl = D.$('#msg'), genBtn = D.$('#gen');
  var boxes = { upper: D.$('#set-upper'), lower: D.$('#set-lower'), digits: D.$('#set-digits'), symbols: D.$('#set-symbols'), excludeLookalike: D.$('#opt-lookalike'), requireEach: D.$('#opt-each') };
  var current = [];
  var canGenerate = !!P.systemFill();

  function persist() { D.save(KEY, opts); }

  function syncControls() {
    lenEl.value = String(opts.length);
    rangeEl.value = String(opts.length);
    countEl.value = String(opts.count);
    symEl.value = opts.symbolList;
    Object.keys(boxes).forEach(function (k) { boxes[k].checked = opts[k]; });
    symEl.disabled = !opts.symbols;
  }

  function renderStrength() {
    var e = P.entropy(opts);
    var bitsEl = D.$('#bits'), note = D.$('#bits-note'), meter = D.$('#meter');
    if (!e) { bitsEl.textContent = '—'; note.textContent = ''; meter.style.width = '0'; meter.className = ''; return; }
    var s = P.strength(e.bits);
    bitsEl.textContent = '';
    var strong = document.createElement('strong');
    strong.textContent = s.label;
    bitsEl.appendChild(strong);
    bitsEl.appendChild(document.createTextNode('  約 ' + Math.floor(e.bits) + ' ビット'));
    meter.style.width = Math.min(100, Math.round(e.bits / 128 * 100)) + '%';
    meter.className = 'lv' + s.level;
    var pool = P.buildSets(opts).reduce(function (a, x) { return a + x.chars.length; }, 0);
    note.textContent = pool + ' 種類の文字から ' + opts.length + ' 文字。作りうる数はおよそ 2 の ' + Math.floor(e.bits) + ' 乗通りです（区切り：40 ビット未満は弱い、64 未満はふつう、100 未満は強い）';
  }

  function render() {
    listEl.textContent = '';
    current.forEach(function (pw, i) {
      var li = document.createElement('li');
      var code = document.createElement('code');
      code.className = 'pg-pw';
      code.textContent = pw;
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'dk-btn ghost small';
      b.textContent = 'コピー';
      b.setAttribute('aria-label', (i + 1) + ' 番目をコピー');
      b.addEventListener('click', function () { D.copy(pw, b); });
      li.appendChild(code);
      li.appendChild(b);
      listEl.appendChild(li);
    });
  }

  function generate() {
    current = [];
    renderStrength();
    if (!canGenerate) {
      D.msg(msgEl, 'このブラウザでは安全な乱数（crypto.getRandomValues）が使えないため、パスワードを作りません。新しいブラウザで開いてください', 'ng');
      genBtn.disabled = true;
      render();
      return;
    }
    var r = P.generate(opts);
    if (r.error) { D.msg(msgEl, r.error, 'ng'); render(); return; }
    current = r.passwords;
    D.msg(msgEl, '');
    render();
  }

  function readNumber(el, min, max, key) {
    var v = Number(el.value);
    if (el.value.trim() === '' || !Number.isInteger(v) || v < min || v > max) {
      D.msg(msgEl, (key === 'length' ? '長さ' : '作る数') + 'は ' + min + '〜' + max + ' の整数で入れてください', 'ng');
      return false;
    }
    opts[key] = v;
    return true;
  }

  lenEl.addEventListener('input', D.debounce(function () {
    if (!readNumber(lenEl, P.MIN_LENGTH, P.MAX_LENGTH, 'length')) return;
    rangeEl.value = String(opts.length);
    persist();
    generate();
  }, 200));
  rangeEl.addEventListener('input', function () {
    opts.length = Number(rangeEl.value);
    lenEl.value = rangeEl.value;
    persist();
    generate();
  });
  countEl.addEventListener('input', D.debounce(function () {
    if (!readNumber(countEl, 1, P.MAX_COUNT, 'count')) return;
    persist();
    generate();
  }, 200));
  Object.keys(boxes).forEach(function (k) {
    boxes[k].addEventListener('change', function () {
      opts[k] = boxes[k].checked;
      symEl.disabled = !opts.symbols;
      persist();
      generate();
    });
  });
  symEl.addEventListener('input', D.debounce(function () {
    var c = P.cleanSymbols(symEl.value);
    opts.symbolList = c.symbols;
    persist();
    generate();
    if (c.dropped) D.msg(msgEl, '英数字・空白・ASCII 以外の文字は記号の一覧から外しました（使う記号：' + (c.symbols || 'なし') + '）', 'warn');
  }, 250));
  D.$('#symbols-reset').addEventListener('click', function () {
    opts.symbolList = P.SYMBOLS;
    symEl.value = P.SYMBOLS;
    persist();
    generate();
  });
  genBtn.addEventListener('click', generate);
  D.$('#copy-all').addEventListener('click', function (e) { if (current.length) D.copy(current.join('\n'), e.currentTarget); });

  syncControls();
  generate();
})();
