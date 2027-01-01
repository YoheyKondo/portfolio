/* 「？」のヒント（2027-01-02 本人「各ボタンとかの近くに、簡単な説明を？アイコのツールチップ形式で」）
   押すと短い説明を出し、もう一度押すか、ほかの場所を押すか、Esc キーで消す。一度に出すのは1つだけ。
   Why not 指やマウスを乗せたときに出す（title 属性や :hover）: iPad・スマホには「乗せる」がなく、出せないため */
(function () {
'use strict';
function closeAll(except) {
  document.querySelectorAll('.tip[aria-expanded="true"]').forEach((b) => {
    if (b === except) return;
    b.setAttribute('aria-expanded', 'false');
    const box = document.getElementById(b.getAttribute('aria-controls'));
    if (box) box.hidden = true;
  });
}
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('.tip');
  if (b) {
    const box = document.getElementById(b.getAttribute('aria-controls'));
    if (!box) return;
    const open = b.getAttribute('aria-expanded') !== 'true';
    closeAll(b);
    b.setAttribute('aria-expanded', String(open));
    box.hidden = !open;
    return;
  }
  if (!(e.target.closest && e.target.closest('.tip-box'))) closeAll(null);
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAll(null); });
})();

/* タテクミ帖：使い方ガイドを、ページを移らずに上に重ねる窓で開く（2027-01-02 本人「上に重ねる窓で開く」）
   guide.html へのリンクを押すと、guide.html を読み込んで本文（article）だけを窓に入れる。閉じると元の作業の場所に戻る。
   スマホでは全画面で開き、端末の戻るボタンでも閉じられる。
   Why not ガイドの文を index.html にも書く: guide.html と二重になり、直したときに片方だけ古くなる。
   guide.html はリンクで直接開けるように残し、読み込めないとき（古いブラウザ・電波が切れたとき）はこれまでどおりページを移る */
(function () {
'use strict';
if (typeof HTMLDialogElement !== 'function' || typeof fetch !== 'function' || typeof DOMParser !== 'function') return;

const GUIDE = 'guide.html';
let dlg = null;
let body = null;
let loaded = null;   // 読み込み中・読み込み済みの本文（Promise）
let pushed = false;  // 戻るボタンで閉じられるよう、履歴を1つ積んだか
let lastFocus = null;

function build() {
  dlg = document.createElement('dialog');
  dlg.className = 'guide-dlg';
  dlg.setAttribute('aria-labelledby', 'guideDlgTitle');
  const head = document.createElement('div');
  head.className = 'guide-dlg-head';
  const title = document.createElement('p');
  title.id = 'guideDlgTitle';
  title.className = 'guide-dlg-title';
  title.textContent = '使い方ガイド';
  const page = document.createElement('a');
  page.href = GUIDE;
  page.target = '_blank';
  page.rel = 'noopener';
  page.className = 'guide-dlg-page';
  page.textContent = '別のページで開く';
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'btn';
  close.textContent = '閉じる';
  close.addEventListener('click', () => hide(false));
  head.append(title, page, close);
  body = document.createElement('div');
  body.className = 'guide-dlg-body';
  dlg.append(head, body);
  document.body.append(dlg);
  // Esc キー
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); hide(false); });
  // 窓の外の暗いところを押したとき
  dlg.addEventListener('click', (e) => { if (e.target === dlg) hide(false); });
  // 目次など、ガイドの中の「#g1」へのリンクは窓の中で動かす
  body.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[href^="#"]');
    if (!a) return;
    e.preventDefault();
    scrollToId(a.getAttribute('href').slice(1));
  });
}

function load() {
  if (!loaded) {
    loaded = fetch(GUIDE, { credentials: 'same-origin' })
      .then((res) => { if (!res.ok) throw new Error(String(res.status)); return res.text(); })
      .then((html) => {
        const src = new DOMParser().parseFromString(html, 'text/html');
        const art = src.querySelector('article.guide');
        if (!art) throw new Error('ガイドの本文がない');
        // 窓の見出しと「紙面をつくる」ボタンは、窓では要らない（閉じれば紙面に戻る）
        const h1 = art.querySelector('h1');
        if (h1) h1.remove();
        const cta = art.querySelector('.cta');
        if (cta) cta.remove();
        return document.importNode(art, true);
      });
    loaded.catch(() => { loaded = null; }); // 次に押したときにもう一度読む
  }
  return loaded;
}

function scrollToId(id) {
  const t = id && Array.from(body.querySelectorAll('[id]')).find((n) => n.id === id);
  if (t) t.scrollIntoView({ block: 'start' });
  else body.scrollTop = 0;
}

async function show(hash) {
  if (!dlg) build();
  if (!dlg.open) {
    dlg.showModal();
    document.body.classList.add('guide-open');
    history.pushState({ tatekumiGuide: true }, '');
    pushed = true;
  }
  if (!body.firstChild) {
    body.textContent = '読み込んでいます…';
    try {
      const art = await load();
      body.textContent = '';
      body.append(art);
    } catch (e) {
      body.textContent = '';
      hide(false);
      location.href = GUIDE + (hash || '');
      return;
    }
  }
  scrollToId(hash ? hash.slice(1) : '');
}

function hide(fromHistory) {
  if (!dlg || !dlg.open) return;
  dlg.close();
  document.body.classList.remove('guide-open');
  if (pushed && !fromHistory) history.back();
  pushed = false;
  if (lastFocus && document.contains(lastFocus)) lastFocus.focus();
}

window.addEventListener('popstate', () => { if (dlg && dlg.open) { pushed = false; hide(true); } });

document.addEventListener('click', (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target.closest && e.target.closest('a[href]');
  if (!a || (a.target && a.target !== '_self')) return;
  const url = new URL(a.href, location.href);
  if (url.origin !== location.origin || !url.pathname.endsWith('/' + GUIDE)) return;
  e.preventDefault();
  lastFocus = a;
  show(url.hash);
});
})();
