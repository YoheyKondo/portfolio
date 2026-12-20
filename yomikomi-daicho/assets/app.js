(() => {
'use strict';
/* 画面の操作。HTML の読み取りと CSP の組み立ては yomikomi.js（window.Yomikomi）。
   貼られた HTML は保存しない。設定と外部送信のメモだけを、この端末の localStorage に保存する */
const Y = window.Yomikomi;
const $ = s => document.querySelector(s);
const KEY = 'yomikomi-daicho:v1';
const TABS = ['nginx', 'apache', 'cloudflare', 'cloudfront', 'meta'];
const ALGS = ['sha256', 'sha384', 'sha512'];
const DEFAULTS = { pageUrl: '', reportUrl: '', mode: 'report', allowStyleAttr: false, tab: 'nginx', alg: 'sha384', sriBase: '', notes: {} };

function sanitize(v) {
  const o = Object.assign({}, DEFAULTS, { notes: {} });
  if (!v || typeof v !== 'object') return o;
  if (typeof v.pageUrl === 'string') o.pageUrl = v.pageUrl.slice(0, 2000);
  if (typeof v.reportUrl === 'string') o.reportUrl = v.reportUrl.slice(0, 2000);
  if (typeof v.sriBase === 'string') o.sriBase = v.sriBase.slice(0, 2000);
  if (v.mode === 'report' || v.mode === 'enforce') o.mode = v.mode;
  if (typeof v.allowStyleAttr === 'boolean') o.allowStyleAttr = v.allowStyleAttr;
  if (TABS.includes(v.tab)) o.tab = v.tab;
  if (ALGS.includes(v.alg)) o.alg = v.alg;
  o.notes = Y.sanitizeNotes(v.notes);
  return o;
}
function load() {
  let v = null;
  try { v = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { v = null; }
  return sanitize(v);
}
let st = load();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} };

let ex = Y.extract('', {});
let rows = [];
let hashes = { script: [], style: [] };
let hashSeq = 0;

const el = (tag, props, kids) => {
  const n = document.createElement(tag);
  if (props) Object.keys(props).forEach(k => {
    if (k === 'text') n.textContent = props[k];
    else if (k === 'cls') n.className = props[k];
    else n.setAttribute(k, props[k]);
  });
  (kids || []).forEach(c => n.append(c));
  return n;
};

/* 見本の HTML。読み込み先は例示用に予約されたドメイン（example.com など）にしている */
function sampleHtml() {
  const cdn = 'https:' + '//cdn.example.com';
  const fonts = 'https:' + '//fonts.example.net';
  const video = 'https:' + '//video.example.org';
  const old = 'http:' + '//img.example.org';
  return [
    '<!DOCTYPE html>',
    '<html lang="ja">',
    '<head>',
    '<meta charset="utf-8">',
    '<title>見本のページ</title>',
    '<link rel="preconnect" href="' + fonts + '">',
    '<link rel="stylesheet" href="' + fonts + '/css/noto.css">',
    '<link rel="stylesheet" href="assets/site.css">',
    '<link rel="icon" href="/favicon.ico">',
    '<style>',
    '  .hero { background: url("img/hero.jpg") center / cover; }',
    '</style>',
    '<script src="' + cdn + '/lib/1.2.3/lib.min.js"></script>',
    '<script>',
    '  window.dataLayer = window.dataLayer || [];',
    '</script>',
    '</head>',
    '<body>',
    '<header class="hero"><img src="img/logo.svg" alt="ロゴ"></header>',
    '<main>',
    '  <img src="' + cdn + '/photos/a.webp" srcset="' + cdn + '/photos/a.webp 1x, ' + cdn + '/photos/a@2x.webp 2x" alt="写真">',
    '  <img src="' + old + '/banner.png" alt="古いバナー">',
    '  <iframe src="' + video + '/embed/abc" title="動画"></iframe>',
    '  <button type="button" onclick="openMenu()">メニュー</button>',
    '  <p style="color:#c00">お知らせ</p>',
    '</main>',
    '<script src="assets/app.js" defer></script>',
    '</body>',
    '</html>'
  ].join('\n');
}

/* ---------- 台帳 ---------- */
function analyze() {
  ex = Y.extract($('#html').value, { pageUrl: st.pageUrl });
  rows = Y.ledger(ex);
  renderLedger();
  renderGaibu();
  computeHashes();
}

function kindText(kinds) {
  return kinds.map(k => (Y.KIND_LABEL[k] || k) + '（' + k + '）').join('、');
}

function renderLedger() {
  const ext = rows.filter(r => r.type === 'external');
  const inl = ex.inline.scripts.length + ex.inline.styles.length + ex.inline.handlers.length + ex.inline.styleAttrs.length;
  $('#kHosts').textContent = String(ext.length);
  $('#kRefs').textContent = String(ex.items.length);
  $('#kInline').textContent = String(inl);
  const hasHtml = $('#html').value.trim().length > 0;
  $('#kMeta').textContent = !hasHtml ? 'HTML を貼ると、ここに台帳が出ます。'
    : ex.items.length ? (ex.base ? 'ページのオリジン ' + ex.base + ' と同じものは \'self\' にまとめています。' : 'ページの URL がないので、相対パスだけを \'self\' にまとめています。')
      : '読み込み先が見つかりませんでした。';
  $('#rows').replaceChildren(...rows.map(r => {
    const name = el('th', { scope: 'row' }, [el('span', { cls: 'host' + (r.type === 'self' ? ' is-self' : ''), text: r.key })]);
    if (r.insecure) name.append(el('span', { cls: 'badge warn', text: 'http' }));
    if (r.examples.length) {
      const d = el('details', { cls: 'ex' }, [el('summary', { text: '例' }), el('ul', null, r.examples.map(x => el('li', { text: x })))]);
      name.append(d);
    }
    return el('tr', { cls: r.type === 'external' ? 'is-ext' : '' }, [name, el('td', { text: kindText(r.kinds) }), el('td', { cls: 'num', text: String(r.count) })]);
  }));
  renderWarns();
}

function renderWarns() {
  const w = [];
  const i = ex.inline;
  const pageHttps = !ex.base || ex.base.startsWith('https:');
  const insecure = rows.filter(r => r.insecure);
  if (insecure.length && pageHttps) w.push(['warn', 'http で読み込んでいるホストがあります（' + insecure.map(r => r.key).join('、') + '）。https のページでは、ブラウザが止めたり https に書き換えたりします。https で配信されているか確かめてください。']);
  if (i.handlers.length) w.push(['warn', 'onclick などのイベント属性が ' + i.handlers.length + ' か所あります。CSP の下では動かなくなるため、addEventListener で登録する形に移すのがおすすめです（書き出す設定では許していません）。']);
  if (i.styleAttrs.length) w.push([st.allowStyleAttr ? 'info' : 'warn', 'style 属性が ' + i.styleAttrs.length + ' か所あります。' + (st.allowStyleAttr ? 'style-src-attr \'unsafe-inline\' で許しています。' : '許さないと見た目が崩れることがあります。CSS のクラスに移すか、「style 属性を許す」を選んでください。')]);
  if (i.scripts.length) w.push(['info', 'インラインの <script> が ' + i.scripts.length + ' つあります。中身の sha256 の hash を script-src に足しています。中身を変えたら作り直してください。']);
  if (i.styles.length) w.push(['info', 'インラインの <style> が ' + i.styles.length + ' つあります。中身の sha256 の hash を style-src に足しています。']);
  if (i.jsUrls) w.push(['warn', 'href="javascript:..." のリンクが ' + i.jsUrls + ' か所あります。CSP の下では動かなくなります。']);
  if (rows.some(r => r.key === 'data:' && r.kinds.includes('script-src'))) w.push(['warn', 'data: の URL からスクリプトを読んでいます。script-src に data: を許すと、攻撃に使われやすくなります。']);
  if (ex.notes.preconnect.length) w.push(['info', 'preconnect・dns-prefetch の宛先（' + ex.notes.preconnect.length + ' 件）は、読み込みではないので台帳に入れていません。']);
  if (ex.warnings.length) w.push(['warn', 'URL として読めない値がありました：' + ex.warnings.slice(0, 3).map(x => x.text).join('、')]);
  $('#warns').replaceChildren(...w.map(([t, s]) => el('li', { cls: 'w-' + t, text: s })));
}

/* インラインの script・style の hash は非同期で計算する。貼り直しが続いたら古い結果は捨てる */
function computeHashes() {
  const seq = ++hashSeq;
  const list = (arr) => Promise.all(arr.map(t => Y.cspHash(t))).then(xs => xs.filter((x, k) => xs.indexOf(x) === k));
  Promise.all([list(ex.inline.scripts), list(ex.inline.styles)]).then(([s, c]) => {
    if (seq !== hashSeq) return;
    hashes = { script: s, style: c };
    renderCsp();
  }).catch(() => {
    if (seq !== hashSeq) return;
    hashes = { script: [], style: [] };
    renderCsp();
  });
}

/* ---------- CSP ---------- */
const WHERE = {
  nginx: 'server（または location）ブロックに書きます。add_header は、下のブロックに1つでも add_header があると上のブロックの add_header を引き継がないので、location ごとに足りているか確かめてください。',
  apache: 'VirtualHost・Directory などの中か .htaccess に書きます。mod_headers を有効にしてください。',
  cloudflare: '公開するフォルダのいちばん上に、拡張子のない _headers というファイルを置いて書きます。Pages Functions が返す応答には効きません。',
  cloudfront: 'レスポンスヘッダーポリシーの設定（ResponseHeadersPolicyConfig）の JSON です。Report-Only はセキュリティヘッダーの項目にないため、カスタムヘッダーとして足しています。',
  meta: '<head> の中、読み込みを書いた要素より前に置きます。meta タグでは Report-Only を使えないため、これは強制の設定です。'
};

function renderCsp() {
  const forMeta = st.tab === 'meta';
  const dirs = Y.buildPolicy(ex, { hashes, allowStyleAttr: st.allowStyleAttr, reportUrl: st.reportUrl, forMeta });
  const policy = Y.policyString(dirs);
  const rep = Y.cleanReportUrl(st.reportUrl);
  const repUrl = rep || '';
  let text = '';
  if (st.tab === 'nginx') text = Y.toNginx(policy, st.mode, repUrl);
  else if (st.tab === 'apache') text = Y.toApache(policy, st.mode, repUrl);
  else if (st.tab === 'cloudflare') text = Y.toCloudflare(policy, st.mode, repUrl);
  else if (st.tab === 'cloudfront') text = Y.toCloudFront(policy, st.mode, repUrl);
  else text = Y.toMeta(policy);
  $('#cfg').textContent = text;
  $('#where').textContent = WHERE[st.tab];
  TABS.forEach(t => $('#tab-' + t).setAttribute('aria-pressed', String(t === st.tab)));

  const notes = [];
  notes.push('ヘッダーの値は ' + policy.length.toLocaleString('ja-JP') + ' 文字です。');
  if (forMeta) notes.push(['warn', 'meta タグは記録だけの Report-Only にできず、置いたその時から読み込みを止めます。frame-ancestors・report-uri も meta では使えないため省いています。まずヘッダーの Report-Only で確かめてください。']);
  else if (st.mode === 'enforce') notes.push(['warn', '強制の設定です。Report-Only で違反が出ないことを確かめてから使ってください。']);
  else notes.push('Report-Only は違反を記録するだけで、読み込みは止めません。');
  if (!forMeta && !rep) notes.push('報告の送り先がないと、報告は送られません。違反はブラウザの開発者ツールのコンソールで確かめてください。');
  if (st.tab === 'cloudflare' && ('  ' + Y.headerName(st.mode) + ': ' + policy).length > 2000) notes.push(['warn', 'Cloudflare Pages の _headers は1行 2,000 文字までです。指令を減らしてください。']);
  if (st.tab === 'cloudfront' && st.mode === 'enforce' && policy.length > 1783) notes.push(['warn', 'CloudFront のセキュリティヘッダーの Content-Security-Policy は 1,783 文字までです。']);
  notes.push('connect-src は \'self\' だけにしています。fetch や WebSocket で外部と通信するなら、報告を見て足してください。');
  $('#cfgNotes').replaceChildren(...notes.map(n => Array.isArray(n) ? el('li', { cls: 'w-' + n[0], text: n[1] }) : el('li', { text: n })));

  $('#dirs').replaceChildren(...dirs.flatMap(([k, v]) => [el('dt', { text: k }), el('dd', { text: v.join(' ') })]));
}

/* ---------- SRI ---------- */
function sriUrl(base, name) {
  const b = String(base || '').trim();
  if (!b) return name;
  return b.endsWith('/') ? b + name : b + '/' + name;
}

function handleFiles(files) {
  const out = $('#sriOut');
  out.replaceChildren();
  [...files].slice(0, 20).forEach(f => {
    const li = el('li', null, [el('b', { cls: 'fname', text: f.name }), el('span', { cls: 'sub', text: ' 計算中…' })]);
    out.append(li);
    if (f.size > 50 * 1024 * 1024) { li.lastChild.textContent = ' 50MB を超えるファイルは扱いません。'; return; }
    f.arrayBuffer().then(buf => Y.sri(new Uint8Array(buf), st.alg)).then(integrity => {
      const kind = /\.css$/i.test(f.name) ? 'style' : 'script';
      const tag = Y.sriTag(kind, sriUrl(st.sriBase, f.name), integrity);
      li.replaceChildren(
        el('b', { cls: 'fname', text: f.name }),
        el('span', { cls: 'sub', text: '（' + f.size.toLocaleString('ja-JP') + ' バイト）' }),
        el('code', { cls: 'hash', text: integrity }),
        el('pre', { cls: 'code small', text: tag }),
        copyButton('タグをコピー', () => tag)
      );
    }).catch(() => { li.lastChild.textContent = ' 読めませんでした。'; });
  });
}

/* ---------- 外部送信 ---------- */
const G_FIELDS = [['company', '事業者名'], ['info', '送信される情報'], ['purpose', '利用目的'], ['optout', 'オプトアウトの方法']];

function renderGaibu() {
  const ext = rows.filter(r => r.type === 'external');
  $('#gEmpty').hidden = ext.length > 0;
  $('#gWrap').hidden = ext.length === 0;
  $('#csvBtn').disabled = ext.length === 0;
  $('#gRows').replaceChildren(...ext.map((r, idx) => {
    const n = st.notes[r.key] || {};
    const cells = G_FIELDS.map(([f, label]) => {
      const id = 'g' + idx + '-' + f;
      const inp = el('input', { type: 'text', id, maxlength: '500', autocomplete: 'off' });
      inp.value = n[f] || '';
      inp.addEventListener('input', () => {
        st.notes[r.key] = Object.assign({}, st.notes[r.key], { [f]: inp.value });
        save();
      });
      return el('td', null, [el('label', { cls: 'sr', for: id, text: r.key + ' の' + label }), inp]);
    });
    return el('tr', null, [el('th', { scope: 'row' }, [el('span', { cls: 'host', text: r.key }), el('span', { cls: 'sub block', text: kindText(r.kinds) })]), ...cells]);
  }));
}

function downloadCsv() {
  const csv = '\ufeff' + Y.toCsv(rows, st.notes);
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = el('a', { href: url, download: 'gaibu-soshin-shitagaki.csv' });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ---------- コピー ---------- */
function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
  return new Promise((ok, ng) => {
    const t = el('textarea', { readonly: '', 'aria-hidden': 'true', cls: 'sr' });
    t.value = text;
    document.body.append(t);
    t.select();
    const done = document.execCommand && document.execCommand('copy');
    t.remove();
    if (done) { ok(); } else { ng(new Error('copy')); }
  });
}
function copyButton(label, get) {
  const msg = el('span', { cls: 'sub', 'aria-live': 'polite' });
  const b = el('button', { type: 'button', cls: 'sec small', text: label });
  b.addEventListener('click', () => copyText(get()).then(() => { msg.textContent = ' コピーしました'; }, () => { msg.textContent = ' コピーできませんでした。選んでコピーしてください'; }));
  return el('div', { cls: 'row' }, [b, msg]);
}

/* ---------- 入力 ---------- */
function writeForm() {
  $('#pageUrl').value = st.pageUrl;
  $('#reportUrl').value = st.reportUrl;
  $('#modeReport').checked = st.mode === 'report';
  $('#modeEnforce').checked = st.mode === 'enforce';
  $('#allowStyleAttr').checked = st.allowStyleAttr;
  $('#sriAlg').value = st.alg;
  $('#sriBase').value = st.sriBase;
}

function checkReport() {
  const v = $('#reportUrl').value.trim();
  const bad = v && Y.cleanReportUrl(v) === null;
  $('#reportUrl').setAttribute('aria-invalid', String(!!bad));
  $('#reportMsg').textContent = bad
    ? 'https で始まる URL を入れてください（引用符・空白・セミコロンは使えません）。この値は書き出しに入れていません。'
    : '報告を受け取る URL を持っていれば入れてください。report-uri と report-to（Reporting-Endpoints ヘッダー）の両方を書き出します。';
}

let timer = 0;
$('#html').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(analyze, 200); });
$('#pageUrl').addEventListener('input', () => { st.pageUrl = $('#pageUrl').value; save(); clearTimeout(timer); timer = setTimeout(analyze, 200); });
$('#reportUrl').addEventListener('input', () => { st.reportUrl = $('#reportUrl').value; save(); checkReport(); renderCsp(); });
document.querySelectorAll('input[name=mode]').forEach(r => r.addEventListener('change', () => { st.mode = r.value; save(); renderCsp(); }));
$('#allowStyleAttr').addEventListener('change', () => { st.allowStyleAttr = $('#allowStyleAttr').checked; save(); renderWarns(); renderCsp(); });
TABS.forEach(t => $('#tab-' + t).addEventListener('click', () => { st.tab = t; save(); renderCsp(); }));
$('#copyCfg').addEventListener('click', () => {
  copyText($('#cfg').textContent).then(() => { $('#copyMsg').textContent = 'コピーしました'; }, () => { $('#copyMsg').textContent = 'コピーできませんでした。選んでコピーしてください'; });
});
$('#sample').addEventListener('click', () => {
  $('#html').value = sampleHtml();
  if (!st.pageUrl) { st.pageUrl = 'https://www.example.com/'; $('#pageUrl').value = st.pageUrl; save(); }
  analyze();
});
$('#clear').addEventListener('click', () => { $('#html').value = ''; analyze(); $('#html').focus(); });
$('#sriFile').addEventListener('change', () => handleFiles($('#sriFile').files));
$('#sriAlg').addEventListener('change', () => { st.alg = $('#sriAlg').value; save(); handleFiles($('#sriFile').files); });
$('#sriBase').addEventListener('input', () => { st.sriBase = $('#sriBase').value; save(); });
$('#sriBase').addEventListener('change', () => handleFiles($('#sriFile').files));
$('#csvBtn').addEventListener('click', downloadCsv);
$('#gReset').addEventListener('click', () => { st.notes = {}; save(); renderGaibu(); });

document.documentElement.classList.add('js');
writeForm();
checkReport();
analyze();
})();
