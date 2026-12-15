// 影走り: ステージの地形と配置。
// 1 文字 = 16px のマス。12 行（画面の高さ）× 横の長さ。
// 文字列を手で並べると桁がずれて直しにくいので、組み立て関数で描く。
//
// 地形: # 地面・石垣  = 瓦屋根  - 足場（下から通れる）  | 竹  ^ 撒菱
//       B 木箱（壊れる）  ? 小判の箱  S 手裏剣の箱  R おにぎりの箱
// 配置: P 開始位置  L 灯籠（中間地点）  T 鳥居（ゴール）  H 高札（ヒント）  X ボス
//       D 石段（ボスの部屋へ移る）  Y 鯱（飾り）  O 古井戸（大蛇が出入りする）
//       a 足軽  c 鴉  k 苦無投げ  f 鬼火  w 鎌鼬  j 河童  o 小判  s 手裏剣  r おにぎり
//
// 三面 × 三幕。各面の三の幕の終わりの石段から、その面のボスの部屋（room）に上がる。
// 面が進むほど穴と敵を増やし、二の面で鎌鼬、三の面で河童と海に落ちる穴を足す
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
    m.ground(129, 161);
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

  // ---------- 二の面: 山寺 ----------
  // 二の面 一の幕: 霧の山道。鎌鼬を覚える。四マスの崖は壁蹴りで登る
  const stage4 = build(200, (m) => {
    m.ground(0, 22);
    m.put(2, 9, 'P');
    m.row(6, 8, 7, 'o');
    m.sign(11, 9, 'kamaitachi');
    m.put(18, 9, 'w');
    m.ground(26, 46);
    m.ground(32, 37, 8);
    m.put(34, 4, 'S');
    m.put(30, 3, 'c');
    m.put(41, 9, 'a');
    m.ground(50, 72);
    m.ground(56, 60, 7);
    m.put(58, 6, 'k');
    m.put(64, 9, 'w');
    m.put(68, 7, 'f');
    m.row(73, 75, 8, '-');
    m.ground(77, 102);
    m.put(80, 9, 'L');
    m.put(84, 6, 'R');
    m.ground(90, 95, 6);
    m.put(93, 5, 'k');
    m.put(99, 9, 'a');
    m.ground(106, 132);
    m.put(111, 9, 'w');
    m.row(113, 116, 7, 'o');
    m.put(119, 9, 'w');
    m.row(123, 124, 9, '^');
    m.put(127, 3, 'c');
    m.ground(133, 142, 6);
    m.ground(143, 162);
    m.put(148, 7, 'f');
    m.put(156, 9, 'k');
    m.row(164, 165, 7, 'o');
    m.ground(167, 199);
    m.put(172, 9, 'w');
    m.put(178, 9, 'a');
    m.row(182, 185, 7, 'o');
    m.put(188, 6, '?');
    m.put(193, 9, 'T');
  });

  // 二の面 二の幕: 荒れ寺の回廊。低い天井の下で鎌鼬と撒菱をかわし、屋根を伝う
  const stage5 = build(214, (m) => {
    m.ground(0, 20);
    m.put(2, 9, 'P');
    m.put(10, 9, 'a');
    m.fill(14, 18, 8, 9, '='); m.row(14, 18, 7, 'o');
    m.ground(24, 62);
    m.fill(30, 50, 0, 5, '#');
    m.put(34, 9, 'w');
    m.row(38, 39, 9, '^');
    m.put(44, 7, 'f');
    m.put(48, 9, 'w');
    m.row(53, 54, 9, '^');
    m.row(56, 58, 8, 'o');
    m.put(60, 9, 'L');
    m.row(64, 67, 8, '-'); m.row(64, 67, 7, 'o');
    m.put(66, 3, 'c');
    m.ground(69, 98);
    m.fill(72, 76, 7, 9, '='); m.put(74, 6, 'k');
    m.fill(80, 84, 5, 9, '='); m.put(81, 1, '?'); m.put(83, 1, 'S');
    m.put(88, 9, 'a'); m.put(93, 9, 'a');
    m.put(91, 6, '?');
    m.ground(103, 128);
    m.fill(108, 122, 0, 5, '#');
    m.put(110, 9, 'w');
    m.put(114, 7, 'f');
    m.row(116, 118, 8, 'o');
    m.put(120, 9, 'w');
    m.put(125, 6, 'R');
    m.ground(129, 142, 7);
    m.put(138, 6, 'k');
    m.row(143, 146, 7, '-');
    m.ground(147, 174);
    m.put(150, 9, 'L');
    m.put(154, 3, 'c');
    m.row(158, 159, 9, '^');
    m.put(162, 2, 'c');
    m.put(167, 9, 'w');
    m.ground(175, 184, 6);
    m.row(176, 179, 5, 'o');
    m.ground(189, 213);
    m.put(193, 9, 'a');
    m.put(197, 9, 'w');
    m.put(201, 7, 'f');
    m.put(207, 9, 'T');
  });

  // 二の面 三の幕: 五重塔。高低差の大きい石垣と足場を抜け、奥の院への石段へ
  const stage6 = build(176, (m) => {
    m.ground(0, 16);
    m.put(2, 9, 'P');
    m.put(12, 9, 'w');
    m.ground(20, 42);
    m.ground(24, 29, 7);
    m.ground(30, 35, 4);
    m.row(30, 31, 3, 'o');
    m.put(33, 3, 'k');
    m.put(38, 2, 'c');
    m.row(43, 46, 7, '-');
    m.ground(47, 78);
    m.fill(52, 68, 0, 5, '#');
    m.put(55, 9, 'w');
    m.row(58, 59, 9, '^');
    m.put(62, 7, 'f');
    m.put(66, 9, 'w');
    m.put(72, 9, 'L');
    m.put(74, 6, 'R');
    m.ground(83, 112);
    m.put(85, 5, 'S');
    m.ground(87, 92, 6);
    m.put(90, 5, 'k');
    m.put(99, 9, 'w');
    m.put(104, 9, 'w');
    m.put(108, 3, 'c');
    m.row(113, 115, 8, '-');
    m.row(116, 118, 6, '-'); m.row(116, 118, 5, 'o');
    m.ground(120, 140);
    m.put(124, 7, 'f');
    m.put(128, 9, 'a');
    m.put(131, 9, 'w');
    m.row(134, 135, 9, '^');
    m.put(138, 3, 'c');
    m.ground(141, 150, 6);
    m.put(147, 5, 'k');
    m.ground(155, 175);
    m.put(158, 9, 'a');
    m.put(164, 9, 'L');
    m.sign(166, 9, 'boss2');
    m.put(172, 9, 'D');
    m.fill(174, 175, 0, 9, '#');
  });
  // 奥の院: 大蛇と戦う一画面の部屋。三つの古井戸のどれかから首を出す
  const well = build(21, (m) => {
    m.ground(0, 20);
    m.put(1, 9, 'P');
    m.row(1, 3, 7, '-'); m.row(17, 19, 7, '-');
    m.row(7, 8, 7, '-'); m.row(12, 13, 7, '-');
    m.put(5, 9, 'O'); m.put(10, 9, 'O'); m.put(15, 9, 'O');
    m.put(10, 2, 'X');
  });

  // ---------- 三の面: 霧の港 ----------
  // 三の面 一の幕: 霧の港町。河童を覚える。穴の下は海
  const stage7 = build(210, (m) => {
    m.ground(0, 24);
    m.put(2, 9, 'P');
    m.sign(6, 9, 'kappa');
    m.put(12, 9, 'j');
    m.fill(16, 17, 8, 9, 'B'); m.row(16, 17, 7, 'o');
    m.ground(29, 50);
    m.put(33, 9, 'a');
    m.fill(37, 41, 7, 9, '='); m.put(39, 6, 'k');
    m.put(45, 9, 'j');
    m.put(48, 4, 'c');
    m.ground(55, 80);
    m.put(58, 6, 'S');
    m.put(62, 9, 'j');
    m.put(66, 9, 'w');
    m.put(70, 7, 'f');
    m.put(76, 9, 'L');
    m.row(81, 84, 8, '-');
    m.ground(86, 112);
    m.fill(90, 95, 6, 9, '#'); m.put(93, 5, 'k');
    m.put(100, 9, 'j');
    m.put(104, 9, 'a');
    m.row(106, 108, 7, 'o');
    m.put(110, 3, 'c');
    m.ground(117, 140);
    m.put(120, 6, 'R');
    m.put(124, 9, 'j'); m.put(128, 9, 'j');
    m.row(131, 132, 9, '^');
    m.put(136, 7, 'f');
    m.ground(141, 150, 6);
    m.put(146, 5, 'k');
    m.row(151, 153, 7, '-');
    m.ground(156, 182);
    m.put(160, 9, 'L');
    m.put(164, 9, 'w');
    m.put(168, 3, 'c');
    m.put(172, 9, 'j');
    m.put(176, 6, '?');
    m.ground(187, 209);
    m.put(191, 9, 'a');
    m.put(195, 9, 'j');
    m.row(198, 200, 7, 'o');
    m.put(203, 9, 'T');
  });

  // 三の面 二の幕: 停泊の船。高さの違う甲板を跳び移る。上がるときの穴は 3 マス、同じ高さなら 4 マスまで
  const stage8 = build(220, (m) => {
    m.ground(0, 14);
    m.put(2, 9, 'P');
    m.put(9, 9, 'j');
    m.ground(18, 40, 8);
    m.put(22, 7, 'a');
    m.fill(27, 29, 5, 7, '='); m.put(28, 4, 'k');
    m.put(34, 7, 'j');
    m.put(38, 2, 'c');
    m.ground(45, 64, 8);
    m.put(48, 5, 'S');
    m.put(52, 7, 'j');
    m.put(57, 7, 'w');
    m.row(60, 62, 6, '-'); m.put(61, 5, 'k');
    m.ground(68, 85);
    m.put(72, 9, 'L');
    m.put(78, 9, 'a');
    m.put(82, 7, 'f');
    m.ground(89, 112, 8);
    m.put(93, 7, 'j');
    m.row(95, 96, 6, '-');
    m.fill(98, 100, 4, 7, '='); m.put(99, 3, 'k');
    m.put(105, 7, 'w');
    m.put(109, 2, 'c');
    m.ground(117, 138, 8);
    m.put(120, 7, 'a');
    m.put(124, 7, 'j');
    m.row(127, 128, 7, '^');
    m.put(132, 4, '?');
    m.put(135, 7, 'j');
    m.ground(142, 152);
    m.put(145, 9, 'L');
    m.put(148, 6, 'R');
    m.row(153, 156, 8, '-');
    m.ground(158, 180, 7);
    m.put(162, 6, 'k');
    m.put(166, 6, 'j');
    m.put(170, 6, 'w');
    m.row(173, 175, 4, 'o');
    m.put(176, 2, 'c');
    m.ground(185, 219);
    m.put(189, 9, 'a');
    m.put(193, 9, 'j');
    m.put(197, 7, 'f');
    m.put(201, 9, 'j');
    m.row(205, 207, 7, 'o');
    m.put(213, 9, 'T');
  });

  // 三の面 三の幕: 嵐の沖。雨の中、帆桁を渡って大船へ。いちばん敵が多い
  const stage9 = build(190, (m) => {
    m.ground(0, 18);
    m.put(2, 9, 'P');
    m.put(10, 9, 'j');
    m.put(15, 3, 'c');
    m.ground(23, 45);
    m.put(27, 9, 'w');
    m.fill(31, 35, 7, 9, '='); m.put(33, 6, 'k');
    m.put(39, 9, 'j');
    m.row(42, 43, 9, '^');
    m.row(46, 48, 8, '-');
    m.row(50, 52, 6, '-'); m.row(50, 52, 5, 'o');
    m.ground(54, 80);
    m.put(57, 7, 'f');
    m.put(61, 9, 'j'); m.put(64, 9, 'j');
    m.put(68, 6, 'S');
    m.put(72, 9, 'a');
    m.put(76, 9, 'L');
    m.ground(84, 110, 8);
    m.put(89, 7, 'k');
    m.put(93, 7, 'j');
    m.put(97, 2, 'c');
    m.put(101, 7, 'w');
    m.row(104, 105, 7, '^');
    m.put(108, 5, 'f');
    m.ground(115, 135, 8);
    m.put(118, 7, 'a');
    m.put(122, 7, 'j'); m.put(125, 7, 'j');
    m.row(125, 126, 6, '-');
    m.fill(128, 131, 4, 7, '#'); m.put(130, 3, 'k');
    m.put(134, 2, 'c');
    m.ground(140, 159);
    m.put(143, 7, 'f');
    m.put(147, 9, 'w');
    m.put(151, 9, 'j');
    m.put(155, 6, 'R');
    m.row(160, 163, 8, '-');
    m.ground(165, 189);
    m.put(168, 9, 'a');
    m.put(172, 9, 'j');
    m.put(176, 9, 'w');
    m.put(180, 9, 'L');
    m.sign(182, 9, 'boss3');
    m.put(186, 9, 'D');
    m.fill(188, 189, 0, 9, '#');
  });
  // 大船の甲板: 海坊主と戦う一画面の部屋。甲板の両端の先は海で、海坊主はそこから現れる
  const ship = build(21, (m) => {
    m.ground(2, 18);
    m.put(3, 9, 'P');
    m.row(5, 7, 6, '-'); m.row(13, 15, 6, '-');
    m.put(10, 2, 'X');
  });

  window.Kage = window.Kage || {};
  window.Kage.ROWS = ROWS;
  // men = 面、no = 幕。並びの順に続けて進む（面を選ぶ画面は置かない。2026-12-15 ユーザー決定）。
  // music は幕の曲、room はその幕の終わりの石段から上がるボスの部屋。boss はボスの種類、bossName はボスの名前
  const MEN = ['一の面', '二の面', '三の面'];
  const ACTS = [
    { theme: 'town', music: 'stage', no: '一の幕', name: '城下町の夜', ...stage1 },
    { theme: 'bamboo', music: 'stage', no: '二の幕', name: '月下の竹林', ...stage2 },
    {
      theme: 'castle', music: 'stage', no: '三の幕', name: '天守の鴉天狗', ...stage3,
      room: { name: '天守の屋上', theme: 'roof', boss: 'tengu', bossName: '鴉天狗', ...roof },
    },
    { theme: 'mountain', music: 'temple', no: '一の幕', name: '霧の山道', ...stage4 },
    { theme: 'temple', music: 'temple', no: '二の幕', name: '荒れ寺の回廊', ...stage5 },
    {
      theme: 'pagoda', music: 'temple', no: '三の幕', name: '五重塔の大蛇', ...stage6,
      room: { name: '奥の院の古井戸', theme: 'well', boss: 'orochi', bossName: '大蛇', ...well },
    },
    { theme: 'port', music: 'port', no: '一の幕', name: '霧の港町', ...stage7 },
    { theme: 'harbor', music: 'port', no: '二の幕', name: '停泊の船', ...stage8 },
    {
      theme: 'storm', music: 'port', no: '三の幕', name: '嵐の沖の海坊主', ...stage9,
      room: { name: '大船の甲板', theme: 'ship', boss: 'umibouzu', bossName: '海坊主', ...ship },
    },
  ];
  window.Kage.MEN = MEN;
  window.Kage.STAGES = ACTS.map((a, i) => {
    const men = MEN[Math.floor(i / 3)];
    const act = { ...a, men, label: men + ' ' + a.no };
    if (a.room) act.room = { ...a.room, men, no: a.no, label: act.label, music: 'boss' };
    return act;
  });
  // タイトルで選べる面: ボスを一度倒した面だけを、その面の一の幕から始められる。beaten は倒したボスの数
  window.Kage.selectableMen = (beaten) => {
    const n = Number.isInteger(beaten) ? Math.max(0, Math.min(beaten, MEN.length)) : 0;
    return MEN.slice(0, n).map((men) => ({ men, stage: window.Kage.STAGES.findIndex((s) => s.men === men) }));
  };
  // 操作の説明はキーボードとタッチで出し分ける
  window.Kage.HINTS = {
    move: { kb: '←→ で走る・Z で跳ぶ。長く押すほど高く跳ぶ', touch: '◀▶ で走る・「跳」で跳ぶ。長く押すほど高く跳ぶ' },
    fight: { kb: 'X で斬る。足軽は踏みつけても倒せる。箱は下から突くか斬ると開く', touch: '「斬」で斬る。足軽は踏みつけても倒せる。箱は下から突くか斬ると開く' },
    onibi: { kb: '鬼火は踏むと火傷する。X で斬るか、C で手裏剣を投げる', touch: '鬼火は踏むと火傷する。「斬」か「投」で倒す' },
    wall: { kb: '壁に向かって押しながら Z で壁を蹴る。また壁に飛びつけば、さらに上へ', touch: '壁に向かって押しながら「跳」で壁を蹴る。また壁に飛びつけば、さらに上へ' },
    drop: { kb: '↓ を押しながら Z で、足場から下へ降りる', touch: '▼ を押しながら「跳」で、足場から下へ降りる' },
    boss: { kb: '階段の先は天守の屋上。主が降りてきた隙を斬れ', touch: '階段の先は天守の屋上。主が降りてきた隙を斬れ' },
    kamaitachi: { kb: '鎌鼬は身を縮めてから一気に突っ込んでくる。跳んでかわし、止まった所を斬るか踏む', touch: '鎌鼬は身を縮めてから一気に突っ込んでくる。跳んでかわし、止まった所を斬るか踏む' },
    kappa: { kb: '河童は跳ねて寄ってくる。着地した隙に斬るか、上から踏む。穴の下は海', touch: '河童は跳ねて寄ってくる。着地した隙に斬るか、上から踏む。穴の下は海' },
    boss2: { kb: '石段の先は奥の院。古井戸の揺れは大蛇が首を出す合図。噛みついた後の隙を斬れ', touch: '石段の先は奥の院。古井戸の揺れは大蛇が首を出す合図。噛みついた後の隙を斬れ' },
    boss3: { kb: '渡り板の先は大船の甲板。波は跳んでかわし、海坊主が身を乗り出した隙に頭を斬れ', touch: '渡り板の先は大船の甲板。波は跳んでかわし、海坊主が身を乗り出した隙に頭を斬れ' },
  };
})();
