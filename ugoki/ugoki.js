/* ウゴキ: 部位に分けた 2D キャラの絵を、骨と軸で組んで動かす小さなライブラリ（Canvas 2D・外部ライブラリなし）。
   呼吸（胴の伸び縮み）、ばねで遅れて揺れる髪や裾、まばたき、姿勢の補間、格子による絵の曲げを扱う。
   計算の部分は DOM に触れないので Node.js のテストから require できる。描画と画像の読み込みだけがブラウザを使う。

   Why not Live2D / Spine の実行環境を使う: このリポジトリは公開ページに外部のライブラリを読み込まない決まりで、
   どちらも独自形式の素材と専用の編集ソフトが要る。ここでは「部位ごとの透過 PNG ＋ 軸の座標表（rig.json）」だけで動かす。 */
(function (root) {
  'use strict';

  // ---------------------------------------------------------------------------
  // 行列（canvas の setTransform と同じ [a, b, c, d, e, f] の並び）

  const IDENTITY = Object.freeze([1, 0, 0, 1, 0, 0]);

  function multiply(m, n) {
    return [
      m[0] * n[0] + m[2] * n[1],
      m[1] * n[0] + m[3] * n[1],
      m[0] * n[2] + m[2] * n[3],
      m[1] * n[2] + m[3] * n[3],
      m[0] * n[4] + m[2] * n[5] + m[4],
      m[1] * n[4] + m[3] * n[5] + m[5],
    ];
  }

  function translate(x, y) { return [1, 0, 0, 1, x, y]; }
  function rotate(r) { const c = Math.cos(r), s = Math.sin(r); return [c, s, -s, c, 0, 0]; }
  function scale(sx, sy) { return [sx, 0, 0, sy === undefined ? sx : sy, 0, 0]; }

  function apply(m, x, y) { return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; }

  function invert(m) {
    const det = m[0] * m[3] - m[1] * m[2];
    if (!det) return null;
    const a = m[3] / det, b = -m[1] / det, c = -m[2] / det, d = m[0] / det;
    return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])];
  }

  // 元の三角形 s0..s2 を先の三角形 d0..d2 へ写す行列。格子の 1 マスを 2 枚の三角形に分けて絵を曲げるのに使う
  function triangleAffine(s0, s1, s2, d0, d1, d2) {
    const sx1 = s1[0] - s0[0], sy1 = s1[1] - s0[1], sx2 = s2[0] - s0[0], sy2 = s2[1] - s0[1];
    const det = sx1 * sy2 - sx2 * sy1;
    if (Math.abs(det) < 1e-9) return null;
    const dx1 = d1[0] - d0[0], dy1 = d1[1] - d0[1], dx2 = d2[0] - d0[0], dy2 = d2[1] - d0[1];
    const a = (dx1 * sy2 - dx2 * sy1) / det;
    const c = (dx2 * sx1 - dx1 * sx2) / det;
    const b = (dy1 * sy2 - dy2 * sy1) / det;
    const d = (dy2 * sx1 - dy1 * sx2) / det;
    return [a, b, c, d, d0[0] - a * s0[0] - c * s0[1], d0[1] - b * s0[0] - d * s0[1]];
  }

  // ---------------------------------------------------------------------------
  // 補間・イージング・乱数・なめらかな揺らぎ

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }

  // 角度は近い向きで補間する（350° → 10° を 340° 戻らずに 20° 進む）
  function lerpAngle(a, b, t) {
    const TAU = Math.PI * 2;
    let d = ((b - a) % TAU + TAU * 1.5) % TAU - Math.PI;
    return a + d * t;
  }

  const ease = {
    linear: (t) => t,
    inOut: (t) => t * t * (3 - 2 * t),
    inOutSine: (t) => 0.5 - 0.5 * Math.cos(Math.PI * t),
    outCubic: (t) => 1 - Math.pow(1 - t, 3),
    inCubic: (t) => t * t * t,
    outBack: (t) => { const k = 1.70158, u = t - 1; return 1 + (k + 1) * u * u * u + k * u * u; },
    hold: (t) => (t < 1 ? 0 : 1),
  };

  // 種から同じ並びを出す乱数（まばたきの間隔を、テストで同じ結果にできるように）
  function rng(seed) {
    let s = (seed >>> 0) || 1;
    return function () {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hash1(i, seed) {
    let h = Math.imul((i | 0) ^ Math.imul(seed | 0, 0x27d4eb2d), 0x2c1b3c6d);
    h = Math.imul(h ^ (h >>> 15), 0x297a2d39);
    h ^= h >>> 13;
    return ((h >>> 0) / 4294967295) * 2 - 1;
  }

  // -1..1 の、時間でなめらかに変わる揺らぎ（待機中の首の傾きや風の強弱に使う）
  function noise1(t, seed) {
    const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f);
    return lerp(hash1(i, seed || 0), hash1(i + 1, seed || 0), u);
  }

  // ---------------------------------------------------------------------------
  // 呼吸: 0（吐き切り）〜1（吸い切り）。吸う時間を短く、吐く時間を長くする

  function breath(t, opt) {
    const perMinute = (opt && opt.perMinute) || 16;
    const inhale = clamp((opt && opt.inhale) || 0.4, 0.05, 0.95);
    const phase = ((t * perMinute) / 60) % 1;
    const p = phase < 0 ? phase + 1 : phase;
    if (p < inhale) return ease.inOutSine(p / inhale);
    return 1 - ease.inOutSine((p - inhale) / (1 - inhale));
  }

  // ---------------------------------------------------------------------------
  // まばたき: 0（開き）〜1（閉じ）を返す。間隔はばらつかせ、ときどき 2 回続ける

  function createBlinker(opt) {
    const o = Object.assign({ seed: 1, minGap: 2, maxGap: 6, double: 0.2, close: 0.07, hold: 0.04, open: 0.12 }, opt || {});
    const random = rng(o.seed);
    let state = 'wait', timer = gap(), value = 0, count = 0;
    function gap() { return o.minGap + random() * (o.maxGap - o.minGap); }
    function update(dt) {
      let left = Math.max(0, dt);
      while (left > 0) {
        const step = Math.min(left, timer);
        timer -= step;
        left -= step;
        if (state === 'closing') value = 1 - timer / o.close;
        else if (state === 'opening') value = timer / o.open;
        if (timer > 0) break;
        if (state === 'wait') { state = 'closing'; timer = o.close; count++; }
        else if (state === 'closing') { state = 'hold'; timer = o.hold; value = 1; }
        else if (state === 'hold') { state = 'opening'; timer = o.open; }
        else { state = 'wait'; value = 0; timer = random() < o.double ? 0.12 : gap(); }
      }
      return clamp(value, 0, 1);
    }
    // 今すぐまばたきさせる（会話の切り替わりなどに）
    function blink() { if (state === 'wait') timer = 0; }
    return { update, blink, get value() { return value; }, get count() { return count; } };
  }

  // 0..1 の閉じ具合を、目の差分の名前に直す。差分が 2 枚（開き・閉じ）でも 3 枚（＋半目）でも使える
  function eyeFrame(v, names) {
    const list = names && names.length ? names : ['open', 'half', 'closed'];
    if (list.length === 1) return list[0];
    if (list.length === 2) return v < 0.5 ? list[0] : list[1];
    return v < 0.3 ? list[0] : v < 0.75 ? list[1] : list[list.length - 1];
  }

  // ---------------------------------------------------------------------------
  // ばね（1 つの値）: 目標に遅れて追いつき、少し行き過ぎて戻る。裾の振れやアクセサリーの揺れに

  const MAX_DT = 0.1, SUB_DT = 1 / 120;

  function createSpring(opt) {
    const o = Object.assign({ stiffness: 120, damping: 12, value: 0 }, opt || {});
    let x = o.value, v = 0;
    function step(target, dt) {
      let left = clamp(dt, 0, MAX_DT);
      while (left > 1e-9) {
        const h = Math.min(left, SUB_DT);
        v += (-o.stiffness * (x - target) - o.damping * v) * h;
        x += v * h;
        left -= h;
      }
      return x;
    }
    return { step, get value() { return x; }, get velocity() { return v; }, set value(nv) { x = nv; v = 0; } };
  }

  // ---------------------------------------------------------------------------
  // 房（髪の束・裾・リボン）: 根元から先へ点を並べた鎖。根元は頭などに付いて動き、先ほど遅れてついてくる。
  // Why not 角度のばねを関節ごとに積む: 根元が速く動いたときに先が暴れやすく、刻みの大きさで結果が変わる。
  // 点の位置で解く方法（Verlet）は、元の形へ戻す力と長さの拘束だけで安定し、描いた形をそのまま休みの形にできる。

  function createStrand(opt) {
    const rest = opt.points.map((p) => [p[0], p[1]]);
    if (rest.length < 2) throw new Error('房には 2 点以上が要る');
    const n = rest.length;
    const lengths = [0], reach = [0];
    for (let i = 1; i < n; i++) {
      lengths.push(Math.hypot(rest[i][0] - rest[i - 1][0], rest[i][1] - rest[i - 1][1]));
      reach.push(reach[i - 1] + lengths[i]);
    }
    const stiff = Array.isArray(opt.stiffness) ? opt.stiffness : [opt.stiffness === undefined ? 0.35 : opt.stiffness, opt.stiffness === undefined ? 0.08 : opt.stiffness];
    // 根元ほど硬く、先ほどやわらかく（1/60 秒あたりに元の形へ戻る割合）
    const kAt = (i) => lerp(stiff[0], stiff[stiff.length - 1], (i - 1) / Math.max(1, n - 2));
    const damping = opt.damping === undefined ? 0.12 : opt.damping;
    let pos = null, prev = null, restWorld = null;

    function reset(anchor) {
      restWorld = rest.map((p) => apply(anchor || IDENTITY, p[0], p[1]));
      pos = restWorld.map((p) => p.slice());
      prev = restWorld.map((p) => p.slice());
    }

    // anchor: 休みの形の座標から画面の座標への行列。
    // force: 風など [x, y]。房の長さ 100 点あたり、先がどれだけ流れるか（画面の点の数）で書く。
    // 根元からの長さに比例させるので、短い前髪は少し、長い後ろ髪は大きく流れる。
    // Why not 加速度で書く: 元の形へ戻す力が強いので、加速度だと大きな数を入れないと見た目が変わらず、値を決めにくい
    function update(anchor, dt, force, stiffnessScale) {
      if (!pos) reset(anchor);
      restWorld = rest.map((p) => apply(anchor, p[0], p[1]));
      const fx = force ? force[0] : 0, fy = force ? force[1] : 0;
      const ks = stiffnessScale === undefined ? 1 : stiffnessScale;
      let left = clamp(dt, 0, MAX_DT);
      while (left > 1e-9) {
        const h = Math.min(left, SUB_DT), frames = h * 60;
        const keep = Math.pow(1 - damping, frames);
        pos[0] = restWorld[0].slice();
        prev[0] = restWorld[0].slice();
        for (let i = 1; i < n; i++) {
          const p = pos[i], q = prev[i];
          const vx = (p[0] - q[0]) * keep, vy = (p[1] - q[1]) * keep;
          q[0] = p[0]; q[1] = p[1];
          p[0] += vx;
          p[1] += vy;
          const k = 1 - Math.pow(1 - clamp(kAt(i) * ks, 0, 1), frames);
          const w = reach[i] / 100;
          p[0] += (restWorld[i][0] + fx * w - p[0]) * k;
          p[1] += (restWorld[i][1] + fy * w - p[1]) * k;
        }
        for (let it = 0; it < 2; it++) {
          for (let i = 1; i < n; i++) {
            const a = pos[i - 1], p = pos[i];
            const dx = p[0] - a[0], dy = p[1] - a[1], d = Math.hypot(dx, dy) || 1e-9;
            const L = lengths[i] * Math.hypot(anchor[0], anchor[1]);
            p[0] = a[0] + (dx / d) * L;
            p[1] = a[1] + (dy / d) * L;
          }
        }
        left -= h;
      }
      return pos;
    }

    return {
      update, reset, rest,
      get points() { return pos; },
      get restWorld() { return restWorld; },
    };
  }

  // ---------------------------------------------------------------------------
  // 格子: 絵を cols×rows のマスに分け、各頂点の行き先を決めて三角形ごとに描く（簡単なメッシュ変形）

  function createGrid(x, y, w, h, cols, rows) {
    const src = [];
    for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) src.push([x + (w * c) / cols, y + (h * r) / rows]);
    return { cols, rows, src, dst: src.map((p) => p.slice()) };
  }

  // 鎖の上の最も近い位置（区間の番号と、その区間の中の割合）
  function nearestOnChain(pts, x, y) {
    let best = { i: 0, t: 0, d: Infinity };
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const vx = b[0] - a[0], vy = b[1] - a[1], len2 = vx * vx + vy * vy || 1e-9;
      const t = clamp(((x - a[0]) * vx + (y - a[1]) * vy) / len2, 0, 1);
      const px = a[0] + vx * t, py = a[1] + vy * t, d = (x - px) * (x - px) + (y - py) * (y - py);
      if (d < best.d) best = { i, t, d };
    }
    return best;
  }

  // 鎖の i 番目の区間の割合 t の位置と向き。点のあいだは 3 次の曲線（エルミート）でつなぎ、
  // 向きを関節の前後で平均する。Why not 折れ線のまま: 関節で向きが急に変わり、曲げた房に角が出る
  function jointTangent(pts, i) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1e-9;
    return [dx / len, dy / len];
  }

  function frameAt(pts, i, t) {
    const a = pts[i], b = pts[i + 1];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const ta = jointTangent(pts, i), tb = jointTangent(pts, i + 1);
    const t2 = t * t, t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
    const d00 = 6 * t2 - 6 * t, d10 = 3 * t2 - 4 * t + 1, d01 = -6 * t2 + 6 * t, d11 = 3 * t2 - 2 * t;
    const x = h00 * a[0] + h10 * L * ta[0] + h01 * b[0] + h11 * L * tb[0];
    const y = h00 * a[1] + h10 * L * ta[1] + h01 * b[1] + h11 * L * tb[1];
    let tx = d00 * a[0] + d10 * L * ta[0] + d01 * b[0] + d11 * L * tb[0];
    let ty = d00 * a[1] + d10 * L * ta[1] + d01 * b[1] + d11 * L * tb[1];
    const len = Math.hypot(tx, ty) || 1e-9;
    return { x, y, tx: tx / len, ty: ty / len };
  }

  // 頂点を、休みの形の鎖からの「沿った位置と横へのずれ」で覚え、今の鎖の上へ置き直す（鎖への皮付け）
  function skinToChain(verts, restPts, curPts) {
    return verts.map((v) => {
      const near = nearestOnChain(restPts, v[0], v[1]);
      const r = frameAt(restPts, near.i, near.t);
      const dx = v[0] - r.x, dy = v[1] - r.y;
      const along = dx * r.tx + dy * r.ty, side = -dx * r.ty + dy * r.tx;
      const c = frameAt(curPts, near.i, near.t);
      return [c.x + c.tx * along - c.ty * side, c.y + c.ty * along + c.tx * side];
    });
  }

  // ---------------------------------------------------------------------------
  // 姿勢の補間（キーフレーム）: { t: 秒, pose: { 部位: { rot, x, y, sx, sy } }, ease } を並べ、時刻の姿勢を返す

  const POSE_KEYS = ['x', 'y', 'rot', 'sx', 'sy', 'alpha'];

  function createTimeline(keys, opt) {
    const list = keys.slice().sort((a, b) => a.t - b.t);
    const loop = !!(opt && opt.loop);
    const duration = list.length ? list[list.length - 1].t : 0;
    function sample(time) {
      if (!list.length) return {};
      let t = time;
      if (loop && duration > 0) t = ((t % duration) + duration) % duration;
      if (t <= list[0].t) return clonePose(list[0].pose);
      if (t >= duration) return clonePose(list[list.length - 1].pose);
      let k = 1;
      while (list[k].t < t) k++;
      const a = list[k - 1], b = list[k];
      const f = (ease[b.ease] || ease.inOut)((t - a.t) / (b.t - a.t || 1));
      const out = {};
      const ids = new Set(Object.keys(a.pose || {}).concat(Object.keys(b.pose || {})));
      ids.forEach((id) => {
        const pa = (a.pose && a.pose[id]) || {}, pb = (b.pose && b.pose[id]) || {};
        const v = {};
        POSE_KEYS.forEach((key) => {
          if (key in pa || key in pb) {
            const base = key === 'sx' || key === 'sy' || key === 'alpha' ? 1 : 0;
            const va = key in pa ? pa[key] : base, vb = key in pb ? pb[key] : base;
            v[key] = key === 'rot' ? lerpAngle(va, vb, f) : lerp(va, vb, f);
          }
        });
        out[id] = v;
      });
      return out;
    }
    return { sample, duration, loop };
  }

  function clonePose(p) {
    const out = {};
    Object.keys(p || {}).forEach((id) => { out[id] = Object.assign({}, p[id]); });
    return out;
  }

  // 連番のこまの間を薄く重ねて見せるときの、2 枚の番号と混ぜる割合（こまの絵がそろっているときの補助）
  function frameBlend(time, fps, count, loop) {
    if (count <= 1) return { a: 0, b: 0, mix: 0 };
    let f = time * fps;
    if (loop !== false) f = ((f % count) + count) % count;
    else f = clamp(f, 0, count - 1);
    const a = Math.floor(f);
    return { a, b: loop === false ? Math.min(a + 1, count - 1) : (a + 1) % count, mix: f - a };
  }

  // ---------------------------------------------------------------------------
  // rig.json（素材の座標表）の検査。素材を受け取ったら最初にここを通す

  function validateManifest(m) {
    const errors = [];
    if (!m || typeof m !== 'object') return ['rig.json の中身がオブジェクトではない'];
    if (!Array.isArray(m.canvas) || m.canvas.length !== 2 || !m.canvas.every((v) => v > 0)) errors.push('canvas は [幅, 高さ]（正の数）で書く');
    if (!Array.isArray(m.parts) || !m.parts.length) return errors.concat('parts（部位の一覧）がない');
    const ids = new Map();
    m.parts.forEach((p, i) => {
      const where = `parts[${i}]${p && p.id ? `（${p.id}）` : ''}`;
      if (!p || typeof p.id !== 'string' || !/^[a-z][a-z0-9_]*$/.test(p.id)) errors.push(`${where}: id は小文字の英数字と _ で書く`);
      else if (ids.has(p.id)) errors.push(`${where}: id が重複している`);
      else ids.set(p.id, p);
      if (!p) return;
      if (!isPoint(p.pivot)) errors.push(`${where}: pivot（回転の中心）は [x, y] の数で書く`);
      const files = p.frames ? Object.values(p.frames) : [p.file];
      if (!files.length || !files.every((f) => typeof f === 'string' && /^[\w./-]+\.(png|webp)$/i.test(f) && !f.includes('..'))) errors.push(`${where}: file（または frames）は .png か .webp のファイル名で書く`);
      if (p.blink && !(p.frames && p.frames.open && p.frames.closed)) errors.push(`${where}: まばたきする部位は frames に open と closed が要る`);
      if (p.strand) {
        const pts = p.strand.points;
        if (!Array.isArray(pts) || pts.length < 2 || !pts.every(isPoint)) errors.push(`${where}: strand.points は根元から先へ 2 点以上`);
        else if (isPoint(p.pivot) && Math.hypot(pts[0][0] - p.pivot[0], pts[0][1] - p.pivot[1]) > 1) errors.push(`${where}: strand の最初の点は pivot（根元）と同じにする`);
      }
    });
    m.parts.forEach((p) => {
      if (p && p.parent != null && !ids.has(p.parent)) errors.push(`${p.id}: 親 ${p.parent} が見つからない`);
    });
    const roots = m.parts.filter((p) => p && p.parent == null);
    if (roots.length !== 1) errors.push(`親のない部位（いちばん元の部位）はちょうど 1 つにする（今は ${roots.length} つ）`);
    // 親をたどって輪になっていないか
    ids.forEach((p, id) => {
      const seen = new Set([id]);
      let cur = p;
      while (cur && cur.parent != null) {
        if (seen.has(cur.parent)) { errors.push(`${id}: 親をたどると輪になる`); break; }
        seen.add(cur.parent);
        cur = ids.get(cur.parent);
      }
    });
    return errors;
  }

  function isPoint(p) { return Array.isArray(p) && p.length === 2 && p.every((v) => typeof v === 'number' && isFinite(v)); }

  // ---------------------------------------------------------------------------
  // リグ: 部位の木。座標はすべて「素材のキャンバス（全部位で同じ大きさ）」の上の点で書く
  //
  // 部位の項目:
  //   id, parent, pivot: [x, y]（回転の中心）, z（重なり順。大きいほど手前）
  //   image: { img, x, y }（絵と、キャンバス上の左上の位置）または frames: { 名前: { img, x, y } }
  //   breath: { x, y, rot, sx, sy }（吸い切ったときのずれ）, idle: { x, y, rot, speed }（待機の揺らぎの幅）
  //   strand: { points, stiffness, damping, rows, cols }（揺れる房。最初の点は pivot）, blink: true（目の差分を切り替える）
  //
  // 姿勢の sx / sy はその部位の絵だけに掛け、子には掛けない（胴が伸びても頭の形は変えず、付く位置だけ上げる）。

  function createRig(defs, opt) {
    const o = Object.assign({ seed: 1, breathPerMinute: 16 }, opt || {});
    const byId = new Map();
    const parts = defs.map((d) => {
      const p = {
        id: d.id, parent: d.parent == null ? null : d.parent, pivot: d.pivot.slice(), z: d.z || 0,
        image: d.image || null, frames: d.frames || null, frame: d.frames ? Object.keys(d.frames)[0] : null,
        breath: d.breath || null, idle: d.idle || null, blink: !!d.blink, visible: d.visible !== false,
        world: IDENTITY, own: IDENTITY, children: [], strand: null, grid: null, strandDef: d.strand || null,
      };
      byId.set(p.id, p);
      return p;
    });
    parts.forEach((p) => {
      if (p.parent != null) {
        const parent = byId.get(p.parent);
        if (!parent) throw new Error(`親 ${p.parent} が見つからない（${p.id}）`);
        parent.children.push(p);
      }
    });
    const roots = parts.filter((p) => p.parent == null);
    const order = [];
    (function walk(list) { list.forEach((p) => { order.push(p); walk(p.children); }); })(roots);
    const drawOrder = parts.slice().sort((a, b) => a.z - b.z);

    parts.forEach((p) => {
      if (!p.strandDef) return;
      p.strand = createStrand(p.strandDef);
      const img = p.image || (p.frames && p.frames[p.frame]);
      if (img && img.img) {
        const w = imgWidth(img.img), h = imgHeight(img.img);
        const along = Math.abs(p.strandDef.points[p.strandDef.points.length - 1][1] - p.strandDef.points[0][1]) >= Math.abs(p.strandDef.points[p.strandDef.points.length - 1][0] - p.strandDef.points[0][0]);
        const segs = p.strandDef.points.length - 1;
        const rows = p.strandDef.rows || (along ? Math.max(4, segs * 3) : 2);
        const cols = p.strandDef.cols || (along ? clamp(Math.round((rows * w) / Math.max(1, h)), 2, 8) : Math.max(4, segs * 3));
        p.grid = createGrid(img.x, img.y, w, h, cols, rows);
      }
    });

    const blinker = createBlinker({ seed: o.seed });
    const state = {
      x: 0, y: 0, rot: 0, scale: 1, time: 0, breath: 0, blink: 0,
      breathPerMinute: o.breathPerMinute, breathAmount: 1, idleAmount: 1,
      wind: [0, 0], stiffnessScale: 1, offsets: {},
    };

    function rootMatrix() {
      return multiply(multiply(translate(state.x, state.y), rotate(state.rot)), scale(state.scale));
    }

    // 部位ごとの姿勢（呼吸・待機の揺らぎ・外から足した offsets の合計）。
    // breath の sx・sy は伸び縮みの量（0.02 なら 2% 伸びる）、offsets の sx・sy・alpha は掛ける倍率
    function poseOf(p) {
      const v = { x: 0, y: 0, rot: 0, sx: 1, sy: 1, alpha: 1 };
      const b = p.breath, k = state.breath * state.breathAmount;
      if (b) {
        v.x += (b.x || 0) * k; v.y += (b.y || 0) * k; v.rot += (b.rot || 0) * k;
        v.sx += (b.sx || 0) * k; v.sy += (b.sy || 0) * k;
      }
      if (p.idle) {
        const sp = p.idle.speed || 0.25, seed = hashString(p.id), a = state.idleAmount;
        v.x += (p.idle.x || 0) * noise1(state.time * sp, seed) * a;
        v.y += (p.idle.y || 0) * noise1(state.time * sp, seed + 7) * a;
        v.rot += (p.idle.rot || 0) * noise1(state.time * sp, seed + 13) * a;
      }
      const off = state.offsets[p.id];
      if (off) {
        v.x += off.x || 0; v.y += off.y || 0; v.rot += off.rot || 0;
        if (off.sx !== undefined) v.sx *= off.sx;
        if (off.sy !== undefined) v.sy *= off.sy;
        if (off.alpha !== undefined) v.alpha *= off.alpha;
      }
      return v;
    }

    // 行列を計算する。world: 部位の軸を原点にした座標 → 画面、sheet: 素材のキャンバスの座標 → 画面
    function solve() {
      const base = rootMatrix();
      order.forEach((p) => {
        const pose = poseOf(p);
        p.pose = pose;
        let attach;
        if (p.parent == null) attach = multiply(base, translate(p.pivot[0] + pose.x, p.pivot[1] + pose.y));
        else {
          const parent = byId.get(p.parent);
          const dx = (p.pivot[0] - parent.pivot[0]) * parent.pose.sx, dy = (p.pivot[1] - parent.pivot[1]) * parent.pose.sy;
          attach = multiply(parent.world, translate(dx + pose.x, dy + pose.y));
        }
        p.world = multiply(attach, rotate(pose.rot));
        p.own = multiply(p.world, scale(pose.sx, pose.sy));
        p.sheet = multiply(p.own, translate(-p.pivot[0], -p.pivot[1]));
        p.anchor = multiply(p.world, translate(-p.pivot[0], -p.pivot[1]));
      });
    }

    function update(dt) {
      const step = clamp(dt, 0, MAX_DT);
      state.time += step;
      state.breath = breath(state.time, { perMinute: state.breathPerMinute });
      state.blink = blinker.update(step);
      solve();
      parts.forEach((p) => {
        if (p.blink && p.frames) p.frame = eyeFrame(state.blink, ['open', 'half', 'closed'].filter((n) => p.frames[n]));
        if (p.strand) p.strand.update(p.anchor, step, state.wind, state.stiffnessScale);
      });
    }

    function resetPhysics() {
      solve();
      parts.forEach((p) => { if (p.strand) p.strand.reset(p.anchor); });
    }

    // view: 画面の座標 → キャンバスの画素の行列（端末の画素の細かさなど）
    function draw(ctx, view, debug) {
      const v = view || IDENTITY;
      drawOrder.forEach((p) => {
        if (!p.visible) return;
        const img = p.frames ? p.frames[p.frame] : p.image;
        if (!img || !img.img) return;
        ctx.save();
        ctx.globalAlpha = clamp(p.pose ? p.pose.alpha : 1, 0, 1);
        // 固定端を持つ衣装などの格子は原画座標のまま受け、親の移動を一度だけ掛ける。
        if (p.mesh) {
          drawGrid(ctx, img, p.mesh, multiply(v, p.sheet));
        } else if (p.strand && p.grid && p.strand.points) {
          const srcWorld = p.grid.src.map((s) => apply(p.anchor, s[0], s[1]));
          p.grid.dst = skinToChain(srcWorld, p.strand.restWorld, p.strand.points);
          drawGrid(ctx, img, p.grid, v);
        } else {
          const m = multiply(v, p.sheet);
          ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
          ctx.drawImage(img.img, img.x, img.y);
        }
        ctx.restore();
      });
      if (debug) drawDebug(ctx, v);
    }

    function drawDebug(ctx, v) {
      ctx.save();
      ctx.setTransform(v[0], v[1], v[2], v[3], v[4], v[5]);
      const px = 1 / Math.hypot(v[0], v[1]);
      ctx.lineWidth = 1.5 * px;
      parts.forEach((p) => {
        if (p.grid && p.strand && p.strand.points) {
          ctx.strokeStyle = 'rgba(40,110,200,.45)';
          const { cols, rows, dst } = p.grid;
          ctx.beginPath();
          for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) {
            const i = r * (cols + 1) + c;
            if (c < cols) { ctx.moveTo(dst[i][0], dst[i][1]); ctx.lineTo(dst[i + 1][0], dst[i + 1][1]); }
            if (r < rows) { ctx.moveTo(dst[i][0], dst[i][1]); ctx.lineTo(dst[i + cols + 1][0], dst[i + cols + 1][1]); }
          }
          ctx.stroke();
          ctx.strokeStyle = 'rgba(30,140,90,.9)';
          ctx.beginPath();
          p.strand.points.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])));
          ctx.stroke();
        }
        const o = apply(p.world, 0, 0);
        if (p.parent != null) {
          const q = apply(byId.get(p.parent).world, 0, 0);
          ctx.strokeStyle = 'rgba(200,60,40,.8)';
          ctx.beginPath(); ctx.moveTo(q[0], q[1]); ctx.lineTo(o[0], o[1]); ctx.stroke();
        }
        ctx.fillStyle = 'rgba(200,60,40,.95)';
        ctx.beginPath(); ctx.arc(o[0], o[1], 3.2 * px, 0, Math.PI * 2); ctx.fill();
      });
      ctx.restore();
    }

    // 素材のキャンバスの点が、今どこに描かれるか（当たり判定や吹き出しの位置合わせに）
    function sheetPoint(id, x, y) { const p = byId.get(id); return p ? apply(p.sheet, x, y) : null; }

    solve();
    return {
      parts, state, update, draw, solve, resetPhysics, sheetPoint, blinker,
      part: (id) => byId.get(id),
      get order() { return order.map((p) => p.id); },
      get drawOrder() { return drawOrder.map((p) => p.id); },
    };
  }

  function hashString(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return h >>> 0;
  }

  function imgWidth(img) { return img.naturalWidth || img.width || 0; }
  function imgHeight(img) { return img.naturalHeight || img.height || 0; }

  // 三角形ごとに切り抜いて、絵を曲げた形で描く
  function drawGrid(ctx, img, grid, view) {
    const { cols, rows, src, dst } = grid;
    // 左・上・下に固定部分があれば、一度に描く。縫い目で隙間が開かないよう半画素重ねる。
    const x0 = grid.startCol || 0, y0 = grid.startRow || 0, y1 = grid.endRow ?? rows;
    if (x0 || y0 || y1 < rows) {
      const [left, top] = src[0], [right, bottom] = src[src.length - 1];
      const [seam, start] = src[y0 * (cols + 1) + x0], end = src[y1 * (cols + 1)][1];
      const pad = 0.5 / Math.hypot(view[0], view[1]);
      ctx.save();
      ctx.setTransform(...view);
      ctx.beginPath();
      if (x0) ctx.rect(left, top, seam - left + pad, bottom - top);
      if (y0) ctx.rect(left, top, right - left, start - top + pad);
      if (y1 < rows) ctx.rect(left, end - pad, right - left, bottom - end + pad);
      ctx.clip();
      ctx.drawImage(img.img, img.x, img.y);
      ctx.restore();
    }
    for (let r = y0; r < y1; r++) {
      for (let c = x0; c < cols; c++) {
        const i0 = r * (cols + 1) + c, i1 = i0 + 1, i2 = i0 + cols + 1, i3 = i2 + 1;
        drawTriangle(ctx, img, src[i0], src[i1], src[i3], dst[i0], dst[i1], dst[i3], view);
        drawTriangle(ctx, img, src[i0], src[i3], src[i2], dst[i0], dst[i3], dst[i2], view);
      }
    }
  }

  function drawTriangle(ctx, img, s0, s1, s2, d0, d1, d2, view) {
    const m = triangleAffine(s0, s1, s2, d0, d1, d2);
    if (!m) return;
    const v0 = apply(view, d0[0], d0[1]), v1 = apply(view, d1[0], d1[1]), v2 = apply(view, d2[0], d2[1]);
    // 隣の三角形とのあいだに細い隙間が見えないよう、切り抜きだけを重心から 1.5 画素ふくらませる
    // （0.7 画素では、縁のぼかしが重なりきらずに薄い斜めの線が見えた）
    const cx = (v0[0] + v1[0] + v2[0]) / 3, cy = (v0[1] + v1[1] + v2[1]) / 3;
    const grow = (p) => { const dx = p[0] - cx, dy = p[1] - cy, d = Math.hypot(dx, dy) || 1; return [p[0] + (dx / d) * 1.5, p[1] + (dy / d) * 1.5]; };
    const a = grow(v0), b = grow(v1), c = grow(v2);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(c[0], c[1]); ctx.closePath();
    ctx.clip();
    const t = multiply(view, m);
    ctx.setTransform(t[0], t[1], t[2], t[3], t[4], t[5]);
    ctx.drawImage(img.img, img.x, img.y);
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // 素材の読み込み（ブラウザだけ）

  // 全部位を同じ大きさのキャンバスで書き出した PNG の、透明な余白を切り詰める（描く人は位置合わせを気にせずに済む）
  function trimImage(img) {
    const w = imgWidth(img), h = imgHeight(img);
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const g = cv.getContext('2d');
    g.drawImage(img, 0, 0);
    const box = alphaBounds(g.getImageData(0, 0, w, h).data, w, h);
    if (!box) return { img: cv, x: 0, y: 0, empty: true };
    const out = document.createElement('canvas');
    out.width = box.w; out.height = box.h;
    out.getContext('2d').drawImage(cv, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
    return { img: out, x: box.x, y: box.y };
  }

  // RGBA の並びから、透明でない画素を囲む四角（なければ null）。1 画素の余白を足す
  function alphaBounds(data, w, h) {
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (data[(y * w + x) * 4 + 3] > 0) {
          if (x < x0) x0 = x; if (x > x1) x1 = x;
          if (y < y0) y0 = y; if (y > y1) y1 = y;
        }
      }
    }
    if (x1 < 0) return null;
    x0 = Math.max(0, x0 - 1); y0 = Math.max(0, y0 - 1);
    x1 = Math.min(w - 1, x1 + 1); y1 = Math.min(h - 1, y1 + 1);
    return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }

  // rig.json と、読み込んで切り詰めた絵（ファイル名 → { img, x, y }）からリグを組む
  function fromManifest(m, images, opt) {
    const errors = validateManifest(m);
    if (errors.length) throw new Error('rig.json の誤り: ' + errors.join(' / '));
    const pick = (file) => {
      const im = images[file];
      if (!im) throw new Error(`絵 ${file} が読み込まれていない`);
      return im;
    };
    const defs = m.parts.map((p) => {
      const d = Object.assign({}, p);
      if (p.frames) {
        d.frames = {};
        Object.keys(p.frames).forEach((k) => { d.frames[k] = pick(p.frames[k]); });
      } else d.image = pick(p.file);
      return d;
    });
    return createRig(defs, Object.assign({ breathPerMinute: m.breathPerMinute || 16 }, opt || {}));
  }

  function loadImage(url) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`絵 ${url} を読み込めない`));
      img.src = url;
    });
  }

  // base: rig.json のあるフォルダ（相対パス）。例: loadRig('assets/rig/momiji/')
  async function loadRig(base, opt) {
    const res = await fetch(base + 'rig.json');
    if (!res.ok) throw new Error('rig.json を読み込めない');
    const m = await res.json();
    const errors = validateManifest(m);
    if (errors.length) throw new Error('rig.json の誤り: ' + errors.join(' / '));
    const files = new Set();
    m.parts.forEach((p) => (p.frames ? Object.values(p.frames) : [p.file]).forEach((f) => files.add(f)));
    const images = {};
    await Promise.all([...files].map(async (f) => { images[f] = trimImage(await loadImage(base + f)); }));
    return fromManifest(m, images, opt);
  }

  const Ugoki = {
    IDENTITY, multiply, translate, rotate, scale, apply, invert, triangleAffine,
    clamp, lerp, lerpAngle, ease, rng, noise1,
    breath, createBlinker, eyeFrame, createSpring, createStrand,
    createGrid, skinToChain, nearestOnChain, createTimeline, frameBlend,
    validateManifest, createRig, fromManifest, alphaBounds, trimImage, loadImage, loadRig, drawGrid,
  };

  root.Ugoki = Ugoki;
  if (typeof module !== 'undefined' && module.exports) module.exports = Ugoki;
})(typeof window !== 'undefined' ? window : globalThis);
