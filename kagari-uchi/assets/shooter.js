// 背面の素材と銃の向き、反動。画面は 480×270、関節は絵ごとの原寸で扱う。
(function () {
  'use strict';

  const X = 67, Y = 242, DROP = 152;
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

  function model(rig, data) {
    const { muzzle, barrel, chamber } = data;
    const [x, y] = rig.part('gun').pivot;
    const angle = Math.atan2(muzzle[1] - barrel[1], muzzle[0] - barrel[0]);
    const cross = Math.cos(angle) * (muzzle[1] - y) - Math.sin(angle) * (muzzle[0] - x);
    return { rig, muzzle, chamber, angle, cross, rate: data.breathPerMinute, decay: data.recoilDecay || 16, scale: data.scale };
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
    const points = [data.muzzle, data.barrel, data.chamber];
    if (U.validateManifest(data).length || data.canvas[0] !== 1024 || data.canvas[1] !== 1434 ||
        !(data.scale > 0 && data.scale <= 1) || !points.every((p) => Array.isArray(p) && p.length === 2 && p.every((n, i) => Number.isFinite(n) && n >= 0 && n < data.canvas[i])) ||
        !['body', 'head', 'hair_top', 'arm_r', 'gun'].every((id) => data.parts.some((p) => p.id === id))) {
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
    return model(U.fromManifest(data, images), data);
  }

  function pose() {
    return { firedAt: -1, expo: 0, aim: 0.56, recoil: 0, shoulder: 0, flinch: 0, stress: 0, reload: 0, drop: DROP, at: [350, 138] };
  }

  function kick(p, hero, time, point) {
    p.firedAt = time;
    p.expo = Math.max(p.expo, 0.32);
    p.at = point;
    p.recoil = Math.min(1.45, p.recoil + (hero === 'rin' ? 1.32 : 0.82));
  }

  function move(m, p, dt, action) {
    const { rig, scale } = m, st = rig.state;
    const { exposed, reload, clear, reduce, wind, target } = action;
    const ease = (v, to, rate) => v + (to - v) * (1 - Math.exp(-dt * rate));
    p.expo = ease(p.expo, exposed || clear ? 1 : 0, exposed ? 25 : 15);
    p.shoulder = ease(p.shoulder, p.recoil, 18);
    p.recoil *= Math.exp(-dt * m.decay);
    p.flinch *= Math.exp(-dt * 6);
    p.stress = Math.max(0, p.stress - dt * 0.12);
    p.reload = ease(p.reload, reload && !clear ? 1 : 0, 10);
    if (target) p.at = target;
    // 掩蔽の大きな上下移動を房の物理計算に加えると毛先が頭を追い越す。描画時だけ足す。
    p.drop = DROP * (1 - p.expo);
    const r = p.recoil * (reduce ? 0.22 : 1), back = reduce ? 0 : p.shoulder;
    const [wx, wy] = rig.part('body').pivot;
    const lean = clamp((p.at[1] - 122) / 120, -1, 1);
    p.aim = ease(p.aim, clear ? 0.24 : 0.53 + lean * 0.24, 17);
    st.scale = scale;
    st.x = X - wx * scale + p.expo * 5 - 3 * p.flinch;
    st.y = Y - wy * scale + 2 * p.flinch;
    st.breathPerMinute = m.rate + 14 * p.stress;
    st.breathAmount = st.idleAmount = reduce ? 0 : 1;
    st.wind = reduce ? [0, 0] : [wind - 0.65 * back, 0];
    st.offsets = {
      body: { y: 2 * back / scale, rot: 0.038 * p.expo - 0.037 * back + 0.08 * p.flinch },
      arm_l: { rot: -0.09 * p.reload + 0.035 * p.flinch + 0.04 * back },
      arm_r: { rot: p.aim - 0.13 * r + 0.33 * p.reload, x: -2.1 * r / scale, y: -1.4 * back / scale },
      head: { rot: clear ? -0.098 : -0.054 * back + 0.07 * p.flinch + 0.07 * lean * p.expo,
        y: (2 * p.flinch - back) / scale },
    };
    rig.update(dt);
    if (reduce) rig.resetPhysics();

    // 先に肩と手の位置を解き、握りから銃身までの偏りを補正して手首で残りの角度を合わせる。
    const hand = rig.part('gun').world;
    const dx = Math.max(1, p.at[0] - hand[4]), dy = p.at[1] - hand[5] - p.drop;
    const offset = Math.asin(clamp(m.cross * scale / Math.hypot(dx, dy), -1, 1));
    const aim = Math.atan2(dy, dx) - offset - m.angle - Math.atan2(hand[1], hand[0]);
    const turn = clear ? 0.08 : clamp(aim, -0.6, 0.78) * p.expo + 0.48 * (1 - p.expo) - 0.11 * r;
    st.offsets.gun = { rot: turn };
    rig.solve();
  }

  function point(m, p, part, xy) {
    const v = m.rig.sheetPoint(part, ...xy);
    return [v[0], v[1] + p.drop];
  }

  const api = { X, model, load, fallback, pose, kick, move, point };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.KUShooter = api;
})();
