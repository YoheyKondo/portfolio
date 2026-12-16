// 新しい版のお知らせ。ゲームを開いたときと、裏に回していたゲームに戻ってきたときに version.json を見て、
// このページより新しい版が公開されていれば「新しい版があります」を出す。押すと読み込み直す。
// 影走り（../../kagebashiri/assets/update.js）・星屑飛行（../../hoshikuzu-hiko/assets/update.js）も同じ中身。
// sw.js と同じく、ゲームごとに複製して置く。
//
// Why not プッシュ通知: ゲームを閉じている間に届けるには、送る側のサーバーが要り、ランニングコストがかかる。
// Why not service worker の更新（updatefound）を合図にする: sw.js はネットワーク優先で、ゲームを直しても
//   sw.js 自体は変えないので、合図にならない。ゲームの版は人が version.json に書く。
// Why not 開いたページは常に最新とみなす: ホーム画面のアプリは裏に回ったまま何日も残り、戻っても読み直さない。
//   電波が弱いと sw.js が保存した古いページを返すこともある。そのため、ページに書いた版
//   （index.html の <meta name="app-version">）と、サーバーの version.json を比べる。
(function () {
  'use strict';

  // 更新内容の一行の長さの上限（画面からはみ出さないように切る）
  const NOTE_MAX = 60;

  // version.json の中身が running より新しい版なら { version, note } を、そうでなければ null を返す
  function newerVersion(running, data) {
    if (!Number.isInteger(running) || !data || typeof data !== 'object') return null;
    const version = data.version;
    if (!Number.isInteger(version) || version <= running) return null;
    const note = typeof data.note === 'string' ? data.note.trim().slice(0, NOTE_MAX) : '';
    return { version, note };
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { newerVersion, NOTE_MAX };
    return;
  }

  const meta = document.querySelector('meta[name="app-version"]');
  const running = meta ? Number(meta.content) : NaN;
  const box = document.getElementById('upd');
  if (!Number.isInteger(running) || !box || !window.fetch) return;
  const msg = box.querySelector('.upd-msg');
  const noteEl = box.querySelector('.upd-note');
  const go = box.querySelector('.upd-go');
  const close = box.querySelector('.upd-close');

  const MIN_GAP = 30000; // 裏と表を素早く行き来したときに、何度も問い合わせない
  const TIMEOUT = 8000;
  let lastCheck = -Infinity;
  let known = running; // 出した（または閉じた）版。同じ版のお知らせを閉じた後に出し直さない
  let reloading = false;

  async function check() {
    if (reloading || document.hidden || navigator.onLine === false) return;
    const now = Date.now();
    if (now - lastCheck < MIN_GAP) return;
    lastCheck = now;
    let data = null;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT);
    try {
      // no-store: ブラウザの HTTP キャッシュ（GitHub Pages は 10 分）に残った古い version.json を読まない
      const res = await fetch('version.json', { cache: 'no-store', signal: ctrl.signal });
      if (res.ok) data = await res.json();
    } catch (e) {
      return; // つながらない・形が違うときは何も出さない（遊ぶのに支障はない）
    } finally {
      clearTimeout(timer);
    }
    const found = newerVersion(known, data);
    if (!found) return;
    known = found.version;
    noteEl.textContent = found.note;
    noteEl.hidden = !found.note;
    box.hidden = false;
    // 読み上げの領域は、見えるようになってから文字を入れたほうが確実に読まれる
    msg.textContent = '';
    requestAnimationFrame(() => { msg.textContent = '新しい版があります'; });
  }

  async function reload() {
    if (reloading) return;
    reloading = true;
    go.disabled = true;
    go.textContent = '読み込み中…';
    // ページだけ新しくなって、ブラウザに残った古い game.js などと組み合わさらないように、先に取り直してから読み込み直す。
    // sw.js も通るので、端末の保存（電波のない所で遊ぶための物）も新しい物に置き換わる
    const urls = new Set([location.href.split('#')[0]]);
    for (const el of document.querySelectorAll('script[src], link[rel="stylesheet"]')) {
      const u = new URL(el.src || el.href, location.href);
      if (u.origin === location.origin) urls.add(u.href);
    }
    const refresh = Promise.all([...urls].map((u) => fetch(u, { cache: 'reload' }).catch(() => null)));
    await Promise.race([refresh, new Promise((resolve) => setTimeout(resolve, TIMEOUT))]);
    location.reload();
  }

  go.addEventListener('click', reload);
  close.addEventListener('click', () => { box.hidden = true; });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  addEventListener('pageshow', (e) => { if (e.persisted) check(); });
  addEventListener('online', () => check());
  // 開いた直後はゲームの読み込みを優先する
  const first = () => setTimeout(check, 1500);
  if (document.readyState === 'complete') first();
  else addEventListener('load', first);
})();
