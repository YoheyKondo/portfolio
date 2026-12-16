// こいよみの画面。core.js の状態（run）を、日めくり・メッセージの吹き出し・選択肢のボタンにして見せる。
// 選んだ結果はすぐに run に反映して保存し、吹き出しはその後に順に出す（途中で閉じても、次の場面から続けられる）。
//
// Why not 吹き出しを出し終えてから保存する: 返事を読んでいる途中で閉じると、選び直せてしまう。
(function () {
  'use strict';

  const C = window.KoiyomiCore;
  const S = window.KoiyomiStory;
  const ART = window.KoiyomiArt;
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const KEY = 'koiyomi-v1';
  const ENDING_IDS = Object.keys(S.ENDINGS);
  const ENDING_ORDER = ['love-hinata', 'love-shizuku', 'love-koharu', 'friend', 'solo'];

  const $ = (id) => document.getElementById(id);
  const phone = $('phone');
  const feed = $('feed');
  const actions = $('actions');
  const hint = $('feed-hint');
  const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let save = load();
  let fast = false; // 画面をタップしたら、いま流れている吹き出しを待たずに出す
  let confirmNew = false;
  let usingKeys = false;
  addEventListener('keydown', (e) => { if (e.key === 'Tab' || e.key === 'Enter' || e.key === ' ') usingKeys = true; });
  addEventListener('pointerdown', () => { usingKeys = false; });

  function load() {
    let raw = null;
    try {
      raw = localStorage.getItem(KEY);
    } catch (e) {
      raw = null;
    }
    return C.parseSave(raw, ENDING_IDS);
  }
  function persist() {
    try {
      localStorage.setItem(KEY, JSON.stringify({ v: 1, name: save.name, look: save.look, run: save.run, endings: save.endings }));
    } catch (e) { /* 保存できなくても、開いている間は遊べる */ }
  }

  const fill = (text) => text.split('{name}').join(save.name);
  const yen = (n) => n.toLocaleString('ja-JP');
  const who = (c) => S.CHARACTERS[c];

  // ---------- 絵（art.js の設計図を SVG にする） ----------
  function build(node) {
    const [tag, attrs, kids] = node;
    const e = document.createElementNS(SVG_NS, tag);
    for (const k of Object.keys(attrs)) e.setAttribute(k, String(attrs[k]));
    for (const k of kids) e.appendChild(build(k));
    return e;
  }
  const isHeroine = (c) => C.CHARS.includes(c);
  // 丸いアイコン（吹き出し・親しさ・登場人物）。中身を顔の絵に差し替える
  function faceIcon(target, who, face) {
    target.textContent = '';
    target.appendChild(build(ART.portrait(who, face || 'normal', { crop: 'head', look: save.look })));
    target.classList.add('ava-art');
  }
  function avatar(char, face) {
    const ava = el('span', 'ava');
    ava.setAttribute('aria-hidden', 'true');
    faceIcon(ava, char, face);
    return ava;
  }

  // 話している相手の立ち絵。表情はセリフごとに変わる
  const stage = $('stage');
  const stageArt = $('stage-art');
  let stageKey = '';
  function showStage(char, face) {
    if (!isHeroine(char)) return;
    const key = char + ':' + face;
    if (stage.hidden || stageKey !== key) {
      stageArt.textContent = '';
      stageArt.appendChild(build(ART.portrait(char, face)));
      stageArt.className = 'stage-art stage-' + char;
      $('stage-name').textContent = who(char).name;
      $('stage-face').textContent = '（' + ART.FACE_NAME[face] + '）';
      stageKey = key;
    }
    stage.hidden = false;
    phone.classList.add('is-talking');
  }
  function hideStage() {
    stage.hidden = true;
    stageKey = '';
    phone.classList.remove('is-talking');
  }

  // ---------- 吹き出し ----------
  function scrollFeed() {
    feed.scrollTop = feed.scrollHeight;
  }
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function addNote(text, cls) {
    feed.appendChild(el('p', 'note' + (cls ? ' ' + cls : ''), fill(text)));
    scrollFeed();
  }
  function addMsg(char, line, face) {
    const row = el('div', 'msg msg-' + char);
    row.appendChild(avatar(char, face));
    const body = el('div', 'msg-body');
    if (char !== 'me') body.appendChild(el('span', 'visually-hidden', who(char).short + '：'));
    else body.appendChild(el('span', 'visually-hidden', 'あなた：'));
    if (typeof line === 'object' && line.photo) {
      const fig = el('figure', 'photo');
      fig.appendChild(el('span', 'photo-pic'));
      fig.appendChild(el('figcaption', null, '写真：' + fill(line.photo)));
      body.appendChild(fig);
    } else {
      body.appendChild(el('p', 'bub', fill(typeof line === 'object' ? line.say : line)));
    }
    row.appendChild(body);
    feed.appendChild(row);
    scrollFeed();
  }
  function addLine(char, line, face) {
    if (typeof line === 'object' && line.note) addNote(line.note);
    else addMsg(char, line, face);
  }

  function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
  // 相手が打っている間の「…」を見せてから、吹き出しを出す。
  // base は返事を選んだあとの相手の気持ち（art.js の replyFace）。行ごとの表情は art.js の faceOf が決める
  async function play(char, lines, base) {
    hint.hidden = false;
    for (const line of lines) {
      const isNote = typeof line === 'object' && !!line.note;
      const face = ART.faceOf(line, base);
      if (!fast) {
        const text = typeof line === 'string' ? line : (line && line.say) || '';
        const len = text ? text.length : 12;
        let typing = null;
        if (!isNote && char !== 'me') {
          typing = el('div', 'msg msg-' + char + ' msg-typing');
          typing.appendChild(avatar(char, 'normal'));
          const dots = el('p', 'bub dots');
          dots.setAttribute('aria-hidden', 'true');
          dots.append(el('i'), el('i'), el('i'));
          typing.appendChild(dots);
          feed.appendChild(typing);
          scrollFeed();
        }
        await wait(Math.min(1100, (isNote ? 380 : 420) + len * 22));
        if (typing) typing.remove();
      }
      if (!isNote && !(line && line.photo)) showStage(char, face);
      addLine(char, line, char === 'me' ? 'smile' : face);
    }
    hint.hidden = true;
    fast = false;
  }
  feed.addEventListener('click', () => { fast = true; });

  // ---------- 下の選択肢 ----------
  function setActions(list, heading) {
    actions.textContent = '';
    if (heading) actions.appendChild(el('p', 'act-head', heading));
    const grid = el('div', 'act-grid');
    for (const a of list) {
      const b = el('button', 'act' + (a.cls ? ' ' + a.cls : ''));
      b.type = 'button';
      if (a.mark) {
        const m = el('span', 'act-mark', a.mark);
        m.setAttribute('aria-hidden', 'true');
        b.appendChild(m);
      }
      const t = el('span', 'act-text');
      t.appendChild(el('span', 'act-label', a.label));
      if (a.sub) t.appendChild(el('span', 'act-sub', a.sub));
      b.appendChild(t);
      if (a.disabled) b.disabled = true;
      else b.addEventListener('click', () => { actions.textContent = ''; a.onClick(); });
      grid.appendChild(b);
    }
    actions.appendChild(grid);
    // キーボードで遊んでいるときは、新しい選択肢の先頭に移る（押したボタンが消えて、フォーカスが迷子にならないように）
    const first = grid.querySelector('button:not(:disabled)');
    if (first && usingKeys) first.focus({ preventScroll: true });
  }
  function clearActions() {
    actions.textContent = '';
  }
  function nextButton(label, onClick) {
    setActions([{ label, onClick, cls: 'act-next' }]);
  }

  // ---------- 上の日めくりと数値 ----------
  function renderHud() {
    const run = save.run;
    const d = C.dateLabel(run.day);
    $('cal-month').textContent = d.month;
    $('cal-day').textContent = d.day;
    $('cal-wd').textContent = d.weekday;
    const cal = $('cal');
    cal.classList.toggle('is-sun', d.sunday);
    cal.classList.toggle('is-sat', d.saturday);
    const left = C.LAST_DAY - run.day;
    $('cal-left').textContent = left > 0 ? '灯台まつりまで あと ' + left + ' 日' : '今夜は灯台まつり';
    for (const s of C.STATS) {
      $('v-' + s).textContent = run.stats[s];
      $('bar-' + s).style.transform = 'scaleX(' + run.stats[s] / 100 + ')';
    }
    $('v-fat').textContent = run.fatigue;
    $('bar-fat').style.transform = 'scaleX(' + run.fatigue / 100 + ')';
    $('stat-fat').classList.toggle('is-high', run.fatigue >= C.TIRED_AT);
    $('v-money').textContent = yen(run.money);
    const bonds = $('bonds');
    bonds.textContent = '';
    for (const c of C.CHARS) {
      const lv = C.affLevel(run.aff[c]);
      const li = el('li', 'bond bond-' + c);
      li.appendChild(avatar(c, lv >= 3 ? 'smile' : 'normal'));
      li.appendChild(el('span', 'bond-name', who(c).short));
      const pips = el('span', 'pips');
      pips.setAttribute('role', 'img');
      pips.setAttribute('aria-label', '親しさ ' + lv + ' / 5');
      for (let i = 0; i < 5; i++) pips.appendChild(el('i', i < lv ? 'on' : ''));
      li.appendChild(pips);
      bonds.appendChild(li);
    }
  }
  function setTime(t) {
    phone.dataset.time = t;
  }

  function feeling(char, aff) {
    const n = who(char).short;
    if (aff >= 10) return n + 'との距離が、ぐっと縮まった。';
    if (aff >= 6) return n + 'との距離が縮まった。';
    if (aff >= 2) return n + 'と、少し打ち解けた。';
    return n + 'の返事は、少しそっけなかった。';
  }
  function gainText(gains) {
    return C.STATS.filter((s) => gains[s]).map((s) => C.STAT_NAME[s] + 'が ' + gains[s] + ' 上がった。').join('');
  }
  function effectText(act) {
    const parts = [];
    for (const s of C.STATS) if (act.gain[s]) parts.push(C.STAT_NAME[s] + ' +' + act.gain[s]);
    if (act.money) parts.push('お金 +' + yen(act.money));
    parts.push('疲れ ' + (act.fatigue > 0 ? '+' : '−') + Math.abs(act.fatigue));
    return parts.join('・');
  }
  function needText(need) {
    return Object.keys(need).map((s) => C.STAT_NAME[s] + ' ' + need[s]).join('・');
  }

  // ---------- 場面 ----------
  function startDay() {
    renderHud();
    hideStage();
    feed.textContent = '';
    const d = C.dateLabel(save.run.day);
    addNote(d.month + '月' + d.day + '日（' + d.weekday + '）', 'note-date');
    const ph = save.run.phase;
    if (ph === 'morning') morning();
    else if (ph === 'evening') evening();
    else if (ph === 'outing') outing();
    else if (ph === 'invite') inviteScene();
    else ending();
  }

  function morning() {
    setTime('day');
    const run = save.run;
    if (run.sick) {
      addNote('熱っぽい……。今日は一日、横になっていよう。');
      setActions([{ label: '休む', sub: '疲れ −40', onClick: () => {
        save.run = C.sickRest(save.run);
        persist();
        renderHud();
        addNote('一日ゆっくり休んだら、少し楽になった。');
        afterMorning();
      } }], '寝込んでしまった');
      return;
    }
    addNote('朝。今日はなにをしよう？');
    if (run.fatigue >= C.TIRED_AT) addNote('疲れがたまっている。今日は何をしても、伸びが半分になりそう。', 'note-warn');
    const list = Object.keys(C.ACTIVITIES).map((key) => {
      const act = C.ACTIVITIES[key];
      return { label: act.label, sub: effectText(act), onClick: () => {
        const res = C.doActivity(save.run, key);
        save.run = res.run;
        persist();
        renderHud();
        let text = act.done;
        if (res.earned) text += yen(res.earned) + '円になった。';
        text += gainText(res.gains);
        addNote(text);
        if (res.tired) addNote('疲れていて、思うように身が入らなかった。', 'note-warn');
        if (res.fellSick) addNote('無理をしすぎたかもしれない……。体が重い。', 'note-warn');
        afterMorning();
      } };
    });
    setActions(list, '朝の過ごし方');
  }

  function afterMorning() {
    nextButton(save.run.phase === 'invite' ? '夜へ（灯台まつりの前の夜）' : '夜へ', () => {
      setTime('night');
      if (save.run.phase === 'invite') inviteScene();
      else evening();
    });
  }

  function evening() {
    setTime('night');
    hideStage();
    addNote('夜。だれにメッセージを送ろう？');
    const list = C.CHARS.map((c) => ({
      label: who(c).short, sub: who(c).role, mark: who(c).mark, cls: 'act-char act-' + c,
      onClick: () => chat(c)
    }));
    list.push({ label: '今日は送らずに寝る', sub: '', onClick: () => {
      save.run = C.skipNight(save.run);
      persist();
      addNote('スマホを置いて、早めに眠った。');
      nextButton('次の日へ', startDay);
    } });
    setActions(list, 'メッセージを送る相手');
  }

  async function chat(c) {
    const run = save.run;
    const pick = C.pickChat(run, c, S);
    addNote(who(c).short + 'にメッセージを送った。');
    showStage(c, 'normal');
    await play(c, pick.ev.lines);
    const list = pick.ev.choices.map((ch, i) => {
      const ok = C.canChoose(run, ch);
      return {
        label: ch.t,
        sub: ch.need ? (ok ? needText(ch.need) + ' 以上で選べる返事' : needText(ch.need) + ' 以上で選べる') : '',
        disabled: !ok,
        cls: ch.need ? 'act-special' : '',
        onClick: () => answer(c, i)
      };
    });
    setActions(list, '返事を選ぶ');
  }

  async function answer(c, i) {
    const res = C.answerChat(save.run, c, i, S);
    save.run = res.run;
    persist();
    addMsg('me', res.choice.t, 'normal');
    await play(c, res.choice.reply, ART.replyFace(res.choice.aff));
    addNote(feeling(c, res.choice.aff));
    nextButton('おやすみ（次の日へ）', startDay);
  }

  function outing() {
    setTime('day');
    const run = save.run;
    if (run.sick) {
      addNote('日曜日。熱っぽくて、出かけられそうにない。');
      setActions([{ label: '家で休む', sub: '疲れ −40', onClick: home }], '寝込んでしまった');
      return;
    }
    addNote('日曜日。だれかを誘って出かけよう。');
    const list = C.CHARS.map((c) => ({
      label: who(c).short + 'を誘う', sub: who(c).role, mark: who(c).mark, cls: 'act-char act-' + c,
      onClick: () => choosePlace(c)
    }));
    list.push({ label: '家でのんびりする', sub: '疲れ −40', onClick: home });
    setActions(list, 'だれと出かける？');
  }
  function home() {
    save.run = C.stayHome(save.run);
    persist();
    addNote('家でのんびり過ごした。');
    nextButton('次の日へ', startDay);
  }
  function choosePlace(c) {
    const run = save.run;
    const list = Object.keys(S.PLACES).map((p) => {
      const pl = S.PLACES[p];
      const short = run.money < pl.cost;
      return {
        label: pl.name, sub: yen(pl.cost) + '円' + (short ? '・お金が足りない' : ''), disabled: short,
        onClick: () => goOut(c, p)
      };
    });
    list.push({ label: '戻る', sub: '', cls: 'act-back', onClick: outing });
    setActions(list, who(c).short + 'とどこへ行く？');
  }
  async function goOut(c, p) {
    const res = C.goOut(save.run, c, p, S);
    save.run = res.run;
    persist();
    showStage(c, res.grade === 3 ? 'smile' : 'normal');
    await play(c, S.OUTINGS[c][p], res.grade === 3 ? 'smile' : undefined);
    addNote(feeling(c, res.gain));
    renderHud();
    nextButton('次の日へ', startDay);
  }

  function inviteScene() {
    setTime('night');
    addNote('明日は灯台まつり。だれを誘おう？');
    const list = C.CHARS.map((c) => ({
      label: who(c).short + 'を誘う', sub: who(c).role, mark: who(c).mark, cls: 'act-char act-' + c,
      onClick: () => doInvite(c)
    }));
    list.push({ label: 'ひとりで行く', sub: '', onClick: () => doInvite(null) });
    setActions(list, '灯台まつりに誘う');
  }
  async function doInvite(c) {
    save.run = C.invite(save.run, c);
    persist();
    if (c) {
      addMsg('me', '明日の灯台まつり、一緒に行かない？', 'normal');
      await play(c, S.INVITE[c][save.run.accepted ? 'yes' : 'no'], save.run.accepted ? undefined : 'sad');
    } else {
      addNote('明日は、ひとりで行ってみよう。');
    }
    nextButton('灯台まつりへ', startDay);
  }

  async function ending() {
    setTime('fest');
    const run = save.run;
    const id = C.endingFor(run, S);
    const E = S.ENDINGS[id];
    const speaker = E.char || run.invitee;
    if (!save.endings.includes(id)) save.endings.push(id);
    persist();
    await play(speaker, E.lines);
    setActions([{ label: E.answer, onClick: async () => {
      addMsg('me', E.answer, 'smile');
      await play(speaker, E.after);
      save.run = null;
      persist();
      endCard(id, E, run);
    } }], '返事');
  }
  function endCard(id, E, run) {
    const card = el('div', 'endcard');
    card.appendChild(el('p', 'endcard-k', 'エンディング ' + (ENDING_ORDER.indexOf(id) + 1)));
    card.appendChild(el('p', 'endcard-title', E.title));
    card.appendChild(el('p', 'endcard-sub', '見たエンディング ' + save.endings.length + ' / ' + ENDING_IDS.length));
    const dl = el('dl', 'endcard-stats');
    for (const s of C.STATS) {
      dl.appendChild(el('dt', null, C.STAT_NAME[s]));
      dl.appendChild(el('dd', null, String(run.stats[s])));
    }
    card.appendChild(dl);
    feed.appendChild(card);
    scrollFeed();
    nextButton('タイトルへ', showTitle);
  }

  // ---------- タイトル ----------
  function showTitle() {
    setTime('day');
    $('scr-play').hidden = true;
    $('scr-title').hidden = false;
    $('name').value = save.name === C.DEFAULT_NAME ? '' : save.name;
    $('btn-continue').hidden = !save.run;
    if (save.run) $('btn-continue').textContent = 'つづきから（4月' + save.run.day + '日）';
    confirmNew = false;
    $('title-warn').hidden = true;
    $('mem-count').textContent = save.endings.length;
    $('mem-total').textContent = ENDING_IDS.length;
    setLookForm();
    const list = $('mem-list');
    list.textContent = '';
    for (const id of ENDING_ORDER) {
      const seen = save.endings.includes(id);
      list.appendChild(el('li', seen ? 'is-seen' : '', seen ? S.ENDINGS[id].title : '？？？'));
    }
  }
  // 主人公の見た目。選ぶたびに見本の絵を描き直して保存する
  const lookForm = $('look');
  function setLookForm() {
    for (const k of Object.keys(C.LOOKS)) {
      for (const input of lookForm.querySelectorAll('input[name="look-' + k + '"]')) input.checked = input.value === save.look[k];
    }
    renderLook();
  }
  function renderLook() {
    const box = $('look-preview');
    box.textContent = '';
    box.appendChild(build(ART.portrait('me', 'smile', { look: save.look })));
  }
  lookForm.addEventListener('change', () => {
    const raw = {};
    for (const k of Object.keys(C.LOOKS)) {
      const on = lookForm.querySelector('input[name="look-' + k + '"]:checked');
      raw[k] = on ? on.value : null;
    }
    save.look = C.cleanLook(raw);
    persist();
    renderLook();
  });

  function enterPlay() {
    $('scr-title').hidden = true;
    $('scr-play').hidden = false;
  }

  $('title-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (save.run && !confirmNew) {
      confirmNew = true;
      $('title-warn').hidden = false;
      return;
    }
    save.name = C.cleanName($('name').value);
    save.run = C.newRun();
    persist();
    enterPlay();
    renderHud();
    feed.textContent = '';
    clearActions();
    await play('me', S.PROLOGUE);
    nextButton('四月一日をはじめる', startDay);
  });
  $('btn-continue').addEventListener('click', () => {
    if (!save.run) return;
    save.name = C.cleanName($('name').value || save.name);
    persist();
    enterPlay();
    startDay();
  });

  if (reduceMotion) document.documentElement.classList.add('no-motion');
  for (const ava of document.querySelectorAll('.ava[data-char]')) {
    if (isHeroine(ava.dataset.char)) faceIcon(ava, ava.dataset.char, 'smile');
  }
  showTitle();
})();
