/* マスメ寸法：二次元コード（JIS X 0510 / ISO/IEC 18004 のモデル2）の符号化。8ビットバイトモードだけを扱う
   ブラウザでは window.MasumeQr、Node では module.exports として使う。外部ライブラリなし。
   公開するページに外部のライブラリを同梱しない決まり（AGENTS.md）なので、ライブラリを使わず仕様から書いている。
   正しさはテストで、広く使われている生成ライブラリ（開発用の qrcode）と同じマス目になるかで確かめる */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MasumeQr = api;
})(typeof self !== 'undefined' ? self : this, function () {
'use strict';

/* ---------- 型番（バージョン）ごとの表 ---------- */

// 誤り訂正レベル。format は形式情報に入れる2ビット（L=01, M=00, Q=11, H=10）、ratio は復元できる割合の目安
const LEVELS = {
  L: { format: 1, ratio: 0.07 },
  M: { format: 0, ratio: 0.15 },
  Q: { format: 3, ratio: 0.25 },
  H: { format: 2, ratio: 0.30 },
};

// ブロック1つあたりの誤り訂正コード語の数（添字は型番。0 番は使わない）
const ECC_PER_BLOCK = {
  L: [0, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  M: [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
  Q: [0, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  H: [0, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
};
// 誤り訂正のブロックの数
const BLOCKS = {
  L: [0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
  M: [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
  Q: [0, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
  H: [0, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81],
};

const MIN_VERSION = 1;
const MAX_VERSION = 40;

// 1辺のマスの数（余白を含まない）
function sizeOf(version) {
  return version * 4 + 17;
}

// 機能パターン（位置検出・タイミング・位置合わせ・形式情報・型番情報）を除いた、データを置けるマスの数
function rawDataModules(version) {
  let n = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const align = Math.floor(version / 7) + 2;
    n -= (25 * align - 10) * align - 55;
    if (version >= 7) n -= 36;
  }
  return n;
}

// データに使えるコード語（8ビット）の数
function dataCodewords(version, level) {
  return Math.floor(rawDataModules(version) / 8) - ECC_PER_BLOCK[level][version] * BLOCKS[level][version];
}

// バイトモードの文字数指示子のビット数
function countBits(version) {
  return version <= 9 ? 8 : 16;
}

// その型番・誤り訂正レベルに入るバイト数
function byteCapacity(version, level) {
  return Math.floor((dataCodewords(version, level) * 8 - 4 - countBits(version)) / 8);
}

// バイト数が入るいちばん小さい型番。どの型番にも入らなければ 0
function fitVersion(byteLength, level) {
  if (!LEVELS[level]) throw new Error('誤り訂正レベルは L・M・Q・H のどれかです');
  for (let v = MIN_VERSION; v <= MAX_VERSION; v++) {
    if (byteLength <= byteCapacity(v, level)) return v;
  }
  return 0;
}

/* ---------- 文字列 → バイト列 ---------- */

function utf8(text) {
  return Array.from(new TextEncoder().encode(String(text)));
}

/* ---------- リード・ソロモン符号（GF(2^8)、原始多項式 0x11D） ---------- */

function gfMul(x, y) {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z;
}

function rsDivisor(degree) {
  const result = new Array(degree).fill(0);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      result[j] = gfMul(result[j], root);
      if (j + 1 < degree) result[j] ^= result[j + 1];
    }
    root = gfMul(root, 0x02);
  }
  return result;
}

function rsRemainder(data, divisor) {
  const result = new Array(divisor.length).fill(0);
  for (const b of data) {
    const factor = b ^ result.shift();
    result.push(0);
    for (let i = 0; i < divisor.length; i++) result[i] ^= gfMul(divisor[i], factor);
  }
  return result;
}

/* ---------- データのコード語を作る ---------- */

function dataBits(bytes, version, level) {
  const bits = [];
  const put = (value, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  put(0b0100, 4); // バイトモード
  put(bytes.length, countBits(version));
  for (const b of bytes) put(b, 8);
  const capacity = dataCodewords(version, level) * 8;
  put(0, Math.min(4, capacity - bits.length)); // 終端パターン
  put(0, (8 - (bits.length % 8)) % 8);
  const codewords = [];
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
    codewords.push(b);
  }
  for (let pad = 0xec; codewords.length < capacity / 8; pad ^= 0xec ^ 0x11) codewords.push(pad); // 埋め草
  return codewords;
}

// ブロックに分けて誤り訂正コード語を付け、交互に並べる
function interleave(data, version, level) {
  const numBlocks = BLOCKS[level][version];
  const eccLen = ECC_PER_BLOCK[level][version];
  const rawCodewords = Math.floor(rawDataModules(version) / 8);
  const numShort = numBlocks - (rawCodewords % numBlocks);
  const shortLen = Math.floor(rawCodewords / numBlocks);
  const divisor = rsDivisor(eccLen);
  const blocks = [];
  for (let i = 0, k = 0; i < numBlocks; i++) {
    const dat = data.slice(k, k + shortLen - eccLen + (i < numShort ? 0 : 1));
    k += dat.length;
    const ecc = rsRemainder(dat, divisor);
    if (i < numShort) dat.push(0);
    blocks.push(dat.concat(ecc));
  }
  const out = [];
  for (let i = 0; i < blocks[0].length; i++) {
    for (let j = 0; j < blocks.length; j++) {
      // 短いブロックに足した仮の 0 は並べない
      if (i !== shortLen - eccLen || j >= numShort) out.push(blocks[j][i]);
    }
  }
  return out;
}

/* ---------- マス目に置く ---------- */

function alignmentPositions(version) {
  if (version === 1) return [];
  const count = Math.floor(version / 7) + 2;
  const step = version === 32 ? 26 : Math.ceil((version * 4 + 4) / (count * 2 - 2)) * 2;
  const result = [6];
  for (let pos = sizeOf(version) - 7; result.length < count; pos -= step) result.splice(1, 0, pos);
  return result;
}

function makeGrid(size) {
  return Array.from({ length: size }, () => new Array(size).fill(false));
}

function drawFunctionPatterns(version, modules, isFunc) {
  const size = sizeOf(version);
  const set = (x, y, dark) => {
    modules[y][x] = dark;
    isFunc[y][x] = true;
  };
  // タイミングパターン
  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  // 位置検出パターン（分離パターンを含む）
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        set(x, y, dist !== 2 && dist !== 4);
      }
    }
  }
  // 位置合わせパターン（位置検出パターンと重なる3か所は置かない）
  const pos = alignmentPositions(version);
  const last = pos.length - 1;
  for (let i = 0; i <= last; i++) {
    for (let j = 0; j <= last; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) continue;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) set(pos[i] + dx, pos[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
    }
  }
  // 形式情報の場所を先に押さえる（中身はマスクを決めてから書く）
  drawFormatBits(version, 'M', 0, modules, isFunc);
  // 型番情報（7以上）
  if (version >= 7) {
    let rem = version;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = (version << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const dark = ((bits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      set(a, b, dark);
      set(b, a, dark);
    }
  }
}

function formatBits(level, mask) {
  const data = (LEVELS[level].format << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((data << 10) | rem) ^ 0x5412;
}

function drawFormatBits(version, level, mask, modules, isFunc) {
  const size = sizeOf(version);
  const bits = formatBits(level, mask);
  const bit = (i) => ((bits >>> i) & 1) === 1;
  const set = (x, y, dark) => {
    modules[y][x] = dark;
    isFunc[y][x] = true;
  };
  for (let i = 0; i <= 5; i++) set(8, i, bit(i));
  set(8, 7, bit(6));
  set(8, 8, bit(7));
  set(7, 8, bit(8));
  for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
  for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
  for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
  set(8, size - 8, true); // 常に暗いマス
}

function drawCodewords(codewords, modules, isFunc) {
  const size = modules.length;
  let i = 0;
  const total = codewords.length * 8;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5; // 縦のタイミングパターンの列は飛ばす
    const upward = ((right + 1) & 2) === 0;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const y = upward ? size - 1 - vert : vert;
        if (isFunc[y][x] || i >= total) continue;
        modules[y][x] = ((codewords[i >>> 3] >>> (7 - (i & 7))) & 1) === 1;
        i++;
      }
    }
  }
}

const MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

function applyMask(mask, modules, isFunc) {
  const size = modules.length;
  const fn = MASKS[mask];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!isFunc[y][x] && fn(x, y)) modules[y][x] = !modules[y][x];
    }
  }
}

