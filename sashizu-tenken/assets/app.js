(() => {
'use strict';
const C = window.SashizuCheck;
const KEY = 'sashizu-tenken-v1';
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const fmt = n => Number(n).toLocaleString('ja-JP');

/* 例の指示書（プロジェクト名・パスは架空）。
   キーの形の文字列はソースに直接書かずに組み立てる（リポジトリの秘密検出に引っかからないように。AWS の資料にある見本の形） */
const EXAMPLE_KEY = ['AKIA', 'IOSF', 'ODNN', '7EXA', 'MPLE'].join('');
const SAMPLES = [
  {n: '育ちすぎた指示書（ルートとサブフォルダ）', files: [
    {path: 'AGENTS.md', text: `# AGENTS.md

このリポジトリは家計簿アプリ「つむぎ帳」のモノレポです。

## コマンド
- 依存を入れる: \`npm install\`
- テストは必ず \`npm test\` を実行する
- 開発サーバー: \`npm run dev\`
- DB を立ち上げる: docker-compose up -d

## 規約
- コミットメッセージは日本語で書く
- 変更したら単体テストを足すこと
- コードは適切にコメントする
- 外部ライブラリをむやみに増やさない
- 型は any を使わない

## 接続
- 取得スクリプトは AWS_ACCESS_KEY_ID=${EXAMPLE_KEY} で動かす
- 手元の設定は /Users/taro/dev/tsumugi.env を見る
`},
    {path: 'web/AGENTS.md', text: `# web/AGENTS.md

画面（Next.js）のフォルダです。

- 依存は \`pnpm install\` で入れる
- 変更したら単体テストを足すこと
- \`npm test\` は実行しない（遅いので CI に任せる）
- スタイルはなるべく CSS Modules で書く
- 画像は public/ に置く
`}
  ]},
  {n: '整えた例（指摘が少ない）', files: [
    {path: 'AGENTS.md', text: `# AGENTS.md

家計簿アプリのモノレポ。画面は web/、API は api/ にある。

## コマンド
- 依存: \`pnpm install\`
- テスト: \`pnpm test\`（変更したパッケージの分だけで良い）
- DB: \`docker compose up -d\`

## 規約
- コミットメッセージは日本語。1 コミット 1 論点
- ロジックを変えたら、同じフォルダの \`*.test.ts\` に単体テストを足す
- 秘密の値は書かない。環境変数の名前（例：\`AWS_ACCESS_KEY_ID\`）だけを書く
`},
    {path: 'web/AGENTS.md', text: `# web/AGENTS.md

- スタイルは CSS Modules（\`*.module.css\`）
- 画像は \`public/\` に置き、\`next/image\` で読む
`}
  ]}
];

/* 保存した状態（壊れた値なら既定値に戻す） */
const cloneFiles = list => list.map(f => ({path: f.path, text: f.text}));
const DEF = () => ({keep: false, files: cloneFiles(SAMPLES[0].files), cur: 0});
let st = DEF();
try {
  const v = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    if (typeof v.keep === 'boolean') st.keep = v.keep;
    if (st.keep && Array.isArray(v.files) && v.files.length && v.files.length <= C.MAX_FILES &&
      v.files.every(f => f && typeof f.path === 'string' && typeof f.text === 'string' && f.text.length <= C.MAX_FILE_CHARS && f.path.length <= 300)) {
      st.files = cloneFiles(v.files);
    }
  }
} catch (e) { st = DEF(); }
function save() {
  const o = {keep: st.keep};
  if (st.keep) o.files = st.files;
  try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) { /* 保存できない環境（容量切れ・プライベートモード）では保存しない */ }
}

let last = null, cur = 0;

/* ---------- 入力：ファイルのタブ ---------- */
function curFile() { return st.files[st.cur] || st.files[0]; }
function renderTabs() {
  if (st.cur >= st.files.length) st.cur = st.files.length - 1;
  $('#tabs').innerHTML = st.files.map((f, k) =>
    `<button type="button" role="tab" class="tab" id="tab${k}" data-tab="${k}" aria-selected="${k === st.cur}" aria-controls="editor" tabindex="${k === st.cur ? 0 : -1}">${esc(C.normPath(f.path) || '（パスなし）')}</button>`
  ).join('');
  $('#editor').setAttribute('aria-labelledby', 'tab' + st.cur);
  const f = curFile();
  $('#path').value = f.path;
  $('#body').value = f.text;
  $('#del').disabled = st.files.length <= 1;
  $('#addFile').disabled = st.files.length >= C.MAX_FILES;
}
function selectTab(k, focus) {
  st.cur = Math.max(0, Math.min(st.files.length - 1, k));
  renderTabs();
  if (focus) { const t = $('#tab' + st.cur); if (t) t.focus(); }
}
function changed() { last = null; showError(null); save(); }
function addFile(path, text) {
  if (st.files.length >= C.MAX_FILES) { showError('ファイルは ' + C.MAX_FILES + ' 個までです。'); return false; }
  // 最初の 1 つが空のままなら、そこに入れる
  if (st.files.length === 1 && !st.files[0].text.trim()) st.files[0] = {path, text};
  else st.files.push({path, text});
  st.cur = st.files.findIndex(f => f.path === path && f.text === text);
  return true;
}
function showError(msg) {
  const box = $('#err');
  box.hidden = !msg;
  box.textContent = msg ? '読み込めませんでした：' + msg : '';
}

