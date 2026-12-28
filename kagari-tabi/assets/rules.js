// カガリタビ: 遊びの決まり（画面を持たない部分）。体と地形の当たり、動作のこま送り、攻撃の当たる範囲と時間、
// レベルと経験値、休憩所の強化、魔力、保存の読み込み。game.js が使い、tests/ のテストが確かめる。
(function () {
  'use strict';

  // ゲーム画面は 480 × 270 点（16:9）。地面の上面は 230
  const VIEW = { w: 480, h: 270, ground: 230 };

  // 体の動き（1 秒 60 回の刻みごと）。歩きと走りの速さは、素材の歩行・走行の 1 歩の進み（dx）を
  // 画面の大きさに直した値にしてある（足が地面を滑って見えないように）。
  // 1 段の跳びで約 88 点（v² / 2g）、走って約 100 点先まで届く。levels.js の穴と段はこの値で作っている
  const PHYS = {
    g: 0.5,
    maxFall: 9,
    accel: 0.35,
    friction: 0.7,
    walk: 1.2,
    run: 2.75,
    runAfter: 18, // 押し続けてこの刻みを過ぎると、歩きから走りに変わる
    jump: 9.4,
    dash: 5.2,
    coyote: 6, // 足場から出た直後でも跳べる刻み
    jumpBuffer: 6, // 着地の少し前に押した跳びも受け付ける刻み
  };

  const ART_H = 240; // 絵（hero.webp）の立ち姿の高さ
  // 立ち姿を画面に描く高さ（点）。2026-12-27 本人「もう少しキャラサイズを大きめにしてボディラインや顔も見れるように」で 84 から上げた。
  // Why not もっと大きく: 1 段の跳び（約 88 点）より背が高くなりすぎると、足場の間を跳ぶときに頭が画面の上に近づき、先が見えにくい
  const DRAW_H = 112;
  const DRAW_S = DRAW_H / ART_H;
  // 体の大きさの倍率（攻撃の届く範囲・敵と当たる四角を、絵の大きさに合わせて伸ばす）。地形との当たりの四角は変えない（足場の作りが変わらないように）
  const BODY_K = DRAW_H / 84;
  // 届く先（x1）と上の端（y0）だけを伸ばし、下の端（y1）はそのまま残す。
  // Why not 下の端も伸ばす: 拳の高さが上がり、背の低い敵（霧の子・石の番人）の頭の上を素通りしてしまう
  const sc = (h) => ({ ...h, x0: Math.round(h.x0 * BODY_K), x1: Math.round(h.x1 * BODY_K), y0: Math.round(h.y0 * BODY_K) });
  // 敵や霧の玉と当たる体の四角（立ち・しゃがみ）。しゃがむと低くなる
  const HURT = { w: 24, h: 90, crouchH: 56 };

  // ---------- こま送り ----------
  // clips は sprites.js の動作（[こまの番号, 表示する長さ（1/30 秒）, 合図]）。ゲームは 1 秒 60 回なので、長さは 2 倍の刻みで数える。
  // t は動作を始めてからの刻み。loop があれば、最後まで行ったら loop の範囲を繰り返す。なければ最後のこまで止まる
  function clipLength(clip, from) {
    let n = 0;
    for (let i = from || 0; i < clip.seq.length; i++) n += clip.seq[i][1] * 2;
    return n;
  }

  function seqIndexAt(clip, t, start) {
    const seq = clip.seq;
    let i = start || 0;
    let left = Math.max(0, t);
    for (;;) {
      const d = seq[i][1] * 2;
      if (left < d) return i;
      left -= d;
      if (clip.loop && i === clip.loop[1]) i = clip.loop[0];
      else if (i === seq.length - 1) return i;
      else i++;
    }
  }

  // 動作の中で、合図（strike=打点・cast=発動など）が出る刻み（何刻み目からか）の一覧
  function eventTimes(clip, name) {
    const out = [];
    let t = 0;
    for (const [, hold, ev] of clip.seq) {
      if (ev === name) out.push({ from: t, to: t + hold * 2 + 2 });
      t += hold * 2;
    }
    return out;
  }

  // ---------- 攻撃 ----------
  // 足払いの原点は軸足。ガード、沈み込み、振り出し、伸ばし切り、払い抜け、引き、ガード。
  // 打点と全長は、画像が未取得のときに使う元の low とそろえる。
  const SWEEP = {
    width: 288, height: 192, originX: 120, originY: 188,
    seq: [[0, 1, ''], [1, 1, ''], [2, 1, ''], [3, 3, 'strike'], [4, 2, ''], [5, 2, ''], [0, 1, '']],
  };
  // 当たる四角は、右を向いたときの足もとからの位置（x0〜x1・y0〜y1）。絵の拳や足先が届く所に合わせた。
  // 素材の打点（strike）のこまが出ている間だけ当たる。連撃（combo）は打点が 3 つあり、hits の順に当てる
  const ATTACKS = {
    jab: { clip: 'jab', hits: [sc({ x0: 0, x1: 34, y0: -64, y1: -34, dmg: 1, kb: 2.2 })] },
    combo: {
      clip: 'combo',
      hits: [
        sc({ x0: 0, x1: 36, y0: -64, y1: -34, dmg: 1, kb: 1.6 }),
        sc({ x0: 0, x1: 36, y0: -64, y1: -34, dmg: 1, kb: 1.6 }),
        sc({ x0: 4, x1: 46, y0: -56, y1: -18, dmg: 1.5, kb: 4 }),
      ],
    },
    kick: { clip: 'kick', hits: [sc({ x0: 4, x1: 50, y0: -66, y1: -26, dmg: 2, kb: 6.5, up: -3.5, strong: true })] },
    counter: { clip: 'counter', hits: [sc({ x0: 0, x1: 40, y0: -66, y1: -30, dmg: 2.5, kb: 5, up: -2, strong: true })] },
    // 下＋攻の足払いは、伸ばしたブーツの高さより上には当てない
    low: { clip: 'low', crouch: true, hits: [sc({ x0: 2, x1: 44, y0: -16, y1: 0, dmg: 1, kb: 2.8 })] },
    // コマンド技「灯し突き」（下 → 前 → 攻）: 反撃と同じ、身をかがめてから突き上げる動作。敵を大きく浮かせる。かわす合図の間も当たる
    rising: { clip: 'counter', command: true, hits: [sc({ x0: 0, x1: 44, y0: -72, y1: -20, dmg: 2.5, kb: 4, up: -6, strong: true })] },
    // 技「昇り膝」（下＋技）: 跳び上がりながら膝で突き上げ、そのまま前蹴りでもう一度当てる。打点は KNEE の 2 つ
    knee: { clip: 'knee', hits: [sc({ x0: 0, x1: 38, y0: -74, y1: -30, dmg: 2, kb: 2, up: -6.5, strong: true }), sc({ x0: 4, x1: 50, y0: -66, y1: -26, dmg: 2.5, kb: 6, up: -3, strong: true })] },
  };

  // 昇り膝の動き。素材に膝蹴りの動作はないので、回避の身をかがめたこまから、前蹴りの「踏み替え・膝上げ・打点・引き・接地・吸収」へつなぐ。
  // こま番号を書き写すと絵を書き出し直したときにずれるので、動作の何こま目かで引く
  function kneeClip(clips) {
    const c = clips.counter.seq;
    const k = clips.kick.seq;
    return { seq: [[c[3][0], 2, ''], [k[2][0], 1, ''], [k[3][0], 3, 'strike'], [k[4][0], 3, 'strike'], [k[5][0], 2, ''], [k[6][0], 1, 'land'], [k[7][0], 3, '']] };
  }
  // 昇り膝の跳び上がり（横の速さ・上への速さ）
  const KNEE_HOP = { vx: 3.2, vy: -5.2 };
  // 攻 を続けて押したときの順番。前の攻撃が終わってから CHAIN 刻みを過ぎると 1 段目に戻る
  const CHAIN_ORDER = ['jab', 'combo', 'kick'];
  const CHAIN = 16;

  function nextAttack(prev, sinceEnd) {
    const i = CHAIN_ORDER.indexOf(prev);
    if (i < 0 || sinceEnd > CHAIN || i === CHAIN_ORDER.length - 1) return CHAIN_ORDER[0];
    return CHAIN_ORDER[i + 1];
  }

  // 跳んでいる間の攻撃（跳び蹴り）
  const AIR_KICK = sc({ x0: 2, x1: 42, y0: -48, y1: -8, dmg: 1.5, kb: 3.5, up: -2, dur: 20 });

  // ---------- 攻撃の見え方 ----------
  // 素材のこまは 1/15 秒ほどで大きく姿が変わるので、そのままだと拳や足が飛んで見える。
  // こまを長く見せる（遅くする）と速さが落ちるため、こまが替わった直後だけ前のこまを薄く重ねて（残像）、動きの途中を目に補わせる
  const GHOST = { life: 6, alpha: 0.5 };
  function ghostAlpha(age) {
    return age >= GHOST.life ? 0 : GHOST.alpha * (1 - age / GHOST.life);
  }
  // 打点のこまが出たときの振り抜きの光。当たる四角から、弧の中心（足もとから）・半径・高さの向きを決める
  function swingOf(h) {
    const r = (h.x1 - h.x0) / 2 + 10;
    return { dx: h.x0 + r - 10, dy: (h.y0 + h.y1) / 2, r, low: h.y1 > -6 };
  }

  // 右向きの靴先を、足もとの原点から画面の点でたどる。判定の中心と靴の先は一致しない。
  function kickPath(h) {
    if (h === ATTACKS.low.hits[0]) return [22, -28, 48, -32, 70, -21, 69, -7];
    if (h === ATTACKS.kick.hits[0] || h === ATTACKS.combo.hits[2] || h === ATTACKS.knee.hits[1] || h === AIR_KICK) {
      return [13, -17, 37, -29, 55, -50, 54, -79];
    }
    return null;
  }

  // 大技の戻りに重ねる。hitStop を延ばすと入力も止まるので、静止するのは最後のこまの描画だけ。
  function finishShot(clip, t) {
    const left = clipLength(clip) - t;
    const hold = clip.seq[clip.seq.length - 1][1] * 2;
    if (left <= 0 || left >= hold + 5) return null;
    const amount = Math.min(1, (hold + 5 - left) / 5, left / 3);
    const frame = left <= hold ? STAND.front : left <= hold + 2 ? 2 : null;
    return { zoom: 1 + 0.06 * amount * (2 - amount), hold: left <= hold && left >= 3, frame };
  }

  // 体の足もと (x, y) と向きから、当たる四角を作る
  function hitBox(h, x, y, facing) {
    const left = facing > 0 ? x + h.x0 : x - h.x1;
    return { x: left, y: y + h.y0, w: h.x1 - h.x0, h: h.y1 - h.y0 };
  }

  const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

  // ---------- レベルと強化 ----------
  const LV_MAX = 12;
  // そのレベルから次のレベルまでに要る経験値
  const expNeed = (lv) => 15 * lv;
  // 覚える技（2026-12-27: 素材の「回避・反撃」と「スキル」を、育てると使えるようにして RPG らしさを出す）
  const UNLOCK = { counter: 2, skill: 3, knee: 4, pierce: 5 };
  const SKILL_COST = 30;
  // 昇り膝は弾を出さないぶん軽い
  const KNEE_COST = 20;

  // レベルと休憩所の強化から、最大体力・攻撃力・最大魔力を出す
  function statsFor(lv, upHp, upAtk) {
    return {
      maxHp: 6 + (lv - 1) + upHp * 2,
      atk: Math.round((1 + (lv - 1) * 0.2 + upAtk * 0.4) * 10) / 10,
      maxMp: 60 + (lv - 1) * 5,
    };
  }

  // 経験値を足して、上がったレベルの数を返す（s.lv と s.exp を書き換える）
  function gainExp(s, n) {
    let up = 0;
    s.exp += n;
    while (s.lv < LV_MAX && s.exp >= expNeed(s.lv)) {
      s.exp -= expNeed(s.lv);
      s.lv++;
      up++;
    }
    if (s.lv >= LV_MAX) s.exp = 0;
    return up;
  }

  // そのレベルになって新しく覚えたもの
  function learnedAt(lv) {
    return Object.keys(UNLOCK).filter((k) => UNLOCK[k] === lv);
  }

  // 休憩所の強化: 紫晶（拾ったかけら）で買う。買うたびに少しずつ高くなる
  const SHOP = {
    hp: { name: '灯りの実', text: '最大体力が 2 増える', base: 20, step: 15, max: 5 },
    atk: { name: '火打ちの籠手', text: '攻撃が強くなる', base: 25, step: 20, max: 5 },
  };
  function shopCost(kind, bought) {
    const s = SHOP[kind];
    if (!s || bought >= s.max) return null;
    return s.base + s.step * bought;
  }

  // 魔力（技に使う）。敵に当てる・倒す・紫晶を拾うとたまる
  const MP_GAIN = { hit: 3, kill: 5, gem: 4, crystal: 100 };
  function gainMp(mp, max, event) {
    return Math.max(0, Math.min(max, mp + (MP_GAIN[event] || 0)));
  }

  // 敵を倒したときの経験値
  const EXP = { kiri: 4, hibana: 6, ishi: 9, crystal: 20 };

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

  function groundAt(solids, x, y) {
    return solids.some((s) => x >= s.x && x <= s.x + s.w && Math.abs(s.y - y) < 2);
  }

  // 跳んだときの最高点の高さと、走って届く横の距離（levels のテスト用）
  function jumpReach() {
    const up = (PHYS.jump * PHYS.jump) / (2 * PHYS.g);
    const air = (2 * PHYS.jump) / PHYS.g;
    return { up, across: air * PHYS.run };
  }

  // ---------- 保存 ----------
  // タイトルで選べる主人公（index.html の選ぶ欄と同じ並び）
  const HEROES = ['momiji', 'rin'];
  // hero はタイトルで選んだ主人公。進行や強化はみんなで共有する。
  function defaultSave() {
    return { v: 1, hero: 'momiji', stage: 0, lv: 1, exp: 0, gems: 0, upHp: 0, upAtk: 0, best: 0, cleared: 0, mute: false };
  }

  const intIn = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

  function loadSave(raw, stageCount) {
    const s = defaultSave();
    let d = null;
    try { d = typeof raw === 'string' ? JSON.parse(raw) : null; } catch (e) { d = null; }
    if (!d || typeof d !== 'object' || Array.isArray(d)) return s;
    if (HEROES.includes(d.hero)) s.hero = d.hero;
    if (intIn(d.stage, 0, stageCount - 1)) s.stage = d.stage;
    if (intIn(d.lv, 1, LV_MAX)) s.lv = d.lv;
    if (intIn(d.exp, 0, expNeed(s.lv) - 1)) s.exp = d.exp;
    if (intIn(d.gems, 0, 99999)) s.gems = d.gems;
    if (intIn(d.upHp, 0, SHOP.hp.max)) s.upHp = d.upHp;
    if (intIn(d.upAtk, 0, SHOP.atk.max)) s.upAtk = d.upAtk;
    if (intIn(d.best, 0, 99999)) s.best = d.best;
    if (intIn(d.cleared, 0, 9999)) s.cleared = d.cleared;
    s.mute = d.mute === true;
    return s;
  }

  // 小さな決まった乱数（背景の木や星を毎回同じ並びにする）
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

  // motion.webp の 3 段は歩き・走り・跳び。膝をたたんだときにも腰の高さを保つため、靴底の余白を残す。
  const MOTION = { cell: 160, columns: 8, originY: 156, step: 38.4, landing: 9, artH: 150 };

  // 時間だけで送ると、加速中や壁に押し付けたときに足だけが先へ進む。
  // 歩きと走りで左右の接地の位置を共有し、途中で切り替えても同じ脚を続ける。
  function strideFrame(distance, running) {
    const phase = (distance / MOTION.step) % 2;
    const foot = Math.floor(phase);
    const t = phase - foot;
    // 走りの蹴り出しは短くし、次の接地まで両足が地面から離れる時間をとる。
    const pose = running ? (t < 0.28 ? 0 : t < 0.6 ? 1 : t < 0.74 ? 2 : 3) : Math.floor(t * 4);
    return (running ? 8 : 0) + foot * 4 + pose;
  }

  // ボタンを離すと上昇時間が短くなるので、経過時間ではなく実際の縦速度で頂点を合わせる。
  function jumpFrame(vy, jumping) {
    if (!jumping) return vy < 3 ? 20 : 21;
    if (vy < -7) return 16;
    if (vy < -4) return 17;
    if (vy < -1.5) return 18;
    if (vy < 1.5) return 19;
    return vy < 4.5 ? 20 : 21;
  }

  function landingFrame(remaining, moving) {
    const t = MOTION.landing - remaining;
    if (remaining <= 0 || (moving && t >= 3)) return null;
    if (moving || t < 2 || t >= 6) return 22;
    return 23;
  }

  // 止まっているときの姿。少しのあいだは素材の向き替えの、力を抜いた横向きの立ち姿。
  // しばらく止まっていると、向き替えのこまでこちらへ向き、立ち絵に近い正面の姿で待つ（2026-12-27 本人「静止中は立ち絵に近い形で表示も」）
  const STAND = { turnAfter: 60, perFrame: 5, front: 4 };
  // front は主人公ごとに替えられる（向き替えのこまの中で、正面に近く両足のついたこまが主人公ごとに違うため）
  function standFrame(idleT, front) {
    const last = front == null ? STAND.front : front;
    if (idleT < STAND.turnAfter) return 0;
    return Math.min(last, 1 + Math.floor((idleT - STAND.turnAfter) / STAND.perFrame));
  }

  // 移動・攻撃の向きは入力した瞬間に変える。描画だけが元の向きから斜め、正面、逆向きと進む。
  // 折り返したときは途中から逆再生する。正面で待っていた場合も横顔からやり直さない。
  function nextTurn(turn, from, facing, idleT, moving) {
    if (!turn) {
      const stand = standFrame(idleT);
      if (from === facing && !(moving && stand)) return null;
      turn = { from, step: stand * 2 + (from === facing ? 0 : 1) };
    }
    const step = turn.step + (turn.from === facing ? -1 : 1);
    if (step < 2 || step >= 14) return null;
    return { from: turn.from, step, frame: Math.floor(step / 2) };
  }

  // 勝利の最後に元からある40刻みを使う。クリア画面とボスの会話の時刻は同じ。
  function victoryFrame(t) {
    return t < 0 ? null : Math.min(STAND.front, 1 + Math.floor(t / 4));
  }

  // 60 Hzの更新でのみ進める。重心と呼吸の周期をずらし、毛先と布は別々のばねで追わせる。
  function idleMotion(t, prev) {
    if (!t) return null;
    const breath = Math.sin(t * Math.PI / 92);
    const shift = Math.sin(t * Math.PI / 141);
    const ease = Math.min(t / 22, 1);
    const drive = ease * (shift + 0.52 * breath);
    const spring = (part, stiffness, drag) => {
      const { pos, v } = part || { pos: 0, v: 0 };
      const speed = (v + (drive - pos) * stiffness) * drag;
      return { pos: pos + speed, v: speed };
    };
    return {
      lift: 1.45 * breath * ease, lean: 0.013 * shift * ease,
      hair: spring(prev?.hair, 0.018, 0.84), hem: spring(prev?.hem, 0.032, 0.8),
    };
  }

  // コマンド技（下 → 前 → 攻）。downAgo は下を離してからの刻み（押したままなら 0）、dir は今の左右、facing は向き。
  // 下を離して前に倒してから少しのうちだけ受け付ける。
  // Why not 下を押したままの前（斜め下）でも出す: スティックを斜め下に倒したしゃがみ攻撃が、いつもコマンド技に化けてしまう
  const COMMAND = { within: 12 };
  function isCommand(downAgo, dir, facing) {
    return dir !== 0 && dir === facing && downAgo >= 1 && downAgo <= COMMAND.within;
  }

  // 続けて当てた回数（格闘ゲームの「〇 HIT」）。最後に当ててから gap 刻みのうちに当てると続く
  const COMBO = { gap: 50, show: 2 };
  function comboAfterHit(prev, lastHitT, now) {
    return prev > 0 && now - lastHitT <= COMBO.gap ? prev + 1 : 1;
  }

  // 正面から受けた攻撃を、しゃがんで構えていれば防ぐ。fromX は当てたものの位置。防いだら残る痛さ（端数は切り捨て）
  function guardedDamage(dmg, crouching, facing, x, fromX) {
    const front = (fromX - x) * facing >= 0;
    return crouching && front ? Math.floor(dmg / 2) : dmg;
  }

  // 画面のスティック。指を置いた所からのずれ（点）を、左右・下・走るに直す。
  // 少し倒すと歩き、大きく倒すと走る。下は、横より下に大きく倒したときだけ（歩きながら降りてしまわないように）
  const STICK = { radius: 40, dead: 0.28, run: 0.75, down: 0.55 };
  function stickInput(dx, dy) {
    const len = Math.hypot(dx, dy);
    const k = len > STICK.radius ? STICK.radius / len : 1;
    const nx = (dx * k) / STICK.radius;
    const ny = (dy * k) / STICK.radius;
    const ax = Math.abs(nx);
    return {
      nx, ny,
      left: nx <= -STICK.dead,
      right: nx >= STICK.dead,
      down: ny >= STICK.down && ny > ax,
      run: ax >= STICK.run,
    };
  }

  const API = {
    kickPath, finishShot, nextTurn, victoryFrame, idleMotion,
    VIEW, PHYS, HEROES, ART_H, DRAW_H, DRAW_S, BODY_K, HURT, STAND, standFrame, COMMAND, isCommand, COMBO, comboAfterHit, guardedDamage, ATTACKS, kneeClip, KNEE_HOP, KNEE_COST, GHOST, ghostAlpha, swingOf, CHAIN_ORDER, CHAIN, AIR_KICK, LV_MAX, UNLOCK, SKILL_COST, SHOP, MP_GAIN, EXP,
    clipLength, seqIndexAt, eventTimes, nextAttack, hitBox, overlap, expNeed, statsFor, gainExp, learnedAt, shopCost, gainMp,
    moveBody, groundAt, jumpReach, defaultSave, loadSave, rng, MOTION, SWEEP, strideFrame, jumpFrame, landingFrame, STICK, stickInput,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else Object.assign((window.Kagari = window.Kagari || {}), API);
})();
