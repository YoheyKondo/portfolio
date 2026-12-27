// カガリタビ: 4 つのステージ（暫定のマップ）の地形・敵・拾い物の並びと、物語の会話。
// 地形は左から順に区画を並べる course() で作る。地面の上面は 230（rules.js の VIEW.ground）。
// 穴は 70 点まで、台の段は 64 点まで、足場は地面から 70 点までにしている（跳んで届く。tests/levels.test.mjs）
(function () {
  'use strict';

  const GROUND = 230;
  const BOTTOM = 270;

  // parts の書き方:
  //   ['g', 長さ]                 地面
  //   ['gap', 幅]                 穴（落ちると体力が減り、手前の地面に戻る）
  //   ['step', 長さ, 高さ]        地面から一段上がった台（横からは通れない）
  //   ['p', 先, 高さ, 幅]         下から抜けられる足場（今の位置から「先」点右、地面から「高さ」点上）
  //   ['e', 種類, 先, 高さ]       敵（高さは地面から。省くと地面）
  //   ['i', 種類, 先, 高さ]       拾い物
  //   ['cp', 先]                  篝火（ともすと、倒れたときにここからやり直す）
  //   ['sign', 先, 文]            立て札のヒント
  function course(parts) {
    const solids = [];
    const enemies = [];
    const items = [];
    const checkpoints = [];
    const signs = [];
    const gaps = [];
    let x = 0;
    for (const p of parts) {
      const [kind] = p;
      if (kind === 'g') {
        solids.push({ x, y: GROUND, w: p[1], h: BOTTOM - GROUND, kind: 'ground' });
        x += p[1];
      } else if (kind === 'gap') {
        gaps.push({ x, w: p[1] });
        x += p[1];
      } else if (kind === 'step') {
        solids.push({ x, y: GROUND - p[2], w: p[1], h: BOTTOM - GROUND + p[2], kind: 'step' });
        x += p[1];
      } else if (kind === 'p') {
        solids.push({ x: x + p[1], y: GROUND - p[2], w: p[3], h: 10, oneway: true, kind: 'plat' });
      } else if (kind === 'e') {
        enemies.push({ type: p[1], x: x + p[2], y: GROUND - (p[3] || 0) });
      } else if (kind === 'i') {
        items.push({ type: p[1], x: x + p[2], y: GROUND - (p[3] || 0) });
      } else if (kind === 'cp') {
        checkpoints.push(x + p[1]);
      } else if (kind === 'sign') {
        signs.push({ x: x + p[1], text: p[2] });
      }
    }
    return { solids, enemies, items, checkpoints, signs, gaps, length: x };
  }

  // 紫晶（拾うかけら）を横に並べる
  const gems = (from, n, h, gap) => Array.from({ length: n }, (_, i) => ['i', 'gem', from + i * (gap || 24), h || 20]);

  const STAGES = [
    {
      id: 'field',
      name: '灯の消えた野原',
      theme: 'field',
      bgm: 0,
      ...course([
        ['sign', 70, '左右で歩く（大きく倒す・押し続けると走る）・跳 で跳ぶ'],
        ['g', 440],
        ...gems(-280, 4),
        ['e', 'kiri', -70],
        ['sign', -30, '攻 を続けて押すと ジャブ → 連撃 → 前蹴り'],
        ['g', 320],
        ['p', -240, 60, 110],
        ...gems(-225, 4, 84),
        ['e', 'kiri', -80],
        ['gap', 56],
        ['g', 340],
        ['e', 'kiri', -240],
        ['sign', -175, '下 でしゃがむと正面の攻撃を防ぐ。下＋攻 でしゃがみ攻撃'],
        ['e', 'kiri', -110],
        ['cp', -30],
        ['step', 150, 40],
        ['i', 'heart', -75, 62],
        ['g', 260],
        ['sign', -210, '敵を倒すと経験値。レベルが上がると技を覚える'],
        ['e', 'hibana', -120, 76],
        ['e', 'kiri', -50],
        ['gap', 62],
        ['g', 220],
        ['p', 40, 64, 90],
        ['p', 170, 64, 90],
        ...gems(60, 3, 88),
        ['gap', 66],
        ['g', 460],
        ['e', 'kiri', -380],
        ['e', 'hibana', -280, 90],
        ['e', 'kiri', -170],
        ['i', 'crystal', -80],
        ['sign', -110, '大きな紫晶を拾うと、魔力が満ちる'],
        ['g', 220],
      ]),
    },
    {
      id: 'forest',
      name: '霧の森',
      theme: 'forest',
      bgm: 1,
      ...course([
        ['g', 400],
        ['sign', 60, 'レベル 2 から、左右を離して 駆 で「かわして反撃」'],
        ...gems(-300, 4),
        ['e', 'kiri', -150],
        ['e', 'hibana', -60, 70],
        ['g', 260],
        ['e', 'ishi', -70],
        ['sign', -230, '石の番人の霧の玉は、前蹴りで打ち消せる'],
        ['sign', -150, '下 → 前 と入れて 攻 で「灯し突き」（敵を高く浮かせる）'],
        ['gap', 60],
        ['step', 170, 48],
        ['e', 'kiri', -70, 48],
        ['g', 300],
        ['p', 60, 64, 100],
        ...gems(75, 3, 86),
        ['e', 'hibana', -150, 100],
        ['e', 'kiri', -60],
        ['cp', -250],
        ['gap', 64],
        ['g', 240],
        ['e', 'ishi', -60],
        ['i', 'heart', -160, 22],
        ['g', 340],
        ['p', -300, 62, 90],
        ['p', -170, 62, 90],
        ...gems(-285, 3, 84),
        ['e', 'hibana', -210, 120],
        ['e', 'kiri', -60],
        ['gap', 68],
        ['step', 130, 36],
        ['g', 420],
        ['e', 'kiri', -330],
        ['e', 'hibana', -230, 80],
        ['e', 'ishi', -120],
        ['i', 'crystal', -40],
        ['g', 220],
      ]),
    },
    {
      id: 'quarry',
      name: '古い石切り場',
      theme: 'quarry',
      bgm: 2,
      ...course([
        ['g', 330],
        ['e', 'kiri', -100],
        ['sign', -270, '穴に落ちると体力が 2 減る。足場を渡って進もう'],
        ['gap', 60],
        ['g', 150],
        ['gap', 68],
        ['g', 280],
        ['p', -230, 60, 80],
        ['p', -110, 60, 80],
        ...gems(-215, 3, 82, 40),
        ['e', 'ishi', -40],
        ['step', 120, 44],
        ['e', 'hibana', -60, 110],
        ['g', 300],
        ['cp', -260],
        ['e', 'kiri', -180],
        ['e', 'kiri', -90],
        ['i', 'heart', -40, 20],
        ['gap', 70],
        ['g', 120],
        ['gap', 64],
        ['g', 360],
        ['e', 'ishi', -280],
        ['e', 'hibana', -170, 90],
        ['e', 'ishi', -60],
        ...gems(-240, 5),
        ['step', 110, 60],
        ['step', 110, 30],
        ['g', 380],
        ['e', 'kiri', -300],
        ['e', 'kiri', -220],
        ['e', 'hibana', -140, 70],
        ['i', 'crystal', -50],
        ['g', 220],
      ]),
    },
    {
      id: 'tower',
      name: '篝の塔',
      theme: 'tower',
      bgm: 3,
      boss: { arena: [1400, 1880], x: 1760 },
      ...course([
        ['g', 360],
        ['e', 'kiri', -160],
        ['e', 'hibana', -80, 80],
        ['sign', -300, '塔のいちばん上に、霧の主がいる'],
        ['gap', 62],
        ['step', 160, 40],
        ['e', 'ishi', -60, 40],
        ['g', 300],
        ['p', 70, 64, 100],
        ...gems(85, 3, 86),
        ['e', 'hibana', -160, 110],
        ['e', 'kiri', -70],
        ['cp', -260],
        ['gap', 66],
        ['g', 300],
        ['e', 'ishi', -200],
        ['e', 'kiri', -100],
        ['i', 'heart', -40, 20],
        ['g', 140],
        ['cp', -40],
        ['i', 'heart', -100, 20],
        ['sign', -70, 'この先は霧の主の部屋。準備はいい？'],
        ['g', 500],
      ]),
    },
  ];

  // 霧の主（ボス）
  const BOSS = { name: 'クロギリ', hp: 70 };

  // 物語の会話。who は self（主人公）か hino（篝の精ヒノコ）。face は表情（0 ふつう・1 笑顔・2 驚き・3 決意）
  const STORY = {
    0: [
      { who: 'hino', text: 'モミジ、来てくれたんだね。霧が出てから、野原の篝火がみんな消えちゃった' },
      { who: 'self', text: '任せて。灯りを 1 つずつともしながら、霧の出どころまで行こう' },
      { who: 'hino', text: '道に落ちてる紫晶を集めると、休むときに力を分けてあげられるよ' },
    ],
    1: [
      { who: 'hino', text: '森の奥は霧が濃い。石の番人が霧の玉を飛ばしてくるから気をつけて' },
      { who: 'self', text: '身をかわして、すぐ打ち返す。もう体が覚えてる' },
    ],
    2: [
      { who: 'self', text: '霧が谷から上がってきてる。この石切り場を抜ければ、塔が見えるはず' },
      { who: 'hino', text: '足場がもろいよ。落ちないようにね' },
    ],
    3: [
      { who: 'hino', text: '篝の塔……ここの火が消えたせいで、霧があふれたんだ' },
      { who: 'self', text: 'てっぺんの火を取り戻そう。ヒノコ、最後まで一緒に' },
    ],
    boss: [
      { who: 'hino', text: 'やった！霧が晴れていく……塔の火が、またともったよ' },
      { who: 'self', text: '野原にも森にも、灯りが戻ったね。ありがとう、ヒノコ' },
    ],
  };

  const API = { STAGES, BOSS, STORY, course };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else Object.assign((window.Kagari = window.Kagari || {}), API);
})();
