/* ふたり将棋：持ち時間と秒読み（画面と通信に依存しない部分）
   持ち時間（main）を使い切ると秒読み（byo）に入り、一手ごとに秒読みの時間が戻る。秒読みが 0 なら切れ負け。
   両方 0 なら時計を使わない。時間はすべてミリ秒。
   ブラウザでは window.ShogiClock、Node では module.exports として使う */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ShogiClock = api;
})(typeof self !== 'undefined' ? self : this, function () {
'use strict';

function hasClock(rule) {
  return rule.main > 0 || rule.byo > 0;
}

// 手番の人の時計。left は手番の始まりの残りの持ち時間、elapsed はその手番で考えた時間。
// 返す値：remain（画面に出す残り）、inByo（秒読みに入っているか）、flagged（時間切れか）
function view(rule, left, elapsed) {
  if (!hasClock(rule)) return { remain: 0, inByo: false, flagged: false };
  const mainLeft = left - elapsed;
  if (mainLeft > 0) return { remain: mainLeft, inByo: false, flagged: false };
  if (rule.byo <= 0) return { remain: 0, inByo: false, flagged: true };
  const byoLeft = rule.byo + mainLeft;
  return { remain: Math.max(0, byoLeft), inByo: true, flagged: byoLeft <= 0 };
}

// 指し終えたときの残りの持ち時間。秒読みの中で指したら持ち時間は 0 のまま（秒読みは次の手でまた満タンになる）
function afterMove(rule, left, elapsed) {
  if (!hasClock(rule)) return { left: 0, flagged: false };
  const v = view(rule, left, elapsed);
  return { left: Math.max(0, left - elapsed), flagged: v.flagged };
}

// 画面の表示。1 時間以上は h:mm:ss、それ未満は m:ss、秒読みの中は秒だけ（切り上げ）
function format(ms, inByo) {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  if (inByo) return String(sec);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const ss = String(s).padStart(2, '0');
  return h ? h + ':' + String(m).padStart(2, '0') + ':' + ss : m + ':' + ss;
}

return { hasClock, view, afterMove, format };
});
