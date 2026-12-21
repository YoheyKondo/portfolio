/* オトナラシの測定ロジック（ITU-R BS.1770-5 の統合ラウドネスとトゥルーピーク、EBU Tech 3342 のラウドネスレンジ）。
   画面（app.js）と Web Worker（worker.js）から使い、Node.js のテストからは require で読む。
   チャンネルごとに「100ms ごとの K 特性後の二乗和」とピークを求め（analyzeChannel）、
   あとでチャンネルの重みを掛けて足し合わせる（combine）。1 チャンネルずつ Worker に渡せるので、
   長いファイルでも全チャンネルの複製を同時にメモリへ持たずに済む */
(function (root) {
  'use strict';

  /* K 特性の 2 段のフィルタ（前段の高域シェルフと、RLB の高域通過）。
     BS.1770 は 48kHz の係数だけを表で示すため、ほかのサンプリング周波数でも同じ特性になるよう、
     アナログの原型（中心周波数・Q・利得）から双一次変換で係数を作る（libebur128 と同じ求め方）。
     48kHz では BS.1770-5 の表 1・表 2 の値と小数 10 桁以上で一致する（tests で確かめる） */
  function kWeighting(fs) {
    let f0 = 1681.974450955533, G = 3.999843853973347, Q = 0.7071752369554196;
    let K = Math.tan(Math.PI * f0 / fs);
    const Vh = Math.pow(10, G / 20);
    const Vb = Math.pow(Vh, 0.4996667741545416);
    let a0 = 1 + K / Q + K * K;
    const pre = {
      b: [(Vh + Vb * K / Q + K * K) / a0, 2 * (K * K - Vh) / a0, (Vh - Vb * K / Q + K * K) / a0],
      a: [2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0]
    };
    f0 = 38.13547087602444; Q = 0.5003270373238773;
    K = Math.tan(Math.PI * f0 / fs);
    a0 = 1 + K / Q + K * K;
    const rlb = { b: [1, -2, 1], a: [2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0] };
    return { pre: pre, rlb: rlb };
  }

  /* BS.1770-5 附属書 2 の 4 倍オーバーサンプリング用 FIR（48 タップ、4 相）。表の値をそのまま写した。
     各相は元の標本の間の 1/8・3/8・5/8・7/8 の位置を補間する */
  const TP_PHASES = [
    [0.0017089843750, 0.0109863281250, -0.0196533203125, 0.0332031250000, -0.0594482421875, 0.1373291015625,
      0.9721679687500, -0.1022949218750, 0.0476074218750, -0.0266113281250, 0.0148925781250, -0.0083007812500],
    [-0.0291748046875, 0.0292968750000, -0.0517578125000, 0.0891113281250, -0.1665039062500, 0.4650878906250,
      0.7797851562500, -0.2003173828125, 0.1015625000000, -0.0582275390625, 0.0330810546875, -0.0189208984375],
    [-0.0189208984375, 0.0330810546875, -0.0582275390625, 0.1015625000000, -0.2003173828125, 0.7797851562500,
      0.4650878906250, -0.1665039062500, 0.0891113281250, -0.0517578125000, 0.0292968750000, -0.0291748046875],
    [-0.0083007812500, 0.0148925781250, -0.0266113281250, 0.0476074218750, -0.1022949218750, 0.9721679687500,
      0.1373291015625, -0.0594482421875, 0.0332031250000, -0.0196533203125, 0.0109863281250, 0.0017089843750]
  ];
  const TAPS = 12;
  const TP_FLAT = new Float64Array([].concat.apply([], TP_PHASES));
  const TP_L1 = Math.max.apply(null, TP_PHASES.map((c) => c.reduce((s, v) => s + Math.abs(v), 0)));

  /* 100ms の区切り（j 番目の区切りの先頭の標本の番号）。44.1kHz・48kHz では割り切れるが、
     割り切れない周波数でも区切りの長さの合計が元の長さと一致するよう、丸めて求める */
  function subBlockEdges(length, fs) {
    const step = fs / 10;
    const n = Math.floor(length / step);
    const edges = new Float64Array(n + 1);
    for (let j = 0; j <= n; j++) edges[j] = Math.round(j * step);
    return edges;
  }

  /* トゥルーピーク（4 倍に補間した値の絶対値の最大）。補間点は元の標本の位置そのものを通らないため、
     サンプルピークから始めて、それより大きい補間値があれば採る（libebur128 と同じ扱い。表示が低く出ることを避ける）。
     補間値は「その前 12 標本の絶対値の最大 × 係数の絶対値の和」を超えないので、64 標本ずつ区切って、
     そこで今の値を超えようがない区間は計算を省く（結果は変わらず、大きな音の近くだけ 48 回の掛け算をする） */
  function truePeakOf(x, samplePeak) {
    const n = x.length;
    const at = (i) => (i >= 0 && i < n ? x[i] : 0);
    let peak = samplePeak;
    const C = 64;
    for (let start = 0; start < n + TAPS; start += C) {
      const end = Math.min(start + C, n + TAPS);  // 末尾の後ろも 0 を足して補間し切る
      const lo = Math.max(0, start - TAPS + 1), hi = Math.min(n, end);
      let m = 0;
      for (let k = lo; k < hi; k++) { const v = x[k]; const a = v < 0 ? -v : v; if (a > m) m = a; }
      if (m * TP_L1 <= peak) continue;
      for (let i = start; i < end; i++) {
        // 直近 12 標本を一度だけ読み、4 相の内積をまとめて求める
        let w0, w1, w2, w3, w4, w5, w6, w7, w8, w9, w10, w11;
        if (i >= TAPS - 1 && i < n) {
          w0 = x[i]; w1 = x[i - 1]; w2 = x[i - 2]; w3 = x[i - 3]; w4 = x[i - 4]; w5 = x[i - 5];
          w6 = x[i - 6]; w7 = x[i - 7]; w8 = x[i - 8]; w9 = x[i - 9]; w10 = x[i - 10]; w11 = x[i - 11];
        } else {
          w0 = at(i); w1 = at(i - 1); w2 = at(i - 2); w3 = at(i - 3); w4 = at(i - 4); w5 = at(i - 5);
          w6 = at(i - 6); w7 = at(i - 7); w8 = at(i - 8); w9 = at(i - 9); w10 = at(i - 10); w11 = at(i - 11);
        }
        for (let o = 0; o < 48; o += TAPS) {
          const c = TP_FLAT;
          const s = c[o] * w0 + c[o + 1] * w1 + c[o + 2] * w2 + c[o + 3] * w3 + c[o + 4] * w4 + c[o + 5] * w5 +
            c[o + 6] * w6 + c[o + 7] * w7 + c[o + 8] * w8 + c[o + 9] * w9 + c[o + 10] * w10 + c[o + 11] * w11;
          const a = s < 0 ? -s : s;
          if (a > peak) peak = a;
        }
      }
    }
    return peak;
  }

  /* 1 チャンネル分の解析。K 特性をかけた値の二乗を 100ms ごとに足し、
     サンプルピーク（標本の絶対値の最大）とトゥルーピーク（4 倍に補間した値の絶対値の最大）を求める */
  function analyzeChannel(x, fs) {
    const k = kWeighting(fs);
    const edges = subBlockEdges(x.length, fs);
    const nSub = edges.length - 1;
    const sums = new Float64Array(nSub);
    const pb0 = k.pre.b[0], pb1 = k.pre.b[1], pb2 = k.pre.b[2], pa1 = k.pre.a[0], pa2 = k.pre.a[1];
    const ra1 = k.rlb.a[0], ra2 = k.rlb.a[1];  // RLB の分子は 1, −2, 1
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;   // 前段の状態
    let z1 = 0, z2 = 0;                   // RLB 段の状態（入力は前段の出力 y）
    let w1 = 0, w2 = 0;                   // RLB 段の出力の状態
    let sub = 0, nextEdge = nSub > 0 ? edges[1] : Infinity, acc = 0;
    let samplePeak = 0;
    for (let i = 0; i < x.length; i++) {
      const v = x[i];
      const av = v < 0 ? -v : v;
      if (av > samplePeak) samplePeak = av;
      const y = pb0 * v + pb1 * x1 + pb2 * x2 - pa1 * y1 - pa2 * y2;
      x2 = x1; x1 = v; y2 = y1; y1 = y;
      const w = y - 2 * z1 + z2 - ra1 * w1 - ra2 * w2;
      z2 = z1; z1 = y; w2 = w1; w1 = w;
      if (i >= nextEdge) { sums[sub++] = acc; acc = 0; nextEdge = sub < nSub ? edges[sub + 1] : Infinity; }
      if (sub < nSub) acc += w * w;
    }
    if (sub < nSub) sums[sub] = acc;
    const truePeak = truePeakOf(x, samplePeak);
    return { sums: sums, length: x.length, samplePeak: samplePeak, truePeak: truePeak };
  }

  /* チャンネルの重み（BS.1770-5 表 3）。L・R・C は 1.0、サラウンドの左右は 1.41、LFE は数えない。
     6 チャンネルは Web Audio の 5.1 の並び（L・R・C・LFE・SL・SR）とみなす。
     モノラルは規格どおり 1 チャンネルとして測るが、monoAsStereo のときは左右に同じ音がある 2 チャンネルとして +3dB で数える */
  function channelWeights(n, opts) {
    if (n === 6) return [1, 1, 1, 0, 1.41, 1.41];
    if (n === 1 && opts && opts.monoAsStereo) return [2];
    const w = [];
    for (let i = 0; i < n; i++) w.push(1);
    return w;
  }

  const toLufs = (power) => (power > 0 ? -0.691 + 10 * Math.log10(power) : -Infinity);
  const toDb = (amp) => (amp > 0 ? 20 * Math.log10(amp) : -Infinity);

  /* 窓の長さ（100ms の区切りいくつ分か）ごとの、重みつき平均二乗の列。
     足し引きでずらしていく書き方は、大きな音のあとの静かな区間に丸めの誤差が残ってゲートの判定を狂わせるので、
     窓ごとに足し直す（窓は 4 個か 30 個なので軽い） */
  function windowPowers(total, counts, len) {
    const n = total.length - len + 1;
    if (n <= 0) return new Float64Array(0);
    const out = new Float64Array(n);
    for (let j = 0; j < n; j++) {
      let s = 0, c = 0;
      for (let k = j; k < j + len; k++) { s += total[k]; c += counts[k]; }
      out[j] = c > 0 ? s / c : 0;
    }
    return out;
  }

  /* 統合ラウドネス。400ms のブロックを 100ms ずつずらし（75% の重なり）、
     -70 LUFS 以下のブロックを除いて（絶対ゲート）、残りの平均より 10 LU 低いブロックも除いた（相対ゲート）平均 */
  function gatedLoudness(blocks) {
    let s = 0, n = 0;
    for (let j = 0; j < blocks.length; j++) if (toLufs(blocks[j]) > -70) { s += blocks[j]; n++; }
    if (n === 0) return -Infinity;
    const rel = toLufs(s / n) - 10;
    let s2 = 0, n2 = 0;
    for (let j = 0; j < blocks.length; j++) {
      const l = toLufs(blocks[j]);
      if (l > -70 && l > rel) { s2 += blocks[j]; n2++; }
    }
    return n2 ? toLufs(s2 / n2) : -Infinity;
  }

  /* ラウドネスレンジ（EBU Tech 3342）。3 秒の短時間ラウドネスを 100ms ごとに求め、
     -70 LUFS の絶対ゲートと、平均より 20 LU 低い相対ゲートを通った値の、10% 点から 95% 点までの幅 */
  function loudnessRange(shortPowers) {
    const abs = [];
    let s = 0;
    for (let j = 0; j < shortPowers.length; j++) {
      const l = toLufs(shortPowers[j]);
      if (l > -70) { abs.push(l); s += shortPowers[j]; }
    }
    if (!abs.length) return 0;
    const rel = toLufs(s / abs.length) - 20;
    const v = abs.filter((l) => l > rel).sort((a, b) => a - b);
    if (!v.length) return 0;
    const at = (q) => v[Math.min(v.length - 1, Math.max(0, Math.round((v.length - 1) * q)))];
    return at(0.95) - at(0.10);
  }

  /* 解析したチャンネルを重みつきで足し合わせ、指標をまとめる */
  function combine(chans, fs, opts) {
    if (!chans.length) throw new Error('音声のチャンネルがありません');
    const weights = channelWeights(chans.length, opts);
    const length = chans[0].length;
    const edges = subBlockEdges(length, fs);
    const nSub = edges.length - 1;
    const total = new Float64Array(nSub);
    const counts = new Float64Array(nSub);
    for (let j = 0; j < nSub; j++) counts[j] = edges[j + 1] - edges[j];
    let samplePeak = 0, truePeak = 0;
    chans.forEach((c, i) => {
      for (let j = 0; j < nSub; j++) total[j] += weights[i] * (c.sums[j] || 0);
      if (c.samplePeak > samplePeak) samplePeak = c.samplePeak;
      if (c.truePeak > truePeak) truePeak = c.truePeak;
    });
    const blocks = windowPowers(total, counts, 4);
    const shorts = windowPowers(total, counts, 30);
    let momentaryMax = -Infinity, shortMax = -Infinity;
    for (let j = 0; j < blocks.length; j++) momentaryMax = Math.max(momentaryMax, toLufs(blocks[j]));
    for (let j = 0; j < shorts.length; j++) shortMax = Math.max(shortMax, toLufs(shorts[j]));
    // 推移のグラフ用：1 秒ごとの短時間ラウドネス（3 秒に満たない短いファイルは 400ms の値）
    const series = [];
    const src = shorts.length ? shorts : blocks;
    const off = shorts.length ? 3 : 0.4;
    for (let j = 0; j < src.length; j += 10) series.push([off + j / 10, toLufs(src[j])]);
    return {
      duration: length / fs,
      channels: chans.length,
      integrated: gatedLoudness(blocks),
      truePeak: toDb(truePeak),
      samplePeak: toDb(samplePeak),
      momentaryMax: momentaryMax,
      shortTermMax: shortMax,
      lra: loudnessRange(shorts),
      series: series,
      tooShort: blocks.length === 0
    };
  }

  /* channels: Float32Array の配列（チャンネルごと）、fs: サンプリング周波数 */
  function measure(channels, fs, opts) {
    return combine(channels.map((x) => analyzeChannel(x, fs)), fs, opts);
  }

  /* ---------- 補正量の計算 ---------- */

  function median(values) {
    const v = values.filter(Number.isFinite).sort((a, b) => a - b);
    if (!v.length) return NaN;
    const m = v.length >> 1;
    return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
  }

  /* シリーズ全体の中央値・最小・最大・ばらつきの幅（最大 − 最小） */
  function summarize(results) {
    const v = results.map((r) => r.integrated).filter(Number.isFinite);
    if (!v.length) return { count: 0, median: NaN, min: NaN, max: NaN, spread: NaN };
    const min = Math.min.apply(null, v), max = Math.max.apply(null, v);
    return { count: v.length, median: median(v), min: min, max: max, spread: max - min };
  }

  /* 1 ファイル分の補正。gain は目標との差、peakAfter は一律に gain dB 変えたときのトゥルーピーク。
     ピークの上限（ceiling）を超える場合、リミッターなしで上げられるのは headroom dB まで */
  function plan(result, target, ceiling) {
    if (!Number.isFinite(result.integrated) || !Number.isFinite(target)) return null;
    const gain = target - result.integrated;
    const peakAfter = Number.isFinite(result.truePeak) ? result.truePeak + gain : -Infinity;
    const headroom = Number.isFinite(result.truePeak) ? ceiling - result.truePeak : Infinity;
    return { gain: gain, peakAfter: peakAfter, over: peakAfter > ceiling + 1e-9, headroom: headroom };
  }

  /* 表示用の数値。sign: 正の数にも + を付ける */
  function fmt(v, sign) {
    if (v === -Infinity) return '−∞';
    if (!Number.isFinite(v)) return '—';
    const r = Math.round(v * 10) / 10;
    const s = Math.abs(r).toFixed(1);
    if (r === 0) return sign ? '±0.0' : '0.0';
    return (r < 0 ? '−' : sign ? '+' : '') + s;
  }

  function fmtTime(sec) {
    if (!Number.isFinite(sec)) return '—';
    const s = Math.round(sec);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    const two = (n) => String(n).padStart(2, '0');
    return h ? h + ':' + two(m) + ':' + two(r) : m + ':' + two(r);
  }

  /* タブ区切りのテキスト（表計算に貼れる）。1 行目は見出し。数値は ASCII の - と + で書く */
  function toText(rows, target, ceiling) {
    const num = (v, sign) => (Number.isFinite(v) ? (sign && v > 0 ? '+' : '') + v.toFixed(1) : '');
    const clean = (s) => String(s).replace(/[\t\r\n]+/g, ' ');
    const lines = ['ファイル\t統合ラウドネス(LUFS)\tトゥルーピーク(dBTP)\t補正量(dB)\t補正後のピーク(dBTP)\t注意'];
    rows.forEach((row) => {
      const r = row.result, p = r ? plan(r, target, ceiling) : null;
      let note = '';
      if (!r) note = row.error || '測れませんでした';
      else if (p && p.over) note = 'ピークが ' + num(ceiling) + ' dBTP を超える（上げられるのは ' + num(p.headroom, true) + ' dB まで）';
      lines.push([clean(row.name), r ? num(r.integrated) : '', r ? num(r.truePeak) : '',
        p ? num(p.gain, true) : '', p ? num(p.peakAfter) : '', clean(note)].join('\t'));
    });
    lines.push('目標\t' + num(target) + ' LUFS\tピークの上限\t' + num(ceiling) + ' dBTP');
    return lines.join('\n');
  }

  const api = {
    kWeighting: kWeighting, TP_PHASES: TP_PHASES, subBlockEdges: subBlockEdges,
    analyzeChannel: analyzeChannel, channelWeights: channelWeights, combine: combine, measure: measure,
    gatedLoudness: gatedLoudness, loudnessRange: loudnessRange, toLufs: toLufs, toDb: toDb,
    median: median, summarize: summarize, plan: plan, fmt: fmt, fmtTime: fmtTime, toText: toText
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Loudness = api;
})(typeof self !== 'undefined' ? self : this);
