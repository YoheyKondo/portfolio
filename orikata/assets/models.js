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

  // ---- 作品の一覧 ----
  // start: 'white' は、はじめに見えている面が白（色の面は裏）。'color' はその逆
  // rot: はじめの紙の向き（45 で角が上下左右に来る）
  const A = [S2 / 2 - 0.5, 1.5 - S2];
  const B = 0.5 + S2 / 4;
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
      desc: 'よく飛ぶ、へそ飛行機の形。',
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
      desc: '最後に息をふき込んで、ふくらませます。',
      steps: [
        ...withText('balloon', wbBase, [
          '色の面を外にして、上の辺を下の辺に合わせて半分に折ります。',
          '左の辺を右の辺に合わせて、さらに半分に折ります。',
          '手前の1枚の袋を開いて、三角につぶします。',
          '裏返します。',
          'こちら側も袋を開いて、三角につぶします。これを「三角基本形」といいます。'
        ]),
        ...withText('balloon', bSide, bSideText(false)),
        { kind: 'turn', text: '裏返します。' },
        ...withText('balloon', bSide, bSideText(true)),
        { kind: 'note', text: '下のとがった先にある小さな穴から息をふき込んで、ふくらませたら完成です。' }
      ] },
    { id: 'flap', name: 'はばたく鳥', level: 3, color: '#6b5bd3', rot: 45, start: 'white',
      desc: 'しっぽを引くと羽が動く、動く折り紙。',
      steps: flap },
    { id: 'crane', name: '鶴', level: 3, color: '#d23c3c', rot: 45, start: 'white',
      desc: '折り紙の代表。鶴の基本形から折ります。',
      steps: crane }
  ];

  const LEVELS = { 1: 'やさしい', 2: 'ふつう', 3: 'むずかしい' };
  const api = { MODELS, LEVELS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.OrikataModels = api;
})();
