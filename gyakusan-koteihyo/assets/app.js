(() => {
'use strict';
/* 入力はこのページの中だけで扱い、保存も送信もしない（2026-12-18 の依頼の条件）。
   そのため localStorage は使わず、開くたびにひな形から始める */
const G = window.Gyakusan;
const $ = s => document.querySelector(s);
const SVGNS = 'http://www.w3.org/2000/svg';

const TEMPLATES = {
  print: [['打ち合わせ・構成', 2], ['デザイン', 5], ['確認・修正', 3], ['入稿・印刷', 5], ['納品', 1]],
  web: [['要件の確認', 2], ['原稿・素材集め', 3], ['デザイン', 5], ['実装', 5], ['確認・修正', 3], ['公開の準備', 1]],
  doc: [['情報集め', 2], ['下書き', 3], ['社内の確認', 2], ['清書・提出', 1]]
};

const todayIso = () => {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
};

const st = {
  deadline: G.addDays(todayIso(), 42),
  finishBefore: false,
  steps: TEMPLATES.print.map(([name, days]) => ({ name, days })),
  offWeekdays: [0, 6],
  holidays: true,
  newYear: true,
  extraText: ''
};
let last = null; // 直近の計算結果（書き出しに使う）

/* ---------- 工程の行 ---------- */
function stepRow(s, i, n) {
  const li = document.createElement('li');
  li.className = 'step';
  const no = document.createElement('span');
  no.className = 'no'; no.textContent = String(i + 1); no.setAttribute('aria-hidden', 'true');
  const name = document.createElement('input');
  name.type = 'text'; name.className = 'nm'; name.value = s.name; name.maxLength = 40;
  name.setAttribute('aria-label', `工程${i + 1}の名前`); name.dataset.i = i; name.dataset.k = 'name';
  const days = document.createElement('input');
  days.type = 'number'; days.className = 'dy'; days.value = s.days; days.min = 1; days.max = G.MAX_STEP_DAYS; days.step = 1;
  days.inputMode = 'numeric';
  days.setAttribute('aria-label', `工程${i + 1}の営業日数`); days.dataset.i = i; days.dataset.k = 'days';
  const unit = document.createElement('span');
  unit.className = 'unit'; unit.textContent = '日';
  const btns = document.createElement('span');
  btns.className = 'ops';
  [['up', '↑', `工程${i + 1}を上へ`, i === 0], ['down', '↓', `工程${i + 1}を下へ`, i === n - 1], ['del', '×', `工程${i + 1}を消す`, n === 1]].forEach(([op, t, label, dis]) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'op'; b.textContent = t; b.dataset.op = op; b.dataset.i = i;
    b.setAttribute('aria-label', label); b.disabled = dis;
    btns.appendChild(b);
  });
  li.append(no, name, days, unit, btns);
  return li;
}
function renderSteps() {
  const ol = $('#steps');
  ol.replaceChildren(...st.steps.map((s, i) => stepRow(s, i, st.steps.length)));
  $('#addStep').disabled = st.steps.length >= G.MAX_STEPS;
}

function renderWeekdays() {
  $('#wd').replaceChildren(...[1, 2, 3, 4, 5, 6, 0].map(w => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'chip'; b.dataset.w = w; b.textContent = G.WD_JA[w];
    b.setAttribute('aria-pressed', String(st.offWeekdays.includes(w)));
    return b;
  }));
}

/* ---------- 計算と表示 ---------- */
function calendar() {
  const parsed = G.parseOffDays(st.extraText);
  const cal = G.makeCalendar({ offWeekdays: st.offWeekdays, holidays: st.holidays, newYear: st.newYear, extraDays: parsed.days });
  return { cal, parsed };
}

