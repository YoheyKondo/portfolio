// 立ち上がりと遮蔽。向きと隠れ方は原画、体重移動と関節の軌跡はゲーム内の座標で持つ。
(function () {
  'use strict';

  const limit = (x) => Math.min(1, Math.max(0, x));
  const smooth = (x) => { const t = limit(x); return t * t * (3 - 2 * t); };
  const mix = (a, b, t) => a + (b - a) * t;
  const along = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t)];
  const add = ([x, y], u, v) => [x + u, y + v];
  const area = ([x, y], [u, v], [a, b]) => (u - x) * (b - y) - (a - x) * (v - y);
  const names = ['shoulder', 'elbow', 'grip', 'waist', 'hemL', 'hemR', 'pelvis', 'kneeL', 'kneeR',
    'ankleL', 'ankleR', 'nape', 'chamber', 'muzzle'];

  // 折り返す点で止まる単調な三次補間。接地中、隣の点の速度で靴が滑らないようにする。
  function tangent(keys, i, name) {
    if (!i || i === keys.length - 1) return 0;
    if (keys[i].slopes) return keys[i].slopes[name];
    const prev = keys[i - 1], key = keys[i], next = keys[i + 1];
    const a = (key[name] - prev[name]) / (key.at - prev.at);
    const b = (next[name] - key[name]) / (next.at - key.at);
    return a * b <= 0 ? 0 : 2 * a * b / (a + b);
  }

  function segment(keys, t) {
    let i = 0;
    while (i < keys.length - 2 && t > keys[i + 1].at) i++;
    const a = keys[i], b = keys[i + 1], span = b.at - a.at;
    return { i, a, b, span, u: limit((t - a.at) / span) };
  }

  function sample(keys, t, groundOnly = false) {
    const { i, a, b, u, span } = segment(keys, t);
    const track = (name) => mix(a[name], b[name], smooth(u)) +
      span * u * (1 - u) * ((1 - u) * tangent(keys, i, name) - u * tangent(keys, i + 1, name));
    if (groundOnly) return track('ground');
    const s = { crown: [track('x'), track('y')], heel: [track('footX'), track('ground')], boot: track('boot') };
    for (const name of names) s[name] = [track(name + 'X'), track(name + 'Y')];
    return s;
  }

  // 肘や膝の外側は骨の法線方向へ幅を取る。手と銃は同じ角度で回し、ブーツは足首で曲げる。
  function surface(s) {
    const { crown, nape, shoulder, elbow, grip, waist, hemL, hemR, pelvis, kneeL, kneeR, ankleL, ankleR, heel, boot, muzzle, chamber } = s;
    const points = [crown, nape, shoulder, elbow, grip, waist, hemL, hemR, pelvis, kneeL, kneeR, ankleL, ankleR, heel, muzzle, chamber];
    const section = (a, b, t, width) => {
      const p = along(a, b, t);
      const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const x = width * Math.sin(angle), y = width * Math.cos(angle);
      points.push(add(p, x, -y), add(p, -x, y));
    };
    points.push(add(crown, -25, 13), add(crown, 24, 14), add(crown, 20, 40), add(crown, -6, 43));
    section(shoulder, elbow, 0.52, 13);
    section(elbow, grip, 0.5, 10);
    section(chamber, muzzle, 0.96, 8);
    section(waist, pelvis, 0, 20);
    section(pelvis, kneeR, 0.65, 14);
    section(kneeL, ankleL, 0.48, 12);
    section(kneeR, ankleR, 0.5, 12);
    points.push(add(kneeR, 11, 0), add(kneeL, -10, 0), add(heel, 29, -5), add(heel, -11, -4));
    for (const x of [-10, 24]) points.push(add(ankleL, x * Math.cos(boot) - 21 * Math.sin(boot), x * Math.sin(boot) + 21 * Math.cos(boot)));
    points.push([-60, -30], [270, -30], [270, 370], [-60, 370]);
    // 目・鼻・口を含む頭の周囲に境界を置き、腕の三角形が顔を横切らないようにする。
    for (const x of [-27, -16, -5, 6, 17, 28]) points.push(add(crown, x, 0), add(crown, x, 51));
    for (const y of [10, 20, 30, 40]) points.push(add(crown, -27, y), add(crown, 28, y));
    for (const x of [-20, -6, 8, 22]) points.push(add(crown, x, 45));
    return points;
  }

  // 関節の近くにだけ頂点を置く。細かい等間隔の格子を毎回描かず、原画ごとの三角形を初回に決める。
  function triangles(points) {
    const n = points.length;
    const v = points.concat([[-2000, -1000], [2400, -1000], [100, 2800]]);
    let faces = [[n, n + 1, n + 2]];
    for (let i = 0; i < n; i++) {
      const [x, y] = v[i];
      const edges = new Map();
      const edge = (a, b) => {
        const key = Math.min(a, b) * v.length + Math.max(a, b);
        if (edges.has(key)) edges.delete(key);
        else edges.set(key, [a, b]);
      };
      faces = faces.filter(([a, b, c]) => {
        const [p, q] = v[a], [r, s] = v[b], [u, w] = v[c];
        const det = ((p - x) ** 2 + (q - y) ** 2) * area(v[i], v[b], v[c]) +
          ((r - x) ** 2 + (s - y) ** 2) * area(v[i], v[c], v[a]) +
          ((u - x) ** 2 + (w - y) ** 2) * area(v[i], v[a], v[b]);
        if (det <= 0) return true;
        edge(a, b); edge(b, c); edge(c, a);
        return false;
      });
      for (const [a, b] of edges.values()) if (area(v[a], v[b], v[i]) > 1e-6) faces.push([a, b, i]);
    }
    return faces.filter((face) => face.every((i) => i < n));
  }

  function plan(data) {
    const keys = data.rise.map((k) => {
      const key = { ...k, boot: k.joints?.boot };
      for (const name of names) {
        const pt = k.joints?.[name];
        if (!Array.isArray(pt) || pt.length !== 2 || !pt.every(Number.isFinite)) throw new Error('姿勢の関節が不正です');
        [key[name + 'X'], key[name + 'Y']] = pt;
      }
      if (!Number.isFinite(key.boot)) throw new Error('足首の角度が不正です');
      return key;
    });
    const art = keys.filter((k) => data.poses[k.pose] || k.pose === 'square');
    const draw = art.find((key) => key.pose === 'draw');
    const reload = { ...draw, pose: 'reload' };
    for (const key of [...art, reload]) {
      if (key.pose === 'square') continue;
      const joints = sample(keys, key.at);
      if (key === reload) {
        if (!names.every((name) => data.poses.reload.joints?.[name]?.length === 2 &&
            data.poses.reload.joints[name].every(Number.isFinite))) throw new Error('装填の関節が不正です');
        Object.assign(joints, data.poses.reload.joints);
      }
      key.src = surface(joints);
      const [cx, cy] = key.src[0];
      key.head = key.src.map(([x, y], i) => (data.motion?.rigidHead && i === 1) ||
        (x >= cx - 27 && x <= cx + 28 && y >= cy && y <= cy + 51));
      key.faces = triangles(key.src);
      key.edges = [];
      for (const face of key.faces) {
        for (let i = 0; i < 3; i++) {
          const a = face[i], b = face[(i + 1) % 3];
          if (a > b || (key.head[a] && key.head[b])) continue;
          const [x, y] = key.src[a], [u, v] = key.src[b];
          const cheek = (a === 0 || a === 1 || (b >= 16 && b <= 19)) && key.at < 0.3;
          key.edges.push([a, b, (cheek ? 0.27 : 0.52) * Math.hypot(u - x, v - y)]);
        }
      }
    }
    // 原画ごとの数ピクセルのずれを速度の変化として拾わないよう、動く関節だけ前後で均す。
    // 支え足の着地、銃を引いた姿勢、遮蔽と射撃の端点は守る。
    const route = keys.map((key, i) => {
      const value = { ...key };
      if (!i || i >= keys.length - 2 || key === draw) return value;
      for (const name of ['shoulder', 'elbow', 'grip', 'waist', 'pelvis', 'hemL', 'hemR', 'nape', 'muzzle', 'chamber', 'kneeL', 'kneeR']) {
        for (const coord of ['X', 'Y']) {
          const prop = name + coord;
          const prev = keys[i - 1], next = keys[i + 1];
          const mid = mix(prev[prop], next[prop], (key.at - prev.at) / (next.at - prev.at));
          value[prop] += Math.max(-2, Math.min(2, 0.44 * (mid - value[prop])));
        }
      }
      return value;
    });
    // 往復で同じ曲線を通るので、関節ごとの接線を読み込み時に一度だけ求める。
    const tracks = ['x', 'y', 'footX', 'ground', 'boot', ...names.flatMap((name) => [name + 'X', name + 'Y'])];
    route.forEach((key, i) => {
      key.slopes = Object.fromEntries(tracks.map((name) => [name, tangent(route, i, name)]));
    });
    // 待機中は顔と銃を同じ量だけ動かし、身頃で変位を吸収する。
    // 姿勢間の補間用の全三角形を毎フレーム描かず、上下と身頃の三帯だけにする。
    const cover = art[0], top = Math.max(cover.gripY, cover.shoulderY);
    const bottom = Math.max(top + 12, Math.min(cover.waistY, cover.kneeRY - 12));
    const src = cover.src.slice(0, 16), faces = [];
    for (const y of [-30, top, bottom, 370]) {
      const n = src.length;
      src.push([-60, y], [270, y]);
      if (n > 16) faces.push([n - 2, n - 1, n], [n - 1, n + 1, n]);
    }
    const idle = { pose: cover.pose, x: cover.x, y: cover.y, top, bottom, src, faces };
    return { keys: route, art, draw, reload, idle };
  }

  // 腕と顔が交差するときも、同じ絵に描かれた指先が頬まで引っ張らないようにする。
  // 骨の周囲の点から順に逃がして、各辺の相対変位と三角形の圧縮を制限する。
  function bind(key, target) {
    const dst = target.map((p) => p.slice());
    const { src, faces, edges } = key;
    // 顔の領域は頭頂の移動量だけで動かす。顔の作画自体を伸縮させない。
    const [dx, dy] = dst[0].map((v, i) => v - src[0][i]);
    for (let i = 0; i < src.length; i++) if (key.head[i]) dst[i] = add(src[i], dx, dy);
    const flex = (i) => key.head[i] ? 0 : i < 2 ? 0.02 : i >= 16 ? 1 : i >= 9 ? 0.08 : 0.25;
    for (let pass = 0; pass < 6; pass++) {
      let safe = true;
      for (const [a, b, max] of edges) {
        const dx = (dst[a][0] - src[a][0]) - (dst[b][0] - src[b][0]);
        const dy = (dst[a][1] - src[a][1]) - (dst[b][1] - src[b][1]);
        const len = dx * dx + dy * dy;
        if (len <= max * max) continue;
        const d = (1 - max / Math.sqrt(len)) / (flex(a) + flex(b));
        dst[a][0] -= dx * d * flex(a);
        dst[a][1] -= dy * d * flex(a);
        dst[b][0] += dx * d * flex(b);
        dst[b][1] += dy * d * flex(b);
        if (len > 1.01 * max * max) safe = false;
      }
      if (safe) break;
    }
    for (let pass = 0; pass < 10; pass++) {
      let safe = true;
      for (const [a, b, c] of faces) {
        const ratio = area(dst[a], dst[b], dst[c]) / area(src[a], src[b], src[c]);
        if (ratio > 0.32 && ratio < 2.4) continue;
        safe = false;
        for (const i of [a, b, c]) if (!key.head[i]) dst[i] = along(dst[i], src[i], 0.18);
      }
      if (safe) return dst;
    }
    // 極端な姿勢では変位を全体で縮める。顔だけを崩して反転を回避しない。
    if (faces.every(([a, b, c]) => area(dst[a], dst[b], dst[c]) > 0)) return dst;
    for (let t = 0.5; t >= 0.0625; t *= 0.5) {
      const safe = src.map((p, i) => along(p, dst[i], t));
      if (faces.every(([a, b, c]) => area(safe[a], safe[b], safe[c]) > 0)) return safe;
    }
    return src;
  }

  function move(m, p, dt, up, reload, reduce) {
    const { riseMs, returnMs, gatherMs } = m.motion;
    const draw = m.path.draw.at;
    let ms = dt * 1000;
    if (reduce) {
      p.lower = 0;
      p.lift = Number(!!up);
      p.tuck = 0;
      p.sight = p.lift;
      p.stance = up ? 'aim' : reload && p.cycle >= 0.14 && p.cycle < 0.88 ? 'reload' : 'cover';
      return;
    }
    // 隠れ始めは今の照準から肘を引く。途中で押し直したら、残っている角度から再び狙う。
    p.lower = limit(p.lower + (up ? -1 : 1) * ms / 70);
    if (!up && p.sight > 0) {
      const used = Math.min(ms, p.sight * gatherMs);
      p.sight = Math.max(0, p.sight - used / gatherMs);
      ms -= used;
    }
    const load = reload && !up ? smooth((p.cycle - 0.02) / 0.16) * smooth((0.98 - p.cycle) / 0.14) : 0;
    const rest = Math.min(1, load * 2) * draw;
    // 装填後に銃を引き戻す間は、同じ手元の原画を通ってから立ち上がる。
    const loading = Math.max(0, 2 * load - 1);
    if (p.tuck > loading) {
      const used = Math.min(ms, (p.tuck - loading) * 60);
      p.tuck = Math.max(loading, p.tuck - used / 60);
      ms = p.tuck > 0 ? 0 : ms - used;
    }
    if (up) {
      const used = Math.min(ms, (1 - p.lift) * riseMs);
      p.lift = limit(p.lift + used / riseMs);
      if (p.lift > 1 - 1e-9) {
        p.lift = 1;
        p.sight = limit(p.sight + (ms - used) / 83);
      }
    } else if (p.lift > rest) {
      const used = Math.min(ms, (p.lift - rest) * returnMs);
      p.lift = Math.max(rest, p.lift - used / returnMs);
      ms -= used;
    } else if (reload && p.lift < rest) {
      const used = Math.min(ms, (rest - p.lift) * riseMs);
      p.lift = Math.min(rest, p.lift + used / riseMs);
      ms -= used;
    }
    if (!up && p.lift < 1e-9) p.lift = 0;
    if (!up && load > 0.5 && Math.abs(p.lift - draw) < 1e-8) p.tuck = Math.min(2 * load - 1, p.tuck + ms / 60);
    const { a, b, u } = segment(m.path.art, p.lift);
    const next = u < 0.5 ? a.pose : b.pose;
    p.stance = next === 'square' ? 'aim' : p.tuck >= 0.5 ? 'reload' : next;
  }

  const placement = (key, def) => [key.x - def.crown[0] * def.scale, key.y - def.crown[1] * def.scale];

  function frame(m, p) {
    if (p.stance === 'aim') return null;
    const path = m.path, rack = m.poses.reload;
    const tuck = p.stance === 'reload' && !p.tuck ? 1 : smooth(p.tuck);
    const s = sample(path.keys, p.lift);
    // 戻りでは重心を沈める前に肩と手首を引く。途中で反転しても遅れは連続して消える。
    if (p.lower && p.lift > path.draw.at) {
      const phase = (p.lift - path.draw.at) / (1 - path.draw.at);
      const lead = 0.028 * smooth(p.lower) * Math.sin(phase * Math.PI) ** 2;
      const arms = sample(path.keys, p.lift - lead);
      for (const name of ['shoulder', 'elbow', 'grip', 'muzzle', 'chamber']) s[name] = arms[name];
    }
    // 受け渡しの数コマで次の肩・肘・握りの実座標に近づける。戻りにも同じ接点を使う。
    const end = path.art.at(-1), prev = path.art.at(-2), start = path.art.at(-3).at;
    const reach = smooth((p.lift - start) / ((end.at + prev.at) / 2 - start)) * (1 - p.flinch);
    if (reach) {
      const join = (name, id, pt = m.rig.part(id).pivot) => {
        s[name] = along(s[name], m.rig.sheetPoint(id, ...pt), reach);
      };
      join('nape', 'head', m.nape);
      join('shoulder', 'shoulder');
      join('elbow', 'arm_r');
      join('grip', 'hand_r');
      join('muzzle', 'gun', m.muzzle);
      join('chamber', 'gun', m.chamber);
      join('waist', 'body');
    }
    if (tuck) {
      for (const name of names) s[name] = along(s[name], rack.joints[name], tuck);
    }
    const { coverLift, coverLean } = m.motion;
    const breath = (coverLift || coverLean) && !tuck && p.lift < path.draw.at
      ? m.rig.state.breath * m.rig.state.breathAmount * (1 - smooth(p.lift / path.draw.at)) : 0;
    const key = !p.lift && breath ? path.idle : p.stance === 'reload' ? path.reload : path.art.find((k) => k.pose === p.stance);
    const foot = s.heel;
    const tilt = -0.035 * p.flinch, cos = Math.cos(tilt), sin = Math.sin(tilt);
    const hit = ([x, y]) => !tilt ? [x, y] : [foot[0] + (x - foot[0]) * cos - (y - foot[1]) * sin,
      foot[1] + (x - foot[0]) * sin + (y - foot[1]) * cos];
    const rest = (p.lift === 0 && !tuck) || tuck === 1;
    let dst = rest ? key.src : bind(key, surface(s));
    if (breath) {
      const { top, bottom } = path.idle;
      const breathe = ([x, y]) => {
        const amount = breath * limit((bottom - y) / (bottom - top));
        return [x + amount * coverLean, y - amount * coverLift];
      };
      // 最初の踏み出しも同じ変位から始める。毛根・銃口を含む上体だけを追従させる。
      dst = dst.map(breathe);
      for (const name of ['crown', 'nape', 'shoulder', 'elbow', 'grip', 'muzzle', 'chamber']) s[name] = breathe(s[name]);
    }
    // 変形を抑えたときも、銃口・発光窓・毛根は実際に描く頂点を使う。
    const cartridge = p.stance === 'reload' ? hit(add(dst[15], (rack.cartridge[0] - rack.chamber[0]) * rack.scale,
      (rack.cartridge[1] - rack.chamber[1]) * rack.scale)) : null;
    return { key, joints: s, dst, tilt, nape: hit(dst[1]), heel: foot, sway: p.locks,
      muzzle: hit(dst[14]), chamber: hit(dst[15]), cartridge };
  }

  function drawSkin(g, m, key, dst, x, y) {
    const def = m.poses[key.pose], img = m.frames[key.pose].body;
    const w = img.width * def.scale, h = img.height * def.scale, src = key.src;
    if (src === dst) {
      g.drawImage(img, x, y, w, h);
      return;
    }
    for (const [a, b, c] of key.faces) {
      const matrix = m.path.affine(src[a], src[b], src[c], dst[a], dst[b], dst[c]);
      const l = Math.max(x, Math.min(src[a][0], src[b][0], src[c][0]) - 3);
      const t = Math.max(y, Math.min(src[a][1], src[b][1], src[c][1]) - 3);
      const r = Math.min(x + w, Math.max(src[a][0], src[b][0], src[c][0]) + 3);
      const bottom = Math.min(y + h, Math.max(src[a][1], src[b][1], src[c][1]) + 3);
      if (!matrix || l >= r || t >= bottom) continue;
      const cx = (dst[a][0] + dst[b][0] + dst[c][0]) / 3;
      const cy = (dst[a][1] + dst[b][1] + dst[c][1]) / 3;
      g.save();
      g.beginPath();
      for (const j of [a, b, c]) {
        const dx = dst[j][0] - cx, dy = dst[j][1] - cy;
        const f = 1 + 0.78 / Math.max(1, Math.hypot(dx, dy));
        g.lineTo(cx + dx * f, cy + dy * f);
      }
      g.closePath();
      g.clip();
      g.transform(...matrix);
      g.drawImage(img, (l - x) / def.scale, (t - y) / def.scale, (r - l) / def.scale, (bottom - t) / def.scale, l, t, r - l, bottom - t);
      g.restore();
    }
  }

  function draw(g, m, f, k, ox, oy) {
    const { key, dst, heel, tilt, nape } = f, def = m.poses[key.pose];
    const lock = () => {
      if (!def.nape) return;
      g.save();
      m.drawLocks(g, [k, 0, 0, k, (ox + nape[0]) * k, (oy + nape[1]) * k]);
      g.restore();
    };
    if (def.behind) lock();
    g.save();
    g.translate(...heel);
    g.rotate(tilt);
    g.translate(-heel[0], -heel[1]);
    const [x, y] = def.crown ? placement(key, def) : [def.left, 267 - def.base * def.scale];
    drawSkin(g, m, key, dst, x, y);
    g.restore();
    if (!def.behind) lock();
  }

  const api = { plan, move, frame, draw, sample, ground: (m, p) => p.stance === 'aim' ? m.rise.at(-1).ground : sample(m.path.keys, p.lift, true) };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.KUStance = api;
})();
