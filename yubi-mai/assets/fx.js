// ユビマイ: 動きの見せ方の計算（イージング・ばね・揺れの減り方・こまの切り替えの重ね方・残像の濃さ）。
// 絵を描く game.js から使い、tests/ から require して確かめる。値はすべて「秒」と「画面の幅を 360 とした点」。
(function () {
  'use strict';
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = {
    outCubic: (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3),
    inCubic: (t) => Math.pow(clamp(t, 0, 1), 3),
    outBack: (t) => { const c = 1.70158; const x = clamp(t, 0, 1) - 1; return 1 + (c + 1) * x * x * x + c * x * x; },
    inOutSine: (t) => -(Math.cos(Math.PI * clamp(t, 0, 1)) - 1) / 2,
    outExpo: (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * clamp(t, 0, 1))),
  };

  // 減衰するばね（つぶれ・伸びや、カメラの寄り）。value を target へ、固さ k・減り c で近づける
  function spring(s, target, dt, k, c) {
    const a = (target - s.v) * k - s.vel * c;
    s.vel += a * dt;
    s.v += s.vel * dt;
    return s.v;
  }

  // 画面の揺れ: 強さ trauma（0〜1）の 2 乗に比例して揺らし、時間とともに減らす
  function shakeOffset(trauma, t, max) {
    const k = trauma * trauma * max;
    return [k * Math.sin(t * 91.7 + 1.3) * Math.cos(t * 13.1), k * Math.sin(t * 77.3 + 0.7) * Math.cos(t * 17.9)];
  }
  function decayTrauma(trauma, dt) {
    return Math.max(0, trauma - dt * 1.8);
  }

  // こまが替わったとき、前のこまを FADE 秒かけて薄くしながら重ねる。少ないこまでも動きがつながって見える
  const FADE = 0.09;
  function crossfade(since) {
    return since >= FADE ? 0 : 1 - ease.outCubic(since / FADE);
  }

  // 残像: 新しいものほど濃く、古いものほど薄い。i=0 が一番新しい
  function trailAlpha(i, n, base) {
    return base * Math.pow(1 - i / (n + 1), 1.6);
  }

  // 着地・踏み切りのつぶれと伸び（scaleX, scaleY）。体積が変わって見えないよう、横は縦の逆数にする
  function squash(amount) {
    const y = 1 - amount;
    return [1 / Math.sqrt(Math.max(0.5, y)), y];
  }

  // 時間の流れ: 見切り・最後の一撃でゆっくりにし、少しずつ元へ戻す
  function timeScale(slowLeft, slowDur, floor) {
    if (slowLeft <= 0) return 1;
    const p = 1 - slowLeft / slowDur;
    return p < 0.6 ? floor : lerp(floor, 1, ease.inOutSine((p - 0.6) / 0.4));
  }

  const api = { clamp, lerp, ease, spring, shakeOffset, decayTrauma, FADE, crossfade, trailAlpha, squash, timeScale };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.YM_FX = api;
})();