function update() {
  const { cal, parsed } = calendar();
  const msg = $('#extraMsg');
  msg.textContent = parsed.errors.length
    ? '読めなかった行：' + parsed.errors.map(e => `「${e.text}」（${e.reason}）`).join('、')
    : (parsed.days.length ? `自社の休みを ${new Set(parsed.days).size} 日として数えます。` : '');
  msg.classList.toggle('bad', parsed.errors.length > 0);

  const r = G.schedule({ deadline: st.deadline, steps: st.steps, finishBefore: st.finishBefore }, cal);
  last = r.ok ? r : null;
  $('#err').hidden = r.ok;
  $('#res').hidden = !r.ok;
  $('#ganttWrap').hidden = !r.ok;
  if (!r.ok) { $('#err').textContent = r.error; return; }

  $('#kStart').textContent = G.fmtLong(r.start);
  $('#kDl').textContent = G.fmtLong(r.deadline);
  $('#kMeta').textContent = `工程の合計 ${r.totalDays} 営業日 ／ 着手日から締め切りまで ${r.calendarDays} 日`;

  const today = todayIso();
  const fz = G.feasibility(r, today, cal);
  const feas = $('#feas');
  feas.className = 'feas';
  if (fz.late) {
    feas.classList.add('late');
    feas.textContent = fz.available > 0
      ? `今日（${G.fmt(today)}）から終える日までの営業日は ${fz.available} 日で、工程の合計に ${-fz.slack} 日足りません。工程を短くするか、締め切りを相談してください。`
      : `終える日（${G.fmt(r.end)}）は今日より前です。`;
  } else if (fz.daysToStart > 0) {
    feas.classList.add('ok');
    feas.textContent = `着手日まであと ${fz.daysToStart} 日。今日から始めれば、営業日で ${fz.slack} 日の余裕があります。`;
  } else {
    feas.classList.add('warn');
    feas.textContent = fz.daysToStart === 0
      ? '今日が着手日です。'
      : `着手日は過ぎていますが、今日から始めて営業日の余裕は ${fz.slack} 日です。`;
  }

  const notes = r.notes.slice();
  const missing = st.holidays ? G.yearsWithoutHolidayData(r.start, r.deadline) : [];
  if (missing.length) notes.push(`${missing.join('・')}年の祝日はデータに入っていないので、その年の祝日は営業日として数えています。`);
  $('#notes').replaceChildren(...notes.map(t => { const li = document.createElement('li'); li.textContent = t; return li; }));

  $('#rows').replaceChildren(...r.rows.map((row, i) => {
    const tr = document.createElement('tr');
    [String(i + 1), row.name, G.fmt(row.start), G.fmt(row.end), row.days + '日'].forEach((t, k) => {
      const td = document.createElement('td');
      td.textContent = t;
      if (k >= 2) td.className = 'num';
      tr.appendChild(td);
    });
    return tr;
  }));
  $('#expMsg').textContent = '';
  drawGantt(r, cal, today);
}

