// 斜め撃ち・片膝の遮蔽・装填と反動。画面は 480×270、関節は絵ごとの原寸で扱う。
(function () {
  'use strict';

  const X = 67, Y = 242, DROP = 152;
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

  function model(rig, data, frames = {}) {
    const { muzzle, barrel, chamber } = data;
    const [x, y] = rig.part('gun').pivot;
    const angle = Math.atan2(muzzle[1] - barrel[1], muzzle[0] - barrel[0]);
    const cross = Math.cos(angle) * (muzzle[1] - y) - Math.sin(angle) * (muzzle[0] - x);
    return { rig, frames, poses: data.poses, palm: data.palm, muzzle, chamber, angle, cross, rate: data.breathPerMinute, decay: data.recoilDecay || 16, scale: data.scale };
  }

  function fallback(U, H, hero) {
    const rin = hero === 'rin';
    return model(H.buildRig(U, hero), {
      muzzle: rin ? [398, 255] : [380, 281], barrel: [340, 336],
      chamber: rin ? [384, 274] : [373, 290], scale: 0.42, breathPerMinute: 16,
    });
  }

  // 絵を一度に全部展開すると、透明部分だけでも 1 人あたり約 90 MB を使う。
  // 2 枚ずつ読み、切り詰めに使う大きなキャンバスも 1 枚だけにする。
  async function load(U, hero) {
    const base = 'assets/rig/' + hero + '/';
    const response = await fetch(base + 'rig.json');
    if (!response.ok) throw new Error('部位の表を取得できません');
    const data = await response.json();
    const points = [data.muzzle, data.barrel, data.chamber, data.palm];
    const names = ['cover', 'ready', 'reload'];
    if (U.validateManifest(data).length || data.canvas[0] !== 1024 || data.canvas[1] !== 1434 ||
        !(data.scale > 0 && data.scale <= 1) || !points.every((p) => Array.isArray(p) && p.length === 2 && p.every((n, i) => Number.isFinite(n) && n >= 0 && n < data.canvas[i])) ||
        !['body', 'head', 'hair_top', 'arm_l', 'arm_r', 'hand_r', 'gun'].every((id) => data.parts.some((p) => p.id === id))) {
      throw new Error('部位の表が不正です');
    }
    const [w, h] = data.canvas;
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const g = cv.getContext('2d', { willReadFrequently: true });
    const images = {};
    const files = data.parts.map((p) => p.file);
    async function worker() {
      while (files.length) {
        const file = files.shift();
        const image = await U.loadImage(base + file);
        if (image.width !== w || image.height !== h) throw new Error('部位の大きさが違います');
        g.clearRect(0, 0, w, h);
        g.drawImage(image, 0, 0);
        const box = U.alphaBounds(g.getImageData(0, 0, w, h).data, w, h);
        if (!box) throw new Error('部位の絵が空です');
        const img = document.createElement('canvas');
        img.width = box.w;
        img.height = box.h;
        img.getContext('2d').drawImage(cv, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
        images[file] = { img, x: box.x, y: box.y };
      }
    }
    await Promise.all([worker(), worker()]);
    cv.width = cv.height = 0;
    const frames = {};
    for (const name of names) {
      const def = data.poses && data.poses[name];
      if (!def || def.file !== name + '.webp' || !Number.isFinite(def.left) ||
          !(def.scale > 0 && def.scale <= 1) || !Number.isFinite(def.base)) throw new Error('姿勢の表が不正です');
      const image = await U.loadImage(base + def.file);
      if (def.base <= 0 || def.base > image.height || ![def.muzzle, def.chamber].every((v) =>
        Array.isArray(v) && v.length === 2 && v[0] >= 0 && v[0] < image.width && v[1] >= 0 && v[1] < image.height)) {
        throw new Error('姿勢の座標が不正です');
      }
      frames[name] = splitLocks(image, def.hair);
    }
    return model(U.fromManifest(data, images), data, frames);
  }

  // 手・膝・銃が重なる原画はそのまま使い、輪郭から外に出た毛先だけを切り分ける。
  // 根元を重ねておくと、風で傾いても肩との間にすき間が開かない。
  function splitLocks(image, hair) {
    if (!hair) return { body: image };
    const [root, ...edge] = hair;
    function layer(isHair) {
      const out = document.createElement('canvas');
      out.width = image.width;
      out.height = image.height;
      const ctx = out.getContext('2d');
      ctx.beginPath();
      if (!isHair) ctx.rect(0, 0, out.width, out.height);
      ctx.moveTo(0, 0);
      for (const [x, y] of edge) ctx.lineTo(x + (isHair ? 5 : -5), y);
      ctx.lineTo(0, edge[edge.length - 1][1]);
      ctx.closePath();
      ctx.clip('evenodd');
      ctx.drawImage(image, 0, 0);
      return out;
    }
    return { body: layer(false), hair: layer(true), root };
  }

  function pose() {
    return { stance: 'cover', cycle: 0, firedAt: -1, expo: 0, aim: null, recoil: 0, shoulder: 0, flinch: 0, stress: 0, reload: 0, drop: DROP, at: [350, 138] };
  }

  function kick(p, hero, time, point) {
    p.firedAt = time;
    p.expo = Math.max(p.expo, 0.32);
    p.at = point;
    p.recoil = Math.min(1.45, p.recoil + (hero === 'rin' ? 1.32 : 0.82));
  }

  function move(m, p, dt, action) {
    const { rig, scale } = m, st = rig.state;
    const { exposed, reload, clear, reduce, wind = 0, target } = action;
    const side = !!m.poses;
    const ease = (v, to, rate) => v + (to - v) * (1 - Math.exp(-dt * rate));
    const rising = exposed || clear;
    p.expo = reduce && side ? Number(!!rising) : ease(p.expo, rising ? 1 : 0, rising ? 22 : 13);
    p.shoulder = ease(p.shoulder, p.recoil, 18);
    p.recoil *= Math.exp(-dt * m.decay);
    p.flinch *= Math.exp(-dt * 6);
    p.stress = Math.max(0, p.stress - dt * 0.12);
    p.reload = ease(p.reload, reload && !clear ? 1 : 0, 10);
    if (target) p.at = target;
    // 膝とブーツが動かないよう、姿勢を変える間も足元は同じ地面に置く。
    // 通信失敗時の図形には膝の絵がないので、従来どおり石垣の下へ引く。
    p.cycle = reload && !rising ? clamp(action.progress ?? 0.5, 0, 1) : 0;
    if (!side || p.expo >= 0.74) p.stance = 'aim';
    else if (p.expo >= 0.25) p.stance = 'ready';
    else if (p.cycle >= 0.14 && p.cycle < 0.88) p.stance = 'reload';
    else p.stance = 'cover';
    p.drop = (side ? 36 : DROP) * (1 - p.expo);
    const r = p.recoil * (reduce ? 0.22 : 1), back = reduce ? 0 : p.shoulder;
    const [wx, wy] = rig.part('body').pivot;
    const lean = clamp((p.at[1] - 122) / 120, -1, 1);
    const angle = side ? (clear ? -0.34 : -0.19 + lean * 0.245) : (clear ? 0.24 : 0.53 + lean * 0.24);
    p.aim = reduce || p.aim === null ? angle : ease(p.aim, angle, 22);
    st.scale = scale;
    st.x = X - wx * scale + p.expo * 5 - 3 * p.flinch;
    st.y = (side ? 193 : Y) - wy * scale + 2 * p.flinch;
    st.breathPerMinute = m.rate + 14 * p.stress;
    st.breathAmount = st.idleAmount = reduce ? 0 : 1;
    st.wind = reduce ? [0, 0] : [wind - 0.65 * back, 0];
    st.offsets = {
      body: { y: 2 * back / scale, rot: (side ? 0.112 : 0.038) * p.expo - 0.037 * back + 0.08 * p.flinch },
      arm_l: { rot: -0.09 * p.reload + 0.035 * p.flinch + 0.04 * back },
      arm_r: { rot: p.aim - (side ? 0.068 : 0.13) * r + (side ? 0 : 0.33 * p.reload), x: -2.1 * r / scale, y: -1.4 * back / scale },
      head: { rot: clear ? -0.15 : (side ? -0.07 : 0) - 0.054 * back + 0.07 * p.flinch + 0.07 * lean * p.expo,
        y: (2 * p.flinch - back) / scale },
    };
    rig.update(dt);
    if (reduce) rig.resetPhysics();

    // 先に肩と手の位置を解き、握りから銃身までの偏りを補正して手首で残りの角度を合わせる。
    const hand = rig.part('gun').world;
    const dx = Math.max(1, p.at[0] - hand[4]), dy = p.at[1] - hand[5] - p.drop;
    const offset = Math.asin(clamp(m.cross * scale / Math.hypot(dx, dy), -1, 1));
    const aim = Math.atan2(dy, dx) - offset - m.angle - Math.atan2(hand[1], hand[0]);
    const turn = clear ? 0.08 : side ? clamp(aim, -0.74, 0.88) - 0.105 * r
      : clamp(aim, -0.6, 0.78) * p.expo + 0.48 * (1 - p.expo) - 0.11 * r;
    st.offsets.gun = { rot: turn };
    if (side) {
      st.offsets.hand_r = { rot: turn };
      // 反動や呼吸で肩が動いても、石垣に添えた手のひらは同じ位置に残す。
      const arm = rig.part('arm_l');
      const [x, y] = rig.sheetPoint('arm_l', ...m.palm);
      const fromX = x - arm.world[4], fromY = y - arm.world[5];
      const toX = 151 - arm.world[4], toY = 226 - p.drop - arm.world[5];
      const rot = Math.atan2(toY, toX) - Math.atan2(fromY, fromX);
      const ratio = Math.hypot(toX, toY) / Math.hypot(fromX, fromY);
      st.offsets.arm_l = { rot: st.offsets.arm_l.rot + rot, sx: ratio, sy: ratio };
    }
    rig.solve();
  }

  function point(m, p, part, xy) {
    const v = m.rig.sheetPoint(part, ...xy);
    return [v[0], v[1] + p.drop];
  }

  // 膝をついた原画の表示位置と、発光・弾道に使う位置を同じ式で計算する。
  function frame(m, p) {
    if (!m.poses || p.stance === 'aim') return null;
    const def = m.poses[p.stance], st = m.rig.state;
    const breath = st.breath * st.breathAmount;
    const lift = p.stance === 'ready' ? (p.expo - 0.5) * 0.14 : 0;
    const press = p.stance === 'reload' ? Math.sin(p.cycle * Math.PI) * st.idleAmount : 0;
    const sx = def.scale, sy = sx * (1 + lift + 0.009 * breath - 0.016 * press);
    const x = def.left - 2 * p.flinch, y = 267 - def.base * sy;
    const project = ([u, v]) => [x + u * sx, y + v * sy];
    const sway = st.idleAmount ? 0.017 * Math.sin(3.6 * st.time) + 0.024 * st.wind[0] : 0;
    const cartridge = def.cartridge ? project(def.cartridge) : null;
    return { x, y, sx, sy, sway, cartridge, muzzle: project(def.muzzle), chamber: project(def.chamber) };
  }

  function draw(g, m, p, k, ox, oy) {
    const view = frame(m, p);
    if (view) {
      g.save();
      g.translate(view.x, view.y);
      g.scale(view.sx, view.sy);
      const { body, hair, root } = m.frames[p.stance];
      if (hair) {
        g.save();
        g.translate(...root);
        g.rotate(view.sway);
        g.drawImage(hair, -root[0], -root[1]);
        g.restore();
      }
      g.drawImage(body, 0, 0);
      g.restore();
      return view;
    }
    m.rig.draw(g, [k, 0, 0, k, ox * k, (oy + p.drop) * k]);
    return { muzzle: point(m, p, 'gun', m.muzzle), chamber: point(m, p, 'gun', m.chamber) };
  }

  const api = { X, model, load, fallback, pose, kick, move, point, frame, draw };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.KUShooter = api;
})();
