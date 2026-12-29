// カガリウチの service worker。カガリタビ（../kagari-tabi/sw.js）と同じ作りで、違うのは VERSION と PRECACHE だけ。ゲームのファイルを端末に保存し、ホーム画面から開いたときや電波のない所でも遊べるようにする。
//
// 取り方は「ネットワーク優先」: つながるときは毎回サーバーから取り、保存も新しい物に置き換える。
// つながらないとき、または NETWORK_TIMEOUT を過ぎても返事がないときだけ、保存した物を返す。
// Why not キャッシュ優先: 速いが、ゲームを直したときに VERSION を上げ忘れると古い画面が残り続ける。
//   ネットワーク優先なら、上げ忘れても次に開いたときに新しいファイルに入れ替わる。
// Why not 共通のファイルを importScripts で読む: service worker はフォルダごとに置く必要があり（scope をそのフォルダに限るため）、
//   読み込む側のファイルの更新が反映される時期がブラウザによって違う。ゲームごとに複製するほうが確実。
'use strict';

// 保存の作りを変えて、古い保存をまとめて捨てたいときに上げる（ファイルの更新だけなら上げなくてよい）
const VERSION = 5;
const SCOPE = new URL(self.registration.scope).pathname; // 例: /portfolio/kagebashiri/
const PREFIX = 'pwa:' + SCOPE + 'v'; // キャッシュは同じドメインのほかのアプリと共有なので、フォルダ名で分ける
const CACHE = PREFIX + VERSION;
const NETWORK_TIMEOUT = 4000;

// 最初に保存するファイル。フォントの分割ファイルは数が多いので、ページが実際に読んだ物だけを
// ページからのメッセージ（cache-urls）で保存する
const PRECACHE = [
  './',
  'index.html',
  'about.html',
  'manifest.json',
  'assets/style.css',
  'assets/gate.js',
  '../ugoki/ugoki.js',
  'assets/kana.js',
  'assets/words.js',
  'assets/rules.js',
  'assets/hero.js',
  'assets/batch.js',
  'assets/stance.js',
  'assets/shooter.js',
  'assets/input.js',
  'assets/action.js',
  'assets/rig/momiji/atlas.webp',
  'assets/rig/momiji/drive.webp',
  'assets/rig/momiji/extend.webp',
  'assets/rig/momiji/align.webp',
  'assets/rig/momiji/brace.webp',
  'assets/rig/momiji/cover.webp',
  'assets/rig/momiji/draw.webp',
  'assets/rig/momiji/lean.webp',
  'assets/rig/momiji/lift.webp',
  'assets/rig/momiji/plant.webp',
  'assets/rig/momiji/ready.webp',
  'assets/rig/momiji/reload.webp',
  'assets/rig/momiji/rig.json',
  'assets/rig/momiji/stride.webp',
  'assets/rig/momiji/sweep.webp',
  'assets/rig/momiji/turn.webp',
  'assets/chars/ginba_rino-face.webp',
  'assets/chars/ginba_rino-hit.webp',
  'assets/chars/ginba_rino-lose.webp',
  'assets/chars/ginba_rino-stand.webp',
  'assets/chars/ginba_rino-win.webp',
  'assets/rig/ginba_rino/align.webp',
  'assets/rig/ginba_rino/atlas.webp',
  'assets/rig/ginba_rino/brace.webp',
  'assets/rig/ginba_rino/cover.webp',
  'assets/rig/ginba_rino/draw.webp',
  'assets/rig/ginba_rino/drive.webp',
  'assets/rig/ginba_rino/extend.webp',
  'assets/rig/ginba_rino/lean.webp',
  'assets/rig/ginba_rino/lift.webp',
  'assets/rig/ginba_rino/plant.webp',
  'assets/rig/ginba_rino/ready.webp',
  'assets/rig/ginba_rino/reload.webp',
  'assets/rig/ginba_rino/rig.json',
  'assets/rig/ginba_rino/stride.webp',
  'assets/rig/ginba_rino/sweep.webp',
  'assets/rig/ginba_rino/turn.webp',
  'assets/rig/rin/atlas.webp',
  'assets/rig/rin/drive.webp',
  'assets/rig/rin/extend.webp',
  'assets/rig/rin/align.webp',
  'assets/rig/rin/brace.webp',
  'assets/rig/rin/cover.webp',
  'assets/rig/rin/draw.webp',
  'assets/rig/rin/lean.webp',
  'assets/rig/rin/lift.webp',
  'assets/rig/rin/plant.webp',
  'assets/rig/rin/ready.webp',
  'assets/rig/rin/reload.webp',
  'assets/rig/rin/rig.json',
  'assets/rig/rin/stride.webp',
  'assets/rig/rin/sweep.webp',
  'assets/rig/rin/turn.webp',
  'assets/rig/kohaku/atlas.webp',
  'assets/rig/kohaku/drive.webp',
  'assets/rig/kohaku/extend.webp',
  'assets/rig/kohaku/align.webp',
  'assets/rig/kohaku/brace.webp',
  'assets/rig/kohaku/cover.webp',
  'assets/rig/kohaku/draw.webp',
  'assets/rig/kohaku/lean.webp',
  'assets/rig/kohaku/lift.webp',
  'assets/rig/kohaku/plant.webp',
  'assets/rig/kohaku/ready.webp',
  'assets/rig/kohaku/reload.webp',
  'assets/rig/kohaku/rig.json',
  'assets/rig/kohaku/stride.webp',
  'assets/rig/kohaku/sweep.webp',
  'assets/rig/kohaku/turn.webp',
  'assets/chars/kohaku-win.webp',
  'assets/chars/kohaku-lose.webp',
  'assets/chars/kohaku-hit.webp',
  'assets/chars/kohaku-face.webp',
  'assets/chars/kohaku-stand.webp',
  'assets/art.js',
  'assets/field/mist.webp',
  'assets/field/foes.webp',
  'assets/field/wall.webp',
  'assets/audio.js',
  'assets/meter.js',
  'assets/settings.js',
  'assets/game.js',
  'assets/update.js',
  'assets/chars/face.webp',
  'assets/chars/momiji-win.webp',
  'assets/chars/momiji-lose.webp',
  'assets/chars/momiji-hit.webp',
  'assets/chars/rin-win.webp',
  'assets/chars/rin-lose.webp',
  'assets/chars/rin-hit.webp',
  'assets/chars/rin-face.webp',
  'assets/chars/stand.webp',
  'assets/chars/rin-stand.webp',
  'icons/icon-192.png',
];

