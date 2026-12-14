/* ジョブ時刻表：cron 式の読み取り・次回実行の計算・時差の変換・書き出し
   ブラウザでは window.JobCron、Node では module.exports で使う。外部ライブラリなし。 */
(function (root) {
  'use strict';

  var JST = 9; // 日本標準時 = UTC+9
  var WD_JA = ['日', '月', '火', '水', '木', '金', '土'];
  var WD_EN = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  var MON_EN = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

  /* 書式（方言）
     std: crontab・GitHub Actions・Kubernetes などの5欄（曜日 0〜6、7も日曜）
     cf : Cloudflare Workers の Cron Triggers（5欄、曜日 1=日曜〜7=土曜、L W # が使える）
     eb : EventBridge Scheduler の cron()（6欄、曜日 1=日曜〜7=土曜、? L W # が使える） */
  var DIALECTS = {
    std: { label: '標準の5欄（crontab・GitHub Actions・Kubernetes）', n: 5, dowLo: 0, dowHi: 7, sunOne: false, special: false, q: 'star' },
    cf: { label: 'Cloudflare Cron Triggers（曜日 1=日曜）', n: 5, dowLo: 1, dowHi: 7, sunOne: true, special: true, q: 'no' },
    eb: { label: 'EventBridge Scheduler の cron()（6欄）', n: 6, dowLo: 1, dowHi: 7, sunOne: true, special: true, q: 'eb' }
  };

  var MACROS = {
    '@yearly': '0 0 1 1 *', '@annually': '0 0 1 1 *', '@monthly': '0 0 1 * *',
    '@weekly': '0 0 * * 0', '@daily': '0 0 * * *', '@midnight': '0 0 * * *', '@hourly': '0 * * * *'
  };

  function rng(a, b, s) { var r = []; for (var i = a; i <= b; i += (s || 1)) r.push(i); return r; }
  function sorted(set) { return Array.from(set).sort(function (a, b) { return a - b; }); }
  function dim(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); } // m: 1-12
  function dowOf(y, m, d) { return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function CronError(msg) { this.message = msg; }

  /* ---------- 1欄の読み取り ---------- */
  var KIND = {
    min: { lo: 0, hi: 59, ja: '分' }, hour: { lo: 0, hi: 23, ja: '時' }, dom: { lo: 1, hi: 31, ja: '日' },
    mon: { lo: 1, hi: 12, ja: '月' }, dow: { lo: 0, hi: 6, ja: '曜日' }, year: { lo: 1970, hi: 2199, ja: '年' }
  };

  function num(tok, kind, D) {
    var t = tok.toUpperCase(), v;
    if (/^\d+$/.test(t)) v = parseInt(t, 10);
    else if (kind === 'mon' && MON_EN.indexOf(t) >= 0) v = MON_EN.indexOf(t) + 1;
    else if (kind === 'dow' && WD_EN.indexOf(t) >= 0) v = WD_EN.indexOf(t) + (D.sunOne ? 1 : 0);
    else throw new CronError(KIND[kind].ja + 'の欄の「' + tok + '」を読めません');
    var lo = kind === 'dow' ? D.dowLo : KIND[kind].lo, hi = kind === 'dow' ? D.dowHi : KIND[kind].hi;
    if (v < lo || v > hi) {
      var hint = kind === 'dow' ? (D.sunOne ? '（この書式の曜日は 1=日曜〜7=土曜）' : '（0=日曜〜6=土曜、7も日曜）') : '';
      throw new CronError(KIND[kind].ja + 'の欄の ' + v + ' は範囲外です。' + lo + '〜' + hi + ' で書きます' + hint);
    }
    return v;
  }
  function normDow(v, D) { return D.sunOne ? v - 1 : (v === 7 ? 0 : v); }

  function parseField(raw, kind, D, notes) {
    var f = { raw: raw, star: false, vals: new Set(), L: false, LW: false, W: new Set(), last: new Set(), nth: [] };
    if (raw === '') throw new CronError(KIND[kind].ja + 'の欄が空です');
    if (raw === '?') {
      if (kind !== 'dom' && kind !== 'dow') throw new CronError('? は日と曜日の欄にだけ使えます');
      if (D.q === 'no') throw new CronError('この書式では ? を使えません');
      if (D.q === 'star') notes.push('? は * と同じ意味として読みました（? を受け付けない cron もあります）');
      f.star = true; f.q = true;
    }
    if (raw === '*') f.star = true;
    if (f.star) {
      var lo0 = kind === 'dow' ? 0 : KIND[kind].lo, hi0 = kind === 'dow' ? 6 : KIND[kind].hi;
      rng(lo0, hi0).forEach(function (v) { f.vals.add(v); });
      return f;
    }
    var parts = raw.split(',');
    if (parts.some(function (p) { return p.indexOf('#') >= 0; }) && parts.length > 1 && D === DIALECTS.eb)
      throw new CronError('# を使うときは、曜日の欄に1つの式しか書けません');
    parts.forEach(function (p) {
      var P = p.toUpperCase();
      if (P === '') throw new CronError(KIND[kind].ja + 'の欄に空の項目があります（, の前後）');
      if (/[LW#]/.test(P.replace(/JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC|SUN|MON|TUE|WED|THU|FRI|SAT/g, ''))) {
        if (!D.special) throw new CronError('「' + p + '」の L・W・# は、この書式では使えません（Cloudflare や EventBridge の書式で使えます）');
        if (kind === 'dom') {
          if (P === 'L') { f.L = true; return; }
          if (P === 'LW') { f.LW = true; return; }
          var mw = /^(\d+)W$/.exec(P);
          if (mw) { f.W.add(num(mw[1], 'dom', D)); return; }
        } else if (kind === 'dow') {
          if (P === 'L') { f.vals.add(6); return; } // 曜日欄の L だけ＝週の最後の日（土曜）
          var ml = /^(\w+?)L$/.exec(P);
          if (ml) { f.last.add(normDow(num(ml[1], 'dow', D), D)); return; }
          var mh = /^(\w+)#(\d+)$/.exec(P);
          if (mh) {
            var k = parseInt(mh[2], 10);
            if (k < 1 || k > 5) throw new CronError('# のあとは 1〜5（第何週か）で書きます');
            f.nth.push([normDow(num(mh[1], 'dow', D), D), k]); return;
          }
        }
        throw new CronError(KIND[kind].ja + 'の欄の「' + p + '」は使えない書き方です');
      }
      var sp = p.split('/');
      if (sp.length > 2) throw new CronError('「' + p + '」の / が多すぎます');
      var step = 1;
      if (sp.length === 2) {
        if (!/^\d+$/.test(sp[1]) || parseInt(sp[1], 10) < 1) throw new CronError('「' + p + '」の / のあとは1以上の数で書きます');
        step = parseInt(sp[1], 10);
      }
      var r = sp[0], lo, hi;
      var klo = kind === 'dow' ? D.dowLo : KIND[kind].lo, khi = kind === 'dow' ? (D.sunOne ? 7 : 6) : KIND[kind].hi;
      if (r === '*') { lo = klo; hi = khi; }
      else if (r.indexOf('-') >= 0) {
        var ab = r.split('-');
        if (ab.length !== 2) throw new CronError('「' + p + '」の範囲を読めません');
        lo = num(ab[0], kind, D); hi = num(ab[1], kind, D);
        if (lo > hi) throw new CronError('「' + p + '」は大きい値から小さい値への範囲です。小さい値から書いてください');
      } else {
        lo = num(r, kind, D); hi = lo;
        if (sp.length === 2) { hi = khi; notes.push('「' + p + '」は ' + lo + ' から最後まで ' + step + ' おきと読みました（この書き方を受け付けない cron もあります）'); }
      }
      for (var v = lo; v <= hi; v += step) f.vals.add(kind === 'dow' ? normDow(v, D) : v);
    });
    return f;
  }

  /* ---------- 式全体の読み取り ---------- */
  function clean(expr) {
    var s = String(expr == null ? '' : expr).replace(/[　\t]/g, ' ').trim();
    s = s.replace(/^-\s*/, '').replace(/^(cron|schedule)\s*:\s*/i, '').trim();
    s = s.replace(/^(["'])(.*)\1$/, '$2').trim();
    return s;
  }
  function detect(expr) {
    var s = clean(expr);
    if (/^cron\s*\(/i.test(s)) return 'eb';
    return 'std';
  }

  function parse(expr, dialect) {
    var D = DIALECTS[dialect] || DIALECTS.std, notes = [];
    var s = clean(expr);
    if (!s) return { ok: false, error: '式が空です' };
    try {
      if (/^(rate|at)\s*\(/i.test(s)) throw new CronError('rate() や at() は cron 式ではありません。cron(…) の形で入れてください');
      var m = /^cron\s*\((.*)\)\s*$/i.exec(s);
      if (m) { if (dialect !== 'eb') throw new CronError('cron(…) の形は EventBridge の書式です。書式で EventBridge を選んでください'); s = m[1].trim(); }
      if (s.charAt(0) === '@') {
        var mk = s.split(/\s+/)[0].toLowerCase();
        if (mk === '@reboot') throw new CronError('@reboot は起動したときに1回動かす指定で、時刻の指定ではありません');
        if (!MACROS[mk] || dialect !== 'std') throw new CronError('「' + mk + '」は、この書式では読めません');
        notes.push(mk + ' は「' + MACROS[mk] + '」と同じ意味です');
        s = MACROS[mk] + s.slice(mk.length);
      }
      var parts = s.split(/\s+/), extra = '';
      if (parts.length < D.n) throw new CronError('欄の数が足りません。' + D.n + 'つの欄を空白で区切って書きます（いまは ' + parts.length + ' つ）');
      if (parts.length > D.n) {
        if (dialect === 'eb') throw new CronError('EventBridge の cron は6つの欄で書きます（いまは ' + parts.length + ' つ）');
        if (parts.length === 6 && /^(\*|\d{4}(-\d{4})?)$/.test(parts[5])) notes.push('6つ目の欄「' + parts[5] + '」は年の欄に見えます。EventBridge の式なら、書式で EventBridge を選び cron(…) で囲んでください');
        extra = parts.slice(D.n).join(' ');
        notes.push('6つ目以降（' + extra + '）は実行するコマンドとして読み飛ばしました');
        parts = parts.slice(0, D.n);
      }
      var p = {
        dialect: dialect, fields: parts.slice(), notes: notes, command: extra,
        min: parseField(parts[0], 'min', D, notes), hour: parseField(parts[1], 'hour', D, notes),
        dom: parseField(parts[2], 'dom', D, notes), mon: parseField(parts[3], 'mon', D, notes),
        dow: parseField(parts[4], 'dow', D, notes), year: null
      };
      if (dialect === 'eb') {
        p.year = parseField(parts[5], 'year', D, notes);
        var dq = parts[2] === '?', wq = parts[4] === '?';
        if (dq && wq) throw new CronError('日と曜日の両方を ? にはできません。どちらか一方だけ ? にします');
        if (!dq && !wq) throw new CronError('EventBridge では、日と曜日のどちらか一方を ? にします（例: cron(0 9 ? * MON-FRI *)）');
      }
      return { ok: true, spec: p };
    } catch (e) {
      if (e instanceof CronError) return { ok: false, error: e.message };
      throw e;
    }
  }

  /* ---------- 日付の判定 ---------- */
  function nearestWeekday(y, m, n) {
    var last = dim(y, m);
    if (n > last) return -1;
    var w = dowOf(y, m, n);
    if (w === 6) return n === 1 ? 3 : n - 1;
    if (w === 0) return n === last ? n - 2 : n + 1;
    return n;
  }
  function lastWeekday(y, m) { var d = dim(y, m); while (dowOf(y, m, d) === 0 || dowOf(y, m, d) === 6) d--; return d; }
  function domMatch(f, y, m, d) {
    if (f.star) return true;
    if (f.vals.has(d)) return true;
    if (f.L && d === dim(y, m)) return true;
    if (f.LW && d === lastWeekday(y, m)) return true;
    var hit = false;
    f.W.forEach(function (n) { if (nearestWeekday(y, m, n) === d) hit = true; });
    return hit;
  }
  function dowMatch(f, y, m, d, w) {
    if (f.star) return true;
    if (f.vals.has(w)) return true;
    if (f.last.has(w) && d + 7 > dim(y, m)) return true;
    return f.nth.some(function (x) { return x[0] === w && Math.ceil(d / 7) === x[1]; });
  }
  function dayMatches(p, y, m, d) {
    if (!p.mon.vals.has(m)) return false;
    if (p.year && !p.year.vals.has(y)) return false;
    var w = dowOf(y, m, d), a = domMatch(p.dom, y, m, d), b = dowMatch(p.dow, y, m, d, w);
    if (p.dom.star || p.dow.star) return a && b;
    return a || b; // 日と曜日の両方を絞ると「どちらか」に当たる日（OR）
  }

  /* 次に動く日時（UTC のミリ秒）を count 回分。offsetHours は式を読むタイムゾーン（UTC=0, 日本時間=9）。 */
  function nextRuns(p, offsetHours, fromMs, count, maxDays) {
    var out = [], off = offsetHours * 3600e3;
    var wall = Math.floor((fromMs + off) / 60e3) * 60e3; // 式の時計での「今」の分
    var d0 = new Date(wall), y = d0.getUTCFullYear(), m = d0.getUTCMonth() + 1, d = d0.getUTCDate();
    var hours = sorted(p.hour.vals), mins = sorted(p.min.vals), guard = 0, limit = maxDays || 366 * 9;
    while (out.length < count && guard++ < limit) {
      if (p.year && !p.year.vals.has(y)) {
        var ny = sorted(p.year.vals).filter(function (v) { return v > y; })[0];
        if (ny === undefined) break;
        y = ny; m = 1; d = 1; continue;
      }
      if (!p.mon.vals.has(m)) { m++; d = 1; if (m > 12) { m = 1; y++; } continue; }
      if (dayMatches(p, y, m, d)) {
        var base = Date.UTC(y, m - 1, d);
        for (var i = 0; i < hours.length && out.length < count; i++) {
          for (var j = 0; j < mins.length && out.length < count; j++) {
            var t = base + hours[i] * 3600e3 + mins[j] * 60e3;
            if (t > wall) out.push(t - off);
          }
        }
      }
      d++;
      if (d > dim(y, m)) { d = 1; m++; if (m > 12) { m = 1; y++; } }
    }
    return out;
  }

  /* ---------- 組み立て用の式（ツールの入力から） ---------- */
  function field(vals, kind) {
    var f = { raw: '', star: false, vals: new Set(vals), L: false, LW: false, W: new Set(), last: new Set(), nth: [] };
    var lo = kind === 'dow' ? 0 : KIND[kind].lo, hi = kind === 'dow' ? 6 : KIND[kind].hi;
    if (f.vals.size === hi - lo + 1) f.star = true;
    return f;
  }
  function starField(kind) { var lo = kind === 'dow' ? 0 : KIND[kind].lo, hi = kind === 'dow' ? 6 : KIND[kind].hi; return field(rng(lo, hi), kind); }
  /* o: {min:[], hour:[], dom:null|[], dow:null|[], mon:null|[], domL:bool} */
  function mkSpec(o) {
    var s = {
      dialect: 'std', fields: [], notes: [],
      min: field(o.min, 'min'), hour: field(o.hour, 'hour'),
      dom: o.dom ? field(o.dom, 'dom') : starField('dom'),
      mon: o.mon ? field(o.mon, 'mon') : starField('mon'),
      dow: o.dow ? field(o.dow, 'dow') : starField('dow'), year: null
    };
    if (o.dom) s.dom.star = false;
    if (o.dow) s.dow.star = (s.dow.vals.size === 7);
    if (o.domL) { s.dom = field([], 'dom'); s.dom.L = true; s.dom.star = false; }
    return s;
  }
  function hasSpecial(p) {
    return p.dom.L || p.dom.LW || p.dom.W.size > 0 || p.dow.last.size > 0 || p.dow.nth.length > 0;
  }
  function allMonths(p) { return p.mon.vals.size === 12; }

  /* ---------- 時差の変換 ----------
     p を delta 時間ずらした式（1行以上）にする。delta は -9（日本時間→UTC）か +9（UTC→日本時間）。
     戻り値 {exact, lines:[spec], dropped:[文], reason} */
  function addDays(y, m, d, s) { var t = new Date(Date.UTC(y, m - 1, d + s)); return [t.getUTCMonth() + 1, t.getUTCDate()]; }

  function domTable(domVals, monVals, s, allowL) {
    var sets = {}, srcOf = {};
    [2023, 2024].forEach(function (Y) {
      var T = new Set();
      monVals.forEach(function (m) {
        domVals.forEach(function (d) {
          if (d > dim(Y, m)) return;
          var key;
          if (allowL && s === -1 && d === 1) { var pm = m === 1 ? 12 : m - 1; key = pm + '-L'; }
          else { var t = addDays(Y, m, d, s); key = t[0] + '-' + t[1]; }
          T.add(key);
          (srcOf[key + '@' + Y] = srcOf[key + '@' + Y] || []).push(m + '月' + d + '日');
        });
      });
      sets[Y] = T;
    });
    var common = new Set(), dropped = [];
    sets[2023].forEach(function (k) { if (sets[2024].has(k)) common.add(k); });
    var dropY = {};
    [2023, 2024].forEach(function (Y) {
      sets[Y].forEach(function (k) {
        if (!common.has(k)) (srcOf[k + '@' + Y] || []).forEach(function (src) { (dropY[src] = dropY[src] || []).push(Y); });
      });
    });
    Object.keys(dropY).forEach(function (src) {
      var ys = dropY[src];
      dropped.push(ys.length > 1 ? src : src + '（' + (ys[0] === 2024 ? 'うるう年' : 'うるう年でない年') + '）');
    });
    // 目標の日ごとに月をまとめ、月の組が同じ日をまとめて1行にする
    var byDay = {};
    common.forEach(function (k) { var a = k.split('-'); (byDay[a[1]] = byDay[a[1]] || new Set()).add(+a[0]); });
    var groups = {};
    Object.keys(byDay).forEach(function (dk) {
      var mk = sorted(byDay[dk]).join(',') + (dk === 'L' ? '|L' : '');
      (groups[mk] = groups[mk] || { mons: sorted(byDay[dk]), days: [], L: dk === 'L' }).days.push(dk === 'L' ? 'L' : +dk);
    });
    return { groups: Object.keys(groups).map(function (k) { return groups[k]; }), dropped: dropped };
  }

  function shift(p, delta, opt) {
    opt = opt || {};
    var g0 = [], gS = [], s = 0;
    sorted(p.hour.vals).forEach(function (h) {
      var nh = h + delta;
      if (nh < 0) { gS.push(nh + 24); s = -1; } else if (nh > 23) { gS.push(nh - 24); s = 1; } else g0.push(nh);
    });
    var mins = sorted(p.min.vals), lines = [], dropped = [], reason = '';
    function line(hours, base) {
      var q = mkSpec({ min: mins, hour: hours });
      q.dom = base.dom; q.dow = base.dow; q.mon = base.mon; q.year = base.year;
      return q;
    }
    if (g0.length) lines.push(line(g0, p));
    if (!gS.length) return { exact: true, lines: lines, dropped: [], dayShift: 0 };
    var unsupported = hasSpecial(p) || (p.year && p.year.vals.size !== (KIND.year.hi - KIND.year.lo + 1));
    if (unsupported) return { exact: false, lines: [], dropped: [], unsupported: true, dayShift: s, reason: 'L・W・#・年の指定がある式は、日付をまたぐ変換に対応していません。下の「次に動く日時」で確かめてください' };
    var domStar = p.dom.star, dowStar = p.dow.star;
    if (domStar && dowStar && allMonths(p)) {
      // 毎日：日付の部分は変わらないので1行にまとめられる
      if (lines.length) { lines[0] = line(g0.concat(gS).sort(function (a, b) { return a - b; }), p); }
      else lines.push(line(gS, p));
      return { exact: true, lines: lines, dropped: [], dayShift: s };
    }
    if (domStar && !dowStar) {
      var q = line(gS, p);
      q.dow = field(sorted(p.dow.vals).map(function (w) { return (w + s + 7) % 7; }), 'dow');
      lines.push(q);
      if (!allMonths(p)) { reason = '月を絞った式では、月の変わり目の日の分がずれます（目安の行です）'; return { exact: false, lines: lines, dropped: ['月の最初または最後の日'], reason: reason, dayShift: s }; }
      return { exact: true, lines: lines, dropped: [], dayShift: s };
    }
    if (!domStar && !dowStar) {
      var tb0 = domTable(sorted(p.dom.vals), sorted(p.mon.vals), s, false);
      var q2 = line(gS, p);
      q2.dow = field(sorted(p.dow.vals).map(function (w) { return (w + s + 7) % 7; }), 'dow'); q2.dow.star = false;
      var simple = allMonths(p) && tb0.dropped.length === 0 && tb0.groups.length === 1 && tb0.groups[0].mons.length === 12;
      if (simple) { q2.dom = field(tb0.groups[0].days, 'dom'); q2.dom.star = false; lines.push(q2); return { exact: true, lines: lines, dropped: [], dayShift: s }; }
      q2.dom = field(sorted(p.dom.vals).map(function (d) { return Math.min(31, Math.max(1, d + s)); }), 'dom'); q2.dom.star = false;
      lines.push(q2);
      return { exact: false, lines: lines, dropped: ['月の変わり目の日'], reason: '日と曜日の両方を絞った式は、月の変わり目で正確に変換できません（目安の行です）', dayShift: s };
    }
    // 日（と月）を絞った式、または月だけ絞った毎日の式
    var domVals = domStar ? rng(1, 31) : sorted(p.dom.vals);
    var tb = domTable(domVals, sorted(p.mon.vals), s, !!opt.allowL);
    tb.groups.forEach(function (gr) {
      var q3 = line(gS, p);
      q3.mon = field(gr.mons, 'mon');
      if (gr.L) { q3.dom = field([], 'dom'); q3.dom.L = true; q3.dom.star = false; }
      else { q3.dom = field(gr.days, 'dom'); q3.dom.star = q3.dom.vals.size === 31; }
      q3.dow = starField('dow');
      lines.push(q3);
    });
    if (tb.dropped.length) reason = '次の日の分は、年によって変換先の日付が変わる（2月が28日か29日かで変わる）ため、この式には入っていません：' + tb.dropped.join('、');
    return { exact: tb.dropped.length === 0, lines: lines, dropped: tb.dropped, reason: reason, dayShift: s };
  }

  /* ---------- 書き出し ---------- */
  function runs(vals) {
    var r = [], a = null, b = null;
    vals.forEach(function (v) { if (a === null) { a = b = v; } else if (v === b + 1) b = v; else { r.push([a, b]); a = b = v; } });
    if (a !== null) r.push([a, b]);
    return r;
  }
  function progression(v) {
    if (v.length < 3) return 0;
    var k = v[1] - v[0];
    if (k < 2) return 0;
    for (var i = 2; i < v.length; i++) if (v[i] - v[i - 1] !== k) return 0;
    return k;
  }
  /* style: 'std'（5欄）か 'eb'。names: 曜日を英3文字で書く */
  function fmtSet(set, lo, hi, style, names) {
    var v = sorted(set);
    if (v.length === hi - lo + 1) return '*';
    var nm = function (x) { return names ? names[x] : String(x); };
    var k = progression(v);
    if (k && !names) {
      var toEnd = v[v.length - 1] + k > hi;
      if (style === 'eb') { if (toEnd) return v[0] + '/' + k; }
      else {
        if (v[0] === lo && toEnd) return '*/' + k;
        return v[0] + '-' + v[v.length - 1] + '/' + k;
      }
    }
    return runs(v).map(function (r) {
      if (r[0] === r[1]) return nm(r[0]);
      if (r[1] === r[0] + 1) return nm(r[0]) + ',' + nm(r[1]);
      return nm(r[0]) + '-' + nm(r[1]);
    }).join(',');
  }
  function fmtDom(f, style) {
    if (f.star) return '*';
    var a = [];
    if (f.vals.size) a.push(fmtSet(f.vals, 1, 31, style));
    if (f.L) a.push('L');
    if (f.LW) a.push('LW');
    sorted(f.W).forEach(function (n) { a.push(n + 'W'); });
    return a.join(',');
  }
  /* 曜日：names があれば英3文字、なければ数字（sunOne なら 1=日曜） */
  function fmtDow(f, style, names, sunOne) {
    if (f.star) return '*';
    var a = [];
    if (f.vals.size) {
      if (names) a.push(fmtSet(f.vals, 0, 6, style, WD_EN));
      else if (sunOne) a.push(fmtSet(new Set(sorted(f.vals).map(function (w) { return w + 1; })), 1, 7, style));
      else a.push(fmtSet(f.vals, 0, 6, style));
    }
    // L と # は公式の例にならって数字で書く（1=日曜）
    var nm = function (w) { return String(sunOne ? w + 1 : w); };
    sorted(f.last).forEach(function (w) { a.push(nm(w) + 'L'); });
    f.nth.forEach(function (x) { a.push(nm(x[0]) + '#' + x[1]); });
    return a.join(',');
  }
  function toStd(p) {
    if (hasSpecial(p)) throw new Error('L・W・# は標準の5欄では書けません');
    return [fmtSet(p.min.vals, 0, 59, 'std'), fmtSet(p.hour.vals, 0, 23, 'std'), fmtDom(p.dom, 'std'),
      fmtSet(p.mon.vals, 1, 12, 'std'), fmtDow(p.dow, 'std', null, false)].join(' ');
  }
  function toCF(p) {
    return [fmtSet(p.min.vals, 0, 59, 'std'), fmtSet(p.hour.vals, 0, 23, 'std'), fmtDom(p.dom, 'std'),
      fmtSet(p.mon.vals, 1, 12, 'std'), fmtDow(p.dow, 'std', WD_EN, true)].join(' ');
  }
  function toEB(p) {
    if (!p.dow.star && !p.dom.star) throw new Error('EventBridge では日と曜日を同時に絞れません');
    var dom, dow;
    if (!p.dow.star) { dom = '?'; dow = fmtDow(p.dow, 'eb', WD_EN, true); }
    else { dow = '?'; dom = fmtDom(p.dom, 'eb'); }
    var yr = p.year ? fmtSet(p.year.vals, KIND.year.lo, KIND.year.hi, 'eb') : '*';
    return 'cron(' + [fmtSet(p.min.vals, 0, 59, 'eb'), fmtSet(p.hour.vals, 0, 23, 'eb'), dom,
      fmtSet(p.mon.vals, 1, 12, 'eb'), dow, yr].join(' ') + ')';
  }

  /* ---------- 日本語の説明 ---------- */
  function listJa(v, unit) { return v.join('・') + unit; }
  function hoursText(set) {
    var v = sorted(set);
    if (v.length === 24) return '毎時';
    var k = progression(v);
    if (k && v.length >= 4) return v[0] + '時から' + k + '時間ごと（' + v[v.length - 1] + '時まで）';
    return runs(v).map(function (r) { return r[0] === r[1] ? r[0] + '時' : (r[1] === r[0] + 1 ? r[0] + '時・' + r[1] + '時' : r[0] + '〜' + r[1] + '時'); }).join('・');
  }
  function minutesText(set) {
    var v = sorted(set);
    if (v.length === 60) return '毎分';
    var k = progression(v);
    if (k && v[0] === 0 && v[v.length - 1] + k > 59 && 60 % k === 0) return k + '分ごと';
    if (k && v.length >= 4) return v[0] + '分から' + k + '分ごと';
    return listJa(v, '分');
  }
  function timeText(p) {
    var M = sorted(p.min.vals), H = sorted(p.hour.vals);
    if (M.length === 1 && H.length === 1) return H[0] + ':' + pad(M[0]);
    if (M.length === 1) return H.length === 24 ? '毎時' + M[0] + '分' : hoursText(p.hour.vals) + 'の' + M[0] + '分';
    if (H.length === 24) { var t = minutesText(p.min.vals); return /ごと|毎分/.test(t) ? t : '毎時 ' + t; }
    return hoursText(p.hour.vals) + 'のあいだ ' + minutesText(p.min.vals);
  }
  function dowList(set) {
    var v = sorted(set);
    if (v.join() === '1,2,3,4,5') return '平日（月〜金）';
    if (v.join() === '0,6') return '土日';
    return runs(v).map(function (r) { return r[0] === r[1] ? WD_JA[r[0]] : (r[1] - r[0] >= 2 ? WD_JA[r[0]] + '〜' + WD_JA[r[1]] : WD_JA[r[0]] + '・' + WD_JA[r[1]]); }).join('・') + '曜';
  }
  function daysText(p) {
    var d = p.dom, w = p.dow, dt = null, wt = null, wSpecial = false;
    if (!d.star) {
      var a = [];
      if (d.vals.size) a.push(listJa(sorted(d.vals), '日'));
      if (d.L) a.push('末日');
      if (d.LW) a.push('最終平日');
      sorted(d.W).forEach(function (n) { a.push(n + '日に最も近い平日'); });
      dt = a.join('・');
    }
    if (!w.star) {
      var b = [];
      if (w.vals.size) b.push(dowList(w.vals));
      sorted(w.last).forEach(function (x) { b.push('最終' + WD_JA[x] + '曜'); wSpecial = true; });
      w.nth.forEach(function (x) { b.push('第' + x[1] + WD_JA[x[0]] + '曜'); wSpecial = true; });
      wt = b.join('・');
    }
    var plainW = wt && !wSpecial && /平日|土日/.test(wt) && w.vals.size;
    if (!dt && !wt) return '毎日';
    if (dt && !wt) return '毎月' + dt;
    if (!dt && wt) return wSpecial ? '毎月' + wt : (plainW ? wt : '毎週' + wt);
    return '毎月' + dt + 'と、' + (wSpecial ? '毎月' : '毎週') + wt + '（どちらかに当たる日）';
  }
  function describe(p) {
    var pre = '';
    if (p.year && p.year.vals.size !== KIND.year.hi - KIND.year.lo + 1) {
      pre += runs(sorted(p.year.vals)).map(function (r) { return r[0] === r[1] ? r[0] : r[0] + '〜' + r[1]; }).join('・') + '年の';
    }
    if (!allMonths(p)) pre += runs(sorted(p.mon.vals)).map(function (r) { return r[0] === r[1] ? r[0] : (r[1] === r[0] + 1 ? r[0] + '・' + r[1] : r[0] + '〜' + r[1]); }).join('・') + '月の';
    var dt = daysText(p);
    if (!allMonths(p)) dt = dt.replace(/^毎月/, '').replace(/^毎日$/, '毎日');
    return pre + dt + ' ' + timeText(p);
  }

  /* 式を読んだときの注意 */
  function warnings(p) {
    var w = [], D = p.dialect;
    if (!p.dom.star && !p.dow.star && !p.dom.q && !p.dow.q)
      w.push('日と曜日の両方を指定すると、「両方に当たる日」ではなく「どちらかに当たる日」に動きます。');
    if (D !== 'eb' && ((/^\*\//.test(p.dom.raw) && !p.dow.star) || (/^\*\//.test(p.dow.raw) && !p.dom.star)))
      w.push('日か曜日の欄が「*/」で始まっています。もう一方も絞っているとき、「どちらか」と読むか「両方」と読むかが cron の実装によって分かれます。');
    if (!p.dom.star && sorted(p.dom.vals).some(function (d) { return d >= 29; }))
      w.push('29〜31日の指定は、その日がない月には動きません（例: 31日は2・4・6・9・11月に動かない）。');
    if ((D === 'cf' || D === 'eb') && /\d/.test(p.fields[4].replace(/#\d/g, '')))
      w.push('この書式の曜日の数字は 1=日曜〜7=土曜です。0=日曜の crontab と同じつもりで「1-5」と書くと、日〜木曜になります。MON-FRI のような英3文字で書くと取り違えません。');
    if (D === 'std' && /(^|[^0-9])7([^0-9]|$)/.test(p.fields[4])) w.push('曜日の 7 は日曜として読みました（0 と同じ）。');
    var mins = sorted(p.min.vals), gap = 60;
    for (var i = 1; i < mins.length; i++) gap = Math.min(gap, mins[i] - mins[i - 1]);
    if (mins.length > 1) gap = Math.min(gap, 60 - mins[mins.length - 1] + mins[0]);
    if (D === 'std' && mins.length > 1 && gap < 5 && p.hour.vals.size >= 1)
      w.push('GitHub Actions で使う式なら、最短の間隔は5分です。これより細かい指定は使えません。');
    return w;
  }

  /* ---------- 日時の表示 ---------- */
  function parts(ms, off) {
    var x = new Date(ms + off * 3600e3);
    return { y: x.getUTCFullYear(), m: x.getUTCMonth() + 1, d: x.getUTCDate(), w: x.getUTCDay(), h: x.getUTCHours(), mi: x.getUTCMinutes() };
  }
  function fmt(ms, off) {
    var p = parts(ms, off);
    return p.y + '/' + pad(p.m) + '/' + pad(p.d) + '（' + WD_JA[p.w] + '）' + pad(p.h) + ':' + pad(p.mi);
  }


  /* ---------- ツールの入力から書き出しまで ---------- */
  var FREQS = ['daily', 'weekday', 'weekly', 'monthly', 'everyMin', 'everyHour'];
  var MIN_STEPS = [1, 2, 3, 5, 10, 15, 20, 30];
  var HOUR_STEPS = [1, 2, 3, 4, 6, 8, 12];
  var TARGETS = ['crontab', 'gha', 'ebs', 'k8s', 'cf'];

  function intIn(v, lo, hi, def) { v = parseInt(v, 10); return isFinite(v) && v >= lo && v <= hi ? v : def; }
  /* 入力を正しい形にそろえる（localStorage の壊れた値にも耐える） */
  function normalize(st) {
    st = st && typeof st === 'object' ? st : {};
    var o = {};
    o.f = FREQS.indexOf(st.f) >= 0 ? st.f : 'weekday';
    var tm = /^(\d{1,2}):(\d{2})$/.exec(String(st.tm || ''));
    o.tm = tm && +tm[1] <= 23 && +tm[2] <= 59 ? pad(+tm[1]) + ':' + tm[2] : '09:00';
    var wd = Array.isArray(st.wd) ? st.wd.map(function (x) { return parseInt(x, 10); }).filter(function (x) { return x >= 0 && x <= 6; }) : [];
    o.wd = wd.length ? sorted(new Set(wd)) : [1];
    o.dom = intIn(st.dom, 1, 31, 1);
    o.ev = MIN_STEPS.indexOf(+st.ev) >= 0 ? +st.ev : 15;
    o.from = intIn(st.from, 0, 23, 0);
    o.to = intIn(st.to, 0, 23, 23);
    if (o.from > o.to) { var t = o.from; o.from = o.to; o.to = t; }
    o.eh = HOUR_STEPS.indexOf(+st.eh) >= 0 ? +st.eh : 3;
    o.ehm = intIn(st.ehm, 0, 59, 0);
    o.scope = ['all', 'weekday', 'weekend'].indexOf(st.scope) >= 0 ? st.scope : 'all';
    var tg = Array.isArray(st.t) ? st.t.filter(function (x) { return TARGETS.indexOf(x) >= 0; }) : null;
    o.t = tg ? TARGETS.filter(function (x) { return tg.indexOf(x) >= 0; }) : TARGETS.slice();
    return o;
  }
  function buildSpec(st) {
    st = normalize(st);
    var hm = st.tm.split(':').map(Number), H = hm[0], M = hm[1];
    var scopeDow = st.scope === 'weekday' ? [1, 2, 3, 4, 5] : st.scope === 'weekend' ? [0, 6] : null;
    switch (st.f) {
      case 'daily': return mkSpec({ min: [M], hour: [H] });
      case 'weekday': return mkSpec({ min: [M], hour: [H], dow: [1, 2, 3, 4, 5] });
      case 'weekly': return mkSpec({ min: [M], hour: [H], dow: st.wd });
      case 'monthly': return mkSpec({ min: [M], hour: [H], dom: [st.dom] });
      case 'everyMin': return mkSpec({ min: rng(0, 59, st.ev), hour: rng(st.from, st.to), dow: scopeDow });
      default: return mkSpec({ min: [st.ehm], hour: rng(0, 23, st.eh), dow: scopeDow });
    }
  }

  var JOB = '/path/to/job.sh';
  function exportAll(stIn) {
    var st = normalize(stIn), jst = buildSpec(st);
    var utcStd = shift(jst, -JST, { allowL: false });
    var utcCF = shift(jst, -JST, { allowL: true });
    var jstLine = toStd(jst), mins = sorted(jst.min.vals);
    var minGap = st.f === 'everyMin' ? st.ev : 60;
    var out = { st: st, spec: jst, label: describe(jst), jstLine: jstLine, utc: utcStd, utcCF: utcCF, targets: {} };
    var splitNote = function (r) {
      var n = [];
      if (r.dayShift === -1) n.push('UTC では日本時間の前日にあたる時間帯があるため、曜日や日付も1つ前にずらしています。');
      if (r.lines.length > 1) n.push('UTC では1行にまとめられないため、' + r.lines.length + '行に分けています。');
      if (!r.exact && r.reason) n.push(r.reason);
      return n;
    };

    // crontab
    var cr = { blocks: [{ title: 'サーバーのタイムゾーンが日本時間（Asia/Tokyo）の場合', tz: 'jst', code: jstLine + ' ' + JOB }], notes: [] };
    var ucode = utcStd.lines.map(function (l) { return toStd(l) + ' ' + JOB; }).join('\n');
    cr.blocks.push({ title: 'サーバーのタイムゾーンが UTC の場合', tz: 'utc', code: ucode, exact: utcStd.exact });
    cr.notes = splitNote(utcStd);
    if (!utcStd.exact && st.f === 'monthly' && st.dom === 1) {
      var lh = (H0(jst) + 24 - JST) % 24;
      cr.blocks.push({ title: 'UTC のサーバーで毎月1日（日本時間）に動かす例（GNU date の場合）', tz: 'utc',
        code: mins[0] + ' ' + lh + ' 28-31 * * [ "$(date -d tomorrow +\\%d)" = "01" ] && ' + JOB });
      cr.notes.push('28〜31日に毎回動かし、「翌日が1日のとき」だけ処理を実行する書き方です。crontab の中では % を \\% と書きます。');
    }
    cr.notes.push('サーバーの時刻設定は `date` コマンドなどで確かめてください。cronie など一部の cron は、crontab の先頭に CRON_TZ=Asia/Tokyo と書いてタイムゾーンを指定できます。');
    out.targets.crontab = cr;

    // GitHub Actions
    var gh = { blocks: [{ title: 'timezone を指定する書き方', tz: 'jst', code: 'on:\n  schedule:\n    - cron: "' + jstLine + '"\n      timezone: "Asia/Tokyo"' }], notes: [] };
    gh.blocks.push({ title: 'timezone を書かない場合（UTC で動く）', tz: 'utc', exact: utcStd.exact,
      code: 'on:\n  schedule:\n' + utcStd.lines.map(function (l) { return '    - cron: "' + toStd(l) + '"'; }).join('\n') });
    gh.notes = splitNote(utcStd);
    if (minGap < 5) gh.notes.unshift('GitHub Actions の定期実行は、最短で5分に1回です。' + minGap + '分ごとは指定できません。');
    if (mins.indexOf(0) >= 0) gh.notes.push('毎時0分ちょうどは混みやすく、遅れることがあります。0分以外（例: 7分）にずらすと遅れにくくなります。');
    gh.notes.push('定期実行はデフォルトブランチの最新コミットで動きます。公開リポジトリは、60日間動きがないと定期実行が自動で止まります。');
    out.targets.gha = gh;

    // EventBridge Scheduler
    var ebJ = toEB(jst);
    out.targets.ebs = {
      blocks: [{ title: 'cron 式とタイムゾーン', tz: 'jst', code: 'ScheduleExpression: "' + ebJ + '"\nScheduleExpressionTimezone: "Asia/Tokyo"' },
        { title: 'AWS CLI で作る場合の該当部分', tz: 'jst', code: 'aws scheduler create-schedule \\\n  --schedule-expression "' + ebJ + '" \\\n  --schedule-expression-timezone "Asia/Tokyo" \\\n  ...' }],
      notes: ['6つの欄（分 時 日 月 曜日 年）で書き、日と曜日のどちらか一方は ? にします。曜日は英3文字（MON など）で書いています。数字で書く場合は 1=日曜〜7=土曜です。',
        'タイムゾーンを指定しないと UTC として扱われます。']
    };

    // Kubernetes CronJob
    out.targets.k8s = {
      blocks: [{ title: 'CronJob の spec（該当部分）', tz: 'jst', code: 'spec:\n  schedule: "' + jstLine + '"\n  timeZone: "Asia/Tokyo"' }],
      notes: ['timeZone 欄は Kubernetes v1.27 で安定版になりました。指定しないと、kube-controller-manager のタイムゾーンで解釈されます。',
        'schedule の中に CRON_TZ= や TZ= を書く方法は使えません（作成時にエラーになります）。']
    };

    // Cloudflare
    var cfLines = utcCF.lines.map(toCF);
    var cfN = splitNote(utcCF);
    cfN.push('Cron Triggers は UTC で動きます。曜日の数字は 1=日曜〜7=土曜なので、取り違えないよう英3文字（MON など）で書いています。');
    cfN.push('設定を変えてから反映されるまで、最大15分ほどかかることがあります。');
    if (cfLines.some(function (x) { return / L /.test(x); })) cfN.unshift('L は「その月の末日」を表します。日本時間の1日の朝は、UTC では前月の末日です。');
    out.targets.cf = {
      blocks: [{ title: 'wrangler.toml（該当部分）', tz: 'utc', exact: utcCF.exact, code: '[triggers]\ncrons = [' + cfLines.map(function (x) { return '"' + x + '"'; }).join(', ') + ']' }],
      notes: cfN
    };
    return out;
  }
  function H0(p) { return sorted(p.hour.vals)[0]; }

  var api = {
    JST: JST, WD_JA: WD_JA, WD_EN: WD_EN, DIALECTS: DIALECTS,
    clean: clean, detect: detect, parse: parse, nextRuns: nextRuns, dayMatches: dayMatches,
    mkSpec: mkSpec, shift: shift, toStd: toStd, toCF: toCF, toEB: toEB, fmtSet: fmtSet,
    describe: describe, warnings: warnings, fmt: fmt, parts: parts, hasSpecial: hasSpecial,
    nearestWeekday: nearestWeekday, lastWeekday: lastWeekday, dim: dim,
    normalize: normalize, buildSpec: buildSpec, exportAll: exportAll, TARGETS: TARGETS, MIN_STEPS: MIN_STEPS, HOUR_STEPS: HOUR_STEPS
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.JobCron = api;
})(typeof window !== 'undefined' ? window : this);
