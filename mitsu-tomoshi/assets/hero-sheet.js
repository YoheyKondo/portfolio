/* ミツトモシ：主人公の絵を、描いた画像シート（assets/heroes/<名前>.png）から読む。
   シートがある主人公はその絵で、無い主人公や読み込みの前は heroes-art.js の絵で描く。シートの決まりは assets/heroes/README.md。
   どのこまを使うか・どこへ描くかの決まりは、ブラウザでも Node でも使えるように画面に触らない関数にしてある（テストのため）。
   Why not シートのある主人公の一覧をコードに書く: 描いた人がファイルを置くだけで入るようにしたい。無いファイルは読み込みに失敗するだけで、
     今の絵のまま動く */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MAHeroSheet = api;
})(typeof self !== 'undefined' ? self : this, function () {
'use strict';

// 1 こまの大きさ（点）と、こまの中の足もと・体の中心
const CELL_W = 80, CELL_H = 100, FOOT_Y = 98, CENTER_X = 40;
// 行（上から）と列（左から）
const ROWS = ['d', 'u', 'l', 'r'];
const COLS = ['stand', 'walk1', 'walk2', 'walk3', 'walk4', 'dash'];
// 画面での大きさ（ゲームの座標）。画面の Canvas はゲームの 4 倍なので、1 こまの 1 点が Canvas の 1 点になる
const SCALE = 4;
const DRAW_W = CELL_W / SCALE, DRAW_H = CELL_H / SCALE;
// 足は 7 画素進むごとに踏みかえる（今の絵と同じ速さ）
const STEP = 7;
const IDS = ['ken', 'yari', 'jutsu', 'bume', 'kaku', 'yumi', 'tsume', 'muchi'];

// シートの大きさから 1 こまの大きさ（倍率）を決める。横 6 こま・縦 4 こまで、こまが 80:100 の整数倍でなければ使わない
function cellScale(w, h) {
  if (!(w > 0 && h > 0) || w % (COLS.length * CELL_W) || h % (ROWS.length * CELL_H)) return 0;
  const k = w / (COLS.length * CELL_W);
  return h / (ROWS.length * CELL_H) === k ? k : 0;
}

// 主人公の様子から列を選ぶ：ダッシュ中はダッシュ、歩いていれば歩き 4 こまを順に、止まっていれば立ち
function column(p) {
  if (p.dash > 0) return COLS.indexOf('dash');
  if (p.walk) return 1 + Math.floor(p.walk / STEP) % 4;
  return 0;
}

// シートの中で切り出す長方形（倍率 k のシート上の点）。左向きの行が空なら、右向きを使って左右反転する（flip）
function source(dir, col, k, leftEmpty) {
  const useRight = dir === 'l' && leftEmpty;
  const row = ROWS.indexOf(useRight ? 'r' : dir);
  return { x: col * CELL_W * k, y: row * CELL_H * k, w: CELL_W * k, h: CELL_H * k, flip: useRight };
}

// 画面に描く長方形（ゲームの座標）。足もと（こまの y 98）を (x, footY) に、体の中心（x 40）を x に合わせる
function dest(x, footY) {
  return { x: x - CENTER_X / SCALE, y: footY - FOOT_Y / SCALE, w: DRAW_W, h: DRAW_H };
}

/* ---------- ブラウザでの読み込み ---------- */
const sheets = {}, waiting = {};
// シートが読めたときに呼ぶ（読み込みの前に描いた主人公選びの絵を描き直すため）
function onReady(id, fn) { if (sheets[id]) fn(); else (waiting[id] = waiting[id] || []).push(fn); }
function load(base) {
  if (typeof Image === 'undefined') return;
  for (const id of IDS) {
    const im = new Image();
    im.onload = () => {
      const k = cellScale(im.naturalWidth, im.naturalHeight);
      if (!k) { console.warn('ミツトモシ: ' + id + '.png の大きさが決まりと違うので使いません（横 480 × 縦 400 か、その整数倍）'); return; }
      sheets[id] = { im, k, leftEmpty: rowEmpty(im, k, ROWS.indexOf('l')) };
      for (const fn of waiting[id] || []) fn();
      delete waiting[id];
    };
    im.src = base + id + '.png';
  }
}
function rowEmpty(im, k, row) {
  const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = CELL_H * k;
  const g = c.getContext('2d'); g.drawImage(im, 0, -row * CELL_H * k);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  for (let i = 3; i < d.length; i += 4) if (d[i]) return false;
  return true;
}

// 1 こまを Canvas に切り出す（左右反転もここで済ませる）。シートが無ければ null
const frames = {};
function frame(hero, dir, col) {
  const s = sheets[hero];
  if (!s) return null;
  const key = hero + dir + col;
  if (!frames[key]) {
    const r = source(dir, col, s.k, s.leftEmpty);
    const c = document.createElement('canvas'); c.width = r.w; c.height = r.h;
    const g = c.getContext('2d');
    if (r.flip) { g.translate(r.w, 0); g.scale(-1, 1); }
    g.drawImage(s.im, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
    frames[key] = c;
  }
  return frames[key];
}

return { CELL_W, CELL_H, FOOT_Y, CENTER_X, ROWS, COLS, DRAW_W, DRAW_H, STEP, IDS, cellScale, column, source, dest, load, onReady, frame, has: (id) => !!sheets[id] };
});
