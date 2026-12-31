/* トリキメ照合：画面（入力・照合の実行・結果の表示・Markdown のコピー）
   定義は送信も保存もしない（localStorage も使わない）。 */
(function () {
'use strict';
const T = window.Torikime;
const $ = s => document.querySelector(s);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

const oldText = $('#oldText'), newText = $('#newText');
let result = null, filter = 'all', mdKind = 'pr', busy = false;

/* ---------- 入力 ---------- */
function setStatus(side, msg, bad) {
  const p = $(side === 'old' ? '#oldStatus' : '#newStatus');
  p.textContent = msg;
  p.classList.toggle('bad', !!bad);
}
function idleStatus(side) {
  const t = (side === 'old' ? oldText : newText).value;
  setStatus(side, t.trim() ? t.length.toLocaleString('ja-JP') + ' 文字。「照合する」で比べます。' : 'ここに貼るか、ファイルをここに落としてください。');
}
function readFile(file, side) {
  if (!file) return;
  if (file.size > 16 * 1024 * 1024) { setStatus(side, 'ファイルが大きすぎます（16MB まで）', true); return; }
  const r = new FileReader();
  r.onload = () => {
    const ta = side === 'old' ? oldText : newText;
    ta.value = String(r.result || '');
    setStatus(side, file.name + ' を読みました（' + ta.value.length.toLocaleString('ja-JP') + ' 文字）。');
  };
  r.onerror = () => setStatus(side, file.name + ' を読めませんでした', true);
  r.readAsText(file);
}
for (const side of ['old', 'new']) {
  const input = $('#' + side + 'File');
  input.addEventListener('change', () => { readFile(input.files[0], side); input.value = ''; });
  const pane = $(side === 'old' ? '#paneOld' : '#paneNew');
  pane.addEventListener('dragover', e => { e.preventDefault(); pane.classList.add('drop'); });
  pane.addEventListener('dragleave', () => pane.classList.remove('drop'));
  pane.addEventListener('drop', e => {
    e.preventDefault(); pane.classList.remove('drop');
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) readFile(f, side);
  });
  (side === 'old' ? oldText : newText).addEventListener('input', () => idleStatus(side));
}
$('#sample').addEventListener('click', () => {
  oldText.value = T.SAMPLE_OLD; newText.value = T.SAMPLE_NEW;
  setStatus('old', '例：会議室の予約 API の 1.4.0 を入れました。');
  setStatus('new', '例：同じ API の 2.0.0 を入れました。');
  run();
});
$('#swap').addEventListener('click', () => {
  const t = oldText.value; oldText.value = newText.value; newText.value = t;
  idleStatus('old'); idleStatus('new');
});
$('#clear').addEventListener('click', () => {
  oldText.value = ''; newText.value = '';
  idleStatus('old'); idleStatus('new');
  showError(null);
  $('#kekka').hidden = true; result = null;
});
$('#run').addEventListener('click', () => run());
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && (e.target === oldText || e.target === newText)) { e.preventDefault(); run(); }
});

function showError(msg) {
  const p = $('#err');
  p.hidden = !msg;
  p.textContent = msg || '';
}

