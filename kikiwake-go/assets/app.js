/* キキワケ号の画面。図鑑の一覧と詳しい説明、クイズの進行、いちばんいい点の保存（localStorage）を受け持つ */
(function () {
  'use strict';

  var V = window.KikiVehicles, P = window.KikiPictures, S = window.KikiSounds, Q = window.KikiQuiz, F = window.KikiPhotos;
  var $ = function (id) { return document.getElementById(id); };

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  /* pictures.js の SVG は自前の固定の文字列だけでできていて、利用者の入力を含まない */
  function svgWrap(html) {
    var w = el('span', 'pic-wrap');
    w.innerHTML = html;
    return w;
  }
  function photoImg(photo, alt) {
    var w = el('span', 'pic-wrap is-photo'), img = el('img', 'photo');
    img.src = photo.file;
    img.alt = alt || '';
    img.loading = 'lazy';
    img.decoding = 'async';
    w.appendChild(img);
    return w;
  }
  function hasPicture(id) { return F.photosOf(id).length > 0 || P.ids.indexOf(id) >= 0; }
  /* 乗り物の見た目: 写真があれば1枚目（which で番号を選べる）、なければ描いた絵、それもなければ仲間の目印 */
  function pic(id, label, which) {
    var photos = F.photosOf(id), v = V.byId(id);
    if (photos.length) return photoImg(photos[(which || 0) % photos.length], label || '');
    if (P.ids.indexOf(id) >= 0) return svgWrap(P.svg(id, label));
    return svgWrap(P.emblem(v ? v.group : ''));
  }
  function credit(photo) {
    var lic = F.licenseOf(photo), p = el('p', 'credit');
    p.appendChild(document.createTextNode('写真: ' + (photo.author || '作者不明') + ' / '));
    if (lic && lic.url) {
      var a = el('a', '', lic.name);
      a.href = lic.url;
      a.rel = 'license noopener';
      a.target = '_blank';
      p.appendChild(a);
    } else {
      p.appendChild(document.createTextNode(lic ? lic.name : photo.license || ''));
    }
    if (photo.source) {
      p.appendChild(document.createTextNode(' / '));
      var s = el('a', '', '元の写真');
      s.href = photo.source;
      s.rel = 'noopener';
      s.target = '_blank';
      p.appendChild(s);
    }
    return p;
  }

  /* ---------- 音のボタン ---------- */
  var playingBtn = null;
  function setBtn(btn, on) {
    if (!btn) return;
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.classList.toggle('on', on);
    var ic = btn.querySelector('.pl-ic'), tx = btn.querySelector('.pl-tx');
    if (ic) ic.textContent = on ? '■' : '▶';
    if (tx && btn.dataset.label) tx.textContent = on ? '止める' : btn.dataset.label;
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
    if (label) b.appendChild(el('span', 'pl-tx', label));
    b.addEventListener('click', function (ev) { ev.stopPropagation(); toggleSound(b, id); });
    return b;
  }
  function stopAll() {
    S.stop();
    setBtn(playingBtn, false);
    playingBtn = null;
  }

  /* ---------- トップの道 ---------- */
  ['ambulance', 'firetruck', 'police'].forEach(function (id) { $('heroRoad').appendChild(pic(id)); });

  /* ---------- 図鑑 ---------- */
  var groupFilter = 'all';
  function renderChips() {
    var box = $('groupChips');
    box.textContent = '';
    [{ id: 'all', name: 'すべて' }].concat(V.GROUPS).forEach(function (g) {
      var b = el('button', 'chip', g.name);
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
      open.appendChild(el('span', 'card-name', v.name));
      open.appendChild(el('span', 'card-yomi', v.yomi));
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
    var box = $('dPic'), photos = F.photosOf(v.id);
    box.textContent = '';
    box.classList.toggle('is-gallery', photos.length > 1);
    if (photos.length) {
      photos.forEach(function (ph, i) {
        var fig = el('figure', 'd-photo');
        fig.appendChild(photoImg(ph, v.name + 'の写真 ' + (i + 1) + '枚目'));
        fig.appendChild(credit(ph));
        box.appendChild(fig);
      });
    } else {
      box.appendChild(pic(v.id));
    }
    var g = V.groupOf(v.id);
    $('dGroup').textContent = g ? g.name : '';
    $('dName').textContent = v.name;
    $('dYomi').textContent = v.yomi;
    $('dIntro').textContent = v.intro;
    var snd = V.soundOf(v.id);
    $('dWord').textContent = snd.word;
    $('dNote').textContent = snd.note;
    var ul = $('dUsage');
    ul.textContent = '';
    v.usage.forEach(function (u) { ul.appendChild(el('li', '', u)); });
    $('dTrivia').textContent = v.trivia;
    var old = $('dPlay'), b = old.cloneNode(true);
    b.dataset.label = '音を聞く';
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
      lab.appendChild(el('span', 'mode-name', m.name));
      lab.appendChild(el('span', 'mode-best', best[m.id] ? 'さいこう ' + best[m.id] + '問' : 'まだ遊んでいない'));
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

  /* 音の問題は音の種類ごとに1台だけを正解にし、同じ音の乗り物を選択肢に並べない。絵の問題は写真か絵のある乗り物だけ */
  var RULES = {
    canAsk: function (kind, v) {
      if (kind === 'sound') return V.isSoundLead(v.id);
      if (kind === 'picture') return hasPicture(v.id);
      return true;
    },
    clash: function (kind, answer, other) { return kind === 'sound' && other.sound === answer.sound; }
  };

  var PROMPTS = { sound: 'この音は、どの乗り物？', picture: 'この乗り物の名前は？', usage: 'この使われ方をするのは、どの乗り物？' };

  function ask(fromUser) {
    var q = round[at], v = V.byId(q.answer);
    answered = false;
    $('qNum').textContent = String(at + 1);
    $('qScore').textContent = String(Q.tally(results));
    $('qBar').style.transform = 'scaleX(' + (at / round.length) + ')';
    $('qPrompt').textContent = PROMPTS[q.kind];
    $('qFb').textContent = '';
    $('qNext').hidden = true;
    var stim = $('qStim');
    stim.textContent = '';
    stim.className = 'q-stim is-' + q.kind;
    var soundBtn = null;
    if (q.kind === 'sound') {
      soundBtn = playButton(v.id, '音を聞く', 'huge');
      stim.appendChild(soundBtn);
    } else if (q.kind === 'picture') {
      stim.appendChild(pic(v.id, 'どの乗り物かを当てる写真または絵', Math.floor(Math.random() * 3)));
    } else {
      stim.appendChild(el('p', 'q-hint', v.hint));
    }
    var box = $('qOpts');
    box.textContent = '';
    q.options.forEach(function (id) {
      var o = V.byId(id), b = el('button', 'opt');
      b.type = 'button';
      b.dataset.id = id;
      if (q.kind !== 'picture') b.appendChild(pic(id));
      b.appendChild(el('span', 'opt-name', o.name));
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
    fb.appendChild(el('p', 'fb-head', ok ? 'せいかい！ ' + v.name : 'ざんねん。正解は ' + v.name));
    var line = el('div', 'fb-line');
    line.appendChild(playButton(v.id, V.soundOf(v.id).word, 'mini wide'));
    fb.appendChild(line);
    fb.appendChild(el('p', 'fb-note', q.kind === 'usage' ? V.soundOf(v.id).note : v.hint));
    var next = $('qNext');
    next.textContent = at + 1 < round.length ? '次の問題' : '結果を見る';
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
    $('eMode').textContent = m.name + 'の結果';
    $('eScore').textContent = String(ok);
    $('eTotal').textContent = String(round.length);
    $('eMsg').textContent = Q.message(ok, round.length);
    $('eBest').textContent = up.improved ? 'じぶんのさいこう記録です！' : 'さいこう記録は ' + up.best[m.id] + '問';
    var list = $('eList');
    list.textContent = '';
    results.forEach(function (r) {
      var v = V.byId(r.answer), li = el('li', r.correct ? 'ok' : 'ng');
      li.appendChild(el('span', 'mk', r.correct ? '○' : '×'));
      li.appendChild(el('span', 'nm', v.name));
      li.appendChild(el('span', 'kd', { sound: '音', picture: '絵', usage: '使われ方' }[r.kind]));
      if (!r.correct) li.appendChild(el('span', 'ch', '（えらんだのは ' + V.byId(r.chosen).name + '）'));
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
