/*
 * ユルミ測りの判定 (ブラウザでは window.Yurumi、Node では require で読む)。
 * 依存のバージョン指定を npm・Composer・pip・Cargo の 4 方式で読み、
 * リリース版 (M.m.p) の数直線の上の区間に直して、幅を 4 段階に分ける。
 *
 * 区間は [lo, hi) の半開区間で持つ (lo・hi は [M, m, p])。リリース版は整数の 3 つ組なので、
 * 「1.2.3 より大きい」は「1.2.4 以上」と同じになり、端の含む・含まないを覚えずに済む。
 * プレリリース (1.2.3-beta など) は数直線には載せず、版の一覧との照合でだけ扱う。
 */
(function (root) {
  'use strict';

  const SYSTEMS = ['npm', 'composer', 'pip', 'cargo'];
  const SYSTEM_JA = { npm: 'npm', composer: 'Composer', pip: 'pip', cargo: 'Cargo' };
  const LEVELS = ['danger', 'wide', 'narrow', 'fixed'];
  const LEVEL_JA = { fixed: '固定', narrow: '狭い', wide: '広い', danger: '危険', empty: '該当なし', error: '書けない', skip: '対象外' };

  /* ---------- 3 つ組の版 ---------- */
  function cmp3(a, b) {
    for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
    return 0;
  }
  const succ = (v) => [v[0], v[1], v[2] + 1];
  const nextMinor = (v) => [v[0], v[1] + 1, 0];
  const nextMajor = (v) => [v[0] + 1, 0, 0];
  /* 壊れる変更を含みうる次の版。0.x では左から最初の 0 でない桁を区切りとみなす (npm・Composer・Cargo の ^ と同じ考え方) */
  function nextBreaking(v) {
    if (v[0] > 0) return nextMajor(v);
    if (v[1] > 0) return nextMinor(v);
    return succ(v);
  }
  const fmt3 = (v) => v.join('.');
  const ZERO = [0, 0, 0];

  /* ---------- 区間の集合 (ソート済み・重なりなし) ---------- */
  const ALL = () => [{ lo: ZERO, hi: null }];
  function normalize(list) {
    const xs = list.filter((r) => r.hi === null || cmp3(r.lo, r.hi) < 0).sort((a, b) => cmp3(a.lo, b.lo));
    const out = [];
    for (const r of xs) {
      const last = out[out.length - 1];
      if (last && (last.hi === null || cmp3(r.lo, last.hi) <= 0)) {
        if (last.hi !== null && (r.hi === null || cmp3(r.hi, last.hi) > 0)) last.hi = r.hi;
      } else out.push({ lo: r.lo, hi: r.hi });
    }
    return out;
  }
  function intersect(A, B) {
    const out = [];
    for (const a of A) for (const b of B) {
      const lo = cmp3(a.lo, b.lo) >= 0 ? a.lo : b.lo;
      let hi;
      if (a.hi === null) hi = b.hi;
      else if (b.hi === null) hi = a.hi;
      else hi = cmp3(a.hi, b.hi) <= 0 ? a.hi : b.hi;
      out.push({ lo, hi });
    }
    return normalize(out);
  }
  const union = (A, B) => normalize(A.concat(B));
  function complement(A) {
    const out = [];
    let cur = ZERO;
    for (const r of normalize(A)) {
      if (cmp3(cur, r.lo) < 0) out.push({ lo: cur, hi: r.lo });
      if (r.hi === null) return normalize(out);
      cur = r.hi;
    }
    out.push({ lo: cur, hi: null });
    return normalize(out);
  }
  function sameIntervals(A, B) {
    if (A.length !== B.length) return false;
    return A.every((a, i) => cmp3(a.lo, B[i].lo) === 0 && ((a.hi === null && B[i].hi === null) || (a.hi !== null && B[i].hi !== null && cmp3(a.hi, B[i].hi) === 0)));
  }

  /* ---------- 版の比較キー (数値と文字列が混ざった配列) ---------- */
  function compareKey(a, b) {
    const n = Math.min(a.length, b.length);
    for (let i = 0; i < n; i++) {
      const x = a[i];
      const y = b[i];
      if (x === y) continue;
      const xn = typeof x === 'number';
      const yn = typeof y === 'number';
      if (xn && !yn) return -1; // semver: 数字だけの識別子は英字を含む識別子より前
      if (!xn && yn) return 1;
      return x < y ? -1 : 1;
    }
    return a.length === b.length ? 0 : a.length < b.length ? -1 : 1;
  }
  const compareVer = (a, b) => compareKey(a.key, b.key);

  /* 桁の読み取り: 数字なら数、x・X・* なら null */
  function xr(s) {
    if (s === undefined || s === null || s === '') return undefined;
    if (/^[xX*]$/.test(s)) return null;
    return Number(s);
  }

  /* ---------- semver 形式 (npm・Cargo) の版 ---------- */
  function semverPre(pre) {
    return pre.split('.').map((id) => (/^\d+$/.test(id) ? Number(id) : id));
  }
  function makeSemver(nums, pre, raw) {
    const preIds = pre ? semverPre(pre) : null;
    return { nums, pre: !!pre, preText: pre || '', key: nums.concat(preIds ? [0].concat(preIds) : [1]), raw };
  }
  const SEMVER_RE = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
  function parseSemverVersion(s, allowV) {
    const t = String(s).trim();
    if (!allowV && /^v/i.test(t)) return null;
    const m = SEMVER_RE.exec(t);
    if (!m) return null;
    return makeSemver([+m[1], +m[2], +m[3]], m[4] || null, t);
  }

  /* 比較のための部品 */
  const cmpOf = (op, v) => ({ op, v });
  const sv = (nums, pre) => makeSemver(nums, pre || null, fmt3(nums) + (pre ? '-' + pre : ''));
  const ANY = { op: 'any' };
  const NONE = { op: 'none' };

  /* 省いた桁を x-range としてまとめる形 (npm・Cargo の partial) */
  function lowerOfPartial(M, m) {
    return [M, m === null || m === undefined ? 0 : m, 0];
  }
  function upperOfPartial(M, m) {
    return m === null || m === undefined ? [M + 1, 0, 0] : [M, m + 1, 0];
  }

  /* ---------- npm ---------- */
  const NPM_PART = /^(\^|~>?|>=|<=|>|<|=)?v?(0|[1-9]\d*|[xX*])(?:\.(0|[1-9]\d*|[xX*])(?:\.(0|[1-9]\d*|[xX*])(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-.]+)?)?)?$/;

  function npmSimple(tok) {
    const m = NPM_PART.exec(tok);
    if (!m) return null;
    const op = m[1] || '';
    const M = xr(m[2]);
    let mi = xr(m[3]);
    let p = xr(m[4]);
    const pre = m[5] || null;
    // 上の桁が x なら下の桁も x とみなす (1.x.3 は 1.x)
    if (M === null) { mi = null; p = null; }
    if (mi === null) p = null;
    const full = M !== null && mi !== undefined && mi !== null && p !== undefined && p !== null;
    if (op === '^') {
      if (M === null) return [ANY];
      if (mi === undefined || mi === null) return [cmpOf('>=', sv([M, 0, 0])), cmpOf('<', sv([M + 1, 0, 0]))];
      if (!full) {
        if (M > 0) return [cmpOf('>=', sv([M, mi, 0])), cmpOf('<', sv([M + 1, 0, 0]))];
        return [cmpOf('>=', sv([0, mi, 0])), cmpOf('<', sv([0, mi + 1, 0]))];
      }
      const lo = sv([M, mi, p], pre);
      if (M > 0) return [cmpOf('>=', lo), cmpOf('<', sv([M + 1, 0, 0]))];
      if (mi > 0) return [cmpOf('>=', lo), cmpOf('<', sv([0, mi + 1, 0]))];
      return [cmpOf('>=', lo), cmpOf('<', sv([0, 0, p + 1]))];
    }
    if (op === '~' || op === '~>') {
      if (M === null) return [ANY];
      if (mi === undefined || mi === null) return [cmpOf('>=', sv([M, 0, 0])), cmpOf('<', sv([M + 1, 0, 0]))];
      if (!full) return [cmpOf('>=', sv([M, mi, 0])), cmpOf('<', sv([M, mi + 1, 0]))];
      return [cmpOf('>=', sv([M, mi, p], pre)), cmpOf('<', sv([M, mi + 1, 0]))];
    }
    if (op === '' || op === '=') {
      if (M === null) return [ANY];
      if (!full) return [cmpOf('>=', sv(lowerOfPartial(M, mi))), cmpOf('<', sv(upperOfPartial(M, mi)))];
      return [cmpOf('=', sv([M, mi, p], pre))];
    }
    // >, >=, <, <=
    if (M === null) return op === '>=' || op === '<=' ? [ANY] : [NONE];
    if (full) return [cmpOf(op, sv([M, mi, p], pre))];
    if (op === '>') return [cmpOf('>=', sv(upperOfPartial(M, mi)))];
    if (op === '>=') return [cmpOf('>=', sv(lowerOfPartial(M, mi)))];
    if (op === '<') return [cmpOf('<', sv(lowerOfPartial(M, mi)))];
    return [cmpOf('<', sv(upperOfPartial(M, mi)))]; // <=
  }

  function npmHyphen(a, b) {
    const ma = NPM_PART.exec(a);
    const mb = NPM_PART.exec(b);
    if (!ma || !mb || ma[1] || mb[1]) return null;
    const out = [];
    const A = [xr(ma[2]), xr(ma[3]), xr(ma[4])];
    if (A[0] !== null) {
      const lo = [A[0], A[1] || 0, A[1] === null ? 0 : A[2] || 0];
      out.push(cmpOf('>=', sv(lo, A[0] !== null && A[1] !== null && A[1] !== undefined && A[2] !== null && A[2] !== undefined ? ma[5] : null)));
    }
    const B = [xr(mb[2]), xr(mb[3]), xr(mb[4])];
    if (B[0] !== null) {
      if (B[1] === undefined || B[1] === null) out.push(cmpOf('<', sv([B[0] + 1, 0, 0])));
      else if (B[2] === undefined || B[2] === null) out.push(cmpOf('<', sv([B[0], B[1] + 1, 0])));
      else out.push(cmpOf('<=', sv([B[0], B[1], B[2]], mb[5] || null)));
    }
    return out.length ? out : [ANY];
  }

  function parseNpm(input) {
    const s = String(input).trim();
    if (/,/.test(s)) return fail('npm ではカンマで区切れません。条件は空白で区切ります（>=1.2.0 <2.0.0）。');
    if (/~=/.test(s)) return fail('npm に ~= はありません（pip の書き方です）。');
    if (/!=|<>/.test(s)) return fail('npm に「等しくない」の書き方はありません。');
    const sets = [];
    for (let part of s.split('||')) {
      part = part.trim().replace(/(\^|~>?|[<>]=?|=)\s+/g, '$1');
      if (part === '') { sets.push([ANY]); continue; }
      const hy = /^(\S+)\s+-\s+(\S+)$/.exec(part);
      if (hy) {
        const r = npmHyphen(hy[1], hy[2]);
        if (!r) return fail('「' + part + '」を範囲として読めません。');
        sets.push(r);
        continue;
      }
      const set = [];
      for (const tok of part.split(/\s+/)) {
        const r = npmSimple(tok);
        if (!r) return fail('「' + tok + '」を範囲として読めません。');
        set.push(...r);
      }
      sets.push(set);
    }
    return ok('npm', sets, { minStability: null });
  }

  /* ---------- Cargo (semver crate の Op の説明どおり) ---------- */
  const CARGO_PART = /^(\^|~|>=|<=|>|<|=)?\s*(0|[1-9]\d*|[xX*])(?:\.(0|[1-9]\d*|[xX*])(?:\.(0|[1-9]\d*|[xX*])(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-.]+)?)?)?$/;

  function cargoOne(tok) {
    const m = CARGO_PART.exec(tok);
    if (!m) return null;
    const op = m[1] || '';
    const M = xr(m[2]);
    const mi = xr(m[3]);
    const p = xr(m[4]);
    const pre = m[5] || null;
    const wild = M === null || mi === null || p === null;
    if (wild) {
      // 桁の x・* は演算子なしでだけ書ける (*、1.*、1.2.*)
      if (op !== '') return 'wild-op';
      if (M === null) return mi === undefined ? [ANY] : null;
      if (mi === null) return p === undefined || p === null ? exactPartial(M, undefined) : null;
      return exactPartial(M, mi);
    }
    const full = mi !== undefined && p !== undefined;
    if (op === '' || op === '^') {
      if (!full) {
        if (mi === undefined) return exactPartial(M, undefined); // ^I は =I
        if (M === 0 && mi === 0) return exactPartial(0, 0); // ^0.0 は =0.0
        return caretFull(M, mi, 0, null);
      }
      return caretFull(M, mi, p, pre);
    }
    if (op === '~') {
      if (!full) return exactPartial(M, mi); // ~I.J は =I.J、~I は =I
      return [cmpOf('>=', sv([M, mi, p], pre)), cmpOf('<', sv([M, mi + 1, 0]))];
    }
    if (op === '=') return full ? [cmpOf('=', sv([M, mi, p], pre))] : exactPartial(M, mi);
    if (full) return [cmpOf(op, sv([M, mi, p], pre))];
    if (op === '>') return [cmpOf('>=', sv(upperOfPartial(M, mi)))];
    if (op === '>=') return [cmpOf('>=', sv(lowerOfPartial(M, mi)))];
    if (op === '<') return [cmpOf('<', sv(lowerOfPartial(M, mi)))];
    return [cmpOf('<', sv(upperOfPartial(M, mi)))];
  }
  function exactPartial(M, mi) {
    return [cmpOf('>=', sv(lowerOfPartial(M, mi))), cmpOf('<', sv(upperOfPartial(M, mi)))];
  }
  function caretFull(M, mi, p, pre) {
    const lo = sv([M, mi, p], pre);
    if (M > 0) return [cmpOf('>=', lo), cmpOf('<', sv([M + 1, 0, 0]))];
    if (mi > 0) return [cmpOf('>=', lo), cmpOf('<', sv([0, mi + 1, 0]))];
    return [cmpOf('>=', lo), cmpOf('<', sv([0, 0, p + 1]))];
  }

  function parseCargo(input) {
    const s = String(input).trim();
    if (s === '') return fail('Cargo では空の指定は書けません（なんでもよいなら *）。');
    if (/\|\|/.test(s)) return fail('Cargo に「または」（||）はありません。');
    if (/\s-\s/.test(s)) return fail('Cargo にハイフンの範囲（1.2 - 2.3）はありません。>=1.2, <2.4 のように書きます。');
    if (/~=/.test(s)) return fail('Cargo に ~= はありません（pip の書き方です）。');
    if (/!=|<>/.test(s)) return fail('Cargo に「等しくない」の書き方はありません。');
    const set = [];
    for (const raw of s.split(',')) {
      const tok = raw.trim();
      if (tok === '') return fail('カンマの前後に条件がありません。');
      if (/\s/.test(tok.replace(/^(\^|~|>=|<=|>|<|=)\s+/, '$1'))) return fail('Cargo では条件をカンマで区切ります（>=1.2, <1.5）。');
      const r = cargoOne(tok);
      if (r === 'wild-op') return fail('Cargo では * や x の桁に演算子を付けられません（1.* と書きます）。');
      if (!r) return fail('「' + tok + '」を範囲として読めません。');
      set.push(...r);
    }
    return ok('cargo', [set], { minStability: null });
  }

  /* ---------- Composer (composer/semver の VersionParser の規則) ---------- */
  const STAB = { dev: 0, alpha: 1, beta: 2, rc: 3, stable: 4, patch: 5 };
  function stabName(s) {
    const t = s.toLowerCase();
    if (t === 'a' || t === 'alpha') return 'alpha';
    if (t === 'b' || t === 'beta') return 'beta';
    if (t === 'rc') return 'rc';
    if (t === 'dev') return 'dev';
    if (t === 'stable') return 'stable';
    if (t === 'p' || t === 'pl' || t === 'patch') return 'patch';
    return null;
  }
  const COMPOSER_VER = /^v?(\d+)(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?(?:[._-]?(stable|beta|b|rc|alpha|a|patch|pl|p)(?:[.-]?(\d+))?)?(?:[.-]?(dev))?(?:\+\S+)?$/i;

  function composerVer(s) {
    const m = COMPOSER_VER.exec(String(s).trim());
    if (!m) return null;
    const parts = [m[1], m[2], m[3], m[4]];
    if (parts[3] !== undefined) return { fourth: true };
    const wild = parts.slice(0, 3).some((x) => x !== undefined && /^[xX*]$/.test(x));
    const nums = parts.slice(0, 3).map((x) => (x === undefined || /^[xX*]$/.test(x) ? 0 : Number(x)));
    const given = parts.slice(0, 3).filter((x) => x !== undefined && !/^[xX*]$/.test(x)).length;
    let stab = m[5] ? stabName(m[5]) : 'stable';
    let n = m[6] ? Number(m[6]) : 0;
    if (m[7]) { stab = 'dev'; n = 0; }
    const rank = STAB[stab];
    return {
      nums, given, wild, stab,
      pre: rank < STAB.stable,
      key: nums.concat([rank, n]),
      raw: String(s).trim(),
    };
  }
  const cv = (nums) => ({ nums, pre: false, stab: 'stable', key: nums.concat([STAB.stable, 0]), raw: fmt3(nums) });
  /* 安定度を書かなかった境界は、Composer の内部では -dev を付けて比べる (<1.3 は <1.3.0.0-dev)。
     そのため 2.0.0-RC1 は <2 に入らない。数直線 (リリース版) の上では付けない場合と同じ区間になる */
  const cvDev = (nums) => ({ nums, pre: false, implicit: true, stab: 'dev', key: nums.concat([STAB.dev, 0]), raw: fmt3(nums) });
  function devIfPlain(v) {
    return v.stab === 'stable' && !/stable/i.test(v.raw) ? Object.assign({}, v, { implicit: true, stab: 'dev', key: v.nums.concat([STAB.dev, 0]) }) : v;
  }
  function bumpAt(nums, pos) { // pos は 1 始まり。その桁を 1 増やし、下の桁を 0 にする
    const out = nums.slice(0, 3);
    out[pos - 1] += 1;
    for (let i = pos; i < 3; i++) out[i] = 0;
    return out;
  }

  function composerOne(tok, meta) {
    let t = tok;
    const flag = /@(stable|rc|beta|alpha|dev)$/i.exec(t);
    if (flag) {
      meta.minStability = Math.min(meta.minStability, STAB[stabName(flag[1])]);
      t = t.slice(0, flag.index);
      if (t === '') return [ANY];
    }
    if (/^(v)?[xX*](\.[xX*])*$/.test(t)) return [ANY];
    if (/^dev-|\.x-dev$|^\d+(\.\d+)*-dev$/i.test(t) && !/^\d+(\.\d+){0,2}-dev$/.test(t)) return 'branch';
    if (/^~>/.test(t)) return null;
    let m = /^~(.+)$/.exec(t);
    if (m) {
      const v = composerVer(m[1]);
      if (!v || v.fourth || v.wild) return v && v.fourth ? 'fourth' : null;
      if (v.pre) meta.minStability = Math.min(meta.minStability, STAB[v.stab]);
      const hp = Math.max(1, v.given - 1);
      return [cmpOf('>=', devIfPlain(v)), cmpOf('<', cvDev(bumpAt(v.nums, hp)))];
    }
    m = /^\^(.+)$/.exec(t);
    if (m) {
      const v = composerVer(m[1]);
      if (!v || v.fourth || v.wild) return v && v.fourth ? 'fourth' : null;
      if (v.pre) meta.minStability = Math.min(meta.minStability, STAB[v.stab]);
      let pos;
      if (v.nums[0] !== 0 || v.given < 2) pos = 1;
      else if (v.nums[1] !== 0 || v.given < 3) pos = 2;
      else pos = 3;
      return [cmpOf('>=', devIfPlain(v)), cmpOf('<', cvDev(bumpAt(v.nums, pos)))];
    }
    // 1.0.*、1.x のような桁の x
    m = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:\.[xX*])+$/.exec(t);
    if (m) {
      const given = [m[1], m[2], m[3]].filter((x) => x !== undefined).length;
      const nums = [Number(m[1]), m[2] ? Number(m[2]) : 0, m[3] ? Number(m[3]) : 0];
      if (given === 3) return 'fourth';
      return [cmpOf('>=', cvDev(nums)), cmpOf('<', cvDev(bumpAt(nums, given)))];
    }
    m = /^(<>|!=|>=|<=|==|=|>|<)?\s*(.+)$/.exec(t);
    if (m) {
      const v = composerVer(m[2]);
      if (!v) return null;
      if (v.fourth) return 'fourth';
      if (v.wild) return null;
      if (v.pre) meta.minStability = Math.min(meta.minStability, STAB[v.stab]);
      let op = m[1] || '=';
      if (op === '==') op = '=';
      if (op === '<>') op = '!=';
      return [cmpOf(op, op === '<' || op === '>=' ? devIfPlain(v) : v)];
    }
    return null;
  }

  function parseComposer(input) {
    let s = String(input).trim();
    if (s === '') return fail('Composer では空の指定は書けません（なんでもよいなら *）。');
    if (/~=/.test(s)) return fail('Composer に ~= はありません（pip の書き方です）。');
    const alias = /^(\S+)\s+as\s+\S+$/.exec(s);
    if (alias) s = alias[1];
    const meta = { minStability: STAB.stable, branch: false };
    const sets = [];
    for (const orPart of s.split(/\s*\|\|?\s*/)) {
      const part = orPart.trim();
      if (part === '') return fail('「||」の前後に条件がありません。');
      const hy = /^(\S+)\s+-\s+(\S+)$/.exec(part);
      if (hy) {
        const a = composerVer(hy[1]);
        const b = composerVer(hy[2]);
        if (!a || !b || a.wild || b.wild) return fail('「' + part + '」を範囲として読めません。');
        if (a.fourth || b.fourth) return fail('4 桁の版はこの道具では扱いません。');
        const set = [cmpOf('>=', devIfPlain(a))];
        if (b.given >= 3 || b.pre) set.push(cmpOf('<=', b));
        else set.push(cmpOf('<', cvDev(bumpAt(b.nums, b.given >= 2 ? 2 : 1))));
        sets.push(set);
        continue;
      }
      const set = [];
      const toks = part.replace(/(<>|!=|[<>]=?|==?|~|\^)\s+/g, '$1').split(/\s*,\s*|\s+/).filter(Boolean);
      for (const tok of toks) {
        const r = composerOne(tok, meta);
        if (r === 'branch') { meta.branch = true; set.push(NONE); continue; }
        if (r === 'fourth') return fail('4 桁の版はこの道具では扱いません。');
        if (!r) return fail('「' + tok + '」を範囲として読めません。');
        set.push(...r);
      }
      sets.push(set);
    }
    return ok('composer', sets, meta);
  }

  /* ---------- pip (PEP 440) ---------- */
  const PIP_VER = /^v?(?:(\d+)!)?(\d+(?:\.\d+)*)(?:[-_.]?(a|alpha|b|beta|c|rc|pre|preview)[-_.]?(\d+)?)?(?:-(\d+)|[-_.]?(post|rev|r)[-_.]?(\d+)?)?(?:[-_.]?(dev)[-_.]?(\d+)?)?(?:\+([a-z0-9]+(?:[-_.][a-z0-9]+)*))?$/i;
  function pipPhase(s) {
    const t = s.toLowerCase();
    if (t === 'a' || t === 'alpha') return 'a';
    if (t === 'b' || t === 'beta') return 'b';
    return 'rc';
  }
  function parsePipVersion(s) {
    const m = PIP_VER.exec(String(s).trim());
    if (!m) return null;
    if (m[1] !== undefined && Number(m[1]) !== 0) return { epoch: true };
    let rel = m[2].split('.').map(Number);
    if (rel.length > 3) {
      if (rel.slice(3).some((x) => x !== 0)) return { long: true };
      rel = rel.slice(0, 3);
    }
    const given = rel.length;
    while (rel.length < 3) rel.push(0);
    const phase = m[3] ? pipPhase(m[3]) : null;
    const preN = m[3] ? Number(m[4] || 0) : 0;
    const post = m[5] !== undefined ? Number(m[5]) : m[6] ? Number(m[7] || 0) : null;
    const dev = m[8] ? Number(m[9] || 0) : null;
    let phaseKey;
    if (dev !== null && !phase && post === null) phaseKey = -1;
    else if (phase) phaseKey = { a: 0, b: 1, rc: 2 }[phase];
    else phaseKey = 3;
    return {
      nums: rel, given, phase, preN, post, dev,
      pre: !!phase || dev !== null,
      key: rel.concat([phaseKey, preN, post === null ? -1 : post, dev === null ? Infinity : dev]),
      raw: String(s).trim(),
    };
  }
  const pv = (nums) => parsePipVersion(fmt3(nums));

  function parsePip(input) {
    const s = String(input).trim();
    if (s === '') return ok('pip', [[ANY]], { minStability: null, prereleases: false, note: '指定なしは、どの版でも入ります。' });
    if (s === '*') return fail('pip に * はありません。指定を書かなければ、どの版でも入ります。');
    if (/\|\|/.test(s)) return fail('pip に「または」（||）はありません。');
    if (/\s-\s/.test(s)) return fail('pip にハイフンの範囲（1.2 - 2.3）はありません。>=1.2,<2.4 のように書きます。');
    if (/^\s*[\^~](?!=)/.test(s) || /,\s*[\^~](?!=)/.test(s)) return fail('pip に ^ と ~ はありません。近いのは ~=（~=1.4.5 は 1.4.5 以上 1.5 未満）です。');
    const set = [];
    let prereleases = false;
    for (const raw of s.split(',')) {
      const tok = raw.trim();
      const m = /^(~=|===|==|!=|<=|>=|<|>)\s*(\S+)$/.exec(tok);
      if (!m) {
        if (/^v?\d/.test(tok)) return fail('pip では演算子が要ります。この版だけなら ==' + tok + '、以上なら >=' + tok + ' と書きます。');
        if (/\s/.test(tok)) return fail('pip では条件をカンマで区切ります（>=1.2,<2）。');
        return fail('「' + tok + '」を範囲として読めません。');
      }
      const op = m[1];
      let vs = m[2];
      const wildcard = /\.\*$/.test(vs);
      if (wildcard) {
        if (op !== '==' && op !== '!=') return fail('.* は == と != でだけ使えます。');
        vs = vs.slice(0, -2);
      }
      const v = parsePipVersion(vs);
      if (!v) return fail('「' + m[2] + '」を版として読めません。');
      if (v.epoch) return fail('エポック（1!2.0 のような形）はこの道具では扱いません。');
      if (v.long) return fail('4 桁以上の版はこの道具では扱いません。');
      if (v.pre) prereleases = true;
      if (wildcard) {
        if (v.pre || v.post !== null) return fail('.* はリリース番号の後ろにだけ付けられます。');
        set.push({ op: op === '==' ? 'prefix' : 'noprefix', prefix: v.nums.slice(0, v.given) });
        continue;
      }
      if (op === '~=') {
        if (v.given < 2) return fail('~= には 2 桁以上の版を書きます（~=1 は書けません）。');
        set.push(cmpOf('>=', v));
        set.push({ op: 'prefix', prefix: v.nums.slice(0, v.given - 1) });
        continue;
      }
      if (op === '===') { set.push(cmpOf('===', v)); continue; }
      set.push(cmpOf(op === '==' ? '=' : op, v));
    }
    return ok('pip', [set], { minStability: null, prereleases });
  }

  /* ---------- 共通 ---------- */
  function fail(error) { return { ok: false, error }; }
  function ok(system, sets, meta) {
    const intervals = setsToIntervals(sets);
    return { ok: true, system, sets, meta: meta || {}, intervals };
  }

  function prefixRange(prefix) {
    const lo = prefix.concat([0, 0, 0]).slice(0, 3);
    const hi = lo.slice();
    hi[prefix.length - 1] += 1;
    for (let i = prefix.length; i < 3; i++) hi[i] = 0;
    return { lo, hi };
  }

  /* 1 つの比較をリリース版の区間にする。プレリリースの版を端に持つ比較は、リリース版だけで見た端に丸める */
  function comparatorIntervals(c) {
    const v = c.v;
    switch (c.op) {
      case 'any': return ALL();
      case 'none': return [];
      case 'prefix': return [prefixRange(c.prefix)];
      case 'noprefix': return complement([prefixRange(c.prefix)]);
      case '>=': return [{ lo: v.nums, hi: null }];
      case '>':
        // pip の >1.2.post1 のような後付けの版 (post) は、その 3 つ組の点を含まないとみなす
        return [{ lo: v.pre ? v.nums : succ(v.nums), hi: null }];
      case '<': return [{ lo: ZERO, hi: v.nums }];
      case '<=': return [{ lo: ZERO, hi: v.pre ? v.nums : succ(v.nums) }];
      case '=':
      case '===':
        return v.pre ? [] : [{ lo: v.nums, hi: succ(v.nums) }];
      case '!=': return v.pre ? ALL() : complement([{ lo: v.nums, hi: succ(v.nums) }]);
      default: return [];
    }
  }
  function setsToIntervals(sets) {
    let out = [];
    for (const set of sets) {
      let acc = ALL();
      for (const c of set) acc = intersect(acc, comparatorIntervals(c));
      out = union(out, acc);
    }
    return out;
  }

  /* 比較を人が読む形に (例: >=1.2.0 <1.3.0) */
  function comparatorText(c) {
    if (c.op === 'any') return '*';
    if (c.op === 'none') return '（なし）';
    if (c.op === 'prefix') return '==' + c.prefix.join('.') + '.*';
    if (c.op === 'noprefix') return '!=' + c.prefix.join('.') + '.*';
    if (c.op === '=' && c.v.phase !== undefined) return '==' + verText(c.v);
    return c.op + verText(c.v);
  }
  function verText(v) {
    if (v.stab !== undefined) return fmt3(v.nums) + (v.stab === 'stable' || v.implicit ? '' : '-' + v.stab + (v.key[4] ? v.key[4] : ''));
    if (v.phase !== undefined) return v.raw;
    return fmt3(v.nums) + (v.pre ? '-' + v.preText : '');
  }
  function desugarText(parsed) {
    if (!parsed.ok) return '';
    const join = parsed.system === 'pip' || parsed.system === 'cargo' ? ', ' : ' ';
    return parsed.sets.map((set) => set.map(comparatorText).join(join)).join(' || ');
  }

  /* ---------- 幅の 4 段階 ---------- */
  function isPoint(r) { return r.hi !== null && cmp3(r.hi, succ(r.lo)) === 0; }
  function classify(parsed) {
    if (!parsed.ok) return { level: 'error', reason: parsed.error };
    if (parsed.meta && parsed.meta.branch) return { level: 'danger', reason: 'ブランチ（dev-〜）を指しています。ブランチの中身は更新のたびに変わります。' };
    const I = parsed.intervals;
    if (!I.length) {
      const exactPre = parsed.sets.some((set) => set.some((c) => (c.op === '=' || c.op === '===') && c.v.pre));
      if (exactPre) return { level: 'fixed', reason: 'プレリリースの版 1 つだけです。' };
      return { level: 'empty', reason: 'どのリリース版も当てはまりません（条件が食い違っています）。' };
    }
    const lo = I[0].lo;
    const hi = I[I.length - 1].hi;
    if (hi === null) return { level: 'danger', reason: '上限がありません。壊れる変更を含みうる次の大きな版も入ります。' };
    if (I.length === 1 && isPoint(I[0])) {
      const zeroZero = lo[0] === 0 && lo[1] === 0;
      return { level: 'fixed', reason: zeroZero && parsed.sets.some((s) => s.some((c) => c.op === '>=')) ? '0.0.x では次のパッチも壊れる変更とみなすので、実質この版だけです。' : 'この版だけです。' };
    }
    const nb = nextBreaking(lo);
    if (cmp3(lo, ZERO) === 0 && cmp3(hi, nb) > 0) {
      return { level: 'danger', reason: '0.0.0 から ' + fmt3(hi) + ' の前まで、壊れる変更を含みうる版をまたいで入ります（下限がない指定も同じです）。' };
    }
    if (cmp3(hi, nb) > 0) {
      return { level: 'danger', reason: fmt3(nb) + ' をまたぎます。' + (lo[0] === 0 ? '0.x では左から最初の 0 でない桁が上がると、壊れる変更を含みえます。' : 'メジャー版が上がると、壊れる変更を含みえます。') };
    }
    if (cmp3(hi, nextMinor(lo)) <= 0) return { level: 'narrow', reason: '修正（パッチ）の更新だけが入ります。' };
    return { level: 'wide', reason: '機能追加（マイナー）の更新まで入ります。' + fmt3(nb) + ' 未満です。' };
  }

  function rangeText(I) {
    if (!I.length) return '当てはまる版なし';
    return I.map((r) => {
      if (isPoint(r)) return fmt3(r.lo) + ' だけ';
      const lo = cmp3(r.lo, ZERO) === 0 ? '' : fmt3(r.lo) + ' 以上';
      if (r.hi === null) return lo ? lo + '（上限なし）' : 'すべての版';
      return (lo ? lo + ' ' : '') + fmt3(r.hi) + ' 未満';
    }).join('、または ');
  }

  /* ---------- 区間を各方式の書き方に直す ---------- */
  function syntaxFor(I, system) {
    if (!I.length) return null;
    if (I.length > 1) {
      if (system === 'npm' || system === 'composer') {
        const parts = I.map((r) => syntaxFor([r], system));
        return parts.every(Boolean) ? parts.join(' || ') : null;
      }
      return null;
    }
    const r = I[0];
    const lo = fmt3(r.lo);
    const atZero = cmp3(r.lo, ZERO) === 0;
    if (r.hi === null) {
      if (atZero) return system === 'pip' ? '' : '*';
      return '>=' + lo;
    }
    const hi = fmt3(r.hi);
    if (isPoint(r)) return { npm: lo, composer: lo, pip: '==' + lo, cargo: '=' + lo }[system];
    if (cmp3(r.hi, nextBreaking(r.lo)) === 0 && !(r.lo[0] === 0 && r.lo[1] === 0)) {
      if (system === 'pip') {
        if (r.lo[0] > 0 && r.lo[2] === 0) return '~=' + r.lo[0] + '.' + r.lo[1];
        if (r.lo[0] === 0) return '~=' + lo;
        return '>=' + lo + ',<' + hi;
      }
      return '^' + lo;
    }
    if (cmp3(r.hi, nextMinor(r.lo)) === 0) return system === 'pip' ? '~=' + lo : '~' + lo;
    if (atZero) return '<' + hi;
    if (system === 'pip') return '>=' + lo + ',<' + hi;
    if (system === 'cargo') return '>=' + lo + ', <' + hi;
    return '>=' + lo + ' <' + hi;
  }

  /* ---------- 1 つの指定を 4 方式で読む ---------- */
  const PARSERS = { npm: parseNpm, composer: parseComposer, pip: parsePip, cargo: parseCargo };
  function parse(system, input) { return PARSERS[system](input); }

  function measure(input) {
    const rows = SYSTEMS.map((system) => {
      const parsed = parse(system, input);
      const cls = classify(parsed);
      return {
        system,
        parsed,
        level: cls.level,
        reason: cls.reason,
        text: parsed.ok ? (parsed.meta.branch ? 'ブランチ' : rangeText(parsed.intervals)) : '',
        desugar: desugarText(parsed),
      };
    });
    const okRows = rows.filter((r) => r.parsed.ok && !r.parsed.meta.branch);
    let agree = true;
    for (let i = 1; i < okRows.length; i++) if (!sameIntervals(okRows[0].parsed.intervals, okRows[i].parsed.intervals)) agree = false;
    // 書けない方式には、ほかの方式で読んだ意味を書き直した例を添える (多数派の意味を基準にする)
    const basis = majorityIntervals(okRows);
    for (const r of rows) {
      if (!r.parsed.ok && basis) {
        const alt = syntaxFor(basis.intervals, r.system);
        if (alt !== null && alt !== undefined) r.alternative = { text: alt, from: basis.systems };
      }
    }
    return { input: String(input), rows, agree: okRows.length <= 1 ? true : agree, hints: hintsFor(input, rows) };
  }
  function majorityIntervals(okRows) {
    const groups = [];
    for (const r of okRows) {
      const g = groups.find((x) => sameIntervals(x.intervals, r.parsed.intervals));
      if (g) g.systems.push(r.system);
      else groups.push({ intervals: r.parsed.intervals, systems: [r.system] });
    }
    groups.sort((a, b) => b.systems.length - a.systems.length);
    return groups[0] || null;
  }

  /* 食い違いの理由を、書き方の形から説明する */
  function hintsFor(input, rows) {
    const s = String(input).trim();
    const hints = [];
    const byS = Object.fromEntries(rows.map((r) => [r.system, r]));
    const differs = (a, b) => byS[a].parsed.ok && byS[b].parsed.ok && !sameIntervals(byS[a].parsed.intervals, byS[b].parsed.intervals);
    const parts = s.split(/\s*(?:\|\||,)\s*|\s+/).filter(Boolean);
    for (const p of parts) {
      let m = /^~v?(\d+)\.(\d+)$/.exec(p);
      if (m && differs('npm', 'composer')) {
        hints.push({ key: 'tilde2', text: '~' + m[1] + '.' + m[2] + ' は、npm と Cargo では ' + m[1] + '.' + (+m[2] + 1) + '.0 未満ですが、Composer では ' + (+m[1] + 1) + '.0.0 未満まで広がります。Composer で ' + m[1] + '.' + m[2] + ' 系に留めるなら ~' + m[1] + '.' + m[2] + '.0 と 3 桁で書きます。' });
      }
      m = /^~v?(\d+)$/.exec(p);
      if (m && differs('npm', 'cargo')) hints.push({ key: 'tilde1', text: '~' + m[1] + ' は ' + m[1] + '.x と同じ意味です。' });
      if (/^v?\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(p) && differs('npm', 'cargo')) {
        hints.push({ key: 'bare3', text: '演算子のない ' + p + ' は、npm と Composer ではこの版だけに固定しますが、Cargo では ^' + p + ' と同じで、次のメジャー版の前まで入ります。pip では ==' + p + ' と書きます。' });
      }
      if (/^v?\d+(\.\d+)?$/.test(p) && differs('npm', 'composer')) {
        hints.push({ key: 'bare-partial', text: '桁を省いた ' + p + ' は、npm では ' + p + '.x、Cargo では ^' + p + '、Composer では ' + p + (p.split('.').length === 1 ? '.0.0' : '.0') + ' だけになります。' });
      }
      if (/^(>|<=)v?\d+(\.\d+)?$/.test(p) && differs('npm', 'composer')) {
        hints.push({ key: 'partial-cmp', text: '桁を省いた ' + p + ' は、npm と Cargo では省いた桁をまとめて扱い、Composer と pip では 0 で埋めます（たとえば >1.2 は、npm・Cargo では 1.3.0 以上、Composer・pip では 1.2.0 より大きい版）。' });
      }
      if (/^=v?\d+(\.\d+)?$/.test(p) && differs('npm', 'composer')) {
        hints.push({ key: 'eq-partial', text: '桁を省いた ' + p + ' は、npm と Cargo では省いた桁を x とみなし、Composer では 0 で埋めた 1 つの版になります。' });
      }
      if (/^[~^]v?0\.\d+$/.test(p) && p[0] === '~' && differs('npm', 'composer')) {
        hints.push({ key: 'tilde0', text: 'Composer の ' + p + ' は 1.0.0 の前までのすべての 0.x を許します。0.x では小数点の後の桁が上がると壊れる変更を含みうるので、危険です。' });
      }
    }
    if (byS.pip && !byS.pip.parsed.ok && /\^|(^|[^~])~(?!=)/.test(s)) hints.push({ key: 'pip-caret', text: 'pip には ^ と ~ がありません。~=（互換版）を使います。~=1.4 は 1.4 以上 2.0 未満、~=1.4.5 は 1.4.5 以上 1.5 未満です。' });
    const seen = new Set();
    return hints.filter((h) => (seen.has(h.key + h.text) ? false : seen.add(h.key + h.text)));
  }

  /* ---------- 版の一覧との照合 ---------- */
  const VER_PARSERS = {
    npm: (s) => parseSemverVersion(s, true),
    cargo: (s) => parseSemverVersion(s, false),
    composer: (s) => {
      const v = composerVer(s);
      return v && !v.fourth && !v.wild && v.given >= 1 ? v : null;
    },
    pip: (s) => {
      const v = parsePipVersion(s);
      return v && !v.epoch && !v.long ? v : null;
    },
  };

  function cmpHolds(c, v, system) {
    switch (c.op) {
      case 'any': return true;
      case 'none': return false;
      case 'prefix': return c.prefix.every((x, i) => v.nums[i] === x);
      case 'noprefix': return !c.prefix.every((x, i) => v.nums[i] === x);
      default: break;
    }
    const d = compareVer(v, c.v);
    if (system === 'pip') {
      const sameRel = cmp3(v.nums, c.v.nums) === 0;
      if (c.op === '>' && sameRel && v.post !== null && c.v.post === null && !c.v.pre) return false;
      if (c.op === '<' && sameRel && v.pre && !c.v.pre) return false;
      if (c.op === '===') return v.raw.toLowerCase() === c.v.raw.toLowerCase();
    }
    switch (c.op) {
      case '>=': return d >= 0;
      case '>': return d > 0;
      case '<': return d < 0;
      case '<=': return d <= 0;
      case '=':
      case '===': return d === 0;
      case '!=': return d !== 0;
      default: return false;
    }
  }

  /* プレリリースを入れてよいか (方式ごとの既定のふるまい) */
  function preAllowed(parsed, set, v) {
    if (!v.pre) return true;
    const sys = parsed.system;
    if (sys === 'npm' || sys === 'cargo') {
      return set.some((c) => c.v && c.v.pre && cmp3(c.v.nums, v.nums) === 0);
    }
    if (sys === 'composer') return STAB[v.stab] >= parsed.meta.minStability;
    if (sys === 'pip') return !!parsed.meta.prereleases;
    return false;
  }

  function satisfies(parsed, v, opts) {
    if (!parsed.ok || !v) return false;
    const ignorePre = opts && opts.includePrerelease;
    return parsed.sets.some((set) => set.every((c) => cmpHolds(c, v, parsed.system)) && (ignorePre || preAllowed(parsed, set, v)));
  }

  function extractVersions(text) {
    const t = String(text || '').trim();
    if (!t) return [];
    let list = null;
    if (/^[[{]/.test(t)) {
      try {
        const j = JSON.parse(t);
        if (Array.isArray(j)) list = j.map(String);
        else if (j && typeof j === 'object') {
          const inner = j.versions && typeof j.versions === 'object' ? j.versions : j.releases && typeof j.releases === 'object' ? j.releases : j;
          list = Array.isArray(inner) ? inner.map(String) : Object.keys(inner);
        }
      } catch (e) { list = null; }
    }
    if (!list) list = t.replace(/^[^:\n]*versions?\s*:/im, '').split(/[\s,;'"[\]]+/);
    const seen = new Set();
    const out = [];
    for (const raw of list) {
      const s = raw.trim().replace(/^v(?=\d)/, (x) => x); // 先頭の v は各方式の読み取りに任せる
      if (!s || !/^v?\d/.test(s) || seen.has(s)) continue;
      seen.add(s);
      out.push(s);
      if (out.length >= MAX_VERSIONS) break;
    }
    return out;
  }
  const MAX_VERSIONS = 2000;

  function sortKeyOf(s) {
    const p = parsePipVersion(s);
    if (p && !p.epoch && !p.long) return p.key;
    const c = composerVer(s);
    if (c && !c.fourth && !c.wild) return c.key;
    return null;
  }

  function checkVersions(input, versionsText) {
    const parsedBy = Object.fromEntries(SYSTEMS.map((s) => [s, parse(s, input)]));
    const versions = extractVersions(versionsText);
    versions.sort((a, b) => {
      const ka = sortKeyOf(a);
      const kb = sortKeyOf(b);
      if (ka && kb) return -compareKey(ka, kb);
      if (ka) return -1;
      if (kb) return 1;
      return a < b ? 1 : -1;
    });
    const rows = versions.map((raw) => {
      const cells = {};
      for (const s of SYSTEMS) {
        const v = VER_PARSERS[s](raw);
        if (!parsedBy[s].ok) cells[s] = 'n/a';
        else if (!v) cells[s] = 'unreadable';
        else cells[s] = satisfies(parsedBy[s], v) ? 'yes' : 'no';
      }
      const vals = SYSTEMS.map((s) => cells[s]).filter((x) => x === 'yes' || x === 'no');
      return { version: raw, cells, differs: new Set(vals).size > 1 };
    });
    // 各方式で選ばれる版 = 当てはまる中でいちばん新しい版。pip は当てはまるリリース版がなければプレリリースも候補にする
    const picked = {};
    for (const s of SYSTEMS) {
      if (!parsedBy[s].ok) { picked[s] = null; continue; }
      let best = null;
      for (const raw of versions) {
        const v = VER_PARSERS[s](raw);
        if (v && satisfies(parsedBy[s], v) && (!best || compareVer(v, best) > 0)) best = v;
      }
      if (!best && s === 'pip') {
        for (const raw of versions) {
          const v = VER_PARSERS[s](raw);
          if (v && v.pre && satisfies(parsedBy[s], v, { includePrerelease: true }) && (!best || compareVer(v, best) > 0)) best = v;
        }
        picked[s] = best ? { version: best.raw, preFallback: true } : null;
      } else picked[s] = best ? { version: best.raw } : null;
    }
    return { rows, picked, count: versions.length, truncated: versions.length >= MAX_VERSIONS, parsedBy };
  }

  /* ---------- 依存ファイルの読み取り ---------- */
  function detectFormat(text) {
    const t = String(text || '').trim();
    if (!t) return null;
    if (/^\{/.test(t)) {
      let j;
      try { j = JSON.parse(t); } catch (e) { return { format: 'json-error', error: 'JSON として読めません: ' + e.message }; }
      if (!j || typeof j !== 'object' || Array.isArray(j)) return { format: 'unknown' };
      if (j.require || j['require-dev']) return { format: 'composer', json: j };
      if (j.dependencies || j.devDependencies || j.peerDependencies || j.optionalDependencies) return { format: 'npm', json: j };
      if (typeof j.name === 'string' && /\//.test(j.name) && !/^@/.test(j.name)) return { format: 'composer', json: j };
      return { format: 'npm', json: j };
    }
    if (/^\s*\[(?:workspace\.)?(?:dev-|build-)?dependencies|^\s*\[package\]|^\s*\[target\./m.test(t) && !/^\s*\[project\]/m.test(t)) return { format: 'cargo' };
    if (/^\s*\[project\]/m.test(t) || /^\s*\[tool\.poetry/m.test(t)) return { format: 'pyproject' };
    return { format: 'requirements' };
  }

  const NPM_SECTIONS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];
  const COMPOSER_SECTIONS = ['require', 'require-dev'];

  function npmEntries(j) {
    const out = [];
    for (const sec of NPM_SECTIONS) {
      const o = j[sec];
      if (!o || typeof o !== 'object') continue;
      for (const [name, spec] of Object.entries(o)) out.push({ name, section: sec, spec: String(spec) });
    }
    return out;
  }
  function composerEntries(j) {
    const out = [];
    for (const sec of COMPOSER_SECTIONS) {
      const o = j[sec];
      if (!o || typeof o !== 'object') continue;
      for (const [name, spec] of Object.entries(o)) out.push({ name, section: sec, spec: String(spec) });
    }
    return out;
  }

  function tomlString(v) {
    const m = /^\s*(?:"((?:[^"\\]|\\.)*)"|'([^']*)')/.exec(v);
    return m ? (m[1] !== undefined ? m[1].replace(/\\(.)/g, '$1') : m[2]) : null;
  }
  function inlineTable(v) {
    const m = /^\s*\{(.*)\}\s*(#.*)?$/.exec(v);
    if (!m) return null;
    const o = {};
    const re = /([A-Za-z0-9_-]+)\s*=\s*("(?:[^"\\]|\\.)*"|'[^']*'|true|false|\[[^\]]*\])/g;
    let x;
    while ((x = re.exec(m[1]))) o[x[1]] = /^["']/.test(x[2]) ? tomlString(x[2]) : x[2];
    return o;
  }
  function cargoEntries(text) {
    const out = [];
    let section = null;
    let tableDep = null;
    let current = null;
    const lines = String(text).split(/\r?\n/);
    const flush = () => { if (current) { out.push(current); current = null; } };
    for (const raw of lines) {
      const line = raw.replace(/^\s+/, '');
      if (!line || line[0] === '#') continue;
      const h = /^\[([^\]]+)\]\s*(#.*)?$/.exec(line);
      if (h) {
        flush();
        const name = h[1].trim();
        const dm = /^(?:(workspace)\.|target\.(?:'[^']*'|"[^"]*"|[^.]+)\.)?((?:dev-|build-)?dependencies)(?:\.(.+))?$/.exec(name);
        if (dm) {
          section = (dm[1] ? 'workspace.' : '') + dm[2];
          tableDep = dm[3] ? dm[3].replace(/^["']|["']$/g, '') : null;
          if (tableDep) current = { name: tableDep, section, table: {} };
        } else { section = null; tableDep = null; }
        continue;
      }
      if (!section) continue;
      const kv = /^([A-Za-z0-9_.\-"']+)\s*=\s*(.+)$/.exec(line);
      if (!kv) continue;
      const key = kv[1].replace(/["']/g, '');
      if (tableDep) {
        const s = tomlString(kv[2]);
        current.table[key] = s !== null ? s : kv[2].trim();
        continue;
      }
      const dotted = /^(.+)\.(workspace|version|git|path)$/.exec(key);
      if (dotted) {
        out.push({ name: dotted[1], section, table: { [dotted[2]]: tomlString(kv[2]) !== null ? tomlString(kv[2]) : kv[2].trim() } });
        continue;
      }
      const s = tomlString(kv[2]);
      if (s !== null) out.push({ name: key, section, spec: s });
      else {
        const t = inlineTable(kv[2]);
        out.push({ name: key, section, table: t || {} });
      }
    }
    flush();
    return out;
  }

  function pipLine(line) {
    const l = line.replace(/\s+#.*$/, '').trim();
    if (!l || l[0] === '#') return null;
    if (/^-/.test(l)) return { name: l.split(/\s+/)[0], section: 'オプション', skip: 'pip のオプション行（-r・-e・--index-url など）は範囲として読みません。', spec: l };
    const at = /^([A-Za-z0-9][A-Za-z0-9._-]*)\s*(\[[^\]]*\])?\s*@\s*(\S+)/.exec(l);
    if (at) return { name: at[1], spec: '@ ' + at[3], url: true };
    if (/^(git\+|https?:|file:)/.test(l)) return { name: l, spec: l, url: true };
    const m = /^([A-Za-z0-9][A-Za-z0-9._-]*)\s*(\[[^\]]*\])?\s*\(?\s*([^;()]*?)\s*\)?\s*(;.*)?$/.exec(l);
    if (!m) return { name: l, spec: l, bad: true };
    return { name: m[1], spec: m[3].replace(/\s+/g, ''), marker: m[4] ? m[4].slice(1).trim() : '' };
  }
  function requirementsEntries(text) {
    const out = [];
    for (const raw of String(text).split(/\r?\n/)) {
      const e = pipLine(raw);
      if (e) out.push(Object.assign({ section: e.section || 'requirements' }, e));
    }
    return out;
  }
  function pyprojectEntries(text) {
    const out = [];
    const t = String(text);
    const poetry = /^\s*\[tool\.poetry\.(?:dev-)?dependencies\]/m.test(t) || /^\s*\[tool\.poetry\.group\./m.test(t);
    const grab = (body, section) => {
      const re = /"((?:[^"\\]|\\.)*)"|'([^']*)'/g;
      let m;
      while ((m = re.exec(body))) {
        const e = pipLine(m[1] !== undefined ? m[1] : m[2]);
        if (e) out.push(Object.assign({ section }, e));
      }
    };
    const proj = /^\s*\[project\]\s*$([\s\S]*?)(?=^\s*\[|(?![\s\S]))/m.exec(t);
    if (proj) {
      const d = /^\s*dependencies\s*=\s*\[([\s\S]*?)\]/m.exec(proj[1]);
      if (d) grab(d[1], 'dependencies');
    }
    const opt = /^\s*\[project\.optional-dependencies\]\s*$([\s\S]*?)(?=^\s*\[|(?![\s\S]))/m.exec(t);
    if (opt) {
      const re = /^\s*([A-Za-z0-9_.-]+)\s*=\s*\[([\s\S]*?)\]/gm;
      let m;
      while ((m = re.exec(opt[1]))) grab(m[2], 'optional: ' + m[1]);
    }
    const groups = /^\s*\[dependency-groups\]\s*$([\s\S]*?)(?=^\s*\[|(?![\s\S]))/m.exec(t);
    if (groups) {
      const re = /^\s*([A-Za-z0-9_.-]+)\s*=\s*\[([\s\S]*?)\]/gm;
      let m;
      while ((m = re.exec(groups[1]))) grab(m[2], 'group: ' + m[1]);
    }
    return { entries: out, poetry };
  }

  /* 1 件の依存を判定する */
  function judgeEntry(system, e) {
    const base = { name: e.name, section: e.section, spec: e.spec !== undefined ? e.spec : '' };
    const res = (level, reason, extra) => Object.assign(base, { level, reason }, extra || {});
    if (e.skip) return res('skip', e.skip);
    if (system === 'npm') return judgeNpm(e, res);
    if (system === 'composer') return judgeComposer(e, res);
    if (system === 'cargo') return judgeCargo(e, res);
    return judgePip(e, res);
  }

  function withRange(system, spec, res, note) {
    const parsed = parse(system, spec);
    const cls = classify(parsed);
    const out = res(cls.level, (note ? note + ' ' : '') + cls.reason, {
      range: parsed.ok && !parsed.meta.branch ? rangeText(parsed.intervals) : '',
      intervals: parsed.ok ? parsed.intervals : null,
    });
    out.suggestions = suggest(system, spec, parsed, cls.level);
    return out;
  }

  function judgeNpm(e, res) {
    const spec = e.spec.trim();
    if (/^(file|link|portal|workspace|catalog):/.test(spec)) return res('skip', '手元やワークスペースの中を指す指定です。版の範囲ではありません。');
    const alias = /^npm:(@?[^@]+)@(.*)$/.exec(spec);
    if (alias) return withRange('npm', alias[2], res, '別名（npm:）で ' + alias[1] + ' を入れています。');
    if (/^npm:/.test(spec)) return res('danger', '別名（npm:）に版の指定がありません。いちばん新しい版が入ります。');
    const git = /^(git\+|git:|github:|gitlab:|bitbucket:|https?:\/\/|ssh:\/\/)/.test(spec) || /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(#.*)?$/.test(spec);
    if (git) {
      const frag = (spec.split('#')[1] || '').trim();
      if (/^semver:/.test(frag)) return withRange('npm', frag.slice(7), res, 'Git のタグを範囲で選びます。');
      if (/^[0-9a-f]{7,40}$/i.test(frag)) return res('fixed', 'Git のコミットを指しています。');
      if (/^https?:\/\/.*\.(tgz|tar\.gz)$/.test(spec)) return res('danger', 'URL の tarball です。同じ URL の中身が差し替わっても気付けません。');
      return res('danger', frag ? 'Git のブランチかタグ（' + frag + '）を指しています。ブランチなら中身が変わります。コミットのハッシュを指すと固定できます。' : 'Git の既定のブランチを指しています。入るたびに中身が変わりえます。');
    }
    if (/^[A-Za-z][A-Za-z0-9._-]*$/.test(spec) && !/^[xX]$/.test(spec) && !/^v\d/.test(spec)) return res('danger', '配布タグ（' + spec + '）です。公開のたびに指す版が変わります。');
    return withRange('npm', spec, res);
  }

  function judgeComposer(e, res) {
    const name = e.name.toLowerCase();
    if (name === 'php' || name === 'hhvm' || /^(ext|lib)-/.test(name) || /^composer(-plugin|-runtime)?-api$/.test(name) || name === 'composer') {
      return res('skip', 'PHP 本体や拡張などの動作環境の条件です。パッケージの版ではありません。');
    }
    const spec = e.spec.trim();
    const hash = /^(dev-[^#\s]+|\S+\.x-dev)#([0-9a-f]{7,40})$/i.exec(spec);
    if (hash) return res('fixed', 'ブランチのコミットを指しています。');
    return withRange('composer', spec, res);
  }

  function judgeCargo(e, res) {
    if (e.spec !== undefined) return withRange('cargo', e.spec, res);
    const t = e.table || {};
    if (t.workspace === 'true') return res('skip', 'ワークスペース（[workspace.dependencies]）で決めた指定を使います。そちらを貼ってください。');
    if (t.git) {
      if (t.rev) return res('fixed', 'Git のコミット（rev）を指しています。', { spec: 'git + rev = ' + t.rev });
      if (t.tag) return res('fixed', 'Git のタグを指しています。タグが付け直されなければ固定です。', { spec: 'git + tag = ' + t.tag });
      return res('danger', 'Git の' + (t.branch ? 'ブランチ（' + t.branch + '）' : '既定のブランチ') + 'を指しています。cargo update のたびに中身が変わりえます。', { spec: 'git' + (t.branch ? ' + branch = ' + t.branch : '') });
    }
    if (t.version !== undefined) {
      const r = withRange('cargo', t.version, res);
      r.spec = t.version;
      return r;
    }
    if (t.path) return res('skip', '手元のフォルダ（path）を指しています。版の範囲ではありません。', { spec: 'path = ' + t.path });
    return res('error', '版の指定が見つかりません。');
  }

  function judgePip(e, res) {
    if (e.url) return res('danger', 'URL を直接指しています。同じ URL の中身が変わっても気付けません。ハッシュ（--hash）を付けるか、版を指定します。');
    if (e.bad) return res('error', 'この行を読めませんでした。');
    const r = withRange('pip', e.spec, res, e.marker ? '（条件: ' + e.marker + '）' : '');
    if (e.spec === '') r.spec = '（指定なし）';
    return r;
  }

  /* 書き換え案 */
  function suggest(system, spec, parsed, level) {
    const out = [];
    if (!parsed.ok) return out;
    const I = parsed.intervals;
    if (!I.length) return out;
    const lo = I[0].lo;
    const atZero = cmp3(lo, ZERO) === 0;
    if (level === 'danger') {
      if (atZero && I[I.length - 1].hi === null) {
        out.push({ text: system === 'cargo' ? '（使っている版）' : system === 'pip' ? '~=（使っている版）' : '^（使っている版）', note: '下限も上限もありません。いま入っている版を確かめて、その版から次の大きな版の前までに絞ります。' });
      } else {
        const t = syntaxFor([{ lo, hi: nextBreaking(lo) }], system);
        if (t) out.push({ text: t, note: fmt3(nextBreaking(lo)) + ' の前までに絞ります。' });
      }
    }
    if (level === 'wide') {
      const t = syntaxFor([{ lo, hi: nextMinor(lo) }], system);
      if (t) out.push({ text: t, note: '修正の更新だけにするなら。ロックファイルで版を固めているなら、今のままでもかまいません。' });
    }
    if (system === 'composer' && /(^|[\s,|])~v?\d+\.\d+(?![.\d])/.test(spec)) {
      const m = /~v?(\d+)\.(\d+)(?![.\d])/.exec(spec);
      out.push({ text: '~' + m[1] + '.' + m[2] + '.0', note: 'Composer の ~' + m[1] + '.' + m[2] + ' は ' + (+m[1] + 1) + '.0 未満まで広がります。' + m[1] + '.' + m[2] + ' 系に留めるなら 3 桁で書きます。' });
    }
    if (system === 'cargo' && /^=\s*\d+\.\d+\.\d+$/.test(spec.trim()) && level === 'fixed') {
      out.push({ text: spec.trim().replace(/^=\s*/, ''), note: 'ライブラリで = を使うと、ほかの依存と版がぶつかりやすくなります。アプリなら Cargo.lock で固める方法もあります。' });
    }
    // 同じ書き換え案は 1 つにまとめる (あとの説明の方が具体的)
    const byText = new Map();
    for (const x of out) byText.set(x.text, x);
    return Array.from(byText.values());
  }

  function scanManifest(text) {
    const det = detectFormat(text);
    if (!det) return { ok: false, error: '依存ファイルを貼ってください。' };
    if (det.format === 'json-error') return { ok: false, error: det.error };
    let system;
    let entries;
    let note = '';
    let label;
    if (det.format === 'npm') { system = 'npm'; label = 'package.json（npm）'; entries = npmEntries(det.json); }
    else if (det.format === 'composer') { system = 'composer'; label = 'composer.json（Composer）'; entries = composerEntries(det.json); }
    else if (det.format === 'cargo') { system = 'cargo'; label = 'Cargo.toml（Cargo）'; entries = cargoEntries(text); }
    else if (det.format === 'pyproject') {
      system = 'pip';
      label = 'pyproject.toml（pip）';
      const r = pyprojectEntries(text);
      entries = r.entries;
      if (r.poetry) note = 'Poetry の [tool.poetry.dependencies] は書き方の規則が違うため読んでいません。[project] の dependencies だけを読みました。';
    } else if (det.format === 'requirements') { system = 'pip'; label = 'requirements.txt（pip）'; entries = requirementsEntries(text); }
    else return { ok: false, error: '形式を見分けられませんでした。package.json・composer.json・requirements.txt・pyproject.toml・Cargo.toml を貼ってください。' };
    if (!entries.length) return { ok: false, error: label + ' として読みましたが、依存が見つかりません。' };
    if (entries.length > MAX_ENTRIES) entries = entries.slice(0, MAX_ENTRIES);
    const rows = entries.map((e) => judgeEntry(system, e));
    const counts = { danger: 0, wide: 0, narrow: 0, fixed: 0, skip: 0, error: 0, empty: 0 };
    for (const r of rows) counts[r.level] = (counts[r.level] || 0) + 1;
    const order = { danger: 0, error: 1, empty: 2, wide: 3, narrow: 4, fixed: 5, skip: 6 };
    const sorted = rows.map((r, i) => Object.assign(r, { index: i })).sort((a, b) => order[a.level] - order[b.level] || a.index - b.index);
    return { ok: true, system, format: det.format, label, rows: sorted, counts, note };
  }
  const MAX_ENTRIES = 1000;

  /* ---------- 待機期間の設定例 ---------- */
  function releaseAgeConfigs(days) {
    const d = Math.max(1, Math.min(90, Math.round(Number(days) || 0)));
    return {
      days: d,
      pnpm: 'minimumReleaseAge: ' + d * 1440 + '\n# 急ぎで入れたいパッケージは除外できます\n# minimumReleaseAgeExclude:\n#   - some-package',
      npm: 'min-release-age=' + d,
      renovate: JSON.stringify({ minimumReleaseAge: d + (d === 1 ? ' day' : ' days'), internalChecksFilter: 'strict' }, null, 2),
    };
  }

  /* ---------- 例 ---------- */
  const EXAMPLES = ['~1.2', '1.2.3', '^0.2.3', '>1.2', '<=1.3', '1.2', '~0.2', '>=1.0', '~=1.4.5', '1.x || 2.x'];
  const SAMPLES = {
    npm: JSON.stringify({
      name: 'sample-app',
      private: true,
      dependencies: { express: '^4.19.2', lodash: '*', dayjs: '~1.11.10', 'left-pad': '1.3.0', axios: '>=1.6.0', 'my-fork': 'github:example/my-fork#main', react: 'latest' },
      devDependencies: { typescript: '~5.4', vitest: '^0.34.6', eslint: '9.x', 'shared-config': 'workspace:*' },
    }, null, 2),
    composer: JSON.stringify({
      name: 'example/sample-app',
      require: { php: '^8.2', 'ext-mbstring': '*', 'guzzlehttp/guzzle': '~7.8', 'monolog/monolog': '^3.5', 'symfony/yaml': '>=6.4', 'vlucas/phpdotenv': '5.6.0', 'example/legacy': 'dev-main' },
      'require-dev': { 'phpunit/phpunit': '^10.5', 'mockery/mockery': '~1.6.7' },
    }, null, 2),
    requirements: ['# requirements.txt', 'Django>=4.2,<5.0', 'requests>=2.31', 'numpy', 'pydantic~=2.6', 'urllib3==2.2.1', 'rich~=13.7.1', 'pytest==8.*', 'mylib @ git+https://example.com/mylib.git'].join('\n'),
    cargo: ['[package]', 'name = "sample"', 'version = "0.1.0"', '', '[dependencies]', 'serde = "1.0"', 'tokio = { version = "1.37", features = ["full"] }', 'rand = "0.8.5"', 'regex = "=1.10.4"', 'anyhow = "*"', 'log = "~0.4.21"', 'mycrate = { git = "https://example.com/mycrate.git", branch = "main" }', '', '[dev-dependencies]', 'criterion = ">=0.5"'].join('\n'),
  };
  const SAMPLE_VERSIONS = ['1.1.9', '1.2.0', '1.2.5', '1.3.0-beta.1', '1.3.0', '1.3.2', '1.9.9', '2.0.0-rc.1', '2.0.0', '2.1.0'].join('\n');

  const API = {
    SYSTEMS, SYSTEM_JA, LEVELS, LEVEL_JA, EXAMPLES, SAMPLES, SAMPLE_VERSIONS, MAX_VERSIONS,
    parse, measure, classify, rangeText, syntaxFor, desugarText, sameIntervals,
    nextBreaking, checkVersions, extractVersions, satisfies, VER_PARSERS,
    detectFormat, scanManifest, cargoEntries, requirementsEntries, pyprojectEntries, releaseAgeConfigs,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.Yurumi = API;
})(typeof self !== 'undefined' ? self : this);