/* ---------- 照合（Web Worker で。使えない環境では画面の側で） ---------- */
function viaWorker(a, b) {
  return new Promise((ok, ng) => {
    let w;
    try { w = new Worker('assets/worker.js'); } catch (e) { ng(e); return; }
    w.onmessage = e => {
      const d = e.data || {};
      w.terminate();
      if (d.type === 'done') ok(d.out); else ng(new Error(d.msg || 'worker'));
    };
    w.onerror = e => { e.preventDefault(); w.terminate(); ng(new Error('worker')); };
    w.postMessage({oldText: a, newText: b});
  });
}
async function run() {
  if (busy) return;
  const a = oldText.value, b = newText.value;
  if (!a.trim() || !b.trim()) {
    showError('旧版と新版の両方に定義を入れてください。試すなら「例を入れる」を押してください。');
    return;
  }
  busy = true; showError(null);
  $('#busy').hidden = false; $('#run').disabled = true;
  let out;
  try {
    try { out = await viaWorker(a, b); }
    catch (e) {
      // Why not エラーで止める: file:// で開いたときや古いブラウザでは Worker が作れない。中身は同じ処理なので画面の側で続ける
      out = T.compare(a, b);
    }
  } catch (e) {
    out = null;
    showError('照合できませんでした（' + ((e && e.message) || '原因不明') + '）');
  }
  busy = false; $('#busy').hidden = true; $('#run').disabled = false;
  if (!out) return;
  if (!out.ok) {
    const msgs = [];
    for (const [side, L, label] of [['old', out.old, '旧版'], ['new', out.new, '新版']]) {
      if (L.ok) setStatus(side, 'OpenAPI ' + L.version + '（' + L.format + '）として読めました。');
      else {
        const line = L.line ? '（' + L.line + '行目あたり）' : '';
        setStatus(side, L.error + line, true);
        msgs.push(label + '：' + L.error + line);
      }
    }
    showError(msgs.join(' ／ '));
    return;
  }
  for (const [side, L] of [['old', out.old], ['new', out.new]]) {
    setStatus(side, 'OpenAPI ' + L.version + '・' + L.format + '・パス ' + L.pathCount + '・操作 ' + L.opCount + '・部品 ' + L.schemaCount + (L.apiVersion ? '・版 ' + L.apiVersion : ''));
  }
  result = out; filter = 'all';
  render();
  const sec = $('#kekka');
  sec.hidden = false;
  sec.scrollIntoView({behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start'});
  $('#h-res').setAttribute('tabindex', '-1');
  $('#h-res').focus({preventScroll: true});
}

/* ---------- 結果の表示 ---------- */
const DIR_JA = {request: '送る側（リクエスト）', response: '受け取る側（レスポンス）'};
function render() {
  const r = result;
  const t = r.new.title || r.old.title;
  const ver = (r.old.apiVersion || r.new.apiVersion) ? '版 ' + (r.old.apiVersion || '不明') + ' → ' + (r.new.apiVersion || '不明') + '　' : '';
  $('#meta').textContent = (t ? t + '　' : '') + ver + 'OpenAPI ' + r.old.version + ' → ' + r.new.version;
  $('#nBreaking').textContent = r.counts.breaking;
  $('#nCaution').textContent = r.counts.caution;
  $('#nSafe').textContent = r.counts.safe;
  $('#nAll').textContent = r.changes.length;
  const v = $('#verdict');
  v.className = 'verdict';
  if (r.counts.breaking) { v.textContent = '今のまま公開すると、呼ぶ側が壊れる変更が ' + r.counts.breaking + ' 件あります。'; v.classList.add('lv-breaking'); }
  else if (r.counts.caution) { v.textContent = '壊れる変更は見つかりませんでした。動きが変わるかもしれない変更が ' + r.counts.caution + ' 件あります。'; v.classList.add('lv-caution'); }
  else if (r.changes.length) { v.textContent = '見つかった変更は、どれも今の呼び方に影響しない追加・変更です。'; v.classList.add('lv-safe'); }
  else { v.textContent = 'API の取り決めに関わる変更は見つかりませんでした（説明文などの変更は数えません）。'; v.classList.add('lv-safe'); }

  const notes = $('#notes');
  notes.textContent = '';
  const all = r.old.notes.concat(r.new.notes, r.notes);
  if (r.overflow) all.unshift('変更が多すぎるため、' + T.MAX_CHANGES + ' 件を超えた ' + r.overflow + ' 件は表示していません');
  for (const n of all) notes.appendChild(el('li', null, n));
  renderList();
  renderMd();
}

function renderList() {
  const r = result, box = $('#list');
  box.textContent = '';
  document.querySelectorAll('.stamp').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.f === filter)));
  for (const level of T.LEVELS) {
    if (filter !== 'all' && filter !== level) continue;
    const list = r.changes.filter(c => c.level === level);
    if (!list.length) continue;
    const g = el('section', 'group lv-' + level);
    g.appendChild(el('h3', null, T.LEVEL_JA[level] + '　' + list.length + '件'));
    const ul = el('ul', 'items');
    for (const ch of list) ul.appendChild(item(ch));
    g.appendChild(ul);
    box.appendChild(g);
  }
  if (!box.children.length) box.appendChild(el('p', 'empty', filter === 'all' ? '変更はありません。' : 'この区分の変更はありません。'));
}