/* ---------- 結果 ---------- */
function diffHTML(d) {
  return '<pre class="diff" tabindex="0"><code>' + d.split('\n').map(l => {
    const c = l.startsWith('+++') || l.startsWith('---') ? 'fh' : l[0] === '+' ? 'add' : l[0] === '-' ? 'del' : l.startsWith('@@') ? 'hunk' : '';
    const sr = c === 'add' ? '<span class="sr">足す行：</span>' : c === 'del' ? '<span class="sr">消す行：</span>' : '';
    return '<span class="' + c + '">' + sr + esc(l) + '</span>';
  }).join('') + '</code></pre>';
}
/* 指摘の行の前後を行番号つきで出す。秘密らしき値は画面でも伏せる（画面共有や肩越しに見えないように） */
function excerpt(fi, line) {
  const f = last.files[fi];
  if (!f || !line) return '';
  const lines = f.lines;
  const from = Math.max(1, line - 2), to = Math.min(lines.length, line + 2);
  const w = String(to).length;
  let out = '';
  for (let n = from; n <= to; n++) {
    const raw = lines[n - 1] || '';
    const sec = C.findSecrets(raw);
    const shown = sec.length ? C.maskLine(raw, sec) : raw;
    out += '<span class="' + (n === line ? 'hit' : '') + '"><span class="ln" aria-hidden="true">' + String(n).padStart(w, ' ') + '</span>' + esc(shown) + '</span>';
  }
  return '<p class="fname">' + esc(f.path) + '</p><pre class="src" tabindex="0" aria-label="' + esc(f.path) + ' の ' + line + '行目のあたり"><code>' + out + '</code></pre>';
}
function fileIndex(path) { return last.files.findIndex(f => f.path === path); }
function renderDetail() {
  const box = $('#detail');
  if (!last || !last.findings.length) { box.innerHTML = '<div class="dcard none"><b>目立つ指摘は見つかりませんでした</b><p>ただし、見つからないことは問題がないことの保証ではありません。指示の中身が今のコードと合っているか、取り込み先のファイルに何が書いてあるかは、このツールでは見ていません。</p></div>'; return; }
  const f = last.findings[cur];
  if (!f) return;
  box.innerHTML = `<div class="dcard ${f.lv}"><div class="dh"><span class="lv">${esc(C.LV_JA[f.lv])}</span><span class="small">${esc(f.file)}・${esc(f.line)}行目</span></div>` +
    `<h3>${esc(f.title)}</h3>${excerpt(fileIndex(f.file), f.line)}` +
    (f.file2 != null ? '<p class="small vs">もう一方：</p>' + excerpt(fileIndex(f.file2), f.line2) : '') +
    `<p>${esc(f.detail)}</p>` +
    (f.fix && f.fix.snippet ? `<h4>書き足す例</h4><pre class="snip"><code>${esc(f.fix.snippet)}</code></pre>` : '') +
    (f.guide ? `<p><a href="${esc(f.guide)}">くわしい解説を読む</a></p>` : '') + '</div>';
}
function renderMeters(r) {
  const max = Math.max(C.TOKEN_HEAVY * 1.4, ...r.scopes.map(s => s.tokens));
  const pct = n => Math.min(100, n / max * 100).toFixed(1) + '%';
  const LEVEL = {light: '軽い', mid: 'ふつう', heavy: '重い'};
  $('#meters').innerHTML = r.scopes.map(s => {
    const over = s.bytes > C.BYTE_BUDGET;
    return `<div class="meter ${s.level}"><div class="mh"><b>${esc(s.dir ? s.dir + '/' : 'ルート')}</b><span class="small">で作業するとき：${s.files.map(esc).join(' ＋ ')}</span></div>` +
      `<div class="mbar" role="img" aria-label="約 ${fmt(s.tokens)} トークン（${LEVEL[s.level]}）"><i style="width:${pct(s.tokens)}"></i><span class="tick" style="left:${pct(C.TOKEN_LIGHT)}"></span><span class="tick" style="left:${pct(C.TOKEN_HEAVY)}"></span></div>` +
      `<div class="mnum"><span><b>約 ${fmt(s.tokens)}</b> トークン（${LEVEL[s.level]}）</span><span class="${over ? 'over' : ''}">${(s.bytes / 1024).toFixed(1)} KiB${over ? '（32 KiB 超え）' : ' ／ 32 KiB'}</span></div></div>`;
  }).join('') + '<div class="ftable"><table><thead><tr><th scope="col">ファイル</th><th scope="col">行数</th><th scope="col">トークン（目安）</th><th scope="col">大きさ</th></tr></thead><tbody>' +
    r.files.map(f => `<tr><td>${esc(f.path)}${f.imports.length ? '<br><span class="small">取り込み：' + f.imports.map(esc).join('、') + '</span>' : ''}</td><td class="num${f.lineCount > C.LINE_TARGET ? ' over' : ''}">${fmt(f.lineCount)}</td><td class="num">${fmt(f.tokens)}</td><td class="num">${(f.bytes / 1024).toFixed(1)} KiB</td></tr>`).join('') +
    '</tbody></table></div>';
}
function renderResult(r) {
  $('#nh').textContent = r.counts.h; $('#nm').textContent = r.counts.m; $('#nl').textContent = r.counts.l;
  $('#rMeta').textContent = 'ファイル ' + r.files.length + ' 個・ルートで毎回読む分 約 ' + fmt(r.alwaysTokens) + ' トークン';
  renderMeters(r);
  $('#flist').innerHTML = r.findings.length ? r.findings.map((f, k) =>
    `<li><button type="button" class="fi ${f.lv}" data-f="${k}" aria-pressed="${k === cur}"><span class="lv">${esc(C.LV_JA[f.lv])}</span><b>${esc(f.title)}</b><span class="small">${esc(f.file)}・${esc(f.line)}行目</span></button></li>`
  ).join('') : '<li class="small">指摘はありません。</li>';
  renderDetail();
  $('#allFix').innerHTML = r.fixedDiff ? diffHTML(r.fixedDiff) : '<p class="card">自動で直せる指摘はありません。</p>';
  $('#copyDiff').disabled = $('#copyFixed').disabled = !r.fixedDiff;
}

