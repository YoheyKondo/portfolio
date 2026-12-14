// 星屑飛行のドット絵。1 文字が 1 ドットで、'.' は透明。色は PALETTE の文字で指す。
// 画像ファイルにしないのは、外部の素材を使わず、色の調整をこのファイルだけで済ませるため。
// 岩とボスは大きく、手で描くと形の調整がしにくいので、関数で点を打って作る。
(function () {
  'use strict';

  var PALETTE = {
    w: '#ffffff',
    c: '#5ef2ff', // 自機（シアン）
    b: '#2a6df4',
    n: '#123a8c',
    r: '#ff4d5e', // 敵（赤）
    o: '#ff9b3d',
    y: '#ffe14d',
    p: '#ff7ad9',
    l: '#c6ff5e',
    g: '#9aa3b8',
    d: '#4b5468',
    e: '#2b3142',
    k: '#0b0e1a'
  };

  var PLAYER = [
    '...cc...........',
    '...ccc..........',
    '..bcccc.........',
    'nbbcccccccc.....',
    'nbccwwccccccccc.',
    'nbccwwcccccccccw',
    'nbbcccccccc.....',
    '..bcccc.........',
    '...ccc..........',
    '...cc...........'
  ];

  // 円盤。2 コマで下の灯りが流れる
  var SAUCER = [
    [
      '....pppp....',
      '...pwwppp...',
      '..pppppppp..',
      'rrrrrrrrrrrr',
      '.rrrrrrrrrr.',
      '..y..y..y...'
    ],
    [
      '....pppp....',
      '...pwwppp...',
      '..pppppppp..',
      'rrrrrrrrrrrr',
      '.rrrrrrrrrr.',
      '...y..y..y..'
    ]
  ];

  // 砲台。左向きの砲口（o）から自機を狙って撃つ
  var TURRET = [
    [
      '....dddddd....',
      '..ddggggggdd..',
      '.dggggggggggd.',
      'oogggrrrrgggd.',
      'oogggryyrgggd.',
      'oogggrrrrgggd.',
      '.dggggggggggd.',
      '..ddggggggdd..',
      '...d.d..d.d...',
      '..d..d..d..d..'
    ],
    [
      '....dddddd....',
      '..ddggggggdd..',
      '.dggggggggggd.',
      'oogggrrrrgggd.',
      'oogggrwwrgggd.',
      'oogggrrrrgggd.',
      '.dggggggggggd.',
      '..ddggggggdd..',
      '..d.d....d.d..',
      '...d.d..d.d...'
    ]
  ];

  // 突撃機。止まって狙いを定めてから一直線に突っ込む
  var DASHER = [
    '..........ll',
    '........llll',
    '....llllllld',
    'wllllllllld.',
    'wllllllllld.',
    '....llllllld',
    '........llll',
    '..........ll'
  ];

  var POWER = [
    '..ooooo..',
    '.oyyyyyo.',
    'oyyrryyyo',
    'oyyryryyo',
    'oyyrryyyo',
    'oyyryyyyo',
    'oyyryyyyo',
    '.oyyyyyo.',
    '..ooooo..'
  ];

  var ENEMY_BULLET = [
    '.rr.',
    'rwwr',
    'rwwr',
    '.rr.'
  ];

  // 決まった種から同じ乱数列を出す（岩の形を毎回同じにするため）
  function seeded(seed) {
    var s = seed >>> 0;
    return function () {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  function grid(w, h) {
    var rows = [];
    for (var y = 0; y < h; y++) rows.push(new Array(w).fill('.'));
    return rows;
  }

  function toStrings(rows) {
    return rows.map(function (r) { return r.join(''); });
  }

  function makeRock(size, seed) {
    var rand = seeded(seed);
    var rows = grid(size, size);
    var c = (size - 1) / 2;
    var bumps = [];
    for (var i = 0; i < 8; i++) bumps.push(0.8 + rand() * 0.25);
    for (var y = 0; y < size; y++) {
      for (var x = 0; x < size; x++) {
        var dx = x - c, dy = y - c;
        var ang = Math.atan2(dy, dx);
        var idx = Math.floor(((ang + Math.PI) / (Math.PI * 2)) * 8) % 8;
        var r = (size / 2) * bumps[idx];
        var d = Math.sqrt(dx * dx + dy * dy);
        if (d > r) continue;
        // 左上から光が当たる向きで、右下を暗くする
        var shade = (dx + dy) / size;
        rows[y][x] = d > r - 1.2 ? 'd' : shade > 0.25 ? 'd' : shade < -0.3 ? 'g' : 'g';
        if (shade > 0.05 && (x + y) % 2 === 0 && d <= r - 1.2) rows[y][x] = 'd';
      }
    }
    // クレーター
    for (var k = 0; k < Math.max(2, size / 5); k++) {
      var cx = Math.floor(c + (rand() - 0.5) * size * 0.5);
      var cy = Math.floor(c + (rand() - 0.5) * size * 0.5);
      if (rows[cy] && rows[cy][cx] !== '.') rows[cy][cx] = 'e';
      if (rows[cy] && rows[cy][cx + 1] && rows[cy][cx + 1] !== '.') rows[cy][cx + 1] = 'e';
      if (rows[cy - 1] && rows[cy - 1][cx] !== '.') rows[cy - 1][cx] = 'd';
    }
    return toStrings(rows);
  }

  // ボス（母艦）。前（左）に赤いコア、上下に砲台、後ろに噴射口
  function makeBoss() {
    var W = 52, H = 34;
    var rows = grid(W, H);
    var cx = 28, cy = 16.5, rx = 23, ry = 11;
    for (var y = 0; y < H; y++) {
      for (var x = 0; x < W; x++) {
        var nx = (x - cx) / rx, ny = (y - cy) / ry;
        var d = nx * nx + ny * ny;
        if (d > 1) continue;
        var ch = d > 0.82 ? 'd' : 'g';
        if (ny > 0.35 && ch === 'g') ch = (x + y) % 2 === 0 ? 'd' : 'g';
        if (ch === 'g' && x % 7 === 0 && Math.abs(ny) < 0.8) ch = 'd';
        if (Math.abs(y - cy) < 0.6 && x > 14) ch = 'e';
        rows[y][x] = ch;
      }
    }
    // 上下の砲台
    [[20, 3], [34, 3], [20, 28], [34, 28]].forEach(function (p) {
      for (var yy = 0; yy < 4; yy++) {
        for (var xx = 0; xx < 6; xx++) {
          rows[p[1] + yy][p[0] + xx] = yy === 0 || yy === 3 || xx === 0 || xx === 5 ? 'd' : 'o';
        }
      }
      rows[p[1] + 1][p[0] - 1] = 'o';
      rows[p[1] + 2][p[0] - 1] = 'o';
    });
    // 噴射口
    for (var ey = 10; ey <= 23; ey++) {
      rows[ey][W - 2] = ey % 3 === 0 ? 'e' : 'b';
      rows[ey][W - 1] = ey % 3 === 0 ? '.' : 'c';
    }
    // コア
    var kx = 10, ky = 16.5;
    for (var y2 = 0; y2 < H; y2++) {
      for (var x2 = 0; x2 < W; x2++) {
        var dd = Math.sqrt((x2 - kx) * (x2 - kx) + (y2 - ky) * (y2 - ky));
        if (dd <= 2) rows[y2][x2] = 'w';
        else if (dd <= 3.6) rows[y2][x2] = 'r';
        else if (dd <= 4.6) rows[y2][x2] = 'e';
      }
    }
    return toStrings(rows);
  }

  // 遠くの惑星。輪を持つ星を 2 色の網点で描く
  function makePlanet() {
    var S = 56;
    var rows = grid(S, S);
    var c = (S - 1) / 2, r = 17;
    for (var y = 0; y < S; y++) {
      for (var x = 0; x < S; x++) {
        var dx = x - c, dy = y - c;
        var d = Math.sqrt(dx * dx + dy * dy);
        // 輪（planet の後ろ側は本体で隠れる）
        var ringY = dy - dx * 0.28;
        var ringD = Math.sqrt(dx * dx * 0.09 + ringY * ringY * 4);
        var onRing = ringD > 6.2 && ringD < 8.6 && !(d <= r && ringY < 0);
        if (d <= r) {
          var lit = (dx + dy) / r;
          var band = Math.floor((dy + 40) / 5) % 2 === 0;
          var ch = band ? 'n' : 'e';
          if (lit > 0.35) ch = (x + y) % 2 === 0 ? 'k' : ch;
          if (lit > 0.75) ch = 'k';
          rows[y][x] = ch;
        }
        if (onRing) rows[y][x] = (x + y) % 2 === 0 ? 'd' : 'e';
      }
    }
    return toStrings(rows);
  }

  // 3x5 の数字と少しの英字。得点の表示に使う
  var FONT = {
    '0': ['###', '#.#', '#.#', '#.#', '###'],
    '1': ['.#.', '##.', '.#.', '.#.', '###'],
    '2': ['###', '..#', '###', '#..', '###'],
    '3': ['###', '..#', '.##', '..#', '###'],
    '4': ['#.#', '#.#', '###', '..#', '..#'],
    '5': ['###', '#..', '###', '..#', '###'],
    '6': ['###', '#..', '###', '#.#', '###'],
    '7': ['###', '..#', '.#.', '.#.', '.#.'],
    '8': ['###', '#.#', '###', '#.#', '###'],
    '9': ['###', '#.#', '###', '..#', '###'],
    '+': ['...', '.#.', '###', '.#.', '...'],
    'U': ['#.#', '#.#', '#.#', '#.#', '###'],
    'P': ['##.', '#.#', '##.', '#..', '#..'],
    'X': ['#.#', '#.#', '.#.', '#.#', '#.#'],
    'M': ['#.#', '###', '###', '#.#', '#.#'],
    'A': ['.#.', '#.#', '###', '#.#', '#.#'],
    ' ': ['...', '...', '...', '...', '...']
  };

  window.HOSHIKUZU_SPRITES = {
    PALETTE: PALETTE,
    PLAYER: PLAYER,
    SAUCER: SAUCER,
    TURRET: TURRET,
    DASHER: DASHER,
    POWER: POWER,
    ENEMY_BULLET: ENEMY_BULLET,
    ROCK: makeRock(16, 7),
    ROCK_SMALL: makeRock(9, 21),
    BOSS: makeBoss(),
    PLANET: makePlanet(),
    FONT: FONT
  };
})();
