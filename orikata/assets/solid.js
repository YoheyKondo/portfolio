// おりかたの「立体の完成形」：箱や玉など、平らに折り終えたあとで立体にする作品の形と、それを好きな向きから見た絵の計算。
// 画面には触れず、描く図形の座標だけを返す。描くのは app.js。
//
// 座標: x は右、y は上、z は手前。面は頂点を左回り（手前から見て）に並べ、その向きを「表の向き」とする。
//   面の out は表の向きから見える紙の面、in はその裏から見える紙の面（'A' は折り始めに上だった面、'B' はその裏、'#rrggbb' は色そのもの）。
//   cull が true の面は、裏から見るときは描かない（閉じた形の内側や、底の外と内のように重なった面）。
// Why not 折りの計算（geom.js）を立体に広げる: 箱を起こす・ふくらませるといった最後の一手は、
//   紙が曲がったり押し込まれたりして平らな面の折り返しでは表せない。完成した形だけを別に持ち、指で回して見せる。
(function () {
  'use strict';

  const PITCH_MIN = -1.45, PITCH_MAX = 1.45;
  const clampPitch = (p) => Math.max(PITCH_MIN, Math.min(PITCH_MAX, p));
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]); return l < 1e-12 ? [0, 0, 0] : [v[0] / l, v[1] / l, v[2] / l]; };

  // 縦の軸（y）まわりに yaw、そのあと横の軸（x）まわりに pitch だけ回す。pitch が正なら上から見下ろす向き
  function turn(p, yaw, pitch) {
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const x1 = p[0] * cy + p[2] * sy, z1 = -p[0] * sy + p[2] * cy;
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    return [x1, p[1] * cp - z1 * sp, p[1] * sp + z1 * cp];
  }
  // 面の向き（頂点の並びから。三角より多い頂点でも平らでなくても使える）
  function normal(pts) {
    let n = [0, 0, 0];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      n = [n[0] + (a[1] - b[1]) * (a[2] + b[2]), n[1] + (a[2] - b[2]) * (a[0] + b[0]), n[2] + (a[0] - b[0]) * (a[1] + b[1])];
    }
    return norm(n);
  }
  function center(pts) {
    const c = [0, 0, 0];
    for (const p of pts) { c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; }
    return c.map((v) => v / pts.length);
  }

  const LIGHT = norm([-0.45, 0.75, 0.6]);
  // 向き view（{ yaw, pitch }）から見た絵：面ごとに { pts: 画面の座標（y は下向き）, front, color, shade, key }
  //   front は折り始めに上だった面（A）が見えているか。color は面に色を直に決めたときだけ入る
  //   遠い面から順に並べる（手前の面があとに描かれて上に重なる）
  //   Why not 面を切り分けて正しく重ねる: 箱や玉のような形なら、重心の奥行きで並べ、重なった面を cull で裏から描かなければ足りる
  function project(faces, view) {
    let r = 0;
    for (const f of faces) for (const p of f.pts) r = Math.max(r, Math.hypot(p[0], p[1], p[2]));
    r = r || 1;
    const out = [];
    for (const f of faces) {
      const p3 = f.pts.map((p) => turn(p, view.yaw, view.pitch));
      const n = normal(p3);
      const facing = n[2] > 1e-9; // 真横を向いた面は裏向きとして扱う（閉じた形なら見えない）
      if (f.cull && !facing) continue;
      const side = facing ? f.out : f.in;
      const nv = facing ? n : n.map((v) => -v);
      const persp = (q) => { const k = 1 + 0.12 * q[2] / r; return [q[0] * k, -q[1] * k]; };
      const item = { pts: p3.map(persp), front: side === 'A', shade: 0.62 + 0.38 * Math.max(0, dot(nv, LIGHT)), key: center(p3)[2] };
      if (side !== 'A' && side !== 'B') item.color = side;
      out.push(item);
    }
    out.sort((a, b) => a.key - b.key);
    return out;
  }

  // ---- 形 ----
  // 四角い面（左回りの 4 点）を、対角線で 4 つの三角に分ける（折り筋を見せるため）
  function quad4(q, outSide, inSide, cull) {
    const c = center(q);
    return [0, 1, 2, 3].map((i) => ({ pts: [q[i], q[(i + 1) % 4], c], out: outSide, in: inSide, cull }));
  }
  // ふたのない箱（ます）：底の半分の幅 a、高さ h。外も内も色の面（B）
  //   底の内側は、4 つの角を中心へ折り込んだ三角が見える
  function box(a, h, side) {
    const s = side || 'B';
    const faces = [];
    // 底（外から見ると下向き）
    faces.push({ pts: [[-a, 0, -a], [a, 0, -a], [a, 0, a], [-a, 0, a]], out: s, in: s, cull: true });
    // 底の内側：中心で合わさる 4 つの三角
    faces.push(...quad4([[-a, 0, a], [a, 0, a], [a, 0, -a], [-a, 0, -a]], s, s, true));
    // 4 つの壁（外向きが表）
    const corners = [[-a, -a], [a, -a], [a, a], [-a, a]];
    for (let i = 0; i < 4; i++) {
      const [x0, z0] = corners[(i + 1) % 4], [x1, z1] = corners[i];
      faces.push({ pts: [[x0, 0, z0], [x1, 0, z1], [x1, h, z1], [x0, h, z0]], out: s, in: s });
    }
    return faces;
  }
  // 立方体（ふくらませた ふうせん）：半分の辺 a。どの面も対角線の折り筋が見える
  function cube(a, side) {
    const s = side || 'B';
    const v = (x, y, z) => [x * a, y * a, z * a];
    const quads = [
      [v(-1, -1, 1), v(1, -1, 1), v(1, 1, 1), v(-1, 1, 1)],
      [v(1, -1, -1), v(-1, -1, -1), v(-1, 1, -1), v(1, 1, -1)],
      [v(1, -1, 1), v(1, -1, -1), v(1, 1, -1), v(1, 1, 1)],
      [v(-1, -1, -1), v(-1, -1, 1), v(-1, 1, 1), v(-1, 1, -1)],
      [v(-1, 1, 1), v(1, 1, 1), v(1, 1, -1), v(-1, 1, -1)],
      [v(-1, -1, -1), v(1, -1, -1), v(1, -1, 1), v(-1, -1, 1)]
    ];
    return quads.flatMap((q) => quad4(q, s, s, true));
  }

  // 作品の名前 → 形。形の大きさは、正方形の紙（1 辺 1）から折ったときの大きさに合わせる
  const S2 = Math.SQRT2;
  const SOLIDS = {
    // ます：座ぶとん折りの正方形（1 辺 1/√2）の 4 分の 1 ずつを壁にする
    masu: () => box(S2 / 8, S2 / 8),
    // ふうせん：平らなふうせん（1 辺 1/(2√2) のひし形）をふくらませる。立方体の 1 辺はおよそその 3 分の 2
    balloon: () => cube(S2 / 12)
  };
  function solidOf(name) {
    const make = SOLIDS[name];
    if (!make) throw new Error('立体の形がありません: ' + name);
    return make();
  }
  // はじめに見せる向き：少し斜め上から
  const START = { yaw: -0.6, pitch: 0.7 };

  const SOLID = { turn, normal, project, box, cube, solidOf, SOLIDS, START, clampPitch };
  if (typeof module !== 'undefined' && module.exports) module.exports = SOLID;
  else window.OrikataSolid = SOLID;
})();