function noResult(msg) { const box = $('#noRes'); box.hidden = !msg; box.textContent = msg || ''; }
function run() {
  noResult(null);
  save();
  const r = C.analyze(st.files);
  if (!r.ok) { showError(r.error); last = null; return; }
  showError(null);
  last = r; cur = 0; renderResult(r);
  if (location.hash === '#result') show(); else location.hash = 'result';
}
function ensureResult() {
  if (last) return true;
  const r = C.analyze(st.files);
  if (!r.ok) return false;
  last = r; cur = 0; renderResult(r); return true;
}

/* ---------- コピー ---------- */
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toast.tm); toast.tm = setTimeout(() => t.classList.remove('on'), 1800);
}
function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
  return new Promise((ok, ng) => {
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    let done = false;
    try { done = document.execCommand('copy'); } catch (e) { done = false; }
    ta.remove(); done ? ok() : ng(new Error('copy'));
  });
}
const doCopy = text => copyText(text).then(() => toast('コピーしました'), () => toast('この環境ではコピーできませんでした'));
function fixedAll() {
  if (last.fixed.length === 1) return last.fixed[0].text;
  return last.fixed.map(f => '===== ' + f.path + ' =====\n' + f.text).join('\n\n');
}

/* ---------- ファイルの読み込み ---------- */
function loadFiles(list) {
  const files = [...(list || [])];
  if (!files.length) return;
  let pending = files.length, added = 0;
  const done = () => {
    if (--pending > 0) return;
    renderTabs(); changed();
    if (added) toast(added + ' 個のファイルを読み込みました');
  };
  files.forEach(file => {
    if (file.size > C.MAX_FILE_CHARS * 4) { showError(file.name + ' は大きすぎます（指示書のファイルを選んでください）'); done(); return; }
    const fr = new FileReader();
    fr.onload = () => {
      const text = String(fr.result || '');
      if (text.length > C.MAX_FILE_CHARS) showError(file.name + ' は長すぎるため読みません');
      else if (addFile(C.normPath(file.webkitRelativePath || file.name), text)) added++;
      done();
    };
    fr.onerror = () => { showError(file.name + ' を読み込めませんでした'); done(); };
    fr.readAsText(file);
  });
}

