/* ギャクサン工程表の計算。締め切り日から営業日で逆算して、各工程の開始日と終了日を決める。
   日付はすべて 'YYYY-MM-DD' の文字列で持ち、計算は UTC の日数（1970-01-01 からの日数）で行う。
   Date をそのまま足し引きしないのは、端末のタイムゾーンや夏時間で1日ずれることがあるため。 */
(function (root) {
  'use strict';
  var H = (typeof module !== 'undefined' && module.exports) ? require('./holidays.js') : root.GyakusanHolidays;

  var WD_JA = ['日', '月', '火', '水', '木', '金', '土'];
  var MAX_STEPS = 30;
  var MAX_STEP_DAYS = 250;
  var MAX_OFF_RANGE = 366;
  // 休みの設定がおかしいと営業日が見つからないので、探す日数に上限を置く（約11年）
  var SEARCH_LIMIT = 4000;
  var DAY = 86400000;

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function toNum(iso) {
    return Math.round(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / DAY);
  }
  function fromNum(n) {
    var d = new Date(n * DAY);
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  }
  function addDays(iso, k) { return fromNum(toNum(iso) + k); }
  function weekday(iso) { return new Date(toNum(iso) * DAY).getUTCDay(); }

  /* 「2027-08-13」「2027/8/13」「2027.8.13」「２０２７年８月１３日」を読む。実在しない日付は null */
  function parseDate(s) {
    if (typeof s !== 'string') return null;
    var t = s.replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); }).trim();
    var m = /^(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*日?$/.exec(t);
    if (!m) return null;
    var y = +m[1], mo = +m[2], d = +m[3];
    if (y < 1970 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    var iso = y + '-' + pad(mo) + '-' + pad(d);
    return fromNum(toNum(iso)) === iso ? iso : null;
  }

  /* 自社の休みの欄を読む。1行に1日か期間（〜 ~ ～ から でつなぐ）。日付のあとの文字はメモとして読み飛ばす */
  function parseOffDays(text) {
    var days = [], errors = [];
    String(text || '').split(/\r?\n|[,、]/).forEach(function (raw, i) {
      var line = raw.trim();
      if (!line) return;
      var DATE = '(\\d{4}\\s*[-/.年]\\s*\\d{1,2}\\s*[-/.月]\\s*\\d{1,2}\\s*日?)';
      var norm = line.replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); });
      var m = new RegExp('^' + DATE + '(?:\\s*(?:〜|~|～|から|–|—)\\s*' + DATE + ')?(?:\\s+.*)?$').exec(norm);
      var a = m && parseDate(m[1]), b = m && (m[2] ? parseDate(m[2]) : a);
      if (!a || !b) { errors.push({ line: i + 1, text: line, reason: '日付として読めません' }); return; }
      if (b < a) { var t = a; a = b; b = t; }
      var len = toNum(b) - toNum(a) + 1;
      if (len > MAX_OFF_RANGE) { errors.push({ line: i + 1, text: line, reason: '期間が1年より長いので読み飛ばしました' }); return; }
      for (var k = 0; k < len; k++) days.push(addDays(a, k));
    });
    return { days: days, errors: errors };
  }

  /* 休みの決まりから「その日が休みなら理由、営業日なら null」を返す関数を作る */
  function makeCalendar(opts) {
    var o = opts || {};
    var offWd = Array.isArray(o.offWeekdays) ? o.offWeekdays : [0, 6];
    var extra = {};
    (o.extraDays || []).forEach(function (d) { extra[d] = true; });
    function reason(iso) {
      if (o.holidays !== false && H.HOLIDAYS[iso]) return '祝日（' + H.HOLIDAYS[iso] + '）';
      var md = iso.slice(5);
      if (o.newYear && (md >= '12-29' || md <= '01-03')) return '年末年始';
      if (extra[iso]) return '自社の休み';
      var w = weekday(iso);
      if (offWd.indexOf(w) >= 0) return WD_JA[w] + '曜';
      return null;
    }
    return {
      reason: reason,
      isWork: function (iso) { return reason(iso) === null; },
      hasWorkday: offWd.length < 7
    };
  }

  /* iso から過去へたどって最初の営業日（iso 自身が営業日なら iso） */
  function prevWork(iso, cal) {
    var n = toNum(iso);
    for (var i = 0; i < SEARCH_LIMIT; i++, n--) if (cal.isWork(fromNum(n))) return fromNum(n);
    return null;
  }
  function nextWork(iso, cal) {
    var n = toNum(iso);
    for (var i = 0; i < SEARCH_LIMIT; i++, n++) if (cal.isWork(fromNum(n))) return fromNum(n);
    return null;
  }
  /* from から to まで（両端を含む）の営業日の数 */
  function countWork(from, to, cal) {
    var c = 0;
    for (var n = toNum(from), e = toNum(to); n <= e; n++) if (cal.isWork(fromNum(n))) c++;
    return c;
  }

  /* 入力の工程を整える。名前は40文字まで、日数は1〜250の整数。空の名前は「工程N」 */
  function normalizeSteps(steps) {
    if (!Array.isArray(steps)) return [];
    return steps.slice(0, MAX_STEPS).map(function (s, i) {
      var name = (s && typeof s.name === 'string' ? s.name : '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 40);
      var days = Math.round(Number(s && s.days));
      if (!isFinite(days) || days < 1) days = 1;
      if (days > MAX_STEP_DAYS) days = MAX_STEP_DAYS;
      return { name: name || ('工程' + (i + 1)), days: days };
    });
  }

  /* 逆算の本体。
     input: { deadline, steps:[{name, days}], finishBefore }。finishBefore が true なら締め切り日の前の営業日までに終える */
  function schedule(input, cal) {
    var deadline = parseDate(input && input.deadline);
    if (!deadline) return { ok: false, error: '締め切り日を入れてください' };
    if (!cal.hasWorkday) return { ok: false, error: '休む曜日がすべて選ばれているので、営業日がありません' };
    var steps = normalizeSteps(input.steps);
    if (!steps.length) return { ok: false, error: '工程を1つ以上入れてください' };

    var notes = [];
    var target = input.finishBefore ? addDays(deadline, -1) : deadline;
    var end = prevWork(target, cal);
    if (!end) return { ok: false, error: '締め切り日より前に営業日が見つかりません。休みの設定を見直してください' };
    if (!input.finishBefore && end !== deadline) {
      notes.push('締め切り日（' + fmt(deadline) + '）は' + cal.reason(deadline) + 'なので、その前の営業日（' + fmt(end) + '）に終える計算にしました。');
    }

    var rows = new Array(steps.length);
    var cursor = end;
    for (var i = steps.length - 1; i >= 0; i--) {
      var stepEnd = cursor, start = stepEnd;
      for (var k = 1; k < steps[i].days; k++) {
        start = prevWork(addDays(start, -1), cal);
        if (!start) return { ok: false, error: '営業日が見つかりません。休みの設定を見直してください' };
      }
      rows[i] = { name: steps[i].name, days: steps[i].days, start: start, end: stepEnd };
      if (i > 0) {
        cursor = prevWork(addDays(start, -1), cal);
        if (!cursor) return { ok: false, error: '営業日が見つかりません。休みの設定を見直してください' };
      }
    }
    var first = rows[0].start;
    var total = steps.reduce(function (a, s) { return a + s.days; }, 0);
    return {
      ok: true, deadline: deadline, start: first, end: end, rows: rows, notes: notes,
      totalDays: total, calendarDays: toNum(deadline) - toNum(first) + 1
    };
  }

  /* 今日から見て間に合うか。今日が着手日より後なら、今日から終える日までの営業日と、足りない日数を返す */
  function feasibility(result, today, cal) {
    var t = parseDate(today);
    if (!result || !result.ok || !t) return null;
    var startFrom = nextWork(t, cal);
    var available = startFrom && startFrom <= result.end ? countWork(startFrom, result.end, cal) : 0;
    var slack = available - result.totalDays;
    return { today: t, firstWorkday: startFrom, available: available, slack: slack, late: slack < 0, daysToStart: toNum(result.start) - toNum(t) };
  }

  /* 祝日のデータがない年に、計算の範囲がかかっているか */
  function yearsWithoutHolidayData(from, to) {
    var out = [];
    for (var y = +from.slice(0, 4); y <= +to.slice(0, 4); y++) {
      if (y < H.HOLIDAY_YEARS.from || y > H.HOLIDAY_YEARS.to) out.push(y);
    }
    return out;
  }

  function fmt(iso) {
    return +iso.slice(5, 7) + '/' + +iso.slice(8, 10) + '（' + WD_JA[weekday(iso)] + '）';
  }
  function fmtLong(iso) {
    return iso.slice(0, 4) + '年' + +iso.slice(5, 7) + '月' + +iso.slice(8, 10) + '日（' + WD_JA[weekday(iso)] + '）';
  }

  /* CSV（Excel で開く前提。文字化けしないよう、書き出すときに先頭へ BOM を付けるのは画面側） */
  function csvCell(v) {
    var s = String(v);
    // 数式として読まれないよう、= + - @ で始まる値の前に ' を付ける（CSV インジェクション対策）
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function toCSV(result) {
    var lines = [['番号', '工程', '開始日', '終了日', '営業日数'].join(',')];
    result.rows.forEach(function (r, i) {
      lines.push([i + 1, csvCell(r.name), r.start, r.end, r.days].join(','));
    });
    lines.push(['', '締め切り', result.deadline, result.deadline, ''].join(','));
    return lines.join('\r\n') + '\r\n';
  }

  /* 予定ファイル（iCalendar, RFC 5545）。各工程を終日の予定にする（DTEND は終了日の翌日） */
  function icsText(s) {
    return String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  }
  // 1行は75オクテットまで。UTF-8 の文字の途中で切らないよう、文字単位で数える
  function fold(line) {
    var out = [], cur = '', bytes = 0;
    for (var i = 0; i < line.length; i++) {
      var ch = line[i];
      var code = line.charCodeAt(i);
      if (code >= 0xD800 && code <= 0xDBFF && i + 1 < line.length) { ch += line[++i]; }
      var b = ch.length === 2 ? 4 : code < 0x80 ? 1 : code < 0x800 ? 2 : 3;
      var limit = out.length ? 74 : 75;
      if (bytes + b > limit) { out.push(cur); cur = ''; bytes = 0; }
      cur += ch; bytes += b;
    }
    out.push(cur);
    return out.join('\r\n ');
  }
  function icsDate(iso) { return iso.replace(/-/g, ''); }
  function toICS(result, opt) {
    var o = opt || {};
    var stamp = o.stamp || '19700101T000000Z';
    var uid = o.uid || 'gyakusan';
    var L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//gyakusan-koteihyo//JA', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
    function ev(i, summary, start, endIncl, desc) {
      L.push('BEGIN:VEVENT', 'UID:' + uid + '-' + i + '@gyakusan-koteihyo', 'DTSTAMP:' + stamp,
        'DTSTART;VALUE=DATE:' + icsDate(start), 'DTEND;VALUE=DATE:' + icsDate(addDays(endIncl, 1)),
        'SUMMARY:' + icsText(summary));
      if (desc) L.push('DESCRIPTION:' + icsText(desc));
      L.push('TRANSP:TRANSPARENT', 'END:VEVENT');
    }
    result.rows.forEach(function (r, i) {
      ev(i + 1, r.name, r.start, r.end, '営業日 ' + r.days + ' 日（' + fmt(r.start) + '〜' + fmt(r.end) + '）。ギャクサン工程表で逆算した目安です。');
    });
    ev(0, '締め切り', result.deadline, result.deadline, '');
    L.push('END:VCALENDAR');
    return L.map(fold).join('\r\n') + '\r\n';
  }

  /* メールやチャットに貼る用の文字 */
  function toText(result) {
    var lines = ['締め切り：' + fmtLong(result.deadline)];
    result.rows.forEach(function (r) {
      lines.push(fmt(r.start) + '〜' + fmt(r.end) + '　' + r.name + '（' + r.days + '営業日）');
    });
    return lines.join('\n');
  }

  var api = {
    WD_JA: WD_JA, MAX_STEPS: MAX_STEPS, MAX_STEP_DAYS: MAX_STEP_DAYS,
    toNum: toNum, fromNum: fromNum, addDays: addDays, weekday: weekday,
    parseDate: parseDate, parseOffDays: parseOffDays, makeCalendar: makeCalendar,
    prevWork: prevWork, nextWork: nextWork, countWork: countWork,
    normalizeSteps: normalizeSteps, schedule: schedule, feasibility: feasibility,
    yearsWithoutHolidayData: yearsWithoutHolidayData, fmt: fmt, fmtLong: fmtLong,
    toCSV: toCSV, toICS: toICS, toText: toText, fold: fold
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Gyakusan = api;
})(typeof window !== 'undefined' ? window : this);
