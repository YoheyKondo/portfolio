/* タテクミ帖の「歌詞を足す」ページ。紙面の画面（app.js）と同じ localStorage の作業内容に、作品を後ろから足す。
   組版と足し方の計算は tate.js（window.Tatekumi）に任せる。入力はどこにも送らない */
(function () {
'use strict';
const T = window.Tatekumi;
const H = window.TatekumiHozon;
const $ = id => document.getElementById(id);
const KEY = 'tatekumi-cho:v1';

// 足すたびに読み直す。紙面の画面を別のタブで開いていても、その変更を消さないように
// Why not ページを開いたときに1回だけ読む: 紙面の画面で直した内容を、古い内容で上書きしてしまう
function load() {
  try {
    const raw = localStorage.getItem(KEY);
    return (raw && T.sanitize(JSON.parse(raw))) || T.emptyDoc();
  } catch (e) { return T.emptyDoc(); }
}
function store(doc) {
  try { localStorage.setItem(KEY, JSON.stringify(doc)); return true; } catch (e) { return false; }
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function render(highlight) {
  const doc = load();
  const list = $('nowList');
  list.textContent = '';
  $('nowCount').textContent = doc.items.length ? `${doc.items.length}件・${doc.pages}ページ` : '';
  $('nowEmpty').hidden = doc.items.length > 0;
  $('bKashi').disabled = !doc.items.length;
  for (const it of doc.items) {
    const li = el('li', highlight && highlight.includes(it.id) ? 'new' : '');
    li.append(el('span', 'qt', T.label(it)));
    const meta = [it.author, T.printable(it) ? `${it.page + 1}ページ目` : 'PDFに出さない'].filter(Boolean).join('・');
    li.append(el('span', 'meta', meta));
    list.append(li);
  }
}

function add(adds) {
  const before = load();
  const r = T.addItems(before, adds);
  if (!store(r.doc)) return null;
  render(r.added);
  return r;
}

$('fSong').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = $('sText').value;
  if (!text.trim()) { $('sText').focus(); return; }
  const title = $('sName').value.trim();
  const r = add([{ title, author: $('sAuthor').value.trim(), text }]);
  if (!r) { $('songStatus').textContent = 'このブラウザに保存できませんでした（非公開モードや容量不足のときに起きます）。'; return; }
  if (!r.added.length) { $('songStatus').textContent = `作品は ${T.LIMITS.items} 件までなので、これ以上は足せません。`; return; }
  const it = r.doc.items.find(i => i.id === r.added[0]);
  $('songStatus').textContent = `「${T.label(it)}」を${it.page + 1}ページ目に足しました。`;
  $('sName').value = '';
  $('sAuthor').value = '';
  $('sText').value = '';
  $('sName').focus();
});

$('fileAdd').addEventListener('change', async () => {
  const f = $('fileAdd').files && $('fileAdd').files[0];
  $('fileAdd').value = '';
  if (!f) return;
  if (f.size > 2 * 1024 * 1024) { $('fileStatus').textContent = 'ファイルが大きすぎます（2MB まで）。'; return; }
  try {
    const adds = T.parseAddition(JSON.parse(await f.text()));
    if (!adds) throw new Error('形が違う');
    if (!adds.length) { $('fileStatus').textContent = `「${f.name}」に足せる作品がありませんでした（歌詞の text が空です）。`; return; }
    const r = add(adds);
    if (!r) { $('fileStatus').textContent = 'このブラウザに保存できませんでした。'; return; }
    const rest = adds.length - r.added.length;
    $('fileStatus').textContent = `「${f.name}」から ${r.added.length}件を足しました（全部で${r.doc.items.length}件・${r.doc.pages}ページ）。` + (rest ? `作品は ${T.LIMITS.items} 件までなので、残りの ${rest}件は足していません。` : '');
  } catch (e) {
    $('fileStatus').textContent = 'このファイルは読み込めませんでした。タテクミ帖で保存したファイルか、下の「ファイルの書き方」に合わせたファイルを選んでください。';
  }
});

$('bKashi').addEventListener('click', () => {
  const doc = load();
  const data = T.exportAddition(doc);
  const name = T.fileName(doc.title.text).replace(/\.pdf$/, '') + '-歌詞.json';
  H.download('json', new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), name);
  const where = H.isIOS(navigator) ? '「ファイル」アプリの「ダウンロード」' : 'ダウンロードした場所';
  $('fileStatus').textContent = `「${name}」という名前で、この端末に保存しました（${data.items.length}件。${where}に入っています）。` +
    (H.isInAppBrowser(navigator) ? 'LINEなどのアプリの中で開いていると保存できないことがあります。そのときはSafariで開き直してください。' : '');
});

window.addEventListener('storage', (e) => { if (e.key === KEY) render(); });
render();
})();
