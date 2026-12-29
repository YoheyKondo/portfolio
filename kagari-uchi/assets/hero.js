// 背面の PNG が未取得の間も遊べるようにする代替の絵。通常の描画は shooter.js と assets/rig/ を使う。
//
// 揺らすのは髪・肩・呼吸・服の裾・小物（リボン・耳飾り）と、撃った反動による体の動きだけ。体の部位だけを揺らす動きは作らない。
// Why not カガリタビの立ち絵をそのまま使う: 立ち絵は正面向きで、遮蔽物の後ろから敵の方を向く背中の構図にできない。
(function () {
  'use strict';

  const SHEET = [400, 560];
  // 腰（胴の軸）。画面では、この点を画面の下の端より少し下に置く（腰から上だけを見せる）
  const WAIST = [200, 540];

  const COLORS = {
    momiji: {
      line: '#1d1416', skin: '#efc9b4', skinShade: '#d6a993', hair: '#5b3a2b', hairHi: '#835741', hairDark: '#3c261c',
      cloth: '#1d1a24', clothHi: '#34303f', accent: '#e9799b', accent2: '#f7b6c8', inner: '#2f6fd0', band: '#2a3f8f', band2: '#c23b4a',
      metal: '#d8b25a', gun: '#2d2a33', gunHi: '#5e5868', glow: '#ffb35c',
    },
    ginba_rino: {
      line: '#261c29', skin: '#f6cfb9', skinShade: '#db9d84', hair: '#733c34', hairHi: '#b96e51', hairDark: '#41242c',
      cloth: '#c3bfd7', clothHi: '#fffefa', accent: '#817995', accent2: '#eeeafa', inner: '#edeaf1', band: '#9895ab', band2: '#eefbff',
      metal: '#c5c4d7', gun: '#433f51', gunHi: '#9997ae', glow: '#64f5ff',
    },
    kohaku: {
      line: '#24151d', skin: '#efc3ac', skinShade: '#cf917c', hair: '#be572b', hairHi: '#f2a051', hairDark: '#8d351d',
      cloth: '#231e2a', clothHi: '#413648', accent: '#ec6d28', accent2: '#ffa452', inner: '#e98e74', band: '#243b54', band2: '#5e94c9',
      metal: '#e7b752', gun: '#312a2a', gunHi: '#bb803f', glow: '#ffbf38',
    },
    rin: {
      line: '#1b1520', skin: '#efcab8', skinShade: '#d5ab98', hair: '#4a2f27', hairHi: '#6e4a3d', hairDark: '#2f1d18',
      cloth: '#d9d2e2', clothHi: '#f2eef7', accent: '#3a2d47', accent2: '#5a4870', inner: '#c7bdd4', band: '#3a2d47', band2: '#2a2033',
      metal: '#d9d6e6', gun: '#2f2a3a', gunHi: '#6a6280', glow: '#bfa6ff',
    },
  };

  // ---- 描くための道具 ------------------------------------------------------------
  function shape(g, c, fill, build, stroke) {
    g.beginPath();
    build(g);
    g.fillStyle = fill;
    g.fill();
    if (stroke !== false) {
      g.lineWidth = 2.4;
      g.lineJoin = 'round';
      g.strokeStyle = c.line;
      g.stroke();
    }
  }

  // 根元 (x, y) から下へ垂れる房。w は根元の幅、len は長さ、bend は先の横へのずれ
  function lock(g, c, x, y, w, len, bend, fill, tipW) {
    const tw = tipW === undefined ? 0 : tipW;
    shape(g, c, fill || c.hair, (p) => {
      p.moveTo(x - w / 2, y);
      p.quadraticCurveTo(x - w / 2 + bend * 0.3, y + len * 0.6, x + bend - tw / 2, y + len);
      p.lineTo(x + bend + tw / 2, y + len);
      p.quadraticCurveTo(x + w / 2 + bend * 0.3, y + len * 0.55, x + w / 2, y);
      p.closePath();
    });
    shape(g, c, c.hairHi, (p) => {
      p.moveTo(x - w * 0.1, y + len * 0.1);
      p.quadraticCurveTo(x + bend * 0.2, y + len * 0.4, x + bend * 0.5 - w * 0.04, y + len * 0.68);
      p.quadraticCurveTo(x + w * 0.1 + bend * 0.2, y + len * 0.4, x + w * 0.08, y + len * 0.1);
      p.closePath();
    }, false);
  }

  // 三つ編み（リンの横髪）。根元 (x, y) から下へ、編み目を重ねて描く
  function braid(g, c, x, y, len, bend) {
    const n = 7;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const cx = x + bend * t * t, cy = y + len * t * 0.92;
      const r = 13 - t * 4;
      shape(g, c, i % 2 ? c.hair : c.hairDark, (p) => p.ellipse(cx, cy, r, r * 1.25, (i % 2 ? 0.35 : -0.35), 0, Math.PI * 2));
    }
    // 先の小さなリボン
    const tx = x + bend, ty = y + len * 0.95;
    shape(g, c, c.accent, (p) => { p.moveTo(tx, ty); p.lineTo(tx - 12, ty - 7); p.lineTo(tx - 12, ty + 8); p.closePath(); });
    shape(g, c, c.accent, (p) => { p.moveTo(tx, ty); p.lineTo(tx + 12, ty - 7); p.lineTo(tx + 12, ty + 8); p.closePath(); });
  }

  // ---- 部位の絵（素材のキャンバスの座標で描く） ------------------------------------------
  function bodyLayer(hero) {
    return (g, c) => {
      // 首とうなじ
      shape(g, c, c.skin, (p) => p.rect(184, 250, 32, 62));
      shape(g, c, c.skinShade, (p) => p.rect(186, 252, 28, 14), false);
      if (hero === 'ginba_rino') {
        // 右肩から斜めに走る銀の身頃と腰の飾り。
        shape(g, c, c.skin, (p) => p.ellipse(200, 337, 86, 51, 0, 0, Math.PI * 2));
        shape(g, c, c.cloth, (p) => {
          p.moveTo(116, 362); p.lineTo(240, 296); p.lineTo(282, 310); p.lineTo(267, 469);
          p.lineTo(299, 549); p.lineTo(101, 549); p.lineTo(133, 469); p.closePath();
        });
        shape(g, c, c.clothHi, (p) => p.rect(132, 458, 136, 11), false);
      } else if (hero === 'momiji') {
        // 花柄の上着（背中）
        shape(g, c, c.cloth, (p) => {
          p.moveTo(156, 296); p.quadraticCurveTo(200, 286, 244, 296);
          p.quadraticCurveTo(286, 304, 292, 340); p.lineTo(276, 500); p.lineTo(124, 500);
          p.lineTo(108, 340); p.quadraticCurveTo(114, 304, 156, 296); p.closePath();
        });
        [[150, 340, 13], [236, 330, 15], [196, 400, 12], [140, 446, 14], [258, 438, 12], [214, 476, 10], [170, 372, 8]].forEach(([x, y, r]) => {
          for (let k = 0; k < 5; k++) {
            const a = (k / 5) * Math.PI * 2;
            shape(g, c, c.accent, (p) => p.arc(x + Math.cos(a) * r * 0.55, y + Math.sin(a) * r * 0.55, r * 0.5, 0, Math.PI * 2), false);
          }
          shape(g, c, c.accent2, (p) => p.arc(x, y, r * 0.3, 0, Math.PI * 2), false);
        });
        // 腰のあたり（スカートの腰まわりの格子）
        shape(g, c, c.band, (p) => p.rect(126, 498, 148, 62));
        g.globalAlpha = 0.7;
        [138, 168, 198, 228, 258].forEach((x) => shape(g, c, c.band2, (p) => p.rect(x, 498, 5, 62), false));
        [512, 534].forEach((y) => shape(g, c, c.band2, (p) => p.rect(126, y, 148, 4), false));
        g.globalAlpha = 1;
      } else if (hero === 'kohaku') {
        shape(g, c, c.skin, (p) => p.rect(132, 340, 136, 202));
        shape(g, c, c.cloth, (p) => p.rect(112, 296, 176, 62));
        shape(g, c, c.accent, (p) => p.rect(126, 396, 148, 85));
        shape(g, c, c.band, (p) => p.rect(124, 514, 152, 46));
        for (let x = 140; x < 270; x += 24) shape(g, c, c.band2, (p) => p.rect(x, 515, 4, 44), false);
      } else {
        // 透ける白いブラウスと、腰の太い帯
        shape(g, c, c.cloth, (p) => {
          p.moveTo(156, 294); p.quadraticCurveTo(200, 284, 244, 294);
          p.quadraticCurveTo(290, 304, 296, 344); p.lineTo(272, 470); p.lineTo(128, 470);
          p.lineTo(104, 344); p.quadraticCurveTo(110, 304, 156, 294); p.closePath();
        });
        g.globalAlpha = 0.55;
        shape(g, c, c.clothHi, (p) => { p.moveTo(170, 312); p.quadraticCurveTo(160, 380, 150, 450); p.lineTo(162, 452); p.quadraticCurveTo(172, 380, 180, 314); p.closePath(); }, false);
        g.globalAlpha = 1;
        shape(g, c, c.accent, (p) => {
          p.moveTo(130, 452); p.lineTo(270, 452); p.lineTo(276, 560); p.lineTo(124, 560); p.closePath();
        });
        shape(g, c, c.accent2, (p) => p.rect(130, 458, 140, 4), false);
        // えり
        shape(g, c, c.accent, (p) => { p.moveTo(176, 286); p.quadraticCurveTo(200, 300, 224, 286); p.lineTo(228, 304); p.quadraticCurveTo(200, 316, 172, 304); p.closePath(); });
      }
    };
  }

  // 腕。side は -1 が画面の左（体の左手）、1 が右（銃を持つ手）
  function armLayer(hero, side) {
    return (g, c) => {
      const sleeve = hero === 'momiji' ? c.cloth : c.cloth;
      if (side < 0) {
        shape(g, c, sleeve, (p) => {
          p.moveTo(118, 302); p.quadraticCurveTo(92, 318, 90, 360);
          p.quadraticCurveTo(88, 410, 102, 446); p.lineTo(132, 444); p.quadraticCurveTo(136, 400, 140, 330); p.closePath();
        });
        if (hero === 'momiji') shape(g, c, c.accent, (p) => p.arc(108, 380, 7, 0, Math.PI * 2), false);
        else {
          g.globalAlpha = 0.5;
          shape(g, c, c.clothHi, (p) => p.ellipse(108, 372, 6, 30, 0.1, 0, Math.PI * 2), false);
          g.globalAlpha = 1;
        }
        return;
      }
      // 右腕: 肩から肘へ下り、前腕は銃を支えて上へ
      shape(g, c, sleeve, (p) => {
        p.moveTo(276, 300); p.quadraticCurveTo(312, 314, 318, 352);
        p.lineTo(332, 398); p.lineTo(306, 410); p.quadraticCurveTo(286, 372, 262, 334); p.closePath();
      });
      shape(g, c, sleeve, (p) => {
        p.moveTo(306, 404); p.lineTo(330, 396); p.lineTo(346, 344); p.lineTo(326, 336); p.closePath();
      });
      shape(g, c, c.skin, (p) => p.ellipse(338, 334, 11, 13, 0.4, 0, Math.PI * 2));
      if (hero === 'momiji') shape(g, c, c.accent, (p) => p.arc(300, 340, 7, 0, Math.PI * 2), false);
    };
  }

  // 灯火銃（架空の銃。火を込めた弾を撃つ）。右手に付き、先が敵の方を向く
  function gunLayer(hero) {
    return (g, c) => {
      g.save();
      g.translate(340, 336);
      g.rotate(-0.95);
      shape(g, c, c.gun, (p) => { p.rect(-18, -9, hero === 'rin' ? 118 : 86, 18); });
      shape(g, c, c.gunHi, (p) => p.rect(-14, -7, hero === 'rin' ? 108 : 76, 4), false);
      shape(g, c, c.gun, (p) => { p.moveTo(-6, 8); p.lineTo(10, 8); p.lineTo(4, 30); p.lineTo(-10, 30); p.closePath(); });
      if (hero === 'rin') shape(g, c, c.gunHi, (p) => p.rect(26, -18, 34, 9));
      // 火を込める小窓
      shape(g, c, c.glow, (p) => p.rect(hero === 'rin' ? 70 : 52, -4, 12, 8), false);
      shape(g, c, c.metal, (p) => p.rect(hero === 'rin' ? 96 : 64, -6, 6, 12), false);
      g.restore();
    };
  }

  function headLayer() {
    return (g, c) => {
      // 耳（後ろから少し見える）
      shape(g, c, c.skin, (p) => p.ellipse(140, 214, 9, 15, -0.2, 0, Math.PI * 2));
      shape(g, c, c.skin, (p) => p.ellipse(260, 214, 9, 15, 0.2, 0, Math.PI * 2));
      shape(g, c, c.skin, (p) => p.ellipse(200, 200, 60, 66, 0, 0, Math.PI * 2));
    };
  }

  function hairTopLayer(hero) {
    return (g, c) => {
      shape(g, c, c.hair, (p) => {
        p.moveTo(136, 214); p.quadraticCurveTo(128, 128, 200, 126);
        p.quadraticCurveTo(272, 128, 264, 214);
        p.quadraticCurveTo(262, 262, 232, 276); p.quadraticCurveTo(200, 284, 168, 276);
        p.quadraticCurveTo(138, 262, 136, 214); p.closePath();
      });
      shape(g, c, c.hairHi, (p) => { p.moveTo(162, 150); p.quadraticCurveTo(200, 134, 238, 150); p.quadraticCurveTo(200, 146, 162, 160); p.closePath(); }, false);
      // つむじ
      g.strokeStyle = c.hairDark; g.lineWidth = 2; g.lineCap = 'round';
      g.beginPath(); g.arc(204, 168, 10, 0.4, 4.6); g.stroke();
      if (hero === 'kohaku') {
        shape(g, c, c.gunHi, (p) => p.ellipse(196, 160, 82, 52, -0.23, 0, Math.PI * 2));
        shape(g, c, c.band, (p) => p.ellipse(196, 182, 74, 14, -0.23, 0, Math.PI * 2));
      }
      if (hero === 'ginba_rino') {
        shape(g, c, c.clothHi, (p) => p.ellipse(165, 135, 36, 10, 0.55, 0, Math.PI * 2));
      } else if (hero === 'rin') {
        // 三つ編みの付け根の分け目
        g.beginPath(); g.moveTo(200, 180); g.lineTo(200, 270); g.stroke();
      }
    };
  }

  // ---- 部位の表 ---------------------------------------------------------------
  // layer(draw) は絵（{ img, x, y }）を返す関数。テストでは null を返すものを渡して、表の形だけを確かめる
  function rigDefs(hero, layer) {
    const L = (draw) => layer(draw);
    const defs = [
      { id: 'body', pivot: WAIST.slice(), z: 20, image: L(bodyLayer(hero)), breath: { sy: 0.022 }, idle: { rot: 0.01, speed: 0.17 } },
      // 肩は胴に付く。腕は肩を軸に回る（右腕は狙う向きへ、撃つと反動で跳ねる）
      { id: 'arm_l', parent: 'body', pivot: [124, 306], z: 26, image: L(armLayer(hero, -1)), breath: { y: -2.5, rot: 0.02 }, idle: { rot: 0.02, speed: 0.2 } },
      { id: 'arm_r', parent: 'body', pivot: [276, 306], z: 28, image: L(armLayer(hero, 1)), breath: { y: -2.5, rot: -0.015 } },
      { id: 'gun', parent: 'arm_r', pivot: [340, 336], z: 27, image: L(gunLayer(hero)) },
      { id: 'head', parent: 'body', pivot: [200, 286], z: 30, image: L(headLayer()), breath: { y: -1.5 }, idle: { rot: 0.04, x: 1.2, speed: 0.14 } },
      { id: 'hair_top', parent: 'head', pivot: [200, 150], z: 36, image: L(hairTopLayer(hero)) },
    ];
    if (hero === 'momiji') {
      // 後ろ髪の地（揺れない、頭に付いた髪のかたまり。房のすき間から背中が見えないように）
      defs.push({
        id: 'hair_back_base', parent: 'head', pivot: [200, 200], z: 32, image: L((g, c) => {
          shape(g, c, c.hairDark, (p) => {
            p.moveTo(136, 200); p.quadraticCurveTo(128, 330, 140, 420);
            p.quadraticCurveTo(200, 446, 260, 420); p.quadraticCurveTo(272, 330, 264, 200); p.closePath();
          });
        }),
      });
      // 長い後ろ髪を 5 房に分ける（背中に垂れる）。根元は頭頂の髪の下に隠し、先へ細くする
      const xs = [148, 173, 200, 227, 252], lens = [268, 296, 308, 294, 264], bends = [-16, -7, 0, 7, 16];
      xs.forEach((x, i) => {
        const len = lens[i], b = bends[i], y = 186;
        defs.push({
          id: `hair_back_${i + 1}`, parent: 'head', pivot: [x, y], z: 33 + (i === 2 ? 2 : i % 2), image: L((g, c) => lock(g, c, x, y, 46, len, b, i % 2 ? c.hair : c.hairDark, 0)),
          strand: { points: [[x, y], [x + b * 0.15, y + len * 0.34], [x + b * 0.5, y + len * 0.68], [x + b, y + len]], stiffness: [0.32, 0.05], damping: 0.1 },
        });
      });
      // 横の髪（耳の後ろから肩へ）
      [-1, 1].forEach((side, i) => {
        const x = side < 0 ? 140 : 260, y = 200;
        defs.push({
          id: `hair_side_${i ? 'r' : 'l'}`, parent: 'head', pivot: [x, y], z: 34, image: L((g, c) => lock(g, c, x, y, 26, 184, side * 10, c.hair, 2)),
          strand: { points: [[x, y], [x + side * 2, y + 92], [x + side * 10, y + 184]], stiffness: [0.3, 0.08] },
        });
      });
      // 耳飾り（輪）
      [-1, 1].forEach((side, i) => {
        const x = side < 0 ? 136 : 264, y = 226;
        defs.push({
          id: `earring_${i ? 'r' : 'l'}`, parent: 'head', pivot: [x, y], z: 31, image: L((g, c) => {
            g.strokeStyle = c.metal; g.lineWidth = 3.2; g.beginPath(); g.arc(x, y + 14, 12, 0, Math.PI * 2); g.stroke();
          }),
          strand: { points: [[x, y], [x, y + 26]], stiffness: [0.2, 0.2], damping: 0.08 },
        });
      });
    } else if (hero === 'kohaku') {
      for (const [i, x] of [154, 184, 214, 244].entries()) {
        defs.push({
          id: 'hair_back_' + (i + 1), parent: 'head', pivot: [x, 201], z: 33,
          image: L((g, c) => lock(g, c, x, 201, 42, 150, -12, c.hair, 2)),
          strand: { points: [[x, 201], [x - 4, 276], [x - 12, 351]], stiffness: [0.32, 0.06] },
        });
      }
    } else {
      // 短い後ろ髪（うなじまで）
      const xs = [160, 186, 214, 240];
      xs.forEach((x, i) => {
        const y = 230, len = 66 + (i % 2) * 8, b = (i - 1.5) * 4;
        defs.push({
          id: `hair_back_${i + 1}`, parent: 'head', pivot: [x, y], z: 38, image: L((g, c) => lock(g, c, x, y, 34, len, b, i % 2 ? c.hair : c.hairDark, 6)),
          strand: { points: [[x, y], [x + b * 0.4, y + len * 0.5], [x + b, y + len]], stiffness: [0.4, 0.16] },
        });
      });
    }
    if (hero === 'rin') {
      // 三つ編み（耳の後ろから肩の外へ垂れる）
      [-1, 1].forEach((side, i) => {
        const x = side < 0 ? 146 : 254, y = 236, len = 214, b = side * 18;
        defs.push({
          id: `braid_${i ? 'r' : 'l'}`, parent: 'head', pivot: [x, y], z: 45, image: L((g, c) => braid(g, c, x, y, len, b)),
          strand: { points: [[x, y], [x + b * 0.25, y + len * 0.35], [x + b * 0.6, y + len * 0.7], [x + b, y + len]], stiffness: [0.36, 0.06], damping: 0.1 },
        });
      });
      // 背中の大きなリボン（腰の帯の結び目）と、垂れる 2 本の端
      defs.push({
        id: 'bow', parent: 'body', pivot: [200, 470], z: 32, image: L((g, c) => {
          shape(g, c, c.accent2, (p) => { p.moveTo(200, 470); p.quadraticCurveTo(150, 430, 140, 462); p.quadraticCurveTo(146, 496, 200, 474); p.closePath(); });
          shape(g, c, c.accent2, (p) => { p.moveTo(200, 470); p.quadraticCurveTo(250, 430, 260, 462); p.quadraticCurveTo(254, 496, 200, 474); p.closePath(); });
          shape(g, c, c.accent, (p) => p.ellipse(200, 471, 12, 10, 0, 0, Math.PI * 2));
        }),
      });
      [-1, 1].forEach((side, i) => {
        const x = 200 + side * 8, y = 478, len = 90, b = side * 16;
        defs.push({
          id: `ribbon_${i ? 'r' : 'l'}`, parent: 'bow', pivot: [x, y], z: 31, image: L((g, c) => lock(g, c, x, y, 26, len, b, c.accent2, 22)),
          strand: { points: [[x, y], [x + b * 0.4, y + len * 0.5], [x + b, y + len]], stiffness: [0.22, 0.08], damping: 0.09 },
        });
      });
    }
    return defs;
  }

  // ブラウザで、部位ごとに素材の大きさのキャンバスへ描き、余白を切り詰めた絵にする
  function buildRig(U, hero) {
    const c = COLORS[hero] || COLORS.momiji;
    const layer = (draw) => {
      const cv = document.createElement('canvas');
      cv.width = SHEET[0];
      cv.height = SHEET[1];
      draw(cv.getContext('2d'), c);
      return U.trimImage(cv);
    };
    return U.createRig(rigDefs(hero, layer), { seed: hero === 'rin' ? 11 : 7, breathPerMinute: 16 });
  }

  const KUHero = { SHEET, WAIST, COLORS, rigDefs, buildRig };
  if (typeof module !== 'undefined' && module.exports) module.exports = KUHero;
  else window.KUHero = KUHero;
})();
