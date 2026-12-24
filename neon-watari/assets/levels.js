// ネオンワタリ: 4 つのステージの地形・敵・拾い物の並びと、物語の会話。
// 地形は左から順に区画を並べる course() で作る。地面の上面は 230（rules.js の VIEW.ground）。
// 穴は 72 点まで、足場の段は 70 点までにしている（いちばん跳べないキャラでも届く。tests/levels.test.mjs）
(function () {
  'use strict';

  const GROUND = 230;
  const BOTTOM = 270;

  // parts の書き方:
  //   ['g', 長さ]                 地面
  //   ['gap', 幅]                 穴（落ちると体力が 1 減り、手前の地面に戻る）
  //   ['step', 長さ, 高さ]        地面から一段上がった台（横からは通れない）
  //   ['p', 先, 高さ, 幅]         下から抜けられる足場（今の位置から「先」点右、地面から「高さ」点上）
  //   ['e', 種類, 先, 高さ]       敵（高さは地面から。省くと地面）
  //   ['i', 種類, 先, 高さ]       拾い物
  //   ['cp', 先]                  中間の灯り（倒れたらここからやり直す）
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

  // 音符を横に並べる
  const notes = (from, n, h, gap) => Array.from({ length: n }, (_, i) => ['i', 'note', from + i * (gap || 22), h || 18]);

  const STAGES = [
    {
      id: 'street',
      name: '夕暮れの商店街',
      theme: 'dusk',
      bgm: 0,
      ...course([
        ['sign', 60, '◀ ▶ で歩く・跳 で跳ぶ'],
        ['g', 420],
        ...notes(-260, 4),
        ['e', 'noise', -60],
        ['sign', -20, '攻 を続けて押すと 3 段の連続攻撃'],
        ['g', 300],
        ['p', -230, 60, 110],
        ...notes(-215, 4, 82),
        ['e', 'noise', -70],
        ['gap', 56],
        ['g', 360],
        ['e', 'noise', -260],
        ['e', 'noise', -120],
        ['cp', -40],
        ['step', 140, 40],
        ['i', 'heart', -70, 60],
        ['g', 240],
        ['sign', -200, '技 はゲージを使う大技。駆 で素早く前へ抜ける'],
        ['e', 'noise', -90],
        ['e', 'noise', -40],
        ['gap', 64],
        ['g', 200],
        ['p', 40, 64, 90],
        ['p', 170, 64, 90],
        ['gap', 70],
        ['g', 420],
        ...notes(-400, 5),
        ['e', 'noise', -300],
        ['e', 'noise', -220],
        ['e', 'noise', -140],
        ['g', 200],
      ]),
    },
    {
      id: 'neon',
      name: 'ネオン街',
      theme: 'neon',
      bgm: 1,
      ...course([
        ['g', 380],
        ...notes(-300, 4),
        ['e', 'drone', -120, 70],
        ['sign', -330, '浮かぶドローンは、跳んで打ち落とす'],
        ['g', 260],
        ['e', 'speaker', -80],
        ['sign', -220, 'スピーカーの音の輪は、3 段目の攻撃で打ち消せる'],
        ['gap', 60],
        ['step', 160, 50],
        ['e', 'noise', -60, 50],
        ['g', 300],
        ['p', 60, 66, 100],
        ['e', 'drone', -150, 100],
        ['e', 'noise', -60],
        ['cp', -260],
        ['gap', 66],
        ['g', 220],
        ['e', 'speaker', -60],
        ['i', 'heart', -150, 20],
        ['g', 320],
        ['p', -280, 62, 90],
        ['p', -150, 62, 90],
        ...notes(-265, 3, 84),
        ['e', 'drone', -200, 120],
        ['e', 'noise', -60],
        ['gap', 70],
        ['step', 120, 36],
        ['g', 380],
        ['e', 'noise', -300],
        ['e', 'drone', -200, 80],
        ['e', 'speaker', -90],
        ['g', 200],
      ]),
    },
    {
      id: 'rain',
      name: '雨の高架',
      theme: 'rain',
      bgm: 2,
      ...course([
        ['g', 320],
        ['e', 'noise', -100],
        ['sign', -260, '穴に落ちると体力が 1 減る。足場を渡って進もう'],
        ['gap', 60],
        ['g', 140],
        ['gap', 70],
        ['g', 260],
        ['p', -220, 60, 80],
        ['p', -100, 60, 80],
        ['e', 'drone', -160, 110],
        ['e', 'speaker', -40],
        ['cp', -200],
        ['gap', 66],
        ['g', 200],
        ['e', 'noise', -120],
        ['e', 'noise', -60],
        ['step', 150, 44],
        ['i', 'heart', -75, 64],
        ['gap', 60],
        ['step', 150, 44],
        ['e', 'noise', -70, 44],
        ['g', 300],
        ['p', 40, 60, 90],
        ['p', 160, 60, 90],
        ...notes(55, 3, 82),
        ...notes(175, 3, 82),
        ['e', 'drone', -150, 90],
        ['e', 'drone', -60, 130],
        ['cp', -260],
        ['gap', 72],
        ['g', 260],
        ['e', 'speaker', -40],
        ['e', 'noise', -160],
        ['gap', 64],
        ['g', 420],
        ['e', 'noise', -330],
        ['e', 'noise', -260],
        ['e', 'drone', -190, 100],
        ['e', 'noise', -120],
        ['g', 200],
      ]),
    },
    {
      id: 'roof',
      name: '屋上のステージ',
      theme: 'roof',
      bgm: 3,
      boss: { x: 1180, arena: [960, 1440] },
      ...course([
        ['g', 300],
        ['e', 'noise', -120],
        ['e', 'drone', -60, 90],
        ['i', 'heart', -200, 20],
        ['g', 260],
        ['p', -200, 60, 100],
        ...notes(-185, 4, 82),
        ['e', 'speaker', -60],
        ['cp', -20],
        ['gap', 60],
        ['g', 340],
        ['e', 'noise', -260],
        ['e', 'noise', -180],
        ['i', 'heart', -60, 20],
        ['g', 480],
        ['p', -420, 70, 90],
        ['p', -150, 70, 90],
      ]),
    },
  ];

  // 物語の会話。self は選んだキャラ、mate1〜3 はほかの 3 人（選んだキャラによって入れ替わる）。
  // face は表情の番号（rules.js の FACE: 0 通常・1 笑顔・2 驚き・3 決意・4 困り）
  const STORY = {
    0: [
      { who: 'self', face: 2, text: '街の音が、どんどん消えていく……。BGM も、車の音も聞こえない' },
      { who: 'mate1', face: 3, text: '（電話）ノイズが音を食べてるみたい。屋上のステージで集合しよう！' },
      { who: 'self', face: 3, text: '今夜のライブ、絶対に止めさせない。走ろう' },
    ],
    1: [
      { who: 'mate1', face: 1, text: '来てくれた！　看板のネオンまでノイズに飲まれてる' },
      { who: 'self', face: 3, text: 'スピーカーが音をゆがめてる。止めながら進もう' },
    ],
    2: [
      { who: 'mate2', face: 4, text: '雨で足もとが悪いね。高架の先がステージへの近道だよ' },
      { who: 'self', face: 1, text: '大丈夫。ここまで来たら、あと少し' },
    ],
    3: [
      { who: 'mate3', face: 2, text: 'ステージのアンプが、大きなノイズの塊になってる……！' },
      { who: 'self', face: 3, text: 'あれを鎮めれば、街の音が戻るはず。いくよ！' },
    ],
    boss: [
      { who: 'self', face: 1, text: '音が……戻ってきた！' },
    ],
  };

  // ボスの部屋（最後のステージ）
  const BOSS = { name: 'ハウリング', hp: 70 };

  const API = { STAGES, STORY, BOSS, GROUND, course };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else Object.assign((window.Neon = window.Neon || {}), API);
})();
