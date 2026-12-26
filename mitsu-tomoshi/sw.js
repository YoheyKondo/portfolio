// ミツトモシの service worker。ゲームのファイルを端末に保存し、ホーム画面から開いたときや電波のない所でも遊べるようにする。
// 影走り（../kagebashiri/sw.js）・星屑飛行と同じ作りで、違うのは PRECACHE だけ。
//
// 取り方は「ネットワーク優先」: つながるときは毎回サーバーから取り、保存も新しい物に置き換える。
// つながらないとき、または NETWORK_TIMEOUT を過ぎても返事がないときだけ、保存した物を返す。
// Why not キャッシュ優先: 速いが、ゲームを直したときに VERSION を上げ忘れると古い画面が残り続ける。
//   ネットワーク優先なら、上げ忘れても次に開いたときに新しいファイルに入れ替わる。
// Why not 共通のファイルを importScripts で読む: service worker はフォルダごとに置く必要があり（scope をそのフォルダに限るため）、
//   読み込む側のファイルの更新が反映される時期がブラウザによって違う。ゲームは数本なので複製のほうが確実。
'use strict';

// 保存の作りを変えて、古い保存をまとめて捨てたいときに上げる（ファイルの更新だけなら上げなくてよい）
const VERSION = 1;
const SCOPE = new URL(self.registration.scope).pathname; // 例: /portfolio/kagebashiri/
const PREFIX = 'pwa:' + SCOPE + 'v'; // キャッシュは同じドメインのほかのアプリと共有なので、フォルダ名で分ける
const CACHE = PREFIX + VERSION;
const NETWORK_TIMEOUT = 4000;

// 主人公の絵と敵の点の並びは、ヨルカケ（../yoru-kake/）の物を読む（同じ絵を 2 か所に置かない）。
// 最初に保存するファイル。フォントの分割ファイルは数が多いので、ページが実際に読んだ物だけを
// ページからのメッセージ（cache-urls）で保存する
const PRECACHE = [
  './',
  'index.html',
  'about.html',
  'manifest.json',
  'assets/style.css',
  'assets/world.js',
  'assets/sim.js',
  'assets/net.js',
  'assets/audio.js',
  'assets/pix.js',
  'assets/field-art.js',
  'assets/yoru-art.js',
  '../yoru-kake/assets/pixel.js',
  '../yoru-kake/assets/enemies.js',
  '../yoru-kake/assets/heroes.js',
  '../yoru-kake/assets/heroes/tsubaki.png',
  '../yoru-kake/assets/heroes/tsubaki-talk.png',
  '../yoru-kake/assets/heroes/yuki.png',
  '../yoru-kake/assets/heroes/yuki-talk.png',
  '../yoru-kake/assets/heroes/kirara.png',
  '../yoru-kake/assets/heroes/kirara-talk.png',
  '../yoru-kake/assets/heroes/shizuku.png',
  '../yoru-kake/assets/heroes/shizuku-talk.png',
  '../yoru-kake/assets/heroes/mao.png',
  '../yoru-kake/assets/heroes/mao-talk.png',
  '../yoru-kake/assets/heroes/suzu.png',
  '../yoru-kake/assets/heroes/suzu-talk.png',
  '../yoru-kake/assets/heroes/rin.png',
  '../yoru-kake/assets/heroes/rin-talk.png',
  '../yoru-kake/assets/heroes/sumire.png',
  '../yoru-kake/assets/heroes/sumire-talk.png',
  '../yoru-kake/assets/heroes/honoka.png',
  '../yoru-kake/assets/heroes/honoka-talk.png',
  '../yoru-kake/assets/heroes/touka.png',
  '../yoru-kake/assets/heroes/touka-talk.png',
  'assets/art.js',
  'assets/game.js',
  'assets/update.js',
  'assets/gate.js',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/maskable-512.png',
  'icons/apple-touch-icon.png',
  '../fonts/zen-maru-gothic/font.css',
  '../fonts/dotgothic16/font.css'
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