/* ---------- 工程表（横棒） ---------- */
function el(tag, attrs, text) {
  const e = document.createElementNS(SVGNS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (text != null) e.textContent = text;
  return e;
}
function drawGantt(r, cal, today) {
  const d0 = G.toNum(r.start), d1 = G.toNum(r.deadline), n = d1 - d0 + 1;
  // 期間が長いほど1日の幅を細くする。細いときは日付の数字を月曜だけにする
  const dw = n <= 31 ? 28 : n <= 62 ? 18 : n <= 130 ? 10 : n <= 800 ? 6 : 2;
  const headH = 46, rowH = 36, W = n * dw, H = headH + r.rows.length * rowH + 8;
  const svg = el('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img',
    'aria-label': `${G.fmt(r.start)}から${G.fmt(r.deadline)}までの工程表。工程ごとの日付は上の表にあります。` });

  for (let k = 0; k < n; k++) {
    const iso = G.fromNum(d0 + k), x = k * dw;
    if (!cal.isWork(iso)) {
      const off = el('rect', { x, y: headH - 18, width: dw, height: H - headH + 18, class: 'g-off' });
      off.appendChild(el('title', {}, `${G.fmt(iso)} ${cal.reason(iso)}`));
      svg.appendChild(off);
    }
    const day = +iso.slice(8, 10);
    if (k === 0 || day === 1) {
      svg.appendChild(el('text', { x: x + 3, y: 16, class: 'g-mon' }, (k === 0 || iso.slice(5, 7) === '01' ? iso.slice(0, 4) + '年' : '') + (+iso.slice(5, 7)) + '月'));
      if (k > 0) svg.appendChild(el('path', { d: `M${x} 0V${H}`, class: 'g-mline' }));
    }
    if (dw >= 18 || G.weekday(iso) === 1) {
      svg.appendChild(el('text', { x: x + dw / 2, y: headH - 5, class: 'g-day', 'text-anchor': dw >= 18 ? 'middle' : 'start' }, String(day)));
    }
  }
  svg.appendChild(el('path', { d: `M0 ${headH}H${W}`, class: 'g-head' }));
  r.rows.forEach((row, i) => {
    const y = headH + i * rowH;
    svg.appendChild(el('path', { d: `M0 ${y + rowH}H${W}`, class: 'g-rule' }));
    const x = (G.toNum(row.start) - d0) * dw, w = (G.toNum(row.end) - G.toNum(row.start) + 1) * dw;
    const bar = el('rect', { x: x + 1, y: y + 8, width: Math.max(w - 2, 3), height: rowH - 16, rx: 3, class: 'g-bar' + (i === r.rows.length - 1 ? ' last' : '') });
    bar.appendChild(el('title', {}, `${row.name}：${G.fmt(row.start)}〜${G.fmt(row.end)}（${row.days}営業日）`));
    svg.appendChild(bar);
    if (w >= 34) svg.appendChild(el('text', { x: x + 7, y: y + rowH / 2 + 5, class: 'g-bt' }, row.days + '日'));
  });
  const t = G.toNum(today);
  if (t >= d0 && t <= d1) svg.appendChild(el('path', { d: `M${(t - d0) * dw + dw / 2} ${headH - 18}V${H}`, class: 'g-today' }));
  const dx = n * dw - 1.5;
  svg.appendChild(el('path', { d: `M${dx} 22V${H}`, class: 'g-dl' }));

  // 名前の列はスクロールしても見えるよう、図とは別の HTML に置く
  const labels = document.createElement('div');
  labels.className = 'g-labels';
  labels.style.setProperty('--head', headH + 'px');
  labels.style.setProperty('--row', rowH + 'px');
  r.rows.forEach((row, i) => {
    const d = document.createElement('div');
    d.textContent = `${i + 1}. ${row.name}`;
    labels.appendChild(d);
  });
  const scroll = document.createElement('div');
  scroll.className = 'g-scroll';
  scroll.tabIndex = 0;
  scroll.setAttribute('aria-label', '工程表（横にスクロールできます）');
  scroll.appendChild(svg);
  $('#gantt').replaceChildren(labels, scroll);
  // 締め切りの側から見せる（逆算の起点なので）
  scroll.scrollLeft = scroll.scrollWidth;
}

/* ---------- 書き出し ---------- */
function stampName() { return last ? last.deadline.replace(/-/g, '') : 'koteihyo'; }
function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function utcStamp() {
  return new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
}
function randomId() {
  const a = new Uint8Array(8);
  crypto.getRandomValues(a);
  return Array.from(a, b => b.toString(16).padStart(2, '0')).join('');
}

