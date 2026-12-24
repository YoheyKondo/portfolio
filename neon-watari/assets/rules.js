// ネオンワタリ: 遊びの決まり（画面を持たない部分）。キャラの性能、体と地形の当たり、連続攻撃の受付、
// 攻撃の当たる範囲、ゲージ、表情の選び方、保存の読み込み。game.js が使い、tests/ のテストが確かめる。
(function () {
  'use strict';

  // ゲーム画面は 480 × 270 点（16:9）。地面の上面は 230
  const VIEW = { w: 480, h: 270, ground: 230 };

  // 体の動き（1 秒 60 回の刻みごと）。1 段の跳びで約 92 点（v² / 2g）、走って約 100 点先まで届く。
  // levels.js の穴と段はこの値で作っている（tests/levels.test.mjs が確かめる）
  const PHYS = {
    g: 0.5,
    maxFall: 9,
    accel: 0.45,
    friction: 0.7,
    dash: 6.2,
    dashFrames: 14,
    floatFall: 1.1, // サンゴが跳ぶボタンを押したまま落ちるときの速さの上限
    coyote: 6, // 足場から出た直後でも跳べる刻み
    jumpBuffer: 6, // 着地の少し前に押した跳びも受け付ける刻み
  };

  const MAX_HP = 5;
  const GAUGE_MAX = 100;
  const SKILL_COST = 40;
  const DRAW_H = 78; // 待機のこまを描く高さ（点）

  // 4 人の性能。名前はキャラ設定シートの名前と別の、このゲームだけの架空の名前（2026-12-24 本人「全部架空です」）。
  // skill はスキルの種類（game.js の SKILLS）。reach は通常攻撃の届く距離の倍率
  const CHARS = {
    kohaku: {
      name: 'コハク',
      color: '#ff8a2a',
      tag: '声の輪で押し返す',
      text: '橙の髪と黒いフリルの衣装。歌声の輪で、まわりの敵をまとめて吹き飛ばす',
      run: 2.7,
      jump: 9.6,
      jumps: 1,
      reach: 1.0,
      power: 1.2,
      float: false,
      skill: 'burst',
      skillName: 'ボーカルバースト',
      skillText: '足もとから炎のような声の輪を広げ、まわりの敵を吹き飛ばす',
      trait: '一撃が重く、3 段目は敵を大きく飛ばす',
    },
    sango: {
      name: 'サンゴ',
      color: '#ff7eb6',
      tag: 'ふわりと舞い降りる',
      text: '桃色の長いスカートの踊り手。宙で裾を広げてゆっくり降り、光の渦で広く打つ',
      run: 2.5,
      jump: 9.6,
      jumps: 1,
      reach: 1.1,
      power: 1.0,
      float: true,
      skill: 'shine',
      skillName: 'ステージシャイン',
      skillText: '桃色の光の渦をまとい、まわりの敵を何度も打つ。体力が 1 戻る',
      trait: '跳ぶボタンを押したまま落ちると、ゆっくり降りる',
    },
    zakuro: {
      name: 'ザクロ',
      color: '#e0304e',
      tag: '速く駆け、2 段で跳ぶ',
      text: '黒と深紅のゴシックドレス。身軽に駆け、紅い三日月を飛ばして並んだ敵を切り裂く',
      run: 3.0,
      jump: 9.0,
      jumps: 2,
      reach: 0.95,
      power: 1.0,
      float: false,
      skill: 'crimson',
      skillName: 'クリムゾンアーク',
      skillText: '紅い三日月を前へ飛ばす。三日月は敵を貫いて進む',
      trait: '走りが速く、空中でもう一度跳べる',
    },
    minamo: {
      name: 'ミナモ',
      color: '#6f8cff',
      tag: '長い布で遠くを払う',
      text: '青い薄布をまとう短い髪の歌い手。布の長い間合いで払い、高く跳ぶ',
      run: 2.7,
      jump: 10.4,
      jumps: 1,
      reach: 1.35,
      power: 1.0,
      float: false,
      skill: 'wave',
      skillName: 'ブルーウェーブ',
      skillText: '青い光の波を地面にそって走らせ、前の敵をまとめて打つ',
      trait: '通常攻撃の届く距離が長く、いちばん高く跳ぶ',
    },
  };
  const ORDER = ['kohaku', 'sango', 'zakuro', 'minamo'];

  // ---------- 連続攻撃 ----------
  // 1 段の長さ（刻み）と、当たりが出ている刻み。早めに押した分は持ち越し（buffer）、
  // 前の段が終わってから CHAIN 刻みを過ぎると 1 段目に戻る
  const ATTACK = {
    steps: [
      { dur: 16, hitFrom: 4, hitTo: 9, w: 46, h: 56, dy: -32, dmg: 1, kb: 2.2 },
      { dur: 16, hitFrom: 4, hitTo: 9, w: 50, h: 60, dy: -34, dmg: 1, kb: 2.6 },
      { dur: 24, hitFrom: 6, hitTo: 13, w: 60, h: 72, dy: -38, dmg: 2, kb: 6 },
    ],
    chain: 14,
  };

  function nextCombo(step, sinceEnd) {
    if (step <= 0 || sinceEnd > ATTACK.chain) return 1;
    return step >= ATTACK.steps.length ? 1 : step + 1;
  }

  // 通常攻撃の当たる四角（x, y は体の足もとの中心）。dy は四角の中心の高さで、背の低い敵（ノイズ）にも届くように足もとの近くまで覆う
  function attackBox(charId, step, x, y, facing) {
    const s = ATTACK.steps[step - 1];
    const c = CHARS[charId];
    const w = Math.round(s.w * c.reach);
    const left = facing > 0 ? x + 4 : x - 4 - w;
    return { x: left, y: y + s.dy - s.h / 2, w, h: s.h };
  }

  function attackDamage(charId, step) {
    return ATTACK.steps[step - 1].dmg * CHARS[charId].power;
  }

  const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

  // ---------- 体と地形 ----------
  // body: { x, y（足もと）, w, h, vx, vy, onGround }。solids: [{ x, y, w, h, oneway }]。
  // 横に動かしてから縦に動かす。oneway の足場は、上から落ちてきたときだけ乗れる（下から抜けられる）。
  // drop が true のときは oneway を素通りする（▼ と跳ぶで足場から降りる）
  function moveBody(body, solids, drop) {
    const half = body.w / 2;
    body.x += body.vx;
    for (const s of solids) {
      if (s.oneway) continue;
      const top = body.y - body.h;
      if (body.y <= s.y + 0.01 || top >= s.y + s.h) continue;
      if (body.x + half > s.x && body.x - half < s.x + s.w) {
        if (body.vx > 0) body.x = s.x - half;
        else if (body.vx < 0) body.x = s.x + s.w + half;
        else body.x = body.x < s.x + s.w / 2 ? s.x - half : s.x + s.w + half;
        body.vx = 0;
      }
    }
    const prevY = body.y;
    body.y += body.vy;
    body.onGround = false;
    for (const s of solids) {
      if (body.x + half <= s.x || body.x - half >= s.x + s.w) continue;
      if (body.vy >= 0) {
        // 前の刻みで上面より上にいた体だけが乗る
        if (prevY <= s.y + 0.01 && body.y >= s.y) {
          if (s.oneway && drop) continue;
          body.y = s.y;
          body.vy = 0;
          body.onGround = true;
        }
      } else if (!s.oneway) {
        const top = body.y - body.h;
        if (top < s.y + s.h && prevY - body.h >= s.y + s.h - 0.01) {
          body.y = s.y + s.h + body.h;
          body.vy = 0;
        }
      }
    }
    return body;
  }

  // 体の足もとの下に地面があるか（敵が崖から落ちないように向きを変えるのに使う）
  function groundAt(solids, x, y) {
    return solids.some((s) => x >= s.x && x <= s.x + s.w && Math.abs(s.y - y) < 2);
  }

  // 跳んだときの最高点の高さと、走って届く横の距離（levels のテスト用）
  function jumpReach(charId) {
    const c = CHARS[charId];
    const up = (c.jump * c.jump) / (2 * PHYS.g);
    const air = (2 * c.jump) / PHYS.g;
    return { up, across: air * c.run };
  }

  // ---------- ゲージ ----------
  const GAIN = { hit: 5, kill: 8, note: 12, hurt: 4 };
  function gainGauge(g, event) {
    return Math.max(0, Math.min(GAUGE_MAX, g + (GAIN[event] || 0)));
  }

  // ---------- 表情 ----------
  // 表情の画像（faces.jpg）は 0 通常・1 笑顔・2 驚き・3 決意・4 困り の順
  const FACE = { normal: 0, smile: 1, surprise: 2, serious: 3, troubled: 4 };
  function pickFace(s) {
    if (s.down) return FACE.troubled;
    if (s.hurt > 0) return FACE.surprise;
    if (s.skill > 0) return FACE.serious;
    if (s.joy > 0) return FACE.smile;
    if (s.hp <= 2) return FACE.troubled;
    return FACE.normal;
  }

  // ---------- 保存 ----------
  // 形: { v: 1, lead, reached: { id: 進んだステージ番号（0 始まり） }, cleared: [id], best: 最高得点, mute }
  function defaultSave() {
    return { v: 1, lead: 'kohaku', reached: {}, cleared: [], best: 0, mute: false };
  }

  function loadSave(raw, stageCount) {
    const s = defaultSave();
    let d = null;
    try { d = typeof raw === 'string' ? JSON.parse(raw) : null; } catch (e) { d = null; }
    if (!d || typeof d !== 'object' || Array.isArray(d)) return s;
    if (ORDER.includes(d.lead)) s.lead = d.lead;
    if (d.reached && typeof d.reached === 'object') {
      for (const id of ORDER) {
        const n = d.reached[id];
        if (Number.isInteger(n) && n >= 0 && n < stageCount) s.reached[id] = n;
      }
    }
    if (Array.isArray(d.cleared)) s.cleared = ORDER.filter((id) => d.cleared.includes(id));
    if (Number.isFinite(d.best) && d.best >= 0) s.best = Math.floor(Math.min(d.best, 99999999));
    s.mute = d.mute === true;
    return s;
  }

  // 小さな決まった乱数（背景のビルの窓などを毎回同じ並びにする）
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const API = {
    VIEW, PHYS, MAX_HP, GAUGE_MAX, SKILL_COST, DRAW_H, CHARS, ORDER, ATTACK, FACE, GAIN,
    nextCombo, attackBox, attackDamage, overlap, moveBody, groundAt, jumpReach, gainGauge, pickFace,
    defaultSave, loadSave, rng,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else Object.assign((window.Neon = window.Neon || {}), API);
})();
