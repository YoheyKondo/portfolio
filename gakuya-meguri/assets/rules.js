// ガクヤメグリ: 遊びの決まり（画面を持たない部分）。部屋の読み込み、地形との当たり、箱の押し引き、
// 連続攻撃の受付、扉の鍵、保存の読み込み。game.js が使い、tests/ のテストが確かめる。
(function () {
  'use strict';

  const T = 16; // 1 マスの大きさ（ゲーム画面の点）
  const ROOM_H = 12;
  const EXIT_ROWS = [7, 8, 9, 10]; // 左右の出口に使う行

  // 跳ぶ高さ: 1 段で約 52 点（3 マス強）、ソラの 2 段目を足して約 91 点（5 マス強）。
  // 地形はこの高さで作っている（map.js の 5 マス目の棚は、箱に乗らないと届かない）
  const PHYS = {
    g: 0.32,
    maxFall: 6,
    walk: 1.6,
    jump: -5.8,
    jump2: -5.0,
    push: 0.7, // 箱を押す・引くときの速さ
  };

  const FACES = ['normal', 'smile', 'joy', 'surprise', 'think', 'serious', 'troubled', 'wink'];

  // facing: シートのドットがどちらを向いて描かれているか（1 = 右、-1 = 左）。描くときに向きをそろえる。
  // 走りと攻撃のこまで、手を伸ばしている側を前とみなした
  const CHARS = {
    sora: {
      name: 'ソラ',
      full: '月乃 ソラ',
      yomi: 'つきの そら',
      tag: '青い衣装',
      facing: -1,
      jumps: 2,
      skill: 'star',
      skillName: 'ステップスター',
      skillText: 'くるりと回って星を散らし、まわりの影をまとめて打つ',
      trait: '2 段ジャンプで、高い所まで届く',
    },
    kanade: {
      name: 'カナデ',
      full: '黒瀬 カナデ',
      yomi: 'くろせ かなで',
      tag: '黒い衣装',
      facing: 1,
      jumps: 1,
      skill: 'dash',
      skillName: 'ダッシュブレイク',
      skillText: '前へ突進して、ひびの入った壁を崩す。通り道の影も打つ',
      trait: '箱を押す・引くのが速い',
    },
    akari: {
      name: 'アカリ',
      full: '緋村 アカリ',
      yomi: 'ひむら あかり',
      tag: 'オレンジの髪',
      facing: -1,
      jumps: 1,
      skill: 'burst',
      skillName: 'ボーカルバースト',
      skillText: '声の輪を広げて、まわりの影の幕を払い、影をしびれさせる',
      trait: '攻撃の届く距離が長い',
    },
  };
  const ORDER = ['sora', 'kanade', 'akari'];

  // ---------- 部屋 ----------
  const OBJ = { b: 'box', d: 'door', k: 'item', m: 'mirror', s: 'sign', n: 'npc', e: 'dust', v: 'bat' };

  function parseRoom(id, def) {
    const h = def.map.length;
    const w = def.map[0].length;
    const grid = [];
    const room = { id, def, w, h, grid, boxes: [], doors: [], items: [], mirrors: [], signs: [], plates: [], enemies: [], npc: null };
    let di = 0;
    let ii = 0;
    let si = 0;
    for (let y = 0; y < h; y++) {
      const row = [];
      for (let x = 0; x < w; x++) {
        const c = def.map[y][x];
        const kind = OBJ[c];
        if (!kind) {
          row.push(c);
          if (c === 'P') room.plates.push({ x, y });
          continue;
        }
        row.push('.');
        if (kind === 'box') room.boxes.push({ x: x * T, y: y * T, w: T, h: T, vy: 0, home: [x, y] });
        else if (kind === 'door') room.doors.push(Object.assign({ x, y }, (def.doors || [])[di++]));
        else if (kind === 'item') { room.items.push({ x, y, kind: (def.items || [])[ii], idx: ii }); ii++; }
        else if (kind === 'sign') room.signs.push({ x, y, text: (def.signs || [])[si++] || '' });
        else if (kind === 'mirror') room.mirrors.push({ x, y });
        else if (kind === 'npc') room.npc = { x, y, id: def.npc };
        else room.enemies.push({ kind, x, y });
      }
      grid.push(row);
    }
    room.gateOpen = false;
    return room;
  }

  function tileAt(room, tx, ty) {
    if (ty < 0) return '#';
    if (ty >= room.h) return '#';
    if (tx < 0 || tx >= room.w) {
      const side = tx < 0 ? 'left' : 'right';
      return room.def[side] && EXIT_ROWS.includes(ty) ? '.' : '#';
    }
    return room.grid[ty][tx];
  }

  // 体を止める地形か。= は上から乗るときだけ別に扱う
  function blocks(room, c) {
    if (c === '#' || c === 'X' || c === 'C') return true;
    if (c === 'G') return !room.gateOpen;
    return false;
  }

  function overlaps(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  // rect が重なる地形のうち、体を止めるものがあるか。solids は箱など、地形と同じく止める物
  function hitsSolid(room, r, solids, self) {
    const x0 = Math.floor(r.x / T);
    const x1 = Math.floor((r.x + r.w - 0.001) / T);
    const y0 = Math.floor(r.y / T);
    const y1 = Math.floor((r.y + r.h - 0.001) / T);
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) if (blocks(room, tileAt(room, tx, ty))) return true;
    }
    if (solids) for (const s of solids) if (s !== self && !s.gone && overlaps(r, s)) return true;
    return false;
  }

  // 横に動かす。止まったら false（止まる所までは細かく詰めて、すき間を残さない）
  function moveX(room, body, dx, solids) {
    if (!dx) return true;
    const step = Math.sign(dx);
    let left = Math.abs(dx);
    const blockedAt = (x) => hitsSolid(room, { x, y: body.y, w: body.w, h: body.h }, solids, body);
    while (left > 0) {
      const d = Math.min(1, left) * step;
      if (blockedAt(body.x + d)) {
        for (let f = Math.abs(d) / 2; f >= 0.06; f /= 2) if (!blockedAt(body.x + f * step)) body.x += f * step;
        return false;
      }
      body.x += d;
      left -= 1;
    }
    return true;
  }

  // 縦に動かす。床に着いたら body.onGround を立てる。dropThrough のときは板（=）を抜ける
  function moveY(room, body, dy, solids, dropThrough) {
    body.onGround = false;
    if (!dy) dy = 0.01;
    const step = Math.sign(dy);
    let left = Math.abs(dy);
    const blockedAt = (y) => {
      const next = { x: body.x, y, w: body.w, h: body.h };
      if (hitsSolid(room, next, solids, body)) return true;
      if (step < 0 || dropThrough) return false;
      // 板は、足が板の上の辺をまたいだときだけ止める
      const footPrev = body.y + body.h;
      const footNext = y + body.h;
      const ty = Math.floor((footNext - 0.001) / T);
      if (!(footPrev <= ty * T + 0.001 && footNext > ty * T)) return false;
      const x0 = Math.floor(body.x / T);
      const x1 = Math.floor((body.x + body.w - 0.001) / T);
      for (let tx = x0; tx <= x1; tx++) if (tileAt(room, tx, ty) === '=') return true;
      return false;
    };
    while (left > 0) {
      const d = Math.min(1, left) * step;
      if (blockedAt(body.y + d)) {
        for (let f = Math.abs(d) / 2; f >= 0.06; f /= 2) if (!blockedAt(body.y + f * step)) body.y += f * step;
        // 床の上の辺にぴったり合わせる（少しずつ沈んだり浮いたりしないように）
        if (step > 0) {
          const foot = body.y + body.h;
          const snap = Math.round(foot) - foot;
          if (Math.abs(snap) < 0.1 && !blockedAt(body.y + snap)) body.y += snap;
          body.onGround = true;
        }
        body.vy = 0;
        return false;
      }
      body.y += d;
      left -= 1;
    }
    return true;
  }

  // 箱を横へ dx 動かす（押す・引く）。乗っている箱は動かさない。動いた量を返す
  function slideBox(room, box, dx, solids) {
    const before = box.x;
    moveX(room, box, dx, solids);
    return box.x - before;
  }

  // 踏み板の上に箱か体が乗っているか（格子が開く）
  function platePressed(room, bodies) {
    for (const p of room.plates) {
      const r = { x: p.x * T + 3, y: p.y * T + T - 2, w: T - 6, h: 2 };
      for (const b of bodies) if (!b.gone && overlaps(r, b)) return true;
    }
    return false;
  }

  // 円（cx, cy, r）にかかる、払える地形 ch のマスを返す（アカリの声の輪・カナデの突進で使う）
  function tilesInCircle(room, cx, cy, r, ch) {
    const out = [];
    const x0 = Math.max(0, Math.floor((cx - r) / T));
    const x1 = Math.min(room.w - 1, Math.floor((cx + r) / T));
    const y0 = Math.max(0, Math.floor((cy - r) / T));
    const y1 = Math.min(room.h - 1, Math.floor((cy + r) / T));
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        if (room.grid[ty][tx] !== ch) continue;
        const nx = Math.max(tx * T, Math.min(cx, tx * T + T));
        const ny = Math.max(ty * T, Math.min(cy, ty * T + T));
        if ((nx - cx) ** 2 + (ny - cy) ** 2 <= r * r) out.push([tx, ty]);
      }
    }
    return out;
  }

  // 矩形にかかる、地形 ch のマス
  function tilesInRect(room, r, ch) {
    const out = [];
    const x0 = Math.max(0, Math.floor(r.x / T));
    const x1 = Math.min(room.w - 1, Math.floor((r.x + r.w - 0.001) / T));
    const y0 = Math.max(0, Math.floor(r.y / T));
    const y1 = Math.min(room.h - 1, Math.floor((r.y + r.h - 0.001) / T));
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) if (room.grid[ty][tx] === ch) out.push([tx, ty]);
    return out;
  }

  // 崩した壁・払った幕と同じ列の、つながった同じ地形もまとめて消す（1 回の技で通れるように）
  function connected(room, tx, ty, ch) {
    const seen = new Set();
    const out = [];
    const stack = [[tx, ty]];
    while (stack.length) {
      const [x, y] = stack.pop();
      const key = x + ',' + y;
      if (seen.has(key) || x < 0 || y < 0 || x >= room.w || y >= room.h || room.grid[y][x] !== ch) continue;
      seen.add(key);
      out.push([x, y]);
      stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
    }
    return out;
  }

  // ---------- 連続攻撃 ----------
  // 前の段の受付時間（window）の間に押せば次の段へ。3 段目のあとと、間があいたときは 1 段目に戻る
  const COMBO_WINDOW = 22;
  function nextCombo(prevStep, sinceLast) {
    if (prevStep >= 1 && prevStep < 3 && sinceLast <= COMBO_WINDOW) return prevStep + 1;
    return 1;
  }

  // ---------- 扉 ----------
  // 開けられるか: 'open' / 'key'（鍵がない）/ 'shards'（欠片が 3 つない）
  function doorState(door, save) {
    if (door.lock === 'key' && !save.flags['item:storage:0']) return 'key';
    if (door.lock === 'shards' && shardCount(save) < 3) return 'shards';
    return 'open';
  }

  function shardCount(save) {
    return ['item:storage:1', 'item:balcony:0', 'item:naraku:0'].filter((k) => save.flags[k]).length;
  }

  // ---------- 表情 ----------
  // 今の様子から、上に出す顔を選ぶ（会話中は会話の表情が優先）
  function pickFace(s) {
    if (s.down) return 'troubled';
    if (s.hurt) return 'surprise';
    if (s.got) return 'joy';
    if (s.skill) return 'serious';
    if (s.kill) return 'wink';
    if (s.hp <= 2) return 'troubled';
    if (s.idle > 300) return 'think';
    return 'normal';
  }

  // ---------- 保存 ----------
  const MAX_HP = 6;
  function defaultSave() {
    return { v: 1, room: 'lobby', mirror: -1, joined: ['sora'], flags: {}, muted: false, cleared: false, started: false };
  }

  // 保存値の形を確かめる。違えば既定値に戻す（壊れた保存値で画面が出なくならないように）
  function loadSave(raw, rooms) {
    const d = defaultSave();
    let o = null;
    try { o = typeof raw === 'string' ? JSON.parse(raw) : null; } catch (e) { o = null; }
    if (!o || typeof o !== 'object' || o.v !== 1) return d;
    if (typeof o.room === 'string' && rooms && rooms[o.room] && !rooms[o.room].boss) d.room = o.room;
    if (Number.isInteger(o.mirror) && o.mirror >= -1 && o.mirror < 8) d.mirror = o.mirror;
    if (Array.isArray(o.joined)) {
      // 版 3 までの保存は、シートに書かれた名前から取った呼び名で仲間を覚えていた（名前を架空のものに替えた）
      const OLD = { mio: 'sora', suzu: 'kanade', rin: 'akari' };
      const ids = o.joined.map((id) => OLD[id] || id);
      d.joined = ORDER.filter((id) => id === 'sora' || ids.includes(id));
    }
    if (o.flags && typeof o.flags === 'object' && !Array.isArray(o.flags)) {
      for (const [k, v] of Object.entries(o.flags)) if (typeof k === 'string' && k.length < 60 && v === true) d.flags[k] = true;
    }
    d.muted = o.muted === true;
    d.cleared = o.cleared === true;
    d.started = o.started === true;
    return d;
  }

  const api = {
    T, ROOM_H, EXIT_ROWS, PHYS, FACES, CHARS, ORDER, MAX_HP, COMBO_WINDOW,
    parseRoom, tileAt, blocks, overlaps, hitsSolid, moveX, moveY, slideBox, platePressed,
    tilesInCircle, tilesInRect, connected, nextCombo, doorState, shardCount, pickFace, defaultSave, loadSave,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else Object.assign(window.Gakuya = window.Gakuya || {}, api);
})();