/* ---------- マスクの失点（読み取りにくい模様ほど高い） ---------- */

function penalty(modules) {
  const size = modules.length;
  let score = 0;
  const at = (x, y, col) => (col ? modules[x][y] : modules[y][x]);
  // 同じ色が5マス以上続く行・列 / 位置検出パターンに似た並び（1:1:3:1:1 と前後4マスの明）
  for (const col of [false, true]) {
    for (let y = 0; y < size; y++) {
      let run = 1;
      for (let x = 1; x <= size; x++) {
        if (x < size && at(x, y, col) === at(x - 1, y, col)) {
          run++;
          continue;
        }
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
      for (let x = 0; x + 10 < size; x++) {
        const p = [];
        for (let k = 0; k < 11; k++) p.push(at(x + k, y, col) ? 1 : 0);
        const s = p.join('');
        if (s === '10111010000' || s === '00001011101') score += 40;
      }
    }
  }
  // 2×2 が同じ色
  for (let y = 0; y < size - 1; y++) {
    for (let x = 0; x < size - 1; x++) {
      const c = modules[y][x];
      if (c === modules[y][x + 1] && c === modules[y + 1][x] && c === modules[y + 1][x + 1]) score += 3;
    }
  }
  // 暗いマスの割合が50%から離れるほど
  let dark = 0;
  for (const row of modules) for (const c of row) if (c) dark++;
  score += Math.floor(Math.abs((dark * 100) / (size * size) - 50) / 5) * 10;
  return score;
}

/* ---------- まとめ ---------- */

// text を符号化する。options: { level: 'M', mask: 0〜7（省略すると失点の最も低いもの）, minVersion }
// 返り値: { version, level, mask, size, modules: boolean[][]（true が暗いマス）, bytes }
function encode(text, options) {
  const opt = options || {};
  const level = opt.level || 'M';
  if (!LEVELS[level]) throw new Error('誤り訂正レベルは L・M・Q・H のどれかです');
  const bytes = utf8(text);
  let version = fitVersion(bytes.length, level);
  if (!version) throw new Error('中身が長すぎて、いちばん大きい型番（40）にも入りません');
  if (opt.minVersion && opt.minVersion > version) version = Math.min(MAX_VERSION, opt.minVersion);
  const codewords = interleave(dataBits(bytes, version, level), version, level);
  const size = sizeOf(version);

  const build = (mask) => {
    const modules = makeGrid(size);
    const isFunc = makeGrid(size);
    drawFunctionPatterns(version, modules, isFunc);
    drawCodewords(codewords, modules, isFunc);
    applyMask(mask, modules, isFunc);
    drawFormatBits(version, level, mask, modules, isFunc);
    return modules;
  };

  let mask = opt.mask;
  let modules;
  if (Number.isInteger(mask) && mask >= 0 && mask <= 7) {
    modules = build(mask);
  } else {
    let best = Infinity;
    for (let m = 0; m < 8; m++) {
      const candidate = build(m);
      const p = penalty(candidate);
      if (p < best) {
        best = p;
        mask = m;
        modules = candidate;
      }
    }
  }
  return { version, level, mask, size, modules, bytes: bytes.length };
}

// 余白（quiet マス）を付けた SVG。1マス＝1単位で描き、width/height に実寸（mm）を入れられる
function toSvg(qr, options) {
  const opt = options || {};
  const quiet = Number.isInteger(opt.quiet) && opt.quiet >= 0 ? opt.quiet : 4;
  const total = qr.size + quiet * 2;
  const fg = opt.dark || '#000000';
  const bg = opt.light || '#ffffff';
  let d = '';
  for (let y = 0; y < qr.size; y++) {
    for (let x = 0; x < qr.size; x++) {
      if (!qr.modules[y][x]) continue;
      // 横に続く暗いマスは1本の長方形にまとめる（ファイルを小さくし、マスの間の継ぎ目を出さない）
      let w = 1;
      while (x + w < qr.size && qr.modules[y][x + w]) w++;
      d += `M${x + quiet} ${y + quiet}h${w}v1h-${w}z`;
      x += w - 1;
    }
  }
  const unit = opt.mm ? `${round(opt.mm, 3)}mm` : `${total}`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${unit}" height="${unit}" shape-rendering="crispEdges">` +
    `<rect width="${total}" height="${total}" fill="${bg}"/>` +
    `<path d="${d}" fill="${fg}"/></svg>`
  );
}

function round(n, digits) {
  const p = 10 ** digits;
  return Math.round(n * p) / p;
}

return {
  LEVELS, MIN_VERSION, MAX_VERSION, ECC_PER_BLOCK, BLOCKS,
  sizeOf, rawDataModules, dataCodewords, byteCapacity, fitVersion, utf8,
  encode, penalty, alignmentPositions, toSvg,
};
});