const abs = (path) => new URL(path, self.registration.scope).href;

// 保存してよい応答か。リダイレクトを経た応答を保存すると、画面の移動に使ったときにブラウザが拒むので除く
const storable = (res) => res && res.ok && !res.redirected && res.type === 'basic';

async function store(cache, url) {
  try {
    const res = await fetch(new Request(url, { cache: 'no-cache' }));
    if (storable(res)) await cache.put(url, res);
  } catch (e) { /* 取れなかったファイルは、次に開いたときに保存される */ }
}

self.addEventListener('install', (event) => {
  // addAll は 1 つでも取れないと全部やめてしまうので、1 つずつ保存する
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => Promise.all(PRECACHE.map((path) => store(cache, abs(path)))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  // VERSION を上げたときの古い保存を消す。ほかのアプリの保存は名前が違うので消さない
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function saved(req) {
  const cache = await caches.open(CACHE);
  // ?debug などを付けて開いたときも、保存したページを返す
  const hit = await cache.match(req, { ignoreSearch: req.mode === 'navigate' });
  if (hit || req.mode !== 'navigate') return hit;
  return cache.match(abs('./'));
}

async function respond(req, network) {
  const timer = new Promise((resolve) => setTimeout(resolve, NETWORK_TIMEOUT, null));
  const first = await Promise.race([network.catch(() => null), timer]);
  if (first) return first;
  const hit = await saved(req);
  if (hit) return hit;
  // 保存がなければ、遅くてもネットワークの返事を待つ（失敗すればそのままエラーになる）
  return network;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  if (new URL(req.url).origin !== self.location.origin) return;

  const network = fetch(req);
  // respondWith が返し終わった後も保存を続けられるように、waitUntil は同期で登録する。
  // clone はページが本文を読み始める前に取る必要がある。この then は respond より先に登録しているので先に走る
  event.waitUntil(
    network
      .then((res) => {
        if (!storable(res)) return null;
        const copy = res.clone();
        return caches.open(CACHE).then((cache) => cache.put(req, copy));
      })
      .catch(() => {})
  );
  event.respondWith(respond(req, network));
});

// 初めて開いたときは service worker が動く前に読み込みが終わるので、ページが読んだファイル
// （フォントの分割ファイルなど）の一覧を受け取って、まだ保存していない物を保存する
self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || data.type !== 'cache-urls' || !Array.isArray(data.urls)) return;
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const urls = data.urls.slice(0, 300).filter((u) => {
      try {
        return new URL(u).origin === self.location.origin;
      } catch (e) {
        return false;
      }
    });
    await Promise.all(urls.map(async (u) => {
      if (!(await cache.match(u))) await store(cache, u);
    }));
  })());
});