/* ---------- 入力の受け取り ---------- */
function bind() {
  $('#dl').value = st.deadline;
  $('#dl').addEventListener('input', e => { st.deadline = e.target.value; update(); });
  $('#fin').addEventListener('change', e => { st.finishBefore = e.target.value === 'before'; update(); });
  $('#hol').addEventListener('change', e => { st.holidays = e.target.checked; update(); });
  $('#ny').addEventListener('change', e => { st.newYear = e.target.checked; update(); });
  $('#extra').addEventListener('input', e => { st.extraText = e.target.value; update(); });
  $('#f').addEventListener('submit', e => e.preventDefault());

  $('#steps').addEventListener('input', e => {
    const t = e.target, i = +t.dataset.i;
    if (!st.steps[i]) return;
    if (t.dataset.k === 'name') st.steps[i].name = t.value;
    if (t.dataset.k === 'days') st.steps[i].days = t.value === '' ? 1 : +t.value;
    update();
  });
  // 日数の欄から離れたら、範囲の外の値を直して見せる
  $('#steps').addEventListener('change', e => {
    const t = e.target, i = +t.dataset.i;
    if (t.dataset.k === 'days' && st.steps[i]) {
      st.steps[i].days = G.normalizeSteps([st.steps[i]])[0].days;
      t.value = st.steps[i].days;
    }
  });
  $('#steps').addEventListener('click', e => {
    const b = e.target.closest('button[data-op]');
    if (!b) return;
    const i = +b.dataset.i, s = st.steps, op = b.dataset.op;
    if (op === 'up' && i > 0) [s[i - 1], s[i]] = [s[i], s[i - 1]];
    if (op === 'down' && i < s.length - 1) [s[i + 1], s[i]] = [s[i], s[i + 1]];
    if (op === 'del' && s.length > 1) s.splice(i, 1);
    renderSteps(); update();
    // 押したボタンが消えるので、動かした先の同じボタンか名前の欄へフォーカスを戻す
    const to = op === 'up' ? i - 1 : op === 'down' ? i + 1 : Math.min(i, s.length - 1);
    const next = $(`#steps button[data-op="${op}"][data-i="${to}"]:not(:disabled)`) || $(`#steps input[data-i="${to}"]`);
    if (next) next.focus();
  });
  $('#addStep').addEventListener('click', () => {
    if (st.steps.length >= G.MAX_STEPS) return;
    st.steps.push({ name: '', days: 1 });
    renderSteps(); update();
    const inputs = document.querySelectorAll('#steps input.nm');
    inputs[inputs.length - 1].focus();
  });
  $('#tpl').addEventListener('click', e => {
    const b = e.target.closest('button[data-tpl]');
    if (!b || !TEMPLATES[b.dataset.tpl]) return;
    st.steps = TEMPLATES[b.dataset.tpl].map(([name, days]) => ({ name, days }));
    renderSteps(); update();
  });
  $('#wd').addEventListener('click', e => {
    const b = e.target.closest('button[data-w]');
    if (!b) return;
    const w = +b.dataset.w, i = st.offWeekdays.indexOf(w);
    if (i >= 0) st.offWeekdays.splice(i, 1); else st.offWeekdays.push(w);
    b.setAttribute('aria-pressed', String(i < 0));
    update();
  });

  $('#csv').addEventListener('click', () => {
    if (!last) return;
    // Excel が UTF-8 と見分けられるよう先頭に BOM を付ける
    download(`koteihyo-${stampName()}.csv`, '\uFEFF' + G.toCSV(last), 'text/csv;charset=utf-8');
    $('#expMsg').textContent = 'CSV を書き出しました。';
  });
  $('#ics').addEventListener('click', () => {
    if (!last) return;
    download(`koteihyo-${stampName()}.ics`, G.toICS(last, { stamp: utcStamp(), uid: randomId() }), 'text/calendar;charset=utf-8');
    $('#expMsg').textContent = '予定ファイルを書き出しました。カレンダーのアプリで開くと、工程ごとに終日の予定として入ります（あいだの土日も帯に含まれます）。';
  });
  $('#copy').addEventListener('click', async () => {
    if (!last) return;
    const text = G.toText(last);
    try {
      await navigator.clipboard.writeText(text);
      $('#expMsg').textContent = 'コピーしました。メールやチャットに貼り付けられます。';
    } catch (e) {
      $('#expMsg').textContent = 'コピーできませんでした。表を選んでコピーしてください。';
    }
  });
}

renderSteps();
renderWeekdays();
bind();
update();
})();
