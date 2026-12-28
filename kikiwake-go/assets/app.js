/* キキワケ号の画面。図鑑の一覧と詳しい説明、クイズの進行、いちばんいい点の保存（localStorage）を受け持つ */
(function () {
  'use strict';

  var V = window.KikiVehicles, S = window.KikiSounds, Q = window.KikiQuiz, R = window.KikiRuby;
  var $ = function (id) { return document.getElementById(id); };

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  /* {漢字|かな} の書き方の文を、<ruby> 付きで要素の中に入れる。
     5歳の子どもでも読めるよう、画面に出す漢字にはすべてひらがなのふりがなを付ける */
  function fill(n, s) {
    n.textContent = '';
    R.parse(s || '').forEach(function (seg) {
      if (!seg.rt) { n.appendChild(document.createTextNode(seg.text)); return; }
      var rb = document.createElement('ruby');
      rb.appendChild(document.createTextNode(seg.text));
      rb.appendChild(el('rt', '', seg.rt));
      n.appendChild(rb);
    });
    return n;
  }
  function rb(tag, cls, s) { return fill(el(tag, cls), s); }
  /* 名前の漢字には読みから作ったふりがなを付ける。カタカナの名前は、ひらがなの読みを別の行に出す */
  function nameOf(v) { return R.fromYomi(v.name, v.yomi); }
  function needsYomi(v) { return /[\u30a1-\u30fa]/.test(v.name); }
  /* 乗り物の絵（作者が用意した「はたらく車 図鑑」から1台ずつ切り出した画像。320×200 の WebP）。
     label を渡すと読み上げる名前になり、渡さないとカードの名前と重なるので読み上げない飾りにする */
  function pic(id, label, eager) {
    var w = el('span', 'pic-wrap');
    var img = el('img', 'pic');
    img.src = 'assets/pics/' + id + '.webp';
    img.width = 320;
    img.height = 200;
    img.alt = label || '';
    img.decoding = 'async';
    if (!eager) img.loading = 'lazy';
    w.appendChild(img);
    return w;
  }

  /* ---------- 音のボタン ---------- */
  var playingBtn = null;
  function setBtn(btn, on) {
    if (!btn) return;
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.classList.toggle('on', on);
    var ic = btn.querySelector('.pl-ic'), tx = btn.querySelector('.pl-tx');
    if (ic) ic.textContent = on ? '■' : '▶';
    if (tx && btn.dataset.label) fill(tx, on ? '{止|と}める' : btn.dataset.label);
  }
  function toggleSound(btn, id) {
    if (playingBtn === btn && S.playing()) { S.stop(); return; }
    var prev = playingBtn;
    playingBtn = null;
    S.stop();
    setBtn(prev, false);
    var v = V.byId(id);
    var ok = S.play(v ? v.sound : id, function () { if (playingBtn === btn) { setBtn(btn, false); playingBtn = null; } });
    if (!ok) { btn.title = 'このブラウザでは音を鳴らせません'; return; }
    playingBtn = btn;
    setBtn(btn, true);
  }
  function playButton(id, label, cls) {
    var b = el('button', 'play' + (cls ? ' ' + cls : ''));
    b.type = 'button';
    b.dataset.label = label || '';
    b.setAttribute('aria-pressed', 'false');
    b.appendChild(el('span', 'pl-ic', '▶')).setAttribute('aria-hidden', 'true');
    if (label) b.appendChild(rb('span', 'pl-tx', label));
    b.addEventListener('click', function (ev) { ev.stopPropagation(); toggleSound(b, id); });
    return b;
  }
  function stopAll() {
    S.stop();
    setBtn(playingBtn, false);
    playingBtn = null;
  }

  /* ---------- トップの道 ---------- */
  ['ambulance', 'firetruck', 'police'].forEach(function (id) { $('heroRoad').appendChild(pic(id, '', true)); });

  /* ---------- 図鑑 ---------- */
  var groupFilter = 'all';
  function renderChips() {
    var box = $('groupChips');
    box.textContent = '';
    [{ id: 'all', name: 'すべて' }].concat(V.GROUPS).forEach(function (g) {
      var b = rb('button', 'chip', g.name);
      b.type = 'button';
      b.setAttribute('aria-pressed', groupFilter === g.id ? 'true' : 'false');
      b.addEventListener('click', function () { groupFilter = g.id; renderChips(); renderGrid(); });
      box.appendChild(b);
    });
  }
  function renderGrid() {
    var ul = $('grid');
    ul.textContent = '';
    V.VEHICLES.forEach(function (v) {
      if (groupFilter !== 'all' && v.group !== groupFilter) return;
      var li = el('li', 'card g-' + v.group);
      var open = el('button', 'card-open');
      open.type = 'button';
      open.setAttribute('aria-label', v.name + 'の説明を開く');
      open.appendChild(pic(v.id));
      open.appendChild(rb('span', 'card-name', nameOf(v)));
      if (needsYomi(v)) open.appendChild(el('span', 'card-yomi', v.yomi));
      open.addEventListener('click', function () { openDetail(v.id); });
      li.appendChild(open);
      var foot = el('div', 'card-foot');
      foot.appendChild(el('span', 'card-word', V.soundOf(v.id).word));
      var pb = playButton(v.id, '', 'mini');
      pb.setAttribute('aria-label', v.name + 'の音を聞く');
      foot.appendChild(pb);
      li.appendChild(foot);
      ul.appendChild(li);
    });
  }

  var dlg = $('detail');
  function openDetail(id) {
    var v = V.byId(id);
    if (!v) return;
    stopAll();
    var box = $('dPic');
    box.textContent = '';
    box.appendChild(pic(v.id, v.name + 'の絵', true));
    var g = V.groupOf(v.id);
    fill($('dGroup'), g ? g.name : '');
    fill($('dName'), nameOf(v));
    $('dYomi').textContent = needsYomi(v) ? v.yomi : '';
    $('dYomi').hidden = !needsYomi(v);
    fill($('dIntro'), v.intro);
    var snd = V.soundOf(v.id);
    $('dWord').textContent = snd.word;
    fill($('dNote'), snd.note);
    var ul = $('dUsage');
    ul.textContent = '';
    v.usage.forEach(function (u) { ul.appendChild(rb('li', '', u)); });
    fill($('dTrivia'), v.trivia);
    var old = $('dPlay'), b = old.cloneNode(true);
    b.dataset.label = '{音|おと}を{聞|き}く';
    old.parentNode.replaceChild(b, old);
    setBtn(b, false);
    b.addEventListener('click', function () { toggleSound(b, v.id); });
    if (typeof dlg.showModal === 'function') dlg.showModal();
    else dlg.setAttribute('open', '');
  }
  function closeDetail() {
    stopAll();
    if (typeof dlg.close === 'function') dlg.close();
    else dlg.removeAttribute('open');
  }
  $('dClose').addEventListener('click', closeDetail);
  dlg.addEventListener('close', stopAll);
  dlg.addEventListener('click', function (ev) { if (ev.target === dlg) closeDetail(); });

  /* ---------- 保存 ---------- */
  function loadBest() {
    try { return Q.sanitizeBest(JSON.parse(localStorage.getItem(Q.STORE_KEY) || 'null')); } catch (err) { return Q.sanitizeBest(null); }
  }
  function saveBest(b) {
    try { localStorage.setItem(Q.STORE_KEY, JSON.stringify(b)); } catch (err) {}
  }

  /* ---------- クイズ ---------- */
  var mode = 'mix', round = [], at = 0, results = [], answered = false;

  function renderModes() {
    var best = loadBest(), box = $('modeList');
    box.textContent = '';
    Q.MODES.forEach(function (m) {
      var lab = el('label', 'mode');
      var r = el('input');
      r.type = 'radio';
      r.name = 'mode';
      r.value = m.id;
      r.checked = m.id === mode;
      r.addEventListener('change', function () { mode = m.id; });
      lab.appendChild(r);
      lab.appendChild(rb('span', 'mode-name', m.name));
      lab.appendChild(rb('span', 'mode-best', best[m.id] ? 'さいこう ' + best[m.id] + '{問|もん}' : 'まだ{遊|あそ}んでいない'));
      box.appendChild(lab);
    });
  }

  function show(id) {
    ['quizStart', 'quizPlay', 'quizEnd'].forEach(function (p) { $(p).hidden = p !== id; });
  }

  function start() {
    stopAll();
    var seed = (Date.now() ^ Math.floor(Math.random() * 4294967296)) >>> 0;
    round = Q.makeRound(V.VEHICLES, mode, Q.seeded(seed), Q.COUNT, RULES);
    at = 0;
    results = [];
    $('qTotal').textContent = String(round.length);
    show('quizPlay');
    ask(true);
  }

  /* 音の問題は音の種類ごとに1台だけを正解にし、同じ音の乗り物を選択肢に並べない */
  var RULES = {
    canAsk: function (kind, v) {
      if (kind === 'sound') return V.isSoundLead(v.id);
      return true;
    },
    clash: function (kind, answer, other) {
      return (kind === 'sound' && other.sound === answer.sound) || V.isLookAlike(answer.id, other.id);
    }
  };

  var PROMPTS = {
    sound: 'この{音|おと}は、どの{乗|の}り{物|もの}？',
    picture: 'この{乗|の}り{物|もの}の{名前|なまえ}は？',
    usage: 'この{使|つか}われ{方|かた}をするのは、どの{乗|の}り{物|もの}？'
  };

  function ask(fromUser) {
    var q = round[at], v = V.byId(q.answer);
    answered = false;
    $('qNum').textContent = String(at + 1);
    $('qScore').textContent = String(Q.tally(results));
    $('qBar').style.transform = 'scaleX(' + (at / round.length) + ')';
    fill($('qPrompt'), PROMPTS[q.kind]);
    $('qFb').textContent = '';
    $('qNext').hidden = true;
    var stim = $('qStim');
    stim.textContent = '';
    stim.className = 'q-stim is-' + q.kind;
    var soundBtn = null;
    if (q.kind === 'sound') {
      soundBtn = playButton(v.id, '{音|おと}を{聞|き}く', 'huge');
      stim.appendChild(soundBtn);
    } else if (q.kind === 'picture') {
      stim.appendChild(pic(v.id, 'どの乗り物かを当てる絵', true));
    } else {
      stim.appendChild(rb('p', 'q-hint', v.hint));
    }
    var box = $('qOpts');
    box.textContent = '';
    q.options.forEach(function (id) {
      var o = V.byId(id), b = el('button', 'opt');
      b.type = 'button';
      b.dataset.id = id;
      if (q.kind !== 'picture') b.appendChild(pic(id, '', true));
      b.appendChild(rb('span', 'opt-name', nameOf(o)));
      if (needsYomi(o)) b.appendChild(el('span', 'opt-yomi', o.yomi));
      b.addEventListener('click', function () { answer(id); });
      box.appendChild(b);
    });
    // 問題の番号と問いがヘッダーに隠れないよう、問題の枠の頭から見せる（focus の自動スクロールは止める）
    $('quizPlay').scrollIntoView({ block: 'start' });
    if (soundBtn) {
      // 「スタート」「次の問題」を押した流れの中なら自動で鳴らせる（ブラウザの自動再生の制限に当たらない）
      if (fromUser) toggleSound(soundBtn, v.id);
      soundBtn.focus({ preventScroll: true });
    } else {
      $('qPrompt').focus({ preventScroll: true });
    }
  }

  function answer(id) {
    if (answered) return;
    answered = true;
    var q = round[at], v = V.byId(q.answer), ok = Q.isCorrect(q, id);
    results.push({ answer: q.answer, chosen: id, kind: q.kind, correct: ok });
    $('qScore').textContent = String(Q.tally(results));
    Array.prototype.forEach.call($('qOpts').children, function (b) {
      b.disabled = true;
      if (b.dataset.id === q.answer) b.classList.add('is-ans');
      else if (b.dataset.id === id) b.classList.add('is-miss');
    });
    var fb = $('qFb');
    fb.textContent = '';
    fb.className = 'q-fb ' + (ok ? 'ok' : 'ng');
    fb.appendChild(rb('p', 'fb-head', (ok ? 'せいかい！ ' : 'ざんねん。{正解|せいかい}は ') + nameOf(v)));
    var line = el('div', 'fb-line');
    line.appendChild(playButton(v.id, V.soundOf(v.id).word, 'mini wide'));
    fb.appendChild(line);
    fb.appendChild(rb('p', 'fb-note', q.kind === 'usage' ? V.soundOf(v.id).note : v.hint));
    var next = $('qNext');
    fill(next, at + 1 < round.length ? '{次|つぎ}の{問題|もんだい}' : '{結果|けっか}を{見|み}る');
    next.hidden = false;
    next.focus();
  }

  function next() {
    stopAll();
    at++;
    if (at < round.length) ask(true);
    else finish();
  }

  function finish() {
    var ok = Q.tally(results), m = Q.modeOf(mode);
    var up = Q.updateBest(loadBest(), mode, ok);
    saveBest(up.best);
    fill($('eMode'), m.name + 'の{結果|けっか}');
    $('eScore').textContent = String(ok);
    $('eTotal').textContent = String(round.length);
    fill($('eMsg'), Q.message(ok, round.length));
    fill($('eBest'), up.improved ? 'じぶんのさいこう{記録|きろく}です！' : 'さいこう{記録|きろく}は ' + up.best[m.id] + '{問|もん}');
    var list = $('eList');
    list.textContent = '';
    results.forEach(function (r) {
      var v = V.byId(r.answer), li = el('li', r.correct ? 'ok' : 'ng');
      li.appendChild(el('span', 'mk', r.correct ? '○' : '×'));
      li.appendChild(rb('span', 'nm', nameOf(v)));
      li.appendChild(rb('span', 'kd', { sound: '{音|おと}', picture: '{絵|え}', usage: '{使|つか}われ{方|かた}' }[r.kind]));
      if (!r.correct) li.appendChild(rb('span', 'ch', '（えらんだのは ' + nameOf(V.byId(r.chosen)) + '）'));
      list.appendChild(li);
    });
    show('quizEnd');
    $('quizEnd').scrollIntoView({ block: 'start' });
    $('eScoreLine').focus({ preventScroll: true });
  }

  $('startBtn').addEventListener('click', start);
  $('qNext').addEventListener('click', next);
  $('qQuit').addEventListener('click', function () { stopAll(); renderModes(); show('quizStart'); });
  $('eAgain').addEventListener('click', start);
  $('eModes').addEventListener('click', function () { renderModes(); show('quizStart'); });

  renderChips();
  renderGrid();
  renderModes();
})();
