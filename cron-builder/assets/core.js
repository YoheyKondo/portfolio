/* CRON式メーカー：画面に依存しない処理。ブラウザでは window.CronMaker、Node では module.exports で使う。
   書式は 3 つ：crontab（Vixie cron・cronie の 5 欄と @ の短縮形）、EventBridge（cron() 6 欄と rate()）、GitHub Actions（5 欄）。
   曜日は内部ではすべて 0=日曜〜6=土曜にそろえ、書き出すときに書式ごとの番号に戻す（EventBridge は 1=日曜） */
(function (root) {
  'use strict';

  var JST = 9; // 日本標準時 = UTC+9 の決まった時差（NICT の説明）
  var WD_JA = ['日', '月', '火', '水', '木', '金', '土'];
  var WD_EN = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  var MON_EN = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  var LIMITS = { expr: 300, command: 2000, path: 300 };
  var FORMATS = {
    crontab: { label: 'crontab', n: 5, dowLo: 0, dowHi: 7, sunOne: false },
    eb: { label: 'EventBridge', n: 6, dowLo: 1, dowHi: 7, sunOne: true },
    gha: { label: 'GitHub Actions', n: 5, dowLo: 0, dowHi: 6, sunOne: false }
  };
  var MACROS = {
    '@yearly': '0 0 1 1 *', '@annually': '0 0 1 1 *', '@monthly': '0 0 1 * *', '@weekly': '0 0 * * 0',
    '@daily': '0 0 * * *', '@midnight': '0 0 * * *', '@hourly': '0 * * * *'
  };
  var KIND = {
    min: { lo: 0, hi: 59, ja: '分' }, hour: { lo: 0, hi: 23, ja: '時' }, dom: { lo: 1, hi: 31, ja: '日' },
    mon: { lo: 1, hi: 12, ja: '月' }, dow: { lo: 0, hi: 6, ja: '曜日' }, year: { lo: 1970, hi: 2199, ja: '年' }
  };
  var RATE_UNITS = { minute: 1, minutes: 1, hour: 60, hours: 60, day: 1440, days: 1440 };

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function rng(a, b, s) { var r = []; for (var i = a; i <= b; i += (s || 1)) r.push(i); return r; }
  function sorted(set) { return Array.from(set).sort(function (a, b) { return a - b; }); }
  function dim(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); } // m: 1〜12
  function dowOf(y, m, d) { return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); }
  function addDays(y, m, d, n) { var t = new Date(Date.UTC(y, m - 1, d + n)); return [t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()]; }

  function CronError(message) { this.message = message; }

  /* ---------- 欄 ----------
     star: 欄が * か ? で始まる（Vixie cron は先頭の1文字で「日と曜日のどちらか」の規則を使うか決める）
     vals: 当たる値（曜日は 0=日曜〜6=土曜）。L・W・# は別に持つ */
  function newField(raw) { return { raw: raw, star: false, q: false, vals: new Set(), L: false, LW: false, W: new Set(), last: new Set(), nth: [] }; }
  function fullField(kind) { var f = newField('*'); f.star = true; rng(KIND[kind].lo, KIND[kind].hi).forEach(function (v) { f.vals.add(v); }); return f; }
  function hasSpecial(f) { return f.L || f.LW || f.W.size > 0 || f.last.size > 0 || f.nth.length > 0; }
  function isAll(f, kind) { return !hasSpecial(f) && f.vals.size === KIND[kind].hi - KIND[kind].lo + 1; }
  function cloneField(f) {
    var g = newField(f.raw);
    g.star = f.star; g.q = f.q; g.vals = new Set(f.vals); g.L = f.L; g.LW = f.LW; g.W = new Set(f.W); g.last = new Set(f.last);
    g.nth = f.nth.map(function (x) { return x.slice(); });
    return g;
  }
  function valField(vals, kind) {
    var f = newField('');
    vals.forEach(function (v) { f.vals.add(v); });
    if (isAll(f, kind)) f.star = true;
    return f;
  }

  /* 1つの値（数か英3文字の名前）を、その書式の番号のまま返す */
  function token(tok, kind, fmt) {
    var F = FORMATS[fmt], t = tok.toUpperCase(), v;
    var lo = kind === 'dow' ? F.dowLo : KIND[kind].lo, hi = kind === 'dow' ? F.dowHi : KIND[kind].hi;
    if (/^\d+$/.test(t)) v = parseInt(t, 10);
    else if (kind === 'mon' && MON_EN.indexOf(t) >= 0) return MON_EN.indexOf(t) + 1;
    else if (kind === 'dow' && WD_EN.indexOf(t) >= 0) return WD_EN.indexOf(t) + (F.sunOne ? 1 : 0);
    else {
      var hint = kind === 'mon' ? '（1〜12 か JAN〜DEC）' : kind === 'dow' ? '（数か SUN〜SAT）' : '（数で書きます）';
      throw new CronError(KIND[kind].ja + 'の欄の「' + tok + '」を読めません' + hint);
    }
    if (v < lo || v > hi) {
      var note = '';
      if (kind === 'dow') note = F.sunOne ? '。EventBridge の曜日は 1=日曜〜7=土曜です' : fmt === 'gha' ? '。GitHub Actions の曜日は 0=日曜〜6=土曜です' : '。crontab の曜日は 0=日曜〜6=土曜（7 も日曜）です';
      throw new CronError(KIND[kind].ja + 'の欄の ' + v + ' は範囲の外です。' + lo + '〜' + hi + ' で書きます' + note);
    }
    return v;
  }
  function normDow(v, fmt) { return FORMATS[fmt].sunOne ? v - 1 : v % 7; }

  var SPECIAL_RE = /^(L|LW|\d+W|\d+L|[0-9A-Z]+#\d+)$/;

  function parseField(raw, kind, fmt, notes) {
    var f = newField(raw), F = FORMATS[fmt], eb = fmt === 'eb';
    var lo = kind === 'dow' ? F.dowLo : KIND[kind].lo, hi = kind === 'dow' ? F.dowHi : KIND[kind].hi;
    if (raw === '') throw new CronError(KIND[kind].ja + 'の欄が空です');
    if (raw === '?') {
      if (!eb) throw new CronError('「?」は EventBridge の書き方です。' + F.label + ' では「*」を使います');
      if (kind !== 'dom' && kind !== 'dow') throw new CronError('「?」は日と曜日の欄にだけ使えます（いまは' + KIND[kind].ja + 'の欄）');
      var a = fullField(kind); a.raw = '?'; a.q = true; return a;
    }
    if (raw === '*') { var s = fullField(kind); return s; }
    if (raw.charAt(0) === '*') f.star = true;
    var parts = raw.split(',');
    if (eb && kind === 'dow' && raw.indexOf('#') >= 0 && parts.length > 1) throw new CronError('# を使うときは、曜日の欄に1つの式しか書けません（例: 3#1,6#3 は書けない）');
    parts.forEach(function (p) {
      var P = p.toUpperCase();
      if (P === '') throw new CronError(KIND[kind].ja + 'の欄に空の項目があります（「,」の前後を確かめてください）');
      if (!/^(\*|[0-9A-Z]+)(-[0-9A-Z]+)?(\/[0-9A-Z]*)?$/.test(P) || (SPECIAL_RE.test(P) && !/^[A-Z]{3}$/.test(P))) {
        if (P === '?') throw new CronError('「?」はほかの値と並べずに、欄に「?」だけを書きます' + (eb ? '' : '（そもそも ' + F.label + ' では使えません）'));
        if (SPECIAL_RE.test(P)) {
          if (!eb) throw new CronError('「' + p + '」の L・W・# は EventBridge の書き方で、' + F.label + ' では使えません');
          if (kind === 'dom') {
            if (P === 'L') { f.L = true; return; }
            if (P === 'LW') { f.LW = true; notes.push('LW は「月の最後の平日」と読みました（公式の表には L と W が別々に載っていて、LW の組み合わせの説明はありません）'); return; }
            var mw = /^(\d+)W$/.exec(P);
            if (mw) { f.W.add(token(mw[1], 'dom', fmt)); return; }
          } else if (kind === 'dow') {
            if (P === 'L') { f.vals.add(6); return; } // 曜日の欄の L だけ = 週の最後の日（土曜）
            var ml = /^(\d+)L$/.exec(P);
            if (ml) { f.last.add(normDow(token(ml[1], 'dow', fmt), fmt)); return; }
            var mh = /^([0-9A-Z]+)#(\d+)$/.exec(P);
            if (mh) {
              var k = parseInt(mh[2], 10);
              if (k < 1 || k > 5) throw new CronError('「' + p + '」の # のあとは 1〜5（その月の何回目か）で書きます');
              f.nth.push([normDow(token(mh[1], 'dow', fmt), fmt), k]); return;
            }
          }
          throw new CronError('「' + p + '」は' + KIND[kind].ja + 'の欄には書けません（L・W は日、L・# は曜日の欄で使います）');
        }
        throw new CronError(KIND[kind].ja + 'の欄の「' + p + '」は読めない書き方です（使える記号は , - * /' + (eb ? ' と、日・曜日の欄の ? L W #' : '') + '）');
      }
      var sp = P.split('/'), step = 1;
      if (sp.length === 2) {
        if (!/^\d+$/.test(sp[1]) || parseInt(sp[1], 10) < 1) throw new CronError('「' + p + '」の「/」のあとは 1 以上の数で書きます');
        step = parseInt(sp[1], 10);
      }
      var r = sp[0], a, b;
      if (r === '*') { a = lo; b = hi; }
      else if (r.indexOf('-') >= 0) {
        var ab = r.split('-');
        a = token(ab[0], kind, fmt); b = token(ab[1], kind, fmt);
        if (a > b) throw new CronError('「' + p + '」は大きい値から小さい値への範囲です。範囲は小さい値から書き、またぐときは「,」で2つに分けます');
      } else {
        a = token(r, kind, fmt); b = a;
        if (sp.length === 2) {
          b = hi;
          if (fmt === 'crontab') notes.push('「' + p + '」は ' + a + ' から最後まで ' + step + ' ごとと読みました。cronie の man ページには、/ は範囲か * のあとに書くとあります。確実にするなら「' + a + '-' + hi + '/' + step + '」と書きます');
        }
      }
      if (step > b - a && sp.length === 2 && a !== b) notes.push('「' + p + '」の間隔 ' + step + ' は範囲より大きいため、' + a + ' だけに当たります');
      for (var v = a; v <= b; v += step) f.vals.add(kind === 'dow' ? normDow(v, fmt) : v);
    });
    return f;
  }

  /* ---------- 式全体 ---------- */
  function clean(expr) {
    var s = String(expr == null ? '' : expr).replace(/[　\t\r\n]/g, ' ').trim();
    s = s.replace(/^-\s*/, '').replace(/^cron\s*:\s*/i, '').trim(); // GitHub Actions の「- cron: '…'」を貼っても読む
    s = s.replace(/^(["'])(.*)\1$/, '$2').trim();
    return s.replace(/ {2,}/g, ' ');
  }

  function parseRate(inner) {
    var m = /^(\S+)\s+(\S+)$/.exec(inner.trim());
    if (!m) throw new CronError('rate() は「rate(値 単位)」の形で書きます（例: rate(5 minutes)）');
    if (!/^\d+$/.test(m[1]) || parseInt(m[1], 10) < 1) throw new CronError('rate() の値「' + m[1] + '」は 1 以上の整数で書きます');
    var value = parseInt(m[1], 10), unit = m[2], notes = [];
    if (unit !== unit.toLowerCase()) { notes.push('単位は公式の説明どおり小文字で書いてください（' + unit.toLowerCase() + '）'); unit = unit.toLowerCase(); }
    if (!RATE_UNITS[unit]) throw new CronError('rate() の単位「' + m[2] + '」は使えません。minute(s)・hour(s)・day(s) のどれかです');
    var plural = /s$/.test(unit), base = unit.replace(/s$/, '');
    if (value === 1 && plural) throw new CronError('値が 1 のときは単位を単数形にします：rate(1 ' + base + ')（rate(1 ' + unit + ') は使えません）');
    if (value > 1 && !plural) throw new CronError('値が 2 以上のときは単位を複数形にします：rate(' + value + ' ' + unit + 's)');
    if (value > 1e6) throw new CronError('rate() の値が大きすぎます');
    return { value: value, unit: unit, minutes: value * RATE_UNITS[unit], notes: notes };
  }

  function buildSpec(parts, fmt, notes) {
    var p = {
      fmt: fmt, fields: parts.slice(),
      min: parseField(parts[0], 'min', fmt, notes), hour: parseField(parts[1], 'hour', fmt, notes),
      dom: parseField(parts[2], 'dom', fmt, notes), mon: parseField(parts[3], 'mon', fmt, notes),
      dow: parseField(parts[4], 'dow', fmt, notes), year: null
    };
    if (fmt === 'eb') {
      p.year = parseField(parts[5], 'year', fmt, notes);
      if (p.dom.q && p.dow.q) throw new CronError('日と曜日の両方を「?」にはできません。どちらか一方だけ「?」にします');
      if (!p.dom.q && !p.dow.q) {
        if (parts[2] === '*' && parts[4] === '*') throw new CronError('EventBridge では日と曜日の両方を「*」にはできません。曜日を「?」にします（例: cron(0 9 * * ? *)）');
        throw new CronError('EventBridge では、日と曜日のどちらか一方を「?」にします（例: 平日なら cron(0 9 ? * MON-FRI *)、毎月1日なら cron(0 9 1 * ? *)）');
      }
    }
    return p;
  }

  /* 戻り値 { ok, kind: 'cron'|'reboot'|'rate', spec, rate, macro, command, notes, error } */
  function parse(expr, fmt) {
    if (!FORMATS[fmt]) fmt = 'crontab';
    var notes = [], s = clean(expr), out = { ok: false, fmt: fmt, kind: 'cron', notes: notes, command: '' };
    if (!s) { out.error = '式が空です'; return out; }
    if (s.length > LIMITS.expr) { out.error = '式が長すぎます（' + LIMITS.expr + ' 文字まで）'; return out; }
    try {
      var parts;
      if (fmt === 'eb') {
        var mr = /^rate\s*\((.*)\)$/i.exec(s);
        if (mr) { out.rate = parseRate(mr[1]); notes.push.apply(notes, out.rate.notes); out.kind = 'rate'; out.ok = true; return out; }
        if (/^at\s*\(/i.test(s)) throw new CronError('at() は1回だけ動かす指定で、くり返しの式ではありません');
        if (s.charAt(0) === '@') throw new CronError('「' + s.split(' ')[0] + '」のような @ の短縮形は crontab の書き方です。EventBridge では cron(…) か rate(…) で書きます');
        var mc = /^cron\s*\((.*)\)$/i.exec(s);
        if (mc) s = mc[1].trim();
        else if (/^(cron|rate)\s*\(/i.test(s)) throw new CronError('かっこが閉じていません（最後に「)」が要ります）');
        parts = s.split(' ');
        if (parts.length !== 6) {
          if (parts.length === 5) throw new CronError('EventBridge の cron は6つの欄（分 時 日 月 曜日 年）です。いまは5つなので、最後に年の欄（ふつうは *）を足します');
          throw new CronError('EventBridge の cron は6つの欄（分 時 日 月 曜日 年）を空白で区切って書きます（いまは ' + parts.length + ' つ）');
        }
        if (!mc) notes.push('cron( ) で囲んで読みました。設定するときは cron(…) の形で書きます');
      } else {
        if (/^(cron|rate|at)\s*\(/i.test(s)) throw new CronError(s.split('(')[0] + '(…) は EventBridge の書き方です。上の書式で EventBridge を選んでください');
        if (s.charAt(0) === '@') {
          var mk = s.split(' ')[0].toLowerCase();
          if (fmt === 'gha') throw new CronError('GitHub Actions は ' + mk + ' のような @ の短縮形を使えません。5つの欄で書きます' + (MACROS[mk] ? '（' + mk + ' なら ' + MACROS[mk] + '）' : ''));
          if (mk !== '@reboot' && !MACROS[mk]) throw new CronError('「' + mk + '」という短縮形はありません。@reboot・@yearly・@annually・@monthly・@weekly・@daily・@midnight・@hourly のどれかです');
          out.macro = mk;
          out.command = s.slice(mk.length).trim();
          if (out.command) notes.push(mk + ' のあとの「' + out.command + '」は実行するコマンドとして読みました');
          if (mk === '@reboot') { out.kind = 'reboot'; out.ok = true; return out; }
          if (mk === '@midnight') notes.push('@midnight は Debian の cron の man ページにはありますが、cronie の man ページには載っていません。@daily と書くと確実です');
          parts = MACROS[mk].split(' ');
        } else {
          parts = s.split(' ');
          if (parts.length < 5) throw new CronError('欄が足りません。5つの欄（分 時 日 月 曜日）を空白で区切って書きます（いまは ' + parts.length + ' つ）');
          if (parts.length > 5) {
            if (fmt === 'gha') throw new CronError('GitHub Actions の cron は5つの欄（分 時 日 月 曜日）です（いまは ' + parts.length + ' つ）');
            out.command = parts.slice(5).join(' ');
            notes.push('6つ目以降の「' + out.command + '」は実行するコマンドとして読みました');
            parts = parts.slice(0, 5);
          }
        }
      }
      out.spec = buildSpec(parts, fmt, notes);
      out.ok = true;
      return out;
    } catch (e) {
      if (e instanceof CronError) { out.error = e.message; return out; }
      throw e;
    }
  }

  /* ---------- 日付の判定と次の実行 ---------- */
  function nearestWeekday(y, m, n) {
    var last = dim(y, m);
    if (n > last) return -1;
    var w = dowOf(y, m, n);
    if (w === 6) return n === 1 ? 3 : n - 1; // 土曜：1日なら月曜の3日、ほかは前の金曜（月をまたがない）
    if (w === 0) return n === last ? n - 2 : n + 1;
    return n;
  }
  function lastWeekday(y, m) { var d = dim(y, m); while (dowOf(y, m, d) === 0 || dowOf(y, m, d) === 6) d--; return d; }
  function domMatch(f, y, m, d) {
    if (f.vals.has(d)) return true;
    if (f.L && d === dim(y, m)) return true;
    if (f.LW && d === lastWeekday(y, m)) return true;
    var hit = false;
    f.W.forEach(function (n) { if (nearestWeekday(y, m, n) === d) hit = true; });
    return hit;
  }
  function dowMatch(f, y, m, d, w) {
    if (f.vals.has(w)) return true;
    if (f.last.has(w) && d + 7 > dim(y, m)) return true;
    return f.nth.some(function (x) { return x[0] === w && Math.ceil(d / 7) === x[1]; });
  }
  /* 日と曜日の両方を絞る（どちらも * で始まらない）と「どちらか」に当たる日に動く（crontab(5) の規則） */
  function dayMatches(p, y, m, d) {
    if (!p.mon.vals.has(m)) return false;
    if (p.year && !p.year.vals.has(y)) return false;
    var a = domMatch(p.dom, y, m, d), b = dowMatch(p.dow, y, m, d, dowOf(y, m, d));
    if (p.dom.star || p.dow.star) return a && b;
    return a || b;
  }

  /* 次に動く日時（UTC のミリ秒）。offsetHours は式を読む時計（UTC=0、日本時間=9）。fromMs より後だけを数える */
  function nextRuns(p, offsetHours, fromMs, count) {
    var out = [], off = offsetHours * 3600e3;
    var wall = Math.floor((fromMs + off) / 60e3) * 60e3;
    var d0 = new Date(wall), y = d0.getUTCFullYear(), m = d0.getUTCMonth() + 1, d = d0.getUTCDate();
    var hours = sorted(p.hour.vals), mins = sorted(p.min.vals), guard = 0;
    while (out.length < count && guard++ < 366 * 40) {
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
  /* rate() は作った時刻から数える。ここでは fromMs に作ったとして並べる */
  function rateRuns(rate, fromMs, count) {
    var out = [];
    for (var i = 1; i <= count; i++) out.push(fromMs + i * rate.minutes * 60e3);
    return out;
  }

  /* ---------- 書き出し ---------- */
  function runsOf(v) {
    var r = [], a = null, b = null;
    v.forEach(function (x) { if (a === null) { a = b = x; } else if (x === b + 1) b = x; else { r.push([a, b]); a = b = x; } });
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
  /* noStar: 日と曜日の両方を絞った crontab で、* から書くと「どちらか」の規則が変わるのを避ける */
  function fmtSet(set, kind, fmt, opt) {
    opt = opt || {};
    var lo = KIND[kind].lo, hi = KIND[kind].hi, v = sorted(set);
    if (v.length === hi - lo + 1 && !opt.noStar) return '*';
    var name = opt.names ? function (x) { return opt.names[x]; } : String;
    var k = progression(v);
    if (k && !opt.names && v[v.length - 1] + k > hi) {
      if (fmt === 'eb' || fmt === 'gha') {
        if (!(v[0] === lo && fmt === 'gha' && !opt.noStar)) return v[0] + '/' + k;
      }
      if (v[0] === lo && !opt.noStar) return '*/' + k;
      if (fmt === 'crontab') return v[0] + '-' + hi + '/' + k;
    }
    if (k && !opt.names && fmt === 'crontab' && v.length > 3) return v[0] + '-' + v[v.length - 1] + '/' + k;
    return runsOf(v).map(function (r) {
      if (r[0] === r[1]) return name(r[0]);
      if (r[1] === r[0] + 1) return name(r[0]) + ',' + name(r[1]);
      return name(r[0]) + '-' + name(r[1]);
    }).join(',');
  }
  function fmtDom(f, fmt, noStar) {
    if (isAll(f, 'dom') && !noStar) return '*';
    var a = [];
    if (f.vals.size) a.push(fmtSet(f.vals, 'dom', fmt, { noStar: noStar }));
    if (f.L) a.push('L');
    if (f.LW) a.push('LW');
    sorted(f.W).forEach(function (n) { a.push(n + 'W'); });
    return a.join(',');
  }
  function fmtDow(f, fmt, noStar) {
    if (isAll(f, 'dow') && !noStar) return '*';
    var a = [], eb = fmt === 'eb';
    if (f.vals.size) a.push(eb ? fmtSet(f.vals, 'dow', fmt, { names: WD_EN }) : fmtSet(f.vals, 'dow', fmt, { noStar: noStar }));
    // L と # は公式の例にならって数で書く（EventBridge は 1=日曜）
    sorted(f.last).forEach(function (w) { a.push((w + 1) + 'L'); });
    f.nth.forEach(function (x) { a.push((x[0] + 1) + '#' + x[1]); });
    return a.join(',');
  }
  function yearAll(p) { return !p.year || isAll(p.year, 'year'); }

  /* spec を書式の文字列にする。書けないときは CronError */
  function toExpr(p, fmt) {
    var special = hasSpecial(p.dom) || hasSpecial(p.dow);
    var domR = !isAll(p.dom, 'dom'), dowR = !isAll(p.dow, 'dow');
    var mi = fmtSet(p.min.vals, 'min', fmt), ho = fmtSet(p.hour.vals, 'hour', fmt), mo = fmtSet(p.mon.vals, 'mon', fmt);
    if (fmt === 'eb') {
      if (domR && dowR) throw new CronError('EventBridge では日と曜日を同時に絞れません');
      var dom = dowR ? '?' : fmtDom(p.dom, fmt), dow = dowR ? fmtDow(p.dow, fmt) : '?';
      var yr = p.year ? fmtSet(p.year.vals, 'year', fmt) : '*';
      return 'cron(' + [mi, ho, dom, mo, dow, yr].join(' ') + ')';
    }
    if (special) throw new CronError('L・W・# は ' + FORMATS[fmt].label + ' では書けません');
    // 両方を絞っていて「どちらか」の規則なら、* から書かない。「両方」の規則（先頭が *）ならそのまま
    var or = domR && dowR && !p.dom.star && !p.dow.star;
    return [mi, ho, fmtDom(p.dom, fmt, or), mo, fmtDow(p.dow, fmt, or)].join(' ');
  }

  /* ---------- 書式の切り替え ----------
     戻り値 { ok, exprs:[…], notes:[…], error } */
  function convert(parsed, to) {
    var notes = [], from = parsed.fmt;
    if (!parsed.ok) return { ok: false, error: parsed.error, notes: notes };
    if (parsed.kind === 'reboot') {
      if (to === 'crontab') return { ok: true, exprs: ['@reboot'], notes: notes };
      return { ok: false, notes: notes, error: '@reboot（起動するたびに1回）は ' + FORMATS[to].label + ' には同じ意味の書き方がありません' };
    }
    if (parsed.kind === 'rate') {
      if (to === 'eb') return { ok: true, exprs: ['rate(' + parsed.rate.value + ' ' + parsed.rate.unit + ')'], notes: notes };
      var n = parsed.rate.minutes, e = null;
      if (n < 60 && 60 % n === 0) e = (n === 1 ? '*' : '*/' + n) + ' * * * *';
      else if (n % 60 === 0 && n < 1440 && 24 % (n / 60) === 0) e = '0 ' + (n === 60 ? '*' : '*/' + (n / 60)) + ' * * *';
      else if (n === 1440) e = '0 0 * * *';
      if (!e) return { ok: false, notes: notes, error: 'rate(' + parsed.rate.value + ' ' + parsed.rate.unit + ') と同じ間隔は ' + FORMATS[to].label + ' の cron では書けません（1時間や1日を割り切れない間隔のため）' };
      notes.push('rate() は作った時刻から数えますが、cron は時計の区切り（0分・0時）にそろって動きます');
      if (to === 'gha' && n < 5) notes.push('GitHub Actions の最短の間隔は5分です');
      return { ok: true, exprs: [e], notes: notes };
    }
    var p = parsed.spec;
    if (parsed.macro && to === 'crontab') return { ok: true, exprs: [parsed.macro], notes: notes };
    if (parsed.macro) notes.push(parsed.macro + ' を5つの欄に直しました');
    if (from === 'eb' && to !== 'eb') {
      if (hasSpecial(p.dom) || hasSpecial(p.dow)) return { ok: false, notes: notes, error: 'L・W・# を使った式は ' + FORMATS[to].label + ' では書けません（末日・第n曜日などは EventBridge だけの書き方です）' };
      if (!yearAll(p)) {
        notes.push('年の欄「' + p.fields[5] + '」は ' + FORMATS[to].label + ' にないため外しました。毎年くり返します');
      }
    }
    var domR = !isAll(p.dom, 'dom'), dowR = !isAll(p.dow, 'dow');
    if (dowR && p.dow.vals.size && from !== to && (to === 'eb' || from === 'eb'))
      notes.push('曜日の番号を直しました（crontab と GitHub Actions は 0=日曜、EventBridge は 1=日曜。EventBridge では MON-FRI のように英3文字で書きます）');
    try {
      if (to === 'eb' && domR && dowR) {
        if (p.dom.star || p.dow.star) return { ok: false, notes: notes, error: '「' + p.fields[2] + '」と「' + p.fields[4] + '」のように、日と曜日の両方に当たる日だけ動く式は EventBridge では書けません' };
        var a = cloneSpec(p), b = cloneSpec(p);
        a.dow = fullField('dow'); b.dom = fullField('dom');
        notes.push('EventBridge では日と曜日を同時に絞れないため、日の式と曜日の式の2つ（2つのスケジュール）に分けました。同じ日に両方が当たると2回動きます');
        return { ok: true, exprs: [toExpr(a, to), toExpr(b, to)], notes: notes };
      }
      var q = cloneSpec(p);
      if (to !== 'eb') q.year = null;
      if (to === 'eb' && !q.year) q.year = fullField('year');
      return { ok: true, exprs: [toExpr(q, to)], notes: notes };
    } catch (err) {
      if (err instanceof CronError) return { ok: false, notes: notes, error: err.message };
      throw err;
    }
  }
  function cloneSpec(p) {
    return { fmt: p.fmt, fields: p.fields.slice(), min: cloneField(p.min), hour: cloneField(p.hour), dom: cloneField(p.dom), mon: cloneField(p.mon), dow: cloneField(p.dow), year: p.year ? cloneField(p.year) : null };
  }

  /* ---------- 時差の変換 ----------
     p（offFrom の時計で読む式）を delta 時間ずらした式にする（日本時間→UTC は -9）。
     日付をまたぐ時の分は、候補の式を作ってから 9 年分の日付で元の式と突き合わせ、同じに動くときだけ exact にする。
     戻り値 { exact, lines:[spec], reason, examples:[…] } */
  function shiftDays(p, s, fmt) {
    var domAll = isAll(p.dom, 'dom'), dowAll = isAll(p.dow, 'dow'), monAll = isAll(p.mon, 'mon');
    if (p.dom.W.size || p.dom.LW || p.dow.last.size || p.dow.nth.length) return null; // 日付をずらすと同じ意味の書き方がない
    function withDays(dom, dow, mon) { var q = cloneSpec(p); q.dom = dom; q.dow = dow; q.mon = mon; return q; }
    function dowShifted() {
      return valField(sorted(p.dow.vals).map(function (w) { return (w + s + 7) % 7; }), 'dow');
    }
    function table(domField) {
      var byMonth = {};
      [2023, 2024].forEach(function (Y) { // うるう年でない年とうるう年の両方で調べる
        sorted(p.mon.vals).forEach(function (m) {
          for (var d = 1; d <= dim(Y, m); d++) {
            if (!domMatch(domField, Y, m, d)) continue;
            var t = addDays(Y, m, d, s), key;
            if (fmt === 'eb' && s < 0 && d === 1) key = 'L'; else key = t[2];
            var tm = key === 'L' ? (m === 1 ? 12 : m - 1) : t[1];
            (byMonth[tm] = byMonth[tm] || new Set()).add(key);
          }
        });
      });
      var groups = {}, lines = [];
      Object.keys(byMonth).forEach(function (m) {
        var nums = sorted(Array.from(byMonth[m]).filter(function (x) { return x !== 'L'; }));
        if (nums.length) (groups[nums.join(',')] = groups[nums.join(',')] || { days: nums, mons: [] }).mons.push(+m);
        if (byMonth[m].has('L')) (groups.L = groups.L || { L: true, mons: [] }).mons.push(+m);
      });
      Object.keys(groups).forEach(function (k) {
        var g = groups[k], dom;
        if (g.L) { dom = newField('L'); dom.L = true; } else dom = valField(g.days, 'dom');
        lines.push(withDays(dom, fullField('dow'), valField(g.mons, 'mon')));
      });
      return lines;
    }
    if (domAll && dowAll) return monAll ? [cloneSpec(p)] : table(fullField('dom'));
    if (domAll) return [withDays(fullField('dom'), dowShifted(), cloneField(p.mon))];
    var domOnly = cloneField(p.dom); domOnly.star = false;
    var domLines = table(domOnly);
    if (dowAll) return domLines;
    // 日と曜日の両方を絞った「どちらか」の式：日の部分と曜日の部分を別々にずらす
    if (p.dom.star || p.dow.star) return null;
    var dw = dowShifted();
    if (domLines.length === 1 && isAll(domLines[0].mon, 'mon') && monAll) {
      var one = domLines[0]; one.dom.star = false; one.dow = dw; dw.star = false;
      return [one];
    }
    return domLines.concat([withDays(fullField('dom'), dw, cloneField(p.mon))]);
  }

  function shift(p, delta, fmt) {
    var g0 = [], gS = [], s = 0;
    sorted(p.hour.vals).forEach(function (h) {
      var nh = h + delta;
      if (nh < 0) { gS.push(nh + 24); s = -1; } else if (nh > 23) { gS.push(nh - 24); s = 1; } else g0.push(nh);
    });
    function withHours(q, hours) { q = cloneSpec(q); q.hour = valField(hours, 'hour'); return q; }
    var lines = [];
    if (g0.length) lines.push(withHours(p, g0));
    if (!gS.length) return { exact: true, lines: lines, dayShift: 0, examples: [] };
    var cand = shiftDays(p, s, fmt);
    if (!cand) {
      return { exact: false, lines: lines, dayShift: s, examples: [],
        reason: (s < 0 ? '0〜8時' : '15〜23時') + 'の分は日付が' + (s < 0 ? '前の日' : '次の日') + 'にずれますが、W・LW・#・nL を使った式や、日と曜日の両方に当たる日だけ動く式は、ずらした日付を同じ意味で書けません。この分の行は出していません' };
    }
    var shifted = cand.map(function (q) { return withHours(q, gS); });
    var check = verifyShift(p, shifted, s);
    // 日付の欄が同じ行は、時の欄をまとめて1行にする
    shifted.forEach(function (q) {
      var same = lines.filter(function (l) { return dayKey(l, fmt) === dayKey(q, fmt); })[0];
      if (same) same.hour = valField(sorted(same.hour.vals).concat(sorted(q.hour.vals)), 'hour'); // 時は重ならないので2回動くことはない
      else lines.push(q);
    });
    var res = { exact: check.ok, lines: lines, dayShift: s, examples: check.examples };
    if (!check.ok) res.reason = '日付が' + (s < 0 ? '前の日' : '次の日') + 'にずれる分を、同じ意味の式にできません（月の長さやうるう年、曜日の並びで変わるため）。行は目安です。合わない日の例（変換後の時計の日付）：' + check.examples.join('、');
    return res;
  }
  function dayKey(q, fmt) {
    var dom = fmtDom(q.dom, fmt), dow = fmtDow(q.dow, fmt);
    return [dom, fmtSet(q.mon.vals, 'mon', fmt), dow, q.year ? fmtSet(q.year.vals, 'year', fmt) : '*', q.dom.star, q.dow.star, sorted(q.min.vals).join()].join('|');
  }
  /* ずらした行の日付が、元の式の「1日前（後）」とちょうど1回ずつ重なるかを 9 年分の日で確かめる */
  function verifyShift(p, lines, s) {
    var y0 = p.year && !isAll(p.year, 'year') ? Math.max(KIND.year.lo + 1, sorted(p.year.vals)[0] - 1) : 2024;
    var examples = [], bad = 0;
    for (var t = Date.UTC(y0, 0, 1), end = Date.UTC(y0 + 9, 0, 1); t < end; t += 864e5) {
      var D = new Date(t), y = D.getUTCFullYear(), m = D.getUTCMonth() + 1, d = D.getUTCDate();
      var o = addDays(y, m, d, -s), want = dayMatches(p, o[0], o[1], o[2]);
      var got = lines.filter(function (l) { return dayMatches(l, y, m, d); }).length;
      if (want ? got !== 1 : got !== 0) {
        bad++;
        if (examples.length < 3) examples.push(y + '/' + pad(m) + '/' + pad(d) + (got > want ? (got > 1 && want ? 'に2回' : 'に余分に動く') : 'に動かない'));
      }
    }
    return { ok: bad === 0, examples: examples };
  }

  /* ---------- 日本語の説明 ---------- */
  function setText(v, unit, lo, hi) {
    var k = progression(v);
    if (k && v.length >= 4) return v[0] + unit + 'から' + k + unit + 'ごと' + (v[v.length - 1] + k > hi ? '' : '（' + v[v.length - 1] + unit + 'まで）');
    return runsOf(v).map(function (r) {
      if (r[0] === r[1]) return r[0] + unit;
      if (r[1] === r[0] + 1) return r[0] + unit + '・' + r[1] + unit;
      return r[0] + '〜' + r[1] + unit;
    }).join('・');
  }
  function minutesText(v) {
    if (v.length === 60) return '毎分';
    var k = progression(v);
    if (k && v[0] === 0 && v[v.length - 1] + k > 59 && 60 % k === 0) return k + '分ごと';
    return setText(v, '分', 0, 59);
  }
  function hoursText(v) {
    var k = progression(v);
    if (k && v.length >= 4) return v[0] + '時から' + k + '時間ごと';
    return runsOf(v).map(function (r) { return r[0] === r[1] ? r[0] + '時' : r[1] === r[0] + 1 ? r[0] + '時・' + r[1] + '時' : r[0] + '〜' + r[1] + '時'; }).join('・');
  }
  function timeText(p) {
    var M = sorted(p.min.vals), H = sorted(p.hour.vals);
    if (H.length === 24) return M.length === 1 ? '毎時 ' + M[0] + '分' : (/ごと|毎分/.test(minutesText(M)) ? minutesText(M) : '毎時 ' + minutesText(M));
    if (M.length === 1 && H.length <= 6 && !progression(H)) return H.map(function (h) { return h + ':' + pad(M[0]); }).join('・');
    if (M.length === 1) return hoursText(H) + 'の ' + M[0] + '分';
    return hoursText(H) + 'のあいだ ' + minutesText(M);
  }
  function dowListText(v) {
    if (v.join() === '1,2,3,4,5') return '平日（月〜金）';
    if (v.join() === '0,6') return '土日';
    return runsOf(v).map(function (r) { return r[0] === r[1] ? WD_JA[r[0]] : r[1] - r[0] >= 2 ? WD_JA[r[0]] + '〜' + WD_JA[r[1]] : WD_JA[r[0]] + '・' + WD_JA[r[1]]; }).join('・') + '曜';
  }
  function daysText(p) {
    var domR = !isAll(p.dom, 'dom'), dowR = !isAll(p.dow, 'dow'), dt = '', wt = '', wSpecial = false;
    if (domR) {
      var a = [];
      if (p.dom.vals.size) a.push(setText(sorted(p.dom.vals), '日', 1, 31));
      if (p.dom.L) a.push('末日');
      if (p.dom.LW) a.push('最後の平日');
      sorted(p.dom.W).forEach(function (n) { a.push(n + '日に最も近い平日'); });
      dt = a.join('・');
    }
    if (dowR) {
      var b = [];
      if (p.dow.vals.size) b.push(dowListText(sorted(p.dow.vals)));
      sorted(p.dow.last).forEach(function (w) { b.push('最後の' + WD_JA[w] + '曜'); wSpecial = true; });
      p.dow.nth.forEach(function (x) { b.push('第' + x[1] + WD_JA[x[0]] + '曜'); wSpecial = true; });
      wt = b.join('・');
    }
    if (!domR && !dowR) return '毎日';
    if (domR && !dowR) return '毎月' + dt;
    if (!domR) return wSpecial ? '毎月' + wt : /^(平日|土日)/.test(wt) ? wt : '毎週' + wt;
    if (p.dom.star || p.dow.star) return '毎月' + dt + 'のうち' + wt + 'に当たる日';
    return '毎月' + dt + 'と、毎週' + wt + '（どちらかに当たる日）';
  }
  function describe(p) {
    var pre = '';
    if (!yearAll(p)) pre += runsOf(sorted(p.year.vals)).map(function (r) { return r[0] === r[1] ? r[0] : r[0] + '〜' + r[1]; }).join('・') + '年の';
    var monR = !isAll(p.mon, 'mon'), days = daysText(p), time = timeText(p);
    if (monR) { pre += setText(sorted(p.mon.vals), '月', 1, 12) + 'の'; days = days.replace(/^毎月/, '').replace(/^毎週/, ''); }
    if (days === '毎日' && /^(毎|\d+分ごと)/.test(time)) return pre + time;
    return pre + days + ' ' + time;
  }
  function explain(parsed) {
    if (!parsed.ok) return '';
    if (parsed.kind === 'reboot') return '起動するたびに1回（cron が動き始めたとき）';
    if (parsed.kind === 'rate') {
      var r = parsed.rate, u = { minute: '分', hour: '時間', day: '日' }[r.unit.replace(/s$/, '')];
      return r.value + u + 'ごと（作った時刻から数える）';
    }
    return describe(parsed.spec);
  }

  /* 式を読んだときの注意（書式ごと） */
  function warnings(parsed) {
    var w = [];
    if (!parsed.ok || parsed.kind !== 'cron') return w;
    var p = parsed.spec, fmt = parsed.fmt, domR = !isAll(p.dom, 'dom'), dowR = !isAll(p.dow, 'dow');
    if (fmt !== 'eb' && domR && dowR) {
      if (!p.dom.star && !p.dow.star) w.push('日と曜日の両方を絞ると、「両方に当たる日」ではなく「どちらかに当たる日」に動きます（crontab(5) の規則）。次に動く日時もその規則で計算しています。' + (fmt === 'gha' ? 'GitHub Actions の説明にはこの場合の扱いが書かれていないため、crontab と同じ規則で計算しています。' : ''));
      else w.push('日か曜日の欄が「*」で始まっているため、「どちらか」ではなく「両方に当たる日」として計算しています（cronie と Debian の cron の man ページの規則。Debian の man ページには、POSIX の決まりとは扱いが違うとあります）。cron の実装によって結果が変わることがあります。');
    }
    if (domR && sorted(p.dom.vals).some(function (d) { return d >= 29; })) w.push('29〜31日は、その日がない月には動きません（31日なら2・4・6・9・11月は動かない）。月末に動かしたいなら' + (fmt === 'eb' ? '「L」を使います。' : '、EventBridge の「L」のような書き方は crontab にありません。'));
    if (fmt === 'crontab' && /(^|[^0-9])7([^0-9]|$)/.test(p.fields[4])) w.push('曜日の 7 は日曜として読みました（0 と同じ）。');
    if (fmt === 'eb' && /\d/.test(p.fields[4].replace(/#\d/g, ''))) w.push('EventBridge の曜日の数は 1=日曜〜7=土曜です。crontab のつもりで「1-5」と書くと日〜木曜になります。MON-FRI のように英3文字で書くと取り違えません。');
    if (fmt === 'gha') {
      var mins = sorted(p.min.vals), gap = 60;
      for (var i = 1; i < mins.length; i++) gap = Math.min(gap, mins[i] - mins[i - 1]);
      if (mins.length > 1) gap = Math.min(gap, 60 - mins[mins.length - 1] + mins[0]);
      if (mins.length > 1 && gap < 5) w.push('GitHub Actions の最短の間隔は5分です。これより細かい指定は、書いたとおりには動きません。');
      w.push('GitHub Actions の schedule は混み合う時間（毎時0分など）に遅れたり、待っている実行が取りやめになったりすることがあります。0分以外の分にすると起きにくくなります。');
    }
    if (fmt === 'eb' && !yearAll(p) && sorted(p.year.vals)[p.year.vals.size - 1] < new Date().getUTCFullYear()) w.push('年の欄がすべて過去の年です。この式はもう動きません。');
    return w;
  }

  /* ---------- 組み立て（欄ごとの指定・よく使う形） ----------
     ed: { mode: 'every'|'list'|'range'|'step'|'last'|'lastW'|'nearW'|'nth'|'lastDow', vals:[…], from, to, start, every, n, w, k }
     値は書式によらず、曜日は 0=日曜〜6=土曜 */
  var MODES = {
    min: ['every', 'list', 'range', 'step'], hour: ['every', 'list', 'range', 'step'],
    dom: ['every', 'list', 'range', 'step', 'last', 'lastW', 'nearW'], mon: ['every', 'list', 'range', 'step'],
    dow: ['every', 'list', 'range', 'nth', 'lastDow'], year: ['every', 'list', 'range']
  };
  var EB_ONLY = { last: true, lastW: true, nearW: true, nth: true, lastDow: true };
  function intIn(v, lo, hi) { v = Number(v); return isFinite(v) && Math.floor(v) === v && v >= lo && v <= hi ? v : null; }
  function fieldOut(set, kind, fmt) {
    if (kind === 'dow') { var f = valField(sorted(set), 'dow'); f.star = false; return fmtDow(f, fmt, true); }
    return fmtSet(set, kind, fmt, { noStar: true });
  }
  function buildField(kind, ed, fmt) {
    ed = ed || { mode: 'every' };
    var K = KIND[kind], mode = MODES[kind].indexOf(ed.mode) >= 0 ? ed.mode : 'every';
    if (EB_ONLY[mode] && fmt !== 'eb') return { error: K.ja + 'の「' + modeLabel(mode) + '」は EventBridge だけの書き方です' };
    if (mode === 'every') return { raw: '*' };
    if (mode === 'list') {
      var v = (Array.isArray(ed.vals) ? ed.vals : []).filter(function (x) { return intIn(x, K.lo, K.hi) !== null; });
      if (!v.length) return { error: K.ja + 'の値を1つ以上選んでください（' + K.lo + '〜' + K.hi + '）' };
      if (v.length > 60) return { error: K.ja + 'の値が多すぎます' };
      return { raw: fieldOut(new Set(v), kind, fmt) };
    }
    if (mode === 'range') {
      var a = intIn(ed.from, K.lo, K.hi), b = intIn(ed.to, K.lo, K.hi);
      if (a === null || b === null) return { error: K.ja + 'の範囲は ' + K.lo + '〜' + K.hi + ' の整数で入れてください' };
      if (a > b) return { error: K.ja + 'の範囲は、はじめを終わり以下にしてください（' + a + ' > ' + b + '）' };
      if (a === b) return { raw: fieldOut(new Set([a]), kind, fmt) };
      if (kind === 'dow') return { raw: fmt === 'eb' ? WD_EN[a] + '-' + WD_EN[b] : a + '-' + b };
      return { raw: a + '-' + b };
    }
    if (mode === 'step') {
      var st = intIn(ed.start, K.lo, K.hi), ev = intIn(ed.every, 1, K.hi - K.lo);
      if (st === null) return { error: K.ja + 'の「はじめ」は ' + K.lo + '〜' + K.hi + ' の整数で入れてください' };
      if (ev === null) return { error: K.ja + 'の間隔は 1〜' + (K.hi - K.lo) + ' の整数で入れてください' };
      if (ev === 1) return { raw: st === K.lo ? '*' : st + '-' + K.hi };
      if (fmt === 'eb' || fmt === 'gha') return { raw: (st === K.lo && fmt === 'gha' ? '*' : st) + '/' + ev };
      return { raw: st === K.lo ? '*/' + ev : st + '-' + K.hi + '/' + ev };
    }
    if (mode === 'last') return { raw: 'L' };
    if (mode === 'lastW') return { raw: 'LW' };
    if (mode === 'nearW') {
      var n = intIn(ed.n, 1, 31);
      return n === null ? { error: '「近い平日」の日は 1〜31 で入れてください' } : { raw: n + 'W' };
    }
    var w = intIn(ed.w, 0, 6);
    if (w === null) return { error: '曜日を選んでください' };
    if (mode === 'lastDow') return { raw: (w + 1) + 'L' };
    var k = intIn(ed.k, 1, 5);
    return k === null ? { error: '何回目かは 1〜5 で選んでください' } : { raw: (w + 1) + '#' + k };
  }
  function modeLabel(m) {
    return { every: '毎回（*）', list: '値を選ぶ', range: '範囲', step: '間隔', last: '末日（L）', lastW: '最後の平日（LW）', nearW: '近い平日（W）', nth: '第n曜日（#）', lastDow: '最後の○曜日（L）' }[m] || m;
  }
  /* eds: { min, hour, dom, mon, dow, year } → { expr, error } */
  function buildExpr(eds, fmt) {
    var out = {}, kinds = ['min', 'hour', 'dom', 'mon', 'dow'];
    if (fmt === 'eb') kinds.push('year');
    for (var i = 0; i < kinds.length; i++) {
      var r = buildField(kinds[i], eds[kinds[i]], fmt);
      if (r.error) return { error: r.error };
      out[kinds[i]] = r.raw;
    }
    if (fmt === 'eb') {
      var domR = out.dom !== '*', dowR = out.dow !== '*';
      if (domR && dowR) return { error: 'EventBridge では日と曜日を同時に絞れません。どちらか一方を「毎回」にしてください' };
      if (dowR) out.dom = '?'; else out.dow = '?';
      return { expr: 'cron(' + [out.min, out.hour, out.dom, out.mon, out.dow, out.year].join(' ') + ')' };
    }
    return { expr: [out.min, out.hour, out.dom, out.mon, out.dow].join(' ') };
  }

  var PRESETS = ['everyMin', 'stepMin', 'hourly', 'daily', 'weekday', 'weekly', 'monthly', 'monthEnd', 'yearly', 'rate'];
  /* よく使う形から欄ごとの指定を作る。a: { n, h, m, w, d, mon, rv, ru } */
  function preset(name, a) {
    a = a || {};
    var h = intIn(a.h, 0, 23), m = intIn(a.m, 0, 59), every = { mode: 'every' };
    if (h === null) h = 9;
    if (m === null) m = 0;
    var eds = { min: { mode: 'list', vals: [m] }, hour: { mode: 'list', vals: [h] }, dom: every, mon: every, dow: every, year: every };
    switch (name) {
      case 'everyMin': eds.min = every; eds.hour = every; break;
      case 'stepMin': eds.min = { mode: 'step', start: 0, every: intIn(a.n, 1, 30) || 5 }; eds.hour = every; break;
      case 'hourly': eds.hour = every; break;
      case 'weekday': eds.dow = { mode: 'range', from: 1, to: 5 }; break;
      case 'weekly': eds.dow = { mode: 'list', vals: [intIn(a.w, 0, 6) === null ? 1 : intIn(a.w, 0, 6)] }; break;
      case 'monthly': eds.dom = { mode: 'list', vals: [intIn(a.d, 1, 31) || 1] }; break;
      case 'monthEnd': eds.dom = { mode: 'last' }; break;
      case 'yearly': eds.dom = { mode: 'list', vals: [intIn(a.d, 1, 31) || 1] }; eds.mon = { mode: 'list', vals: [intIn(a.mon, 1, 12) || 1] }; break;
      default: break; // daily
    }
    return eds;
  }
  function rateExpr(value, unit) {
    var v = intIn(value, 1, 1e6), base = { minute: 'minute', hour: 'hour', day: 'day' }[String(unit).replace(/s$/, '')];
    if (v === null || !base) return { error: 'rate() の値は 1 以上の整数、単位は分・時間・日から選んでください' };
    return { expr: 'rate(' + v + ' ' + base + (v === 1 ? '' : 's') + ')' };
  }

  /* ---------- crontab の1行 ---------- */
  /* cron は % を改行に変え、最初の % から後ろを標準入力に回す。\% だけが % のまま残る（Vixie cron・cronie） */
  function escapePercent(cmd) {
    var out = '', esc = false, count = 0;
    for (var i = 0; i < cmd.length; i++) {
      var c = cmd.charAt(i);
      if (esc) { out += c; esc = false; continue; }
      if (c === '\\') { out += c; esc = true; continue; }
      if (c === '%') { out += '\\%'; count++; continue; }
      out += c;
    }
    return { text: out, count: count };
  }
  /* crontab に書いた文字列を、cron が実際にシェルへ渡すコマンドと標準入力に分ける */
  function cronCommand(field) {
    var cmd = '', esc = false;
    for (var i = 0; i < field.length; i++) {
      var c = field.charAt(i);
      if (esc) { cmd += c === '%' ? '%' : '\\' + c; esc = false; continue; }
      if (c === '\\') { esc = true; continue; }
      if (c === '%') return { command: cmd, stdin: field.slice(i + 1).replace(/%/g, '\n') };
      cmd += c;
    }
    if (esc) cmd += '\\';
    return { command: cmd, stdin: null };
  }
  function shQuote(s) { return "'" + s.replace(/'/g, "'\\''") + "'"; }

  /* o: { exprs:[…], comment, command, user, output:'none'|'discard'|'log'|'mail', logPath, mailTo, flock, lockPath, cronTz, escape }
     戻り値 { text, notes:[…], errors:[…] } */
  function buildLine(o) {
    var notes = [], errors = [], head = [];
    var cmd = String(o.command || '').replace(/[\r\n]+/g, ' ').trim();
    if (cmd.length > LIMITS.command) { errors.push('コマンドが長すぎます（' + LIMITS.command + ' 文字まで）'); cmd = cmd.slice(0, LIMITS.command); }
    if (!cmd) { cmd = '/path/to/command'; notes.push('コマンドが空なので、仮に /path/to/command と書いています'); }
    var user = String(o.user || '').trim();
    if (o.sys) {
      if (!user) errors.push('/etc/crontab や /etc/cron.d に書くときは、実行するユーザー名が要ります');
      else if (!/^[a-z_][a-z0-9_.-]{0,31}\$?$/i.test(user)) errors.push('ユーザー名「' + user + '」に使えない文字があります');
    }
    var part = cmd;
    if (o.flock) {
      var lock = String(o.lockPath || '').trim() || '/tmp/cron-job.lock';
      if (/\s/.test(lock)) errors.push('ロックファイルのパスに空白を入れないでください');
      part = 'flock -n ' + lock + ' -c ' + shQuote(cmd);
      notes.push('flock -n は、前の回がまだロックを持っていたら待たずに終わります（重ならない）。ロックファイルはなければ作られます');
    }
    // コマンドの中に ; | & > があると、後ろに足した向け先が最後の部分にしか効かない（> は上書きされる）ので { …; } でまとめる
    var grouped = !o.flock && /[;&|>]/.test(cmd);
    if (o.output === 'discard') {
      part = (grouped ? '{ ' + cmd + '; }' : part) + ' >/dev/null 2>&1';
      notes.push('出力（標準出力とエラー）を捨てます。失敗しても気づけないので、大事な処理はログに書く形がおすすめです');
    } else if (o.output === 'log') {
      var path = String(o.logPath || '').trim() || '/var/log/cron-job.log';
      if (/\s/.test(path) || path.length > LIMITS.path) errors.push('ログファイルのパスは空白なしで書いてください');
      if (path.charAt(0) !== '/') notes.push('ログファイルは / から始まる絶対パスで書くと確実です');
      part = (grouped ? '{ ' + cmd + '; }' : part) + ' >> ' + path + ' 2>&1';
      notes.push('>> は追記です。ログが増え続けるので、logrotate などで回すことを考えてください');
    } else if (o.output === 'mail') {
      var to = String(o.mailTo || '').trim();
      if (!to) errors.push('メールの宛先を入れてください');
      else if (!/^([^\s@"]+@[^\s@"]+|[a-z_][a-z0-9_.-]*)$/i.test(to)) errors.push('メールの宛先「' + to + '」の形が正しくありません');
      head.push('MAILTO=' + (to || 'you@example.com'));
      notes.push('MAILTO は、ファイルの中でこの行より下にあるすべての行に効きます。出力があるとメールで届きます（メールを送る仕組みがサーバーに要ります）');
    }
    if (grouped && (o.output === 'discard' || o.output === 'log')) notes.push('コマンドに ; や | や & や > があるので、{ …; } でまとめてから全体の出力を向け直しました');
    var esc = escapePercent(part);
    if (o.escape !== false) {
      if (esc.count) notes.push('% を ' + esc.count + ' か所 \\% にしました。crontab では、\\ のない % でコマンドが終わり、後ろが標準入力に回ります（date +%Y%m%d などでよく起きます）');
      part = esc.text;
    } else if (esc.count) {
      var real = cronCommand(part);
      notes.push('% をそのままにしています。cron が実際に動かすのは「' + real.command + '」だけで、残りは標準入力に回ります');
    }
    if (o.cronTz) {
      head.unshift('CRON_TZ=' + o.cronTz);
      notes.push('CRON_TZ は cronie の crontab(5) にある設定で、式をそのタイムゾーンの時刻として読みます。Debian の cron の man ページでは、ユーザーごとのタイムゾーンには対応していないとあります。使う cron の man ページで確かめてください');
    }
    var lines = (o.exprs || []).map(function (e) { return e + ' ' + (o.sys && user ? user + ' ' : '') + part; });
    if (o.comment) lines.unshift('# ' + o.comment);
    return { text: head.concat(lines).join('\n'), notes: notes, errors: errors };
  }

  /* ---------- 書き出し（書式ごとの貼り付け用） ----------
     think: 式を考える時計（'jst' | 'utc'） */
  function rawExpr(parsed) {
    if (parsed.kind === 'reboot') return '@reboot';
    if (parsed.kind === 'rate') return 'rate(' + parsed.rate.value + ' ' + parsed.rate.unit + ')';
    if (parsed.macro) return parsed.macro;
    var f = parsed.spec.fields.join(' ');
    return parsed.fmt === 'eb' ? 'cron(' + f + ')' : f;
  }
  /* 考えた時計の式を、動く時計（UTC か日本時間）の式にする */
  function toClock(parsed, think, run) {
    if (think === run || parsed.kind !== 'cron') return { exact: true, exprs: [rawExpr(parsed)], reason: '' };
    var sh = shift(parsed.spec, think === 'jst' ? -JST : JST, parsed.fmt);
    return { exact: sh.exact, exprs: sh.lines.map(function (q) { return toExpr(q, parsed.fmt); }), reason: sh.reason || '' };
  }
  function clockJa(c) { return c === 'jst' ? '日本時間' : 'UTC'; }

  /* crontab：サーバーの時計に合わせた式。tzway が 'ctz' なら式はそのままにして CRON_TZ を付ける */
  function crontabExprs(parsed, think, server, tzway) {
    if (think !== server && tzway === 'ctz' && parsed.kind === 'cron') return { exact: true, exprs: [rawExpr(parsed)], reason: '', cronTz: think === 'jst' ? 'Asia/Tokyo' : 'UTC' };
    var r = toClock(parsed, think, server);
    r.cronTz = '';
    return r;
  }

  function ebSnippets(parsed, think) {
    var blocks = [], expr = rawExpr(parsed), rate = parsed.kind === 'rate';
    var tz = !rate && think === 'jst';
    blocks.push({
      title: 'EventBridge Scheduler（AWS CLI）',
      code: 'aws scheduler create-schedule --name my-schedule \\\n  --schedule-expression "' + expr + '" \\\n' + (tz ? '  --schedule-expression-timezone "Asia/Tokyo" \\\n' : '') +
        "  --flexible-time-window '{\"Mode\": \"OFF\"}' \\\n  --target '{\"RoleArn\": \"ROLE_ARN\", \"Arn\": \"TARGET_ARN\"}'",
      notes: [rate ? 'rate() は作った時刻から数えます。時間帯の指定は cron() と at() の式に効きます'
        : tz ? '--schedule-expression-timezone（API では ScheduleExpressionTimezone）に Asia/Tokyo を入れると、式を日本時間として読みます'
          : '時間帯を指定しないと、式は UTC として読まれます',
      'ROLE_ARN と TARGET_ARN は、使うロールと呼び出す先の ARN に書きかえます']
    });
    var c = toClock(parsed, think, 'utc');
    var rule = { title: 'EventBridge のルール（AWS CLI）', code: '', notes: [] };
    if (!c.exprs.length) rule.notes.push('UTC の式にできませんでした。' + c.reason);
    rule.code = c.exprs.map(function (e, i) { return 'aws events put-rule --name my-rule' + (c.exprs.length > 1 ? '-' + (i + 1) : '') + ' --schedule-expression "' + e + '"'; }).join('\n');
    rule.notes.push('公式の説明では、スケジュールされたルールはすべて UTC（UTC+0）で動きます。ルールは古い機能（legacy）とされ、EventBridge Scheduler がすすめられています');
    if (think === 'jst' && !rate) rule.notes.push(c.exact ? '日本時間の式を UTC に直しました' + (c.exprs.length > 1 ? '（日付をまたぐので ' + c.exprs.length + ' つのルールに分けています）' : '') : c.reason);
    blocks.push(rule);
    return blocks;
  }

  function ghaSnippets(parsed, think) {
    var blocks = [], expr = rawExpr(parsed);
    var common = ['schedule はリポジトリの既定のブランチにあるワークフローだけで動きます', '最短の間隔は5分です。混み合う時間には遅れることがあります'];
    if (think === 'jst') {
      blocks.push({ title: 'timezone で日本時間を指定する', code: "on:\n  schedule:\n    - cron: '" + expr + "'\n      timezone: \"Asia/Tokyo\"",
        notes: ['GitHub の説明（2026年12月に確認）では、timezone に IANA のタイムゾーン名を書けます。書かないと UTC です'].concat(common) });
      var c = toClock(parsed, 'jst', 'utc');
      blocks.push({ title: 'UTC に直した式で書く', code: "on:\n  schedule:\n" + c.exprs.map(function (e) { return "    - cron: '" + e + "'"; }).join('\n'),
        notes: [c.exact ? '日本時間の式を UTC に直しました（timezone を書かない形）' : c.reason] });
    } else {
      blocks.push({ title: 'ワークフローの on:', code: "on:\n  schedule:\n    - cron: '" + expr + "'", notes: ['timezone を書かないので UTC で動きます'].concat(common) });
    }
    return blocks;
  }

  /* ---------- 日時の表示 ---------- */
  function fmtTime(ms, offHours) {
    var x = new Date(ms + offHours * 3600e3);
    return x.getUTCFullYear() + '/' + pad(x.getUTCMonth() + 1) + '/' + pad(x.getUTCDate()) + '（' + WD_JA[x.getUTCDay()] + '）' + pad(x.getUTCHours()) + ':' + pad(x.getUTCMinutes());
  }

  var api = {
    JST: JST, WD_JA: WD_JA, WD_EN: WD_EN, FORMATS: FORMATS, MACROS: MACROS, LIMITS: LIMITS, MODES: MODES, EB_ONLY: EB_ONLY, PRESETS: PRESETS,
    clean: clean, parse: parse, parseRate: parseRate, dayMatches: dayMatches, nextRuns: nextRuns, rateRuns: rateRuns,
    nearestWeekday: nearestWeekday, lastWeekday: lastWeekday, dim: dim,
    toExpr: toExpr, convert: convert, shift: shift, describe: describe, explain: explain, warnings: warnings,
    buildField: buildField, buildExpr: buildExpr, preset: preset, rateExpr: rateExpr, modeLabel: modeLabel,
    escapePercent: escapePercent, cronCommand: cronCommand, buildLine: buildLine, fmtTime: fmtTime,
    rawExpr: rawExpr, toClock: toClock, clockJa: clockJa, crontabExprs: crontabExprs, ebSnippets: ebSnippets, ghaSnippets: ghaSnippets
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CronMaker = api;
})(typeof window !== 'undefined' ? window : this);
