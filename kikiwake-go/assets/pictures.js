/* キキワケ号の乗り物のイラスト。すべてこのアプリ用の描きおろしで、四角・円・折れ線だけの SVG で描く。
   1台に3枚: 「よこから」（横から見た姿）、「はたらく場面」（仕事をしているところと背景）、「アップ」（よこからの絵の一部を大きく）。
   色は class 名だけを付け、実際の色は style.css の :root の変数で決める。
   画面からは window.KikiPictures、テストからは require で使う。
   実在の会社のロゴ・塗装・マーク（赤十字など）は描かない。乗り物の名前の文字も描かない（絵の問題で答えがばれるため） */
(function (root) {
  'use strict';

  var W = 240, H = 150;

  /* ---- 部品 ---- */
  function R(x, y, w, h, c, rx) { return '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '"' + (rx ? ' rx="' + rx + '"' : '') + ' class="' + c + '"/>'; }
  function C(cx, cy, r, c) { return '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" class="' + c + '"/>'; }
  function E(cx, cy, rx, ry, c) { return '<ellipse cx="' + cx + '" cy="' + cy + '" rx="' + rx + '" ry="' + ry + '" class="' + c + '"/>'; }
  function P(d, c) { return '<path d="' + d + '" class="' + c + '"/>'; }
  function G(pts, c) { return '<polygon points="' + pts + '" class="' + c + '"/>'; }
  function L(x1, y1, x2, y2, c) { return '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '" class="' + c + '"/>'; }
  function PL(pts, c) { return '<polyline points="' + pts + '" class="' + c + '"/>'; }
  function T(x, y, s, c) { return '<text x="' + x + '" y="' + y + '" class="' + c + '">' + s + '</text>'; }
  function rot(deg, cx, cy, inner) { return '<g transform="rotate(' + deg + ' ' + cx + ' ' + cy + ')">' + inner + '</g>'; }
  function move(dx, dy, inner) { return '<g transform="translate(' + dx + ' ' + dy + ')">' + inner + '</g>'; }
  function wheel(cx, cy, r) { return C(cx, cy, r, 'k-tire') + C(cx, cy, Math.round(r * 0.45), 'k-hub'); }
  function each(list, f) { return list.map(f).join(''); }
  /* 右向きのトラックの運転席。x は運転席の左はし、top は屋根の高さ */
  function cab(x, top, c) {
    return P('M' + x + ' ' + top + ' H' + (x + 30) + ' Q' + (x + 38) + ' ' + top + ' ' + (x + 42) + ' ' + (top + 8) + ' L' + (x + 54) + ' ' + (top + 28) + ' V112 H' + x + ' Z', c) +
      G((x + 6) + ',' + (top + 6) + ' ' + (x + 30) + ',' + (top + 6) + ' ' + (x + 42) + ',' + (top + 26) + ' ' + (x + 6) + ',' + (top + 26), 'k-glass') +
      C(x + 50, 100, 3, 'k-yellow') + R(x + 44, 106, 12, 7, 'k-dark', 2);
  }
  function chassis(x1, x2) { return R(x1, 108, x2 - x1, 6, 'k-dark'); }
  function crawler(x, y, w, h) {
    var hubs = '';
    for (var cx = x + h / 2; cx <= x + w - h / 2 + 0.1; cx += (w - h) / 4) hubs += C(Math.round(cx), y + h / 2, Math.round(h * 0.28), 'k-hub');
    return R(x, y, w, h, 'k-tire', h / 2) + hubs;
  }
  function rays(cx, cy, r) {
    return L(cx, cy - r, cx, cy - r - 8, 's-ray') + L(cx - r - 2, cy - r + 2, cx - r - 8, cy - r - 4, 's-ray') + L(cx + r + 2, cy - r + 2, cx + r + 8, cy - r - 4, 's-ray');
  }
  function speed(x, y) { return L(x, y, x - 30, y, 's-motion') + L(x - 6, y + 12, x - 40, y + 12, 's-motion') + L(x, y + 24, x - 26, y + 24, 's-motion'); }
  function ground(y) { return L(4, y, W - 4, y, 's-ground'); }
  /* 船の喫水線から下を、手前の水でかくす */
  function waterline() { return R(-20, 108, W + 40, 60, 'k-seafront') + P('M-20 110 Q-5 104 10 110 T40 110 T70 110 T100 110 T130 110 T160 110 T190 110 T220 110 T250 110', 's-wave'); }
  function rails(y) { return R(0, y, W, 4, 'k-steel') + each([12, 44, 76, 108, 140, 172, 204], function (x) { return R(x, y + 4, 20, 4, 'k-wood'); }); }
  function wire(y) { return L(0, y, W, y, 's-wire'); }
  function sedan(c, x, y) {
    // 小さな乗用車（キャリアカーやレッカー車の荷物、背景用）
    return move(x, y, P('M0 18 Q0 12 6 11 L16 10 L24 2 H44 L52 10 L60 11 Q64 12 64 18 V22 H0 Z', c) +
      G('26,4 36,4 36,10 20,10', 'k-glass') + G('38,4 44,4 50,10 38,10', 'k-glass') + C(14, 22, 5, 'k-tire') + C(50, 22, 5, 'k-tire'));
  }

  /* ---- 背景（はたらく場面） ---- */
  var SCENES = {
    city: function (g) {
      return R(0, 0, W, g, 'k-skyday') + R(10, 30, 34, g - 30, 'k-bldg') + R(52, 14, 40, g - 14, 'k-bldg2') + R(150, 24, 36, g - 24, 'k-bldg') + R(194, 40, 40, g - 40, 'k-bldg2') +
        each([20, 30, 62, 74, 160, 172], function (x) { return R(x, 40, 6, 8, 'k-winlit') + R(x, 58, 6, 8, 'k-winlit'); }) + R(0, g, W, H - g, 'k-road') + R(0, g + 10, 30, 3, 'k-white');
    },
    night: function (g) {
      return R(0, 0, W, g, 'k-night') + C(200, 22, 9, 'k-moon') + each([[30, 18], [70, 30], [120, 12], [160, 34]], function (p) { return C(p[0], p[1], 1.5, 'k-moon'); }) +
        R(14, 40, 40, g - 40, 'k-bldgnight') + R(180, 30, 50, g - 30, 'k-bldgnight') + each([24, 36, 190, 206], function (x) { return R(x, 50, 6, 8, 'k-winlit'); }) + R(0, g, W, H - g, 'k-road');
    },
    fire: function (g) {
      return R(0, 0, W, g, 'k-skyday') + R(8, 20, 70, g - 20, 'k-bldg2') + each([18, 38, 58], function (x) { return R(x, 34, 10, 12, 'k-glass') + R(x, 62, 10, 12, 'k-glass'); }) +
        P('M14 34 Q18 14 26 26 Q30 8 38 24 Q44 12 48 34 Z', 'k-flame') + P('M20 34 Q24 22 30 30 Q34 20 40 34 Z', 'k-yellow') +
        P('M30 4 Q40 -4 52 6 Q62 0 66 12 Q56 16 46 12 Q38 18 30 4 Z', 'k-smoke') + R(0, g, W, H - g, 'k-road');
    },
    road: function (g) { return R(0, 0, W, g, 'k-skyday') + P('M0 ' + (g - 30) + ' Q60 ' + (g - 60) + ' 120 ' + (g - 30) + ' T240 ' + (g - 30) + ' V' + g + ' H0 Z', 'k-hill') + R(0, g, W, H - g, 'k-road') + each([20, 80, 140, 200], function (x) { return R(x, g + 10, 28, 3, 'k-white'); }); },
    highway: function (g) {
      return R(0, 0, W, g, 'k-skyday') + R(0, g - 16, W, 3, 'k-steel') + each([10, 60, 110, 160, 210], function (x) { return R(x, g - 16, 3, 16, 'k-steel'); }) + R(0, g, W, H - g, 'k-road') + each([10, 70, 130, 190], function (x) { return R(x, g + 12, 34, 3, 'k-white'); });
    },
    site: function (g) {
      return R(0, 0, W, g, 'k-skyday') + PL('170,' + g + ' 170,20 236,20 236,' + g, 's-frameline') + L(170, 50, 236, 50, 's-frameline') + L(170, 80, 236, 80, 's-frameline') +
        P('M0 ' + g + ' Q30 ' + (g - 28) + ' 64 ' + g + ' Z', 'k-dirt') + R(0, g, W, H - g, 'k-dirt') + G('228,' + g + ' 222,' + (g + 14) + ' 234,' + (g + 14), 'k-orange');
    },
    field: function (g) { return R(0, 0, W, g, 'k-skyday') + C(206, 26, 12, 'k-yellow') + R(0, g - 8, W, 8, 'k-grass') + R(0, g, W, H - g, 'k-dirt') + each([10, 40, 70, 100, 130, 160, 190, 220], function (x) { return E(x, g + 12, 8, 3, 'k-soil'); }); },
    rice: function (g) { return R(0, 0, W, g, 'k-skyday') + R(0, g - 26, W, 26, 'k-gold') + each([6, 22, 38, 54, 70, 86, 102, 118, 134, 150, 166, 182, 198, 214, 230], function (x) { return L(x, g - 26, x + 4, g - 34, 's-stalk'); }) + R(0, g, W, H - g, 'k-dirt'); },
    paddy: function (g) { return R(0, 0, W, g, 'k-skyday') + R(0, g, W, H - g, 'k-paddy') + each([12, 36, 60, 84], function (x) { return each([g + 6, g + 16], function (y) { return L(x, y, x, y - 7, 's-seedling'); }); }); },
    snow: function (g) {
      return R(0, 0, W, g, 'k-snowsky') + P('M0 ' + (g - 10) + ' Q40 ' + (g - 40) + ' 80 ' + (g - 14) + ' V' + g + ' H0 Z', 'k-snow') + R(0, g, W, H - g, 'k-snow') +
        each([[20, 20], [60, 40], [110, 16], [150, 50], [190, 24], [225, 60], [90, 70]], function (p) { return C(p[0], p[1], 2.5, 'k-snowflake'); });
    },
    rail: function (g) { return R(0, 0, W, g, 'k-skyday') + P('M0 ' + (g - 10) + ' L40 ' + (g - 50) + ' L80 ' + (g - 20) + ' L130 ' + (g - 70) + ' L190 ' + (g - 16) + ' L240 ' + (g - 40) + ' V' + g + ' H0 Z', 'k-hill') + R(0, g, W, H - g, 'k-gravel') + rails(g); },
    station: function (g) { return R(0, 0, W, g, 'k-skyday') + R(0, 18, W, 6, 'k-steel') + each([30, 120, 210], function (x) { return R(x, 24, 4, g - 24, 'k-steel'); }) + R(0, g, W, H - g, 'k-gravel') + rails(g) + R(0, g + 8, W, H - g - 8, 'k-platform'); },
    mountain: function (g) { return R(0, 0, W, g, 'k-skyday') + G('0,' + g + ' 70,26 140,' + g, 'k-hill') + G('90,' + g + ' 170,10 250,' + g, 'k-hill2') + G('155,24 170,10 185,24', 'k-snow') + R(0, g, W, H - g, 'k-grass'); },
    sky: function () { return R(0, 0, W, H, 'k-skyday') + E(40, 30, 26, 9, 'k-cloud') + E(190, 120, 34, 10, 'k-cloud') + E(200, 24, 18, 6, 'k-cloud'); },
    sea: function (g) { return R(0, 0, W, g, 'k-skyday') + E(50, 26, 22, 7, 'k-cloud') + R(0, g, W, H - g, 'k-sea') + P('M0 ' + (g + 6) + ' Q15 ' + g + ' 30 ' + (g + 6) + ' T60 ' + (g + 6) + ' T90 ' + (g + 6) + ' T120 ' + (g + 6) + ' T150 ' + (g + 6) + ' T180 ' + (g + 6) + ' T210 ' + (g + 6) + ' T240 ' + (g + 6), 's-wave'); },
    nightsea: function (g) { return R(0, 0, W, g, 'k-night') + C(30, 20, 8, 'k-moon') + R(0, g, W, H - g, 'k-navy') + P('M0 ' + (g + 6) + ' Q15 ' + g + ' 30 ' + (g + 6) + ' T60 ' + (g + 6) + ' T90 ' + (g + 6) + ' T120 ' + (g + 6) + ' T150 ' + (g + 6) + ' T180 ' + (g + 6) + ' T210 ' + (g + 6) + ' T240 ' + (g + 6), 's-wave'); },
    port: function (g) {
      return R(0, 0, W, g, 'k-skyday') + PL('196,' + g + ' 196,14 150,14', 's-crane') + L(212, g, 212, 14, 's-crane') + L(196, 14, 236, 14, 's-crane') + L(160, 14, 160, 30, 's-wire') +
        R(0, g, W, H - g, 'k-sea') + P('M0 ' + (g + 6) + ' Q15 ' + g + ' 30 ' + (g + 6) + ' T60 ' + (g + 6) + ' T90 ' + (g + 6) + ' T120 ' + (g + 6) + ' T150 ' + (g + 6), 's-wave');
    },
    portland: function (g) { return R(0, 0, W, g, 'k-skyday') + R(4, g - 26, 30, 26, 'k-orange') + R(4, g - 52, 30, 26, 'k-blue') + R(36, g - 26, 30, 26, 'k-green') + PL('210,' + g + ' 210,10 160,10', 's-crane') + R(0, g, W, H - g, 'k-concrete'); },
    warehouse: function (g) { return R(0, 0, W, g, 'k-bldg') + each([20, 60], function (y) { return R(0, y, 70, 4, 'k-steel'); }) + R(6, 34, 26, 26, 'k-cardboard') + R(36, 34, 26, 26, 'k-cardboard') + R(6, 74, 26, g - 74, 'k-cardboard') + R(0, g, W, H - g, 'k-concrete'); },
    park: function (g) { return R(0, 0, W, g, 'k-skyday') + R(28, g - 40, 6, 40, 'k-wood') + C(31, g - 50, 20, 'k-tree') + R(206, g - 34, 6, 34, 'k-wood') + C(209, g - 44, 17, 'k-tree') + R(0, g, W, H - g, 'k-grass'); }
  };

  /* ---- 乗り物 ----
     draw(work): work が true なら「はたらく場面」の姿（はしごをのばす、荷台を上げるなど）。
     g は地面の高さ、scene は背景、crop は「アップ」で切り取る範囲 [x, y, 幅]（高さは幅 × 150/240） */
  var V = {};

  V.ambulance = { g: 130, scene: 'city', crop: [124, 22, 116], draw: function (work) {
    return R(150, 30, 30, 9, 'k-light', 3) + (work ? rays(165, 36, 12) : '') +
      P('M22 50 Q22 40 32 40 H180 L214 72 Q222 76 222 86 V108 Q222 114 216 114 H28 Q22 114 22 108 Z', 'k-body') +
      R(22, 86, 199, 10, 'k-red') + G('184,46 210,72 184,72', 'k-glass') + R(140, 48, 36, 22, 'k-glass', 3) +
      T(62, 78, '救急', 'k-text-red') + C(216, 96, 3, 'k-yellow') + wheel(64, 114, 16) + wheel(182, 114, 16);
  } };
  V.firetruck = { g: 130, scene: 'fire', crop: [150, 36, 90], draw: function (work) {
    var rungs = '';
    for (var x = 26; x < 176; x += 14) rungs += R(x, 40, 3, 11, 'k-steel');
    return R(20, 56, 150, 56, 'k-red', 4) + R(30, 64, 36, 34, 'k-shade', 3) + R(72, 64, 36, 34, 'k-shade', 3) + R(114, 64, 36, 34, 'k-shade', 3) +
      P('M168 54 H196 L220 80 V112 H168 Z', 'k-red') + G('174,60 194,60 212,80 174,80', 'k-glass') + R(178, 46, 18, 8, 'k-light', 3) + (work ? rays(187, 50, 10) : '') +
      R(18, 40, 160, 3, 'k-steel') + R(18, 48, 160, 3, 'k-steel') + rungs + R(20, 100, 200, 5, 'k-white') + C(212, 92, 6, 'k-gold') +
      (work ? P('M30 82 Q10 40 -10 50', 's-hose') + P('M46 76 Q40 24 70 36', 's-waterjet') : '') +
      wheel(56, 114, 15) + wheel(112, 114, 15) + wheel(194, 114, 15);
  } };
  V.ladder = { g: 128, scene: 'fire', crop: [100, 30, 120], draw: function (work) {
    var ladder = function (len) {
      var r = R(0, -4, len, 3, 'k-steel') + R(0, 5, len, 3, 'k-steel');
      for (var x = 6; x < len; x += 10) r += R(x, -4, 2.5, 12, 'k-steel');
      return r;
    };
    var top = work ? rot(-48, 150, 52, move(150, 52, ladder(150) + R(146, -10, 18, 16, 'k-red', 2))) : move(30, 52, ladder(150)) + R(16, 44, 18, 14, 'k-red', 2);
    return R(20, 62, 150, 48, 'k-red', 4) + R(28, 70, 30, 30, 'k-shade', 3) + R(64, 70, 30, 30, 'k-shade', 3) + R(140, 46, 24, 16, 'k-steel', 3) +
      cab(168, 58, 'k-red') + R(178, 50, 16, 7, 'k-light', 3) + top + chassis(20, 222) +
      (work ? R(30, 112, 6, 14, 'k-steel') + R(24, 124, 18, 4, 'k-dark') + R(150, 112, 6, 14, 'k-steel') + R(144, 124, 18, 4, 'k-dark') : '') +
      wheel(48, 115, 13) + wheel(78, 115, 13) + wheel(196, 115, 13);
  } };
  V.chemical = { g: 128, scene: 'fire', crop: [100, 22, 110], draw: function (work) {
    return R(20, 60, 150, 50, 'k-red', 4) + R(30, 50, 110, 14, 'k-white', 7) + R(120, 40, 10, 14, 'k-steel') + rot(-20, 125, 44, R(125, 40, 34, 7, 'k-steel', 3)) +
      R(30, 72, 40, 28, 'k-shade', 3) + R(78, 72, 40, 28, 'k-shade', 3) + R(20, 100, 150, 5, 'k-white') + cab(168, 58, 'k-red') + R(178, 50, 16, 7, 'k-light', 3) + chassis(20, 222) +
      (work ? P('M160 30 Q200 -6 240 20', 's-foamjet') + each([[200, 8], [214, 12], [226, 18], [190, 12]], function (p) { return C(p[0], p[1], 5, 'k-foam'); }) : '') +
      wheel(48, 115, 13) + wheel(78, 115, 13) + wheel(196, 115, 13);
  } };
  V.rescue = { g: 128, scene: 'night', crop: [80, 26, 120], draw: function (work) {
    return R(20, 52, 150, 58, 'k-red', 4) + each([28, 68, 108], function (x) { return R(x, 60, 34, 40, 'k-shade', 3) + R(x + 2, 62, 30, 3, 'k-steel'); }) +
      R(24, 44, 50, 8, 'k-steel', 2) + (work ? rot(-35, 60, 46, R(60, 42, 80, 7, 'k-yellow', 3)) + L(122, 3, 122, 40, 's-wire') + R(116, 40, 12, 6, 'k-dark') : R(70, 42, 70, 7, 'k-yellow', 3)) +
      R(150, 40, 16, 12, 'k-light2', 2) + (work ? G('166,46 240,10 240,90', 'k-beam') : '') +
      R(20, 100, 150, 5, 'k-white') + cab(168, 56, 'k-red') + R(178, 48, 16, 7, 'k-light', 3) + chassis(20, 222) + wheel(48, 115, 13) + wheel(82, 115, 13) + wheel(196, 115, 13);
  } };
  V.police = { g: 126, scene: 'night', crop: [80, 30, 140], draw: function (work) {
    return R(116, 42, 40, 8, 'k-light', 3) + (work ? rays(136, 46, 14) : '') +
      P('M18 88 Q18 80 28 78 L72 76 L100 54 Q104 50 112 50 H160 Q168 50 174 56 L196 76 L216 80 Q224 82 224 92 V104 Q224 110 218 110 H24 Q18 110 18 104 Z', 'k-body') +
      P('M18 92 H224 V104 Q224 110 218 110 H24 Q18 110 18 104 Z', 'k-black') +
      G('108,56 134,56 134,75 86,75', 'k-glass') + G('140,56 166,56 186,75 140,75', 'k-glass') + R(212, 84, 8, 5, 'k-yellow', 2) + wheel(62, 110, 15) + wheel(182, 110, 15);
  } };
  V.policebike = { g: 128, scene: 'road', crop: [110, 24, 110], draw: function (work) {
    return (work ? speed(30, 70) : '') + wheel(60, 108, 19) + wheel(178, 108, 19) +
      P('M60 108 L96 78 H150 L178 108', 's-darkline') + P('M84 80 Q90 62 120 62 H150 Q166 62 168 76 L150 84 H96 Z', 'k-body') +
      R(98, 56, 30, 8, 'k-dark', 4) + P('M160 62 L172 38 L182 40 L170 66 Z', 'k-glass') + R(168, 30, 12, 7, 'k-light', 3) + C(184, 70, 5, 'k-yellow') +
      R(92, 82, 40, 18, 'k-steel', 4) + R(54, 60, 26, 20, 'k-body', 4) + (work ? rays(174, 33, 8) : '');
  } };
  V.doctorheli = { g: 132, scene: 'sky', crop: [140, 40, 100], draw: function (work) {
    var body = R(30, 28, 180, 4, 'k-dark', 2) + R(118, 30, 6, 16, 'k-dark') + P('M86 60 L20 62 V70 L86 76 Z', 'k-body') + P('M18 50 L30 50 L28 72 H18 Z', 'k-red') + C(23, 58, 12, 'k-blur') +
      P('M80 66 Q80 44 110 44 H150 Q186 44 198 70 Q200 88 176 90 H96 Q80 90 80 66 Z', 'k-body') + R(82, 74, 112, 8, 'k-red') +
      P('M160 50 Q186 52 194 72 H160 Z', 'k-glass') + R(112, 54, 30, 18, 'k-glass', 4) + L(100, 90, 104, 106, 's-dark') + L(170, 90, 166, 106, 's-dark') + P('M84 106 H188 Q196 106 198 100', 's-skid');
    return work ? move(0, -14, body + E(120, 30, 96, 6, 'k-blur')) : body;
  } };
  V.patrolship = { g: 112, water: true, scene: 'sea', crop: [60, 4, 150], draw: function (work) {
    return P('M8 80 H232 L212 116 H28 Z', 'k-body') + G('150,80 176,80 140,116 114,116', 'k-blue') + G('182,80 192,80 156,116 146,116', 'k-blue') +
      R(60, 56, 120, 24, 'k-body') + R(90, 38, 70, 18, 'k-body') + R(96, 42, 58, 8, 'k-glass', 1) + each([66, 80, 160, 170], function (x) { return R(x, 62, 8, 8, 'k-glass', 1); }) +
      L(124, 38, 124, 10, 's-dark') + R(112, 14, 24, 4, 'k-dark') + (work ? G('214,82 240,70 240,96', 'k-beam') + C(214, 82, 4, 'k-light2') : '');
  } };
  V.fireboat = { g: 112, water: true, scene: 'sea', crop: [24, 30, 150], draw: function (work) {
    return P('M14 82 H226 L208 116 H32 Z', 'k-red') + R(14, 82, 212, 6, 'k-white') + R(70, 58, 90, 24, 'k-white') + R(90, 44, 50, 14, 'k-white') + R(96, 48, 38, 6, 'k-glass', 1) +
      R(170, 70, 8, 12, 'k-steel') + rot(-30, 174, 70, R(174, 66, 26, 6, 'k-steel', 2)) + R(40, 70, 8, 12, 'k-steel') + rot(-150, 44, 70, R(44, 66, 22, 6, 'k-steel', 2)) +
      (work ? P('M198 56 Q224 20 240 40', 's-waterjet') + P('M24 58 Q4 26 -6 40', 's-waterjet') + P('M140 44 Q160 0 200 6', 's-waterjet') : '');
  } };

  V.car = { g: 126, scene: 'city', crop: [120, 40, 110], draw: function (work) {
    return (work ? speed(20, 80) : '') + P('M24 96 Q24 84 36 82 L70 78 L96 56 Q100 52 108 52 H150 Q160 52 166 60 L184 80 L210 84 Q222 86 222 98 V104 Q222 110 216 110 H30 Q24 110 24 104 Z', 'k-blue') +
      G('104,60 130,60 130,78 84,78', 'k-glass') + G('136,60 160,60 176,78 136,78', 'k-glass') + C(214, 92, 4, 'k-yellow') + R(24, 88, 5, 8, 'k-light', 1) + wheel(66, 110, 15) + wheel(182, 110, 15);
  } };
  V.taxi = { g: 126, scene: 'night', crop: [80, 30, 120], draw: function (work) {
    return P('M18 90 Q18 82 28 80 L70 78 L96 58 Q100 54 108 54 H160 Q168 54 174 60 L196 78 L216 82 Q224 84 224 94 V104 Q224 110 218 110 H24 Q18 110 18 104 Z', 'k-taxi') +
      R(122, 44, 26, 10, 'k-white', 3) + R(126, 47, 18, 4, 'k-orange', 1) + G('106,60 134,60 134,78 86,78', 'k-glass') + G('140,60 166,60 186,78 140,78', 'k-glass') +
      R(18, 92, 206, 4, 'k-dark') + C(216, 94, 4, 'k-yellow') + (work ? G('220,92 240,84 240,104', 'k-beam') : '') + wheel(62, 110, 15) + wheel(182, 110, 15);
  } };
  V.kei = { g: 126, scene: 'field', crop: [130, 36, 110], draw: function (work) {
    return R(30, 82, 120, 6, 'k-white') + R(30, 66, 4, 20, 'k-white') + R(146, 66, 4, 20, 'k-white') + R(30, 66, 120, 4, 'k-steel') +
      (work ? each([[50, 60, 'k-cabbage'], [66, 58, 'k-cabbage'], [84, 60, 'k-carrot'], [100, 58, 'k-cabbage'], [118, 60, 'k-carrot']], function (p) { return C(p[0], p[1] + 4, 9, p[2]); }) : '') +
      P('M150 50 H190 Q200 50 204 62 L210 88 V110 H150 Z', 'k-white') + R(156, 56, 30, 22, 'k-glass', 3) + C(206, 98, 3, 'k-yellow') + R(30, 88, 180, 22, 'k-white', 2) + wheel(62, 112, 13) + wheel(180, 112, 13);
  } };
  V.truck = { g: 130, scene: 'city', crop: [150, 46, 90], draw: function (work) {
    return R(16, 36, 150, 72, 'k-gray', 3) + R(16, 92, 150, 6, 'k-green') + P('M168 52 H196 Q204 52 208 60 L222 84 V112 H168 Z', 'k-orange') +
      G('174,58 196,58 210,82 174,82', 'k-glass') + R(16, 108, 206, 6, 'k-dark') + (work ? R(10, 92, 6, 8, 'k-light', 1) + L(6, 70, -6, 64, 's-ray') + L(6, 80, -8, 80, 's-ray') + P('M30 20 H10 M10 20 L18 14 M10 20 L18 26', 's-arrow') : '') +
      wheel(50, 116, 14) + wheel(84, 116, 14) + wheel(194, 116, 14);
  } };
  V.bus = { g: 128, scene: 'city', crop: [150, 34, 90], draw: function (work) {
    return (work ? R(6, 70, 4, 56, 'k-steel') + C(8, 66, 10, 'k-blue') + C(8, 66, 6, 'k-white') : '') +
      R(16, 40, 212, 72, 'k-busbody', 8) + R(16, 88, 212, 6, 'k-green') + R(150, 30, 60, 10, 'k-dark', 3) + R(156, 33, 48, 4, 'k-orange', 1) +
      each([24, 54, 84, 114], function (x) { return R(x, 50, 26, 26, 'k-glass', 3); }) + R(146, 50, 24, 56, 'k-door', 2) + R(150, 54, 16, 24, 'k-glass', 2) + R(176, 50, 48, 30, 'k-glass', 3) +
      C(220, 98, 4, 'k-yellow') + wheel(54, 114, 14) + wheel(194, 114, 14);
  } };
  V.tourbus = { g: 128, scene: 'mountain', crop: [120, 24, 120], draw: function (work) {
    return R(14, 30, 214, 84, 'k-tour', 12) + P('M14 74 Q120 54 228 70 V80 Q120 64 14 84 Z', 'k-orange') + R(20, 40, 200, 28, 'k-glass', 4) + each([60, 100, 140, 180], function (x) { return R(x, 40, 3, 28, 'k-tour'); }) +
      each([30, 72, 116], function (x) { return R(x, 92, 34, 16, 'k-tourdark', 2); }) + R(208, 42, 16, 52, 'k-glass', 3) + C(222, 104, 4, 'k-yellow') + wheel(52, 116, 13) + wheel(170, 116, 13) + wheel(198, 116, 13) +
      (work ? speed(10, 60) : '');
  } };
  V.kinderbus = { g: 126, scene: 'park', crop: [120, 26, 110], draw: function (work) {
    return C(70, 40, 10, 'k-yellow') + C(160, 40, 10, 'k-yellow') + R(30, 40, 180, 72, 'k-yellow', 22) + each([50, 86, 122], function (x) { return C(x + 12, 68, 13, 'k-glass'); }) +
      R(168, 54, 36, 30, 'k-glass', 8) + C(186, 96, 3, 'k-dark') + C(196, 96, 3, 'k-dark') + P('M180 104 Q188 110 196 104', 's-darkline') + R(30, 92, 180, 4, 'k-orange') +
      (work ? each([[18, 50], [226, 36], [12, 80]], function (p) { return C(p[0], p[1], 4, 'k-light'); }) : '') + wheel(70, 112, 14) + wheel(176, 112, 14);
  } };
  V.garbage = { g: 128, scene: 'city', crop: [0, 30, 110], draw: function (work) {
    return P('M24 50 Q24 42 34 42 H160 V108 H30 Q18 108 18 96 V60 Z', 'k-garbage') + R(30, 54, 120, 4, 'k-white') + R(30, 62, 120, 4, 'k-white') +
      (work ? rot(-40, 24, 60, R(-6, 56, 34, 46, 'k-garbagedark', 4)) + R(4, 80, 20, 22, 'k-dark') : R(6, 60, 20, 44, 'k-garbagedark', 4)) +
      cab(166, 56, 'k-white') + chassis(16, 222) + wheel(50, 115, 13) + wheel(82, 115, 13) + wheel(194, 115, 13);
  } };
  V.mail = { g: 126, scene: 'city', crop: [130, 36, 110], draw: function (work) {
    return (work ? R(6, 60, 26, 40, 'k-red', 8) + R(10, 66, 18, 3, 'k-dark') + R(14, 100, 10, 26, 'k-red') : '') +
      P('M40 50 Q40 44 48 44 H170 Q178 44 184 52 L204 78 Q212 80 212 90 V110 H40 Z', 'k-red') + R(130, 52, 30, 22, 'k-glass', 3) + G('166,52 182,52 198,76 166,76', 'k-glass') +
      R(52, 56, 64, 30, 'k-shade', 4) + R(40, 92, 172, 3, 'k-white') + C(206, 96, 3, 'k-yellow') + wheel(72, 112, 13) + wheel(180, 112, 13);
  } };
  V.roadpatrol = { g: 128, scene: 'highway', crop: [50, 28, 130], draw: function (work) {
    return (work ? R(56, 14, 70, 36, 'k-dark', 3) + P('M68 32 H104 M94 22 L106 32 L94 42', 's-arrowlit') + R(86, 50, 8, 10, 'k-steel') : R(60, 46, 64, 10, 'k-dark', 3)) +
      R(84, 38, 18, 8, 'k-amber', 3) + (work ? rays(93, 42, 10) : '') +
      P('M24 74 Q24 60 36 58 H160 Q170 58 178 66 L200 84 Q214 86 214 96 V110 H24 Z', 'k-yellow') + R(100, 64, 34, 20, 'k-glass', 2) + G('140,64 166,64 186,84 140,84', 'k-glass') +
      R(24, 94, 190, 4, 'k-dark') + C(208, 100, 3, 'k-white') + wheel(62, 112, 14) + wheel(176, 112, 14);
  } };
  V.aerial = { g: 128, scene: 'city', crop: [0, 36, 130], draw: function (work) {
    var arm = work ? R(56, 0, 4, 128, 'k-wood') + L(0, 10, 120, 4, 's-wire') + rot(50, 140, 70, R(60, 66, 80, 8, 'k-white', 3)) + R(76, 6, 26, 18, 'k-orange', 3)
      : R(30, 62, 120, 8, 'k-white', 3) + R(12, 56, 24, 18, 'k-orange', 3);
    return R(20, 76, 146, 32, 'k-white', 3) + R(130, 62, 22, 16, 'k-steel', 3) + arm + cab(166, 58, 'k-white') + chassis(20, 222) +
      (work ? R(30, 108, 6, 18, 'k-steel') + R(24, 124, 18, 4, 'k-dark') : '') + wheel(50, 115, 13) + wheel(82, 115, 13) + wheel(196, 115, 13);
  } };
  V.sweeper = { g: 126, scene: 'road', crop: [100, 50, 110], draw: function (work) {
    return R(40, 50, 120, 58, 'k-white', 6) + R(40, 70, 120, 6, 'k-orange') + cab(160, 54, 'k-white') + chassis(36, 216) +
      C(176, 118, 10, 'k-brush') + each([0, 45, 90, 135], function (a) { return rot(a + (work ? 20 : 0), 176, 118, L(164, 118, 188, 118, 's-bristle')); }) +
      (work ? each([[196, 120], [204, 116], [190, 112]], function (p) { return C(p[0], p[1], 2.5, 'k-dirt'); }) + E(140, 124, 30, 4, 'k-clean') : '') + wheel(70, 113, 13) + wheel(150, 113, 13);
  } };
  V.sprinkler = { g: 128, scene: 'site', crop: [0, 46, 110], draw: function (work) {
    return R(24, 58, 140, 46, 'k-white', 22) + R(24, 76, 140, 6, 'k-blue') + R(16, 92, 12, 8, 'k-steel', 2) + cab(166, 58, 'k-blue') + chassis(20, 222) +
      (work ? P('M16 96 Q-4 80 -10 110', 's-spray') + P('M16 98 Q0 96 -6 124', 's-spray') + P('M18 100 Q10 110 6 128', 's-spray') : '') + wheel(52, 115, 13) + wheel(84, 115, 13) + wheel(196, 115, 13);
  } };
  V.snowblower = { g: 124, scene: 'snow', crop: [140, 20, 100], draw: function (work) {
    return R(40, 50, 110, 56, 'k-orange', 6) + R(70, 34, 50, 20, 'k-orange', 4) + R(76, 38, 38, 12, 'k-glass', 2) + R(150, 66, 40, 40, 'k-orange', 4) +
      R(184, 64, 30, 50, 'k-dark', 8) + each([72, 84, 96, 108], function (y) { return L(186, y, 212, y + 6, 's-auger'); }) +
      P('M168 66 L162 30 Q162 22 170 22 H186 L186 32 H174 L178 66 Z', 'k-orange') + (work ? P('M184 26 Q220 -10 240 30', 's-snowjet') + each([[214, 8], [226, 14], [232, 24]], function (p) { return C(p[0], p[1], 4, 'k-snow'); }) : '') +
      wheel(66, 110, 15) + wheel(130, 110, 15);
  } };
  V.tanker = { g: 128, scene: 'highway', crop: [150, 40, 90], draw: function (work) {
    return R(16, 54, 148, 50, 'k-silver', 25) + R(16, 76, 148, 4, 'k-steel') + R(150, 60, 10, 12, 'k-yellow2', 1) + T(151, 70, '危', 'k-text-danger') + cab(166, 58, 'k-blue') + chassis(16, 222) +
      (work ? speed(10, 60) : '') + wheel(40, 115, 13) + wheel(70, 115, 13) + wheel(136, 115, 13) + wheel(196, 115, 13);
  } };
  V.carrier = { g: 128, scene: 'highway', crop: [100, 20, 140], draw: function (work) {
    var upper = work ? rot(12, 160, 60, R(10, 60, 150, 4, 'k-steel') + sedan('k-car2', 70, 36)) : R(10, 60, 150, 4, 'k-steel') + sedan('k-car2', 20, 38) + sedan('k-car3', 92, 38);
    return R(10, 92, 156, 4, 'k-steel') + each([12, 80, 150], function (x) { return R(x, 60, 4, 34, 'k-steel'); }) + upper + sedan('k-car3', 20, 70) + sedan('k-car2', 92, 70) +
      cab(166, 58, 'k-red') + chassis(10, 222) + wheel(36, 115, 12) + wheel(62, 115, 12) + wheel(132, 115, 12) + wheel(196, 115, 12);
  } };
  V.tow = { g: 128, scene: 'road', crop: [20, 40, 130], draw: function (work) {
    return R(60, 80, 106, 28, 'k-white', 3) + R(60, 80, 106, 6, 'k-orange') + R(140, 64, 24, 16, 'k-amber', 3) +
      (work ? PL('70,80 30,58 20,86', 's-boom') + rot(-14, 2, 104, sedan('k-car3', -40, 82)) : PL('70,80 40,66 40,96', 's-boom')) +
      cab(166, 58, 'k-white') + chassis(56, 222) + wheel(96, 115, 13) + wheel(196, 115, 13);
  } };
  V.trailer = { g: 128, scene: 'portland', crop: [150, 40, 90], draw: function (work) {
    return R(4, 50, 160, 54, work ? 'k-container' : 'k-container2', 2) + each([20, 40, 60, 80, 100, 120, 140], function (x) { return R(x, 54, 3, 46, 'k-cshade'); }) +
      R(4, 104, 166, 4, 'k-dark') + cab(172, 52, 'k-blue') + R(160, 108, 62, 6, 'k-dark') + wheel(20, 115, 12) + wheel(46, 115, 12) + wheel(72, 115, 12) + wheel(184, 115, 12) + wheel(210, 115, 12);
  } };
  V.motorcycle = { g: 128, scene: 'road', crop: [100, 40, 120], draw: function (work) {
    return (work ? speed(30, 76) : '') + wheel(60, 108, 19) + wheel(178, 108, 19) + P('M60 108 L96 80 H150 L178 108', 's-darkline') +
      P('M90 80 Q96 64 120 64 H146 Q160 64 162 76 L146 84 H100 Z', 'k-moto') + R(96, 58, 34, 8, 'k-dark', 4) + L(160, 62, 174, 46, 's-darkline') + L(166, 46, 180, 48, 's-darkline') +
      C(176, 62, 5, 'k-yellow') + R(98, 84, 34, 18, 'k-steel', 4) + R(54, 92, 40, 5, 'k-steel', 2);
  } };
  V.bicycle = { g: 136, scene: 'park', crop: [120, 30, 100], draw: function (work) {
    var spokes = '';
    [66, 176].forEach(function (cx) {
      for (var a = 0; a < 6; a++) {
        var r = a * Math.PI / 6, dx = Math.round(Math.cos(r) * 27), dy = Math.round(Math.sin(r) * 27);
        spokes += L(cx - dx, 104 - dy, cx + dx, 104 + dy, 's-spoke');
      }
    });
    return (work ? speed(30, 60) : '') + spokes + C(66, 104, 30, 's-tire') + C(176, 104, 30, 's-tire') +
      PL('66,104 112,104 100,60 66,104', 's-frame') + PL('100,60 156,60 112,104', 's-frame') + L(156, 60, 176, 104, 's-frame') +
      L(100, 60, 98, 52, 's-dark') + R(84, 46, 28, 7, 'k-dark', 3) + PL('156,60 160,44 176,44', 's-dark') + C(168, 40, 5, 'k-gold') +
      C(112, 104, 7, 'k-dark') + C(66, 104, 4, 'k-hub') + C(176, 104, 4, 'k-hub');
  } };

  V.excavator = { g: 128, scene: 'site', crop: [110, 4, 130], draw: function (work) {
    var arm = work ? P('M140 70 L176 26 L214 70', 's-boomY') + G('206,70 226,70 220,92 198,84', 'k-dark') : P('M140 70 L184 30 L214 80', 's-boomY') + G('204,78 226,80 222,102 200,96', 'k-dark');
    return crawler(30, 100, 140, 26) + R(40, 66, 110, 34, 'k-yellow', 4) + R(110, 42, 40, 38, 'k-yellow', 4) + R(116, 48, 28, 22, 'k-glass', 2) + R(40, 56, 20, 12, 'k-dark', 2) + arm;
  } };
  V.bulldozer = { g: 128, scene: 'site', crop: [130, 30, 110], draw: function (work) {
    return (work ? P('M200 126 Q222 96 240 126 Z', 'k-dirt') : '') + crawler(24, 100, 150, 26) + R(40, 66, 110, 34, 'k-yellow', 4) + R(60, 36, 56, 32, 'k-yellow', 4) + R(66, 42, 44, 20, 'k-glass', 2) +
      R(128, 52, 6, 16, 'k-dark') + L(150, 86, 186, 96, 's-boomY') + P('M186 62 Q200 92 186 126 H198 Q212 92 198 62 Z', 'k-dark');
  } };
  V.loader = { g: 128, scene: 'site', crop: [130, 20, 110], draw: function (work) {
    var bucket = work ? P('M150 70 L190 40', 's-boomY') + P('M182 24 H214 L218 52 H190 Z', 'k-dark') + E(200, 24, 14, 6, 'k-gravel2') : P('M150 80 L188 96', 's-boomY') + P('M186 82 H222 L220 116 H190 Z', 'k-dark');
    return R(30, 70, 70, 36, 'k-yellow', 4) + R(100, 64, 60, 42, 'k-yellow', 4) + R(110, 36, 42, 30, 'k-yellow', 4) + R(116, 42, 30, 20, 'k-glass', 2) + bucket + wheel(60, 108, 20) + wheel(140, 108, 20);
  } };
  V.dump = { g: 128, scene: 'site', crop: [120, 40, 120], draw: function (work) {
    var bed = work ? rot(-30, 30, 104, R(20, 60, 140, 44, 'k-dumpbed', 3) + R(24, 52, 132, 10, 'k-dirt', 4)) + G('8,96 -10,126 30,126', 'k-dirt') : R(20, 60, 140, 44, 'k-dumpbed', 3) + R(24, 52, 132, 10, 'k-dirt', 4);
    return bed + cab(166, 56, 'k-dumpcab') + chassis(16, 222) + wheel(48, 115, 13) + wheel(80, 115, 13) + wheel(196, 115, 13);
  } };
  V.crane = { g: 128, scene: 'site', crop: [90, 40, 130], draw: function (work) {
    var boom = work ? rot(-40, 120, 70, R(120, 64, 110, 10, 'k-yellow', 3) + R(120, 64, 70, 10, 'k-craneboom', 3)) + L(204, 0, 204, 60, 's-wire') + R(180, 60, 48, 8, 'k-red')
      : R(40, 58, 170, 10, 'k-yellow', 3) + L(206, 68, 206, 80, 's-wire') + R(200, 80, 12, 6, 'k-dark');
    return R(20, 74, 190, 32, 'k-white', 6) + R(120, 54, 40, 24, 'k-white', 4) + R(126, 58, 26, 14, 'k-glass', 2) + boom +
      (work ? R(26, 106, 6, 20, 'k-steel') + R(20, 124, 18, 4, 'k-dark') + R(196, 106, 6, 20, 'k-steel') + R(190, 124, 18, 4, 'k-dark') : '') +
      wheel(50, 110, 16) + wheel(90, 110, 16) + wheel(150, 110, 16) + wheel(190, 110, 16);
  } };
  V.mixer = { g: 128, scene: 'site', crop: [10, 30, 140], draw: function (work) {
    return rot(-12, 90, 80, E(90, 80, 74, 30, 'k-white') + each([50, 75, 100, 125], function (x) { return P('M' + x + ' 52 Q' + (x + 16) + ' 80 ' + x + ' 108', 's-drumstripe'); })) +
      R(150, 62, 14, 40, 'k-steel') + R(14, 70, 12, 14, 'k-steel', 2) + (work ? G('14,80 -6,96 2,100 20,86', 'k-steel') + P('M0 98 Q-4 110 2 126', 's-concrete') : '') +
      cab(166, 56, 'k-white') + chassis(20, 222) + wheel(48, 115, 13) + wheel(80, 115, 13) + wheel(196, 115, 13);
  } };
  V.roller = { g: 128, scene: 'road', crop: [130, 30, 110], draw: function (work) {
    return (work ? R(0, 126, W, 24, 'k-asphalt') + each([[30, 120], [60, 114], [90, 120]], function (p) { return E(p[0], p[1], 8, 4, 'k-steam'); }) : '') +
      R(40, 70, 120, 36, 'k-yellow', 6) + R(80, 30, 4, 40, 'k-dark') + R(140, 30, 4, 40, 'k-dark') + R(72, 26, 80, 6, 'k-dark', 2) + R(98, 50, 30, 20, 'k-yellow', 3) +
      C(186, 100, 26, 'k-steel') + C(186, 100, 20, 'k-silver') + R(160, 82, 30, 6, 'k-yellow') + wheel(64, 108, 18);
  } };
  V.forklift = { g: 128, scene: 'warehouse', crop: [120, 10, 120], draw: function (work) {
    var forks = work ? R(176, 50, 44, 6, 'k-dark') + R(176, 26, 40, 24, 'k-cardboard') + R(174, 48, 4, 6, 'k-wood') : R(176, 104, 44, 6, 'k-dark');
    return R(166, 20, 8, 96, 'k-steel') + R(172, 20, 4, 96, 'k-dark') + forks + R(60, 66, 110, 40, 'k-forkbody', 6) + R(40, 80, 30, 26, 'k-dark', 4) +
      PL('80,66 90,30 150,30 160,66', 's-darkline') + L(80, 30, 160, 30, 's-darkline') + R(110, 50, 20, 6, 'k-dark', 2) + C(128, 26, 4, 'k-amber') + wheel(80, 112, 14) + wheel(150, 112, 14);
  } };
  V.concretepump = { g: 128, scene: 'site', crop: [40, 26, 140], draw: function (work) {
    var boom = work ? PL('120,60 90,20 160,8 210,40', 's-boomPump') + L(210, 40, 214, 70, 's-hosegray') : PL('40,56 150,52 40,46 140,42', 's-boomPump');
    return R(20, 66, 146, 40, 'k-white', 4) + R(110, 52, 24, 16, 'k-orange', 3) + boom + R(10, 74, 16, 22, 'k-steel', 2) + cab(166, 58, 'k-white') + chassis(16, 222) +
      (work ? R(36, 106, 6, 20, 'k-steel') + R(30, 124, 18, 4, 'k-dark') + R(140, 106, 6, 20, 'k-steel') + R(134, 124, 18, 4, 'k-dark') : '') + wheel(52, 115, 13) + wheel(84, 115, 13) + wheel(196, 115, 13);
  } };
  V.tractor = { g: 128, scene: 'field', crop: [30, 20, 130], draw: function (work) {
    return (work ? R(0, 92, 44, 24, 'k-steel', 3) + L(44, 100, 64, 96, 's-darkline') + each([[8, 122], [20, 118], [34, 124]], function (p) { return C(p[0], p[1], 4, 'k-soil'); }) : '') +
      R(60, 30, 66, 6, 'k-tractor', 2) + R(64, 34, 4, 40, 'k-dark') + R(120, 34, 4, 40, 'k-dark') + R(68, 38, 52, 32, 'k-glass', 2) +
      R(60, 70, 150, 30, 'k-tractor', 6) + R(160, 52, 6, 20, 'k-dark') + C(208, 84, 3, 'k-yellow') + wheel(88, 98, 30) + wheel(184, 110, 16);
  } };
  V.combine = { g: 128, scene: 'rice', crop: [150, 50, 90], draw: function (work) {
    return crawler(40, 104, 130, 22) + R(40, 54, 130, 50, 'k-combine', 6) + R(52, 30, 50, 26, 'k-combine', 4) + R(122, 40, 40, 26, 'k-combine', 4) + R(128, 44, 28, 16, 'k-glass', 2) +
      PL('70,30 40,20 18,30', 's-auger2') + G('170,90 214,82 236,118 196,122', 'k-red') + each([200, 210, 220], function (x) { return L(x, 86, x + 10, 118, 's-darkline'); }) +
      (work ? each([[60, 50], [80, 48], [70, 44]], function (p) { return C(p[0], p[1] - 22, 4, 'k-gold'); }) + L(240, 100, 220, 100, 's-motion') : '');
  } };
  V.riceplanter = { g: 128, scene: 'paddy', crop: [10, 30, 130], draw: function (work) {
    return rot(-30, 70, 80, R(20, 60, 90, 30, 'k-steel', 3) + each([26, 46, 66, 86], function (x) { return R(x, 52, 16, 10, 'k-seedtray', 2); })) +
      R(80, 70, 100, 30, 'k-white', 6) + R(80, 82, 100, 5, 'k-red') + R(120, 44, 10, 28, 'k-dark') + R(110, 40, 30, 6, 'k-dark', 2) + L(150, 66, 168, 48, 's-darkline') + L(162, 48, 176, 50, 's-darkline') +
      (work ? each([30, 46, 62], function (x) { return L(x, 126, x, 116, 's-seedling'); }) : '') + wheel(100, 108, 18) + wheel(170, 112, 13);
  } };

  V.train = { g: 124, scene: 'station', crop: [130, 20, 110], draw: function (work) {
    return wire(22) + PL('80,46 96,28 112,46', 's-dark') + L(82, 26, 110, 26, 's-dark') +
      P('M10 46 H196 Q214 46 220 64 L226 100 Q228 112 216 112 H10 Z', 'k-silver') + R(10, 88, 216, 8, 'k-green') +
      R(20, 58, 26, 22, 'k-glass', 2) + R(56, 58, 26, 22, 'k-glass', 2) + R(92, 58, 26, 22, 'k-glass', 2) + R(158, 54, 26, 56, 'k-door', 2) + R(164, 60, 14, 22, 'k-glass', 2) +
      G('198,54 212,54 220,80 198,80', 'k-glass') + C(220, 96, 3, 'k-yellow') + (work ? G('222,94 240,86 240,104', 'k-beam') : '') +
      R(26, 112, 50, 6, 'k-dark') + R(150, 112, 50, 6, 'k-dark') + wheel(36, 118, 7) + wheel(64, 118, 7) + wheel(160, 118, 7) + wheel(188, 118, 7) + (work ? '' : rails(124));
  } };
  V.shinkansen = { g: 124, scene: 'rail', crop: [140, 40, 100], draw: function (work) {
    return (work ? speed(30, 60) + speed(20, 90) : '') + wire(22) + PL('70,52 82,36 94,52', 's-dark') + L(72, 34, 92, 34, 's-dark') +
      P('M0 52 H140 Q190 52 220 84 Q234 98 230 110 H0 Z', 'k-white') + P('M0 94 H226 Q232 100 230 104 H0 Z', 'k-blue') + R(0, 98, 230, 3, 'k-white') +
      each([10, 34, 58, 82, 106], function (x) { return R(x, 66, 16, 12, 'k-glass', 2); }) + P('M168 62 Q190 62 204 76 H170 Z', 'k-glass') +
      R(0, 110, 230, 6, 'k-dark') + wheel(30, 118, 6) + wheel(54, 118, 6) + wheel(160, 118, 6) + wheel(184, 118, 6) + (work ? '' : rails(124));
  } };
  V.tram = { g: 122, scene: 'city', crop: [130, 6, 100], draw: function (work) {
    return wire(12) + (work ? '' : R(0, 122, W, 18, 'k-road') + R(0, 122, W, 3, 'k-steel') + R(0, 136, W, 2, 'k-white')) + (work ? R(0, 122, W, 3, 'k-steel') : '') +
      PL('110,38 124,24 112,14', 's-dark') + L(100, 14, 124, 14, 's-dark') + R(44, 36, 152, 8, 'k-green', 3) +
      P('M40 52 Q40 44 48 44 H192 Q200 44 200 52 V112 H40 Z', 'k-cream') + R(40, 86, 160, 26, 'k-green') +
      each([52, 82, 112, 142, 172], function (x) { return R(x, 54, 22, 22, 'k-glass', 2); }) + C(196, 48, 4, 'k-gold') + (work ? rays(196, 48, 6) : '') + wheel(72, 116, 8) + wheel(168, 116, 8);
  } };
  V.steam = { g: 128, scene: 'mountain', crop: [130, 0, 110], draw: function (work) {
    var smoke = work ? C(190, 18, 14, 'k-smoke') + C(160, 8, 16, 'k-smoke') + C(126, 10, 12, 'k-smoke') + C(96, 16, 10, 'k-smoke') + E(150, 120, 18, 6, 'k-steam') + E(70, 122, 14, 5, 'k-steam')
      : C(184, 22, 10, 'k-smoke') + C(164, 12, 12, 'k-smoke') + C(140, 9, 9, 'k-smoke');
    return (work ? '' : rails(128)) + (work ? R(0, 128, W, 4, 'k-steel') : '') + smoke + R(176, 34, 14, 24, 'k-black') + R(172, 30, 22, 6, 'k-black', 2) + P('M130 56 Q130 44 142 44 Q154 44 154 56 Z', 'k-black') +
      R(78, 56, 120, 40, 'k-black', 18) + R(186, 56, 16, 40, 'k-dark', 6) + C(202, 64, 5, 'k-yellow') +
      R(28, 44, 56, 62, 'k-black') + R(22, 38, 68, 8, 'k-black', 3) + R(40, 54, 22, 20, 'k-lamp', 2) + R(28, 96, 176, 10, 'k-red') +
      C(92, 112, 16, 'k-red') + C(128, 112, 16, 'k-red') + C(164, 112, 16, 'k-red') + C(92, 112, 5, 'k-dark') + C(128, 112, 5, 'k-dark') + C(164, 112, 5, 'k-dark') +
      R(88, 109, 80, 5, 'k-steel', 2) + wheel(50, 120, 8) + wheel(196, 120, 8);
  } };
  V.dieselloco = { g: 124, scene: 'rail', crop: [90, 30, 110], draw: function (work) {
    return (work ? R(-40, 60, 70, 46, 'k-freight', 2) + R(30, 96, 14, 4, 'k-dark') : '') +
      R(40, 66, 66, 40, 'k-dl', 4) + R(140, 66, 66, 40, 'k-dl', 4) + R(100, 44, 46, 62, 'k-dl', 4) + R(106, 50, 34, 18, 'k-glass', 2) + R(40, 92, 166, 6, 'k-white') +
      each([52, 70, 152, 170, 188], function (x) { return R(x, 72, 10, 14, 'k-dldark', 1); }) + C(204, 76, 3, 'k-yellow') + (work ? E(92, 38, 10, 5, 'k-smoke') : '') +
      R(46, 106, 60, 8, 'k-dark') + R(140, 106, 60, 8, 'k-dark') + wheel(60, 116, 8) + wheel(88, 116, 8) + wheel(158, 116, 8) + wheel(186, 116, 8) + (work ? rails(124) : rails(124));
  } };
  V.eloco = { g: 124, scene: 'rail', crop: [120, 6, 120], draw: function (work) {
    return wire(14) + PL('70,40 84,18 98,40', 's-dark') + L(72, 16, 96, 16, 's-dark') + PL('150,40 164,18 178,40', 's-dark') + L(152, 16, 176, 16, 's-dark') +
      (work ? R(-40, 70, 80, 30, 'k-container', 2) + R(-40, 100, 80, 6, 'k-dark') : '') +
      P('M40 52 Q40 40 52 40 H212 Q222 40 224 52 L228 106 H40 Z', 'k-ef') + R(40, 86, 188, 8, 'k-white') + R(204, 54, 20, 22, 'k-glass', 2) + R(44, 54, 18, 22, 'k-glass', 2) +
      each([80, 104, 128, 152, 176], function (x) { return R(x, 58, 14, 16, 'k-efdark', 1); }) + C(222, 96, 3, 'k-yellow') +
      R(52, 106, 70, 8, 'k-dark') + R(148, 106, 70, 8, 'k-dark') + wheel(64, 116, 8) + wheel(88, 116, 8) + wheel(112, 116, 8) + wheel(160, 116, 8) + wheel(184, 116, 8) + wheel(208, 116, 8) + rails(124);
  } };
  V.monorail = { g: 140, scene: 'city', crop: [130, 20, 110], draw: function (work) {
    return R(0, 92, W, 16, 'k-concrete') + R(96, 108, 28, 42, 'k-concrete') + R(86, 140, 48, 6, 'k-steel') +
      P('M12 46 Q12 34 26 34 H196 Q224 34 228 62 L230 88 H12 Z', 'k-mono') + R(12, 70, 218, 8, 'k-blue') + each([24, 60, 96, 132], function (x) { return R(x, 44, 26, 20, 'k-glass', 3); }) +
      P('M196 42 Q218 42 222 62 H196 Z', 'k-glass') + R(20, 86, 60, 12, 'k-dark', 3) + R(150, 86, 60, 12, 'k-dark', 3) + (work ? speed(10, 50) + E(170, 140, 30, 6, 'k-car2') : '');
  } };
  V.cablecar = { g: 128, scene: 'mountain', crop: [110, 20, 120], draw: function (work) {
    var car = P('M40 102 L40 70 L80 70 L80 56 L120 56 L120 42 L160 42 L160 28 L200 28 V102 Z', 'k-cable') + each([46, 86, 126, 166], function (x, i) { return R(x, 74 - i * 14, 26, 18, 'k-glass', 2); }) +
      R(40, 88, 160, 4, 'k-white') + R(40, 102, 160, 6, 'k-dark') + wheel(64, 112, 8) + wheel(176, 112, 8) + C(196, 34, 3, 'k-yellow');
    return work ? rot(-14, 120, 100, car + R(-20, 120, 280, 4, 'k-steel') + L(200, 106, 260, 106, 's-wire')) : car + R(10, 120, 220, 4, 'k-steel') + L(200, 106, 236, 106, 's-wire');
  } };

  V.airplane = { g: 150, scene: 'sky', crop: [130, 50, 110], draw: function (work) {
    var plane = P('M30 64 L16 28 H36 L68 64 Z', 'k-blue') + P('M20 76 Q20 66 34 64 H186 Q214 64 228 76 Q214 88 186 88 H34 Q20 86 20 76 Z', 'k-body') + P('M204 68 Q214 70 220 74 H204 Z', 'k-glass') +
      each([52, 66, 80, 94, 108, 122, 136, 150, 164, 178], function (x) { return C(x, 73, 2.5, 'k-glass'); }) + R(34, 80, 152, 3, 'k-blue') + P('M96 82 L128 82 L96 122 H82 Z', 'k-wing') + R(102, 92, 26, 10, 'k-gray', 5);
    return work ? rot(-14, 120, 76, plane) + speed(10, 110) : E(52, 122, 34, 10, 'k-cloud') + E(190, 30, 30, 9, 'k-cloud') + plane;
  } };
  V.smallplane = { g: 117, scene: 'sky', crop: [150, 40, 90], draw: function (work) {
    return R(70, 52, 110, 6, 'k-white', 3) + P('M40 76 Q40 66 54 64 H170 Q196 64 206 78 Q196 90 170 90 H60 Q40 90 40 76 Z', 'k-white') + R(54, 80, 150, 4, 'k-red') +
      P('M50 66 L30 40 H44 L70 64 Z', 'k-red') + G('140,58 166,64 172,74 140,74', 'k-glass') + R(206, 70, 6, 14, 'k-dark', 2) +
      (work ? E(214, 77, 4, 26, 'k-blur') : R(210, 54, 4, 46, 'k-dark', 2)) + L(150, 90, 150, 110, 's-dark') + C(150, 112, 5, 'k-tire') + (work ? '' : C(190, 108, 4, 'k-tire') + L(190, 88, 190, 104, 's-dark'));
  } };
  V.helicopter = { g: 132, scene: 'sky', crop: [130, 36, 110], draw: function (work) {
    var body = R(30, 28, 180, 4, 'k-dark', 2) + R(118, 30, 6, 16, 'k-dark') + P('M86 60 L20 62 V70 L86 76 Z', 'k-orange') + P('M18 50 L30 50 L28 72 H18 Z', 'k-orange') + C(23, 58, 12, 'k-blur') +
      P('M80 66 Q80 44 110 44 H150 Q186 44 198 70 Q200 88 176 90 H96 Q80 90 80 66 Z', 'k-orange') + P('M160 50 Q186 52 194 72 H160 Z', 'k-glass') + R(112, 54, 30, 18, 'k-glass', 4) + R(84, 78, 112, 4, 'k-white') +
      L(100, 90, 104, 106, 's-dark') + L(170, 90, 166, 106, 's-dark') + P('M84 106 H188 Q196 106 198 100', 's-skid');
    return work ? rot(6, 120, 60, body + E(120, 30, 96, 6, 'k-blur')) : body;
  } };
  V.ship = { g: 112, water: true, scene: 'sea', crop: [130, 0, 100], draw: function (work) {
    return P('M10 76 H232 L214 116 H28 Z', 'k-navy') + each([44, 66, 88, 110, 132, 154, 176, 198], function (x) { return C(x, 94, 3, 'k-white'); }) +
      R(50, 50, 150, 26, 'k-body') + each([58, 74, 90, 106, 122, 138, 154, 170, 186], function (x) { return R(x, 56, 10, 8, 'k-glass', 1); }) +
      R(80, 32, 90, 20, 'k-body') + R(88, 38, 74, 8, 'k-glass', 1) + P('M146 32 L150 12 H172 L174 32 Z', 'k-red') + R(150, 12, 22, 5, 'k-black') +
      (work ? E(184, 6, 10, 5, 'k-steam') + E(196, 2, 7, 4, 'k-steam') + P('M30 30 q5 -5 10 0 q5 -5 10 0', 's-gull') + P('M60 18 q4 -4 8 0 q4 -4 8 0', 's-gull') : '');
  } };
  V.container = { g: 112, water: true, scene: 'port', crop: [90, 20, 140], draw: function (work) {
    var boxes = '', cs = ['k-container', 'k-container2', 'k-green', 'k-blue'];
    for (var col = 0; col < 7; col++) for (var row = 0; row < (col % 2 ? 3 : 2); row++) boxes += R(14 + col * 22, 68 - row * 14, 20, 12, cs[(col + row) % 4]);
    return P('M2 80 H226 L212 116 H18 Z', 'k-navy') + R(2, 106, 210, 6, 'k-red') + boxes + R(176, 40, 34, 40, 'k-body') + R(180, 46, 26, 6, 'k-glass', 1) + R(190, 26, 10, 14, 'k-body') +
      (work ? L(160, 30, 160, 40, 's-wire') + R(150, 40, 20, 12, 'k-container') : '');
  } };
  V.fishing = { g: 112, water: true, scene: 'nightsea', crop: [60, 20, 120], draw: function (work) {
    return P('M10 84 H220 L230 76 L210 116 H30 Z', 'k-white') + R(10, 84, 220, 5, 'k-blue') + R(120, 54, 50, 30, 'k-white', 3) + R(126, 60, 38, 10, 'k-glass', 1) + L(70, 84, 70, 30, 's-dark') +
      L(40, 40, 200, 40, 's-wire') + each([50, 80, 110, 150, 180], function (x) { return C(x, 44, work ? 6 : 4, 'k-lamp') + (work ? C(x, 44, 12, 'k-glow') : ''); }) + R(176, 60, 4, 24, 'k-dark');
  } };
  V.tug = { g: 112, water: true, scene: 'sea', crop: [130, 30, 110], draw: function (work) {
    return (work ? P('M0 50 H40 L36 116 H0 Z', 'k-navy2') + R(0, 44, 40, 6, 'k-white') : '') +
      P('M50 82 H226 Q234 82 228 96 L212 116 H62 Z', 'k-tug') + R(50, 78, 178, 6, 'k-dark') + each([58, 80], function (x) { return C(x, 96, 7, 'k-tire'); }) + R(224, 84, 8, 22, 'k-tire', 4) +
      R(110, 50, 60, 30, 'k-white', 3) + R(116, 56, 48, 10, 'k-glass', 1) + R(130, 34, 24, 16, 'k-white', 2) + R(160, 30, 10, 20, 'k-dark');
  } };

  /* 仲間の目印（仲間の絞りこみボタンなどに使う）。サイレン灯・標識・三角コーン・線路・波の形 */
  var EMBLEM = {
    kinkyu: function () {
      return R(70, 108, 100, 14, 'k-dark', 4) + P('M84 108 V84 Q84 52 120 52 Q156 52 156 84 V108 Z', 'k-light') +
        P('M100 92 Q100 68 118 66', 's-shine') + L(120, 24, 120, 38, 's-ray') + L(70, 42, 80, 52, 's-ray') + L(170, 42, 160, 52, 's-ray');
    },
    machi: function () {
      return R(116, 70, 8, 60, 'k-steel') + C(120, 56, 34, 'k-blue') + P('M104 62 H136 L128 50 H112 Z', 'k-white') + C(110, 66, 5, 'k-white') + C(130, 66, 5, 'k-white');
    },
    koji: function () {
      return R(70, 118, 100, 10, 'k-orange', 3) + P('M106 30 H134 L156 118 H84 Z', 'k-orange') + P('M100 54 H140 L145 74 H95 Z', 'k-white') + P('M91 90 H149 L154 108 H86 Z', 'k-white');
    },
    senro: function () {
      return each([40, 66, 92, 118, 144, 170, 196], function (x) { return R(x - 4, 50, 12, 76, 'k-wood', 2); }) + R(20, 66, 200, 7, 'k-steel') + R(20, 104, 200, 7, 'k-steel');
    },
    soraumi: function () {
      return E(150, 44, 40, 14, 'k-cloud') + C(70, 44, 16, 'k-yellow') + R(0, 92, W, 58, 'k-sea') + P('M0 96 Q20 86 40 96 T80 96 T120 96 T160 96 T200 96 T240 96', 's-wave');
    }
  };

  var VIEWS = ['よこから', 'はたらく場面', 'アップ'];

  function wrap(inner, viewBox, label, cls) {
    var a11y = label ? ' role="img" aria-label="' + String(label).replace(/[&<>"]/g, '') + '"' : ' aria-hidden="true"';
    return '<svg class="pic' + (cls ? ' ' + cls : '') + '" viewBox="' + viewBox + '" xmlns="http://www.w3.org/2000/svg"' + a11y + ' focusable="false">' + inner + '</svg>';
  }

  /* id の乗り物のイラスト。view は 0 よこから・1 はたらく場面・2 アップ。
     label を渡すと読み上げ用の名前になり、渡さないと飾りとして読み上げない */
  function svg(id, label, view) {
    var v = V[id];
    if (!v) return '';
    view = view || 0;
    var full = '0 0 ' + W + ' ' + H;
    if (view === 1) {
      var bg = SCENES[v.scene] ? SCENES[v.scene](v.g) : '';
      return wrap('<clipPath id="kc-' + id + '"><rect width="' + W + '" height="' + H + '"/></clipPath><g clip-path="url(#kc-' + id + ')">' + bg + v.draw(true) + (v.water ? waterline() : '') + '</g>', full, label, 'is-scene');
    }
    var plain = v.water ? v.draw(false) + waterline() : (v.g < H ? ground(v.g) : '') + v.draw(false);
    if (view === 2) {
      var c = v.crop, h = Math.round(c[2] * H / W);
      return wrap('<rect x="-20" y="-20" width="' + (W + 40) + '" height="' + (H + 40) + '" class="k-zoombg"/>' + plain, c[0] + ' ' + c[1] + ' ' + c[2] + ' ' + h, label, 'is-zoom');
    }
    return wrap(plain, full, label);
  }

  function emblem(groupId) {
    var draw = EMBLEM[groupId];
    return draw ? wrap(draw(), '0 0 ' + W + ' ' + H, '', 'emblem') : '';
  }

  var api = { W: W, H: H, VIEWS: VIEWS, ids: Object.keys(V), scenes: Object.keys(SCENES), groups: Object.keys(EMBLEM), meta: V, svg: svg, emblem: emblem };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.KikiPictures = api;
})(typeof window !== 'undefined' ? window : this);
