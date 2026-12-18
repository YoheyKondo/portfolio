/* マスメ寸法：印刷する二次元コードの寸法と余白の目安を、中身・読み取る距離・誤り訂正レベル・印刷方法から逆算する
   ブラウザでは window.MasumeSunpo、Node では module.exports として使う。画面に依存しない計算だけを置く。
   ここの数値はこのツールが決めた目安で、規格の値でも、読み取りを保証する値でもない（画面と解説にもそう書く） */
(function (root, factory) {
  'use strict';
  const api = factory(root.MasumeQr || (typeof require === 'function' ? require('./qr.js') : null));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MasumeSunpo = api;
})(typeof self !== 'undefined' ? self : this, function (Qr) {
'use strict';

// 1マスを、読み取る距離のこの分の1以上にする。
// スマートフォンのカメラの画角（横におよそ70度）と、読み取り時に使われる画像の横幅（千数百ピクセル）から、
// 1マスが画像の上で3ピクセルあまりに写る大きさ。URL でよく使われる型番3（29マス）では、
// よく言われる「コードの幅＝距離の10分の1」とほぼ同じになる。250 にすると卓上の用途で大きすぎた
const DISTANCE_RATIO = 300;
// おすすめの寸法は、最小の目安にこれだけゆとりを持たせる（手ぶれ・斜めからの読み取り・にじみの分）
const COMFORT = 1.25;
// 余白（クワイエットゾーン）は規格で4マス以上
const QUIET_MODULES = 4;

// 印刷方法ごとの、1マスの最小の目安（mm）。dpi があるものは、1マスをドットの整数倍にそろえる
const METHODS = {
  offset: { label: '印刷会社（オフセット・オンデマンド）', minModule: 0.25 },
  laser: { label: 'レーザープリンター・コピー機', minModule: 0.33 },
  inkjet: { label: '家庭用インクジェット', minModule: 0.4 },
  thermal: { label: 'ラベルプリンター（感熱・203dpi）', minModule: 0.375, dpi: 203 },
  large: { label: '大判出力（ポスター・看板・屋外シート）', minModule: 0.8 },
};

// 用途ごとの初期値（解説ページの数値とそろえる）
const USES = {
  card: { label: '名刺・ショップカード', distance: 150, space: 22, method: 'offset', level: 'M' },
  menu: { label: '卓上メニュー・チラシ', distance: 300, space: 50, method: 'laser', level: 'M' },
  poster: { label: 'ポスター（店頭・掲示板）', distance: 1000, space: 200, method: 'large', level: 'Q' },
  sign: { label: '看板・のぼり・窓の貼り紙', distance: 3000, space: 600, method: 'large', level: 'Q' },
};

const LIMITS = { distanceMin: 50, distanceMax: 30000, spaceMax: 5000 };

function ceilTo(n, step) {
  return Math.ceil(n / step - 1e-9) * step;
}

function roundTo(n, digits) {
  const p = 10 ** digits;
  return Math.round(n * p) / p;
}

// ドットの整数倍にそろえる（感熱ラベルプリンターなど）。dpi がなければ 0.05mm 単位で切り上げる
function snapModule(mm, method) {
  const m = METHODS[method];
  if (m && m.dpi) {
    const dot = 25.4 / m.dpi;
    return Math.ceil(mm / dot - 1e-9) * dot;
  }
  return ceilTo(mm, 0.05);
}

// 入力をそろえる。数値は範囲に収め、知らない値は既定に戻す
function normalize(input) {
  const raw = input && typeof input === 'object' ? input : {};
  const text = typeof raw.text === 'string' ? raw.text : '';
  const level = Qr.LEVELS[raw.level] ? raw.level : 'M';
  const method = METHODS[raw.method] ? raw.method : 'laser';
  let distance = Number(raw.distance);
  if (!Number.isFinite(distance) || distance <= 0) distance = 300;
  distance = Math.min(LIMITS.distanceMax, Math.max(LIMITS.distanceMin, distance));
  let space = Number(raw.space);
  if (!Number.isFinite(space) || space <= 0) space = 0;
  space = Math.min(LIMITS.spaceMax, space);
  return { text, level, method, distance, space };
}

// 寸法の計算。返り値の長さはすべて mm
function plan(input) {
  const s = normalize(input);
  const bytes = Qr.utf8(s.text).length;
  const version = s.text ? Qr.fitVersion(bytes, s.level) : 0;
  const result = {
    input: s,
    bytes,
    version,
    modules: version ? Qr.sizeOf(version) : 0,
    quietModules: QUIET_MODULES,
    capacity: version ? Qr.byteCapacity(version, s.level) : 0,
    tooLong: !!s.text && !version,
    empty: !s.text,
  };
  if (!version) return result;

  const method = METHODS[s.method];
  const byDistance = s.distance / DISTANCE_RATIO;
  const byPrint = method.minModule;
  const minModule = snapModule(Math.max(byDistance, byPrint), s.method);
  const module = snapModule(Math.max(byDistance, byPrint) * COMFORT, s.method);
  const span = result.modules + QUIET_MODULES * 2;
  Object.assign(result, {
    limitedBy: byPrint > byDistance ? 'print' : 'distance',
    byDistance,
    byPrint,
    minModule,
    module,
    min: { code: minModule * result.modules, quiet: minModule * QUIET_MODULES, total: minModule * span },
    recommended: { code: module * result.modules, quiet: module * QUIET_MODULES, total: module * span },
    fit: null,
  });

  // 置ける幅が分かっていれば、その幅で足りるか、その幅なら何mmまで離れて読めるか
  if (s.space > 0) {
    const fitModule = s.space / span;
    const printable = fitModule >= byPrint;
    result.fit = {
      space: s.space,
      module: fitModule,
      code: fitModule * result.modules,
      ok: fitModule >= minModule,
      comfortable: fitModule >= module,
      printable,
      maxDistance: printable ? fitModule * DISTANCE_RATIO : 0,
    };
  }
  result.notes = notes(result);
  return result;
}

// 結果に添える注意。{ level: 'ok' | 'warn' | 'ng', text }
function notes(r) {
  const out = [];
  const s = r.input;
  if (r.fit) {
    if (!r.fit.printable) {
      out.push({ level: 'ng', text: `置ける幅 ${fmt(s.space)}mm では、1マスが ${fmt(r.fit.module, 2)}mm になり、この印刷方法の目安（${fmt(r.byPrint, 2)}mm）より細かくなります。中身を短くするか、置く場所を広げてください。` });
    } else if (!r.fit.ok) {
      out.push({ level: 'ng', text: `置ける幅 ${fmt(s.space)}mm では足りません。この幅で読めるのは、およそ ${fmtDistance(r.fit.maxDistance)} までです。` });
    } else if (!r.fit.comfortable) {
      out.push({ level: 'warn', text: `置ける幅 ${fmt(s.space)}mm には収まりますが、ゆとりは少なめです。印刷した実物を、実際の距離で試してください。` });
    } else {
      out.push({ level: 'ok', text: `置ける幅 ${fmt(s.space)}mm に、ゆとりを持って収まります（およそ ${fmtDistance(r.fit.maxDistance)} まで離れても読める大きさ）。` });
    }
  }
  if (r.version >= 10) {
    out.push({ level: 'warn', text: `中身が長いため、1辺 ${r.modules} マスの細かいコードになります。URL を短くすると、同じ大きさでも1マスが大きくなり、読み取りやすくなります。` });
  }
  if (s.level === 'L' && s.distance >= 1000) {
    out.push({ level: 'warn', text: '離れた場所や屋外に貼るものは、汚れや反射で一部が読めなくなりがちです。誤り訂正レベルは M 以上をおすすめします。' });
  }
  if (r.limitedBy === 'print') {
    out.push({ level: 'ok', text: `この距離なら、大きさを決めているのは印刷の細かさ（1マス ${fmt(r.byPrint, 2)}mm 以上）です。` });
  }
  return out;
}

// 色の組み合わせの確認。暗いマスが背景より暗いか（反転していないか）と、明るさの比
function parseHex(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function luminance(rgb) {
  const [r, g, b] = rgb.map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function colorCheck(dark, light) {
  const a = parseHex(dark);
  const b = parseHex(light);
  if (!a || !b) return { ok: false, level: 'ng', ratio: 0, inverted: false, text: '色の指定を読み取れません。' };
  const la = luminance(a);
  const lb = luminance(b);
  const ratio = (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  const inverted = la > lb;
  let level = 'ok';
  let text = `明るさの比は ${roundTo(ratio, 1)} : 1 です。`;
  if (inverted) {
    level = 'ng';
    text += 'マスの色が背景より明るい「白黒反転」になっています。読み取れないアプリがあるので、濃い色のマスを明るい地に置いてください。';
  } else if (ratio < 4) {
    level = 'ng';
    text += 'マスと背景の差が小さく、読み取れないことがあります。マスをもっと濃く、背景をもっと明るくしてください。';
  } else if (ratio < 7) {
    level = 'warn';
    text += '読み取れる見込みはありますが、暗い場所や印刷のにじみで差が縮みます。できれば黒に近い色を使ってください。';
  } else {
    text += 'マスと背景の差は十分です。';
  }
  return { ok: level !== 'ng', level, ratio, inverted, text };
}

// 中身が読み取った人にどう見えるか。URL ならドメインを出し、http や前後の空白に注意を出す
function describeTarget(text) {
  const s = String(text || '');
  if (!s) return null;
  const trimmed = s.trim();
  const issues = [];
  if (trimmed !== s) issues.push('前後に空白や改行が入っています。そのまま中身に入るので、消してください。');
  let url = null;
  if (/^https?:\/\//i.test(trimmed) && !/\s/.test(trimmed)) {
    try {
      url = new URL(trimmed);
    } catch {
      url = null;
    }
  }
  if (!url) {
    return { kind: 'text', host: '', issues, text: 'URL ではない文字です。読み取ったアプリによって、文字として表示されたり、検索語として扱われたりします。' };
  }
  if (url.protocol === 'http:') issues.push('http:// で始まっています。https:// で開けるページなら、https:// にしてください。');
  return { kind: 'url', host: url.hostname, issues, text: `読み取った人には、行き先として「${url.hostname}」が表示されます。` };
}

// 表示用の数値。mm は小数1桁（細かいものは2桁）、距離は cm か m
function fmt(n, digits) {
  return String(roundTo(n, Number.isInteger(digits) ? digits : 1));
}

function fmtDistance(mm) {
  if (mm >= 1000) return `${fmt(mm / 1000, 1)}m`;
  return `${Math.round(mm / 10)}cm`;
}

return {
  DISTANCE_RATIO, COMFORT, QUIET_MODULES, METHODS, USES, LIMITS,
  normalize, plan, snapModule, colorCheck, parseHex, describeTarget, fmt, fmtDistance,
};
});
