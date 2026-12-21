/* キキワケ号の乗り物の絵（はじめの12台ぶん）と、仲間の目印。横から見た姿を、四角・円・折れ線だけの SVG で描く（すべてこのアプリ用の描きおろし）。
   色は class 名だけを付け、実際の色は style.css の :root の変数で決める。
   白い車体（k-body）は細い縁取りを付ける。背景の生成りの紙と白が近く、縁がないと形が消えるため。
   画面からは window.KikiPictures、テストからは require で使う。
   実在の会社のロゴ・塗装・赤十字の印は描かない（赤十字は法律で使える場面が決まっているため） */
(function (root) {
  'use strict';

  var W = 240, H = 150;

  function rect(x, y, w, h, cls, rx) { return '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '"' + (rx ? ' rx="' + rx + '"' : '') + ' class="' + cls + '"/>'; }
  function circle(cx, cy, r, cls) { return '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" class="' + cls + '"/>'; }
  function path(d, cls) { return '<path d="' + d + '" class="' + cls + '"/>'; }
  function poly(pts, cls) { return '<polygon points="' + pts + '" class="' + cls + '"/>'; }
  function line(x1, y1, x2, y2, cls) { return '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '" class="' + cls + '"/>'; }
  function wheel(cx, cy, r) { return circle(cx, cy, r, 'k-tire') + circle(cx, cy, Math.round(r * 0.45), 'k-hub'); }
  function ground(y) { return line(4, y, W - 4, y, 's-ground'); }
  function rails(y) { return rect(0, y, W, 4, 'k-steel') + [12, 44, 76, 108, 140, 172, 204].map(function (x) { return rect(x, y + 4, 20, 4, 'k-wood'); }).join(''); }
  function wire(y) { return line(0, y, W, y, 's-wire'); }

  var DRAW = {
    ambulance: function () {
      return ground(130) +
        rect(150, 30, 30, 9, 'k-light', 3) +
        path('M22 50 Q22 40 32 40 H180 L214 72 Q222 76 222 86 V108 Q222 114 216 114 H28 Q22 114 22 108 Z', 'k-body') +
        rect(22, 86, 199, 10, 'k-red') +
        poly('184,46 210,72 184,72', 'k-glass') + rect(140, 48, 36, 22, 'k-glass', 3) +
        '<text x="62" y="78" class="k-text-red">救急</text>' +
        wheel(64, 114, 16) + wheel(182, 114, 16);
    },
    firetruck: function () {
      var rungs = '';
      for (var x = 26; x < 176; x += 14) rungs += rect(x, 40, 3, 11, 'k-steel');
      return ground(130) +
        rect(20, 56, 150, 56, 'k-red', 4) +
        rect(30, 64, 36, 34, 'k-shade', 3) + rect(72, 64, 36, 34, 'k-shade', 3) + rect(114, 64, 36, 34, 'k-shade', 3) +
        path('M168 54 H196 L220 80 V112 H168 Z', 'k-red') +
        poly('174,60 194,60 212,80 174,80', 'k-glass') +
        rect(178, 46, 18, 8, 'k-light', 3) +
        rect(18, 40, 160, 3, 'k-steel') + rect(18, 48, 160, 3, 'k-steel') + rungs +
        rect(20, 100, 200, 5, 'k-white') +
        circle(212, 92, 6, 'k-gold') +
        wheel(56, 114, 15) + wheel(112, 114, 15) + wheel(194, 114, 15);
    },
    police: function () {
      return ground(126) +
        rect(116, 42, 40, 8, 'k-light', 3) +
        path('M18 88 Q18 80 28 78 L72 76 L100 54 Q104 50 112 50 H160 Q168 50 174 56 L196 76 L216 80 Q224 82 224 92 V104 Q224 110 218 110 H24 Q18 110 18 104 Z', 'k-body') +
        path('M18 92 H224 V104 Q224 110 218 110 H24 Q18 110 18 104 Z', 'k-black') +
        poly('108,56 134,56 134,75 86,75', 'k-glass') + poly('140,56 166,56 186,75 140,75', 'k-glass') +
        rect(212, 84, 8, 5, 'k-yellow', 2) +
        wheel(62, 110, 15) + wheel(182, 110, 15);
    },
    car: function () {
      return ground(126) +
        path('M24 96 Q24 84 36 82 L70 78 L96 56 Q100 52 108 52 H150 Q160 52 166 60 L184 80 L210 84 Q222 86 222 98 V104 Q222 110 216 110 H30 Q24 110 24 104 Z', 'k-blue') +
        poly('104,60 130,60 130,78 84,78', 'k-glass') + poly('136,60 160,60 176,78 136,78', 'k-glass') +
        circle(214, 92, 4, 'k-yellow') + rect(24, 88, 5, 8, 'k-light', 1) +
        wheel(66, 110, 15) + wheel(182, 110, 15);
    },
    truck: function () {
      return ground(130) +
        rect(16, 36, 150, 72, 'k-gray', 3) + rect(16, 92, 150, 6, 'k-green') +
        path('M168 52 H196 Q204 52 208 60 L222 84 V112 H168 Z', 'k-orange') +
        poly('174,58 196,58 210,82 174,82', 'k-glass') +
        rect(16, 108, 206, 6, 'k-dark') +
        wheel(50, 116, 14) + wheel(84, 116, 14) + wheel(194, 116, 14);
    },
    bicycle: function () {
      var spokes = '';
      [66, 176].forEach(function (cx) {
        for (var a = 0; a < 6; a++) {
          var r = a * Math.PI / 6, dx = Math.round(Math.cos(r) * 27), dy = Math.round(Math.sin(r) * 27);
          spokes += line(cx - dx, 104 - dy, cx + dx, 104 + dy, 's-spoke');
        }
      });
      return ground(136) + spokes +
        circle(66, 104, 30, 's-tire') + circle(176, 104, 30, 's-tire') +
        '<polyline points="66,104 112,104 100,60 66,104" class="s-frame"/>' +
        '<polyline points="100,60 156,60 112,104" class="s-frame"/>' +
        line(156, 60, 176, 104, 's-frame') +
        line(100, 60, 98, 52, 's-dark') + rect(84, 46, 28, 7, 'k-dark', 3) +
        '<polyline points="156,60 160,44 176,44" class="s-dark"/>' + circle(168, 40, 5, 'k-gold') +
        circle(112, 104, 7, 'k-dark') + circle(66, 104, 4, 'k-hub') + circle(176, 104, 4, 'k-hub');
    },
    train: function () {
      return wire(22) + rails(124) +
        '<polyline points="80,46 96,28 112,46" class="s-dark"/>' + line(82, 26, 110, 26, 's-dark') +
        path('M10 46 H196 Q214 46 220 64 L226 100 Q228 112 216 112 H10 Z', 'k-silver') +
        rect(10, 88, 216, 8, 'k-green') +
        rect(20, 58, 26, 22, 'k-glass', 2) + rect(56, 58, 26, 22, 'k-glass', 2) + rect(92, 58, 26, 22, 'k-glass', 2) +
        rect(158, 54, 26, 56, 'k-door', 2) + rect(164, 60, 14, 22, 'k-glass', 2) +
        poly('198,54 212,54 220,80 198,80', 'k-glass') +
        rect(26, 112, 50, 6, 'k-dark') + rect(150, 112, 50, 6, 'k-dark') +
        wheel(36, 118, 7) + wheel(64, 118, 7) + wheel(160, 118, 7) + wheel(188, 118, 7);
    },
    tram: function () {
      return wire(12) + rect(0, 122, W, 18, 'k-road') + rect(0, 122, W, 3, 'k-steel') + rect(0, 136, W, 2, 'k-white') +
        '<polyline points="110,38 124,24 112,14" class="s-dark"/>' + line(100, 14, 124, 14, 's-dark') +
        rect(44, 36, 152, 8, 'k-green', 3) +
        path('M40 52 Q40 44 48 44 H192 Q200 44 200 52 V112 H40 Z', 'k-cream') +
        rect(40, 86, 160, 26, 'k-green') +
        rect(52, 54, 22, 22, 'k-glass', 2) + rect(82, 54, 22, 22, 'k-glass', 2) + rect(112, 54, 22, 22, 'k-glass', 2) +
        rect(142, 54, 22, 22, 'k-glass', 2) + rect(172, 54, 22, 22, 'k-glass', 2) +
        circle(196, 48, 4, 'k-gold') +
        wheel(72, 116, 8) + wheel(168, 116, 8);
    },
    steam: function () {
      return rails(128) +
        circle(184, 22, 10, 'k-smoke') + circle(164, 12, 12, 'k-smoke') + circle(140, 9, 9, 'k-smoke') +
        rect(176, 34, 14, 24, 'k-black') + rect(172, 30, 22, 6, 'k-black', 2) +
        path('M130 56 Q130 44 142 44 Q154 44 154 56 Z', 'k-black') +
        rect(78, 56, 120, 40, 'k-black', 18) + rect(186, 56, 16, 40, 'k-dark', 6) +
        circle(202, 64, 5, 'k-yellow') +
        rect(28, 44, 56, 62, 'k-black') + rect(22, 38, 68, 8, 'k-black', 3) + rect(40, 54, 22, 20, 'k-lamp', 2) +
        rect(28, 96, 176, 10, 'k-red') +
        circle(92, 112, 16, 'k-red') + circle(128, 112, 16, 'k-red') + circle(164, 112, 16, 'k-red') +
        circle(92, 112, 5, 'k-dark') + circle(128, 112, 5, 'k-dark') + circle(164, 112, 5, 'k-dark') +
        rect(88, 109, 80, 5, 'k-steel', 2) +
        wheel(50, 120, 8) + wheel(196, 120, 8);
    },
    ship: function () {
      var holes = '';
      for (var x = 44; x <= 200; x += 22) holes += circle(x, 94, 3, 'k-white');
      var wins = '';
      for (var w = 58; w <= 186; w += 16) wins += rect(w, 56, 10, 8, 'k-glass', 1);
      return path('M10 76 H232 L214 116 H28 Z', 'k-navy') + holes +
        rect(50, 50, 150, 26, 'k-body') + wins +
        rect(80, 32, 90, 20, 'k-body') + rect(88, 38, 74, 8, 'k-glass', 1) +
        path('M146 32 L150 12 H172 L174 32 Z', 'k-red') + rect(150, 12, 22, 5, 'k-black') +
        rect(0, 110, W, 40, 'k-sea') +
        path('M0 118 Q15 112 30 118 T60 118 T90 118 T120 118 T150 118 T180 118 T210 118 T240 118', 's-wave');
    },
    airplane: function () {
      return '<ellipse cx="52" cy="122" rx="34" ry="10" class="k-cloud"/><ellipse cx="190" cy="30" rx="30" ry="9" class="k-cloud"/>' +
        path('M30 64 L16 28 H36 L68 64 Z', 'k-blue') +
        path('M20 76 Q20 66 34 64 H186 Q214 64 228 76 Q214 88 186 88 H34 Q20 86 20 76 Z', 'k-body') +
        path('M204 68 Q214 70 220 74 H204 Z', 'k-glass') +
        [52, 66, 80, 94, 108, 122, 136, 150, 164, 178].map(function (x) { return circle(x, 73, 2.5, 'k-glass'); }).join('') +
        rect(34, 80, 152, 3, 'k-blue') +
        path('M96 82 L128 82 L96 122 H82 Z', 'k-wing') +
        rect(102, 92, 26, 10, 'k-gray', 5);
    },
    helicopter: function () {
      return ground(132) +
        rect(30, 28, 180, 4, 'k-dark', 2) + rect(118, 30, 6, 16, 'k-dark') +
        path('M86 60 L20 62 V70 L86 76 Z', 'k-orange') +
        path('M18 50 L30 50 L28 72 H18 Z', 'k-orange') + circle(23, 58, 12, 'k-blur') +
        path('M80 66 Q80 44 110 44 H150 Q186 44 198 70 Q200 88 176 90 H96 Q80 90 80 66 Z', 'k-orange') +
        path('M160 50 Q186 52 194 72 H160 Z', 'k-glass') + rect(112, 54, 30, 18, 'k-glass', 4) +
        rect(84, 78, 112, 4, 'k-white') +
        line(100, 90, 104, 106, 's-dark') + line(170, 90, 166, 106, 's-dark') +
        path('M84 106 H188 Q196 106 198 100', 's-skid');
    }
  };

  /* 仲間の目印（写真も絵もない乗り物に出す）。サイレン灯・標識・三角コーン・線路・波の形 */
  var EMBLEM = {
    kinkyu: function () {
      return rect(70, 108, 100, 14, 'k-dark', 4) + path('M84 108 V84 Q84 52 120 52 Q156 52 156 84 V108 Z', 'k-light') +
        path('M100 92 Q100 68 118 66', 's-shine') + line(120, 24, 120, 38, 's-ray') + line(70, 42, 80, 52, 's-ray') + line(170, 42, 160, 52, 's-ray');
    },
    machi: function () {
      return rect(116, 70, 8, 60, 'k-steel') + circle(120, 56, 34, 'k-blue') + path('M104 62 H136 L128 50 H112 Z', 'k-white') +
        circle(110, 66, 5, 'k-white') + circle(130, 66, 5, 'k-white');
    },
    koji: function () {
      return rect(70, 118, 100, 10, 'k-orange', 3) + path('M106 30 H134 L156 118 H84 Z', 'k-orange') +
        path('M100 54 H140 L145 74 H95 Z', 'k-white') + path('M91 90 H149 L154 108 H86 Z', 'k-white');
    },
    senro: function () {
      return [40, 66, 92, 118, 144, 170, 196].map(function (x) { return rect(x - 4, 50, 12, 76, 'k-wood', 2); }).join('') +
        rect(20, 66, 200, 7, 'k-steel') + rect(20, 104, 200, 7, 'k-steel');
    },
    soraumi: function () {
      return '<ellipse cx="150" cy="44" rx="40" ry="14" class="k-cloud"/>' + circle(70, 44, 16, 'k-yellow') +
        rect(0, 92, W, 58, 'k-sea') + path('M0 96 Q20 86 40 96 T80 96 T120 96 T160 96 T200 96 T240 96', 's-wave');
    }
  };

  function emblem(groupId) {
    var draw = EMBLEM[groupId];
    if (!draw) return '';
    return '<svg class="pic emblem" viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">' + draw() + '</svg>';
  }

  /* id の乗り物の SVG。label を渡すと読み上げ用の名前になり、渡さないと飾りの絵として読み上げない */
  function svg(id, label) {
    var draw = DRAW[id];
    if (!draw) return '';
    var a11y = label ? ' role="img" aria-label="' + String(label).replace(/[&<>"]/g, '') + '"' : ' aria-hidden="true"';
    return '<svg class="pic" viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg"' + a11y + ' focusable="false">' + draw() + '</svg>';
  }

  var api = { W: W, H: H, ids: Object.keys(DRAW), groups: Object.keys(EMBLEM), svg: svg, emblem: emblem };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.KikiPictures = api;
})(typeof window !== 'undefined' ? window : this);
