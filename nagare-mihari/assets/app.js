(() => {
'use strict';
const R = window.NagareRules;
const KEY = 'nagare-mihari-v1';
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const LIM = window.NagareYaml.MAX_CHARS;

/* 例のワークフロー（名前・リポジトリは架空） */
const SAMPLES = [
  {n: 'プルリクエストに返信するボット（危ない例）', y: `name: pr-bot
on:
  pull_request_target:
    types: [opened, synchronize]

jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          ref: \${{ github.event.pull_request.head.sha }}
      - name: タイトルを確かめる
        run: |
          echo "タイトル: \${{ github.event.pull_request.title }}"
          npm ci && npm test
      - uses: example-org/comment-action@v2
        with:
          token: \${{ secrets.GITHUB_TOKEN }}
`},
  {n: 'よくある CI', y: `name: CI
on:
  push:
    branches: [main]
  pull_request:

permissions: write-all

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npm ci
      - run: npm test
  deploy:
    if: github.ref == 'refs/heads/main'
    needs: test
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: example-org/deploy-action@main
        with:
          api-key: \${{ secrets.DEPLOY_KEY }}
`},
  {n: 'コメントで動くコマンド', y: `name: comment-command
on:
  issue_comment:
    types: [created]

jobs:
  run:
    if: startsWith(github.event.comment.body, '/hello')
    runs-on: ubuntu-latest
    steps:
      - uses: actions/github-script@v7
        with:
          script: |
            const body = "\${{ github.event.comment.body }}";
            await github.rest.issues.createComment({
              owner: context.repo.owner, repo: context.repo.repo,
              issue_number: context.issue.number, body: 'こんにちは: ' + body
            });
`},
  {n: '整えた例（指摘が少ない）', y: `name: CI
on:
  pull_request:

permissions:
  contents: read

concurrency:
  group: \${{ github.workflow }}-\${{ github.ref }}
  cancel-in-progress: true

jobs:
  test:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@0123456789abcdef0123456789abcdef01234567 # v7（SHA は例）
        with:
          persist-credentials: false
      - name: タイトルを表示する
        env:
          PR_TITLE: \${{ github.event.pull_request.title }}
        run: echo "タイトル: $PR_TITLE"
`}
];

/* 保存した状態（壊れた値なら既定値に戻す） */
const DEF = () => ({keep: false, yml: SAMPLES[0].y});
let st = DEF();
try {
  const v = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    if (typeof v.keep === 'boolean') st.keep = v.keep;
    if (st.keep && typeof v.yml === 'string' && v.yml.length <= LIM) st.yml = v.yml;
  }
} catch (e) { st = DEF(); }
function save() {
  const o = {keep: st.keep};
  if (st.keep) o.yml = st.yml;
  try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) { /* 保存できない環境では保存しない */ }
}

let last = null, cur = 0;

function showError(err) {
  const box = $('#err');
  if (!err) { box.hidden = true; box.textContent = ''; return; }
  box.hidden = false;
  box.innerHTML = '<b>読み込めませんでした</b>：' + esc(err.msg) + (err.line ? '<br><span class="small">' + esc(err.line) + '行目のあたり</span>' : '');
  if (err.line) {
    const ta = $('#yml'), lines = ta.value.split('\n');
    let pos = 0;
    for (let k = 0; k < err.line - 1 && k < lines.length; k++) pos += lines[k].length + 1;
    const end = pos + (lines[err.line - 1] || '').length;
    try { ta.focus(); ta.setSelectionRange(pos, end); } catch (e) {}
  }
}