function item(ch) {
  const li = el('li', 'item lv-' + ch.level);
  const d = el('details');
  const s = el('summary');
  s.appendChild(el('span', 'badge', T.LEVEL_JA[ch.level]));
  const body = el('span', 'sumtext');
  body.appendChild(el('span', 'msg', ch.msg));
  const where = T.whereText(ch, 1);
  const sub = [where, ch.loc].filter(Boolean).join('　');
  if (sub) body.appendChild(el('span', 'where', sub));
  s.appendChild(body);
  d.appendChild(s);

  const dl = el('dl', 'detail');
  const row = (k, v, cls) => { if (!v) return; const div = el('div', cls); div.appendChild(el('dt', null, k)); div.appendChild(el('dd', null, v)); dl.appendChild(div); };
  if (ch.loc) row('場所', ch.loc + (ch.comp ? '（components の ' + ch.comp + '）' : ''), 'code');
  if (ch.where.length) {
    const shown = ch.where.slice(0, 20).join('\n') + (ch.where.length > 20 ? '\nほか ' + (ch.where.length - 20) + 'か所' : '');
    row(ch.where.length > 1 ? '使われている所（' + ch.where.length + '）' : '使われている所', shown, 'code');
  }
  if (ch.dir) row('向き', DIR_JA[ch.dir]);
  const a = T.advice(ch.kind);
  row('呼ぶ側の直し方', a.client);
  row('提供する側の直し方', a.server);
  d.appendChild(dl);
  if (a.guide) {
    const p = el('p', 'more');
    const link = el('a', null, 'この型の解説を読む');
    link.href = 'guide/' + a.guide + '.html';
    p.appendChild(link);
    d.appendChild(p);
  }
  li.appendChild(d);
  return li;
}

document.querySelectorAll('.stamp').forEach(b => b.addEventListener('click', () => {
  if (!result) return;
  filter = b.dataset.f === filter ? 'all' : b.dataset.f;
  renderList();
}));

/* ---------- Markdown ---------- */
function renderMd() {
  if (!result) return;
  $('#tabPR').setAttribute('aria-selected', String(mdKind === 'pr'));
  $('#tabRel').setAttribute('aria-selected', String(mdKind === 'rel'));
  $('#mdText').value = mdKind === 'pr' ? T.markdownPR(result) : T.markdownRelease(result);
  $('#mdHint').textContent = mdKind === 'pr'
    ? 'レビューする人向け。件数の表と、壊れる・要注意の変更ごとの直し方を入れています。'
    : 'API を使う人向け。互換性のない変更と、使う人がすべき対応を先に並べています。';
}
$('#tabPR').addEventListener('click', () => { mdKind = 'pr'; renderMd(); });
$('#tabRel').addEventListener('click', () => { mdKind = 'rel'; renderMd(); });
document.querySelector('.tabs').addEventListener('keydown', e => {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  mdKind = mdKind === 'pr' ? 'rel' : 'pr';
  renderMd();
  $(mdKind === 'pr' ? '#tabPR' : '#tabRel').focus();
});

let toastTimer = 0;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), 2200);
}
$('#copy').addEventListener('click', async () => {
  const ta = $('#mdText');
  try {
    await navigator.clipboard.writeText(ta.value);
    toast('コピーしました');
  } catch (e) {
    // Why not 失敗を伝えるだけ: http や古いブラウザでは Clipboard API が使えない。選択して手でコピーできるようにする
    ta.focus(); ta.select();
    toast('選択しました。Ctrl（⌘）＋ C でコピーしてください');
  }
});

idleStatus('old'); idleStatus('new');
})();
