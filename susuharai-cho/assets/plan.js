// 段取りの組み立て（画面に依存しない部分）。ブラウザでは window.SH_PLAN、Node では require で使う。
(function (root) {
  'use strict';
  var pad = function (n) { return (n < 10 ? '0' : '') + n; };
  // 日付は端末の暦日で扱う。時刻のずれを避けるため正午で作る
  var mk = function (y, m, d) { return new Date(y, m, d, 12, 0, 0, 0); };
  var ymd = function (d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  var parseYmd = function (s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
    var y = +s.slice(0, 4), m = +s.slice(5, 7) - 1, d = +s.slice(8, 10);
    var x = mk(y, m, d);
    return (x.getFullYear() === y && x.getMonth() === m && x.getDate() === d) ? x : null;
  };
  var addDays = function (d, n) { var x = mk(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() + n); return x; };
  var dayOnly = function (d) { return mk(d.getFullYear(), d.getMonth(), d.getDate()); };
  var diffDays = function (a, b) { return Math.round((dayOnly(b) - dayOnly(a)) / 86400000); };

  // 対象の年末と、段取りの期間（既定の開始日・最終日）を今日から決める。
  // 最終日は12月31日（大晦日を空けるときは30日）。今日がその後なら翌年の年末を対象にする。
  // 既定の開始日は「今日」と「対象年の12月1日」の遅いほう。
  function targetWindow(today, keepNYE) {
    var t = dayOnly(today);
    var lastDay = keepNYE ? 30 : 31;
    var y = t.getFullYear();
    var end = mk(y, 11, lastDay);
    if (t > end) { y += 1; end = mk(y, 11, lastDay); }
    var dec1 = mk(y, 11, 1);
    var start = t > dec1 ? t : dec1;
    return {year: y, start: ymd(start), end: ymd(end), nye: ymd(mk(y, 11, 31)), nextYear: y > t.getFullYear(), today: ymd(t)};
  }

  // 保存された開始日を、今日〜最終日の範囲に収める（範囲外なら既定の開始日）
  function resolveStart(stored, today, win) {
    var s = parseYmd(stored);
    if (!s) return win.start;
    var v = ymd(s);
    if (v < ymd(dayOnly(today)) || v > win.end) return win.start;
    return v;
  }

  // 期間の日ごとの持ち時間を作る。土日（と、指定があれば12月29日以降）は休日の時間を使う
  function buildDays(startYmd, endYmd, opt) {
    var s = parseYmd(startYmd), e = parseYmd(endYmd), out = [];
    if (!s || !e) return out;
    var wd = Math.max(0, +opt.wd || 0), we = Math.max(0, +opt.we || 0);
    for (var d = s, i = 0; d <= e && i < 800; d = addDays(d, 1), i++) {
      var w = d.getDay();
      var off = w === 0 || w === 6 || (!!opt.yearEndOff && d.getMonth() === 11 && d.getDate() >= 29);
      out.push({date: ymd(d), dow: w, off: off, cap: off ? we : wd});
    }
    return out;
  }

  // 同じ日に入れてはいけない組み合わせ。
  // 塩素系と酸性タイプは同じ日にしない。系統がわからないものは、塩素系・酸性タイプ・ほかの「わからない」とも同じ日にしない。
  function conflict(a, b) {
    if ((a === 'cl' && b === 'ac') || (a === 'ac' && b === 'cl')) return true;
    if (a === 'unk' && (b === 'cl' || b === 'ac' || b === 'unk')) return true;
    if (b === 'unk' && (a === 'cl' || a === 'ac')) return true;
    return false;
  }

  // tasks: [{id, n, m, c, o}]、days: buildDays の結果。
  // 順番（o の小さい順）を崩さないよう、前の場所より前の日には入れない。
  // そのうえで、持ち時間が足り、洗剤の系統がぶつからない最初の日に入れる。
  function schedule(tasks, days) {
    var list = tasks.slice().sort(function (a, b) { return (a.o - b.o) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0); });
    var out = days.map(function (d) { return {date: d.date, dow: d.dow, off: d.off, cap: d.cap, used: 0, items: []}; });
    var left = [], moved = [], cur = 0;
    for (var k = 0; k < list.length; k++) {
      var t = list[k], placed = -1, clash = -1;
      for (var i = cur; i < out.length; i++) {
        var day = out[i];
        if (day.cap - day.used < t.m) continue;
        var hit = null;
        for (var j = 0; j < day.items.length; j++) if (conflict(day.items[j].c, t.c)) { hit = day.items[j]; break; }
        if (hit) { if (clash < 0) clash = i; continue; }
        placed = i; break;
      }
      if (placed < 0) { left.push(t); continue; }
      out[placed].items.push(t); out[placed].used += t.m; cur = placed;
      if (clash >= 0 && clash < placed) {
        var other = out[clash].items.filter(function (x) { return conflict(x.c, t.c); })[0];
        moved.push({id: t.id, n: t.n, c: t.c, from: out[clash].date, to: out[placed].date, withId: other.id, withN: other.n, withC: other.c});
      }
    }
    return {days: out, left: left, moved: moved};
  }

  var api = {ymd: ymd, parseYmd: parseYmd, addDays: addDays, diffDays: diffDays, targetWindow: targetWindow, resolveStart: resolveStart, buildDays: buildDays, conflict: conflict, schedule: schedule};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SH_PLAN = api;
})(this);
