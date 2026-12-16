/* CRON式メーカー：画面のつなぎ込み。式の処理は core.js（window.CronMaker）、共通の処理は devkit.js（window.Devkit） */
(function () {
  'use strict';
  var D = window.Devkit, C = window.CronMaker;
  var KEY = 'dk-cron-builder-v1';

  // 保存するのは設定だけ。式・コマンド・ユーザー名・パス・メールの宛先は保存しない
  var st = D.load(KEY, null, D.isObj) || {};
  function pick(v, list, def) { return list.indexOf(v) >= 0 ? v : def; }
  var opts = {
    fmt: pick(st.fmt, ['crontab', 'eb', 'gha'], 'crontab'),
    think: pick(st.think, ['jst', 'utc'], 'jst'),
    server: pick(st.server, ['jst', 'utc'], 'jst'),
    tzway: pick(st.tzway, ['convert', 'ctz'], 'convert'),
    sys: st.sys === true,
    output: pick(st.output, ['none', 'discard', 'log', 'mail'], 'none'),
    flock: st.flock === true,
    esc: st.esc !== false
  };
  function persist() { D.save(KEY, opts); }

  var KINDS = [
    { k: 'min', ja: '分', lo: 0, hi: 59 }, { k: 'hour', ja: '時', lo: 0, hi: 23 }, { k: 'dom', ja: '日', lo: 1, hi: 31 },
    { k: 'mon', ja: '月', lo: 1, hi: 12 }, { k: 'dow', ja: '曜日', lo: 0, hi: 6 }, { k: 'year', ja: '年', lo: 1970, hi: 2199 }
  ];
  var PRESET_LABELS = {
    everyMin: '毎分', stepMin: 'n分ごと', hourly: '毎時 n分', daily: '毎日 h:m', weekday: '平日 h:m', weekly: '毎週 曜日 h:m',
    monthly: '毎月 d日 h:m', monthEnd: '毎月末 h:m（EventBridge の L だけ）', yearly: '毎年 M月d日 h:m', rate: 'rate() で一定の間隔'
  };
  var PARAMS = {
    everyMin: [], stepMin: ['n'], hourly: ['m'], daily: ['h', 'm'], weekday: ['h', 'm'], weekly: ['w', 'h', 'm'],
    monthly: ['d', 'h', 'm'], monthEnd: ['h', 'm'], yearly: ['mon', 'd', 'h', 'm'], rate: ['rv', 'ru']
  };
  var STEPS = [1, 2, 3, 4, 5, 6, 10, 12, 15, 20, 30];

  var exprEl = D.$('#expr'), presetEl = D.$('#preset');
  var eds = C.preset('weekday', { h: 9, m: 0 });

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function option(sel, value, text) { var o = el('option', '', text); o.value = String(value); sel.appendChild(o); return o; }
  function show(node, on) { node.classList.toggle('dk-hidden', !on); }
  function num(v) { return v === '' ? NaN : Number(v); }

  /* ---------- よく使う形 ---------- */
  STEPS.forEach(function (n) { option(D.$('#p-n'), n, n + '分ごと'); });
  D.$('#p-n').value = '5';
  C.WD_JA.forEach(function (w, i) { option(D.$('#p-w'), i, w + '曜'); });
  D.$('#p-w').value = '1';
  for (var mo = 1; mo <= 12; mo++) option(D.$('#p-mon'), mo, mo + '月');

  function fillPresets() {
    var cur = presetEl.value || 'weekday';
    presetEl.textContent = '';
    C.PRESETS.forEach(function (p) {
      if (p === 'rate' && opts.fmt !== 'eb') return;
      var o = option(presetEl, p, PRESET_LABELS[p]);
      if (p === 'monthEnd' && opts.fmt !== 'eb') o.disabled = true;
    });
    var ok = D.$$('option', presetEl).some(function (o) { return o.value === cur && !o.disabled; });
    presetEl.value = ok ? cur : 'weekday';
    showParams();
  }
  function showParams() {
    var need = PARAMS[presetEl.value] || [];
    ['n', 'h', 'm', 'w', 'd', 'mon', 'rv', 'ru'].forEach(function (p) { show(D.$('#pb-' + p), need.indexOf(p) >= 0); });
  }
  function applyPreset() {
    var name = presetEl.value;
    D.msg(D.$('#preset-msg'), '');
    if (name === 'rate') {
      var r = C.rateExpr(num(D.$('#p-rv').value), D.$('#p-ru').value);
      if (r.error) { D.msg(D.$('#preset-msg'), r.error, 'ng'); return; }
      exprEl.value = r.expr;
      render();
      return;
    }
    var a = { n: num(D.$('#p-n').value), h: num(D.$('#p-h').value), m: num(D.$('#p-m').value), w: num(D.$('#p-w').value), d: num(D.$('#p-d').value), mon: num(D.$('#p-mon').value) };
    var bad = [['h', 0, 23, '時'], ['m', 0, 59, '分'], ['d', 1, 31, '日']].filter(function (x) {
      return (PARAMS[name] || []).indexOf(x[0]) >= 0 && !(a[x[0]] >= x[1] && a[x[0]] <= x[2] && Math.floor(a[x[0]]) === a[x[0]]);
    });
    if (bad.length) { D.msg(D.$('#preset-msg'), bad.map(function (x) { return x[3] + 'は ' + x[1] + '〜' + x[2] + ' の整数で入れてください'; }).join('。'), 'ng'); return; }
    eds = C.preset(name, a);
    writeEditors();
    build(D.$('#preset-msg'));
  }

  /* ---------- 欄ごとの指定 ---------- */
  function labeled(text, control, cls) {
    var l = el('label', 'dk-field' + (cls ? ' ' + cls : ''));
    l.appendChild(el('span', '', text));
    l.appendChild(control);
    return l;
  }
  function numInput(id, lo, hi) {
    var i = el('input', 'dk-mono'); i.type = 'number'; i.id = id; i.min = String(lo); i.max = String(hi); i.inputMode = 'numeric';
    return i;
  }
  function dowSelect(id) { var s = el('select'); s.id = id; C.WD_JA.forEach(function (w, i) { option(s, i, w + '曜'); }); return s; }

  function makeEditors() {
    var box = D.$('#fields');
    KINDS.forEach(function (K) {
      var fs = el('fieldset', 'cb-fs'); fs.id = 'fs-' + K.k;
      fs.appendChild(el('legend', '', K.k === 'dow' ? '曜日' : K.ja + '（' + K.lo + '〜' + K.hi + '）'));
      var mode = el('select'); mode.id = 'mode-' + K.k;
      fs.appendChild(labeled('指定のしかた', mode));
      var parts = el('div', 'cb-parts');
      var list = el('div', 'cb-part'); list.setAttribute('data-show', 'list');
      if (K.k === 'dow') {
        var g = el('div', 'dk-row'); g.setAttribute('role', 'group'); g.setAttribute('aria-label', '曜日を選ぶ');
        C.WD_JA.forEach(function (w, i) {
          var l = el('label', 'dk-check'), c = el('input'); c.type = 'checkbox'; c.id = 'dow-' + i; c.value = String(i);
          l.appendChild(c); l.appendChild(document.createTextNode(w));
          g.appendChild(l);
        });
        list.appendChild(g);
      } else {
        var t = el('input', 'dk-mono'); t.type = 'text'; t.id = 'list-' + K.k; t.maxLength = 200; t.spellcheck = false; t.autocomplete = 'off';
        t.placeholder = K.k === 'min' ? '0,30' : K.k === 'hour' ? '9,12,18' : K.k === 'dom' ? '1,15' : K.k === 'mon' ? '1,4,7,10' : '2027';
        list.appendChild(labeled('値（「,」で区切る。1-5 のような範囲も可）', t));
      }
      parts.appendChild(list);
      var range = el('div', 'cb-part dk-row'); range.setAttribute('data-show', 'range');
      range.appendChild(labeled('はじめ', K.k === 'dow' ? dowSelect('from-' + K.k) : numInput('from-' + K.k, K.lo, K.hi)));
      range.appendChild(labeled('終わり', K.k === 'dow' ? dowSelect('to-' + K.k) : numInput('to-' + K.k, K.lo, K.hi)));
      parts.appendChild(range);
      if (C.MODES[K.k].indexOf('step') >= 0) {
        var step = el('div', 'cb-part dk-row'); step.setAttribute('data-show', 'step');
        step.appendChild(labeled('はじめ', numInput('start-' + K.k, K.lo, K.hi)));
        step.appendChild(labeled('間隔', numInput('every-' + K.k, 1, K.hi - K.lo)));
        parts.appendChild(step);
      }
      if (K.k === 'dom') {
        var nw = el('div', 'cb-part'); nw.setAttribute('data-show', 'nearW');
        nw.appendChild(labeled('この日に最も近い平日', numInput('n-dom', 1, 31)));
        parts.appendChild(nw);
      }
      if (K.k === 'dow') {
        var nth = el('div', 'cb-part dk-row'); nth.setAttribute('data-show', 'nth lastDow');
        nth.appendChild(labeled('曜日', dowSelect('w-dow')));
        var k = el('select'); k.id = 'k-dow';
        for (var i = 1; i <= 5; i++) option(k, i, '第' + i);
        nth.appendChild(labeled('何回目', k, 'cb-k'));
        parts.appendChild(nth);
      }
      fs.appendChild(parts);
      box.appendChild(fs);
      fs.addEventListener('change', function () { readEditor(K); showParts(K); build(D.$('#fields-msg')); });
      fs.addEventListener('input', D.debounce(function (e) { if (e.target.type === 'text' || e.target.type === 'number') { readEditor(K); build(D.$('#fields-msg')); } }, 120));
    });
  }
  function fillModes() {
    KINDS.forEach(function (K) {
      var sel = D.$('#mode-' + K.k), cur = (eds[K.k] || {}).mode || 'every';
      sel.textContent = '';
      C.MODES[K.k].forEach(function (m) {
        if (C.EB_ONLY[m] && opts.fmt !== 'eb') return;
        option(sel, m, C.modeLabel(m));
      });
      sel.value = D.$$('option', sel).some(function (o) { return o.value === cur; }) ? cur : 'every';
      showParts(K);
    });
    show(D.$('#fs-year'), opts.fmt === 'eb');
  }
  function showParts(K) {
    var m = D.$('#mode-' + K.k).value;
    D.$$('[data-show]', D.$('#fs-' + K.k)).forEach(function (p) { show(p, p.getAttribute('data-show').split(' ').indexOf(m) >= 0); });
    var kBox = D.$('.cb-k', D.$('#fs-' + K.k));
    if (kBox) show(kBox, m === 'nth'); // 「最後の○曜日」には何回目が要らない
  }
  /* 「1,15」「1-5」を数の並びにする。範囲の外や読めない項目は bad に入れる */
  function parseList(text, lo, hi) {
    var vals = [], bad = [];
    String(text).split(/[,、\s]+/).filter(Boolean).slice(0, 100).forEach(function (t) {
      var m = /^(\d+)(?:-(\d+))?$/.exec(t);
      if (!m) { bad.push(t); return; }
      var a = +m[1], b = m[2] === undefined ? a : +m[2];
      if (a < lo || b > hi || a > b) { bad.push(t); return; }
      for (var v = a; v <= b; v++) if (vals.indexOf(v) < 0) vals.push(v);
    });
    return { vals: vals, bad: bad };
  }
  var listErrors = {};
  function readEditor(K) {
    var k = K.k, ed = { mode: D.$('#mode-' + k).value };
    if (k === 'dow') ed.vals = C.WD_JA.map(function (w, i) { return i; }).filter(function (i) { return D.$('#dow-' + i).checked; });
    else {
      var pl = parseList(D.$('#list-' + k).value, K.lo, K.hi);
      ed.vals = pl.vals;
      listErrors[k] = ed.mode === 'list' && pl.bad.length ? K.ja + 'の値「' + pl.bad.slice(0, 3).join('」「') + '」は読めないか範囲（' + K.lo + '〜' + K.hi + '）の外です' : '';
    }
    ed.from = num(D.$('#from-' + k).value); ed.to = num(D.$('#to-' + k).value);
    if (D.$('#start-' + k)) { ed.start = num(D.$('#start-' + k).value); ed.every = num(D.$('#every-' + k).value); }
    if (k === 'dom') ed.n = num(D.$('#n-dom').value);
    if (k === 'dow') { ed.w = num(D.$('#w-dow').value); ed.k = num(D.$('#k-dow').value); }
    eds[k] = ed;
  }
  function writeEditors() {
    KINDS.forEach(function (K) {
      var k = K.k, ed = eds[k] || { mode: 'every' }, sel = D.$('#mode-' + k);
      sel.value = D.$$('option', sel).some(function (o) { return o.value === ed.mode; }) ? ed.mode : 'every';
      var vals = Array.isArray(ed.vals) ? ed.vals : [];
      if (k === 'dow') C.WD_JA.forEach(function (w, i) { D.$('#dow-' + i).checked = vals.indexOf(i) >= 0; });
      else D.$('#list-' + k).value = vals.join(',');
      var from = ed.from !== undefined ? ed.from : K.lo, to = ed.to !== undefined ? ed.to : (k === 'dow' ? 5 : K.hi);
      D.$('#from-' + k).value = String(k === 'dow' && ed.from === undefined ? 1 : from);
      D.$('#to-' + k).value = String(to);
      if (D.$('#start-' + k)) { D.$('#start-' + k).value = String(ed.start !== undefined ? ed.start : K.lo); D.$('#every-' + k).value = String(ed.every || (k === 'min' ? 5 : 2)); }
      if (k === 'dom') D.$('#n-dom').value = String(ed.n || 15);
      if (k === 'dow') { D.$('#w-dow').value = String(ed.w !== undefined ? ed.w : 1); D.$('#k-dow').value = String(ed.k || 1); }
      listErrors[k] = '';
      showParts(K);
    });
  }
  function build(msgEl) {
    D.msg(D.$('#preset-msg'), ''); D.msg(D.$('#fields-msg'), '');
    var errs = Object.keys(listErrors).map(function (k) { return listErrors[k]; }).filter(Boolean);
    if (errs.length) { D.msg(msgEl, errs.join('。'), 'ng'); return; }
    var r = C.buildExpr(eds, opts.fmt);
    if (r.error) { D.msg(msgEl, r.error, 'ng'); return; }
    exprEl.value = r.expr;
    render();
  }

  /* ---------- 書式・時計の切り替え ---------- */
  var THINK_NOTE = {
    crontab: '式は「考える時刻」の時計で読みます。サーバーの時計が違うときは、下の「書き出す」で直した行を出します。',
    eb: 'EventBridge Scheduler は時間帯を指定できます。スケジュールされたルールは UTC で動くので、日本時間で考えたときは UTC に直した式も出します。',
    gha: 'GitHub Actions は timezone を書かなければ UTC で動きます。日本時間で考えたときは、timezone を書く形と UTC に直した形の両方を出します。'
  };
  function refreshFormatUI() {
    fillPresets();
    fillModes();
    D.$('#think-note').textContent = THINK_NOTE[opts.fmt];
    exprEl.placeholder = opts.fmt === 'eb' ? 'cron(0 9 ? * MON-FRI *) か rate(5 minutes)' : opts.fmt === 'gha' ? '0 0 * * 1-5' : '0 9 * * 1-5 や @daily';
    show(D.$('#out-crontab'), opts.fmt === 'crontab');
  }
  function onFormat(v) {
    var old = opts.fmt;
    if (v === old) return;
    var parsed = C.parse(exprEl.value, old);
    opts.fmt = v; persist();
    refreshFormatUI();
    D.msg(D.$('#fmt-msg'), '');
    if (parsed.ok) {
      var c = C.convert(parsed, v), notes = c.notes.slice();
      if (c.ok) {
        exprEl.value = c.exprs[0];
        if (c.exprs.length > 1) notes.push('もう1つの式：' + c.exprs.slice(1).join('、'));
        D.msg(D.$('#fmt-msg'), notes.join(' '), notes.length ? 'warn' : '');
      } else D.msg(D.$('#fmt-msg'), c.error + '。式はそのまま残しています。', 'ng');
    } else if (!exprEl.value.trim()) build(D.$('#fmt-msg'));
    render();
  }

  /* ---------- 結果 ---------- */
  function fillList(ul, items) {
    ul.textContent = '';
    items.forEach(function (it) {
      var li = el('li', it.kind ? 'dk-' + it.kind : '', it.text);
      ul.appendChild(li);
    });
  }
  function renderRuns(parsed) {
    var tb = D.$('#runs'), note = D.$('#runs-note'), list = [], now = Date.now();
    tb.textContent = '';
    D.msg(note, '');
    if (!parsed.ok) { D.msg(note, '式を直すと、ここに次に動く日時が出ます'); return; }
    if (parsed.kind === 'reboot') { D.msg(note, '@reboot は起動するたびに1回なので、決まった次の日時はありません'); return; }
    if (parsed.kind === 'rate') {
      list = C.rateRuns(parsed.rate, now, 10);
      D.msg(note, 'rate() は作った時刻から数えます。いま作ったとした場合の例です');
    } else {
      list = C.nextRuns(parsed.spec, opts.think === 'jst' ? C.JST : 0, now, 10);
      D.msg(note, '式を' + C.clockJa(opts.think) + 'として読み、いまから先の日時を計算しています');
      if (!list.length) D.msg(note, 'この先40年のあいだに動く日時が見つかりません', 'warn');
    }
    list.forEach(function (t, i) {
      var tr = el('tr');
      tr.appendChild(el('td', '', String(i + 1)));
      tr.appendChild(el('td', 'dk-mono', C.fmtTime(t, C.JST)));
      tr.appendChild(el('td', 'dk-mono', C.fmtTime(t, 0)));
      tb.appendChild(tr);
    });
  }
  function renderCrontab(parsed) {
    var notes = [], lineEl = D.$('#line');
    show(D.$('#tzway-box'), opts.think !== opts.server && parsed.ok && parsed.kind === 'cron');
    show(D.$('#user-box'), opts.sys);
    show(D.$('#log-box'), opts.output === 'log');
    show(D.$('#mail-box'), opts.output === 'mail');
    show(D.$('#lock-box'), opts.flock);
    if (!parsed.ok) { lineEl.textContent = ''; fillList(D.$('#line-notes'), [{ text: '式を直すと、ここに行が出ます' }]); return; }
    var ce = C.crontabExprs(parsed, opts.think, opts.server, opts.tzway);
    if (opts.think !== opts.server && parsed.kind === 'cron' && !ce.cronTz) {
      notes.push(ce.exact ? { text: C.clockJa(opts.think) + 'で考えた式を、サーバーの時計（' + C.clockJa(opts.server) + '）に直しました' + (ce.exprs.length > 1 ? '。日付がずれる時間があるので ' + ce.exprs.length + ' 行に分けています' : '') }
        : { text: ce.reason, kind: 'warn' });
    }
    var cmd = D.$('#cmd').value.trim() || parsed.command;
    var r = C.buildLine({
      exprs: ce.exprs, comment: C.explain(parsed) + (parsed.kind === 'cron' ? '（' + C.clockJa(opts.think) + '）' : ''),
      command: cmd, sys: opts.sys, user: D.$('#user').value, output: opts.output, logPath: D.$('#log-path').value, mailTo: D.$('#mail-to').value,
      flock: opts.flock, lockPath: D.$('#lock-path').value, cronTz: ce.cronTz, escape: opts.esc
    });
    lineEl.textContent = r.text;
    fillList(D.$('#line-notes'), r.errors.map(function (t) { return { text: t, kind: 'ng' }; }).concat(notes, r.notes.map(function (t) { return { text: t }; })));
  }
  function renderBlocks(parsed) {
    var box = D.$('#out-blocks');
    box.textContent = '';
    if (opts.fmt === 'crontab') return;
    if (!parsed.ok) { box.appendChild(el('p', 'dk-msg', '式を直すと、ここに書き出す形が出ます')); return; }
    var blocks = opts.fmt === 'eb' ? C.ebSnippets(parsed, opts.think) : C.ghaSnippets(parsed, opts.think);
    blocks.forEach(function (b) {
      var wrap = el('div', 'cb-block');
      wrap.appendChild(el('h3', '', b.title));
      var pre = el('pre', 'dk-out', b.code);
      wrap.appendChild(pre);
      var row = el('div', 'dk-row'), btn = el('button', 'dk-btn small', 'コピー');
      btn.type = 'button';
      btn.setAttribute('aria-label', b.title + 'をコピー');
      btn.addEventListener('click', function () { D.copy(b.code, btn); });
      row.appendChild(btn);
      wrap.appendChild(row);
      var ul = el('ul', 'cb-list');
      fillList(ul, b.notes.filter(Boolean).map(function (t) { return { text: t }; }));
      wrap.appendChild(ul);
      box.appendChild(wrap);
    });
  }
  function render() {
    var parsed = C.parse(exprEl.value, opts.fmt);
    if (parsed.ok) D.msg(D.$('#expr-msg'), parsed.notes.join(' '), parsed.notes.length ? 'warn' : '');
    else D.msg(D.$('#expr-msg'), parsed.error, 'ng');
    var ex = C.explain(parsed);
    D.$('#explain').textContent = parsed.ok ? ex + (parsed.kind === 'cron' ? '（' + C.clockJa(opts.think) + '）' : '') : '—';
    fillList(D.$('#warns'), C.warnings(parsed).map(function (t) { return { text: t, kind: 'warn' }; }));
    renderRuns(parsed);
    renderCrontab(parsed);
    renderBlocks(parsed);
  }

  /* ---------- つなぎ込み ---------- */
  makeEditors();
  var fmtSw = D.switchGroup(D.$('#fmt'), opts.fmt, onFormat);
  D.switchGroup(D.$('#think'), opts.think, function (v) { opts.think = v; persist(); render(); });
  D.switchGroup(D.$('#tzway'), opts.tzway, function (v) { opts.tzway = v; persist(); render(); });
  opts.fmt = fmtSw.get();

  D.$('#server').value = opts.server;
  D.$('#sys').checked = opts.sys;
  D.$('#output').value = opts.output;
  D.$('#flock').checked = opts.flock;
  D.$('#esc').checked = opts.esc;
  D.$('#server').addEventListener('change', function (e) { opts.server = pick(e.target.value, ['jst', 'utc'], 'jst'); persist(); render(); });
  D.$('#output').addEventListener('change', function (e) { opts.output = pick(e.target.value, ['none', 'discard', 'log', 'mail'], 'none'); persist(); render(); });
  ['sys', 'flock', 'esc'].forEach(function (k) {
    D.$('#' + k).addEventListener('change', function (e) { opts[k] = e.target.checked; persist(); render(); });
  });
  ['cmd', 'user', 'log-path', 'mail-to', 'lock-path'].forEach(function (id) { D.$('#' + id).addEventListener('input', D.debounce(render, 80)); });

  presetEl.addEventListener('change', function () { showParams(); applyPreset(); });
  D.$$('.cb-params select, .cb-params input').forEach(function (c) {
    c.addEventListener(c.tagName === 'SELECT' ? 'change' : 'input', D.debounce(applyPreset, 120));
  });
  exprEl.addEventListener('input', D.debounce(function () { D.msg(D.$('#fmt-msg'), ''); render(); }, 80));
  D.$('#copy-expr').addEventListener('click', function (e) { D.copy(exprEl.value.trim(), e.currentTarget); });
  D.$('#copy-line').addEventListener('click', function (e) { D.copy(D.$('#line').textContent, e.currentTarget); });
  D.$('#clear-expr').addEventListener('click', function () { exprEl.value = ''; render(); exprEl.focus(); });

  refreshFormatUI();
  presetEl.value = 'weekday';
  showParams();
  writeEditors();
  build(D.$('#preset-msg'));
})();
