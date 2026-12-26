// おりかたの作品と手順のデータ。折り線などの形は geom.js が計算し、ここには「どこをどこへ折るか」と説明の文だけを書く。
//
// 点の書き方: [x, y] は紙の上の点（0〜1、y は下向き）。{ f: [x, y] } はいま折れている形の上の点。
// 線の書き方: { thru: [点, 点] } 2 点を通る線、{ onto: [点, 点] } 1 つめの点を 2 つめに重ねる折り線、
//   { bis: [頂点, 点, 点] } 角の二等分線（2 つの辺を重ねる折り線）。
// pick は「どの面を折るか」。紙の点、または { f: [x, y], k: n }（その場所で上から n 枚め。負なら下から）。
//
// Why 作品は伝承作品だけ: 鶴・紙ひこうき・かぶと・ふうせんなどは昔から広く伝わる折り方で、作者のいる作品の図は写していない。
//   折り図はどれも、この手順データから geom.js が計算して描いている。
(function () {
  'use strict';

  const S2 = Math.SQRT2;
  const rad = (d) => d * Math.PI / 180;
  const unit = (v) => { const l = Math.hypot(v[0], v[1]); return [v[0] / l, v[1] / l]; };
  // 説明の文を手順に付ける。数が合わないと、どこかの説明がずれるので止める
  function withText(id, steps, texts) {
    if (steps.length !== texts.length) throw new Error(id + ': 手順 ' + steps.length + ' 個に説明が ' + texts.length + ' 個');
    return steps.map((s, i) => Object.assign({}, s, { text: texts[i] }));
  }
  // 紙の点をすべて写して、反対側の同じ手順を作る（{ f: … } の点は写さない）
  const mapStep = (s, fn) => JSON.parse(JSON.stringify(s), (k, v) =>
    (Array.isArray(v) && v.length === 2 && typeof v[0] === 'number' && k !== 'f') ? fn(v) : v);
  const flip = (p) => [1 - p[0], 1 - p[1]];

  // ---- 正方基本形と鶴の基本形 ----
  const O = [0.5, 0.5];
  // 袋を開いてつぶす: 手前の層（上の三角）が折り筋をまたいで右へ、うしろの層は左に残り、それぞれの外側半分を内へたたむ
  const sqA = [
    { line: { thru: [O, [0, 0]] }, move: [0.5, 0.2], pick: [[0.5, 0.2]], barrier: [{ thru: [O, [0, 0]] }, { thru: [O, [1, 0]] }] },
    { line: { thru: [O, [0.5, 0]] }, move: [0.75, 0.1], pick: [[0.75, 0.1]] },
    { line: { thru: [O, [1, 0.5]] }, move: [0.95, 0.2], pick: [[0.95, 0.2]] }
  ];
  const sqB = [
    { line: { thru: [O, [0, 0]] }, move: [0.2, 0.5], pick: [[0.2, 0.5]], barrier: [{ thru: [O, [0, 0]] }, { thru: [O, [0, 1]] }] },
    { line: { thru: [O, [0, 0.5]] }, move: [0.1, 0.75], pick: [[0.1, 0.75]] },
    { line: { thru: [O, [0.5, 1]] }, move: [0.2, 0.95], pick: [[0.2, 0.95]] }
  ];
  const prelim = withText('prelim', [
    { line: { onto: [[1, 1], [0, 0]] } },
    { line: { onto: [[1, 0], [0, 1]] } },
    { folds: sqA },
    { kind: 'turn' },
    { folds: sqB },
    { kind: 'rotate', angle: 180 }
  ], [
    '色の面を外にして、三角に半分に折ります。',
    'さらに三角に半分に折ります。',
    '手前の1枚の袋を開いて、四角につぶします。',
    '裏返します。',
    'こちら側も袋を開いて、四角につぶします。これを「正方基本形」といいます。',
    '向きを変えて、開いている角を下にします。'
  ]);
  const PL = [S2 / 2 - 0.5, 0.5], PR = [0.5, 1.5 - S2 / 2], CF = [0, 1];
  const kiteL = { line: { thru: [CF, PL] }, move: [0, 0.5], pick: [[0.05, 0.55]] };
  const kiteR = { line: { thru: [CF, PR] }, move: [0.5, 1], pick: [[0.45, 0.95]] };
  const petal = [
    Object.assign({ kind: 'crease' }, kiteR),
    Object.assign({ kind: 'crease' }, kiteL),
    { kind: 'crease', line: { thru: [PL, PR] }, move: O, pick: [[0.45, 0.52], [0.48, 0.55]], barrier: [{ thru: [O, CF] }] },
    { folds: [kiteL, kiteR, { line: { thru: [PL, PR] }, move: CF, pick: [[0.1, 0.88]], barrier: [{ thru: [PL, PR] }] }] }
  ];
  const birdBase = [
    ...prelim,
    ...withText('bird', petal, [
      '手前の1枚の左下の辺を、真ん中の線に合わせて折り目を付けます。',
      '右下の辺も、同じように折り目を付けます。',
      '上の三角を下に折って折り目を付け、もどします。',
      '手前の1枚の下の角を持ち上げ、折り目にそって左右を内側にたたみながら、上へ開きます（花弁折り）。'
    ]),
    { kind: 'turn', text: '裏返します。' },
    ...withText('bird', petal.map((s) => mapStep(s, flip)), [
      'こちら側も、手前の1枚の左下の辺を真ん中の線に合わせて折り目を付けます。',
      '右下の辺も折り目を付けます。',
      '上の三角を下に折って折り目を付け、もどします。',
      '下の角を持ち上げて、左右を内側にたたみながら上へ開きます。これで「鶴の基本形」です。'
    ])
  ];

  // ---- 鶴 ----
  const HW = (S2 - 1) / 2;
  const cc = 0.5 - S2 / 4, w0 = 0.5 * Math.tan(Math.PI / 16);
  const narrow = (sx) => ({ line: { bis: [{ f: [cc, 0.5] }, { f: [cc + sx * HW, 0] }, { f: [cc, 0] }] }, pick: [{ f: [cc + sx * 0.13, 0.17] }] });
  const legFold = (sx) => {
    const y1 = 0.08, th = rad(15);
    const p = [cc, y1], q = [cc + sx * Math.cos(th), y1 + Math.sin(th)];
    return { line: { thru: [{ f: p }, { f: q }] }, move: { f: [cc + sx * 0.01, 0.45] }, pick: [{ f: [cc + sx * 0.01, 0.35] }], mode: 'in' };
  };
  const tipL = [cc - 0.42 * 0.5, 0.08 - 0.42 * 0.866];
  const uh = [-0.5, -0.866], Q = [tipL[0] - 0.09 * uh[0], tipL[1] - 0.09 * uh[1]];
  const head = {
    line: { thru: [{ f: Q }, { f: [Q[0] - 0.966, Q[1] - 0.259] }] },
    move: { f: [tipL[0] - 0.01 * uh[0], tipL[1] - 0.01 * uh[1]] },
    pick: [{ f: [tipL[0] - 0.03 * uh[0], tipL[1] - 0.03 * uh[1]] }],
    mode: 'in'
  };
  // 羽の付け根: 細く折った部分の上のはし
  const WING_Y = -(HW - w0) / (HW / 0.5 + Math.tan(Math.PI / 16));
  const wingLine = { thru: [{ f: [0, WING_Y] }, { f: [1, WING_Y] }] };
  const crane = [...birdBase, ...withText('crane', [
    narrow(-1), narrow(1), { kind: 'turn' }, narrow(-1), narrow(1),
    legFold(-1), legFold(1), head,
    { line: wingLine, move: { f: [cc, -0.45] }, pick: [{ f: [cc + 0.02, -0.4] }] },
    { line: wingLine, move: { f: [cc, -0.45] }, pick: [{ f: [cc + 0.02, -0.4], k: -1 }], mode: 'm' }
  ], [
    '手前の1枚の左下の辺を、真ん中の線に合わせて細く折ります。',
    '右下の辺も、真ん中の線に合わせて細く折ります。',
    '裏返します。',
    'こちら側も、左下の辺を真ん中の線に合わせて細く折ります。',
    '右下の辺も細く折ります。',
    '左の細い部分を、中割り折りで斜め上に折り上げます。これが首になります。',
    '右の細い部分も中割り折りで折り上げます。これがしっぽです。',
    '首の先を中割り折りで下に折って、頭を作ります。',
    '手前の羽を下に折ります。',
    'うしろの羽も下に折ります。羽を広げて形を整えたら完成です。'
  ])];

  // ---- はばたく鳥 ----
  const reflectPt = (p, a, d) => {
    const v = [p[0] - a[0], p[1] - a[1]], t = v[0] * d[0] + v[1] * d[1];
    return [a[0] + 2 * t * d[0] - v[0], a[1] + 2 * t * d[1] - v[1]];
  };
  const legRev = (sx, y1, deg) => {
    const th = rad(deg), d = [sx * Math.cos(th), Math.sin(th)];
    const p = [cc, y1];
    return {
      step: { line: { thru: [{ f: p }, { f: [p[0] + d[0], p[1] + d[1]] }] }, move: { f: [cc + sx * 0.005, 0.47] }, pick: [{ f: [cc + sx * 0.005, 0.45] }], mode: 'in' },
      tip: reflectPt([cc, 0.5], p, d),
      pivot: p
    };
  };
  const headRev = (leg, back, deg) => {
    const u0 = [leg.tip[0] - leg.pivot[0], leg.tip[1] - leg.pivot[1]], L = Math.hypot(u0[0], u0[1]), u = [u0[0] / L, u0[1] / L];
    const q = [leg.tip[0] - back * u[0], leg.tip[1] - back * u[1]];
    const a = Math.atan2(u[1], u[0]) + rad(deg);
    return {
      line: { thru: [{ f: q }, { f: [q[0] + Math.cos(a), q[1] + Math.sin(a)] }] },
      move: { f: [leg.tip[0] - 0.005 * u[0], leg.tip[1] - 0.005 * u[1]] },
      pick: [{ f: [leg.tip[0] - 0.02 * u[0], leg.tip[1] - 0.02 * u[1]] }],
      mode: 'in'
    };
  };
  const neckL = legRev(-1, 0.03, 35), neckR = legRev(1, 0.03, 35);
  const flap = [...birdBase, ...withText('flap', [neckL.step, neckR.step, headRev(neckL, 0.07, -60)], [
    '左の部分を、中割り折りで斜め上に折り上げます。これが首になります。',
    '右の部分も中割り折りで折り上げます。これがしっぽです。',
    '首の先を中割り折りで下に折って頭にしたら完成です。胸の下を持って、しっぽを引くと羽が動きます。'
  ])];

  // ---- ハート ----
  function cornerFold(P, A, B, d) { // 角 P を、角の向きに d だけ入った所でうしろへ折る
    const a = unit([A[0] - P[0], A[1] - P[1]]), b = unit([B[0] - P[0], B[1] - P[1]]), m = unit([a[0] + b[0], a[1] + b[1]]);
    const c = [P[0] + d * m[0], P[1] + d * m[1]];
    return { line: { thru: [{ f: c }, { f: [c[0] - m[1], c[1] + m[0]] }] }, move: { f: P }, mode: 'm' };
  }
  const yV = 0.5 + 0.125 * S2;

  // ---- ふうせん（三角基本形から） ----
  const wbBase = [
    { line: { onto: [[0.5, 0], [0.5, 1]] } },
    { line: { onto: [[0, 0.5], [1, 0.5]] } },
    { folds: [
      { line: { thru: [{ f: [0.5, 0.5] }, { f: [1, 1] }] }, move: { f: [0.95, 0.6] }, pick: [{ f: [0.95, 0.6] }], under: [0.4, 0.9] },
      { line: { thru: [{ f: [0.5, 0.5] }, { f: [0.5, 1] }] }, move: { f: [0.6, 0.9] }, pick: [{ f: [0.6, 0.9] }] }
    ] },
    { kind: 'turn' },
    { folds: [
      { line: { thru: [{ f: [0.5, 0.5] }, { f: [0, 1] }] }, move: { f: [0.05, 0.6] }, pick: [{ f: [0.05, 0.6] }], under: [0.6, 0.9] },
      { line: { thru: [{ f: [0.5, 0.5] }, { f: [0.5, 1] }] }, move: { f: [0.4, 0.9] }, pick: [{ f: [0.4, 0.9] }] }
    ] }
  ];
  const bSide = [
    { line: { onto: [{ f: [0, 1] }, { f: [0.5, 0.5] }] }, pick: [{ f: [0.03, 0.99] }] },
    { line: { onto: [{ f: [1, 1] }, { f: [0.5, 0.5] }] }, pick: [{ f: [0.97, 0.99] }] },
    { line: { onto: [{ f: [0.25, 0.75] }, { f: [0.5, 0.75] }] }, pick: [{ f: [0.27, 0.75] }] },
    { line: { onto: [{ f: [0.75, 0.75] }, { f: [0.5, 0.75] }] }, pick: [{ f: [0.73, 0.75] }] },
    { folds: [
      { line: { thru: [{ f: [0, 0.625] }, { f: [1, 0.625] }] }, move: { f: [0.48, 0.55] }, pick: [{ f: [0.48, 0.55] }] },
      { line: { thru: [{ f: [0, 0.625] }, { f: [1, 0.625] }] }, move: { f: [0.52, 0.55] }, pick: [{ f: [0.52, 0.55] }] }
    ] },
    { folds: [
      { line: { thru: [{ f: [0.375, 0.625] }, { f: [0.5, 0.75] }] }, move: { f: [0.49, 0.64] }, pick: [{ f: [0.49, 0.64] }], under: { f: [0.42, 0.75] } },
      { line: { thru: [{ f: [0.625, 0.625] }, { f: [0.5, 0.75] }] }, move: { f: [0.51, 0.64] }, pick: [{ f: [0.51, 0.64] }], under: { f: [0.58, 0.75] } }
    ] }
  ];
  const bSideText = (back) => [
    (back ? 'こちら側も、' : '手前の1枚の') + '左下の角を、上の角に合わせて折り上げます。',
    '右下の角も、上の角に合わせて折り上げます。',
    '左の角を、真ん中の線に合わせて折ります。',
    '右の角も、真ん中の線に合わせて折ります。',
    '上に出ている2つの小さな三角を、下に折ります。',
    'その三角を、横にできたすき間（ポケット）に差し込みます。'
  ];

  const wbText = [
    '色の面を外にして、上の辺を下の辺に合わせて半分に折ります。',
    '左の辺を右の辺に合わせて、さらに半分に折ります。',
    '手前の1枚の袋を開いて、三角につぶします。',
    '裏返します。',
    'こちら側も袋を開いて、三角につぶします。これを「三角基本形」といいます。'
  ];

  // ---- 二そうぶね・かざぐるま・いえ（袋を開いてつぶす） ----
  // 折ったあとの平面の点（{ f: … }）も含めて、すべての点を写す。左右・上下の同じ手順を作るのに使う
  const mapAll = (s, fn) => JSON.parse(JSON.stringify(s), (k, v) =>
    (Array.isArray(v) && v.length === 2 && typeof v[0] === 'number') ? fn(v) : v);
  const mirrorX = (p) => [1 - p[0], p[1]], mirrorY = (p) => [p[0], 1 - p[1]];
  const F = (x, y) => ({ f: [x, y] });
  const thruF = (a, b) => ({ thru: [F(a[0], a[1]), F(b[0], b[1])] });
  // 左上の角を引き出す: 左の帯の上半分をいったん上へ折り、斜めの折り筋で内へたたむ。
  // 上の帯の角（すでに下へ折ってある）と重なって、左を向いた三角になる
  // Why not 一度の折りで表す: 角の正方形は、上の帯の側と左の帯の側で動き方が違い、一本の線の折りでは紙が破れる
  const pullTL = [
    { line: thruF([0, 0.25], [1, 0.25]), move: [0.05, 0.4], pick: [[0.05, 0.4]], barrier: [thruF([0, 0.5], [0.5, 0])] },
    { line: thruF([0, 0.5], [0.5, 0]), move: [0.05, 0.4], pick: [[0.05, 0.4]] }
  ];
  const stripL = { line: thruF([0.25, 0], [0.25, 1]), move: [0.2, 0.45], pick: [[0.2, 0.45]], barrier: [thruF([0, 0.5], [0.5, 0]), thruF([0, 0.5], [0.5, 1])] };
  const pullLeft = [...pullTL, ...mapAll(pullTL, mirrorY), stripL];
  const nisouBase = [
    { kind: 'crease', folds: [{ line: { thru: [[0, 0], [1, 1]] }, move: [0, 1] }, { line: thruF([1, 0], [0, 1]), move: F(0.3, 0.1) }] },
    { kind: 'crease', folds: [{ line: { onto: [[0, 0], O] } }, { line: { onto: [[1, 0], O] } }, { line: { onto: [[1, 1], O] } }, { line: { onto: [[0, 1], O] } }] },
    { folds: [{ line: { onto: [[0.5, 0], O] } }, { line: { onto: [[0.5, 1], O] } }] },
    { kind: 'crease', folds: [{ line: thruF([0.25, 0], [0.25, 1]), move: F(0.1, 0.5) }, { line: thruF([0.75, 0], [0.75, 1]), move: F(0.9, 0.5) }] },
    { folds: pullLeft },
    { folds: mapAll(pullLeft, mirrorX) }
  ];
  const nisouText = [
    '色の面を下にして、三角に半分に折って折り目を付け、開きます。反対の向きの三角にも折り目を付けます。',
    '4つの角を真ん中の点に合わせて折り、折り目を付けて開きます。',
    '上と下の辺を、真ん中の折り目に合わせて折ります。',
    '左と右の辺も真ん中に合わせて折り、折り目を付けて開きます。',
    '左の辺を真ん中に合わせて折りながら、上と下の角を外へ引き出して、三角につぶします。'
  ];
  // いえ: 右の部分の袋を開いて、上を三角の屋根につぶす。外側の1枚は右へ開き、それぞれの上の角を斜めに内へたたむ
  const roofR = [
    { line: thruF([0.75, 0], [0.75, 1]), move: F(0.6, 0.9), pick: [{ f: [0.6, 0.9], k: 0 }], barrier: [thruF([0, 0.5], [1, 0.5])] },
    { line: thruF([0.75, 0.5], [1, 0.75]), move: F(0.98, 0.52), pick: [F(0.98, 0.52)] },
    { line: thruF([0.5, 0.75], [0.75, 0.5]), move: F(0.52, 0.52), pick: [F(0.52, 0.52)] }
  ];

  // ---- かえるの基本形とかえる ----
  // 正方基本形の4つの袋をすべてつぶし、4つの面で花弁折りをして、下の半分を細くしてから足を折り出す。
  // 点はすべて、正方基本形の中心線が x = cc にあるときの形の上の座標で書き、裏返して中心線がずれた後は dx だけずらす
  let FROG = null; // かえるの基本形の手順と点。ゆり・あやめでも使う
  const kaeru = (function () {
    const h = S2 / 4;
    const T = [cc, cc - h], Bt = [cc, cc + h], Lc = [cc - h, cc], Rc = [cc + h, cc];
    const L = (a, b) => thruF(a, b);
    const mx = (p) => [2 * cc - p[0], p[1]];
    // X: 袋をつぶしたときの斜めの折り筋（上の角 T から、角の二等分線の向き）が下の辺と交わる点
    const s = (S2 / 2) / (Math.cos(Math.PI / 8) + Math.sin(Math.PI / 8));
    const X = [cc - s * Math.sin(Math.PI / 8), T[1] + s * Math.cos(Math.PI / 8)], Xr = mx(X);
    // 袋をつぶす: 手前の1枚を中心線で立て、T-X と T-Xr の折り筋で左右へ開く
    const squash = (sx) => [
      { line: L(T, Bt), move: { f: [cc + sx * 0.15, cc], k: 0 }, pick: [{ f: [cc + sx * 0.15, cc], k: 0 }], barrier: [L(T, sx < 0 ? Lc : Rc)] },
      { line: L(T, sx < 0 ? X : Xr), move: F(cc + sx * 0.3, cc), pick: [{ f: [cc + sx * 0.3, cc], k: 0 }] },
      { line: L(T, sx < 0 ? Xr : X), move: F(cc - sx * 0.3, cc), pick: [{ f: [cc - sx * 0.3, cc], k: 0 }] }
    ];
    const pageToL = { line: L(T, Bt), move: { f: [cc + 0.05, cc], k: 0 }, pick: [{ f: [cc + 0.05, cc], k: 0 }] };
    // 1枚めくって左から右へ。sp はそのときの中心線の x
    const pageToR = (sp) => ({ line: { thru: [O, [0, 0]] }, move: { f: [sp - 0.03, 0.3], k: 0 }, pick: [{ f: [sp - 0.03, 0.3], k: 0 }] });
    // 花弁折り: P-Pm が持ち上げる横の線。下の左右の辺（Bt-P、Bt-Pm）を内へ折り、まん中の三角を上へ返し、
    // その両側は P-Mp、Pm-Mp で折り返して持ち上げた三角の下へ入れる。
    // Why not 下の角を持ち上げる（鶴の花弁折り）: つぶした袋の下の角は、背中側の層と中心線でつながっていて、持ち上げると紙が破れる
    const along = (p, d, a, b) => { // p + t d と直線 a-b の交点
      const e = [b[0] - a[0], b[1] - a[1]], den = d[0] * e[1] - d[1] * e[0];
      const t = ((a[0] - p[0]) * e[1] - (a[1] - p[1]) * e[0]) / den;
      return [p[0] + t * d[0], p[1] + t * d[1]];
    };
    const P = along(Bt, [-Math.sin(Math.PI / 8), -Math.cos(Math.PI / 8)], T, X), Pm = mx(P);
    const Mp = [cc, 2 * P[1] - X[1]], Xh = [X[0], 2 * P[1] - X[1]];
    // 紙の点を中心のまわりに 90° ずつ回す。4つの面で同じ折りを、別の角の点で選ぶ
    const turnP = (q) => (p) => { let [x, y] = p; for (let i = 0; i < q; i++) [x, y] = [1 - y, x]; return [x, y]; };
    const shift = (o, dx) => JSON.parse(JSON.stringify(o), (k, v) => (k === 'f' ? [v[0] + dx, v[1]] : v));
    const petalFold = (q, dx) => {
      const R = turnP(q);
      const c1 = R([0.95, 0.2]), c2 = R([0.95, 0.8]), cl = R([0.9, 0.45]), cr = R([0.9, 0.55]), al = R([0.96, 0.38]), ar = R([0.96, 0.62]);
      return { folds: shift([
        { line: L(Bt, P), move: c1, pick: [c1], barrier: [L(T, X), L(T, Bt)] },
        { line: L(Bt, Pm), move: c2, pick: [c2], barrier: [L(T, Xr), L(T, Bt)] },
        { line: L(P, Pm), move: cl, pick: [cl, cr], barrier: [L(T, X), L(T, Xr)] },
        { line: L(P, Mp), move: al, pick: [al], barrier: [L(P, Xh), L(P, Pm)], under: cl },
        { line: L(Pm, Mp), move: ar, pick: [ar], barrier: [L(Pm, mx(Xh)), L(P, Pm)], under: cr }
      ], dx) };
    };
    // 細くする: 下の左右の辺（足の先の角から PL・PR へ）を中心線（足の先から中心 O へ）に重ねる。
    // PL・PR はその面の横の線の両端にある紙の点で、どの面かで違う
    const a = cc, b = S2 / 4, c = 1 - b, d = 1 - a;
    const narrow = (q, PL, PR) => {
      const R = turnP(q), pl = R([0.934, 0.189]), pr = R([0.934, 0.811]);
      const barrier = [{ thru: [O, [0, 0]] }, L([0, cc], [1, cc])];
      return { folds: [
        { line: { bis: [[0, 0], PL, O] }, move: pl, pick: [pl], barrier },
        { line: { bis: [[0, 0], PR, O] }, move: pr, pick: [pr], barrier }
      ] };
    };
    // 裏返すと形が左右で非対称なので中心線がずれる。SP1 は花弁折りの途中、SP2 は細くした後（geom.js で計算した値）
    const SP1 = (S2 - 1) / 2, SP2 = 0.25853;
    const turn = { kind: 'turn' };
    const base = [
      { folds: squash(-1) }, pageToL, { folds: squash(1) }, turn,
      { folds: squash(-1) }, pageToL, { folds: squash(1) },
      petalFold(0, 0), turn, petalFold(2, 0), pageToR(cc), pageToR(cc), petalFold(1, 0), turn,
      pageToR(SP1), pageToR(SP1), petalFold(3, SP1 - cc),
      narrow(3, [b, a], [c, a]), turn, narrow(1, [c, d], [b, d]), pageToR(SP1), pageToR(SP1),
      narrow(0, [d, b], [d, c]), turn, pageToR(SP2), pageToR(SP2), narrow(2, [a, c], [a, b])
    ];
    // 足: 下を向いた4本の足の先（紙の角）を、中割り折りで向きを変えていく
    const add = (p, v, k) => [p[0] + v[0] * k, p[1] + v[1] * k];
    const dirOf = (sx, deg) => [sx * Math.cos(rad(deg)), -Math.sin(rad(deg))];
    // 向き d の先を d2 へ返す折り線。J は線が通る点（紙の点か、形の上の点）
    const revLine = (J, at, d, d2) => ({ thru: [J, F(...add(at, unit([d[0] + d2[0], d[1] + d2[1]]), 1))] });
    const legs = (sx, cpF, cpB) => {
      // 足の付け根は中心線の上。その足の対角線（紙の角から中心へ）の点で指すと、ほかの足を折ったあとでもずれない
      const onSpine = (y, cp) => { const t = (0.5 - y) / S2; return [cp[0] < 0.5 ? t : 1 - t, cp[1] < 0.5 ? t : 1 - t]; };
      const down = [0, 1], dF = dirOf(sx, 60), dB = dirOf(sx, 8.6);
      const yF = 0.19, yB = 0.23;
      const lF = revLine(onSpine(yF, cpF), [SP2, yF], down, dF), lB = revLine(onSpine(yB, cpB), [SP2, yB], down, dB);
      const K = add([SP2, yB], dB, 0.13), shin = unit([sx * 0.2, 1]);
      const lK = revLine(F(...K), K, dB, shin);
      const Ft = add(K, shin, 0.1), toe = unit([sx, 0.2]);
      const Q = add([SP2, yF], dF, 0.24), hand = unit([sx, -0.3]);
      return {
        front: { line: lF, move: cpF, pick: [cpF], mode: 'in' },
        back: { line: lB, move: cpB, pick: [cpB], mode: 'in' },
        knee: { line: lK, move: F(...add(K, dB, 0.06)), pick: [cpB], mode: 'in', barrier: [lB] },
        toe: { line: revLine(F(...Ft), Ft, shin, toe), move: F(...add(Ft, shin, 0.06)), pick: [cpB], mode: 'in', barrier: [lK] },
        hand: { line: revLine(F(...Q), Q, dF, hand), move: F(...add(Q, dF, 0.06)), pick: [cpF], mode: 'in', barrier: [lF] }
      };
    };
    const R = legs(1, [0.03, 0.05], [0.97, 0.05]), Lg = legs(-1, [0.03, 0.95], [0.97, 0.95]);
    const legSteps = ['front', 'back', 'knee', 'toe', 'hand'].map((k) => ({ folds: [R[k], Lg[k]] }));
    FROG = { base, L, turnP, pageToR, SP1, SP2 };
    return [...prelim, ...withText('kaeru', [...base, ...legSteps], [
      '左の1枚を立てて袋を開き、まん中の線で押しつぶします。',
      '右の1枚を左へめくります。',
      '出てきた1枚も、立てて袋を開き、つぶします。',
      '裏返します。',
      'こちら側も、左の1枚を立てて袋を開き、つぶします。',
      '右の1枚を左へめくります。',
      '出てきた1枚も袋を開いてつぶします。4つの袋をすべてつぶしました。',
      '花弁折りをします。手前の面の下の左右の辺を、まん中の線に合わせて折りながら、まん中の三角を上へ持ち上げて平らにします。',
      '裏返します。',
      'こちらの面も、同じように花弁折りをします。',
      '左の1枚を右へめくります。',
      'もう1枚、左から右へめくります。',
      '出てきた面も花弁折りをします。',
      '裏返します。',
      '左の1枚を右へめくります。',
      'もう1枚、左から右へめくります。',
      '最後の面も花弁折りをします。これを「かえるの基本形」といいます。',
      '手前の面の下半分で、左右の辺をまん中の線に合わせて折り、細くします。',
      '裏返します。',
      'こちらの面も、下の左右の辺をまん中の線に合わせて折り、細くします。',
      '左の1枚を右へめくります。',
      'もう1枚、左から右へめくります。',
      '出てきた面も細く折ります。',
      '裏返します。',
      '左の1枚を右へめくります。',
      'もう1枚、左から右へめくります。',
      '最後の面も細く折ります。下に細い足が4本できました。',
      '手前の2本の足を、中に割って斜め上へ折り上げます（中割り折り）。前足になります。',
      '残りの2本の足を、中に割って横へ折り出します。後ろ足になります。',
      '後ろ足のまん中を、中に割って下へ折り返し、ひざを作ります。',
      '後ろ足の先を、中に割って外へ向け、足先にします。',
      '前足の先も、中に割って外へ向けたら完成です。'
    ])];
  })();

  // ---- ゆり・あやめ（かえるの基本形から） ----
  // 面 q（0〜3）の点は、紙の中心のまわりに 90° ずつ回して選ぶ。e は横の線（いちばん幅の広い所）の高さ
  const flower = (function () {
    const { base, L, turnP, pageToR, SP1, SP2 } = FROG;
    const e = 0.5 + S2 / 4, s1 = S2 / 4, s2 = 1 - S2 / 4;
    const turn = { kind: 'turn' };
    // 花弁折りで持ち上げた小さな三角（面 q の辺の中点のそば）を、横の線で折り下げる
    const down = (q) => { const R = turnP(q); return { line: { thru: [R([s1, e]), R([s2, e])] }, move: R([0.5, 0.93]), pick: [R([0.5, 0.93])] }; };
    // 上（紙の中心 O の側）を細くする: O を頂点に、横の辺をまん中の線に重ねる。折り下げた三角も一緒に折る
    const narrowTop = (q) => {
      const R = turnP(q), pl = R([0.38, 0.78]), pr = R([0.62, 0.78]);
      const barrier = [{ thru: [O, [0, 0]] }];
      return { folds: [
        { line: { bis: [O, R([s1, e]), R([0.5, e])] }, move: pl, pick: [pl, R([0.46, 0.9])], barrier },
        { line: { bis: [O, R([s2, e]), R([0.5, e])] }, move: pr, pick: [pr, R([0.54, 0.9])], barrier }
      ] };
    };
    // 下（紙の角の側）を細くする: 角を頂点に、横の辺をまん中の線（角から O へ）に重ねる
    const narrowBot = (q) => {
      const R = turnP(q), pl = R([0.75, 0.94]), pr = R([0.25, 0.94]);
      const barrier = [{ thru: [O, [0, 0]] }, L([0, cc], [1, cc])];
      return { folds: [
        { line: { bis: [[0, 0], R([s2, e]), O] }, move: pl, pick: [pl, R([0.54, 0.9])], barrier },
        { line: { bis: [[0, 0], R([s1, e]), O] }, move: pr, pick: [pr, R([0.46, 0.9])], barrier }
      ] };
    };
    // 4つの面を順に手前へ出しながら同じ折りをする（面の順番と、めくるときの中心線の位置は geom.js で確かめた値）
    const fourFaces = (act, order) => [
      act(order[0]), turn, act(order[1]), pageToR(SP1), pageToR(SP1), act(order[2]), turn, pageToR(SP1), pageToR(SP1), act(order[3])
    ];
    const fourB = (act, order) => [
      act(order[0]), turn, act(order[1]), pageToR(SP1), pageToR(SP1), act(order[2]), turn, pageToR(SP2), pageToR(SP2), act(order[3])
    ];
    const frogBase = base.slice(0, 17);
    const downs = fourFaces(down, [2, 0, 3, 1]);
    // 花びら: 上を向いた細い面（紙の角 c の先）を、付け根の (SP2 + sx * dx, yh) を通る線で、先が真下から外へ phi° の向きになるように折る
    const petal = (c, mode, sx, phi, yh, dx) => {
      const to = [sx * Math.sin(rad(phi)), Math.cos(rad(phi))], n = [to[0], to[1] + 1];
      const p = [SPF + sx * dx, yh];
      return { line: thruF(p, [p[0] - n[1], p[1] + n[0]]), move: c, pick: [c], mode };
    };
    // 細くしたあとの中心線の x（SP2 より細かい値でないと、折り線がずれて細い切れ端ができる）
    const SPF = 0.258531992038502;
    const petals = (a1, a2, yh, dx) => [
      { folds: [petal([0.03, 0.98], 'v', -1, a1, yh, dx), petal([0.98, 0.97], 'v', 1, a1, yh, dx)] },
      { folds: [petal([0.02, 0.03], 'm', -1, a2, yh, dx), petal([0.97, 0.02], 'm', 1, a2, yh, dx)] }
    ];
    const frogText = [
      '左の1枚を立てて袋を開き、まん中の線で押しつぶします。',
      '右の1枚を左へめくります。',
      '出てきた1枚も、立てて袋を開き、つぶします。',
      '裏返します。',
      'こちら側も、左の1枚を立てて袋を開き、つぶします。',
      '右の1枚を左へめくります。',
      '出てきた1枚も袋を開いてつぶします。4つの袋をすべてつぶしました。',
      '花弁折りをします。手前の面の下の左右の辺を、まん中の線に合わせて折りながら、まん中の三角を上へ持ち上げて平らにします。',
      '裏返します。',
      'こちらの面も、同じように花弁折りをします。',
      '左の1枚を右へめくります。',
      'もう1枚、左から右へめくります。',
      '出てきた面も花弁折りをします。',
      '裏返します。',
      '左の1枚を右へめくります。',
      'もう1枚、左から右へめくります。',
      '最後の面も花弁折りをします。これを「かえるの基本形」といいます。'
    ];
    const four = (what, last) => [
      '手前の面で、' + what,
      '裏返します。',
      'こちらの面も、' + what,
      '左の1枚を右へめくります。',
      'もう1枚、左から右へめくります。',
      '出てきた面も、' + what,
      '裏返します。',
      '左の1枚を右へめくります。',
      'もう1枚、左から右へめくります。',
      last
    ];
    const downText = four('花弁折りで持ち上げた小さな三角を、横の線で下へ折ります。', '最後の面の三角も折り下げます。4つの面がつるつるになりました。');
    const yuri = [...prelim, ...withText('yuri', [
      ...frogBase, ...downs, ...fourB(narrowTop, [1, 3, 2, 0]), { kind: 'rotate', angle: 180 }, ...petals(70, 55, -0.07, 0.015),
      { kind: 'note' }
    ], [
      ...frogText, ...downText,
      ...four('上の左右の辺を、まん中の線に合わせて折り、細くします。折り下げた三角も一緒に折ります。', '最後の面も細く折ります。'),
      '向きを変えて、細くしたほうを下にします。ここが茎になります。',
      '手前の2枚の花びらの先を、外へ折り返します。',
      'うしろの2枚の花びらの先も、うしろへ外向きに折り返します。',
      '花びらの先を指で外へ軽く巻くように丸めると、ゆりの花らしくなります。完成です。'
    ])];
    const ayame = [...prelim, ...withText('ayame', [
      ...frogBase, ...downs, ...fourB(narrowBot, [1, 3, 2, 0]), { kind: 'rotate', angle: 180 }, ...petals(55, 25, cc, 0)
    ], [
      ...frogText, ...downText,
      ...four('下の左右の辺を、まん中の線に合わせて折り、細くします。折り下げた三角も一緒に折ります。', '最後の面も細く折ります。下に細い花びらが4枚できました。'),
      '向きを変えて、細い花びらを上にします。',
      '手前の2枚の花びらを、付け根から外へ、斜め下に折り下げます。',
      'うしろの2枚の花びらも、うしろ側で外へ斜めに折り下げたら完成です。まん中に立っている三角が、花の芯になります。'
    ])];
    return { yuri, ayame };
  })();

  // ---- 金魚・うさぎ（ふうせんの表を作り、裏の2枚で尾びれや耳を作る） ----
  const balloonBack = (id, more, texts) => [
    ...withText(id, wbBase, wbText),
    ...withText(id, bSide, bSideText(false)),
    { kind: 'turn', text: '裏返します。' },
    ...withText(id, bSide.slice(0, 2), [
      'こちら側は、左下の角を上の角に合わせて折り上げます。',
      '右下の角も、上の角に合わせて折り上げます。'
    ]),
    ...withText(id, more, texts)
  ];
  const midLine = thruF([0.5, 0], [0.5, 1]);
  // 裏の三角（s は左 -1・右 1）を、真ん中の線から外へ開くように斜めに折る。
  // 折り線は三角の上のふち（d だけ下がった所）から、真ん中の線の yb の所まで。いちばん上の1枚（k: 0）から、真ん中の線を越えずにつながる面だけが動く
  const splay = (s, d, yb) => ({
    line: thruF([0.5 + s * d, 0.5 + d], [0.5, yb]),
    move: F(0.5 + s * 0.01, 0.53), pick: [{ f: [0.5 + s * 0.01, 0.53], k: 0 }], barrier: [midLine]
  });
  const kingyo = balloonBack('kingyo', [splay(-1, 0.08, 0.9), splay(1, 0.08, 0.9)], [
    '折り上げた左の三角を、真ん中の線から外へ開くように斜めに折ります。これが尾びれになります。',
    '右の三角も、同じように外へ開いて折ります。'
  ]);
  // うさぎの耳: 裏の三角を本のページのようにめくって、外側の角を真ん中へ折ってから戻し、細くする
  const page = (x) => ({ line: midLine, move: F(x, 0.7), pick: [{ f: [x, 0.7], k: 0 }] });
  const usagi = balloonBack('usagi', [
    page(0.52),
    { line: thruF([0.375, 0], [0.375, 1]), move: F(0.27, 0.75), pick: [{ f: [0.27, 0.75], k: 0 }] },
    page(0.48),
    page(0.48),
    { line: thruF([0.625, 0], [0.625, 1]), move: F(0.73, 0.75), pick: [{ f: [0.73, 0.75], k: 0 }] },
    page(0.52),
    splay(-1, 0.05, 0.9), splay(1, 0.05, 0.9)
  ], [
    '右半分を、本のページをめくるように左へ折ります。',
    'いちばん上の左の角を、真ん中の線に合わせて折ります。',
    '右へもどします。',
    '今度は左半分を、右へめくります。',
    'いちばん上の右の角を、真ん中の線に合わせて折ります。',
    '左へもどします。両側とも細くなりました。',
    '左の細い三角を、真ん中の線から外へ開くように斜めに折ります。これが耳になります。',
    '右の三角も、同じように外へ開いて折ります。'
  ]);

  // ---- 作品の一覧 ----
  // start: 'white' は、はじめに見えている面が白（色の面は裏）。'color' はその逆
  // rot: はじめの紙の向き（45 で角が上下左右に来る）
  const A = [S2 / 2 - 0.5, 1.5 - S2];
  const B = 0.5 + S2 / 4;
  const HZ = 0.42; // へそひこうき: 上の三角を折り下げる線の高さ

  // ---- ます（立体の箱） ----
  // 座ぶとん折りの正方形（1 辺 1/√2）を 45 度回して、上下左右の辺を真ん中に合わせた折り筋を付ける
  const MH = S2 / 8, MW = S2 / 4; // 折り筋の、真ん中からの距離と、正方形の辺までの距離
  const hLine = (y) => ({ thru: [{ f: [0, y] }, { f: [1, y] }] });
  const vLine = (x) => ({ thru: [{ f: [x, 0] }, { f: [x, 1] }] });
  const masu = withText('masu', [
    { kind: 'crease', line: { onto: [[0, 0], [1, 0]] } },
    { kind: 'crease', line: { onto: [[0, 0], [0, 1]] } },
    { folds: [
      { line: { onto: [[0, 0], O] } },
      { line: { onto: [[1, 0], O] } },
      { line: { onto: [[1, 1], O] } },
      { line: { onto: [[0, 1], O] } }
    ] },
    { kind: 'rotate', angle: 45 },
    { kind: 'crease', line: hLine(0.5 - MH), move: { f: [0.5, 0.5 - MW + 0.02] } },
    { kind: 'crease', line: hLine(0.5 + MH), move: { f: [0.5, 0.5 + MW - 0.02] } },
    { kind: 'crease', line: vLine(0.5 - MH), move: { f: [0.5 - MW + 0.02, 0.5] } },
    { kind: 'crease', line: vLine(0.5 + MH), move: { f: [0.5 + MW - 0.02, 0.5] } },
    { line: vLine(0.5 - MW), move: { f: [0.5 - MW + 0.05, 0.5] }, pick: [{ f: [0.5 - MW + 0.05, 0.5], k: 0 }] },
    { line: vLine(0.5 + MW), move: { f: [0.5 + MW - 0.05, 0.5] }, pick: [{ f: [0.5 + MW - 0.05, 0.5], k: 0 }] },
    { folds: [
      { line: hLine(0.5 - MH), move: { f: [0.5, 0.5 - MW + 0.02] } },
      { line: hLine(0.5 + MH), move: { f: [0.5, 0.5 + MW - 0.02] } }
    ] },
    { kind: 'form' }
  ], [
    '色の面を下にして、左右に半分に折って折り目を付け、開きます。',
    '上下にも半分に折って折り目を付け、開きます。',
    '4つの角を、真ん中の点に合わせて折ります（座ぶとん折り）。',
    '向きを変えて、四角を正面に向けます。',
    '上の辺を真ん中の線に合わせて折り、折り目を付けてもどします。',
    '下の辺も、真ん中の線に合わせて折り目を付けます。',
    '左の辺も、真ん中の線に合わせて折り目を付けます。',
    '右の辺も、真ん中の線に合わせて折り目を付けます。',
    '左の三角を1枚だけ開きます。',
    '右の三角も開きます。',
    '上と下の辺を、折り目にそって真ん中に合わせて折ります。',
    '上と下の部分を起こして壁にします。左右も折り目にそって起こし、開いた三角を内側へかぶせて底まで折り込んだら完成です。'
  ]);

  // ---- 2026-12 に足した作品（ねずみ・くま・かめ・がくぶち・ふうとう・ぽちぶくろ・ピアノ・まう鶴・たつ鶴・たとう） ----
  // 三角に折って左右の角を下の角に合わせた小さな四角（きつねと同じ）。点はこの形の上の座標
  const FL = [0.5 - S2 / 4, 0.5 + S2 / 4], FB = [0.5, 0.5 + S2 / 2];
  const faceBase = [
    { line: { onto: [[0, 0], [1, 1]] } },
    { line: { onto: [[0, 1], [1, 1]] } },
    { line: { onto: [[1, 0], [1, 1]] } }
  ];
  const faceText = [
    '色の面を下にして、上の角を下の角に合わせて三角に折ります。',
    '左の角を、下の角に合わせて折ります。',
    '右の角も、下の角に合わせて折ります。'
  ];
  // 手前の三角の下の角を、耳の先 tip（左の耳の位置）へ重ねるように外へ折り上げる（sx = -1 で左、1 で右）
  const mx = (sx, a) => sx < 0 ? a : [1 - a[0], a[1]];
  const ear = (sx, tip) => ({ line: { onto: [F(FB[0], FB[1]), F(...mx(sx, tip))] }, pick: [F(0.5 + sx * 0.02, FB[1] - 0.06)] });
  // 耳の先を、先から r のところでうしろへ折る。耳の2辺は、先から下の角 B と、折り線の上のはし（真ん中の線の上）へのびる
  const earTip = (sx, tip, r) => {
    const mid = [(FB[0] + tip[0]) / 2, (FB[1] + tip[1]) / 2], n = unit([FB[0] - tip[0], FB[1] - tip[1]]);
    const q = [0.5, mid[1] + (mid[0] - 0.5) * n[0] / n[1]]; // 折り線と真ん中の線の交点
    const u = unit([q[0] - tip[0], q[1] - tip[1]]), w = unit([FL[0] - tip[0], FL[1] - tip[1]]);
    const a = [tip[0] + r * u[0], tip[1] + r * u[1]], b = [tip[0] + r * w[0], tip[1] + r * w[1]];
    const c = [tip[0] + 0.3 * r * (u[0] + w[0]), tip[1] + 0.3 * r * (u[1] + w[1])];
    return { line: thruF(mx(sx, a), mx(sx, b)), move: F(...mx(sx, c)), pick: [F(...mx(sx, c))], mode: 'm' };
  };
  // 裏返したあと、上の角を顔の2枚と左右の細い部分ごとうしろへ折る（耳は折らない）
  const NZ = [-0.1, 0.5]; // ねずみの耳の先
  const KM = [0.12, 0.42]; // くまの耳の先
  // 座ぶとん折りで真ん中に集まった角を、真ん中から h のところで外へ折り返す（sx, sy はその角が来た向き）。
  // under（1 か -1）があれば、先を三角と下の紙のあいだへ入れる。三角は対角線の折り目で2つの面に分かれていて、
  // 重なりの順がちがうので、低いほうの面（真ん中の線から under の向きにずれた側）の下へ入れる
  const blintzBack = (sx, sy, h, under) => {
    const n = [sx / S2, sy / S2]; // 真ん中から、その三角の付け根の辺へ向かう向き
    const p = [0.5 + h * n[0], 0.5 + h * n[1]], d = [-n[1], n[0]];
    const tip = F(0.5 + 0.03 * n[0], 0.5 + 0.03 * n[1]);
    const sf = { line: thruF(p, [p[0] + d[0], p[1] + d[1]]), move: tip, pick: [{ f: tip.f, k: 0 }] };
    if (under) sf.under = { f: [0.5 + 1.6 * h * n[0] + 0.05 * under * d[0], 0.5 + 1.6 * h * n[1] + 0.05 * under * d[1]], k: 0 };
    return sf;
  };
  const EV = 0.17; // ふうとう: 左の角を折る縦の線
  const EH = S2 / 2 - (0.5 - EV); // ふうとう: 真ん中から、左右の辺の下のはしまでの高さ
  // 鶴の基本形を細くしたあと、首としっぽを中割り折りで出す鶴（まう鶴・たつ鶴）
  const narrow4 = [narrow(-1), narrow(1), { kind: 'turn' }, narrow(-1), narrow(1)];
  const narrowText = [
    '手前の1枚の左下の辺を、真ん中の線に合わせて細く折ります。',
    '右下の辺も、真ん中の線に合わせて細く折ります。',
    '裏返します。',
    'こちら側も、左下の辺を真ん中の線に合わせて細く折ります。',
    '右下の辺も細く折ります。'
  ];
  // 羽を、付け根の点を通る傾いた線で折る（deg は水平からの傾き、m なら奥の羽をうしろへ）
  const wingTilt = (deg, k) => {
    const th = rad(deg), p = [cc, WING_Y];
    return { line: { thru: [{ f: p }, { f: [p[0] + Math.cos(th), p[1] + Math.sin(th)] }] }, move: { f: [cc, -0.45] }, pick: [{ f: [cc + 0.02, -0.4], k }], mode: k ? 'm' : 'v' };
  };
  const maiNeck = legRev(-1, 0.05, 45), maiTail = legRev(1, 0.05, 45);
  const tatsuNeck = legRev(-1, 0.04, 25), tatsuTail = legRev(1, 0.06, 35);
  const topBehind = (y) => ({ line: hLine(y), move: F(0.5, 0.52), mode: 'm', pick: [{ f: [0.495, 0.53], k: 0 }, { f: [0.495, 0.53], k: 1 }] });

  // ---- 2026-12-26 に足した作品（はっぱ・ペンギン・アシカ・サギ・にわとり・とんがりぼうし・かんむり・ボート・こいのぼり・はごいた） ----
  const TOP = 0.5 - S2 / 2; // 三角に折ったときの上の角の高さ
  // 凧の形を半分にした形（はくちょう・あひると同じ）。とがった先が左
  const kiteHalf = [
    { kind: 'crease', line: { onto: [[0, 0], [1, 1]] } },
    { line: { bis: [[0, 1], [0, 0], [1, 0]] } },
    { line: { bis: [[0, 1], [1, 1], [1, 0]] } },
    { line: hLine(0.5), move: F(0.5, 0.7), mode: 'm' }
  ];
  const kiteText = [
    '色の面を下にして、上の角を下の角に合わせて半分に折り、折り目を付けて開きます。',
    '左の角から、上の辺を真ん中の折り目に合わせて折ります。',
    '下の辺も、真ん中の折り目に合わせて折ります。',
    '下半分を、うしろへ折って半分にします。'
  ];
  // 中割り折り: 点 p から向き o にのびている先を、向き t へ返す（折り線は o と t のまん中の向き）
  // Why not 折り線の2点を手で書く（はくちょう・あひる）: 首や足の角度を変えるたびに点を計算し直すことになり、向きのずれに気づきにくい
  const revDir = (p, o, t) => {
    const u = unit(o), w = unit(t), d = unit([u[0] + w[0], u[1] + w[1]]);
    const q = [p[0] + 0.04 * u[0], p[1] + 0.04 * u[1]];
    return { line: thruF(p, [p[0] + d[0], p[1] + d[1]]), move: F(...q), pick: [F(...q)], mode: 'in' };
  };
  const ang = (deg) => [Math.cos(rad(deg)), -Math.sin(rad(deg))]; // 右が 0 度、上が 90 度
  const along = (p, deg, r) => [p[0] + r * Math.cos(rad(deg)), p[1] - r * Math.sin(rad(deg))];
  const ASHIKA_NECK = [0.3, 0.5], SAGI_NECK = [0.45, 0.5], TORI_NECK = [0.3, 0.5];
  // こいのぼり・ボート: 上と下の辺を真ん中に合わせた細長い形の、角を三角に折る
  const cupboard = [
    { kind: 'crease', line: { onto: [[0.5, 0], [0.5, 1]] } },
    { folds: [{ line: { onto: [[0.5, 0], O] } }, { line: { onto: [[0.5, 1], O] } }] }
  ];
  const endL = { folds: [{ line: thruF([0, 0.5], [0.25, 0.25]), move: F(0.02, 0.27) }, { line: thruF([0, 0.5], [0.25, 0.75]), move: F(0.02, 0.73) }] };
  const endR = { folds: [{ line: thruF([1, 0.5], [0.75, 0.25]), move: F(0.98, 0.27) }, { line: thruF([1, 0.5], [0.75, 0.75]), move: F(0.98, 0.73) }] };
  const cupboardText = [
    '色の面を下にして、上の辺を下の辺に合わせて半分に折り、折り目を付けて開きます。',
    '上と下の辺を、真ん中の折り目に合わせて折ります。'
  ];
  const NEW9 = [
    { id: 'happa', name: 'はっぱ', level: 1, color: '#5aa04a', rot: 45, start: 'color',
      desc: 'じゃばらのように折り目を付けて開くと、葉の筋が浮かぶ葉っぱ。',
      steps: withText('happa', [
        { line: { onto: [[0, 1], [1, 0]] } },
        // 下の辺（右下の辺）と平行な折り目。開くと、真ん中の線から斜め上へのびる葉の筋になる
        ...[0.25, 0.45, 0.65, 0.85, 1.05].map((c) => ({ kind: 'crease', line: thruF([0.5, c - 0.293], [1.5, c - 1.293]), move: F(1.2, 0.5) })),
        { line: thruF([0.42, 1.12], [0.58, 1.12]), move: F(0.5, 1.2) },
        { line: vLine(0.5), move: F(0.6, 0.3), pick: [{ f: [0.6, 0.3], k: 0 }] }
      ], [
        '色の面を上にして、左の角を右の角に合わせて三角に半分に折ります。',
        '上の角の近くで、右下の辺と平行に折って折り目を付け、もどします。',
        '少し下で、同じ向きに折り目を付けます。',
        'さらに少し下で、同じ向きに折り目を付けます。',
        '同じように、もう一本折り目を付けます。',
        '下の角の近くにも折り目を付けます。じゃばらに折ってから開いても同じです。',
        '下の角を、2枚いっしょに小さく上へ折ります。ここが葉の柄になります。',
        '左半分を開いたら完成です。付けた折り目が葉の筋になります。'
      ]) },
    { id: 'penguin', name: 'ペンギン', level: 1, color: '#34495e', rot: 45, start: 'white',
      desc: '真ん中に白いすじを残して、おなかを白く見せる、立ったペンギン。',
      steps: withText('penguin', [
        { kind: 'crease', line: { onto: [[0, 0], [1, 1]] } },
        { line: { bis: [[0, 1], [0, 0], F(1.207, 0.43)] } },
        { line: { bis: [[0, 1], [1, 1], F(1.207, 0.57)] } },
        { line: hLine(0.5), move: F(0.5, 0.7), mode: 'm' },
        { kind: 'rotate', angle: 90 },
        revDir([0.293, -0.22], ang(90), ang(200)),
        revDir([0.293, 0.84], ang(-90), ang(10))
      ], [
        '色の面を下にして、上の角を下の角に合わせて半分に折り、折り目を付けて開きます。',
        '左の角から、上の辺を、真ん中の折り目より少し手前まで折ります。真ん中に白いすじを残します。',
        '下の辺も同じように、真ん中の折り目より少し手前まで折ります。',
        '下半分を、うしろへ折って半分にします。',
        '向きを変えて、とがった先を上にします。',
        '上の先を、中に割って前へ折り、頭とくちばしにします（中割り折り）。',
        '下の角を中に割って折り込み、平らにして立たせたら完成です。白いところがおなかです。'
      ]) },
    { id: 'ashika', name: 'アシカ', level: 2, color: '#7a6a5a', rot: 45, start: 'white',
      desc: '凧の形から、首とうしろのひれを中割り折りで出すアシカ。',
      steps: withText('ashika', [
        ...kiteHalf,
        revDir(ASHIKA_NECK, ang(180), ang(80)),
        revDir(along(ASHIKA_NECK, 80, 0.42), ang(80), ang(195)),
        revDir([1.04, 0.5], ang(0), ang(-50))
      ], [
        ...kiteText,
        '左のとがった先を、中に割ってほぼまっすぐ上へ折り上げます（中割り折り）。ここが首になります。',
        '首の先を、中に割って前へ折り、頭と鼻先にします。',
        '右の先を、中に割って斜め下へ折り出し、うしろのひれにしたら完成です。'
      ]) },
    { id: 'sagi', name: 'サギ', level: 2, color: '#8fb0c8', rot: 45, start: 'white',
      desc: '凧の形をさらに細くして、長い首と足を出すサギ。',
      steps: withText('sagi', [
        ...kiteHalf.slice(0, 3),
        { line: { bis: [F(-0.207, 0.5), F(0.793, 0.086), F(1.207, 0.5)] }, move: F(0.3, 0.3), pick: [F(0.3, 0.3)] },
        { line: { bis: [F(-0.207, 0.5), F(0.793, 0.914), F(1.207, 0.5)] }, move: F(0.3, 0.7), pick: [F(0.3, 0.7)] },
        kiteHalf[3],
        revDir(SAGI_NECK, ang(180), ang(75)),
        revDir(along(SAGI_NECK, 75, 0.58), ang(75), ang(200)),
        revDir([1.02, 0.5], ang(0), ang(-95))
      ], [
        ...kiteText.slice(0, 3),
        '左の角から、上の辺をもう一度真ん中の線に合わせて折り、細くします。',
        '下の辺も、もう一度真ん中の線に合わせて折ります。',
        kiteText[3],
        '細い先を、中に割って高く折り上げます（中割り折り）。長い首になります。',
        '首の先を、中に割って前へ折り、くちばしにします。',
        '右の先を、中に割って下へ折り出し、足にしたら完成です。'
      ]) },
    { id: 'niwatori', name: 'にわとり', level: 2, color: '#c8452f', rot: 45, start: 'white',
      desc: '首と大きなしっぽを中割り折りで立てる、にわとり。',
      steps: withText('niwatori', [
        ...kiteHalf,
        revDir(TORI_NECK, ang(180), ang(70)),
        revDir(along(TORI_NECK, 70, 0.44), ang(70), ang(190)),
        revDir([0.8, 0.5], ang(0), ang(70))
      ], [
        ...kiteText,
        '左のとがった先を、中に割って斜め上へ折り上げます（中割り折り）。首になります。',
        '首の先を、中に割って前へ折り、頭にします。',
        '右の部分を、中に割って大きく上へ折り上げ、しっぽにしたら完成です。とさかをかきましょう。'
      ]) },
    { id: 'tongari', name: 'とんがりぼうし', level: 1, color: '#7a4fb0', rot: 45, start: 'white',
      desc: '三角の両はしをうしろへ折って細くする、先のとがったぼうし。',
      steps: withText('tongari', [
        { line: { onto: [[1, 1], [0, 0]] } },
        { line: thruF([0.5, TOP], [0.1, 0.5]), move: F(-0.1, 0.45), mode: 'm' },
        { line: thruF([0.5, TOP], [0.9, 0.5]), move: F(1.1, 0.45), mode: 'm' },
        { line: hLine(0.5), move: F(0.3, 0.6), mode: 'm' },
        { line: hLine(0.4), move: F(0.5, 0.48), pick: [{ f: [0.5, 0.48], k: 0 }] }
      ], [
        '色の面を下にして、下の角を上の角に合わせて三角に折ります。',
        '左側を、上の角から下の辺の左はしの近くへ向かう線で、うしろへ折ります。',
        '右側も同じように、うしろへ折ります。',
        '下にはみ出た部分を、うしろへ折り上げます。',
        '手前の1枚の下のはしを折り返して、つばにしたら完成です。'
      ]) },
    { id: 'kanmuri', name: 'かんむり', level: 1, color: '#e0b030', rot: 45, start: 'white',
      desc: '三角の左右の角を斜めに立てて飾りにする、かんむり。',
      steps: withText('kanmuri', [
        { line: { onto: [[1, 1], [0, 0]] } },
        { line: hLine(0.4), move: F(0.5, 0.48), pick: [{ f: [0.5, 0.48], k: 0 }] },
        { line: { onto: [F(-0.207, 0.5), F(0.0, -0.08)] }, move: F(-0.15, 0.45) },
        { line: { onto: [F(1.207, 0.5), F(1.0, -0.08)] }, move: F(1.15, 0.45) }
      ], [
        '色の面を下にして、下の角を上の角に合わせて三角に折ります。',
        '手前の1枚の下のはしを、細く上へ折り返します。',
        '左の角を、斜め上へ折り上げて、とがった飾りにします。',
        '右の角も、斜め上へ折り上げたら完成です。'
      ]) },
    { id: 'boat', name: 'ボート', level: 2, color: '#3b7dc4', rot: 0, start: 'white',
      desc: '細長く折りたたんでから、内側を外へ返して舟の形に広げるボート。',
      steps: withText('boat', [
        ...cupboard,
        { folds: [...endL.folds, ...endR.folds] },
        { folds: [{ line: hLine(0.375), move: F(0.5, 0.27) }, { line: hLine(0.625), move: F(0.5, 0.73) }] },
        { kind: 'note' }
      ], [
        ...cupboardText,
        '4つの角を、真ん中の線に合わせて三角に折ります。',
        '上と下のふちを、もう一度真ん中の線に合わせて折ります。',
        '真ん中のすき間に親指を入れ、両はしを持って内側を外へ返すように広げると、舟の形になります。完成です。'
      ]) },
    { id: 'koinobori', name: 'こいのぼり', level: 1, color: '#d23c3c', rot: 0, start: 'white',
      desc: '頭と尾びれを三角に折る、こどもの日のこいのぼり。',
      steps: withText('koinobori', [
        ...cupboard,
        endL,
        endR,
        { line: vLine(0.86), move: F(0.98, 0.5) }
      ], [
        ...cupboardText,
        '左の2つの角を、真ん中の線に合わせて三角に折ります。ここが頭です。',
        '右の2つの角も、真ん中の線に合わせて三角に折ります。',
        '右のとがった先を内側へ折り返して、尾びれにしたら完成です。目とうろこをかきましょう。'
      ]) },
    { id: 'hagoita', name: 'はごいた', level: 1, color: '#c8463a', rot: 45, start: 'white',
      desc: '凧の形の細い先を柄にした、お正月の羽子板。',
      steps: withText('hagoita', [
        { kind: 'crease', line: { onto: [[0, 1], [1, 0]] } },
        { line: { bis: [[1, 1], [0, 1], [0, 0]] } },
        { line: { bis: [[1, 1], [1, 0], [0, 0]] } },
        { line: hLine(0.04), move: F(0.5, -0.15) },
        { folds: [{ line: vLine(0.2), move: F(0.12, 0.2), mode: 'm' }, { line: vLine(0.8), move: F(0.88, 0.2), mode: 'm' }] },
        { line: hLine(1.08), move: F(0.5, 1.18), mode: 'm' }
      ], [
        '色の面を下にして、左の角を右の角に合わせて半分に折り、折り目を付けて開きます。',
        '下の角から、左下の辺を真ん中の折り目に合わせて折ります。',
        '右下の辺も、真ん中の折り目に合わせて折ります。',
        '上の角を、少し下へ折ります。',
        '左右のはしを、うしろへまっすぐ折ります。',
        '下の先をうしろへ小さく折ったら完成です。もようをかいて、お正月のかざりにしましょう。'
      ]) }
  ];

  // ---- 2026-12-26 に足した作品・その2（はと・うさぎの顔・いかひこうき） ----
  const hatoNeck = legRev(-1, 0.03, 22), hatoTail = legRev(1, 0.03, 45);
  const NEW10 = [
    { id: 'hato', name: 'はと', level: 3, color: '#7d8fa8', rot: 45, start: 'white',
      desc: '鶴の基本形から首としっぽを出し、羽の先を折って丸い背中にする、はと。',
      steps: [...birdBase, ...withText('hato', [
        hatoNeck.step, hatoTail.step, headRev(hatoNeck, 0.06, -70),
        // 羽のつけ根（y = 0）より上の線で、羽の先だけを折る。羽どうしは先でつながっていないので、1枚ずつ折れる
        { line: hLine(-0.22), move: F(cc, -0.45), pick: [{ f: [cc, -0.4], k: 0 }] },
        { line: hLine(-0.22), move: F(cc, -0.45), pick: [{ f: [cc, -0.4], k: -1 }], mode: 'm' }
      ], [
        '左下の部分を、中割り折りで斜め上へ折り上げます。首になります。',
        '右下の部分を、中割り折りで斜め上へ折り上げます。しっぽになります。',
        '首の先を中割り折りで下に折って、頭を作ります。',
        '手前の羽の上のほうを、下へ折ります。',
        'うしろの羽も上のほうをうしろへ折ったら完成です。丸い背中のはとになります。'
      ])] },
    { id: 'usagigao', name: 'うさぎの顔', level: 1, color: '#f08fb0', rot: 45, start: 'white',
      desc: '三角の左右の角を上へ集めて耳にする、うさぎの顔。',
      steps: withText('usagigao', [
        { line: { onto: [[1, 1], [0, 0]] } },
        { line: { onto: [[0, 1], [0, 0]] } },
        { line: { onto: [[1, 0], [0, 0]] } },
        // 耳の先: 上に集めた三角（2枚重ね）の、真ん中の線ぞいの細い部分を外へ返す。
        // Why not 三角の外側のふちを真ん中の線に合わせて細くする: 折り線が三角のつけ根の折り目と交わり、下の紙まで折らないと破れる
        { line: thruF([0.5, 0.1], [0.4, TOP]), move: F(0.49, -0.15), pick: [{ f: [0.49, -0.1], k: 0 }, { f: [0.49, -0.1], k: 1 }], barrier: [thruF([0.146, 0.146], [0.5, 0.5])] },
        { line: thruF([0.5, 0.1], [0.6, TOP]), move: F(0.51, -0.15), pick: [{ f: [0.51, -0.1], k: 0 }, { f: [0.51, -0.1], k: 1 }], barrier: [thruF([0.854, 0.146], [0.5, 0.5])] },
        { kind: 'turn' },
        // 顔の2枚だけを折り下げる（つけ根の折り目が横の線より下にあるので、耳はいっしょに動かない）
        { line: hLine(0.146), move: F(0.3, 0.1), pick: [0.3, 0.7].flatMap((x) => [{ f: [x, 0.1], k: 0 }, { f: [x, 0.1], k: 1 }]) },
        { line: hLine(0.42), move: F(0.5, 0.48), mode: 'm' }
      ], [
        '色の面を下にして、下の角を上の角に合わせて三角に折ります。',
        '左の角を、上の角に合わせて折ります。',
        '右の角も、上の角に合わせて折ります。',
        '左の三角の、真ん中の線に近い細い先を、斜め外へ折り返します。左の耳になります。',
        '右の三角も同じように、細い先を斜め外へ折り返します。2つの耳のあいだがあきます。',
        '裏返します。',
        '上半分を、横の線で手前に折り下げます。うしろの耳が上に出ます。',
        '下の角をうしろへ折ったら完成です。顔をかきましょう。'
      ]) },
    { id: 'ika', name: 'いかひこうき', level: 2, color: '#d0603a', rot: 0, start: 'white',
      desc: '上の三角を下まで折り下げてから、もう一度先をとがらせる紙ひこうき。',
      steps: withText('ika', [
        { kind: 'crease', line: { thru: [[0.5, 0], [0.5, 1]] }, move: [0, 0.5] },
        { line: { bis: [[0.5, 0], [0, 0], [0.5, 1]] } },
        { line: { bis: [[0.5, 0], [1, 0], [0.5, 1]] } },
        { line: hLine(0.5), move: F(0.5, 0.1) },
        { line: { bis: [F(0.5, 0.5), F(0, 0.5), F(0.5, 1)] }, move: F(0.05, 0.52) },
        { line: { bis: [F(0.5, 0.5), F(1, 0.5), F(0.5, 1)] }, move: F(0.95, 0.52) },
        { line: vLine(0.5), move: F(0.2, 0.95), mode: 'm' },
        // 羽は紙の点で選ぶ（紙ひこうきと同じ）。重なった層を形の上の点で選ぶと、手前と奥の羽を取りちがえる
        { line: { thru: [[0.5, 0.5], [0.64, 1]] }, move: [0.9, 0.97], pick: [[0.9, 0.97]] },
        { line: { thru: [[0.5, 0.5], [0.64, 1]] }, move: [0.1, 0.97], pick: [[0.1, 0.97]], mode: 'm' },
        { kind: 'rotate', angle: -90 }
      ], [
        '色の面を下にして、縦半分に折って折り目を付け、開きます。',
        '左上の角を、真ん中の線に合わせて折ります。',
        '右上の角も、真ん中の線に合わせて折ります。',
        '上の三角を下へ折ります。先が下の辺に届きます。',
        '左上の角を、もう一度真ん中の線に合わせて折ります。',
        '右上の角も、真ん中の線に合わせて折ります。',
        '真ん中の線で、うしろへ半分に折ります。',
        '手前の1枚を、先から斜めに折って羽にします。',
        'うしろの1枚も同じように折ります。',
        '向きを変えて、羽を広げたら完成です。'
      ]) }
  ];

  const MODELS = [
    { id: 'dog', name: 'いぬ', level: 1, color: '#b5835a', rot: 45, start: 'white',
      desc: '三角から耳を折るだけ。はじめての一枚に。',
      steps: withText('dog', [
        { line: { onto: [[0, 0], [1, 1]] } },
        { line: { thru: [[0.4, 0.6], [0.29, 1]] }, move: [0, 1] },
        { line: { thru: [[0.6, 0.4], [1, 0.29]] }, move: [1, 0] },
        { line: { thru: [[0, 0.22], [0.22, 0]] }, move: [0, 0], pick: [[0.01, 0.01]] },
        { line: { thru: [[0.78, 1], [1, 0.78]] }, move: [1, 1], pick: [[0.99, 0.99]], mode: 'm' }
      ], [
        '色の面を下にして、上の角を下の角に合わせて三角に折ります。',
        '左の角を、斜め下に折って耳にします。',
        '右の角も、斜め下に折って耳にします。',
        '下の角を1枚だけ、上に小さく折ります。',
        '残りの1枚の下の角を、うしろへ折ったら完成です。顔をかいてもかわいいです。'
      ]) },
    { id: 'tulip', name: 'チューリップ', level: 1, color: '#e0506b', rot: 45, start: 'white',
      desc: '花の部分。4回折るだけでできます。',
      steps: withText('tulip', [
        { line: { onto: [[1, 1], [0, 0]] } },
        { line: { onto: [[0, 1], { f: [0.238, -0.136] }] }, move: [0, 1] },
        { line: { onto: [[1, 0], { f: [0.762, -0.136] }] }, move: [1, 0] },
        { folds: [
          { line: { thru: [{ f: [0.114, 0.132] }, { f: [0.172, 0.291] }] }, move: { f: [0.072, 0.221] }, mode: 'm' },
          { line: { thru: [{ f: [0.886, 0.132] }, { f: [0.828, 0.291] }] }, move: { f: [0.928, 0.221] }, mode: 'm' }
        ] }
      ], [
        '色の面を下にして、下の角を上の角に合わせて三角に折ります。',
        '左の角を、斜め上に折り上げます。',
        '右の角も、斜め上に折り上げます。',
        '左右の下の角を、うしろへ小さく折ったら完成です。'
      ]) },
    { id: 'cup', name: 'コップ', level: 1, color: '#3f7fc4', rot: 45, start: 'white',
      desc: '本当に水が入る、昔ながらのコップ。',
      steps: withText('cup', [
        { line: { onto: [[1, 1], [0, 0]] } },
        { line: { onto: [[0, 1], { f: [1 - A[0], A[1]] }] } },
        { line: { onto: [[1, 0], { f: A }] } },
        { line: { thru: [{ f: [0, A[1]] }, { f: [1, A[1]] }] }, move: [0.99, 0.99], pick: [[0.99, 0.99]] },
        { line: { thru: [{ f: [0, A[1]] }, { f: [1, A[1]] }] }, move: [0.01, 0.01], pick: [[0.01, 0.01]], mode: 'm' }
      ], [
        '色の面を下にして、下の角を上の角に合わせて三角に折ります。',
        '左の角を、右の辺に付くように折ります。',
        '右の角を、左の辺に付くように折ります。',
        '上の角を1枚だけ、手前に折り下げます。',
        '残りの1枚は、うしろへ折り下げたら完成です。'
      ]) },
    { id: 'plane', name: '紙ひこうき', level: 1, color: '#4c9ad6', rot: 0, start: 'white',
      desc: 'よく飛ぶ、やり飛行機の形。',
      steps: withText('plane', [
        { kind: 'crease', line: { thru: [[0.5, 0], [0.5, 1]] }, move: [0, 0.5] },
        { line: { bis: [[0.5, 0], [0, 0], [0.5, 1]] } },
        { line: { bis: [[0.5, 0], [1, 0], [0.5, 1]] } },
        { line: { bis: [[0.5, 0], [0, 0.5], [0.5, 1]] } },
        { line: { bis: [[0.5, 0], [1, 0.5], [0.5, 1]] } },
        { line: { thru: [[0.5, 0], [0.5, 1]] }, move: [0, 1] },
        { kind: 'rotate', angle: -90 },
        { line: { bis: [[0.5, 0], [1.5 - S2, 1], [0.5, 1]] }, move: [0.12, 0.95], pick: [[0.12, 0.95]] },
        { line: { bis: [[0.5, 0], [S2 - 0.5, 1], [0.5, 1]] }, move: [0.88, 0.95], pick: [[0.88, 0.95]], mode: 'm' }
      ], [
        '色の面を下にして、縦半分に折って折り目を付け、開きます。',
        '左上の角を、真ん中の線に合わせて折ります。',
        '右上の角も、真ん中の線に合わせて折ります。',
        '左の斜めの辺を、もう一度真ん中の線に合わせて折ります。',
        '右の斜めの辺も、真ん中の線に合わせて折ります。',
        '真ん中の線で、左を右に重ねるように半分に折ります。',
        '向きを変えて、とがった先を左にします。',
        '手前の1枚を、下の辺に合わせて折り下げて羽にします。',
        'うしろの1枚も同じように折ったら完成です。羽を広げて飛ばしましょう。'
      ]) },
    { id: 'heart', name: 'ハート', level: 2, color: '#e04a5f', rot: 45, start: 'white',
      desc: '手紙にそえたい、まるいハート。',
      steps: withText('heart', [
        { kind: 'crease', line: { onto: [[0, 0], [1, 1]] } },
        { line: { onto: [[0, 0], [0.5, 0.5]] } },
        { line: { onto: [[1, 1], [0.25, 0.25]] } },
        { line: { bis: [{ f: [0.5, yV] }, { f: [2, yV] }, { f: [0.5, -1] }] } },
        { line: { bis: [{ f: [0.5, yV] }, { f: [-1, yV] }, { f: [0.5, -1] }] } },
        cornerFold([0.323, -0.030], [0.5, 0.146], [0.058, 0.235], 0.07),
        cornerFold([0.677, -0.030], [0.5, 0.146], [0.942, 0.235], 0.07),
        cornerFold([0.058, 0.235], [0.323, -0.030], [0.5, 0.677], 0.06),
        cornerFold([0.942, 0.235], [0.677, -0.030], [0.5, 0.677], 0.06)
      ], [
        '色の面を上にして、三角に半分に折って折り目を付け、開きます。',
        '上の角を、真ん中の点まで折り下げます。',
        '下の角を、上の辺まで折り上げます。',
        '右半分の下の辺を、真ん中の線にそって上に折り上げます。',
        '左半分も、同じように折り上げます。',
        '左の山のとがった角を、うしろへ小さく折ります。',
        '右の山の角も、うしろへ小さく折ります。',
        '左はしの角を、うしろへ小さく折ります。',
        '右はしの角もうしろへ折ったら完成です。'
      ]) },
    { id: 'semi', name: 'せみ', level: 2, color: '#5c8f4e', rot: 45, start: 'white',
      desc: '羽を少しずらすのがコツ。夏の虫。',
      steps: withText('semi', [
        { line: { onto: [[1, 1], [0, 0]] } },
        { line: { onto: [[0, 1], [0, 0]] } },
        { line: { onto: [[1, 0], [0, 0]] } },
        { line: { thru: [{ f: [0.146, 0.146] }, { f: [0.5, 0.31] }] }, move: { f: [0.3, 0.0] }, pick: [[0.02, 0.98]] },
        { line: { thru: [{ f: [0.854, 0.146] }, { f: [0.5, 0.31] }] }, move: { f: [0.7, 0.0] }, pick: [[0.98, 0.02]] },
        { line: { thru: [{ f: [0, -0.05] }, { f: [1, -0.05] }] }, move: [0.99, 0.99], pick: [[0.99, 0.99]] },
        { line: { thru: [{ f: [0, -0.11] }, { f: [1, -0.11] }] }, move: [0.01, 0.01], pick: [[0.01, 0.01]] }
      ], [
        '色の面を下にして、下の角を上の角に合わせて三角に折ります。',
        '左の角を、上の角に合わせて折ります。',
        '右の角も、上の角に合わせて折ります。',
        '左の1枚を、斜め下に折り下げて羽にします。',
        '右の1枚も、斜め下に折り下げて羽にします。',
        '上の角を1枚だけ、下に折ります。',
        '残りの1枚も、少し上の線で下に折ったら完成です。'
      ]) },
    { id: 'kabuto', name: 'かぶと', level: 2, color: '#2f5aa8', rot: 45, start: 'white',
      desc: '大きな紙で折ると、かぶれます。',
      steps: withText('kabuto', [
        { line: { onto: [[0, 0], [1, 1]] } },
        { line: { onto: [[0, 1], [1, 1]] } },
        { line: { onto: [[1, 0], [1, 1]] } },
        { line: { onto: [[0, 1], { f: [0.5, 0.5] }] }, pick: [[0.01, 0.99]] },
        { line: { onto: [[1, 0], { f: [0.5, 0.5] }] }, pick: [[0.99, 0.01]] },
        { line: { onto: [[0, 1], { f: [0.25, B - 0.25] }] }, pick: [[0.01, 0.99]] },
        { line: { onto: [[1, 0], { f: [0.75, B - 0.25] }] }, pick: [[0.99, 0.01]] },
        { line: { onto: [[0, 0], { f: [0.5, 0.62] }] }, pick: [[0.01, 0.01]] },
        { line: { thru: [{ f: [0, B] }, { f: [1, B] }] }, move: [0.23, 0.23], pick: [[0.23, 0.23]] },
        { line: { thru: [{ f: [0, B] }, { f: [1, B] }] }, move: [0.99, 0.99], pick: [[0.99, 0.99]], mode: 'm' }
      ], [
        '色の面を下にして、上の角を下の角に合わせて三角に折ります。',
        '左の角を、下の角に合わせて折ります。',
        '右の角も、下の角に合わせて折ります。',
        '手前の左側の1枚を、下の角から上の角まで折り上げます。',
        '右側の1枚も、上の角まで折り上げます。',
        '左の1枚の先を、斜め外側に折ってくわがた（角）にします。',
        '右の1枚の先も、斜め外側に折ります。',
        '下の角を1枚だけ、上の角より少し下まで折り上げます。',
        '折り上げた部分を、下のふちの線でもう一度折り上げます。',
        '残りの1枚を、うしろへ折り上げたら完成です。'
      ]) },
    { id: 'balloon', name: 'ふうせん', level: 2, color: '#f2a33a', rot: 0, start: 'white',
      desc: '最後に息をふき込んで、ふくらませます。できあがりは指で回して見られます。',
      steps: [
        ...withText('balloon', wbBase, wbText),
        ...withText('balloon', bSide, bSideText(false)),
        { kind: 'turn', text: '裏返します。' },
        ...withText('balloon', bSide, bSideText(true)),
        { kind: 'form', text: '下のとがった先にある小さな穴から息をふき込んで、ふくらませたら完成です。' }
      ], solid: 'balloon' },
    { id: 'flap', name: 'はばたく鳥', level: 3, color: '#6b5bd3', rot: 45, start: 'white',
      desc: 'しっぽを引くと羽が動く、動く折り紙。',
      steps: flap },
    { id: 'crane', name: '鶴', level: 3, color: '#d23c3c', rot: 45, start: 'white',
      desc: '折り紙の代表。鶴の基本形から折ります。',
      steps: crane },
    { id: 'neko', name: 'ねこ', level: 1, color: '#e8954a', rot: 45, start: 'white',
      desc: '三角から耳を折り上げる、ねこの顔。',
      steps: withText('neko', [
        { line: { onto: [[1, 1], [0, 0]] } },
        { line: { onto: [[0, 1], { f: [0.15, -0.05] }] } },
        { line: { onto: [[1, 0], { f: [0.85, -0.05] }] } },
        { line: { thru: [{ f: [0, 0.1] }, { f: [1, 0.1] }] }, move: [0, 0], pick: [[0.01, 0.01], [0.99, 0.99]], mode: 'm' }
      ], [
        '色の面を下にして、下の角を上の角に合わせて三角に折ります。',
        '左の角を、斜め上に折り上げて耳にします。',
        '右の角も、斜め上に折り上げて耳にします。',
        '上の角を、うしろへ折ったら完成です。顔をかいてみましょう。'
      ]) },
    { id: 'yacht', name: 'ヨット', level: 1, color: '#2e86c1', rot: 45, start: 'white',
      desc: '三角に折って、下を折り上げるだけ。2回でできます。',
      steps: withText('yacht', [
        { line: { onto: [[1, 1], [0, 0]] } },
        { line: { thru: [{ f: [0, 0.3] }, { f: [1, 0.3] }] }, move: { f: [0.5, 0.45] } }
      ], [
        '色の面を下にして、下の角を上の角に合わせて三角に折ります。',
        '下の辺のあたりを上へ折り上げて、船の形にしたら完成です。'
      ]) },
    { id: 'sakana', name: 'さかな', level: 1, color: '#e07b39', rot: 45, start: 'white',
      desc: '三角から作る、尾びれの分かれたさかな。',
      steps: withText('sakana', [
        { line: { onto: [[0, 0], [1, 1]] } },
        { line: { onto: [[0, 1], [1, 1]] } },
        { line: { onto: [[1, 0], [1, 1]] } },
        { line: { thru: [{ f: [0.5, 0.75] }, { f: [0.241, 1.716] }] }, move: { f: [0.48, 1.18] }, pick: [{ f: [0.48, 1.18] }] },
        { line: { thru: [{ f: [0.5, 0.75] }, { f: [0.759, 1.716] }] }, move: { f: [0.52, 1.18] }, pick: [{ f: [0.52, 1.18] }] },
        { line: { thru: [{ f: [0, 1.0] }, { f: [1, 1.0] }] }, move: { f: [0.5, 1.2] }, pick: [[0.99, 0.99], [0.01, 0.01]], mode: 'm' },
        { kind: 'rotate', angle: 90 }
      ], [
        '色の面を下にして、上の角を下の角に合わせて三角に折ります。',
        '左の角を、下の角に合わせて折ります。',
        '右の角も、下の角に合わせて折ります。',
        '手前の左の三角の下の角を、斜め左下へ折り出します。',
        '右の三角も同じように、斜め右下へ折り出します。',
        '真ん中に残った下の角を、うしろへ折ります。',
        '横に向けたら完成です。折り出した2つの角が尾びれになります。'
      ]) },
    { id: 'kitsune', name: 'きつね', level: 2, color: '#d9822b', rot: 45, start: 'white',
      desc: 'とがった耳の、きつねの顔。',
      steps: withText('kitsune', [
        { line: { onto: [[0, 0], [1, 1]] } },
        { line: { onto: [[0, 1], [1, 1]] } },
        { line: { onto: [[1, 0], [1, 1]] } },
        { line: { thru: [{ f: [0.146447, 0.853553] }, { f: [0.5, 0.6] }] }, move: { f: [0.48, 1.15] }, pick: [{ f: [0.48, 1.15] }] },
        { line: { thru: [{ f: [0.853553, 0.853553] }, { f: [0.5, 0.6] }] }, move: { f: [0.52, 1.15] }, pick: [{ f: [0.52, 1.15] }] },
        { kind: 'turn' }
      ], [
        '色の面を下にして、上の角を下の角に合わせて三角に折ります。',
        '左の角を、下の角に合わせて折ります。',
        '右の角も、下の角に合わせて折ります。',
        '手前の左の三角の下の角を、斜め左上へ折り上げて耳にします。',
        '右の三角も同じように、斜め右上へ折り上げます。',
        '裏返したら完成です。顔をかいてみましょう。'
      ]) },
    { id: 'kujira', name: 'くじら', level: 2, color: '#3d6fb0', rot: 45, start: 'white',
      desc: 'しっぽを中割り折りで立てる、くじら。',
      steps: withText('kujira', [
        { kind: 'crease', line: { onto: [[0, 0], [1, 1]] } },
        { line: { bis: [[0, 1], [0, 0], [1, 0]] } },
        { line: { bis: [[0, 1], [1, 1], [1, 0]] } },
        { line: { thru: [{ f: [0.82, 0] }, { f: [0.82, 1] }] }, move: [1, 0] },
        { line: { thru: [{ f: [0, 0.5] }, { f: [1, 0.5] }] }, move: { f: [0.5, 0.7] }, mode: 'm' },
        { line: { thru: [{ f: [0.22, 0.5] }, { f: [0.22 - 0.5, 0.5 - 0.866] }] }, move: { f: [-0.15, 0.48] }, pick: [{ f: [-0.12, 0.48] }], mode: 'in' }
      ], [
        '色の面を下にして、上の角を下の角に合わせて半分に折り、折り目を付けて開きます。',
        '左の角から、上の辺を真ん中の折り目に合わせて折ります。',
        '下の辺も、真ん中の折り目に合わせて折ります。',
        '右の角を、内側へ折り返します。',
        '下半分を、うしろへ折って半分にします。',
        '左のとがった先を、中に割って上へ折り上げ（中割り折り）、しっぽにしたら完成です。'
      ]) },
    { id: 'pakupaku', name: 'パクパク', level: 2, color: '#d94f70', rot: 0, start: 'white',
      desc: '指を入れて動かすと、口がパクパク動きます。',
      steps: withText('pakupaku', [
        { kind: 'crease', line: { onto: [[0, 0], [1, 0]] } },
        { kind: 'crease', line: { onto: [[0, 0], [0, 1]] } },
        { folds: [
          { line: { onto: [[0, 0], [0.5, 0.5]] } },
          { line: { onto: [[1, 0], [0.5, 0.5]] } },
          { line: { onto: [[1, 1], [0.5, 0.5]] } },
          { line: { onto: [[0, 1], [0.5, 0.5]] } }
        ] },
        { kind: 'turn' },
        { folds: [
          { line: { onto: [{ f: [0.5, 0] }, { f: [0.5, 0.5] }] } },
          { line: { onto: [{ f: [1, 0.5] }, { f: [0.5, 0.5] }] } },
          { line: { onto: [{ f: [0.5, 1] }, { f: [0.5, 0.5] }] } },
          { line: { onto: [{ f: [0, 0.5] }, { f: [0.5, 0.5] }] } }
        ] },
        { line: { onto: [{ f: [0.5, 0.25] }, { f: [0.5, 0.75] }] } },
        { kind: 'note' }
      ], [
        '色の面を下にして、左右に半分に折って折り目を付け、開きます。',
        '上下にも半分に折って折り目を付け、開きます。',
        '4つの角を、真ん中に合わせて折ります。',
        '裏返します。',
        'もう一度、4つの角を真ん中に合わせて折ります。',
        '上の辺を下の辺に合わせて、半分に折ります。',
        '下から4つの袋に両手の指を入れ、真ん中に寄せるように立てたら完成です。指を動かすと口が開いたり閉じたりします。'
      ]) },
    { id: 'kuki', name: 'チューリップのくき', level: 2, color: '#4f9a4a', rot: 45, start: 'white',
      desc: 'チューリップの花と組み合わせる、くきと葉。',
      steps: withText('kuki', [
        { kind: 'crease', line: { onto: [[0, 1], [1, 0]] } },
        { line: { bis: [[0, 0], [0, 1], [1, 1]] } },
        { line: { bis: [[0, 0], [1, 0], [1, 1]] } },
        { line: { bis: [{ f: [0.5, 0.5 - S2 / 2] }, { f: [1.5 - S2, 1.5 - S2 / 2] }, { f: [0.5, 0.5 + S2 / 2] }] } },
        { line: { bis: [{ f: [0.5, 0.5 - S2 / 2] }, { f: [S2 - 0.5, 1.5 - S2 / 2] }, { f: [0.5, 0.5 + S2 / 2] }] } },
        { line: { onto: [[1, 1], [0, 0]] } },
        { line: { thru: [{ f: [0.5, 0] }, { f: [0.5, 1] }] }, move: { f: [0.45, 0.3] }, mode: 'm' }
      ], [
        '色の面を下にして、左右の角を合わせて半分に折り、折り目を付けて開きます。',
        '上の角から、左の辺を真ん中の折り目に合わせて折ります。',
        '右の辺も、真ん中の折り目に合わせて折ります。',
        'もう一度、左の辺を真ん中の線に合わせて折ります。',
        '右の辺も、真ん中の線に合わせて折ります。',
        '下の角を、上の角に合わせて折り上げます。',
        '左半分をうしろへ折って半分にし、葉を少し開いたら完成です。チューリップの花と組み合わせてみましょう。'
      ]) },
    { id: 'zabuton', name: 'ざぶとん', level: 1, color: '#c0504d', rot: 0, start: 'white',
      desc: '4つの角を真ん中へ。いろいろな作品のもとになる形です。',
      steps: withText('zabuton', [
        { kind: 'crease', line: { onto: [[0, 0], [1, 0]] } },
        { kind: 'crease', line: { onto: [[0, 0], [0, 1]] } },
        { folds: [
          { line: { onto: [[0, 0], O] } },
          { line: { onto: [[1, 0], O] } },
          { line: { onto: [[1, 1], O] } },
          { line: { onto: [[0, 1], O] } }
        ] }
      ], [
        '色の面を下にして、左右に半分に折って折り目を付け、開きます。',
        '上下にも半分に折って折り目を付け、開きます。',
        '4つの角を、真ん中の点に合わせて折ったら完成です。コースターにも使えます。'
      ]) },
    { id: 'ougi', name: 'おうぎ', level: 1, color: '#c8463a', rot: 0, start: 'white',
      desc: '同じはばで、表と裏に交互に折る「じゃばら折り」。',
      steps: withText('ougi', [
        ...[1, 2, 3, 4, 5, 6, 7].map((k) => ({ line: { thru: [{ f: [k / 8, 0] }, { f: [k / 8, 1] }] }, move: { f: [k / 8 - 0.06, 0.5] }, mode: k % 2 ? 'v' : 'm' })),
        { line: { thru: [{ f: [0, 0.5] }, { f: [1, 0.5] }] }, move: { f: [0.94, 0.95] } }
      ], [
        '色の面を下にして、左のはしを紙のはばの8分の1のところで手前に折ります。',
        '折った部分をまとめて、同じはばでうしろへ折ります。',
        '同じはばで、手前に折ります。',
        'うしろへ折ります。',
        '手前に折ります。',
        'うしろへ折ります。',
        '最後に手前に折ると、細長いじゃばらになります。',
        '下半分を上に折り上げて半分にします。折ったところを持って、上を広げたら完成です。'
      ]) },
    { id: 'heso', name: 'へそひこうき', level: 2, color: '#3a9b8f', rot: 0, start: 'white',
      desc: '先の「へそ」で止めるので、ほどけにくい紙ひこうき。',
      steps: withText('heso', [
        { kind: 'crease', line: { thru: [[0.5, 0], [0.5, 1]] }, move: [0, 0.5] },
        { line: { bis: [[0.5, 0], [0, 0], [0.5, 1]] } },
        { line: { bis: [[0.5, 0], [1, 0], [0.5, 1]] } },
        { line: { thru: [{ f: [0, HZ] }, { f: [1, HZ] }] }, move: { f: [0.5, 0.1] } },
        { line: { onto: [{ f: [0.5 - HZ, HZ] }, { f: [0.5, 2 * HZ - 0.1] }] }, move: { f: [0.5 - HZ + 0.01, HZ + 0.005] } },
        { line: { onto: [{ f: [0.5 + HZ, HZ] }, { f: [0.5, 2 * HZ - 0.1] }] }, move: { f: [0.5 + HZ - 0.01, HZ + 0.005] } },
        { line: { thru: [{ f: [0, 2 * HZ - 0.08] }, { f: [1, 2 * HZ - 0.08] }] }, move: { f: [0.5, 2 * HZ - 0.01] }, pick: [{ f: [0.5, 2 * HZ - 0.02] }] },
        { line: { thru: [[0.5, 0], [0.5, 1]] }, move: { f: [0.2, 0.95] }, mode: 'm' },
        { kind: 'rotate', angle: -90 },
        { line: { thru: [{ f: [0.46, 0.925] }, { f: [1.04, 0.84] }] }, move: { f: [1.0, 0.5] }, pick: [[0.95, 0.97]] },
        { line: { thru: [{ f: [0.46, 0.925] }, { f: [1.04, 0.84] }] }, move: { f: [1.0, 0.5] }, pick: [[0.05, 0.97]], mode: 'm' }
      ], [
        '色の面を下にして、縦半分に折って折り目を付け、開きます。',
        '左上の角を、真ん中の線に合わせて折ります。',
        '右上の角も、真ん中の線に合わせて折ります。',
        '上の三角を、下に折ります。',
        '左上の角を、真ん中の線に合わせて折ります。三角の先が少し下に出るようにします。',
        '右上の角も、同じように折ります。',
        '下に出た三角の先（へそ）を、上に折ってとめます。',
        '真ん中の線で、うしろへ半分に折ります。',
        '向きを変えて、先を左にします。',
        '手前の1枚を、下に折って羽にします。',
        'うしろの1枚も同じように折ったら完成です。羽を広げて飛ばしましょう。'
      ]) },
    { id: 'shiori', name: 'しおり', level: 2, color: '#7a5ac8', rot: 45, start: 'color',
      desc: '本のページの角にかぶせる、角の形のしおり。',
      steps: withText('shiori', [
        { line: { onto: [[1, 1], [0, 0]] } },
        { line: { onto: [[1, 1], { f: [0.5, 0.5] }] }, pick: [[0.99, 0.99]] },
        { kind: 'crease', line: { onto: [[0, 1], [0, 0]] }, pick: [[0.01, 0.99]] },
        { kind: 'crease', line: { onto: [[1, 0], [0, 0]] }, pick: [[0.99, 0.01]] },
        { folds: [
          { line: { onto: [[0, 1], [0, 0]] }, pick: [[0.01, 0.99]], under: { f: [0.5, 0.3] } },
          { line: { thru: [{ f: [0, 0.5 - S2 / 4] }, { f: [1, 0.5 - S2 / 4] }] }, move: { f: [0.48, -0.1] }, pick: [{ f: [0.47, -0.12], k: 0 }], under: { f: [0.5, 0.3] } }
        ] },
        { folds: [
          { line: { onto: [[1, 0], [0, 0]] }, pick: [[0.99, 0.01]], under: { f: [0.5, 0.3] } },
          { line: { thru: [{ f: [0, 0.5 - S2 / 4] }, { f: [1, 0.5 - S2 / 4] }] }, move: { f: [0.52, -0.1] }, pick: [{ f: [0.53, -0.12], k: 0 }], under: { f: [0.5, 0.3] } }
        ] }
      ], [
        '色の面を上にして、下の角を上の角に合わせて三角に折ります。',
        '手前の1枚の上の角を、下の辺の真ん中まで折り下げます。',
        '左の角を上の角に合わせて折り、折り目を付けて戻します。',
        '右の角も上の角に合わせて折り、折り目を付けて戻します。',
        '左の角を折り目で折り上げ、上に出た先を下に折りながら、手前の三角の下のすき間に差し込みます。',
        '右の角も同じように差し込んだら完成です。下のすき間を、ページの角にかぶせて使います。'
      ]) },
    { id: 'chocho', name: 'ちょうちょ', level: 2, color: '#e86aa6', rot: 0, start: 'white',
      desc: '三角基本形から作る、羽を広げたちょうちょ。',
      steps: [
        ...withText('chocho', wbBase, [
          '色の面を外にして、上の辺を下の辺に合わせて半分に折ります。',
          '左の辺を右の辺に合わせて、さらに半分に折ります。',
          '手前の1枚の袋を開いて、三角につぶします。',
          '裏返します。',
          'こちら側も袋を開いて、三角につぶします（三角基本形）。'
        ]),
        ...withText('chocho', [
          bSide[0], bSide[1],
          { kind: 'turn' },
          { line: { thru: [{ f: [0, 0.8] }, { f: [1, 0.8] }] }, move: { f: [0.5, 0.55] } },
          { line: { thru: [{ f: [0, 1] }, { f: [1, 1] }] }, move: { f: [0.5, 1.12] }, mode: 'm' },
          { kind: 'turn' },
          { kind: 'crease', line: { thru: [{ f: [0.5, 0] }, { f: [0.5, 1] }] }, move: { f: [0.1, 0.95] }, mode: 'm' }
        ], [
          '手前の1枚の左下の角を、上の角に合わせて折り上げます。',
          '右下の角も、上の角に合わせて折り上げます。',
          '裏返します。',
          '上の角を、下の辺から少しはみ出すように折り下げます。',
          'はみ出た先を、下の辺でうしろへ折り返します。',
          '裏返します。',
          '真ん中の線で山折りにして折り目を付け、少し開いて羽を立てたら完成です。'
        ])
      ] },
    { id: 'nisoubune', name: '二そうぶね', level: 2, color: '#2f7fd0', rot: 0, start: 'white',
      desc: '2つの舟がせなかあわせになった形。かざぐるまのもとにもなります。',
      steps: withText('nisoubune', nisouBase, [
        ...nisouText,
        '右も同じように、上と下の角を引き出して三角につぶしたら完成です。'
      ]) },
    { id: 'kazaguruma', name: 'かざぐるま', level: 2, color: '#e0504a', rot: 0, start: 'white',
      desc: '二そうぶねから2つの角を折る、回る形の風車。',
      steps: withText('kazaguruma', [
        ...nisouBase,
        { folds: [
          { line: thruF([0.25, 0.25], O), move: F(0.1, 0.45), pick: [F(0.1, 0.45)] },
          { line: thruF([0.75, 0.75], O), move: F(0.9, 0.55), pick: [F(0.9, 0.55)] }
        ] }
      ], [
        ...nisouText,
        '右も同じように、上と下の角を引き出して三角につぶします（二そうぶね）。',
        '左上の三角を上へ、右下の三角を下へ折ったら完成です。'
      ]) },
    { id: 'ie', name: 'いえ', level: 1, color: '#c9733a', rot: 0, start: 'white',
      desc: '三角の屋根がのった、横に長い家。',
      steps: withText('ie', [
        { line: { onto: [[0.5, 0], [0.5, 1]] } },
        { kind: 'crease', line: thruF([0.5, 0], [0.5, 1]), move: F(0.1, 0.8) },
        { folds: [{ line: { onto: [F(0, 0.75), F(0.5, 0.75)] } }, { line: { onto: [F(1, 0.75), F(0.5, 0.75)] } }] },
        { folds: mapAll(roofR, mirrorX) },
        { folds: roofR }
      ], [
        '色の面を下にして、上の辺を下の辺に合わせて半分に折ります。',
        '左右に半分に折って、折り目を付けて開きます。',
        '左と右の辺を、真ん中の折り目に合わせて折ります。',
        '左の部分の袋を開いて、上を三角につぶします。ここが屋根になります。',
        '右の部分も袋を開いて三角につぶしたら完成です。'
      ]) },
    { id: 'hakucho', name: 'はくちょう', level: 3, color: '#5b8fd6', rot: 45, start: 'white',
      desc: '中割り折りを2回。首の長いはくちょう。',
      steps: withText('hakucho', [
        { kind: 'crease', line: { onto: [[0, 0], [1, 1]] } },
        { line: { bis: [[0, 1], [0, 0], [1, 0]] } },
        { line: { bis: [[0, 1], [1, 1], [1, 0]] } },
        { line: { thru: [{ f: [0, 0.5] }, { f: [1, 0.5] }] }, move: { f: [0.5, 0.7] }, mode: 'm' },
        { line: { thru: [{ f: [0.395, 0.5] }, { f: [0.0715, 0.2] }] }, move: { f: [-0.15, 0.48] }, pick: [{ f: [-0.12, 0.48] }], mode: 'in' },
        { line: { thru: [{ f: [0.295, -0.035] }, { f: [0.425, 0.075] }] }, move: { f: [0.35, -0.08] }, pick: [{ f: [0.35, -0.08] }], mode: 'in' }
      ], [
        '色の面を下にして、上の角を下の角に合わせて半分に折り、折り目を付けて開きます。',
        '左の角から、上の辺を真ん中の折り目に合わせて折ります。',
        '下の辺も、真ん中の折り目に合わせて折ります。',
        '下半分を、うしろへ折って半分にします。',
        '左のとがった先を、中に割って上へ折り上げます（中割り折り）。ここが首になります。',
        '首の先を、中に割って左下へ折り、頭にしたら完成です。'
      ]) },
    { id: 'ahiru', name: 'あひる', level: 3, color: '#e0a92b', rot: 45, start: 'white',
      desc: '中割り折りを3回。首としっぽを立てるあひる。',
      steps: withText('ahiru', [
        { kind: 'crease', line: { onto: [[0, 0], [1, 1]] } },
        { line: { bis: [[0, 1], [0, 0], [1, 0]] } },
        { line: { bis: [[0, 1], [1, 1], [1, 0]] } },
        { line: { thru: [{ f: [0, 0.5] }, { f: [1, 0.5] }] }, move: { f: [0.5, 0.7] }, mode: 'm' },
        { line: { thru: [{ f: [0.174, 0.5] }, { f: [-0.0285, 0.31] }] }, move: { f: [-0.15, 0.48] }, pick: [{ f: [-0.12, 0.48] }], mode: 'in' },
        { line: { thru: [{ f: [0.09, 0.16] }, { f: [0.17, 0.28] }] }, move: { f: [0.15, 0.14] }, pick: [{ f: [0.15, 0.14] }], mode: 'in' },
        { line: { thru: [{ f: [1.1785, 0.375] }, { f: [0.93, 0.432] }] }, move: { f: [1.15, 0.48] }, pick: [{ f: [1.15, 0.48] }], mode: 'in' }
      ], [
        '色の面を下にして、上の角を下の角に合わせて半分に折り、折り目を付けて開きます。',
        '左の角から、上の辺を真ん中の折り目に合わせて折ります。',
        '下の辺も、真ん中の折り目に合わせて折ります。',
        '下半分を、うしろへ折って半分にします。',
        '左のとがった先を、中に割って斜め上へ折り上げます（中割り折り）。ここが首になります。',
        '首の先を、中に割って前へ折り、頭にします。',
        '右のとがった先も、中に割って上へ折り上げ、しっぽにしたら完成です。'
      ]) },
    { id: 'kaeru', name: 'かえる', level: 3, color: '#3a9b5a', rot: 45, start: 'white',
      desc: '袋つぶしと花弁折りを4面ずつ。かえるの基本形から足を4本折り出す、手順の多い作品。',
      steps: kaeru },
    { id: 'yuri', name: 'ゆり', level: 3, color: '#f2c84b', rot: 45, start: 'white',
      desc: 'かえるの基本形から、小さな三角を4面とも折り下げて茎を細くし、花びらの先を外へ返す。', steps: flower.yuri },
    { id: 'ayame', name: 'あやめ', level: 3, color: '#6a4bc4', rot: 45, start: 'white',
      desc: 'かえるの基本形から、4枚の細い花びらを作って外へ折り下げる。手順の多い花。', steps: flower.ayame },
    { id: 'kingyo', name: '金魚', level: 2, color: '#e2452f', rot: 0, start: 'white',
      desc: 'ふうせんの表側を作ってから、裏の2枚を外へ開いて尾びれにする。最後にふくらませる。',
      steps: [...kingyo, { kind: 'note', text: '下のとがった先の穴から息をふき込んでふくらませ、尾びれを広げたら完成です。' }] },
    { id: 'usagi', name: 'うさぎ', level: 3, color: '#ef8fa5', rot: 0, start: 'white',
      desc: 'ふうせんの表側を作ってから、裏の2枚を細くして耳にする。最後にふくらませる。',
      steps: [...usagi, { kind: 'note', text: '下のとがった先の穴から息をふき込んでふくらませ、耳を立てたら完成です。' }] },
    { id: 'masu', name: 'ます', level: 2, color: '#2f8f83', rot: 0, start: 'white', solid: 'masu',
      desc: 'ふたのない四角い箱。できあがりは指で回して見られます。',
      steps: masu },
    { id: 'nezumi', name: 'ねずみ', level: 1, color: '#8a8f99', rot: 45, start: 'white',
      desc: '横に広がる大きな耳の、ねずみの顔。',
      steps: withText('nezumi', [
        ...faceBase,
        ear(-1, NZ), ear(1, NZ),
        { kind: 'turn' },
        topBehind(0.58),
        { folds: [earTip(-1, NZ, 0.12), earTip(1, NZ, 0.12)] }
      ], [
        ...faceText,
        '手前の左の三角の下の角を、横へ大きく開くように折り上げて耳にします。',
        '右の三角も同じように、横へ開くように折り上げます。',
        '裏返します。',
        '上の角を、うしろへ小さく折ります。',
        '耳の先を、うしろへ小さく折って丸くしたら完成です。目とひげをかきましょう。'
      ]) },
    { id: 'kuma', name: 'くま', level: 2, color: '#9a6a43', rot: 45, start: 'white',
      desc: '耳を立てて、口のまわりを白く見せる、くまの顔。',
      steps: withText('kuma', [
        ...faceBase,
        ear(-1, KM), ear(1, KM),
        { kind: 'turn' },
        topBehind(0.58),
        { line: hLine(1), move: F(0.5, 1.15), pick: [{ f: [0.5, 1.15], k: 0 }] },
        { line: hLine(1.1), move: F(0.5, 1.18), mode: 'm' },
        { folds: [earTip(-1, KM, 0.08), earTip(1, KM, 0.08)] }
      ], [
        ...faceText,
        '手前の左の三角の下の角を、上の角より少し上まで、斜めに折り上げて耳にします。',
        '右の三角も同じように折り上げます。',
        '裏返します。',
        '上の角を、うしろへ小さく折ります。',
        '下の角を手前の1枚だけ上へ折り、白い面を出します。ここが口のまわりになります。',
        '残った下の角を、うしろへ小さく折ります。',
        '耳の先を、うしろへ小さく折って丸くしたら完成です。目と鼻をかきましょう。'
      ]) },
    { id: 'kame', name: 'かめ', level: 1, color: '#4f8a3c', rot: 0, start: 'white',
      desc: '座ぶとん折りの角を外へ出して足にする、かめ。「つるとかめ」のかめです。',
      steps: withText('kame', [
        { kind: 'crease', line: { onto: [[1, 1], [0, 0]] } },
        { kind: 'crease', line: { onto: [[1, 0], [0, 1]] } },
        { folds: [
          { line: { onto: [[0, 0], O] } },
          { line: { onto: [[1, 0], O] } },
          { line: { onto: [[1, 1], O] } },
          { line: { onto: [[0, 1], O] } }
        ] },
        { folds: [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => blintzBack(sx, sy, 0.21, null)) },
        { kind: 'turn' },
        { line: hLine(0.07), move: F(0.5, 0.02), mode: 'm' },
        { line: hLine(0.88), move: F(0.5, 0.97), mode: 'm' }
      ], [
        '色の面を下にして、三角に半分に折って折り目を付け、開きます。',
        '反対の向きの三角にも折り目を付けます。',
        '4つの角を、真ん中の点に合わせて折ります（座ぶとん折り）。',
        '真ん中に集まった4つの角を、外の辺から少しはみ出すように折り返します。これが足になります。',
        '裏返します。',
        '上の角をうしろへ小さく折って、頭にします。',
        '下の角もうしろへ折って、しっぽにしたら完成です。こうらの模様をかきましょう。'
      ]) },
    { id: 'gakubuchi', name: 'がくぶち', level: 2, color: '#b8862e', rot: 0, start: 'white',
      desc: '座ぶとん折りの先を内側へ折り込んで、真ん中に白い窓をあける額縁。',
      steps: withText('gakubuchi', [
        { kind: 'crease', line: { onto: [[1, 1], [0, 0]] } },
        { kind: 'crease', line: { onto: [[1, 0], [0, 1]] } },
        { folds: [
          { line: { onto: [[0, 0], O] } },
          { line: { onto: [[1, 0], O] } },
          { line: { onto: [[1, 1], O] } },
          { line: { onto: [[0, 1], O] } }
        ] },
        { folds: [[-1, -1, -1], [1, -1, -1]].map(([sx, sy, u]) => blintzBack(sx, sy, 0.15, u)) },
        { folds: [[1, 1, 1], [-1, 1, 1]].map(([sx, sy, u]) => blintzBack(sx, sy, 0.15, u)) },
        { kind: 'rotate', angle: 45 }
      ], [
        '色の面を下にして、三角に半分に折って折り目を付け、開きます。',
        '反対の向きの三角にも折り目を付けます。',
        '4つの角を、真ん中の点に合わせて折ります（座ぶとん折り）。',
        '上の2つの角の先を、それぞれ下の紙とのあいだへ折り込みます。真ん中に白い窓ができます。',
        '下の2つの角の先も、同じように折り込みます。',
        '向きを変えて、四角に置いたら完成です。窓に絵や写真をはりましょう。'
      ]) },
    { id: 'fuutou', name: 'ふうとう', level: 1, color: '#d9a441', rot: 45, start: 'white',
      desc: '手紙を包む、ふうとう。白い面に書いてから折ります。',
      steps: withText('fuutou', [
        { line: vLine(EV), move: F(-0.1, 0.5) },
        { line: vLine(1 - EV), move: F(1.1, 0.5) },
        { line: hLine(0.5 + EH), move: F(0.5, 1.1) },
        { line: hLine(0.5 - EH), move: F(0.5, -0.1) }
      ], [
        '色の面を下にして、左の角を、真ん中を少しこえるところまで折ります。',
        '右の角も、左の角に少し重なるように折ります。',
        '下の角を、左右の辺の下のはしを結ぶ線で上へ折ります。',
        '上の角を下へ折って、ふたをしたら完成です。'
      ]) },
    { id: 'pochibukuro', name: 'ぽちぶくろ', level: 1, color: '#c8463a', rot: 0, start: 'white',
      desc: 'お年玉などを入れる小さなふくろ。角の白い三角がかざりです。',
      steps: withText('pochibukuro', [
        { line: vLine(1 / 3), move: F(0.1, 0.5) },
        { line: vLine(2 / 3), move: F(0.9, 0.5) },
        { line: thruF([1 / 3, 0.24], [1 / 3 + 0.24, 0]), move: F(0.35, 0.02), pick: [{ f: [0.35, 0.02], k: 0 }] },
        { line: hLine(0.08), move: F(0.5, 0.03), mode: 'm' },
        { line: hLine(0.72), move: F(0.5, 0.9), mode: 'm' }
      ], [
        '色の面を下にして、左の辺を3分の1のところで折ります。',
        '右の辺を、左に重ねるように折ります。',
        '手前の1枚の左上の角を、斜めに折り下げて白い三角を出します。',
        '上のはしを、うしろへ少し折ります。',
        '下のはしをうしろへ折ったら完成です。上の口から中に入れます。'
      ]) },
    { id: 'piano', name: 'ピアノ', level: 2, color: '#3a3f57', rot: 0, start: 'white',
      desc: 'いえと同じ形から、白い部分をけんばんにするピアノ。',
      steps: withText('piano', [
        { line: { onto: [[0.5, 0], [0.5, 1]] } },
        { kind: 'crease', line: thruF([0.5, 0], [0.5, 1]), move: F(0.1, 0.8) },
        { folds: [{ line: { onto: [F(0, 0.75), F(0.5, 0.75)] } }, { line: { onto: [F(1, 0.75), F(0.5, 0.75)] } }] },
        { folds: mapAll(roofR, mirrorX) },
        { folds: roofR },
        { line: hLine(1 - 1 / 15), move: F(0.5, 0.99) },
        { kind: 'note' }
      ], [
        '色の面を下にして、上の辺を下の辺に合わせて半分に折ります。',
        '左右に半分に折って、折り目を付けて開きます。',
        '左と右の辺を、真ん中の折り目に合わせて折ります。',
        '左の部分の袋を開いて、上を三角につぶします。',
        '右の部分も袋を開いて、三角につぶします。',
        '下の辺を、全部重ねたまま細く上へ折ります。',
        '白い部分に黒いけんばんをかき、白い部分を手前へ直角に起こして立てたら完成です。'
      ]) },
    { id: 'maizuru', name: 'まう鶴', level: 3, color: '#c0392b', rot: 45, start: 'white',
      desc: '首としっぽを左右へまっすぐのばし、羽を上と下に広げた、まうような鶴。',
      steps: [...birdBase, ...withText('maizuru', [
        ...narrow4,
        maiNeck.step, maiTail.step, headRev(maiNeck, 0.07, -60),
        wingTilt(0, 0)
      ], [
        ...narrowText,
        '左の細い部分を、中割り折りで横へまっすぐ折り出します。これが首になります。',
        '右の細い部分も、中割り折りで横へ折り出します。これがしっぽです。',
        '首の先を中割り折りで下に折って、頭を作ります。',
        '手前の羽だけを下に折り、うしろの羽は上に立てたままにしたら完成です。'
      ])] },
    { id: 'tatsuzuru', name: 'たつ鶴', level: 3, color: '#2e6e8e', rot: 45, start: 'white',
      desc: '2枚の羽を足のように下へ広げて、机の上に立つ鶴。',
      steps: [...birdBase, ...withText('tatsuzuru', [
        ...narrow4,
        tatsuNeck.step, tatsuTail.step, headRev(tatsuNeck, 0.07, -60),
        wingTilt(10, 0), wingTilt(-10, -1)
      ], [
        ...narrowText,
        '左の細い部分を、中割り折りで高く折り上げます。これが首になります。',
        '右の細い部分を、中割り折りで斜め上に折り上げます。これがしっぽです。',
        '首の先を中割り折りで下に折って、頭を作ります。',
        '手前の羽を、首のほうへ斜めに下ろすように折ります。',
        'うしろの羽を、しっぽのほうへ斜めに下ろすように、うしろへ折ります。2枚の羽で立たせたら完成です。'
      ])] },
    { id: 'tatou', name: 'たとう', level: 3, color: '#7d4f9e', rot: 0, start: 'white',
      desc: '4つの角を順に重ねて、最後を差し込んでとじる、平たい入れもの。',
      steps: withText('tatou', [
        { kind: 'crease', line: { onto: [[0, 0], [1, 0]] } },
        { kind: 'crease', line: { onto: [[0, 0], [0, 1]] } },
        { kind: 'crease', folds: [{ line: vLine(0.25), move: F(0, 0.5) }, { line: vLine(0.75), move: F(1, 0.5) }] },
        { kind: 'crease', folds: [{ line: hLine(0.25), move: F(0.5, 0) }, { line: hLine(0.75), move: F(0.5, 1) }] },
        { line: thruF([0.25, 0], [1, 0.375]), move: F(0.95, 0.05) },
        { line: thruF([1, 0.25], [0.625, 1]), move: F(0.95, 0.95) },
        { line: thruF([0.75, 1], [0, 0.625]), move: F(0.05, 0.95) },
        { line: thruF([0, 0.75], [0.375, 0]), move: F(0.05, 0.05), under: { f: [0.6, 0.25], k: 0 } }
      ], [
        '色の面を下にして、左と右を合わせて半分に折り、折り目を付けて開きます。',
        '上と下も半分に折って、折り目を付けて開きます。',
        '左と右の辺を、真ん中の折り目に合わせて折り目を付け、開きます。',
        '上と下の辺も、真ん中の折り目に合わせて折り目を付け、開きます。',
        '上の辺の左から4分の1の点と、右上の折り目の交わる点を結ぶ線で、右上の角を折ります。',
        '右の辺の上から4分の1の点と、右下の折り目の交わる点を結ぶ線で、右下の角を折ります。',
        '下の辺の右から4分の1の点と、左下の折り目の交わる点を結ぶ線で、左下の角を折ります。',
        '左の辺の下から4分の1の点と、左上の折り目の交わる点を結ぶ線で左上の角を折り、最初に折った右上の三角の下へ差し込んだら完成です。'
      ]) }
  ];

  MODELS.push(...NEW9, ...NEW10); // 2026-12-26 に足した作品は、一覧のいちばんうしろに並べる

  const LEVELS = { 1: 'やさしい', 2: 'ふつう', 3: 'むずかしい' };
  const api = { MODELS, LEVELS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.OrikataModels = api;
})();