/* 差分を行ごとに色分けして出す */
function diffHTML(d) {
  return '<pre class="diff" tabindex="0"><code>' + d.split('\n').map(l => {
    const c = l.startsWith('+++') || l.startsWith('---') ? 'fh' : l[0] === '+' ? 'add' : l[0] === '-' ? 'del' : l.startsWith('@@') ? 'hunk' : '';
    const sr = c === 'add' ? '<span class="sr">足す行：</span>' : c === 'del' ? '<span class="sr">消す行：</span>' : '';
    return '<span class="' + c + '">' + sr + esc(l) + '</span>';
  }).join('\n') + '</code></pre>';
}
/* 指摘の行の前後を、行番号つきで出す */
function excerpt(lines, line) {
  if (!line) return '';
  const from = Math.max(1, line - 2), to = Math.min(lines.length, line + 2);
  const w = String(to).length;
  let out = '';
  for (let n = from; n <= to; n++) out += '<span class="' + (n === line ? 'hit' : '') + '"><span class="ln" aria-hidden="true">' + String(n).padStart(w, ' ') + '</span>' + esc(lines[n - 1]) + '</span>\n';
  return '<pre class="src" tabindex="0" aria-label="' + line + '行目のあたり"><code>' + out + '</code></pre>';
}

function renderDetail() {
  const box = $('#detail');
  if (!last || !last.findings.length) { box.innerHTML = '<div class="dcard none"><b>目立つ指摘は見つかりませんでした</b><p>ただし、見つからないことは安全の保証ではありません。使っているアクションの中身や、リポジトリの設定（既定の権限・ブランチの保護・シークレットの範囲）はこのツールでは見ていません。</p></div>'; return; }
  const f = last.findings[cur];
  if (!f) return;
  box.innerHTML = `<div class="dcard ${f.lv}"><div class="dh"><span class="lv">${esc(R.LV_JA[f.lv])}</span><span class="small">${esc(f.line)}行目・${esc(f.where)}</span></div>` +
    `<h3>${esc(f.title)}</h3>${excerpt(last.lines, f.line)}<p>${esc(f.detail)}</p>` +
    (f.diff ? `<h4>直した例</h4>${diffHTML(f.diff)}<p class="row"><button class="btn line sm" type="button" data-copy-one>この差分をコピー</button></p>` : '') +
    (f.fix.snippet ? `<h4>書き足す例</h4><pre class="snip"><code>${esc(f.fix.snippet)}</code></pre>` : '') +
    (f.fix.note ? `<p class="small">${esc(f.fix.note)}</p>` : '') +
    (f.guide ? `<p><a href="${esc(f.guide)}">くわしい解説を読む</a></p>` : '') + '</div>';
}
function renderResult(r) {
  $('#nh').textContent = r.counts.h; $('#nm').textContent = r.counts.m; $('#nl').textContent = r.counts.l;
  $('#rMeta').textContent = 'トリガー：' + (r.triggers.length ? r.triggers.join('、') : '（なし）') + '／ジョブ：' + r.jobs.length + '個';
  $('#flist').innerHTML = r.findings.length ? r.findings.map((f, k) =>
    `<li><button type="button" class="fi ${f.lv}" data-f="${k}" aria-pressed="${k === cur}"><span class="lv">${esc(R.LV_JA[f.lv])}</span><b>${esc(f.title)}</b><span class="small">${esc(f.line)}行目・${esc(f.where)}</span></button></li>`
  ).join('') : '<li class="small">指摘はありません。</li>';
  renderDetail();
  $('#allFix').innerHTML = r.fixedDiff ? diffHTML(r.fixedDiff) : '<p class="card">自動で直せる指摘はありません。</p>';
  $('#copyDiff').disabled = $('#copyFixed').disabled = !r.fixedDiff;
}

function noResult(msg) { const box = $('#noRes'); box.hidden = !msg; box.textContent = msg || ''; }
function run() {
  noResult(null);
  st.yml = $('#yml').value; save();
  const r = R.analyze(st.yml);
  if (!r.ok) { showError(r.error); last = null; return; }
  showError(null);
  last = r; cur = 0; renderResult(r);
  if (location.hash === '#result') show(); else location.hash = 'result';
}
function ensureResult() {
  if (last) return true;
  const r = R.analyze($('#yml').value);
  if (!r.ok) return false;
  last = r; cur = 0; renderResult(r); return true;
}

/* コピー */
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

/* ファイルの読み込み */
function loadFile(file) {
  if (!file) return;
  if (file.size > LIM * 4) { showError({msg: 'ファイルが大きすぎます（ワークフローの YAML を選んでください）'}); return; }
  const fr = new FileReader();
  fr.onload = () => {
    const text = String(fr.result || '');
    if (text.length > LIM) { showError({msg: 'ファイルが長すぎるため読みません'}); return; }
    $('#yml').value = text; st.yml = text; last = null; showError(null); save();
    toast(file.name + ' を読み込みました');
  };
  fr.onerror = () => showError({msg: 'ファイルを読み込めませんでした'});
  fr.readAsText(file);
}

