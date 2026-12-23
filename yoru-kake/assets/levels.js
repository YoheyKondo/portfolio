// ヨルカケ: ステージの地形と配置。1 文字 = 18px のマス。18 行（画面の高さ）× 横の長さ。地面の上面は 15 行目。
// 文字列を手で並べると桁がずれて直しにくいので、組み立て関数で描く（影走りと同じ作り）。
//
// 地形: # 地面  = れんが（固い）  - 足場（下から通れる）  ^ とげ（触れると痛い）
// 配置: P 開始位置  L 月の灯（中間地点）  G 月の門（ゴール）  D 塔の扉（影の分身の部屋へ）  X 影の分身  H 立て札（ヒント）
//       p ぷにゅ  b ヨルバ  g ともしび  k ぬいぐるみ兵  h ハート  s 星のかけら
//
// 跳べる高さは約 3.8 マス（段差は 3 マスまで）、助走した幅跳びは約 4 マス（穴は 3 マスまで。テストで確かめる）
(function (root) {
  'use strict';
  const ROWS = 18;
  const GROUND = 15;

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
      ground(x0, x1, top = GROUND, ch = '#') { m.fill(x0, x1, top, ROWS - 1, ch); },
      row(x0, x1, y, ch) { m.fill(x0, x1, y, y, ch); },
      sign(x, hint, y = GROUND - 1) { put(x, y, 'H'); signs.push({ x, y, hint }); },
    };
    draw(m);
    return { width, rows: grid.map((r) => r.join('')), signs };
  }

  // 一: よるの街の屋根。歩く・跳ぶ・攻撃・技・交代を順に覚える
  const town = build(146, (m) => {
    m.ground(0, 30);
    m.put(2, GROUND - 1, 'P');
    m.sign(4, 'move');
    m.row(7, 10, 12, 's');
    m.sign(12, 'attack');
    m.put(15, GROUND - 1, 'p');
    m.row(18, 21, 12, '-'); m.row(18, 21, 11, 's');
    m.put(26, GROUND - 1, 'p');
    m.ground(34, 62);
    m.sign(36, 'skill');
    m.put(41, 8, 'b');
    m.fill(45, 47, 13, 14, '='); m.fill(48, 50, 11, 14, '=');
    m.put(49, 10, 'p'); m.row(45, 47, 12, 's');
    m.put(54, 11, 'h');
    m.put(57, GROUND - 1, 'p');
    m.put(60, GROUND - 1, 'L');
    m.ground(66, 104);
    m.sign(68, 'swap');
    m.put(73, 7, 'b'); m.put(80, 6, 'b');
    m.put(76, GROUND - 1, 'p'); m.put(85, GROUND - 1, 'p');
    m.row(88, 91, 12, '-'); m.row(93, 96, 9, '-'); m.row(93, 96, 8, 's');
    m.put(99, GROUND - 1, 'p');
    m.ground(108, 145);
    m.sign(110, 'special');
    m.put(113, GROUND - 1, 'p'); m.put(117, GROUND - 1, 'p');
    m.put(121, 7, 'b');
    m.put(124, 12, 'h');
    m.row(127, 131, 12, 's');
    m.put(140, GROUND - 1, 'G');
  });

  // 二: ほしの森。ともしびの光の玉をかわし、足場を渡って上へ
  const forest = build(166, (m) => {
    m.ground(0, 24);
    m.put(2, GROUND - 1, 'P');
    m.sign(5, 'ghost');
    m.put(12, 10, 'g');
    m.row(15, 18, 12, '-'); m.row(15, 18, 11, 's');
    m.put(21, GROUND - 1, 'p');
    m.ground(28, 54);
    m.fill(31, 33, 12, 14, '#');
    m.row(36, 39, 10, '-'); m.row(42, 45, 8, '-'); m.row(42, 45, 7, 's');
    m.put(40, 6, 'b');
    m.put(48, 9, 'g');
    m.put(51, GROUND - 1, 'p');
    m.ground(57, 92);
    m.put(59, GROUND - 1, 'L');
    m.put(65, GROUND - 1, 'p'); m.put(69, 7, 'b');
    m.fill(73, 75, 13, 14, '#'); m.fill(76, 78, 11, 14, '#'); m.fill(79, 81, 13, 14, '#');
    m.row(76, 78, 10, 's');
    m.put(85, 9, 'g');
    m.put(88, 11, 'h');
    m.row(93, 96, 12, '-');
    m.ground(99, 128);
    m.put(103, GROUND - 1, 'p'); m.put(107, 8, 'b'); m.put(111, 9, 'g');
    m.row(114, 117, 11, '-'); m.row(114, 117, 10, 's');
    m.put(120, GROUND - 1, 'p'); m.put(124, GROUND - 1, 'p');
    m.ground(132, 165);
    m.put(134, GROUND - 1, 'L');
    m.put(139, 9, 'g'); m.put(143, 6, 'b'); m.put(146, GROUND - 1, 'p');
    m.put(151, 12, 'h');
    m.row(153, 157, 12, 's');
    m.put(160, GROUND - 1, 'G');
  });

  // 三: つきの塔。ぬいぐるみ兵の突進ととげ。いちばん奥の扉の先に影の分身が待つ
  const tower = build(170, (m) => {
    m.ground(0, 26, GROUND, '=');
    m.put(2, GROUND - 1, 'P');
    m.sign(5, 'plush');
    m.put(13, GROUND - 1, 'k');
    m.row(17, 19, 14, '^');
    m.row(16, 20, 11, '-'); m.row(16, 20, 10, 's');
    m.put(24, 8, 'b');
    m.ground(30, 60, GROUND, '=');
    m.fill(34, 36, 12, 14, '='); m.put(35, 11, 'g');
    m.put(41, GROUND - 1, 'k');
    m.row(45, 47, 14, '^'); m.row(44, 48, 11, '-');
    m.put(52, GROUND - 1, 'p'); m.put(55, 8, 'b');
    m.put(58, GROUND - 1, 'L');
    m.ground(64, 98, GROUND, '=');
    m.put(70, GROUND - 1, 'k'); m.put(74, 9, 'g');
    m.fill(78, 80, 12, 14, '='); m.fill(81, 83, 9, 14, '='); m.row(81, 83, 8, 's');
    m.row(84, 86, 14, '^');
    m.put(90, GROUND - 1, 'k'); m.put(93, 7, 'b');
    m.put(96, 12, 'h');
    m.ground(102, 132, GROUND, '=');
    m.put(106, GROUND - 1, 'p'); m.put(109, GROUND - 1, 'k'); m.put(113, 9, 'g');
    m.row(117, 119, 14, '^'); m.row(116, 120, 11, '-'); m.row(116, 120, 10, 's');
    m.put(125, GROUND - 1, 'k'); m.put(128, 7, 'b');
    m.ground(136, 169, GROUND, '=');
    m.put(138, GROUND - 1, 'L');
    m.put(144, GROUND - 1, 'k'); m.put(148, 9, 'g'); m.put(152, GROUND - 1, 'k');
    m.put(157, 12, 'h');
    m.sign(160, 'boss');
    m.put(165, GROUND - 1, 'D');
    m.fill(168, 169, 0, 14, '=');
  });


  // 2026-12-23 ユーザー決定「ステージ数も３ボス(合計９ステージ）まで増やして」: 3 つの舞台を 3 章にし、各章 3 ステージ。
  // 足した 6 ステージは、手で並べた区画（一続きの地面）を順につなげて作る。区画の間の穴は 2〜3 マス、段は 2 マスずつ
  // ground は地面の文字、foes はその舞台に出る敵（空を飛ぶ b・g と、地面の p・k）
  const BLOCKS = {
    // 地面の敵 2 体と、上の足場の星のかけら
    walk: (m, x, f) => { m.put(x + 5, GROUND - 1, f.walker); m.row(x + 9, x + 12, 12, '-'); m.row(x + 9, x + 12, 11, 's'); m.put(x + 15, GROUND - 1, f.walker2); },
    // 2 段の段差と、上の敵
    steps: (m, x, f) => { m.fill(x + 4, x + 6, 13, 14, f.g); m.fill(x + 7, x + 10, 11, 14, f.g); m.put(x + 8, 10, 'p'); m.row(x + 4, x + 6, 12, 's'); m.put(x + 14, 8, f.flyer); },
    // 空を飛ぶ敵が 2 体
    sky: (m, x, f) => { m.put(x + 4, 7, f.flyer); m.put(x + 11, 9, f.flyer2); m.put(x + 8, GROUND - 1, f.walker); m.row(x + 13, x + 15, 12, 's'); },
    // とげの上の足場（とげはその舞台にあるときだけ）
    spikes: (m, x, f) => {
      if (f.spikes) { m.row(x + 6, x + 8, 14, '^'); m.row(x + 5, x + 9, 11, '-'); m.row(x + 5, x + 9, 10, 's'); } else { m.row(x + 5, x + 9, 12, '-'); m.row(x + 5, x + 9, 11, 's'); }
      m.put(x + 13, GROUND - 1, f.walker2); m.put(x + 3, 8, f.flyer);
    },
    // ハートと星のかけらの休み場
    rest: (m, x, f) => { m.put(x + 6, 12, 'h'); m.row(x + 9, x + 13, 12, 's'); m.put(x + 15, GROUND - 1, f.walker); },
  };
  const FOES = {
    town: { g: '#', walker: 'p', walker2: 'p', flyer: 'b', flyer2: 'b', spikes: false },
    forest: { g: '#', walker: 'p', walker2: 'p', flyer: 'g', flyer2: 'b', spikes: false },
    tower: { g: '=', walker: 'k', walker2: 'p', flyer: 'b', flyer2: 'g', spikes: true },
  };
  // plan は区画の名前の並び。lamp 番目の区画の頭に月の灯を置く。end は 'G'（門）か 'D'（扉の先にボスの部屋）
  function course(theme, plan, lamp, end) {
    const f = FOES[theme];
    const LEN = 20;
    const GAP = [2, 3];
    const width = 6 + plan.length * (LEN + 3) + 14;
    return build(width, (m) => {
      let x = 0;
      m.ground(0, 5, GROUND, f.g);
      m.put(2, GROUND - 1, 'P');
      x = 6;
      plan.forEach((name, i) => {
        m.ground(x, x + LEN - 1, GROUND, f.g);
        BLOCKS[name](m, x, f);
        if (i === lamp) m.put(x + 1, GROUND - 1, 'L');
        x += LEN;
        const gap = GAP[i % 2];
        x += gap;
      });
      m.ground(x, width - 1, GROUND, f.g);
      if (end === 'D') { m.sign(x + 3, 'boss'); m.put(width - 4, GROUND - 1, 'D'); m.fill(width - 1, width - 1, 0, 14, f.g); } else m.put(width - 5, GROUND - 1, 'G');
    });
  }
  // 章の終わりの、ボスと戦う一画面の部屋（壁と 2 つの足場）
  function arena(g) {
    return build(15, (m) => {
      m.ground(0, 14, GROUND, g);
      m.fill(0, 0, 0, 14, g); m.fill(14, 14, 0, 14, g);
      m.put(2, GROUND - 1, 'P');
      m.row(3, 5, 11, '-'); m.row(9, 11, 11, '-');
      m.put(11, GROUND - 1, 'X');
    });
  }

  // 塔のてっぺん: 影の分身と戦う一画面の部屋
  const roof = build(15, (m) => {
    m.ground(0, 14, GROUND, '=');
    m.fill(0, 0, 0, 14, '='); m.fill(14, 14, 0, 14, '=');
    m.put(2, GROUND - 1, 'P');
    m.row(3, 5, 11, '-'); m.row(9, 11, 11, '-');
    m.put(11, GROUND - 1, 'X');
  });

  // chapter は章の番号（1〜3）。room は章の終わりのボスの部屋で、boss はボスの顔ぶれ（id のキャラの影。mate なら相棒の影）と体力。
  // final の部屋のボスを倒すとエンディング。story は章の始めと、ボスを倒したあとの会話（STORY のキー）
  const STAGES = [
    { theme: 'town', music: 'town', chapter: 1, no: '1-1', name: 'よるの街', story: 'ch1', ...town },
    { theme: 'town', music: 'town', chapter: 1, no: '1-2', name: 'よるの街・裏通り', ...course('town', ['walk', 'sky', 'steps', 'rest', 'walk', 'sky'], 3, 'G') },
    { theme: 'town', music: 'town', chapter: 1, no: '1-3', name: 'よるの街・時計台', ...course('town', ['steps', 'sky', 'walk', 'rest', 'steps', 'sky', 'walk'], 3, 'D'),
      room: { theme: 'town', music: 'boss', name: '時計台の上', boss: { id: 'kirara', hp: 30 }, after: 'ch1end', ...arena('#') } },
    { theme: 'forest', music: 'forest', chapter: 2, no: '2-1', name: 'ほしの森', story: 'ch2', ...forest },
    { theme: 'forest', music: 'forest', chapter: 2, no: '2-2', name: 'ほしの森・泉', ...course('forest', ['sky', 'walk', 'spikes', 'rest', 'sky', 'steps', 'walk'], 3, 'G') },
    { theme: 'forest', music: 'forest', chapter: 2, no: '2-3', name: 'ほしの森・大樹', ...course('forest', ['steps', 'sky', 'walk', 'sky', 'rest', 'steps', 'sky', 'walk'], 4, 'D'),
      room: { theme: 'forest', music: 'boss', name: '大樹の根もと', boss: { id: 'shizuku', hp: 38 }, after: 'ch2end', ...arena('#') } },
    { theme: 'tower', music: 'tower', chapter: 3, no: '3-1', name: 'つきの塔・入口', story: 'ch3', ...course('tower', ['walk', 'spikes', 'sky', 'rest', 'steps', 'spikes', 'walk'], 3, 'G') },
    { theme: 'tower', music: 'tower', chapter: 3, no: '3-2', name: 'つきの塔・回廊', ...course('tower', ['spikes', 'sky', 'steps', 'walk', 'rest', 'spikes', 'sky', 'steps'], 4, 'G') },
    { theme: 'tower', music: 'tower', chapter: 3, no: '3-3', name: 'つきの塔', ...tower, room: { theme: 'roof', music: 'boss', name: '塔のてっぺん', boss: { mate: true, hp: 44 }, final: true, ...roof } },
  ];
  // 章の名前（タイトルの「つづきから」などに使う）
  const CHAPTERS = ['', '第一章 よるの街', '第二章 ほしの森', '第三章 つきの塔'];
  // 物語の会話（2026-12-23 ユーザー決定「ストーリー・RPG系としたい」）。lead は先に出ているキャラ、mate は相棒が話す。
  // チームはだれでも組めるので、話す子の名前に頼らない言い回しにしている。{boss} はボスの名前に置き換える
  const STORY = {
    ch1: [
      { who: 'lead', text: '街の灯りが、ひとつずつ消えていく……' },
      { who: 'mate', text: '影が夜を食べてるみたい。月の灯をともし直しに行こう' },
      { who: 'lead', text: 'うん。時計台の上から、いやな気配がする' },
    ],
    ch1end: [
      { who: 'mate', text: '今の影、キララの姿をしてた' },
      { who: 'lead', text: '影が、夜を守る子たちの姿を写し取ってるのかも' },
      { who: 'mate', text: '森の方からも同じ気配がする。行ってみよう' },
    ],
    ch2: [
      { who: 'mate', text: '星の森の星が、どんどん暗くなってる' },
      { who: 'lead', text: '奥の大樹まで急ごう。泉の水も濁りはじめてる' },
    ],
    ch2end: [
      { who: 'lead', text: '今度はシズクの影……。影を生んでいるのは、月の塔だ' },
      { who: 'mate', text: '塔のてっぺんまで、一気に駆け上がろう' },
    ],
    ch3: [
      { who: 'lead', text: 'ここが月の塔。夜を食べる影の元がいる' },
      { who: 'mate', text: 'こわくないよ。最後まで一緒だから' },
    ],
  };

  // 立て札のヒント（スマホの縦持ちで遊ぶ前提。ボタンの名前で書く）
  const HINTS = {
    move: '◀ ▶ で歩く。「跳」で跳ぶ。長く押すほど高く跳ぶ',
    attack: '「攻」を続けて押すと 4 段の連続攻撃。最後の一撃は強い',
    skill: '「技」はキャラごとの技。ツバキは鎖でなぎ払い、ユキはハートを飛ばす',
    swap: '「替」で相棒と交代。片方が倒れても、もう片方で続けられる',
    special: '上のゲージが満ちたら「必」。敵に当てるとゲージがたまる',
    ghost: 'ともしびは光の玉を撃つ。跳んでかわすか、「技」で遠くから',
    plush: 'ぬいぐるみ兵は近づくと突進する。「駆」で抜けるか、跳んでかわす',
    boss: 'この扉の先に影の分身が待っている',
  };

  const api = { ROWS, GROUND, STAGES, CHAPTERS, STORY, HINTS, build, course };
  root.Yoru = root.Yoru || {};
  root.Yoru.Levels = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
