// ユビマイ: 遊びの決まり。画面に触らない計算だけをここに置き、tests/ から require して確かめる。
// キャラの能力、指の動きの見分け方、連続攻撃、当たり判定、戦いの出し方、点数と評価、保存の読み込み。
(function () {
  'use strict';

  // 6 人の能力と技。名前はここで付けた架空の名前。
  // Why not シートに書かれた名前を使う: 実在の人と同じ名前があり、公開する画面に出すと紛らわしい。所属・誕生日などのプロフィールも使わない。
  // power は攻撃の強さの倍率、dash はダッシュで進む距離（画面の幅を 360 としたときの点）、hp は体力。
  const CHARS = {
    a: {
      name: 'ルリ', kana: 'るり', color: '#7fa6ff', glow: '#c9d8ff', look: '青い薄布の衣装',
      hp: 6, power: 1, dash: 150, reach: 118,
      skill: { name: '瑠璃のヴェール', kind: 'wave', text: '薄布を大きく振って、左右の床を走る波で敵をまとめて打つ。' },
      trait: '攻撃の届く距離が長い。',
    },
    b: {
      name: 'シノ', kana: 'しの', color: '#ff4d6a', glow: '#ffc2cc', look: '黒い服に赤い帯',
      hp: 6, power: 1, dash: 190, reach: 104,
      skill: { name: '紅の三連閃', kind: 'tripledash', text: '画面の端から端へ 3 回駆け抜けて、通り道の敵を切る。' },
      trait: 'ダッシュが長く、速い。',
    },
    c: {
      name: 'ヒイロ', kana: 'ひいろ', color: '#ff9a3c', glow: '#ffd9a8', look: 'オレンジの髪とこうもりの髪飾り',
      hp: 7, power: 1.2, dash: 140, reach: 108,
      skill: { name: '緋の旋風', kind: 'spin', text: '炎の輪をまとって回り、まわりの敵を引き寄せて焼く。' },
      trait: '攻撃が強い。',
    },
    d: {
      name: 'モカ', kana: 'もか', color: '#ff8fc8', glow: '#ffe0f0', look: '白い衣装とねこ耳',
      hp: 6, power: 0.9, dash: 160, reach: 104,
      skill: { name: 'にゃんだふる', kind: 'heal', text: '笑顔で体力を 2 つ戻し、星を降らせて画面の敵を打つ。' },
      trait: '見切りのあとにゲージが多くたまる。',
    },
    e: {
      name: 'クレハ', kana: 'くれは', color: '#d94a8c', glow: '#f6b9d6', look: '黒と深紅のドレス',
      hp: 6, power: 1.1, dash: 150, reach: 112,
      skill: { name: '月影のかぎ爪', kind: 'claw', text: '近い敵から 3 体に、大きなかぎ爪の跡を刻む。' },
      trait: '連続攻撃の 3 段目が強い。',
    },
    f: {
      name: 'ウララ', kana: 'うらら', color: '#ff7fa8', glow: '#ffd6e4', look: '桃色の長いスカート',
      hp: 8, power: 0.9, dash: 140, reach: 112,
      skill: { name: '花びらの舞', kind: 'storm', text: '花びらを画面いっぱいに散らして全部の敵を打ち、少しの間よけ続ける。' },
      trait: '体力が多い。',
    },
  };
  const ORDER = ['a', 'b', 'c', 'd', 'e', 'f'];

  // ---------- 指の動き ----------
  // 指を置いてから SWIPE 点（画面の幅 360 に直した長さ）動いたらスワイプ。動かずに HOLD 秒置いたら長押し。
  // Why not 指を離したときに見分ける: 離すまで待つと、ダッシュやジャンプが一拍遅れる。動いた時点で出す。
  const SWIPE = 26;
  const HOLD = 0.38;
  function classifySwipe(dx, dy) {
    const ax = Math.abs(dx);
    const ay = Math.abs(dy);
    if (Math.max(ax, ay) < SWIPE) return null;
    // 斜めは、長いほうの向きにする。ただし上下は少し有利にする（片手の親指は斜め上に動きやすい）
    if (ay * 1.15 >= ax) return dy < 0 ? 'up' : 'down';
    return dx < 0 ? 'left' : 'right';
  }
  // 指を離したとき: 動かずに短く離せばタップ、長く置いていれば長押し（長押しは置いている間に出すので、離したときは何もしない）
  function classifyRelease(dist, held) {
    if (dist >= SWIPE) return null;
    return held < HOLD ? 'tap' : null;
  }

  // ---------- 連続攻撃 ----------
  // 各段の長さ（秒）・当たる瞬間（長さに対する割合）・強さ・前へ踏み込む距離
  const COMBO = [
    { pose: 'atk1', dur: 0.24, hitAt: 0.42, dmg: 1, step: 14 },
    { pose: 'atk2', dur: 0.26, hitAt: 0.45, dmg: 1, step: 18 },
    { pose: 'atk3', dur: 0.38, hitAt: 0.4, dmg: 2, step: 26, launch: true },
  ];
  // 前の段が終わってから、次のタップを受け付ける時間
  const COMBO_GAP = 0.32;
  function nextComboStep(prevStep, sincePrevEnd) {
    if (prevStep < 0 || prevStep >= COMBO.length - 1) return 0;
    return sincePrevEnd <= COMBO_GAP ? prevStep + 1 : 0;
  }
  function attackDamage(charId, step, crit) {
    const c = CHARS[charId];
    let d = COMBO[step].dmg * c.power;
    if (charId === 'e' && step === 2) d *= 1.5;
    if (crit) d *= 2;
    return Math.round(d * 10) / 10;
  }

  // 攻撃の当たる範囲: 向いている側に reach、上下は足もとから頭の少し上まで（背の高さ h）
  function inAttackRange(px, py, facing, reach, h, ex, ey, er) {
    const dx = (ex - px) * facing;
    if (dx < -er - 18 || dx > reach + er) return false;
    return ey + er > py - h * 1.05 && ey - er < py + 8;
  }

  // ---------- 見切り ----------
  // 下にスワイプしてから PERFECT 秒の間に敵の攻撃が当たりそうになると「見切り」。時間がゆっくりになり、次の攻撃が会心になる
  const DODGE = 0.34;
  const PERFECT = 0.22;
  function dodgeResult(sinceDodge) {
    if (sinceDodge < 0 || sinceDodge > DODGE) return 'none';
    return sinceDodge <= PERFECT ? 'perfect' : 'safe';
  }
  function gaugeGain(charId, kind) {
    const base = { hit: 4, kill: 8, perfect: 26, hurt: 6 }[kind] || 0;
    return charId === 'd' && kind === 'perfect' ? base + 14 : base;
  }

  // ---------- 戦い ----------
  // 1 回の戦いは数十秒。type: puff=ふわ影（宙に浮いて寄ってくる）、hop=はね影（床を跳んで体当たり）、
  // dive=つぶて影（上から狙って突っこむ）、big=おお影（床に衝撃波を走らせる）、boss=ざわめきの主
  // t は出てくる時刻（秒）。同時に出ている敵が MAX_ALIVE を超えるときは、空くまで待つ
  const MAX_ALIVE = 4;
  const BATTLES = [
    { name: '開幕', hint: 'tap', par: 30, list: [[0.5, 'puff', 1], [2.5, 'puff', -1], [5, 'hop', 1], [7, 'puff', 1], [9, 'hop', -1], [11, 'puff', -1]] },
    { name: 'ステップ', hint: 'dash', par: 32, list: [[0.5, 'hop', -1], [1.5, 'hop', 1], [4, 'puff', 1], [5, 'puff', -1], [7, 'hop', 1], [8.5, 'hop', -1], [10, 'puff', 1], [12, 'hop', 1]] },
    { name: '星のつぶて', hint: 'jump', par: 34, list: [[0.5, 'dive', 1], [2, 'puff', -1], [3.5, 'dive', -1], [5, 'hop', 1], [6.5, 'dive', 1], [8, 'puff', 1], [9.5, 'hop', -1], [11, 'dive', -1], [12.5, 'dive', 1]] },
    { name: 'おお影', hint: 'dodge', par: 40, list: [[0.5, 'big', 1], [3, 'puff', -1], [5, 'hop', -1], [8, 'dive', 1], [10, 'puff', 1], [12, 'hop', 1], [14, 'dive', -1], [16, 'puff', -1]] },
    { name: 'アンコール', hint: 'skill', par: 44, list: [[0.5, 'hop', 1], [0.8, 'hop', -1], [3, 'big', -1], [5, 'dive', 1], [6, 'puff', 1], [8, 'dive', -1], [9, 'hop', 1], [11, 'puff', -1], [12, 'big', 1], [14, 'dive', 1], [15, 'hop', -1], [17, 'puff', 1]] },
    { name: 'ざわめきの主', hint: null, par: 60, list: [[0.6, 'boss', 1]] },
  ];
  // いま出てくる敵: [時刻, 種類, 出てくる側] のうち、まだ出ていないもので時刻が来たもの（同時に出ている数の上限を守る）
  function dueSpawns(list, spawned, t, alive) {
    const out = [];
    for (let i = spawned; i < list.length; i++) {
      if (list[i][0] > t || alive + out.length >= MAX_ALIVE) break;
      out.push(i);
    }
    return out;
  }

  const ENEMY = {
    puff: { hp: 2, r: 28, score: 100 },
    hop: { hp: 3, r: 30, score: 120 },
    dive: { hp: 1, r: 22, score: 140 },
    big: { hp: 9, r: 54, score: 400 },
    boss: { hp: 48, r: 78, score: 3000 },
  };

  // ---------- 点数と評価 ----------
  function hitScore(combo) {
    return 10 * Math.min(10, 1 + Math.floor(combo / 5));
  }
  function clearBonus(par, time, damaged) {
    return Math.max(0, Math.round((par - time) * 20)) + (damaged ? 0 : 500);
  }
  const RANKS = [['S', 26000], ['A', 18000], ['B', 11000], ['C', 0]];
  function rankOf(score, cleared) {
    if (!cleared) return score >= RANKS[2][1] ? 'B' : 'C';
    for (const [r, min] of RANKS) if (score >= min) return r;
    return 'C';
  }

  // ---------- 保存 ----------
  // 形: { v: 1, muted: bool, best: { a..f: 点数 }, lastChar: 'a'..'f' }。違う形は捨てて既定値に戻す
  const STORE = 'yubi-mai-v1';
  function defaultSave() {
    return { v: 1, muted: false, best: {}, lastChar: 'a' };
  }
  function parseSave(text) {
    const d = defaultSave();
    let o;
    try { o = JSON.parse(text); } catch (e) { return d; }
    if (!o || typeof o !== 'object' || o.v !== 1) return d;
    if (typeof o.muted === 'boolean') d.muted = o.muted;
    if (ORDER.includes(o.lastChar)) d.lastChar = o.lastChar;
    if (o.best && typeof o.best === 'object') {
      for (const id of ORDER) {
        const n = o.best[id];
        if (Number.isFinite(n) && n >= 0 && n < 1e7) d.best[id] = Math.floor(n);
      }
    }
    return d;
  }

  const api = {
    CHARS, ORDER, SWIPE, HOLD, classifySwipe, classifyRelease,
    COMBO, COMBO_GAP, nextComboStep, attackDamage, inAttackRange,
    DODGE, PERFECT, dodgeResult, gaugeGain,
    MAX_ALIVE, BATTLES, dueSpawns, ENEMY,
    hitScore, clearBonus, RANKS, rankOf,
    STORE, defaultSave, parseSave,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.YM_RULES = api;
})();