/* 画面の切り替え */
const VIEWS = ['top', 'check', 'result'];
const TITLE = 'ナガレミハリ｜GitHub Actions のワークフロー YAML を貼るだけで危ない書き方を点検';
function show() {
  let v = (location.hash || '#top').slice(1);
  if (!VIEWS.includes(v)) v = 'top';
  let fellBack = false;
  if (v === 'result' && !ensureResult()) { v = 'check'; fellBack = true; }
  noResult(fellBack ? ($('#yml').value.trim() ? 'まだ表示できる点検結果がありません。いま入っている YAML は読み取れないため、直してから「点検する」を押してください。' : 'まだ表示できる点検結果がありません。ワークフローの YAML を貼り付けて「点検する」を押してください。') : null);
  $$('.view').forEach(s => s.classList.toggle('on', s.id === 'v-' + v));
  $$('[data-nav]').forEach(a => { const on = a.dataset.nav === (v === 'result' ? 'check' : v); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  document.title = (v === 'top' ? '' : ({check: 'ワークフローを点検する', result: '点検結果'}[v] + '｜')) + TITLE;
  try { window.scrollTo(0, 0); } catch (e) {}
}

/* 初期化 */
$('#samples').innerHTML = SAMPLES.map((s, k) => `<button type="button" class="chip" data-sample="${k}">${esc(s.n)}</button>`).join('');
$('#yml').value = st.yml;
$('#keep').checked = st.keep;

$('#go').addEventListener('click', run);
$('#clear').addEventListener('click', () => { $('#yml').value = ''; st.yml = ''; last = null; showError(null); save(); $('#yml').focus(); });
$('#yml').addEventListener('input', () => { last = null; });
$('#yml').addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); run(); } });
$('#samples').addEventListener('click', e => {
  const b = e.target.closest('[data-sample]'); if (!b) return;
  const s = SAMPLES[+b.dataset.sample]; if (!s) return;
  $('#yml').value = s.y; st.yml = s.y; last = null; showError(null); save();
});
$('#keep').addEventListener('change', e => { st.keep = e.target.checked; save(); });
$('#file').addEventListener('change', e => { loadFile(e.target.files && e.target.files[0]); e.target.value = ''; });
$('#yml').addEventListener('dragover', e => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); $('#yml').classList.add('drop'); } });
$('#yml').addEventListener('dragleave', () => $('#yml').classList.remove('drop'));
$('#yml').addEventListener('drop', e => {
  $('#yml').classList.remove('drop');
  const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
  if (f) { e.preventDefault(); loadFile(f); }
});
$('#flist').addEventListener('click', e => {
  const b = e.target.closest('[data-f]'); if (!b) return;
  cur = +b.dataset.f;
  $$('#flist [data-f]').forEach(x => x.setAttribute('aria-pressed', String(+x.dataset.f === cur)));
  renderDetail();
  // 狭い画面では、詳しい説明が一覧の下にあるので、そこまで動かす
  if (window.matchMedia('(max-width:900px)').matches) { try { $('#detail').scrollIntoView({block: 'start'}); } catch (err) {} }
});
$('#detail').addEventListener('click', e => { if (e.target.closest('[data-copy-one]') && last && last.findings[cur]) doCopy(last.findings[cur].diff); });
$('#copyDiff').addEventListener('click', () => { if (ensureResult() && last.fixedDiff) doCopy(last.fixedDiff); });
$('#copyFixed').addEventListener('click', () => { if (ensureResult() && last.fixedDiff) doCopy(last.fixedText); });
$('#copyText').addEventListener('click', () => { if (ensureResult()) doCopy(R.toText(last)); });
document.addEventListener('click', e => { if (e.target.closest('[data-back]')) { if (history.length > 1) history.back(); else location.hash = 'top'; } });
window.addEventListener('hashchange', show);
show();
})();
