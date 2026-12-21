// ヨルカケ: 主人公 2 人の絵の情報。本人が描いたキャラ設定シートから、使うこまだけを切り出して半分に縮め、
// assets/heroes/<名前>.png に横 1 列に並べた（シートの原寸画像そのものはリポジトリに入れない）。
// こま: [x, y, 幅, 高さ, 頭の中心の x, 足もとの y]。頭の中心と足もとをそろえて描くと、こまを替えても体が跳ねない。
// 立ち絵（会話用）は <名前>-talk.png に 66×88 で 8 種を横に並べた（TALK の順）。
// 絵はどれも右向き。左を向くときは描くときに反転する
(function (root) {
  'use strict';
  const SPRITES = {
    tsubaki: {
      img: 'assets/heroes/tsubaki.png',
      talk: 'assets/heroes/tsubaki-talk.png',
      frames: {
        idleA: [0, 0, 24, 54, 12, 54],
        idleB: [26, 0, 28, 53, 13, 53],
        walk: [56, 0, 33, 52, 18, 52],
        run: [91, 0, 37, 48, 24, 48],
        dash: [130, 0, 38, 50, 24, 50],
        jumpUp: [170, 0, 26, 42, 14, 42],
        jumpTop: [198, 0, 24, 38, 12, 38],
        jumpDown: [224, 0, 25, 44, 12, 44],
        atk1: [251, 0, 41, 52, 16, 52],
        atk2: [294, 0, 39, 52, 19, 52],
        atk3: [335, 0, 46, 56, 14, 56],
        fin: [383, 0, 47, 62, 14, 62],
        sk1: [432, 0, 33, 40, 13, 40],
        sk2: [467, 0, 39, 36, 27, 36],
        sk3: [508, 0, 32, 44, 16, 44],
        hurtS: [542, 0, 28, 48, 16, 48],
        hurtL: [572, 0, 30, 47, 15, 47],
        stun: [604, 0, 32, 35, 20, 35],
        ko: [638, 0, 46, 19, 23, 19],
        win: [686, 0, 34, 65, 16, 65],
        joy: [722, 0, 34, 44, 17, 44],
        item: [758, 0, 28, 51, 13, 51],
        rest: [788, 0, 26, 61, 12, 61],
      },
    },
    yuki: {
      img: 'assets/heroes/yuki.png',
      talk: 'assets/heroes/yuki-talk.png',
      frames: {
        idleA: [0, 0, 24, 54, 12, 54],
        idleB: [26, 0, 28, 53, 13, 53],
        walk: [56, 0, 32, 52, 16, 52],
        run: [90, 0, 40, 48, 24, 48],
        dash: [132, 0, 40, 48, 23, 48],
        jumpUp: [174, 0, 30, 44, 16, 44],
        jumpTop: [206, 0, 32, 38, 16, 38],
        jumpDown: [240, 0, 26, 42, 13, 42],
        atk1: [268, 0, 39, 54, 18, 54],
        atk2: [309, 0, 40, 52, 17, 52],
        atk3: [351, 0, 54, 57, 20, 57],
        fin: [407, 0, 48, 63, 16, 63],
        sk1: [457, 0, 36, 44, 16, 44],
        sk2: [495, 0, 28, 44, 13, 44],
        sk3: [525, 0, 36, 46, 16, 46],
        hurtS: [563, 0, 32, 46, 18, 46],
        hurtL: [597, 0, 30, 50, 15, 50],
        stun: [629, 0, 33, 34, 19, 34],
        ko: [664, 0, 47, 18, 24, 18],
        win: [713, 0, 41, 68, 23, 68],
        joy: [756, 0, 34, 54, 19, 54],
        item: [792, 0, 30, 52, 15, 52],
        rest: [824, 0, 31, 64, 12, 64],
      },
    },
  };
  const TALK = ['normal', 'smile', 'surprise', 'fired', 'think', 'trouble', 'cry', 'wink'];
  const TALK_W = 66;
  const TALK_H = 88;

  root.Yoru = root.Yoru || {};
  root.Yoru.Heroes = { SPRITES, TALK, TALK_W, TALK_H };
  if (typeof module === 'object' && module.exports) module.exports = root.Yoru.Heroes;
})(typeof window !== 'undefined' ? window : globalThis);
