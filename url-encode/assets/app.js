/* URLエンコード：画面のつなぎ込み。変換は core.js（window.UrlEnc）、共通の処理は devkit.js（window.Devkit） */
(function () {
  'use strict';
  var D = window.Devkit, E = window.UrlEnc;
  var KEY = 'dk-url-encode-v1';
  var ENC_METHODS = ['component', 'uri', 'rfc3986', 'form'];

  // 保存するのは設定だけ。入力した文字列や URL は保存しない
  var st = D.load(KEY, null, D.isObj) || {};
  var opts = {
    mode: st.mode === 'dec' ? 'dec' : 'enc',
    method: ENC_METHODS.indexOf(st.method) >= 0 ? st.method : 'component',
    plus: st.plus === true,
    space: st.space === 'pct' ? 'pct' : 'plus',
    question: st.question === true
  };
  function persist() { D.save(KEY, opts); }

  function cell(tag, text, cls) {
    var el = document.createElement(tag);
    if (cls) el.className = cls;
    el.textContent = text;
    return el;
  }

  // ---------- エンコード・デコード ----------
  var inEl = D.$('#in'), outEl = D.$('#out'), msgEl = D.$('#msg'), errList = D.$('#errors');
  var diffBox = D.$('#diff-box'), diffHead = D.$('#diff thead tr'), diffBody = D.$('#diff tbody'), diffMsg = D.$('#diff-msg');
  D.$('#opt-plus').checked = opts.plus;

  E.ORDER.forEach(function (m) { diffHead.appendChild(cell('th', E.METHODS[m].label)); });

  function renderErrors(errors) {
    errList.textContent = '';
    errors.slice(0, 20).forEach(function (e) { errList.appendChild(cell('li', e.msg)); });
    if (errors.length > 20) errList.appendChild(cell('li', 'ほかに ' + (errors.length - 20) + ' か所あります'));
  }

  function render() {
    var enc = opts.mode === 'enc';
    D.$('#enc-opts').classList.toggle('dk-hidden', !enc);
    D.$('#dec-opts').classList.toggle('dk-hidden', enc);
    diffBox.classList.toggle('dk-hidden', !enc);
    D.$('#in-label').textContent = enc ? 'エンコードする文字列' : 'デコードする文字列';
    D.$('#out-label').textContent = enc ? 'エンコードした結果' : 'デコードした結果（UTF-8 として読む）';
    renderErrors([]);
    D.msg(msgEl, '');
    var text = inEl.value;
    if (enc) {
      var r = E.encode(text, opts.method);
      if (r.error) { outEl.textContent = ''; D.msg(msgEl, r.error, 'ng'); renderDiff(''); return; }
      outEl.textContent = r.text;
      if (text) D.msg(msgEl, text.length.toLocaleString() + ' 文字 → ' + r.text.length.toLocaleString() + ' 文字（' + E.METHODS[opts.method].label + '）');
      renderDiff(text);
      return;
    }
    var d = E.decode(text, { plus: opts.plus });
    if (d.error) { outEl.textContent = ''; D.msg(msgEl, d.error, 'ng'); return; }
    outEl.textContent = d.text;
    if (d.errors.length) D.msg(msgEl, '読めないところが ' + d.errors.length + ' か所あります', 'warn');
    else if (text) D.msg(msgEl, 'デコードしました' + (opts.plus ? '（+ は空白として読みました）' : '（+ はそのまま残しています）'), 'ok');
    renderErrors(d.errors);
  }

  function renderDiff(text) {
    diffBody.textContent = '';
    if (!text) { D.msg(diffMsg, ''); return; }
    var r = E.diffChars(text, 40);
    if (r.error) { D.msg(diffMsg, r.error, 'ng'); return; }
    if (!r.rows.length) { D.msg(diffMsg, 'この入力では、どの方式でも同じ結果になります', 'ok'); return; }
    r.rows.forEach(function (row) {
      var tr = document.createElement('tr');
      var th = cell('th', row.ch);
      th.scope = 'row';
      tr.appendChild(th);
      row.encs.forEach(function (e) { tr.appendChild(cell('td', e, 'dk-mono')); });
      diffBody.appendChild(tr);
    });
    D.msg(diffMsg, r.more ? 'ほかに ' + r.more + ' 種類の文字でも違いがあります（最初の 40 種類を示しています）' : '');
  }

  var mode = D.switchGroup(D.$('#mode'), opts.mode, function (v) { opts.mode = v; persist(); render(); });
  D.switchGroup(D.$('#method'), opts.method, function (v) { opts.method = v; persist(); render(); });
  D.$('#opt-plus').addEventListener('change', function (e) { opts.plus = e.target.checked; persist(); render(); });
  inEl.addEventListener('input', D.debounce(render, 80));
  D.$('#copy').addEventListener('click', function (e) { D.copy(outEl.textContent, e.currentTarget); });
  D.$('#clear').addEventListener('click', function () { inEl.value = ''; render(); inEl.focus(); });
  D.$('#swap').addEventListener('click', function () {
    inEl.value = outEl.textContent;
    mode.set(opts.mode === 'enc' ? 'dec' : 'enc');
  });

  // ---------- URL の分解 ----------
  var urlEl = D.$('#url'), urlMsg = D.$('#url-msg'), urlBody = D.$('#url-out tbody'), qBody = D.$('#query-out tbody');
  function urlRow(label, raw, decoded) {
    var tr = document.createElement('tr');
    var th = cell('th', label);
    th.scope = 'row';
    tr.appendChild(th);
    tr.appendChild(cell('td', raw, 'dk-mono'));
    tr.appendChild(cell('td', decoded === undefined ? '' : decoded, 'dk-mono'));
    urlBody.appendChild(tr);
  }
  function renderUrl() {
    urlBody.textContent = '';
    qBody.textContent = '';
    D.$('#query-box').classList.add('dk-hidden');
    var s = urlEl.value;
    if (!s.trim()) { D.msg(urlMsg, ''); return; }
    var r = E.breakdown(s);
    if (r.error) { D.msg(urlMsg, r.error, 'ng'); return; }
    D.msg(urlMsg, r.normalized ? 'URL API が整えた形：' + r.href : 'URL として読めました', r.normalized ? '' : 'ok');
    urlRow('スキーム', r.scheme);
    if (r.username || r.password) {
      urlRow('ユーザー名', r.username, r.usernameText);
      urlRow('パスワード', r.password, r.passwordText);
    }
    if (r.hostname) {
      urlRow('ホスト', r.hostname, r.hostUnicode !== r.hostname ? r.hostUnicode + '（Unicode の形）' : '');
      urlRow('ポート', r.port || (r.defaultPort ? '（省略：' + r.defaultPort + '）' : '（なし）'));
      urlRow('オリジン', r.origin);
    }
    if (r.segments) {
      if (r.segments.length === 1 && r.segments[0].raw === '') urlRow('パス', '/');
      r.segments.forEach(function (seg, i) { if (seg.raw !== '' || i > 0) urlRow('パス ' + (i + 1), seg.raw, seg.text !== seg.raw ? seg.text : ''); });
    } else {
      urlRow('パス', r.path, '（区切りのないパス）');
    }
    if (r.search) urlRow('クエリ', r.search.slice(1));
    if (r.fragment || /#/.test(s)) urlRow('フラグメント', r.fragment, r.fragmentText !== r.fragment ? r.fragmentText : '');
    if (r.query.length) {
      D.$('#query-box').classList.remove('dk-hidden');
      r.query.forEach(function (p, i) {
        var tr = document.createElement('tr');
        tr.appendChild(cell('td', String(i + 1)));
        var k = cell('td', p.key, 'dk-mono');
        if (p.repeated) {
          var chip = cell('span', p.nth + ' 回目', 'dk-chip warn');
          k.appendChild(document.createTextNode(' '));
          k.appendChild(chip);
        }
        tr.appendChild(k);
        tr.appendChild(cell('td', p.hasEq ? p.value : '（= なし）', 'dk-mono'));
        tr.appendChild(cell('td', p.rawKey + (p.hasEq ? '=' + p.rawValue : ''), 'dk-mono'));
        qBody.appendChild(tr);
      });
    }
  }
  urlEl.addEventListener('input', D.debounce(renderUrl, 80));

  // ---------- クエリ文字列を作る ----------
  var pairsEl = D.$('#pairs'), qOut = D.$('#query'), qMsg = D.$('#query-msg');
  D.$('#opt-q').checked = opts.question;
  function renderBuild() {
    var r = E.buildQuery(pairsEl.value, { space: opts.space, question: opts.question });
    if (r.error) { qOut.textContent = ''; D.msg(qMsg, r.error, 'ng'); return; }
    qOut.textContent = r.text;
    if (r.errors.length) D.msg(qMsg, r.errors.slice(0, 5).join('。'), 'ng');
    else D.msg(qMsg, r.count ? r.count + ' 組をつなぎました' : '', 'ok');
  }
  D.switchGroup(D.$('#space'), opts.space, function (v) { opts.space = v; persist(); renderBuild(); });
  D.$('#opt-q').addEventListener('change', function (e) { opts.question = e.target.checked; persist(); renderBuild(); });
  pairsEl.addEventListener('input', D.debounce(renderBuild, 80));
  D.$('#query-copy').addEventListener('click', function (e) { D.copy(qOut.textContent, e.currentTarget); });

  render();
  renderBuild();
})();
