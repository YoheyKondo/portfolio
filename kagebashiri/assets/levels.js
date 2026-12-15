// 影走り: ステージの地形と配置。
// 1 文字 = 16px のマス。12 行（画面の高さ）× 横の長さ。
// 文字列を手で並べると桁がずれて直しにくいので、組み立て関数で描く。
//
// 地形: # 地面・石垣  = 瓦屋根  - 足場（下から通れる）  | 竹  ^ 撒菱
//       B 木箱（壊れる）  ? 小判の箱  S 手裏剣の箱  R おにぎりの箱
// 配置: P 開始位置  L 灯籠（中間地点）  T 鳥居（ゴール）  H 高札（ヒント）  X ボス
//       D 天守の階段（屋上の部屋へ移る）  Y 鯱（飾り）
//       a 足軽  c 鴉  k 苦無投げ  f 鬼火  o 小判  s 手裏剣  r おにぎり
(function () {
  'use strict';
  const ROWS = 12;

  function build(width, draw) {
    const grid = Array.from({ length: ROWS }, () => Array(width).fill('.'));
    const signs = [];
    const put = (x, y, ch) => {
      if (x >= 0 && x < width && y >= 0 && y < ROWS) grid[y][x] = ch;
    };
    const m = {
      put,
      fill(x0, x1, y0, y1, ch) {
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) put(x, y, ch);
      },
      ground(x0, x1, top = 10, ch = '#') { m.fill(x0, x1, top, ROWS - 1, ch); },
      row(x0, x1, y, ch) { m.fill(x0, x1, y, y, ch); },
      sign(x, y, hint) { put(x, y, 'H'); signs.push({ x, y, hint }); },
    };
    draw(m);
    return { width, rows: grid.map((r) => r.join('')), signs };
  }

  // 一の幕: 走る・跳ぶ・踏む・斬る・壁を蹴る、を順に覚える
  const stage1 = build(190, (m) => {
    m.ground(0, 24);
    m.put(2, 9, 'P');
    m.sign(4, 9, 'move');
    m.row(6, 9, 7, 'o');
    m.put(10, 6, '?'); m.put(11, 6, 'B'); m.put(12, 6, '?');
    m.sign(15, 9, 'fight');
    m.put(19, 9, 'a');
    m.ground(28, 48);
    m.fill(32, 36, 8, 9, '='); m.row(32, 36, 7, 'o');
    m.put(44, 9, 'a');
    m.row(49, 52, 7, '-');
    m.ground(53, 100);
    m.put(57, 6, 'S');
    m.put(64, 4, 'c');
    m.sign(67, 9, 'onibi');
    m.put(71, 8, 'f');
    m.fill(79, 83, 8, 9, '='); m.row(79, 81, 7, 'o');
    m.fill(84, 89, 6, 9, '='); m.put(87, 5, 'k');
    m.put(94, 9, 'L');
    m.put(97, 6, 'R');
    m.ground(104, 126);
    m.put(108, 9, 'a'); m.put(113, 9, 'a');
    m.fill(116, 117, 7, 9, '#'); m.row(116, 117, 6, 'o');
    m.put(122, 3, 'c');
    m.row(127, 130, 8, '-');
    m.ground(131, 165);
    m.sign(135, 9, 'wall');
    m.fill(139, 140, 6, 9, '#'); m.row(139, 140, 5, 'o');
    m.row(145, 148, 7, 'o');
    m.put(152, 6, '?'); m.put(153, 6, '?');
    m.put(150, 9, 'a'); m.put(158, 9, 'k');
    m.ground(169, 189);
    m.row(172, 175, 7, 'o');
    m.put(182, 9, 'T');
  });

  // 二の幕: 竹林。崖を壁蹴りで登り、撒菱と鬼火をかわす
  const stage2 = build(210, (m) => {
    m.ground(0, 20);
    m.put(2, 9, 'P');
    m.row(8, 10, 7, 'o');
    m.put(14, 7, 'f');
    m.put(18, 3, 'c');
    m.ground(24, 40);
    m.row(29, 31, 9, '^');
    m.put(35, 9, 'a');
    m.sign(38, 9, 'wall');
    m.ground(41, 60, 6);
    m.row(43, 46, 5, 'o');
    m.put(51, 4, 'f');
    m.put(58, 5, 'k');
    m.row(62, 63, 7, '-');
    m.ground(65, 90);
    m.fill(70, 70, 7, 9, '|'); m.fill(78, 78, 7, 9, '|');
    m.row(73, 75, 9, '^');
    m.put(74, 3, 'c');
    m.put(86, 9, 'L');
    m.row(92, 93, 7, '-');
    m.sign(96, 9, 'drop');
    m.ground(95, 117);
    m.row(99, 102, 7, '-'); m.row(99, 102, 6, 'o');
    m.put(105, 6, 'S');
    m.put(100, 9, 'a'); m.put(104, 9, 'a');
    m.put(110, 8, 'f'); m.put(114, 6, 'f');
    m.ground(118, 130, 7);
    m.row(119, 122, 6, 'o');
    m.put(126, 6, 'k');
    m.ground(135, 150);
    m.put(140, 9, 'a');
    m.row(143, 146, 7, 'o');
    m.ground(151, 170, 5);
    m.row(153, 157, 4, 'o');
    m.put(160, 2, 'c');
    m.put(166, 3, 'f');
    m.ground(176, 209);
    m.put(180, 6, 'R');
    m.put(185, 9, 'a');
    m.row(190, 191, 9, '^');
    m.put(195, 8, 'f');
    m.row(197, 199, 7, 'o');
    m.put(202, 9, 'T');
  });

  // 三の幕: 天守。低い天井の廊下と石垣を抜け、最上階で鴉天狗と戦う
  const stage3 = build(162, (m) => {
    m.ground(0, 18);
    m.put(2, 9, 'P');
    m.put(14, 9, 'k');
    m.ground(22, 45);
    m.ground(28, 33, 8);
    m.ground(34, 39, 6);
    m.put(37, 5, 'k');
    m.row(41, 42, 9, '^');
    m.row(47, 48, 7, '-');
    m.ground(50, 76);
    m.fill(55, 70, 0, 4, '#');
    m.put(58, 9, 'a'); m.put(63, 7, 'f'); m.put(67, 9, 'a');
    m.row(59, 61, 7, 'o');
    m.put(73, 9, 'L');
    m.ground(80, 100);
    m.put(84, 6, 'S');
    m.ground(88, 100, 5);
    m.row(90, 92, 4, 'o');
    m.put(96, 4, 'k');
    m.row(102, 103, 6, '-');
    m.ground(105, 125, 8);
    m.put(108, 4, 'R');
    m.put(110, 3, 'c'); m.put(118, 2, 'c');
    m.put(121, 7, 'a');
    m.ground(129, 158);
    m.row(134, 135, 9, '^');
    m.put(140, 9, 'a'); m.put(146, 9, 'k'); m.put(150, 7, 'f');
    m.put(154, 9, 'L');
    m.sign(156, 9, 'boss');
    m.put(158, 9, 'D');
    m.fill(160, 161, 0, 9, '#');
  });
  // 天守の屋上: 鴉天狗と戦う一画面（21×12 マス）の部屋。三の幕の終わりの階段から上がってくる。
  // 戦いの場を別の部屋にしたのは、走ってきた道の途中で壁が下りるだけだと、ボス戦に入った区切りが伝わらないため
  // （2026-12-15 ユーザー決定）。部屋の左右の端は見えない壁（地形の外は固い扱い）
  const roof = build(21, (m) => {
    m.ground(0, 20, 10, '=');
    m.put(1, 9, 'P');
    m.put(0, 9, 'Y'); m.put(20, 9, 'Y');
    m.row(3, 5, 7, '-'); m.row(15, 17, 7, '-');
    m.put(16, 3, 'X');
  });

  window.Kage = window.Kage || {};
  window.Kage.ROWS = ROWS;
  window.Kage.STAGES = [
    { no: '一の幕', name: '城下町の夜', theme: 'town', music: 'stage', ...stage1 },
    { no: '二の幕', name: '月下の竹林', theme: 'bamboo', music: 'stage', ...stage2 },
    {
      no: '三の幕', name: '天守の鴉天狗', theme: 'castle', music: 'stage', ...stage3,
      room: { no: '三の幕', name: '天守の屋上', theme: 'roof', music: 'boss', boss: true, ...roof },
    },
  ];
  // 操作の説明はキーボードとタッチで出し分ける
  window.Kage.HINTS = {
    move: { kb: '←→ で走る・Z で跳ぶ。長く押すほど高く跳ぶ', touch: '◀▶ で走る・「跳」で跳ぶ。長く押すほど高く跳ぶ' },
    fight: { kb: 'X で斬る。足軽は踏みつけても倒せる。箱は下から突くか斬ると開く', touch: '「斬」で斬る。足軽は踏みつけても倒せる。箱は下から突くか斬ると開く' },
    onibi: { kb: '鬼火は踏むと火傷する。X で斬るか、C で手裏剣を投げる', touch: '鬼火は踏むと火傷する。「斬」か「投」で倒す' },
    wall: { kb: '壁に向かって押しながら Z で壁を蹴る。また壁に飛びつけば、さらに上へ', touch: '壁に向かって押しながら「跳」で壁を蹴る。また壁に飛びつけば、さらに上へ' },
    drop: { kb: '↓ を押しながら Z で、足場から下へ降りる', touch: '▼ を押しながら「跳」で、足場から下へ降りる' },
    boss: { kb: '階段の先は天守の屋上。主が降りてきた隙を斬れ', touch: '階段の先は天守の屋上。主が降りてきた隙を斬れ' },
  };
})();
