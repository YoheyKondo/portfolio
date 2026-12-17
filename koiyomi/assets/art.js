// こいよみの絵。三人の立ち絵（胸から上）と主人公の見た目を、SVG の図形の組み合わせで描く。
// ここでは図形の「設計図」（[タグ, 属性, 子の配列]）を返すだけで、DOM には触らない。app.js が createElementNS で組み立てる。
//
// Why not 画像ファイル（PNG）を置く: 表情の差分 × 人数 × 主人公の組み合わせで枚数が増え、直すたびに描き直しになる。
//   図形なら、表情・髪型・色を部品として差し替えられ、どれもテストで形を確かめられる。
// Why not SVG を文字列で組んで innerHTML に入れる: このリポジトリでは DOM に入れる文字列を textContent に限っている。
//   設計図の値はすべてこのファイルの定数か、core.js の LOOKS で確かめた id から引いた色だけ。
(function () {
  'use strict';

  const FACES = ['normal', 'smile', 'shy', 'surprise', 'sad'];
  const FACE_NAME = { normal: 'ふつう', smile: '笑顔', shy: '照れ', surprise: '驚き', sad: 'しょんぼり' };

  const VIEW_FULL = '0 0 200 240';
  const VIEW_HEAD = '42 30 116 116'; // 吹き出しの丸いアイコン用に、顔のまわりだけを切り出す

  const INK = '#2b2420';
  const EYE = '#3a2a22';
  const LINE = { stroke: INK, 'stroke-width': 1.6, 'stroke-linejoin': 'round' };

  // 主人公の見た目の色（id は core.js の LOOKS と同じ）
  const HAIR_COLOR = { kuro: '#2a2522', cha: '#5a3a26', kuri: '#8a5a35', gin: '#9a98a3' };
  const SKIN = { s1: '#f8dcc7', s2: '#e6b994', s3: '#b67f5c' };
  const OUTFIT = { shu: '#b8402a', ai: '#2f4a7a', mori: '#3f6b44', sumi: '#4a4440' };

  const el = (tag, attrs, kids) => [tag, attrs || {}, kids || []];
  const shade = (hex, k) => {
    // 色を少し暗く（k < 1）・明るく（k > 1）する。髪のつやや服の影に使う
    const n = parseInt(hex.slice(1), 16);
    const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(k < 1 ? v * k : v + (255 - v) * (k - 1)))));
    return '#' + ch.map((v) => v.toString(16).padStart(2, '0')).join('');
  };

  // ---------- 顔（表情） ----------
  function eyes(face) {
    const out = [];
    for (const x of [82, 118]) {
      if (face === 'smile' || face === 'shy') {
        out.push(el('path', { d: `M${x - 7} 101 Q${x} 92 ${x + 7} 101`, fill: 'none', stroke: EYE, 'stroke-width': 3, 'stroke-linecap': 'round' }));
      } else if (face === 'surprise') {
        out.push(el('ellipse', { cx: x, cy: 98, rx: 6.5, ry: 8.5, fill: '#fff', stroke: EYE, 'stroke-width': 1.6 }));
        out.push(el('circle', { cx: x, cy: 99, r: 3.6, fill: EYE }));
      } else {
        const cy = face === 'sad' ? 101 : 99;
        out.push(el('ellipse', { cx: x, cy, rx: 5.2, ry: face === 'sad' ? 6 : 7.2, fill: EYE }));
        out.push(el('circle', { cx: x + 1.8, cy: cy - 2.6, r: 1.8, fill: '#fff' }));
      }
    }
    return out;
  }
  function brows(face, color) {
    const at = {
      normal: [[74, 85, 90, 84], [110, 84, 126, 85]],
      smile: [[74, 84, 90, 83], [110, 83, 126, 84]],
      shy: [[74, 86, 90, 85], [110, 85, 126, 86]],
      surprise: [[74, 79, 90, 77], [110, 77, 126, 79]],
      sad: [[74, 87, 90, 82], [110, 82, 126, 87]]
    }[face];
    return at.map(([x1, y1, x2, y2]) => el('path', { d: `M${x1} ${y1} L${x2} ${y2}`, stroke: shade(color, 0.7), 'stroke-width': 2.6, 'stroke-linecap': 'round' }));
  }
  function mouth(face) {
    const s = { fill: 'none', stroke: '#7a3a2c', 'stroke-width': 2.2, 'stroke-linecap': 'round' };
    if (face === 'smile') return [el('path', { d: 'M90 119 Q100 133 110 119 Z', fill: '#9b3a30', stroke: '#7a3a2c', 'stroke-width': 1.6, 'stroke-linejoin': 'round' })];
    if (face === 'shy') return [el('path', { d: 'M94 123 Q97 126 100 123 Q103 126 106 123', ...s })];
    if (face === 'surprise') return [el('ellipse', { cx: 100, cy: 124, rx: 4.2, ry: 5.2, fill: '#9b3a30', stroke: '#7a3a2c', 'stroke-width': 1.4 })];
    if (face === 'sad') return [el('path', { d: 'M93 126 Q100 120 107 126', ...s })];
    return [el('path', { d: 'M93 122 Q100 127 107 122', ...s })];
  }
  function blush(face) {
    const op = { normal: 0.22, smile: 0.32, shy: 0.7, surprise: 0.2, sad: 0.12 }[face];
    const kids = [74, 126].map((cx) => el('ellipse', { cx, cy: 113, rx: 9, ry: 4.5, fill: '#ef8f86', opacity: op }));
    if (face === 'shy') {
      for (const cx of [70, 122]) kids.push(el('path', { d: `M${cx} 110 l3 -4 M${cx + 5} 110 l3 -4 M${cx + 10} 110 l3 -4`, stroke: '#d9655c', 'stroke-width': 1.4, 'stroke-linecap': 'round' }));
    }
    if (face === 'sad') kids.push(el('path', { d: 'M134 96 q4 7 0 10 q-4 -3 0 -10 Z', fill: '#a8d4ef', stroke: '#6fa6c8', 'stroke-width': 1 }));
    return kids;
  }
  function faceParts(face, skin, hairColor) {
    return [
      el('ellipse', { cx: 54, cy: 103, rx: 7, ry: 10, fill: skin, ...LINE }),
      el('ellipse', { cx: 146, cy: 103, rx: 7, ry: 10, fill: skin, ...LINE }),
      el('path', { d: 'M54 92 C54 52 76 40 100 40 C124 40 146 52 146 92 C146 124 128 146 100 146 C72 146 54 124 54 92 Z', fill: skin, ...LINE }),
      ...blush(face),
      ...eyes(face),
      ...brows(face, hairColor),
      ...mouth(face)
    ];
  }

  // ---------- 体 ----------
  function body(skin, cloth, collar) {
    return [
      el('path', { d: 'M88 132 L88 170 L112 170 L112 132 Z', fill: shade(skin, 0.9), ...LINE }),
      el('path', { d: 'M22 240 C26 198 52 176 100 172 C148 176 174 198 178 240 Z', fill: cloth, ...LINE }),
      ...collar
    ];
  }

  // ---------- 髪 ----------
  const HAIR = {
    // 後ろ髪（顔より奥）と前髪（顔より手前）
    short: {
      back: 'M44 98 C38 44 70 26 100 26 C130 26 162 44 156 98 C154 116 146 124 140 128 L60 128 C54 124 46 116 44 98 Z',
      front: 'M46 98 C42 50 70 30 100 30 C130 30 158 50 154 98 L148 82 L138 92 L130 68 L118 84 L108 62 L96 82 L84 64 L74 86 L62 70 L54 90 Z'
    },
    bob: {
      back: 'M40 100 C36 42 70 24 100 24 C130 24 164 42 160 100 L162 140 C150 148 132 148 124 140 L76 140 C68 148 50 148 38 140 Z',
      front: 'M46 100 C42 48 70 30 100 30 C130 30 158 48 154 100 C150 82 140 72 128 70 C120 78 108 80 100 74 C90 82 76 80 66 74 C56 80 50 88 46 100 Z'
    },
    long: {
      back: 'M42 96 C38 40 70 24 100 24 C130 24 162 40 158 96 L166 214 C140 224 60 224 34 214 Z',
      front: 'M46 96 C42 46 70 30 100 30 C130 30 158 46 154 96 L152 76 C134 80 114 72 100 62 C92 74 70 82 50 78 Z'
    },
    tied: {
      back: 'M44 98 C38 44 70 26 100 26 C130 26 162 44 156 98 C154 114 148 120 142 124 L58 124 C52 120 46 114 44 98 Z',
      front: 'M46 98 C42 48 70 30 100 30 C130 30 158 48 154 98 C150 80 138 70 124 68 C114 76 100 78 92 72 C82 80 68 82 58 78 C52 84 48 90 46 98 Z',
      extra: (c) => [el('circle', { cx: 100, cy: 22, r: 15, fill: c, ...LINE }), el('path', { d: 'M88 30 Q100 36 112 30', stroke: shade(c, 0.7), 'stroke-width': 2, fill: 'none' })]
    }
  };
  function shine(c) {
    // 髪のつや（前髪の上に細い弧）
    return el('path', { d: 'M70 46 Q100 34 130 46', fill: 'none', stroke: shade(c, 1.35), 'stroke-width': 4, 'stroke-linecap': 'round', opacity: 0.8 });
  }

  // ---------- 三人 ----------
  function hinata(face) {
    const hair = '#6b3e24';
    const skin = '#f6d6bd';
    const cloth = '#d0623a';
    return [
      el('path', { d: HAIR.short.back, fill: hair, ...LINE }),
      ...body(skin, cloth, [
        el('path', { d: 'M72 176 C80 194 120 194 128 176 C120 186 80 186 72 176 Z', fill: shade(cloth, 0.75), ...LINE }), // パーカーのフード
        el('path', { d: 'M90 186 L88 214 M110 186 L112 214', stroke: '#f4ead8', 'stroke-width': 2.4, 'stroke-linecap': 'round' }),
        el('circle', { cx: 88, cy: 216, r: 2.6, fill: '#f4ead8' }),
        el('circle', { cx: 112, cy: 216, r: 2.6, fill: '#f4ead8' }),
        el('path', { d: 'M52 186 L150 240', stroke: INK, 'stroke-width': 5, 'stroke-linecap': 'round' }) // カメラのストラップ
      ]),
      ...faceParts(face, skin, hair),
      el('path', { d: HAIR.short.front, fill: hair, ...LINE }),
      shine(hair),
      el('path', { d: 'M60 66 L76 58 L78 64 L62 72 Z', fill: '#f2c46d', ...LINE }) // ヘアピン
    ];
  }
  function shizuku(face) {
    const hair = '#262a40';
    const skin = '#f8e2d2';
    const cloth = '#34446e';
    return [
      el('path', { d: HAIR.long.back, fill: hair, ...LINE }),
      ...body(skin, cloth, [
        el('path', { d: 'M80 174 L100 214 L120 174 C112 172 88 172 80 174 Z', fill: '#f7f3ea', ...LINE }), // ブラウス
        el('path', { d: 'M80 174 L92 190 L100 178 L108 190 L120 174', fill: 'none', ...LINE }), // えり
        el('circle', { cx: 100, cy: 222, r: 2.6, fill: '#f2c46d' })
      ]),
      ...faceParts(face, skin, hair),
      el('path', { d: 'M48 80 L46 170 C50 176 58 176 60 170 L60 92 Z', fill: hair, ...LINE }),
      el('path', { d: 'M152 80 L154 170 C150 176 142 176 140 170 L140 92 Z', fill: hair, ...LINE }),
      el('path', { d: HAIR.long.front, fill: hair, ...LINE }),
      shine(hair),
      // めがね
      el('rect', { x: 69, y: 88, width: 26, height: 21, rx: 7, fill: '#ffffff', 'fill-opacity': 0.12, stroke: '#5b4a3c', 'stroke-width': 2 }),
      el('rect', { x: 105, y: 88, width: 26, height: 21, rx: 7, fill: '#ffffff', 'fill-opacity': 0.12, stroke: '#5b4a3c', 'stroke-width': 2 }),
      el('path', { d: 'M95 96 Q100 93 105 96', fill: 'none', stroke: '#5b4a3c', 'stroke-width': 2 }),
      // 星の髪どめ
      el('path', { d: 'M136 50 l3.5 7 7.5 1 -5.5 5 1.5 7.5 -7 -3.5 -7 3.5 1.5 -7.5 -5.5 -5 7.5 -1 Z', fill: '#f2c46d', ...LINE })
    ];
  }
  function koharu(face) {
    const hair = '#8a5530';
    const skin = '#f4d3b8';
    const shirt = '#f3e6cf';
    const apron = '#4f8a49';
    return [
      el('path', { d: 'M46 96 C42 40 70 24 100 24 C130 24 158 40 154 96 L156 146 C140 156 60 156 44 146 Z', fill: hair, ...LINE }),
      ...body(skin, shirt, [
        el('path', { d: 'M62 240 L66 196 L134 196 L138 240 Z', fill: apron, ...LINE }), // エプロン
        el('path', { d: 'M66 196 L78 176 M134 196 L122 176', stroke: apron, 'stroke-width': 5, 'stroke-linecap': 'round' }),
        el('path', { d: 'M86 214 Q100 222 114 214', fill: 'none', stroke: shade(apron, 0.7), 'stroke-width': 2 }),
        el('path', { d: 'M86 174 L100 186 L114 174', fill: 'none', ...LINE })
      ]),
      ...faceParts(face, skin, hair),
      // 右肩に流したひとつ結び
      el('path', { d: 'M138 120 C162 134 166 170 152 204 C146 214 136 210 138 198 C148 172 144 146 128 130 Z', fill: hair, ...LINE }),
      el('path', { d: 'M132 122 l14 -10 2 12 -12 4 12 6 -4 10 -12 -12 Z', fill: apron, ...LINE }), // リボン
      el('path', { d: 'M48 96 C46 46 72 30 100 30 C128 30 154 46 152 96 C146 80 136 70 120 66 C114 76 104 80 92 78 C80 80 64 86 50 96 Z', fill: hair, ...LINE }),
      shine(hair)
    ];
  }
  const HEROINES = { hinata, shizuku, koharu };

  // ---------- 主人公 ----------
  const DEFAULT_LOOK = { hair: 'short', hairColor: 'kuro', skin: 's1', outfit: 'ai' };
  function player(face, look) {
    const lk = { ...DEFAULT_LOOK, ...(look || {}) };
    const hc = HAIR_COLOR[lk.hairColor] || HAIR_COLOR.kuro;
    const skin = SKIN[lk.skin] || SKIN.s1;
    const cloth = OUTFIT[lk.outfit] || OUTFIT.ai;
    const style = HAIR[lk.hair] || HAIR.short;
    return [
      el('path', { d: style.back, fill: hc, ...LINE }),
      ...(style.extra ? style.extra(hc) : []),
      ...body(skin, cloth, [
        el('path', { d: 'M78 176 Q100 196 122 176', fill: shade(skin, 0.9), ...LINE }), // 首まわり
        el('path', { d: 'M60 196 L62 240 M140 196 L138 240', stroke: shade(cloth, 0.7), 'stroke-width': 2 })
      ]),
      ...faceParts(face, skin, hc),
      el('path', { d: style.front, fill: hc, ...LINE }),
      shine(hc)
    ];
  }

  // 設計図を返す。who は 'hinata' | 'shizuku' | 'koharu' | 'me'。crop が 'head' なら顔まわりだけ
  function portrait(who, face, opts) {
    const o = opts || {};
    const f = FACES.includes(face) ? face : 'normal';
    const parts = who === 'me' ? player(f, o.look) : (HEROINES[who] || HEROINES.hinata)(f);
    return el('svg', { viewBox: o.crop === 'head' ? VIEW_HEAD : VIEW_FULL, xmlns: 'http://www.w3.org/2000/svg', 'aria-hidden': 'true', focusable: 'false' }, parts);
  }

  // セリフの行から表情を決める。行に face があればそれ、なければ言葉から推し量る。
  // base は返事を選んだあとの相手の表情（親しさの上がり方で決まる。app.js の replyFace）
  function faceOf(line, base) {
    if (line && typeof line === 'object' && FACES.includes(line.face)) return line.face;
    const text = typeof line === 'string' ? line : (line && line.say) || '';
    if (/[!！][?？]|[?？][!！]|^(えっ|はっ|わっ)/.test(text)) return 'surprise';
    if (base === 'sad') return /[！〜]/.test(text) ? 'normal' : 'sad';
    if (base) return base;
    if (/えへへ|ふふ|あはは|やった|[！〜]/.test(text)) return 'smile';
    return 'normal';
  }
  // 選んだ返事の親しさの増え方から、相手の返事の表情を決める
  function replyFace(aff) {
    if (aff >= 9) return 'shy';
    if (aff >= 5) return 'smile';
    if (aff <= 1) return 'sad';
    return 'normal';
  }

  const ART = { FACES, FACE_NAME, DEFAULT_LOOK, HAIR_COLOR, SKIN, OUTFIT, HAIR_STYLES: Object.keys(HAIR), portrait, faceOf, replyFace };

  if (typeof module !== 'undefined' && module.exports) module.exports = ART;
  else window.KoiyomiArt = ART;
})();
