// 斜め後ろからの射撃・片膝の遮蔽・装填と反動。画面は 480×270、関節は絵ごとの原寸で扱う。
(function () {
  'use strict';

  const X = 67, Y = 242, DROP = 152;
  const B = typeof module !== 'undefined' && module.exports ? require('./stance.js') : window.KUStance;
  const Batch = typeof module !== 'undefined' && module.exports ? require('./batch.js') : window.KUBatch;
  const STANCES = ['cover', 'sweep', 'draw', 'lift', 'ready', 'lean', 'turn', 'press', 'plant', 'drive', 'push', 'extend', 'stride', 'height', 'brace', 'align', 'square', 'aim'];
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

  const smooth = (x) => {
    const t = clamp(x, 0, 1);
    return t * t * (3 - 2 * t);
  };

  // 分割線の両側で別々に絵を動かすと、柄や編み目が切れる。
  // 原画上の点と変形後の点を対で持ち、縫い目と髪の根元を共有する。
  function grid(xs, ys) {
    const src = ys.flatMap((y) => xs.map((x) => [x, y]));
    return { cols: xs.length - 1, rows: ys.length - 1, src, dst: src.map((v) => v.slice()) };
  }

  function material(part) {
    const [, , w, h, x, y] = part.rect;
    const end = x + w, bottom = y + h;
    const { seam, side, top, peak, hem, fall } = part.cloth;
    if (!(x < seam && seam < side && side <= end && y < top && top < peak && peak < hem && hem < bottom && fall > 0 && fall < (hem - peak) / 3)) {
      throw new Error('衣装の固定位置が不正です');
    }
    const mesh = grid([x, seam, seam + (side - seam) * 0.36, seam + (side - seam) * 0.73, end],
      [y, top, top + (peak - top) * 0.42, peak, peak + (hem - peak) * 0.55, hem, bottom]);
    mesh.startCol = mesh.startRow = 1;
    mesh.endRow = mesh.rows - 1;
    const weights = mesh.src.map(([u, v]) => {
      const across = smooth((u - seam) / (side - seam));
      const tension = smooth((v - top) / (peak - top)) * smooth((hem - v) / (hem - peak));
      return across * tension;
    });
    const delay = mesh.src.map(([, v]) => smooth((v - top) / (hem - top)));
    // 側面を内側へ圧縮すると、山の上下に少し逃げる。切り替え線と上下の端では両方ゼロ。
    const spread = mesh.src.map(([, v], i) => (v - peak) * weights[i] * 0.72);
    return { mesh, weights, delay, fall, width: side - seam, spread };
  }

  const WAVES = 8, DELAY = 2;

  function lock(part) {
    const [, , w, h, x, y] = part.rect, { top, tip, axis, slope, gain, twist, lag } = part.flow;
    if (!(y < top && top < tip && tip <= y + h && x < axis && axis < x + w && slope >= 0 && slope < 1 &&
        gain > 0 && gain < 2 && twist > 0 && twist <= 1 && Number.isInteger(lag) && lag >= 0 && lag <= DELAY && part.parent === 'head')) {
      throw new Error('毛束の支点が不正です');
    }
    const rows = [y, top];
    for (let i = 1; i < WAVES; i++) rows.push(top + (tip - top) * i / WAVES);
    rows.push(y + h);
    const cols = w > 160 ? 2 : 1;
    const mesh = grid(Array.from({ length: cols + 1 }, (_, i) => x + w * i / cols), rows);
    mesh.startRow = 1;
    return { id: part.id, mesh, flow: part.flow };
  }

  // 上着の縁取り、格子、陰影を一緒に伸縮させる。背中・袖付け・ウエストは変位ゼロ。
  function stretch(m, amount, trailing, compression) {
    const part = m.rig.part('chest');
    const { mesh, weights, delay, fall, width, spread } = m.cloth;
    part.mesh = Math.abs(amount) + Math.abs(trailing) + Math.abs(compression) > 0.001 ? mesh : null;
    if (!part.mesh) return;
    for (let i = 0; i < mesh.src.length; i++) {
      const [x, y] = mesh.src[i];
      const pull = delay[i];
      const d = weights[i] * (amount + (trailing - amount) * pull);
      mesh.dst[i][0] = x - 3.2 * d - width * compression * weights[i];
      mesh.dst[i][1] = y + fall * d + spread[i] * compression;
    }
  }

  // 腰の支点と脚の接合線は固定する。スカートの裾と体に沿う衣装では変形する領域が異なる。
  function lowerMaterial(part, style, waist = 0.2, hem = 0.94) {
    if (!['skirt', 'fitted'].includes(style) || !(0 < waist && waist < hem && hem <= 1)) {
      throw new Error('腰部の衣装種別または裾の位置が不正です');
    }
    const [, , w, h, x, y] = part.rect;
    const skirt = style === 'skirt';
    const mesh = grid(Array.from({ length: 9 }, (_, i) => x + w * i / 8),
      Array.from({ length: 9 }, (_, i) => y + h * i / 8));
    mesh.startRow = 1;
    const nodes = mesh.src.map((_, i) => {
      const u = i % 9 / 8, v = Math.floor(i / 9) / 8;
      const depth = clamp((v - waist) / (hem - waist), 0, 1);
      // 横方向に少しずつ時差をつけ、裾の片端から反対側へ波を送る。
      if (skirt) return { weight: smooth(depth), lag: 0.06 * depth + 0.105 * u, side: 2 * u - 1 };
      // 左右の中心から外へ膨らみ、中央の縫い目と脚の境界で変位をゼロにする。
      const side = 4 * (u % 0.5) - 1;
      const weight = (1 - side * side) * smooth((v - 0.22) / 0.44) * smooth((1 - v) / 0.32);
      return { weight, side, lag: 0.026 * v + (u > 0.5 ? 0.012 : 0) };
    });
    return { mesh, nodes, weights: nodes.map(n => n.weight), style };
  }

  // フレーム数ではなく経過時間で補間。連射で前の波を途切れさせない。
  function delayed(samples, lag) {
    for (let i = 1; i < samples.length; i++) {
      const a = samples[i - 1], b = samples[i];
      if (b.age >= lag) return a.value + (b.value - a.value) * (lag - a.age) / (b.age - a.age);
    }
    return 0;
  }

  function settleLower(m, p, reduce, dt) {
    if (!m.lower) return;
    const part = m.rig.part('body'), { mesh, nodes, style } = m.lower;
    const samples = p.lowerWave;
    const drive = clamp(p.rebound * m.motion.bounce, -1, 1);
    if (reduce) samples.length = 0;
    if (!reduce && dt > 0 && (samples.length || drive)) {
      if (!samples.length) samples.push({ age: 0, value: 0 });
      for (const s of samples) s.age += dt;
      samples.unshift({ age: 0, value: drive });
      while (samples.length > 2 && samples.at(-2).age > 0.2) samples.pop();
      if (samples.every(s => Math.abs(s.value) < 0.001)) samples.length = 0;
    }
    part.mesh = samples.length ? mesh : null;
    if (!part.mesh) return;
    for (let i = 0; i < mesh.src.length; i++) {
      const [x, y] = mesh.src[i], { weight, side, lag } = nodes[i];
      const wave = delayed(samples, lag), follow = delayed(samples, lag + 0.028);
      if (style === 'skirt') {
        // 横になびくと裾が弧を描いて浮き、ひだが遅れて戻る。
        mesh.dst[i][0] = x - weight * (18 * wave + 3 * follow);
        mesh.dst[i][1] = y - weight * (6 * wave * wave + 7 * side * follow);
      } else {
        const squeeze = wave - follow;
        mesh.dst[i][0] = x + weight * (9 * side * squeeze - 3 * follow);
        mesh.dst[i][1] = y + weight * (18 * wave + 5 * follow);
      }
    }
  }

  // 襟足の二列は頭部と一緒に動く。以下は中心線の長さを保ち、順番に接線を曲げる。
  // 幅の広い髪は外側が折り重ならないよう、断面の傾きを三つ編みより小さくする。
  function bendHair(m, wave) {
    const moving = wave.some((v) => Math.abs(v) > 0.001);
    for (const { id, mesh, flow } of m.locks) {
      m.rig.part(id).mesh = moving ? mesh : null;
      if (!moving) continue;
      const stride = mesh.cols + 1;
      let x = flow.axis, y = flow.top, angle = 0;
      for (let row = 2; row <= mesh.rows; row++) {
        const i = row * stride;
        const rest = mesh.src[i][1], dy = rest - mesh.src[i - stride][1];
        const a = wave[row - 2 + flow.lag] * flow.gain * smooth((row - 1) / 4.1);
        const half = (angle + a) / 2;
        x -= dy * (Math.sin(half) + flow.slope * Math.cos(half));
        y += dy * (Math.cos(half) - flow.slope * Math.sin(half));
        angle = a;
        const center = flow.axis - flow.slope * (rest - flow.top);
        const cos = Math.cos(angle * flow.twist), sin = Math.sin(angle * flow.twist);
        for (let j = i; j < i + stride; j++) {
          const offset = mesh.src[j][0] - center;
          mesh.dst[j][0] = x + cos * offset;
          mesh.dst[j][1] = y + sin * offset;
        }
      }
    }
  }

  function model(rig, data, frames = {}) {
    const { muzzle, barrel, chamber } = data;
    const [x, y] = rig.part('gun').pivot;
    const angle = Math.atan2(muzzle[1] - barrel[1], muzzle[0] - barrel[0]);
    const cross = Math.cos(angle) * (muzzle[1] - y) - Math.sin(angle) * (muzzle[0] - x);
    const locks = data.parts?.filter((part) => part.flow).sort((a, b) => a.z - b.z).map(lock) || [];
    const cloth = data.parts ? material(data.parts.find((part) => part.id === 'chest')) : null;
    const motion = data.motion && { bounce: 1, sway: 1, coverLift: 0, coverLean: 0, hipShift: 0, lowerStyle: 'skirt', ...data.motion };
    const lower = data.parts ? lowerMaterial(data.parts.find((part) => part.id === 'body'), motion.lowerStyle, motion.waist, motion.hem) : null;
    if (cloth && !(motion?.hairStepMs >= 7 && motion.hairStepMs <= 16 &&
        motion.clothLagMs >= 8 && motion.clothLagMs <= 32 && motion.clothDecay >= 9 && motion.clothDecay <= 16)) {
      throw new Error('髪と生地の応答時間が不正です');
    }
    if (cloth && !(motion.riseMs >= 260 && motion.riseMs <= 500 && motion.returnMs >= 260 &&
        motion.returnMs <= 500 && motion.gatherMs >= 20 && motion.gatherMs <= 90)) throw new Error('姿勢の時間が不正です');
    if (cloth && !(Number.isFinite(motion.compression) && motion.compression >= 0 && motion.compression <= 0.16)) {
      throw new Error('胸元の圧縮率が不正です');
    }
    if (cloth && ![motion.bounce, motion.sway].every((v) => Number.isFinite(v) && v >= 0 && v <= 1.6)) {
      throw new Error('上下揺れまたは上半身のブレが不正です');
    }
    if (cloth && (![motion.coverLift, motion.hipShift].every((v) => Number.isFinite(v) && v >= 0 && v <= 3) ||
        !Number.isFinite(motion.coverLean) || Math.abs(motion.coverLean) > 2)) {
      throw new Error('遮蔽の呼吸または腰の移動量が不正です');
    }
    const path = data.rise ? B.plan(data) : null;
    return { rig, frames, locks, cloth, lower, motion, path, nape: data.nape, poses: data.poses, rise: data.rise, contacts: data.contacts, muzzle, chamber, angle, cross, rate: data.breathPerMinute, decay: data.recoilDecay || 16, scale: data.scale };
  }

  function fallback(U, H, hero) {
    const rin = hero === 'rin';
    return model(H.buildRig(U, hero), {
      muzzle: rin ? [398, 255] : [380, 281], barrel: [340, 336],
      chamber: rin ? [384, 274] : [373, 290], scale: 0.42, breathPerMinute: 16,
    });
  }

  // 原寸 PNG を全部展開してから余白を探すと、透明部分だけで約 90 MB。
  // 配信時に余白を除き、支点の計算には元の 1024 × 1434 の座標を使う。
  function unpack(atlas, part, canvas) {
    if (part.file !== 'atlas.webp' || !Array.isArray(part.rect) ||
        part.rect.length !== 6 || !part.rect.every((v) => Number.isInteger(v) && v >= 0)) {
      throw new Error('部位の切り出し位置が不正です');
    }
    const [u, v, w, h, x, y] = part.rect;
    if (!w || !h || u + w > atlas.width || v + h > atlas.height || x + w > canvas[0] || y + h > canvas[1]) {
      throw new Error('部位が画像の外に出ています');
    }
    const img = document.createElement('canvas');
    img.width = w;
    img.height = h;
    img.getContext('2d').drawImage(atlas, u, v, w, h, 0, 0, w, h);
    return { ...part, image: { img, x, y } };
  }

  // 設定で別の撃ち手を選んでも、部位表だけを共有して絵は展開しない。
  const tables = new Map();
  function table(hero) {
    if (!tables.has(hero)) {
      const request = fetch('assets/rig/' + hero + '/rig.json').then((response) => {
        if (!response.ok) throw new Error('部位の表を取得できません');
        return response.json();
      }).catch((err) => { tables.delete(hero); throw err; });
      tables.set(hero, request);
    }
    return tables.get(hero);
  }

  async function defaults(hero) {
    const { motion } = await table(hero);
    return { compression: motion.compression, bounce: motion.bounce ?? 1, sway: motion.sway ?? 1 };
  }

  async function load(U, hero) {
    const base = 'assets/rig/' + hero + '/';
    const data = await table(hero);
    const points = [data.muzzle, data.barrel, data.chamber];
    const names = [...STANCES.filter((id) => !['aim', 'press', 'push', 'height', 'square'].includes(id)), 'reload'];
    if (!Array.isArray(data.rise) || data.rise.length !== STANCES.length ||
        data.rise[0].at !== 0 || data.rise.at(-1).at !== 1 || !Number.isFinite(data.contacts?.support) ||
        !data.rise.every((v, i) => v.pose === STANCES[i] && [v.at, v.x, v.y, v.ground, v.footX].every(Number.isFinite) &&
          v.ground > v.y && v.footX > 0 && (v.pose !== 'aim' || v.footX === data.contacts.support) && (!i || v.at > data.rise[i - 1].at)) ||
        !['waist', 'leg_l', 'leg_r'].every((id) => Array.isArray(data.contacts?.[id]) && data.contacts[id].length === 2 && data.contacts[id].every(Number.isFinite))) {
      throw new Error('立ち上がりの表が不正です');
    }
    if (U.validateManifest(data).length || !Array.isArray(data.nape) || data.nape.length !== 2 || !data.nape.every(Number.isFinite) ||
        !data.parts.some((part) => part.flow) || !data.parts.some((part) => part.id === 'chest' && part.cloth) ||
        data.canvas[0] !== 1024 || data.canvas[1] !== 1434 ||
        !(data.scale > 0 && data.scale <= 1) || !points.every((p) => Array.isArray(p) && p.length === 2 && p.every((n, i) => Number.isFinite(n) && n >= 0 && n < data.canvas[i])) ||
        !['body', 'leg_l', 'leg_r', 'chest', 'shoulder', 'head', 'hair_top', 'arm_l', 'arm_r', 'hand_l', 'hand_r', 'gun'].every((id) => data.parts.some((p) => p.id === id))) {
      throw new Error('部位の表が不正です');
    }
    // 両手と握りを同じ座標系で回す。支え手だけが伸びる部位表は読み込まない。
    const grip = data.parts.find((p) => p.id === 'gun').pivot;
    if (!data.parts.filter((p) => ['gun', 'hand_l', 'hand_r'].includes(p.id))
      .every((p) => p.parent === 'arm_r' && p.pivot[0] === grip[0] && p.pivot[1] === grip[1])) {
      throw new Error('両手と銃の支点が一致しません');
    }
    let atlas;
    async function readRig() {
      atlas = await U.loadImage(base + 'atlas.webp');
      return U.createRig(data.parts.map((part) => unpack(atlas, part, data.canvas)), { breathPerMinute: data.breathPerMinute });
    }
    const frames = {};
    async function readPose(name) {
      const def = data.poses && data.poses[name];
      if (!def || def.file !== name + '.webp' || !Number.isFinite(def.base) || !(def.scale > 0 && def.scale <= 1) ||
          (name === 'reload' ? !Number.isFinite(def.left)
            : !Array.isArray(def.crown) || !(def.crown[1] < def.base) || !Number.isFinite(def.sole))) throw new Error('姿勢の表が不正です');
      if (def.nape && (!Array.isArray(def.nape) || def.nape.length !== 2 || !def.nape.every(Number.isFinite))) {
        throw new Error('髪の結び目が不正です');
      }
      const image = await U.loadImage(base + def.file);
      // 初めて立ち上がる瞬間に WebP の展開が集中しないよう、先読み中に済ませる。
      if (image.decode) await image.decode().catch(() => { /* 読み込み済みなら通常の描画を使う */ });
      if (def.base <= 0 || def.base > image.height || ![def.muzzle, def.chamber, def.crown || def.cartridge].every((v) =>
        Array.isArray(v) && v.length === 2 && v[0] >= 0 && v[0] < image.width && v[1] >= 0 && v[1] < image.height)) {
        throw new Error('姿勢の座標が不正です');
      }
      frames[name] = { body: image };
    }
    // 原画をすべて直列に待つと、ゲーム開始時に代替の絵が長く残る。
    async function poseWorker() {
      while (names.length) await readPose(names.shift());
    }
    const [rig] = await Promise.all([readRig(), poseWorker(), poseWorker(), poseWorker()]);
    const m = model(rig, data, frames);
    m.path.affine = U.triangleAffine;
    m.atlas = atlas;
    m.sources = new Map(data.parts.map((part) => [part.id, part]));
    // 一枚絵にも射撃時と同じ格子を描く。姿勢をまたいでも毛先の遅れを引き継ぐ。
    m.drawLocks = (ctx, view) => {
      const root = rig.sheetPoint('head', ...m.nape);
      const local = U.multiply(view, U.translate(-root[0], -root[1]));
      for (const { id } of m.locks) {
        const { image, mesh, sheet } = rig.part(id);
        const mat = U.multiply(local, sheet);
        if (mesh) U.drawGrid(ctx, image, mesh, mat);
        else {
          ctx.setTransform(...mat);
          ctx.drawImage(image.img, image.x, image.y);
        }
      }
    };
    return m;
  }

  function pose() {
    return {
      stance: 'cover', lift: 0, lower: 0, tuck: 0, riseMs: 340, finishAt: -1, cycle: 0, firedAt: -1, expo: 0, aim: null,
      recoil: 0, shoulder: 0, chest: 0, roll: 0, rollSpeed: 0, weight: 0, weightSpeed: 0, weightDelay: 0, weightKick: 0, rebound: 0, reboundSpeed: 0, lowerWave: [],
      fabric: 0, trailing: 0, squeeze: 0, pressure: 0, speed: 0, impulse: 0, locks: 0, lockSpeed: 0, lockKick: 0,
      wave: Array(WAVES + DELAY).fill(0), sight: 0, hitAge: 1, flinch: 0, stress: 0, reload: 0, drop: DROP, at: [350, 138],
    };
  }

  function kick(p, hero, time, point) {
    // 一瞬のタップでも最初の一発だけは構え切る。命中・回避・装填の時計には足さない。
    if (p.lift < 1) p.finishAt = time + ((1 - p.lift) * p.riseMs + 60 * p.tuck) / 1000 + (p.highAim ? 0.11 : 0.03);
    p.firedAt = time;
    p.expo = Math.max(p.expo, 0.32);
    p.at = point;
    // 初弾の入力は片膝の姿勢でも受ける。構え切るまでの複数発は一度分に抑える。
    const rino = hero === 'ginba_rino';
    p.impulse = rino ? 46 : hero === 'rin' ? 51 : 42;
    p.lockKick = rino ? 25 : hero === 'rin' ? 28 : 24;
    p.recoil = Math.min(1.45, p.recoil + (rino ? 0.98 : hero === 'rin' ? 1.32 : 0.82));
  }

  // 減衰振動の解析解。連射中もフレームの刻み方で振幅が変わらないようにする。
  function spring(x, v, dt, decay, freq) {
    const e = Math.exp(-decay * dt), s = Math.sin(freq * dt) / freq, c = Math.cos(freq * dt);
    return [e * (x * c + (v + decay * x) * s),
      e * (v * c - (v * decay + x * (freq * freq + decay * decay)) * s)];
  }

  function settle(p, dt, reduce, motion) {
    if (reduce) {
      p.wave.fill(0);
      p.rebound = p.reboundSpeed = 0;
      p.roll = p.rollSpeed = p.weight = p.weightSpeed = p.weightDelay = p.weightKick = 0;
      p.squeeze = p.pressure = p.fabric = p.trailing = p.speed = p.impulse = p.locks = p.lockSpeed = p.lockKick = 0;
      return;
    }
    // 髪は発光してからたわみ始める。入力が先行しても、銃を起こすまでは下ろす。
    if (barrelOut(p) && p.lockKick) {
      p.lockSpeed = Math.min(p.lockSpeed + p.lockKick, 28 * (1 - clamp(p.locks, 0, 1)));
      p.lockKick = 0;
    }
    // 胸元の弾性は胸郭と分け、立ち上がり中の初弾は射撃姿勢への移行時に受ける。
    if (p.stance === 'aim' && barrelOut(p) && p.impulse) {
      // 縦の揺れの頂点より先に押し込む。連射でも速度と変形率を別々に制限する。
      p.pressure = Math.min(91, p.pressure + p.impulse * 1.75);
      p.speed = clamp(p.speed + p.impulse, -56, 56);
      // 腰から上だけが一拍遅れて引かれ、わずかに前へ戻る。速射時の傾きの蓄積を防ぐ。
      p.rollSpeed = clamp(p.rollSpeed + 0.68 * p.impulse, -36, 36);
      if (!p.weightKick) p.weightDelay = 0.04;
      p.weightKick = 0.38 * p.impulse;
      p.impulse = 0;
    }
    if (p.rollSpeed || p.roll) {
      [p.roll, p.rollSpeed] = spring(p.roll, p.rollSpeed, dt, 10.5, 19.5);
      if (Math.abs(p.roll) + Math.abs(p.rollSpeed) < 0.0001) p.roll = p.rollSpeed = 0;
    }
    if (p.weightKick || p.weightSpeed || p.weight || p.rebound || p.reboundSpeed) {
      // 肩で受けた 40 ms 後から腰に移る。フレーム途中で届いた分だけ新しい速度で解く。
      const before = Math.min(p.weightDelay, dt);
      if (before) {
        [p.weight, p.weightSpeed] = spring(p.weight, p.weightSpeed, before, 8, 11);
        [p.rebound, p.reboundSpeed] = spring(p.rebound, p.reboundSpeed, before, 9, 25);
        p.weightDelay -= before;
      }
      if (!p.weightDelay && p.weightKick) {
        p.weightSpeed = Math.min(19, p.weightSpeed + p.weightKick);
        p.reboundSpeed = clamp(p.reboundSpeed + 2.1 * p.weightKick, -42, 42);
        p.weightKick = 0;
      }
      [p.rebound, p.reboundSpeed] = spring(p.rebound, p.reboundSpeed, dt - before, 9, 25);
      if (Math.abs(p.rebound) + Math.abs(p.reboundSpeed) < 0.0001) p.rebound = p.reboundSpeed = 0;
      [p.weight, p.weightSpeed] = spring(p.weight, p.weightSpeed, dt - before, 8, 11);
      if (Math.abs(p.weight) + Math.abs(p.weightSpeed) < 0.0001) p.weight = p.weightSpeed = 0;
    }
    // 静止中は減衰の計算を繰り返さない。
    if (!p.pressure && !p.squeeze && !p.speed && !p.fabric && !p.trailing && !p.lockSpeed && !p.locks && !p.wave.some(Boolean)) return;
    // 毛先を同時に動かさず、隣の区間の角度を追わせる。30/60/120 fps で同じ刻み。
    const count = clamp(Math.ceil(dt * 240), 1, 24), step = dt / count;
    const follow = 1 - Math.exp(-step * 1000 / motion.hairStepMs), easeHem = 1 - Math.exp(-step * 1000 / motion.clothLagMs);
    for (let k = 0; k < count; k++) {
      // 張った生地の下側は少し遅れて追いつく。縫い目までの距離に応じて混ぜる。
      [p.squeeze, p.pressure] = spring(p.squeeze, p.pressure, step, 33, 43);
      const prevFabric = p.fabric;
      [p.fabric, p.speed] = spring(p.fabric, p.speed, step, motion.clothDecay, 31);
      p.trailing += ((prevFabric + p.fabric) / 2 - p.trailing) * easeHem;
      let drive = p.locks;
      [p.locks, p.lockSpeed] = spring(p.locks, p.lockSpeed, step, 10.2, 14);
      drive = (drive + p.locks) / 2;
      for (let i = 0; i < p.wave.length; i++) {
        const prev = p.wave[i];
        p.wave[i] += (drive - prev) * follow;
        drive = (prev + p.wave[i]) / 2;
      }
    }
    if (Math.abs(p.squeeze) + Math.abs(p.pressure) < 0.0001) p.squeeze = p.pressure = 0;
    if (Math.abs(p.speed) + Math.abs(p.fabric) + Math.abs(p.trailing) < 0.0001) {
      p.speed = p.fabric = p.trailing = 0;
    }
    if (Math.abs(p.lockSpeed) + Math.abs(p.locks) < 0.0001 && p.wave.every((v) => Math.abs(v) < 0.0001)) {
      p.wave.fill(0);
      p.locks = p.lockSpeed = 0;
    }
  }

  function hit(p) {
    p.hitAge = 0;
    p.stress = 1;
  }

  function barrelOut(p) {
    // 縦の場は水平の銃から上を狙う。手首が追いつく前に銃身を横切る弾道を見せない。
    if (p.highAim) return p.stance === 'aim' && p.sight >= 0.78;
    return ['turn', 'plant', 'drive', 'extend', 'stride', 'brace', 'align', 'aim'].includes(p.stance);
  }

  function move(m, p, dt, action) {
    const { rig, scale } = m, st = rig.state;
    const { exposed, reload, clear, reduce, target } = action;
    const side = !!m.poses;
    const ease = (v, to, rate) => v + (to - v) * (1 - Math.exp(-dt * rate));
    p.highAim = !!(side && action.portrait && !reduce);
    const rising = exposed || clear;
    p.expo = reduce && side ? Number(!!rising) : ease(p.expo, rising ? 1 : 0, rising ? 22 : 13);

    // 石垣が受けた弾では発動しない。身をすくめてから少し遅れて頭が戻る。
    p.hitAge = Math.min(1, p.hitAge + dt);
    p.flinch = reduce ? 0 : smooth(p.hitAge / 0.055) * (1 - smooth((p.hitAge - 0.055) / 0.26));
    p.stress = Math.max(0, p.stress - dt * 0.12);
    p.reload = ease(p.reload, reload && !clear ? 1 : 0, 10);
    if (target) p.at = target;
    // 途中で入力が反転しても同じ進み具合から戻す。被弾判定の expo とは独立。
    const up = rising || action.finish;
    p.cycle = reload && !up ? clamp(action.progress ?? 0.5, 0, 1) : 0;
    if (side) {
      p.riseMs = m.motion.riseMs;
      B.move(m, p, dt, reduce ? rising : up, reload, reduce);
    } else p.stance = 'aim';
    if (!up && p.stance !== 'aim') p.impulse = p.lockKick = 0;
    settle(p, dt, reduce || !side, m.motion);
    if (side) {
      stretch(m, clamp(p.fabric, -1.1, 1.1) * m.motion.bounce, clamp(p.trailing, -1.1, 1.1) * m.motion.bounce, clamp(p.squeeze, -0.25, 1) * m.motion.compression);
      bendHair(m, p.wave);
      settleLower(m, p, reduce, dt);
    }
    // 原画から射撃へ切り替わる最後の数コマは、腰に残る傾きと沈みを関節で受ける。
    const bend = side ? smooth((1 - p.lift) / 0.16) : 0;
    p.drop = side ? 0 : DROP * (1 - p.expo);
    // 最後の原画は水平の構え。低い標的でも切り替えの瞬間に腕が跳ねないよう、照準を追う時間を取る。
    const sight = side ? smooth(p.sight) : 1;
    if (!up || barrelOut(p)) {
      p.shoulder = ease(p.shoulder, p.recoil, 29);
      p.chest = ease(p.chest, p.shoulder, 21);
      p.recoil *= Math.exp(-dt * m.decay);
    }
    const r = reduce ? 0 : p.recoil, back = reduce ? 0 : p.shoulder;
    const chest = reduce ? 0 : p.chest * (side ? m.motion.sway : 1), impact = p.flinch;
    // 胸の支点は帯のすぐ上。頭は視線を残し、腕は肩の回転の一部を肘で吸収する。
    const roll = side && !reduce ? clamp(p.roll, -0.45, 1) * m.motion.sway : 0;
    const shift = side && !reduce ? clamp(p.weight, -0.35, 1) * m.motion.hipShift * m.motion.sway * (1 - bend) : 0;
    const [wx, wy] = rig.part('body').pivot;
    const lean = clamp((p.at[1] - 122) / 120, -1, 1);
    // 肩から狙い、残った角度を握りで補正する。手の大きさと両腕の長さを保つ。
    const [sx, sy] = rig.part(side ? 'shoulder' : 'arm_r').pivot;
    const waist = side ? m.contacts.waist : [X + p.expo * 5, Y];
    const line = Math.atan2(p.at[1] - (waist[1] + (sy - wy) * scale + p.drop),
      Math.max(1, p.at[0] - waist[0] - (sx - wx) * scale));
    const angle = side ? (clear ? 0.14 : clamp(line * 0.83 + 0.067, action.portrait ? -0.46 : -0.04, 0.43)) : (clear ? 0.24 : 0.53 + lean * 0.24);
    p.aim = reduce || p.aim === null ? angle : ease(p.aim, angle, 22);
    st.scale = scale;
    st.x = waist[0] - wx * scale - (side ? 0 : 3 * p.flinch);
    st.y = waist[1] - wy * scale + (side ? 0 : 2 * p.flinch);
    // ウゴキは経過時間と毎分回数の積で呼吸を求める。被弾で速くなるのは今回の時間分だけ。
    const step = clamp(dt, 0, 0.1);
    const rate = m.rate + 14 * p.stress;
    st.breathPerMinute = st.time ? (st.breathPerMinute * st.time + rate * step) / (st.time + step) : rate;
    st.breathAmount = st.idleAmount = reduce ? 0 : 1;
    st.wind = [0, 0];
    // 胸郭の動きは腰を支点にする。肩、肘、握りは別の軸で受け、銃と両手は同時に動かす。
    st.offsets = {
      body: side ? { x: (-2.5 * impact - shift) / scale, y: (0.9 * chest + 4 * bend + 5 * impact + 0.48 * shift) / scale,
        rot: 0.008 + 0.03 * bend - 0.012 * chest - 0.009 * shift }
        : { y: 2 * back / scale, rot: 0.038 * p.expo - 0.037 * back + 0.08 * impact },
      chest: { rot: 0.068 * bend - 0.061 * chest - 0.044 * roll - 0.113 * impact + 0.016 * shift, sy: 1 - 0.012 * chest - 0.024 * impact },
      shoulder: { rot: p.aim * sight - 0.098 * bend - 0.077 * back - 0.006 * roll + 0.205 * impact, x: (-2.2 * back - impact) / scale, y: (1.8 * impact - 1.5 * back) / scale },
      arm_l: side ? { rot: 0.016 * (back - r) } : { rot: -0.09 * p.reload + 0.035 * impact + 0.04 * back },
      arm_r: side ? { rot: (action.portrait ? Math.min(0, p.aim) * 0.48 * sight : 0) - 0.112 * r + 0.04 * back + 0.024 * roll + 0.17 * impact, x: -1.35 * r / scale }
        : { rot: p.aim - 0.13 * r + 0.33 * p.reload, x: -2.1 * r / scale, y: -1.4 * back / scale },
      head: side ? { rot: 0.048 * p.aim * sight + 0.042 * chest + 0.022 * roll - 0.135 * impact, y: (0.85 * chest + impact) / scale }
        : { rot: clear ? -0.15 : -0.054 * back + 0.07 * impact + 0.07 * lean * p.expo, y: (2 * impact - back) / scale },
    };
    if (side && !reduce) {
      for (const part of rig.parts) {
        if (!part.strand) continue;
        const ribbon = part.id.startsWith('ribbon');
        st.offsets[part.id] = { rot: (ribbon ? 0.052 : 0.019) * (impact + back) };
      }
    }
    rig.update(dt);
    if (reduce) rig.resetPhysics();

    // 先に肩と手の位置を解き、握りから銃身までの偏りを補正して手首で残りの角度を合わせる。
    const hand = rig.part('gun').world;
    const dx = Math.max(1, p.at[0] - hand[4]), dy = p.at[1] - hand[5] - p.drop;
    const offset = Math.asin(clamp(m.cross * scale / Math.hypot(dx, dy), -1, 1));
    const aim = Math.atan2(dy, dx) - offset - m.angle - Math.atan2(hand[1], hand[0]);
    const turn = clear ? 0.08 : side ? clamp(aim, action.portrait ? -0.98 : -0.74, 0.88) * sight - 0.123 * r + 0.10 * impact
      : clamp(aim, -0.6, 0.78) * p.expo + 0.48 * (1 - p.expo) - 0.11 * r;
    st.offsets.gun = { rot: turn };
    if (side) {
      st.offsets.hand_r = st.offsets.hand_l = st.offsets.gun;
      // 両足を地面に残し、腰と肩の反動を膝で受ける。
      for (const id of ['leg_l', 'leg_r']) {
        const foot = m.contacts[id];
        pinFoot(rig, id, foot, st.x + foot[0] * scale, st.y + foot[1] * scale);
      }
    }
    rig.solve();
  }

  function pinFoot(rig, id, anchor, x, y) {
    const joint = rig.part(id);
    const [u, v] = rig.sheetPoint(id, ...anchor);
    const [, , , , cx, cy] = joint.world;
    const rot = Math.atan2(y - cy, x - cx) - Math.atan2(v - cy, u - cx);
    const ratio = Math.hypot(x - cx, y - cy) / Math.hypot(u - cx, v - cy);
    rig.state.offsets[id] = { rot: joint.pose.rot + rot, sx: ratio, sy: ratio };
  }

  function point(m, p, part, xy) {
    const v = m.rig.sheetPoint(part, ...xy);
    return [v[0], v[1] + p.drop];
  }

  function frame(m, p) {
    return m.poses ? B.frame(m, p) : null;
  }

  function draw(g, m, p, k, ox, oy, batch = false) {
    const view = frame(m, p);
    const sent = batch && Batch.draw(g, m, view, k, ox, oy);
    p.renderer = sent ? 'WebGL' : '2D';
    if (view) {
      if (!sent) B.draw(g, m, view, k, ox, oy);
      return view;
    }
    if (!sent) m.rig.draw(g, [k, 0, 0, k, ox * k, (oy + p.drop) * k]);
    return { muzzle: point(m, p, 'gun', m.muzzle), chamber: point(m, p, 'gun', m.chamber) };
  }

  const api = { X, prepare: Batch.prepare, ground: B.ground, model, defaults, load, fallback, pose, kick, hit, barrelOut, move, point, frame, draw };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.KUShooter = api;
})();
