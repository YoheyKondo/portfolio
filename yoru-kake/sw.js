// ヨルカケの service worker。影走り（../kagebashiri/sw.js）と同じ作りで、違うのは PRECACHE だけ。ゲームのファイルを端末に保存し、ホーム画面から開いたときや電波のない所でも遊べるようにする。
//
// 取り方は「ネットワーク優先」: つながるときは毎回サーバーから取り、保存も新しい物に置き換える。
// つながらないとき、または NETWORK_TIMEOUT を過ぎても返事がないときだけ、保存した物を返す。
// Why not キャッシュ優先: 速いが、ゲームを直したときに VERSION を上げ忘れると古い画面が残り続ける。
//   ネットワーク優先なら、上げ忘れても次に開いたときに新しいファイルに入れ替わる。
// Why not 共通のファイルを importScripts で読む: service worker はフォルダごとに置く必要があり（scope をそのフォルダに限るため）、
//   読み込む側のファイルの更新が反映される時期がブラウザによって違う。ゲームごとに複製するほうが確実。
'use strict';

// 保存の作りを変えて、古い保存をまとめて捨てたいときに上げる（ファイルの更新だけなら上げなくてよい）
const VERSION = 1;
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
  'assets/pixel.js',
  'assets/enemies.js',
  'assets/heroes.js',
  'assets/rules.js',
  'assets/levels.js',
  'assets/audio.js',
  'assets/art.js',
  'assets/game.js',
  'assets/update.js',
  'assets/gate.js',
  'assets/heroes/tsubaki.png',
  'assets/heroes/tsubaki-talk.png',
  'assets/heroes/tsubaki-clear1.png',
  'assets/heroes/tsubaki-clear2.png',
  'assets/heroes/yuki.png',
  'assets/heroes/yuki-talk.png',
  'assets/heroes/yuki-clear1.png',
  'assets/heroes/yuki-clear2.png',
  'assets/heroes/kirara.png',
  'assets/heroes/kirara-talk.png',
  'assets/heroes/kirara-clear1.png',
  'assets/heroes/kirara-clear2.png',
  'assets/heroes/shizuku.png',
  'assets/heroes/shizuku-talk.png',
  'assets/heroes/shizuku-clear1.png',
  'assets/heroes/shizuku-clear2.png',
  'assets/heroes/mao.png',
  'assets/heroes/mao-talk.png',
  'assets/heroes/mao-clear1.png',
  'assets/heroes/mao-clear2.png',
  'assets/heroes/suzu.png',
  'assets/heroes/suzu-talk.png',
  'assets/heroes/suzu-clear1.png',
  'assets/heroes/suzu-clear2.png',
  'assets/heroes/rin.png',
  'assets/heroes/rin-talk.png',
  'assets/heroes/rin-clear1.png',
  'assets/heroes/rin-clear2.png',
  'assets/heroes/sumire.png',
  'assets/heroes/sumire-talk.png',
  'assets/heroes/sumire-clear1.png',
  'assets/heroes/sumire-clear2.png',
  'assets/heroes/honoka.png',
  'assets/heroes/honoka-talk.png',
  'assets/heroes/honoka-clear1.png',
  'assets/heroes/honoka-clear2.png',
  'assets/heroes/touka.png',
  'assets/heroes/touka-talk.png',
  'assets/heroes/touka-clear1.png',
  'assets/heroes/touka-clear2.png',
  'assets/heroes/kanon.png',
  'assets/heroes/kanon-talk.png',
  'assets/heroes/kanon-clear1.png',
  'assets/heroes/kanon-clear2.png',
  'assets/heroes/mai.png',
  'assets/heroes/mai-talk.png',
  'assets/heroes/mai-clear1.png',
  'assets/heroes/mai-clear2.png',
  'assets/heroes/hibiki.png',
  'assets/heroes/hibiki-talk.png',
  'assets/heroes/hibiki-clear1.png',
  'assets/heroes/hibiki-clear2.png',
  'assets/heroes/kei.png',
  'assets/heroes/kei-talk.png',
  'assets/heroes/kei-clear1.png',
  'assets/heroes/kei-clear2.png',
  'assets/heroes/akira.png',
  'assets/heroes/akira-talk.png',
  'assets/heroes/akira-clear1.png',
  'assets/heroes/akira-clear2.png',
  'assets/heroes/rena.png',
  'assets/heroes/rena-talk.png',
  'assets/heroes/rena-clear1.png',
  'assets/heroes/rena-clear2.png',
  'assets/heroes/hana.png',
  'assets/heroes/hana-talk.png',
  'assets/heroes/hana-clear1.png',
  'assets/heroes/hana-clear2.png',
  'assets/heroes/tsubaki-art1.jpg',
  'assets/heroes/tsubaki-art2.jpg',
  'assets/heroes/yuki-art1.jpg',
  'assets/heroes/yuki-art2.jpg',
  'assets/heroes/kirara-art1.jpg',
  'assets/heroes/kirara-art2.jpg',
  'assets/heroes/shizuku-art1.jpg',
  'assets/heroes/shizuku-art2.jpg',
  'assets/heroes/mao-art1.jpg',
  'assets/heroes/mao-art2.jpg',
  'assets/heroes/suzu-art1.jpg',
  'assets/heroes/suzu-art2.jpg',
  'assets/heroes/rin-art1.jpg',
  'assets/heroes/rin-art2.jpg',
  'assets/heroes/sumire-art1.jpg',
  'assets/heroes/sumire-art2.jpg',
  'assets/heroes/honoka-art1.jpg',
  'assets/heroes/honoka-art2.jpg',
  'assets/heroes/touka-art1.jpg',
  'assets/heroes/touka-art2.jpg',
  'assets/heroes/kanon-art1.jpg',
  'assets/heroes/kanon-art2.jpg',
  'assets/heroes/mai-art1.jpg',
  'assets/heroes/mai-art2.jpg',
  'assets/heroes/hibiki-art1.jpg',
  'assets/heroes/hibiki-art2.jpg',
  'assets/heroes/kei-art1.jpg',
  'assets/heroes/kei-art2.jpg',
  'assets/heroes/akira-art1.jpg',
  'assets/heroes/akira-art2.jpg',
  'assets/heroes/rena-art1.jpg',
  'assets/heroes/rena-art2.jpg',
  'assets/heroes/hana-art1.jpg',
  'assets/heroes/hana-art2.jpg',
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