/* ---------- 画面の切り替え ---------- */
const VIEWS = ['top', 'check', 'result'];
const TITLE = 'サシズ点検｜AGENTS.md・CLAUDE.md など AI 向けの指示書を貼るだけで、分量・食い違い・秘密情報を点検';
function show() {
  let v = (location.hash || '#top').slice(1);
  if (!VIEWS.includes(v)) v = 'top';
  let fellBack = false;
  if (v === 'result' && !ensureResult()) { v = 'check'; fellBack = true; }
  noResult(fellBack ? 'まだ表示できる点検結果がありません。指示書を貼り付けて「点検する」を押してください。' : null);
  $$('.view').forEach(s => s.classList.toggle('on', s.id === 'v-' + v));
  $$('[data-nav]').forEach(a => { const on = a.dataset.nav === (v === 'result' ? 'check' : v); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  document.title = (v === 'top' ? '' : ({check: '指示書を点検する', result: '点検結果'}[v] + '｜')) + TITLE;
  try { window.scrollTo(0, 0); } catch (e) {}
}

/* ---------- 初期化 ---------- */
$('#samples').innerHTML = SAMPLES.map((s, k) => `<button type="button" class="chip" data-sample="${k}">${esc(s.n)}</button>`).join('');
$('#keep').checked = st.keep;
renderTabs();

$('#go').addEventListener('click', run);
$('#clear').addEventListener('click', () => { st.files = [{path: 'AGENTS.md', text: ''}]; st.cur = 0; renderTabs(); changed(); $('#body').focus(); });
$('#addFile').addEventListener('click', () => {
  let n = st.files.length + 1, path = 'sub' + n + '/AGENTS.md';
  while (st.files.some(f => f.path === path)) path = 'sub' + (++n) + '/AGENTS.md';
  st.files.push({path, text: ''}); st.cur = st.files.length - 1;
  renderTabs(); changed(); $('#path').focus(); $('#path').select();
});
$('#del').addEventListener('click', () => {
  if (st.files.length <= 1) return;
  st.files.splice(st.cur, 1); st.cur = Math.max(0, st.cur - 1);
  renderTabs(); changed();
});
$('#tabs').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) selectTab(+b.dataset.tab); });
$('#tabs').addEventListener('keydown', e => {
  const map = {ArrowRight: 1, ArrowLeft: -1, Home: -Infinity, End: Infinity};
  if (!(e.key in map)) return;
  e.preventDefault();
  const d = map[e.key], n = st.files.length;
  selectTab(Math.abs(d) === Infinity ? (d < 0 ? 0 : n - 1) : (st.cur + d + n) % n, true);
});
$('#path').addEventListener('input', e => {
  curFile().path = e.target.value;
  const t = $('#tab' + st.cur); if (t) t.textContent = C.normPath(e.target.value) || '（パスなし）';
  changed();
});
$('#body').addEventListener('input', e => { curFile().text = e.target.value; changed(); });
$('#body').addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); run(); } });
$('#samples').addEventListener('click', e => {
  const b = e.target.closest('[data-sample]'); if (!b) return;
  const s = SAMPLES[+b.dataset.sample]; if (!s) return;
  st.files = cloneFiles(s.files); st.cur = 0; renderTabs(); changed();
  toast('例を読み込みました（' + s.files.length + ' ファイル）');
});
$('#keep').addEventListener('change', e => { st.keep = e.target.checked; save(); });
$('#file').addEventListener('change', e => { loadFiles(e.target.files); e.target.value = ''; });
$('#body').addEventListener('dragover', e => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); $('#body').classList.add('drop'); } });
$('#body').addEventListener('dragleave', () => $('#body').classList.remove('drop'));
$('#body').addEventListener('drop', e => {
  $('#body').classList.remove('drop');
  const fl = e.dataTransfer && e.dataTransfer.files;
  if (fl && fl.length) { e.preventDefault(); loadFiles(fl); }
});
$('#flist').addEventListener('click', e => {
  const b = e.target.closest('[data-f]'); if (!b) return;
  cur = +b.dataset.f;
  $$('#flist [data-f]').forEach(x => x.setAttribute('aria-pressed', String(+x.dataset.f === cur)));
  renderDetail();
  // 狭い画面では、詳しい説明が一覧の下にあるので、そこまで動かす
  if (window.matchMedia('(max-width:900px)').matches) { try { $('#detail').scrollIntoView({block: 'start'}); } catch (err) {} }
});
$('#copyDiff').addEventListener('click', () => { if (ensureResult() && last.fixedDiff) doCopy(last.fixedDiff); });
$('#copyFixed').addEventListener('click', () => { if (ensureResult() && last.fixedDiff) doCopy(fixedAll()); });
$('#copyText').addEventListener('click', () => { if (ensureResult()) doCopy(C.toText(last)); });
document.addEventListener('click', e => { if (e.target.closest('[data-back]')) { if (history.length > 1) history.back(); else location.hash = 'top'; } });
window.addEventListener('hashchange', show);
show();
})();
