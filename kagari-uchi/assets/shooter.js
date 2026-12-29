// 斜め後ろからの射撃・片膝の遮蔽・装填と反動。画面は 480×270、関節は絵ごとの原寸で扱う。
(function () {
  'use strict';

  const X = 67, Y = 242, DROP = 152;
  const RISE = 0.3, RETURN = 0.31;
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
    return { mesh, weights, delay, fall };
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
  function stretch(m, amount, trailing) {
    const part = m.rig.part('chest');
    const { mesh, weights, delay, fall } = m.cloth;
    part.mesh = Math.abs(amount) + Math.abs(trailing) > 0.001 ? mesh : null;
    if (!part.mesh) return;
    for (let i = 0; i < mesh.src.length; i++) {
      const [x, y] = mesh.src[i];
      const pull = delay[i];
      const d = weights[i] * (amount + (trailing - amount) * pull);
      mesh.dst[i][0] = x - 3.2 * d;
      mesh.dst[i][1] = y + fall * d;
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
    const motion = data.motion;
    if (cloth && !(motion?.hairStepMs >= 7 && motion.hairStepMs <= 16 &&
        motion.clothLagMs >= 8 && motion.clothLagMs <= 32 && motion.clothDecay >= 9 && motion.clothDecay <= 16)) {
      throw new Error('髪と生地の応答時間が不正です');
    }
    return { rig, frames, locks, cloth, motion, nape: data.nape, poses: data.poses, rise: data.rise, contacts: data.contacts, muzzle, chamber, angle, cross, rate: data.breathPerMinute, decay: data.recoilDecay || 16, scale: data.scale };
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

  async function load(U, hero) {
    const base = 'assets/rig/' + hero + '/';
    const response = await fetch(base + 'rig.json');
    if (!response.ok) throw new Error('部位の表を取得できません');
    const data = await response.json();
    const points = [data.muzzle, data.barrel, data.chamber];
    const names = [...STANCES.slice(0, -1), 'reload'];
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
    async function readRig() {
      const atlas = await U.loadImage(base + 'atlas.webp');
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
    return { stance: 'cover', lift: 0, finishAt: -1, cycle: 0, firedAt: -1, expo: 0, aim: null, recoil: 0, shoulder: 0, chest: 0, fabric: 0, trailing: 0, speed: 0, impulse: 0, locks: 0, lockSpeed: 0, lockKick: 0, wave: Array(WAVES + DELAY).fill(0), sight: 0, hitAge: 1, flinch: 0, stress: 0, reload: 0, drop: DROP, at: [350, 138] };
  }

  function kick(p, hero, time, point) {
    // 一瞬のタップでも最初の一発だけは構え切る。命中・回避・装填の時計には足さない。
    if (p.lift === 0) p.finishAt = time + RISE + 0.03;
    p.firedAt = time;
    p.expo = Math.max(p.expo, 0.32);
    p.at = point;
    // 初弾の入力は片膝の姿勢でも受ける。構え切るまでの複数発は一度分に抑える。
    p.impulse = hero === 'rin' ? 51 : 42;
    p.lockKick = hero === 'rin' ? 28 : 24;
    p.recoil = Math.min(1.45, p.recoil + (hero === 'rin' ? 1.32 : 0.82));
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
      p.fabric = p.trailing = p.speed = p.impulse = p.locks = p.lockSpeed = p.lockKick = 0;
      return;
    }
    // 髪は発光してからたわみ始める。入力が先行しても、銃を起こすまでは下ろす。
    if (barrelOut(p) && p.lockKick) {
      p.lockSpeed = Math.min(p.lockSpeed + p.lockKick, 28 * (1 - clamp(p.locks, 0, 1)));
      p.lockKick = 0;
    }
    // 胸元の弾性は胸郭と分け、立ち上がり中の初弾は射撃姿勢への移行時に受ける。
    if (p.stance === 'aim' && p.impulse) {
      p.speed = clamp(p.speed + p.impulse, -56, 56);
      p.impulse = 0;
    }
    // 静止中は減衰の計算を繰り返さない。
    if (!p.speed && !p.fabric && !p.trailing && !p.lockSpeed && !p.locks && !p.wave.some(Boolean)) return;
    // 毛先を同時に動かさず、隣の区間の角度を追わせる。30/60/120 fps で同じ刻み。
    const count = clamp(Math.ceil(dt * 240), 1, 24), step = dt / count;
    const follow = 1 - Math.exp(-step * 1000 / motion.hairStepMs), easeHem = 1 - Math.exp(-step * 1000 / motion.clothLagMs);
    for (let k = 0; k < count; k++) {
      // 張った生地の下側は少し遅れて追いつく。縫い目までの距離に応じて混ぜる。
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
    return ['turn', 'press', 'plant', 'drive', 'push', 'extend', 'stride', 'height', 'brace', 'align', 'square', 'aim'].includes(p.stance);
  }

  // 原画の時刻は等間隔でない。時間を巻き戻す場合も同じ二枚の間を通る。
  function interval(keys, t) {
    let i = 0;
    while (i < keys.length - 2 && t > keys[i + 1].at) i++;
    return i;
  }

  // 方向が変わる点で速度をゼロにし、頭頂の軌道が原画の位置を行き過ぎないようにする。
  function tangent(keys, i, prop) {
    if (!i || i === keys.length - 1) return 0;
    const prev = keys[i - 1], key = keys[i], next = keys[i + 1];
    const a = (key[prop] - prev[prop]) / (key.at - prev.at);
    const b = (next[prop] - key[prop]) / (next.at - key.at);
    return a * b <= 0 ? 0 : 2 * a * b / (a + b);
  }

  function track(keys, i, t, prop) {
    const a = keys[i], b = keys[i + 1], span = b.at - a.at;
    const u = (t - a.at) / span;
    return a[prop] + (b[prop] - a[prop]) * u * u * (3 - 2 * u) +
      span * u * (1 - u) * ((1 - u) * tangent(keys, i, prop) - u * tangent(keys, i + 1, prop));
  }

  function move(m, p, dt, action) {
    const { rig, scale } = m, st = rig.state;
    const { exposed, reload, clear, reduce, target } = action;
    const side = !!m.poses;
    const ease = (v, to, rate) => v + (to - v) * (1 - Math.exp(-dt * rate));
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
    p.lift = reduce ? Number(!!rising) : clamp(p.lift + (up ? dt / RISE : -dt / RETURN), 0, 1);
    p.cycle = reload && !up ? clamp(action.progress ?? 0.5, 0, 1) : 0;
    if (side) {
      const i = interval(m.rise, p.lift), a = m.rise[i], b = m.rise[i + 1];
      p.stance = p.lift < (a.at + b.at) / 2 ? a.pose : b.pose;
    } else p.stance = 'aim';
    // 斜め前で肩の横から銃を胸に引き寄せる。装填の行き帰りにも同じ原画を使う。
    if (p.stance === 'cover') {
      if (p.cycle >= 0.14 && p.cycle < 0.88) p.stance = 'reload';
      else if (!reduce && p.cycle >= 0.06 && p.cycle < 0.94) p.stance = 'draw';
    }
    if (!up && p.stance !== 'aim') p.impulse = p.lockKick = 0;
    settle(p, dt, reduce || !side, m.motion);
    if (side) {
      stretch(m, clamp(p.fabric, -1.1, 1.1), clamp(p.trailing, -1.1, 1.1));
      bendHair(m, p.wave);
    }
    // 原画から射撃へ切り替わる最後の数コマは、腰に残る傾きと沈みを関節で受ける。
    const bend = side ? smooth((1 - p.lift) / 0.16) : 0;
    p.drop = side ? 0 : DROP * (1 - p.expo);
    // 最後の原画は水平の構え。低い標的でも切り替えの瞬間に腕が跳ねないよう、照準を追う時間を取る。
    if (p.stance !== 'aim') p.sight = 0;
    else if (reduce || !side) p.sight = 1;
    else p.sight = clamp(p.sight + dt / 0.083, 0, 1);
    const sight = smooth(p.sight) * (up ? 1 : smooth((p.lift - 0.91) / 0.09));
    if (!up || barrelOut(p)) {
      p.shoulder = ease(p.shoulder, p.recoil, 29);
      p.chest = ease(p.chest, p.shoulder, 21);
      p.recoil *= Math.exp(-dt * m.decay);
    }
    const r = reduce ? 0 : p.recoil, back = reduce ? 0 : p.shoulder;
    const chest = reduce ? 0 : p.chest, impact = p.flinch;
    const [wx, wy] = rig.part('body').pivot;
    const lean = clamp((p.at[1] - 122) / 120, -1, 1);
    // 肩から狙い、残った角度を握りで補正する。手の大きさと両腕の長さを保つ。
    const [sx, sy] = rig.part(side ? 'shoulder' : 'arm_r').pivot;
    const waist = side ? m.contacts.waist : [X + p.expo * 5, Y];
    const line = Math.atan2(p.at[1] - (waist[1] + (sy - wy) * scale + p.drop),
      Math.max(1, p.at[0] - waist[0] - (sx - wx) * scale));
    const angle = side ? (clear ? 0.14 : clamp(line * 0.83 + 0.067, -0.04, 0.43)) : (clear ? 0.24 : 0.53 + lean * 0.24);
    p.aim = reduce || p.aim === null ? angle : ease(p.aim, angle, 22);
    st.scale = scale;
    st.x = waist[0] - wx * scale - (side ? 0 : 3 * p.flinch);
    st.y = waist[1] - wy * scale + (side ? 0 : 2 * p.flinch);
    st.breathPerMinute = m.rate + 14 * p.stress;
    st.breathAmount = st.idleAmount = reduce ? 0 : 1;
    st.wind = [0, 0];
    // 胸郭の動きは腰を支点にする。肩、肘、握りは別の軸で受け、銃と両手は同時に動かす。
    st.offsets = {
      body: side ? { x: -2.5 * impact / scale, y: (0.9 * chest + 4 * bend + 5 * impact) / scale, rot: 0.008 + 0.03 * bend - 0.012 * chest }
        : { y: 2 * back / scale, rot: 0.038 * p.expo - 0.037 * back + 0.08 * impact },
      chest: { rot: 0.068 * bend - 0.061 * chest - 0.113 * impact, sy: 1 - 0.012 * chest - 0.024 * impact },
      shoulder: { rot: p.aim * sight - 0.098 * bend - 0.077 * back + 0.205 * impact, x: (-2.2 * back - impact) / scale, y: (1.8 * impact - 1.5 * back) / scale },
      arm_l: side ? { rot: 0.016 * (back - r) } : { rot: -0.09 * p.reload + 0.035 * impact + 0.04 * back },
      arm_r: side ? { rot: -0.112 * r + 0.04 * back + 0.17 * impact, x: -1.35 * r / scale }
        : { rot: p.aim - 0.13 * r + 0.33 * p.reload, x: -2.1 * r / scale, y: -1.4 * back / scale },
      head: side ? { rot: 0.048 * p.aim * sight + 0.042 * chest - 0.135 * impact, y: (0.85 * chest + impact) / scale }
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
    const turn = clear ? 0.08 : side ? clamp(aim, -0.74, 0.88) * sight - 0.123 * r + 0.10 * impact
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

  // 膝をついた原画の表示位置と、発光・弾道に使う位置を同じ式で計算する。
  function frame(m, p) {
    if (!m.poses || p.stance === 'aim') return null;
    const def = m.poses[p.stance];
    // 屈んだ絵を立ち姿の縦幅まで拡大すると、膝を伸ばす前に顔と銃が膨らむ。
    // 倍率は一枚ごとに固定し、頭頂を移動させる。接地中は手前の靴が横滑りしないよう最小限傾ける。
    const sx = def.scale, sy = sx;
    let x = def.left, y = 267 - def.base * sy, tilt = 0;
    if (def.crown) {
      const keys = m.rise;
      const t = p.stance === 'draw' && p.lift < keys[1].at ? keys.find((key) => key.pose === 'draw').at : p.lift;
      const i = interval(keys, t);
      const cx = track(keys, i, t, 'x'), cy = track(keys, i, t, 'y');
      const [u, v] = def.crown;
      // 踏み込む右足だけを先に送り、着地後は射撃リグと同じ横位置に固定する。
      // 左足の引きと骨盤の回転は各原画で描き分け、全身の横拡大は使わない。
      if (def.sole !== undefined) {
        const dx = (def.sole - u) * sx, dy = (def.base - v) * sy;
        const ratio = (track(keys, i, t, 'footX') - cx) / Math.hypot(dx, dy);
        tilt = Math.atan2(dx, dy) - Math.asin(clamp(ratio, -1, 1));
      }
      x = cx - (u * Math.cos(tilt) - v * Math.sin(tilt)) * sx;
      y = cy - (u * Math.sin(tilt) + v * Math.cos(tilt)) * sy;
    }
    // 一枚絵の間も靴を支点に被弾を受ける。射撃の関節に切り替わっても同じ時計を使う。
    if (p.flinch) {
      const anchor = def.sole ?? def.crown?.[0] ?? 0;
      const delta = -0.035 * p.flinch;
      const dx = anchor * sx, dy = def.base * sy;
      const cosDiff = Math.cos(tilt) - Math.cos(tilt + delta);
      const sinDiff = Math.sin(tilt) - Math.sin(tilt + delta);
      x += dx * cosDiff - dy * sinDiff;
      y += dx * sinDiff + dy * cosDiff;
      tilt += delta;
    }
    const cos = Math.cos(tilt), sin = Math.sin(tilt);
    const project = ([u, v]) => [x + u * sx * cos - v * sy * sin, y + u * sx * sin + v * sy * cos];
    const nape = def.nape ? project(def.nape) : null;
    const cartridge = def.cartridge ? project(def.cartridge) : null;
    return { x, y, sx, sy, tilt, nape, sway: p.locks, cartridge, muzzle: project(def.muzzle), chamber: project(def.chamber) };
  }

  function draw(g, m, p, k, ox, oy) {
    const view = frame(m, p);
    if (view) {
      const def = m.poses[p.stance];
      const drawHair = () => {
        if (!view.nape) return;
        const x = (ox + view.nape[0]) * k, y = (oy + view.nape[1]) * k;
        g.save();
        m.drawLocks(g, [k, 0, 0, k, x, y]);
        g.restore();
      };
      if (def.behind) drawHair();
      g.save();
      g.translate(view.x, view.y);
      g.rotate(view.tilt);
      g.scale(view.sx, view.sy);
      g.drawImage(m.frames[p.stance].body, 0, 0);
      g.restore();
      if (!def.behind) drawHair();
      return view;
    }
    m.rig.draw(g, [k, 0, 0, k, ox * k, (oy + p.drop) * k]);
    return { muzzle: point(m, p, 'gun', m.muzzle), chamber: point(m, p, 'gun', m.chamber) };
  }

  const api = { X, model, load, fallback, pose, kick, hit, barrelOut, move, point, frame, draw };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.KUShooter = api;
})();
