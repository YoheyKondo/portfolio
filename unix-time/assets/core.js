/* UNIX時間変換：画面に依存しない処理。ブラウザでは window.UnixTime、Node では module.exports で使う。
   値は BigInt のナノ秒で持つ。Number のままだとナノ秒（19 桁）が 2^53 を超えて下の桁が丸められ、
   負の値（1970 年より前）を 1000 で割ったときの切り捨ての向きも間違えやすいため */
(function (root) {
  'use strict';

  var NS = { s: 1000000000n, ms: 1000000n, us: 1000n, ns: 1n };
  var UNIT_NAMES = { s: '秒', ms: 'ミリ秒', us: 'マイクロ秒', ns: 'ナノ秒' };
  var FRAC_MAX = { s: 9, ms: 6, us: 3, ns: 0 }; // ナノ秒より細かい端数は表せない
  var BASE_DIGITS = { s: 0, ms: 3, us: 6, ns: 9 };
  var DATE_LIMIT_MS = 8640000000000000n; // JavaScript の Date が表せる範囲（±1 億日）
  var INT32_MAX = 2147483647;
  var INT32_MIN = -2147483648;
  var WD_JA = ['日', '月', '火', '水', '木', '金', '土'];
  var WD_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var MON_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var MAX_BATCH_LINES = 10000;

  function floorDiv(a, b) {
    var q = a / b;
    if (a % b !== 0n && (a < 0n) !== (b < 0n)) q -= 1n;
    return q;
  }
  function pad(n, w) {
    var s = String(Math.abs(n));
    while (s.length < w) s = '0' + s;
    return (n < 0 ? '-' : '') + s;
  }
  function abs(v) { return v < 0n ? -v : v; }

  /* 桁の大きさから単位を推し量る。秒なら 11 桁（西暦 5138 年）までで足りるので、
     それより大きければミリ秒、さらに 3 桁ずつマイクロ秒・ナノ秒とみなす */
  function detectUnit(intAbs) {
    if (intAbs < 100000000000n) return 's';
    if (intAbs < 100000000000000n) return 'ms';
    if (intAbs < 100000000000000000n) return 'us';
    return 'ns';
  }

  // 「1,700,000,000」「1_700_000_000」「-1」「1700000000.5」を受け付ける
  function parseEpoch(input, unit) {
    var s = String(input == null ? '' : input).trim().replace(/[\s_,]/g, '');
    if (s === '') return { error: '数字を入れてください' };
    var m = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(s);
    if (!m) return { error: '数字だけを入れてください（先頭の - と小数点は使えます）' };
    if (m[2].length > 25) return { error: '桁が多すぎます（25 桁まで）' };
    var intPart = BigInt(m[2]);
    var auto = !NS[unit];
    var u = auto ? detectUnit(intPart) : unit;
    var frac = m[3] || '';
    frac = frac.replace(/0+$/, '');
    if (frac.length > FRAC_MAX[u]) {
      return { error: UNIT_NAMES[u] + 'として読むと、小数点以下が細かすぎます（ナノ秒より下は表せません）' };
    }
    var fracNs = frac ? BigInt((frac + '000000000').slice(0, FRAC_MAX[u])) : 0n;
    var ns = intPart * NS[u] + fracNs;
    if (m[1] === '-') ns = -ns;
    return { ns: ns, unit: u, auto: auto };
  }

  // ---------- 時間帯 ----------
  var fmtCache = {};
  function formatter(tz) {
    if (!fmtCache[tz]) {
      fmtCache[tz] = new Intl.DateTimeFormat('en-US', {
        timeZone: tz, hourCycle: 'h23', era: 'short',
        year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric'
      });
    }
    return fmtCache[tz];
  }
  function isTimeZone(tz) {
    try { formatter(tz); return true; } catch (e) { return false; }
  }
  // 年・月・日・時・分・秒を UTC として読んだときのミリ秒（0〜99 年が 1900 年代にならないよう setUTCFullYear を使う）
  function utcMs(y, mo, d, h, mi, s) {
    var dt = new Date(0);
    dt.setUTCFullYear(y, mo - 1, d);
    dt.setUTCHours(h, mi, s, 0);
    return dt.getTime();
  }
  // その瞬間の、時間帯 tz の UTC からのずれ（秒）。Intl が持つ時間帯のデータ（夏時間・昔の時差）に従う
  function offsetSec(ms, tz) {
    if (tz === 'UTC') return 0;
    var p = {};
    formatter(tz).formatToParts(new Date(ms)).forEach(function (x) { p[x.type] = x.value; });
    var y = Number(p.year);
    if (/^B/.test(p.era || '')) y = 1 - y;
    var wall = utcMs(y, Number(p.month), Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
    var whole = Math.floor(ms / 1000) * 1000;
    return Math.round((wall - whole) / 1000);
  }
  function wallParts(ms, offSec) {
    var d = new Date(ms + offSec * 1000);
    return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds(), wd: d.getUTCDay() };
  }

  // ---------- 書き出し ----------
  function yearIso(y) { return y >= 0 && y <= 9999 ? pad(y, 4) : (y < 0 ? '-' : '+') + pad(Math.abs(y), 6); }
  function offsetText(sec, colon) {
    var a = Math.abs(sec);
    var t = pad(Math.floor(a / 3600), 2) + (colon ? ':' : '') + pad(Math.floor(a % 3600 / 60), 2);
    if (a % 60) t += (colon ? ':' : '') + pad(a % 60, 2); // 1888 年より前の地方時など、秒の端数があるずれ
    return (sec < 0 ? '-' : '+') + t;
  }
  function fracText(nsOfSec, unit) {
    var digits = BASE_DIGITS[unit] || 0;
    while (digits < 9 && nsOfSec % Math.pow(10, 9 - digits) !== 0) digits += 3;
    return digits ? '.' + pad(nsOfSec, 9).slice(0, digits) : '';
  }
  function clock(p) { return pad(p.h, 2) + ':' + pad(p.mi, 2) + ':' + pad(p.s, 2); }
  function dateText(p) { return yearIso(p.y) + '-' + pad(p.mo, 2) + '-' + pad(p.d, 2); }
  function emailDate(p, zone) {
    if (p.y < 0 || p.y > 9999) return null; // 4 桁の年でしか書けない形
    return WD_EN[p.wd] + ', ' + pad(p.d, 2) + ' ' + MON_EN[p.mo - 1] + ' ' + pad(p.y, 4) + ' ' + clock(p) + ' ' + zone;
  }

  // ns から、その時間帯での書き方をまとめて作る
  function zoned(ns, tz, unit) {
    var ms = Number(floorDiv(ns, NS.ms));
    var sec = floorDiv(ns, NS.s);
    var nsOfSec = Number(ns - sec * NS.s);
    var off = offsetSec(ms, tz);
    var p = wallParts(ms, off);
    var frac = fracText(nsOfSec, unit);
    var zoneIso = off === 0 && tz === 'UTC' ? 'Z' : offsetText(off, true);
    return {
      tz: tz,
      offset: off,
      offsetText: offsetText(off, true),
      text: dateText(p) + ' ' + clock(p) + frac,
      weekday: WD_JA[p.wd],
      iso: dateText(p) + 'T' + clock(p) + frac + zoneIso,
      rfc2822: off % 60 ? null : emailDate(p, offsetText(off, false)), // メールの日付は時差を分までしか書けない
      parts: p
    };
  }

  function relative(ms, nowMs) {
    var diff = (ms - nowMs) / 1000;
    var a = Math.abs(diff);
    if (a < 1) return 'いま';
    var t;
    if (a < 60) t = Math.floor(a) + ' 秒';
    else if (a < 3600) t = Math.floor(a / 60) + ' 分';
    else if (a < 86400) t = Math.floor(a / 3600) + ' 時間';
    else if (a < 86400 * 30) t = Math.floor(a / 86400) + ' 日';
    else if (a < 86400 * 365) t = '約 ' + Math.floor(a / 86400 / 30) + ' か月';
    else t = '約 ' + Math.floor(a / 86400 / 365.2425).toLocaleString('en-US') + ' 年';
    return t + (diff < 0 ? '前' : '後');
  }

  function int32State(sec) {
    if (sec > BigInt(INT32_MAX)) return 'over';
    if (sec < BigInt(INT32_MIN)) return 'under';
    return 'ok';
  }

  /* 1 つの値を、各単位の数・日本時間・UTC・選んだ時間帯・メールと HTTP の日付・相対表記にする */
  function describe(ns, opt) {
    opt = opt || {};
    var unit = opt.unit || 's';
    var msBig = floorDiv(ns, NS.ms);
    if (abs(msBig) > DATE_LIMIT_MS) return { error: '日付として表せる範囲を超えています（±約 27 万年、JavaScript の Date の上限）' };
    var sec = floorDiv(ns, NS.s);
    var utc = zoned(ns, 'UTC', unit);
    var r = {
      unit: unit,
      seconds: sec.toString(),
      millis: msBig.toString(),
      micros: floorDiv(ns, NS.us).toString(),
      nanos: ns.toString(),
      jst: zoned(ns, 'Asia/Tokyo', unit),
      utc: utc,
      httpDate: emailDate(utc.parts, 'GMT'),
      int32: int32State(sec)
    };
    if (opt.tz && opt.tz !== 'UTC' && opt.tz !== 'Asia/Tokyo' && isTimeZone(opt.tz)) r.zone = zoned(ns, opt.tz, unit);
    if (typeof opt.now === 'number') r.relative = relative(Number(msBig), opt.now);
    return r;
  }

  // ---------- 日時 → UNIX 時間 ----------
  var RE_EXT = /^([+-]\d{6}|\d{4})([-/])(\d{1,2})\2(\d{1,2})(?:[Tt ]+(\d{1,2}):(\d{2})(?::(\d{2})(?:[.,](\d+))?)?)?\s*([Zz]|[+-]\d{2}(?::?\d{2})?)?$/;
  var RE_BASIC = /^(\d{4})(\d{2})(\d{2})[Tt](\d{2})(\d{2})(\d{2})?(?:[.,](\d+))?([Zz]|[+-]\d{2}(?:\d{2})?)?$/;

  function daysIn(y, mo) { return new Date(utcMs(y, mo + 1, 0, 0, 0, 0)).getUTCDate(); }

  function parseOffset(t) {
    if (/^z$/i.test(t)) return 0;
    var m = /^([+-])(\d{2}):?(\d{2})?$/.exec(t);
    var h = Number(m[2]), mi = Number(m[3] || 0);
    if (h > 23 || mi > 59) return null;
    return (m[1] === '-' ? -1 : 1) * (h * 3600 + mi * 60);
  }

  /* 時間帯 tz の壁時計の時刻を瞬間にする。夏時間の切り替えでは、存在しない時刻（とばされた 1 時間）と
     2 回ある時刻（くり返す 1 時間）がある。前後の日のずれを候補にして、合うものだけを残す */
  function resolveWall(wallMs, tz) {
    var cands = [offsetSec(wallMs, tz), offsetSec(wallMs - 86400000, tz), offsetSec(wallMs + 86400000, tz)];
    var seen = {}, valid = [];
    cands.forEach(function (o) {
      var inst = wallMs - o * 1000;
      if (seen[inst]) return;
      seen[inst] = true;
      if (offsetSec(inst, tz) === o) valid.push(inst);
    });
    valid.sort(function (a, b) { return a - b; });
    return valid;
  }

  // 「2024-01-02T03:04:05+09:00」「2024-01-02 03:04」「2024/1/2」「20240102T030405Z」など
  function parseDateTime(input, tz) {
    var s = String(input == null ? '' : input).trim();
    if (s === '') return { error: '日時を入れてください' };
    var m = RE_EXT.exec(s), parts;
    if (m) parts = { y: m[1], mo: m[3], d: m[4], h: m[5], mi: m[6], s: m[7], f: m[8], z: m[9] };
    else if ((m = RE_BASIC.exec(s))) parts = { y: m[1], mo: m[2], d: m[3], h: m[4], mi: m[5], s: m[6], f: m[7], z: m[8] };
    else return { error: '日時の形が読めません（例：2024-01-02 03:04:05、2024-01-02T03:04:05+09:00）' };
    var y = Number(parts.y), mo = Number(parts.mo), d = Number(parts.d);
    var h = Number(parts.h || 0), mi = Number(parts.mi || 0), sec = Number(parts.s || 0);
    if (mo < 1 || mo > 12) return { error: '月は 1〜12 で入れてください' };
    if (d < 1 || d > daysIn(y, mo)) return { error: y + '年' + mo + '月に ' + d + '日はありません' };
    if (h > 23) return { error: '時は 0〜23 で入れてください（24:00 は翌日の 0:00 と書いてください）' };
    if (mi > 59) return { error: '分は 0〜59 で入れてください' };
    if (sec === 60) return { error: 'うるう秒（60 秒）は UNIX 時間では数えないため、表せません' };
    if (sec > 59) return { error: '秒は 0〜59 で入れてください' };
    var frac = (parts.f || '').replace(/0+$/, '');
    if (frac.length > 9) return { error: '秒の小数はナノ秒（9 桁）までです' };
    if (parts.z && parts.h === undefined) return { error: '時差（Z や +09:00）は時刻のあとに書いてください' };
    var wall = utcMs(y, mo, d, h, mi, sec);
    if (isNaN(wall) || Math.abs(wall) > 8.64e15) return { error: '日付として表せる範囲を超えています' };
    var inst, note = '', zoneUsed;
    if (parts.z) {
      var off = parseOffset(parts.z);
      if (off === null) return { error: '時差は -23:59〜+23:59 で書いてください' };
      inst = wall - off * 1000;
      zoneUsed = off === 0 ? 'UTC' : offsetText(off, true);
    } else {
      if (!isTimeZone(tz)) return { error: '時間帯「' + tz + '」をこのブラウザは知りません' };
      var found = resolveWall(wall, tz);
      if (!found.length) return { error: 'その時刻は、' + tz + ' では夏時間の切り替えでとばされていて存在しません' };
      if (found.length > 1) note = '夏時間の切り替えで、' + tz + ' ではこの時刻が 2 回あります。早いほうを示しています';
      inst = found[0];
      zoneUsed = tz;
    }
    var ns = BigInt(inst) * NS.ms + (frac ? BigInt((frac + '000000000').slice(0, 9)) : 0n);
    return { ns: ns, zoneUsed: zoneUsed, explicitOffset: !!parts.z, dateOnly: parts.h === undefined, note: note, fracDigits: frac.length };
  }

  // 秒（端数があれば小数で）とミリ秒（切り捨て）
  function secondsText(ns) {
    var sec = floorDiv(ns, NS.s);
    var rest = Number(ns - sec * NS.s);
    if (!rest) return sec.toString();
    var f = pad(rest, 9).replace(/0+$/, '');
    // 負の値で端数があるときは、整数部を 1 つ上げて「-1.5」のように書く
    if (ns < 0n) {
      var up = sec + 1n;
      return (up === 0n ? '-0' : up.toString()) + '.' + pad(1000000000 - rest, 9).replace(/0+$/, '');
    }
    return sec.toString() + '.' + f;
  }

  // ---------- まとめて変換 ----------
  var NUMBER_LINE = /^[+-]?[\d_,]+(?:\.\d+)?$/;
  function batch(text, opt) {
    opt = opt || {};
    var lines = String(text == null ? '' : text).split(/\r\n|\r|\n/);
    while (lines.length && lines[lines.length - 1].trim() === '') lines.pop();
    if (lines.length > MAX_BATCH_LINES) return { error: '行が多すぎます（' + MAX_BATCH_LINES.toLocaleString('en-US') + ' 行まで）' };
    var rows = [], errors = 0;
    lines.forEach(function (raw) {
      var line = raw.trim();
      if (line === '') { rows.push([raw, '', '', '', '', '']); return; }
      var kind, ns, unit;
      if (NUMBER_LINE.test(line.replace(/\s/g, ''))) {
        var e = parseEpoch(line, opt.unit);
        if (e.error) { errors++; rows.push([raw, 'エラー', e.error, '', '', '']); return; }
        ns = e.ns; unit = e.unit; kind = UNIT_NAMES[unit];
      } else {
        var dt = parseDateTime(line, opt.tz || 'Asia/Tokyo');
        if (dt.error) { errors++; rows.push([raw, 'エラー', dt.error, '', '', '']); return; }
        ns = dt.ns; unit = dt.fracDigits > 6 ? 'ns' : dt.fracDigits > 3 ? 'us' : dt.fracDigits > 0 ? 'ms' : 's';
        kind = '日時（' + dt.zoneUsed + '）';
      }
      var r = describe(ns, { unit: unit });
      if (r.error) { errors++; rows.push([raw, 'エラー', r.error, '', '', '']); return; }
      rows.push([raw, kind, r.jst.text + ' ' + r.jst.offsetText, r.utc.iso, r.seconds, r.millis]);
    });
    return { header: ['入力', '種類', '日本時間', 'UTC（ISO 8601）', '秒', 'ミリ秒'], rows: rows, errors: errors };
  }

  function toTsv(table) {
    return [table.header].concat(table.rows).map(function (r) { return r.join('\t'); }).join('\n');
  }

  var api = {
    parseEpoch: parseEpoch, detectUnit: detectUnit, describe: describe, parseDateTime: parseDateTime,
    offsetSec: offsetSec, isTimeZone: isTimeZone, relative: relative, secondsText: secondsText,
    batch: batch, toTsv: toTsv, floorDiv: floorDiv,
    UNIT_NAMES: UNIT_NAMES, INT32_MAX: INT32_MAX, INT32_MIN: INT32_MIN, MAX_BATCH_LINES: MAX_BATCH_LINES
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.UnixTime = api;
})(typeof window !== 'undefined' ? window : this);
