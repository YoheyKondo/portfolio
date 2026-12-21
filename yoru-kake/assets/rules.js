// ヨルカケ: 遊びの決まり（数値と判定）。画面や入力に触れない部分だけをここに置き、テストから読む。
(function (root) {
  'use strict';

  // 主人公 2 人。技はキャラ設定シートの「スキル例」の 3 つずつ（シートの絵のこまをそのまま使う）
  const HEROES = {
    tsubaki: {
      name: 'ツバキ',
      style: '近い間合いで畳みかける',
      hp: 5,
      skills: {
        skill: { name: 'チェーンスラッシュ', note: '前方を鎖でなぎ払う（中距離・範囲）', frame: 'sk1', cd: 54 },
        move: { name: 'バーストステップ', note: '一瞬で前へ抜け、通った敵を打つ（高速移動）', frame: 'sk2', cd: 48 },
        special: { name: 'オーバードライブ', note: 'まわりを吹き飛ばし、しばらく攻撃が倍の強さに（強化・必殺）', frame: 'sk3' },
      },
    },
    yuki: {
      name: 'ユキ',
      style: '離れて撃ち、守って立て直す',
      hp: 5,
      skills: {
        skill: { name: 'ハートショット', note: 'ハートを飛ばす（遠距離）', frame: 'sk1', cd: 26 },
        move: { name: 'ハートジャンプ', note: '前へ高く跳び、蹴りで当たる（移動・攻撃）', frame: 'sk3', cd: 50 },
        special: { name: 'ハートフィールド', note: '足もとに輪を広げ、中の敵を削り、自分の体力を戻す（範囲・補助）', frame: 'sk2' },
      },
    },
  };
  const PARTNER = { tsubaki: 'yuki', yuki: 'tsubaki' };

  // 通常攻撃の 4 段（シートの「通常攻撃 1〜3」と「コンボフィニッシュ」）。
  // dur は動きの長さ、act は当たりが出ている間（刻み）、next はこの刻みから次の段を受け付ける
  const COMBO = [
    { frame: 'atk1', dur: 15, act: [4, 9], next: 6, dmg: 1, reach: 24, kb: 1.4 },
    { frame: 'atk2', dur: 16, act: [5, 10], next: 7, dmg: 1, reach: 28, kb: 1.4 },
    { frame: 'atk3', dur: 18, act: [6, 12], next: 8, dmg: 1, reach: 32, kb: 1.8 },
    { frame: 'fin', dur: 28, act: [8, 16], next: 99, dmg: 3, reach: 36, kb: 4.2 },
  ];
  // 段の受付が切れるまでの刻み。これを過ぎて押すと 1 段目からやり直す
  const COMBO_GRACE = 12;

  // 押した刻みで次にどの段を出すか。step は今出している段（-1 = 出していない）、t はその段の経過刻み
  function nextCombo(step, t) {
    if (step < 0) return 0;
    const cur = COMBO[step];
    if (step >= COMBO.length - 1) return t >= cur.dur ? 0 : -1;
    if (t < cur.next) return -1; // まだ早い（先行入力として持っておく）
    if (t > cur.dur + COMBO_GRACE) return 0;
    return step + 1;
  }

  const GAUGE_MAX = 100;
  // ゲージ（必殺技）: 攻撃が当たると増え、被弾でも少し増える。星のかけらでも増える
  const GAUGE = { hit: 6, kill: 6, hurt: 8, shard: 2 };
  function addGauge(v, kind) {
    const n = (Number.isFinite(v) ? v : 0) + (GAUGE[kind] || 0);
    return Math.max(0, Math.min(GAUGE_MAX, n));
  }

  // 立ち絵（会話用）の表情を、今の状態から選ぶ。上にあるほど優先する
  // s: { hp, maxHp, down, hurtT, skillT, joyT, joyKind, idleT }（〜T は残りの刻み、idleT は操作のない刻み）
  function pickFace(s) {
    if (s.down) return 'cry';
    if (s.hurtT > 0) return 'surprise';
    if (s.skillT > 0) return 'fired';
    if (s.joyT > 0) return s.joyKind === 'wink' ? 'wink' : 'smile';
    if (s.hp <= Math.max(1, Math.floor(s.maxHp * 0.4))) return 'trouble';
    if (s.idleT >= 300) return 'think';
    return 'normal';
  }

  // 歩きのこま。シートは動きごとに 1 こまなので、待機 2 こまと歩き・走りを順に回して足を運ぶ
  const WALK_CYCLE = ['idleB', 'walk', 'run', 'walk'];
  function walkFrame(dist) {
    const i = Math.floor(Math.max(0, dist) / 10) % WALK_CYCLE.length;
    return WALK_CYCLE[i];
  }
  function jumpFrame(vy) {
    if (vy < -2) return 'jumpUp';
    if (vy < 2) return 'jumpTop';
    return 'jumpDown';
  }

  // 保存。形が想定と違えば既定値に戻す
  const STORE = 'yoru-kake-v1';
  function parseSave(text, stageCount) {
    const def = { best: 0, reached: 0, cleared: false, muted: false, hero: 'tsubaki' };
    let v;
    try {
      v = JSON.parse(text || 'null');
    } catch (e) {
      return def;
    }
    if (!v || typeof v !== 'object' || Array.isArray(v)) return def;
    return {
      best: Number.isFinite(v.best) && v.best >= 0 ? Math.min(Math.floor(v.best), 99999999) : 0,
      reached: Number.isInteger(v.reached) && v.reached >= 0 && v.reached < stageCount ? v.reached : 0,
      cleared: v.cleared === true,
      muted: v.muted === true,
      hero: v.hero === 'yuki' ? 'yuki' : 'tsubaki',
    };
  }

  // 当たり判定（矩形どうし）
  function overlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  // 攻撃の当たりの矩形。facing は 1（右）か -1（左）。体の前に reach だけ伸ばす
  function hitBox(p, reach, h = 30, dy = 6) {
    const x = p.facing > 0 ? p.x + p.w - 4 : p.x - reach + 4;
    return { x, y: p.y + dy, w: reach, h };
  }

  const api = { HEROES, PARTNER, COMBO, COMBO_GRACE, nextCombo, GAUGE_MAX, GAUGE, addGauge, pickFace, WALK_CYCLE, walkFrame, jumpFrame, STORE, parseSave, overlap, hitBox };
  root.Yoru = root.Yoru || {};
  root.Yoru.Rules = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
