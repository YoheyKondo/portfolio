/* テキスト差分：画面に依存しない処理。ブラウザでは window.TextDiff、Node では module.exports で使う。
   行の差分は Myers の O(ND) 法（中央のスネークで二分する線形空間の形）で求め、
   変わった行の中は同じ方法を文字（コードポイント）に使って、違う部分を示す */
(function (root) {
  'use strict';

  var MAX_LINES = 10000;
  var MAX_CHARS = 1000000;
  var CONTEXT = 3;
  var CHAR_LINE_MAX = 1000; // これより長い行は文字単位で比べず、行ごと変わったものとして示す
  var CHAR_BUDGET = 2000000; // 1 回の比較で文字単位に比べる文字数の合計の上限

  /* ---------- 列の差分（Myers） ---------- */

  /* a と b（数の配列）の最長共通部分列を、一致した位置の組 [i, j] の配列で返す。
     O(ND) の素直な形は D ごとの配列を全部残すと O(D^2) の記憶が要るため、
     両端から同時に探して出会った点で二分し、記憶を O(N+M) に抑える */
  function lcs(a, b) {
    var out = [];

    function bisect(aLo, aHi, bLo, bHi) {
      var n = aHi - aLo, m = bHi - bLo;
      var max = Math.ceil((n + m) / 2);
      var off = max, len = 2 * max + 2;
      var v1 = new Int32Array(len).fill(-1), v2 = new Int32Array(len).fill(-1);
      v1[off + 1] = 0;
      v2[off + 1] = 0;
      var delta = n - m, front = (delta & 1) !== 0;
      var k1s = 0, k1e = 0, k2s = 0, k2e = 0;
      for (var d = 0; d < max; d++) {
        for (var k1 = -d + k1s; k1 <= d - k1e; k1 += 2) {
          var i1 = off + k1, x1;
          if (k1 === -d || (k1 !== d && v1[i1 - 1] < v1[i1 + 1])) x1 = v1[i1 + 1]; else x1 = v1[i1 - 1] + 1;
          var y1 = x1 - k1;
          while (x1 < n && y1 < m && a[aLo + x1] === b[bLo + y1]) { x1++; y1++; }
          v1[i1] = x1;
          if (x1 > n) k1e += 2;
          else if (y1 > m) k1s += 2;
          else if (front) {
            var j2 = off + delta - k1;
            if (j2 >= 0 && j2 < len && v2[j2] !== -1 && x1 >= n - v2[j2]) return [aLo + x1, bLo + y1];
          }
        }
        for (var k2 = -d + k2s; k2 <= d - k2e; k2 += 2) {
          var i2 = off + k2, x2;
          if (k2 === -d || (k2 !== d && v2[i2 - 1] < v2[i2 + 1])) x2 = v2[i2 + 1]; else x2 = v2[i2 - 1] + 1;
          var y2 = x2 - k2;
          while (x2 < n && y2 < m && a[aHi - 1 - x2] === b[bHi - 1 - y2]) { x2++; y2++; }
          v2[i2] = x2;
          if (x2 > n) k2e += 2;
          else if (y2 > m) k2s += 2;
          else if (!front) {
            var j1 = off + delta - k2;
            if (j1 >= 0 && j1 < len && v1[j1] !== -1) {
              var xa = v1[j1], ya = off + xa - j1;
              if (xa >= n - x2) return [aLo + xa, bLo + ya];
            }
          }
        }
      }
      return null; // 共通するものがない
    }

    function walk(aLo, aHi, bLo, bHi) {
      while (aLo < aHi && bLo < bHi && a[aLo] === b[bLo]) { out.push([aLo, bLo]); aLo++; bLo++; }
      var sa = aHi, sb = bHi;
      while (sa > aLo && sb > bLo && a[sa - 1] === b[sb - 1]) { sa--; sb--; }
      if (aLo < sa && bLo < sb) {
        var mid = bisect(aLo, sa, bLo, sb);
        if (mid) { walk(aLo, mid[0], bLo, mid[1]); walk(mid[0], sa, mid[1], sb); }
      }
      for (var t = 0; t < aHi - sa; t++) out.push([sa + t, sb + t]);
    }

    walk(0, a.length, 0, b.length);
    return out;
  }

  /* 一致が何通りもあるとき（同じ行を足した、など）に、変わった行の塊を GNU diff と同じ向きにずらす。
     GNU diff の shift_boundaries と同じ手順：塊をできるだけ前の変化とつなげ、次にできるだけ後ろへ動かし、
     最後に相手のファイルの変化と向かい合う位置があればそこまで戻す。
     ch・och は前後に番兵の 0 を 1 つずつ足した配列（位置 x は x + 1 に入れる） */
  function shiftBoundaries(eq, ch, och) {
    var n = eq.length, i = 0, j = 0;
    for (;;) {
      while (i < n && !ch[i + 1]) { while (och[(j++) + 1]) { /* 相手側の変化を飛ばす */ } i++; }
      if (i === n) break;
      var start = i;
      while (ch[(++i) + 1]) { /* 塊の終わりまで */ }
      while (och[j + 1]) j++;
      var runlength, corresponding;
      do {
        runlength = i - start;
        while (start && eq[start - 1] === eq[i - 1]) {
          ch[(--start) + 1] = 1;
          ch[(--i) + 1] = 0;
          while (ch[start]) start--;
          while (och[(--j) + 1]) { /* 相手側の変化を戻る */ }
        }
        corresponding = och[j] ? i : n;
        while (i !== n && eq[start] === eq[i]) {
          ch[(start++) + 1] = 0;
          ch[(i++) + 1] = 1;
          while (ch[i + 1]) i++;
          while (och[(++j) + 1]) corresponding = i;
        }
      } while (runlength !== i - start);
      while (corresponding < i) {
        ch[(--start) + 1] = 1;
        ch[(--i) + 1] = 0;
        while (och[(--j) + 1]) { /* 相手側の変化を戻る */ }
      }
    }
  }

  /* 片方にしか出てこない要素は共通部分列に入りえないので、先に除いてから比べる（全く違う入力が一瞬で済む）。
     結果は差分の区切り [{ eq, a, b, aLen, bLen }] で返す。同じ区切りが続くことはなく、一致と変化が交互に並ぶ */
  function diffSeq(a, b) {
    var inA = new Set(a), inB = new Set(b);
    var fa = [], fb = [], xa = [], xb = [];
    for (var i = 0; i < a.length; i++) if (inB.has(a[i])) { fa.push(i); xa.push(a[i]); }
    for (var j = 0; j < b.length; j++) if (inA.has(b[j])) { fb.push(j); xb.push(b[j]); }
    var pairs = lcs(xa, xb);
    var chA = new Uint8Array(a.length + 2).fill(1), chB = new Uint8Array(b.length + 2).fill(1);
    chA[0] = chA[a.length + 1] = chB[0] = chB[b.length + 1] = 0;
    for (var p = 0; p < pairs.length; p++) { chA[fa[pairs[p][0]] + 1] = 0; chB[fb[pairs[p][1]] + 1] = 0; }
    shiftBoundaries(a, chA, chB);
    shiftBoundaries(b, chB, chA);
    var blocks = [];
    var ia = 0, ib = 0;
    while (ia < a.length || ib < b.length) {
      if (chA[ia + 1] || chB[ib + 1]) {
        var sa = ia, sb = ib;
        while (chA[ia + 1]) ia++;
        while (chB[ib + 1]) ib++;
        blocks.push({ eq: false, a: sa, b: sb, aLen: ia - sa, bLen: ib - sb });
      } else {
        var last = blocks[blocks.length - 1];
        if (last && last.eq) { last.aLen++; last.bLen++; } else blocks.push({ eq: true, a: ia, b: ib, aLen: 1, bLen: 1 });
        ia++;
        ib++;
      }
    }
    return blocks;
  }

  /* ---------- 行 ---------- */

  // 改行（LF）で分ける。CR は行の中身として残す（diff -u と同じ）。最後に改行がなければ noEol
  function splitLines(text) {
    var s = String(text);
    if (s === '') return { lines: [], noEol: false };
    var lines = s.split('\n');
    var noEol = lines[lines.length - 1] !== '';
    if (!noEol) lines.pop();
    return { lines: lines, noEol: noEol };
  }

  var WS = /[ \t\r\f\v]+/g;
  // 比べるときの見かた。空白の量の違いを無視（diff -b と同じく、行末の空白は消し、続く空白は 1 つに）・大文字小文字を無視（diff -i）
  function lineKey(line, opt) {
    var k = line;
    if (opt.ignoreCase) k = k.toLowerCase();
    if (opt.ignoreWhitespace) k = k.replace(/[ \t\r\f\v]+$/, '').replace(WS, ' ');
    return k;
  }

  function checkLimits(a, b) {
    var sides = [['変更前', a], ['変更後', b]];
    for (var i = 0; i < 2; i++) {
      var t = sides[i][1];
      if (t.text.length > MAX_CHARS) return sides[i][0] + 'の文章が長すぎます（' + MAX_CHARS.toLocaleString() + ' 文字まで）';
      if (t.lines.length > MAX_LINES) return sides[i][0] + 'の文章の行が多すぎます（' + t.lines.length.toLocaleString() + ' 行。' + MAX_LINES.toLocaleString() + ' 行まで）';
    }
    return '';
  }

  /* 2 つの文章を比べる。戻り値 { a, b, blocks, stats, identical } か { error }。
     blocks の各要素は { eq, a, b, aLen, bLen, ignorable }（a・b は 0 始まりの行の位置） */
  function compare(textA, textB, opt) {
    opt = opt || {};
    var A = splitLines(textA), B = splitLines(textB);
    A.text = String(textA);
    B.text = String(textB);
    var err = checkLimits(A, B);
    if (err) return { error: err };
    var ids = new Map();
    function toIds(side) {
      return side.lines.map(function (line, i) {
        var key = lineKey(line, opt);
        // 最後に改行がない行は、改行のある同じ行とは別のものとして扱う（diff -u と同じ）。-b では改行も空白とみなして区別しない
        if (side.noEol && i === side.lines.length - 1 && !opt.ignoreWhitespace) key += '\n';
        var id = ids.get(key);
        if (id === undefined) { id = ids.size; ids.set(key, id); }
        return id;
      });
    }
    var blocks = diffSeq(toIds(A), toIds(B));
    var stats = { added: 0, removed: 0, changed: 0, ignored: 0 };
    blocks.forEach(function (bl) {
      if (bl.eq) return;
      bl.ignorable = !!opt.ignoreBlank && allBlank(A.lines, bl.a, bl.aLen, opt) && allBlank(B.lines, bl.b, bl.bLen, opt);
      if (bl.ignorable) { stats.ignored += Math.max(bl.aLen, bl.bLen); return; }
      bl.pairs = pairLines(A.lines.slice(bl.a, bl.a + bl.aLen), B.lines.slice(bl.b, bl.b + bl.bLen));
      var paired = bl.pairs.filter(function (pr) { return pr[0] >= 0 && pr[1] >= 0; }).length;
      stats.changed += paired;
      stats.removed += bl.aLen - paired;
      stats.added += bl.bLen - paired;
    });
    var identical = blocks.every(function (bl) { return bl.eq || bl.ignorable; });
    return { a: A, b: B, blocks: blocks, stats: stats, identical: identical, opt: opt };
  }

  function allBlank(lines, from, len, opt) {
    for (var i = from; i < from + len; i++) if (lineKey(lines[i], opt) !== '') return false;
    return true;
  }

  /* ---------- 文字の差分 ---------- */

  function codePoints(s) { return Array.from(s); }

  /* 変わった 2 行の中の違いを、それぞれの側の区切り [{ text, changed }] で返す。
     1〜2 文字だけ一致して前後が違う、というような細切れは読みにくいので、違う部分にまとめる */
  function charDiff(lineA, lineB) {
    var ca = codePoints(lineA), cb = codePoints(lineB);
    var map = new Map();
    function ids(arr) { return arr.map(function (c) { var v = map.get(c); if (v === undefined) { v = map.size; map.set(c, v); } return v; }); }
    var blocks = diffSeq(ids(ca), ids(cb));
    var same = 0;
    blocks.forEach(function (bl) { if (bl.eq) same += bl.aLen; });
    if (same * 10 < Math.max(ca.length, cb.length) * 3) {
      return { a: [{ text: lineA, changed: lineA !== '' }], b: [{ text: lineB, changed: lineB !== '' }], similar: false };
    }
    for (var i = 1; i < blocks.length - 1; i++) {
      if (blocks[i].eq && blocks[i].aLen <= 2 && !blocks[i - 1].eq && !blocks[i + 1].eq) blocks[i].merge = true;
    }
    function side(chars, key, lenKey) {
      var segs = [];
      blocks.forEach(function (bl) {
        var text = chars.slice(bl[key], bl[key] + bl[lenKey]).join('');
        if (!text) return;
        var changed = !bl.eq || !!bl.merge;
        var last = segs[segs.length - 1];
        if (last && last.changed === changed) last.text += text; else segs.push({ text: text, changed: changed });
      });
      return segs;
    }
    return { a: side(ca, 'a', 'aLen'), b: side(cb, 'b', 'bLen'), similar: true };
  }

  /* ---------- 変わった行の組み合わせ ---------- */

  var PAIR_CELLS = 2500; // 組み合わせを探す区切りの大きさの上限（前の行数 × 後の行数）
  var PAIR_MIN = 0.4; // これより似ていない行どうしは組にしない

  // 2 文字ずつの組（バイグラム）の重なりで、2 行がどれだけ似ているかを 0〜1 で表す（Dice 係数）
  function bigrams(line) {
    var cs = codePoints(line), m = new Map();
    for (var i = 0; i + 1 < cs.length; i++) { var k = cs[i] + cs[i + 1]; m.set(k, (m.get(k) || 0) + 1); }
    return { map: m, n: Math.max(0, cs.length - 1), text: line };
  }
  function similarity(x, y) {
    if (x.text === y.text) return 1;
    if (!x.n || !y.n) return x.text.trim() === y.text.trim() ? 1 : 0;
    var common = 0;
    x.map.forEach(function (c, k) { var d = y.map.get(k); if (d) common += Math.min(c, d); });
    return 2 * common / (x.n + y.n);
  }

  /* 変わった区切りの中で、似ている行どうしを順番を崩さずに組にする（似ている度合いの合計が最大になる組み方）。
     上から順に組にするだけだと、1 行足したあとの行がすべて別の行と向かい合ってしまうため。
     戻り値は [前の位置, 後の位置] の配列で、組にならない側は -1。大きすぎる区切りは上から順に組にする */
  function pairLines(aLines, bLines) {
    var n = aLines.length, m = bLines.length, out = [], k;
    if (!n || !m || n * m > PAIR_CELLS) {
      for (k = 0; k < Math.max(n, m); k++) out.push([k < n ? k : -1, k < m ? k : -1]);
      return out;
    }
    var ga = aLines.map(bigrams), gb = bLines.map(bigrams);
    var sc = [], how = [];
    for (var i = 0; i <= n; i++) { sc.push(new Float64Array(m + 1)); how.push(new Uint8Array(m + 1)); }
    for (i = 1; i <= n; i++) {
      for (var j = 1; j <= m; j++) {
        var best = sc[i - 1][j], h = 1; // 1: 前の行を組にしない
        if (sc[i][j - 1] > best) { best = sc[i][j - 1]; h = 2; } // 2: 後の行を組にしない
        var sim = similarity(ga[i - 1], gb[j - 1]);
        if (sim >= PAIR_MIN && sc[i - 1][j - 1] + sim > best) { best = sc[i - 1][j - 1] + sim; h = 3; } // 3: 組にする
        sc[i][j] = best;
        how[i][j] = h;
      }
    }
    var pairs = [];
    i = n;
    j = m;
    while (i > 0 && j > 0) {
      if (how[i][j] === 3) { pairs.push([i - 1, j - 1]); i--; j--; } else if (how[i][j] === 1) i--; else j--;
    }
    pairs.reverse();
    // 組のあいだに残った行は、削除を先に、追加をあとに並べる
    var pa = 0, pb = 0;
    pairs.concat([[n, m]]).forEach(function (pr) {
      for (; pa < pr[0]; pa++) out.push([pa, -1]);
      for (; pb < pr[1]; pb++) out.push([-1, pb]);
      if (pr[0] < n) { out.push(pr); pa++; pb++; }
    });
    return out;
  }

  /* ---------- 表示の行 ---------- */

  /* 画面に出す行の並び。変わった区切りの中で、似ている前と後の行を組にして（左右に並べる行）、余りは追加か削除にする。
     { type: 'eq' | 'chg' | 'del' | 'ins', block（blocks の位置）, aNo, bNo（1 始まり）, aText, bText, aSegs, bSegs, ignorable } */
  function rows(res) {
    var out = [];
    var budget = { left: CHAR_BUDGET };
    var A = res.a.lines, B = res.b.lines;
    res.blocks.forEach(function (bl, bi) {
      var k;
      if (bl.eq) {
        for (k = 0; k < bl.aLen; k++) out.push({ type: 'eq', block: bi, aNo: bl.a + k + 1, bNo: bl.b + k + 1, aText: A[bl.a + k], bText: B[bl.b + k] });
        return;
      }
      var pairs = bl.pairs || pairLines(A.slice(bl.a, bl.a + bl.aLen), B.slice(bl.b, bl.b + bl.bLen));
      pairs.forEach(function (pr) {
        var row = { block: bi, ignorable: !!bl.ignorable };
        if (pr[0] >= 0) { row.aNo = bl.a + pr[0] + 1; row.aText = A[bl.a + pr[0]]; }
        if (pr[1] >= 0) { row.bNo = bl.b + pr[1] + 1; row.bText = B[bl.b + pr[1]]; }
        if (pr[0] >= 0 && pr[1] >= 0) {
          row.type = 'chg';
          var la = row.aText.length, lb = row.bText.length;
          if (la <= CHAR_LINE_MAX && lb <= CHAR_LINE_MAX && budget.left >= la + lb) {
            budget.left -= la + lb;
            var cd = charDiff(row.aText, row.bText);
            row.aSegs = cd.a;
            row.bSegs = cd.b;
          }
        } else row.type = pr[0] >= 0 ? 'del' : 'ins';
        out.push(row);
      });
    });
    return out;
  }

  /* ---------- unified diff ---------- */

  function range(start, count) {
    // diff -u と同じ書き方。1 行なら数を省き、0 行なら直前の行の番号に ,0 を付ける
    if (count === 0) return start + ',0';
    if (count === 1) return String(start + 1);
    return (start + 1) + ',' + count;
  }

  /* diff -u と同じ形の文字列。違いがなければ空文字列。
     変わった区切りどうしのあいだの同じ行が 2×文脈 行以下ならひとつの塊にまとめ、
     空行だけの違い（ignorable）しかない塊は出さない（diff -B と同じ） */
  function unified(res, opt) {
    opt = opt || {};
    var ctx = opt.context === undefined ? CONTEXT : opt.context;
    var blocks = res.blocks;
    var A = res.a, B = res.b;
    var groups = [];
    var cur = null;
    for (var i = 0; i < blocks.length; i++) {
      var bl = blocks[i];
      if (bl.eq) continue;
      // 次の変化が空行だけのものなら文脈の行数まで、そうでなければ 2×文脈 行までの間なら同じ塊（GNU diff の find_hunk と同じ）
      if (cur && blocks[i - 1].aLen < (bl.ignorable ? ctx : 2 * ctx + 1)) { cur.last = i; cur.real = cur.real || !bl.ignorable; continue; }
      cur = { first: i, last: i, real: !bl.ignorable };
      groups.push(cur);
    }
    var lines = [];
    groups.forEach(function (g) {
      if (!g.real) return;
      var first = blocks[g.first], last = blocks[g.last];
      var before = g.first > 0 ? Math.min(ctx, blocks[g.first - 1].aLen) : 0;
      var after = g.last + 1 < blocks.length ? Math.min(ctx, blocks[g.last + 1].aLen) : 0;
      var aStart = first.a - before, bStart = first.b - before;
      var aEnd = last.a + last.aLen + after, bEnd = last.b + last.bLen + after;
      lines.push('@@ -' + range(aStart, aEnd - aStart) + ' +' + range(bStart, bEnd - bStart) + ' @@');
      function emit(prefix, side, idx) {
        lines.push(prefix + side.lines[idx]);
        if (side.noEol && idx === side.lines.length - 1) lines.push('\\ No newline at end of file');
      }
      var k;
      for (k = aStart; k < first.a; k++) emit(' ', A, k);
      for (var bi = g.first; bi <= g.last; bi++) {
        var b = blocks[bi];
        if (b.eq) { for (k = 0; k < b.aLen; k++) emit(' ', A, b.a + k); continue; }
        for (k = 0; k < b.aLen; k++) emit('-', A, b.a + k);
        for (k = 0; k < b.bLen; k++) emit('+', B, b.b + k);
      }
      for (k = last.a + last.aLen; k < aEnd; k++) emit(' ', A, k);
    });
    if (!lines.length) return '';
    return '--- ' + (opt.nameA || 'a') + '\n+++ ' + (opt.nameB || 'b') + '\n' + lines.join('\n') + '\n';
  }

  var api = {
    lcs: lcs, diffSeq: diffSeq, pairLines: pairLines, splitLines: splitLines, lineKey: lineKey, compare: compare, charDiff: charDiff, rows: rows, unified: unified,
    MAX_LINES: MAX_LINES, MAX_CHARS: MAX_CHARS, CONTEXT: CONTEXT
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TextDiff = api;
})(typeof window !== 'undefined' ? window : this);
