/* ヨミコミ台帳のロジック。貼られた HTML から読み込み先を拾い、ホストごとの台帳と CSP を組み立てる。
   画面（app.js）からは window.Yomikomi、テストからは require で使う。
   HTML はブラウザに解釈させず（DOMParser なども使わず）、文字列のまま読む。
   DOMParser は読み込みを始めないが、Node のテストで同じ処理を確かめられるように自前の小さな字句解析にした。
   CSP・SRI の書き方の出典は guide/ の各ページと README.md に書いている */
(function (root) {
  'use strict';

  /* 中身を HTML として解釈しない要素（終わりのタグまでを文字列として読む） */
  var RAW_TEXT = { script: 1, style: 1, textarea: 1, title: 1, xmp: 1, noscript: 0 };

  /* 実行される script の type。これ以外（application/ld+json など）はデータで、CSP の対象にしない */
  var JS_TYPES = {
    '': 1, module: 1, 'text/javascript': 1, 'application/javascript': 1, 'text/ecmascript': 1,
    'application/ecmascript': 1, 'application/x-javascript': 1, 'text/jscript': 1
  };

  var DIRECTIVE_ORDER = [
    'default-src', 'script-src', 'style-src', 'style-src-attr', 'img-src', 'font-src', 'connect-src',
    'media-src', 'frame-src', 'manifest-src', 'object-src', 'base-uri', 'form-action', 'frame-ancestors'
  ];

  /* 台帳に出す種類の名前（画面とCSVで使う） */
  var KIND_LABEL = {
    'script-src': 'スクリプト', 'style-src': 'スタイル', 'img-src': '画像', 'font-src': 'フォント',
    'media-src': '音声・動画', 'frame-src': 'iframe', 'manifest-src': 'マニフェスト',
    'object-src': 'object・embed', 'form-action': 'フォームの送信先', 'base-uri': 'base 要素',
    'connect-src': '通信（fetch など）'
  };

  var ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };

  function decodeEntities(s) {
    return String(s).replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);?/gi, function (m, e) {
      if (e[0] === '#') {
        var code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        if (!isFinite(code) || code < 1 || code > 0x10ffff) return m;
        try { return String.fromCodePoint(code); } catch (err) { return m; }
      }
      var v = ENTITIES[e.toLowerCase()];
      return v === undefined ? m : v;
    });
  }

  /* 開始タグの属性を読む。s はタグ名の直後から > の手前まで */
  function parseAttrs(s) {
    var attrs = {};
    var re = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
    var m;
    while ((m = re.exec(s))) {
      var name = m[1].toLowerCase();
      if (Object.prototype.hasOwnProperty.call(attrs, name)) continue; // HTML では最初の属性が勝つ
      var raw = m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4] !== undefined ? m[4] : '';
      attrs[name] = decodeEntities(raw);
    }
    return attrs;
  }

  /* HTML を開始タグの並びにする。script・style などは text に中身を入れる。
     コメント・終わりのタグ・DOCTYPE は読み飛ばす */
  function tokenize(html) {
    var src = String(html == null ? '' : html);
    var out = [];
    var i = 0;
    var n = src.length;
    while (i < n) {
      var lt = src.indexOf('<', i);
      if (lt < 0) break;
      if (src.startsWith('<!--', lt)) {
        var endC = src.indexOf('-->', lt + 4);
        i = endC < 0 ? n : endC + 3;
        continue;
      }
      if (src[lt + 1] === '!' || src[lt + 1] === '?' || src[lt + 1] === '/') {
        var endD = src.indexOf('>', lt + 1);
        i = endD < 0 ? n : endD + 1;
        continue;
      }
      var nameM = /^<([a-zA-Z][a-zA-Z0-9:-]*)/.exec(src.slice(lt, lt + 64));
      if (!nameM) { i = lt + 1; continue; }
      var tag = nameM[1].toLowerCase();
      /* 属性値の中の > でタグを閉じないよう、引用符を数えながら終わりを探す */
      var j = lt + nameM[0].length;
      var q = '';
      for (; j < n; j++) {
        var c = src[j];
        if (q) { if (c === q) q = ''; }
        else if (c === '"' || c === "'") q = c;
        else if (c === '>') break;
      }
      var attrs = parseAttrs(src.slice(lt + nameM[0].length, j));
      var tok = { tag: tag, attrs: attrs, pos: lt };
      i = j + 1;
      if (RAW_TEXT[tag]) {
        var close = new RegExp('</' + tag + '\\s*>', 'i');
        var rest = src.slice(i);
        var cm = close.exec(rest);
        tok.text = cm ? rest.slice(0, cm.index) : rest;
        i = cm ? i + cm.index + cm[0].length : n;
      }
      out.push(tok);
    }
    return out;
  }

  /* srcset の候補から URL だけを取り出す（HTML の仕様の読み方に近い形。data: URL のカンマにも耐える） */
  function srcsetUrls(v) {
    var s = String(v || '');
    var urls = [];
    var i = 0;
    while (i < s.length) {
      while (i < s.length && /[\s,]/.test(s[i])) i++;
      if (i >= s.length) break;
      var start = i;
      while (i < s.length && !/\s/.test(s[i])) i++;
      var url = s.slice(start, i);
      if (/,$/.test(url)) {
        url = url.replace(/,+$/, '');
      } else {
        while (i < s.length && s[i] !== ',') i++; // 1x や 300w などの記述子を飛ばす
      }
      if (url) urls.push(url);
    }
    return urls;
  }

  /* CSS の中の @import と url() を拾う。@font-face の中の url() はフォント、それ以外は画像とみなす */
  function cssRefs(css) {
    var text = String(css || '').replace(/\/\*[\s\S]*?\*\//g, '');
    var refs = [];
    var importRe = /@import\s+(?:url\(\s*)?["']?([^"')\s;]+)["']?\s*\)?/gi;
    var m;
    var imported = [];
    while ((m = importRe.exec(text))) {
      refs.push({ kind: 'style-src', url: m[1] });
      imported.push([m.index, m.index + m[0].length]);
    }
    var fontRanges = [];
    var ffRe = /@font-face\s*\{[^}]*\}/gi;
    while ((m = ffRe.exec(text))) fontRanges.push([m.index, m.index + m[0].length]);
    var urlRe = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)/gi;
    while ((m = urlRe.exec(text))) {
      var at = m.index;
      if (imported.some(function (r) { return at >= r[0] && at < r[1]; })) continue;
      var u = m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3];
      if (!u || u[0] === '#') continue; // SVG のフィルターなど、同じ文書の中を指すもの
      var inFont = fontRanges.some(function (r) { return at >= r[0] && at < r[1]; });
      refs.push({ kind: inFont ? 'font-src' : 'img-src', url: u });
    }
    return refs;
  }

  /* ページの URL（任意）を読み、基準の URL にする。読めなければ null */
  function pageBase(pageUrl) {
    var s = String(pageUrl || '').trim();
    if (!s) return null;
    if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s;
    try {
      var u = new URL(s);
      if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
      return u;
    } catch (e) { return null; }
  }

  /* 読み込み先の URL を、CSP の書き方に合わせて分類する。
     ctx.page はページの URL（分からなければ null）、ctx.docBase は <base href> を解決した URL */
  function classifyUrl(raw, ctx) {
    ctx = ctx || {};
    var v = String(raw || '').trim();
    if (!v) return { type: 'empty' };
    var scheme = /^([a-z][a-z0-9+.-]*):/i.exec(v);
    if (scheme) {
      var sc = scheme[1].toLowerCase();
      if (sc === 'data' || sc === 'blob') return { type: 'scheme', source: sc + ':' };
      if (sc === 'javascript') return { type: 'javascript' };
      if (sc === 'about') return { type: 'empty' }; // about:blank の iframe などは読み込みではない
      if (sc !== 'http' && sc !== 'https') return { type: 'other', source: sc + ':' };
    }
    var against = ctx.docBase || ctx.page;
    var u;
    try {
      u = new URL(v, against ? against.href : 'https://this-page.invalid/');
    } catch (e) { return { type: 'invalid' }; }
    var isAbs = !!scheme || /^\/\//.test(v) || !!ctx.docBase;
    var origin = u.protocol + '//' + u.host;
    if (ctx.page && origin === ctx.page.protocol + '//' + ctx.page.host) return { type: 'self', url: u.href };
    if (!isAbs) return { type: 'self', url: ctx.page ? u.href : v };
    return { type: 'external', origin: origin, host: u.hostname, insecure: u.protocol === 'http:', url: u.href };
  }

  /* 貼られた HTML から読み込み先と、インラインの script・style・属性を拾う */
  function extract(html, opts) {
    opts = opts || {};
    var toks = tokenize(html);
    var base = pageBase(opts.pageUrl);
    var refs = [];
    var inline = { scripts: [], styles: [], handlers: [], styleAttrs: [], jsUrls: 0, dataScripts: 0 };
    var notes = { preconnect: [], unknownType: 0 };

    /* <base href> は後の相対 URL の基準を変える。最初の1つだけが効く。
       相対の base はページの URL が分かるときだけ解決できる */
    var docBase = null;
    for (var b = 0; b < toks.length; b++) {
      if (toks[b].tag === 'base' && toks[b].attrs.href) {
        var bh = toks[b].attrs.href.trim();
        refs.push({ kind: 'base-uri', url: bh, tag: 'base', attr: 'href' });
        if (base || /^(https?:)?\/\//i.test(bh)) {
          try {
            var bu = new URL(bh, base ? base.href : 'https://this-page.invalid/');
            if (/^https?:$/.test(bu.protocol)) docBase = bu;
          } catch (e) {}
        }
        break;
      }
    }
    var ctx = { page: base, docBase: docBase };

    function add(kind, url, tok, attr) {
      refs.push({ kind: kind, url: url, tag: tok.tag, attr: attr });
    }

    toks.forEach(function (t) {
      var a = t.attrs;
      Object.keys(a).forEach(function (k) {
        if (/^on[a-z]+$/.test(k) && a[k].trim()) inline.handlers.push({ tag: t.tag, attr: k, value: a[k] });
      });
      if (a.style !== undefined && a.style.trim()) {
        inline.styleAttrs.push({ tag: t.tag, value: a.style });
        cssRefs(a.style).forEach(function (r) { add(r.kind, r.url, t, 'style'); });
      }
      if (a.href && /^\s*javascript:/i.test(a.href)) inline.jsUrls++;
      switch (t.tag) {
        case 'script': {
          var type = String(a.type || '').trim().toLowerCase();
          var isJs = Object.prototype.hasOwnProperty.call(JS_TYPES, type);
          if (!isJs) {
            if (type === 'importmap' || type === 'speculationrules') isJs = true;
            else { notes.unknownType++; if (!a.src) inline.dataScripts++; break; }
          }
          if (a.src) add('script-src', a.src, t, 'src');
          else if (t.text !== undefined && t.text.length) inline.scripts.push(t.text);
          break;
        }
        case 'style':
          if (t.text) {
            inline.styles.push(t.text);
            cssRefs(t.text).forEach(function (r) { add(r.kind, r.url, t, r.kind === 'style-src' ? '@import' : 'url()'); });
          }
          break;
        case 'link': {
          var rel = ' ' + String(a.rel || '').toLowerCase().split(/\s+/).join(' ') + ' ';
          var href = a.href;
          if (!href) break;
          if (rel.indexOf(' stylesheet ') >= 0) add('style-src', href, t, 'href');
          else if (/ (icon|apple-touch-icon|apple-touch-icon-precomposed|mask-icon) /.test(rel)) add('img-src', href, t, 'href');
          else if (rel.indexOf(' manifest ') >= 0) add('manifest-src', href, t, 'href');
          else if (rel.indexOf(' modulepreload ') >= 0) add('script-src', href, t, 'href');
          else if (rel.indexOf(' preload ') >= 0) {
            var as = String(a.as || '').toLowerCase();
            var map = { script: 'script-src', style: 'style-src', font: 'font-src', image: 'img-src', fetch: 'connect-src', audio: 'media-src', video: 'media-src', track: 'media-src', document: 'frame-src' };
            if (map[as]) add(map[as], href, t, 'href');
          } else if (/ (preconnect|dns-prefetch) /.test(rel)) notes.preconnect.push(href);
          break;
        }
        case 'img':
          if (a.src) add('img-src', a.src, t, 'src');
          if (a.srcset) srcsetUrls(a.srcset).forEach(function (u) { add('img-src', u, t, 'srcset'); });
          break;
        case 'input':
          if (String(a.type || '').toLowerCase() === 'image' && a.src) add('img-src', a.src, t, 'src');
          if (a.formaction) add('form-action', a.formaction, t, 'formaction');
          break;
        case 'button':
          if (a.formaction) add('form-action', a.formaction, t, 'formaction');
          break;
        case 'source':
          /* picture の中の source は srcset、video・audio の中の source は src を持つ */
          if (a.srcset) srcsetUrls(a.srcset).forEach(function (u) { add('img-src', u, t, 'srcset'); });
          if (a.src) add('media-src', a.src, t, 'src');
          break;
        case 'video':
        case 'audio':
          if (a.src) add('media-src', a.src, t, 'src');
          if (a.poster) add('img-src', a.poster, t, 'poster');
          break;
        case 'track':
          if (a.src) add('media-src', a.src, t, 'src');
          break;
        case 'iframe':
        case 'frame':
          if (a.src) add('frame-src', a.src, t, 'src');
          break;
        case 'object':
          if (a.data) add('object-src', a.data, t, 'data');
          break;
        case 'embed':
          if (a.src) add('object-src', a.src, t, 'src');
          break;
        case 'form':
          if (a.action) add('form-action', a.action, t, 'action');
          break;
      }
    });

    var items = [];
    var warnings = [];
    refs.forEach(function (r) {
      var c = r.kind === 'base-uri' ? classifyUrl(r.url, { page: base }) : classifyUrl(r.url, ctx);
      if (c.type === 'empty' || c.type === 'javascript') return;
      if (c.type === 'invalid') { warnings.push({ code: 'invalid', text: r.url }); return; }
      items.push({ kind: r.kind, tag: r.tag, attr: r.attr, url: r.url, cls: c });
    });
    return { base: base ? base.protocol + '//' + base.host : '', items: items, inline: inline, notes: notes, warnings: warnings };
  }

  /* ホストごとにまとめた台帳。同じ読み込み先（オリジン）は1行にし、種類と件数を数える */
  function ledger(ex) {
    var map = {};
    var rows = [];
    ex.items.forEach(function (it) {
      var c = it.cls;
      var key = c.type === 'external' ? c.origin : c.type === 'self' ? "'self'" : c.source;
      if (!map[key]) {
        map[key] = { key: key, type: c.type, host: c.host || '', insecure: !!c.insecure, kinds: [], count: 0, examples: [] };
        rows.push(map[key]);
      }
      var row = map[key];
      row.count++;
      if (row.kinds.indexOf(it.kind) < 0) row.kinds.push(it.kind);
      var ex1 = '<' + it.tag + ' ' + it.attr + '> ' + (c.url || it.url);
      if (row.examples.length < 3 && row.examples.indexOf(ex1) < 0) row.examples.push(ex1);
    });
    var rank = { external: 0, scheme: 1, other: 1, self: 2 };
    rows.sort(function (a, b) {
      return (rank[a.type] - rank[b.type]) || (b.count - a.count) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
    });
    rows.forEach(function (r) {
      r.kinds.sort(function (a, b) { return DIRECTIVE_ORDER.indexOf(a) - DIRECTIVE_ORDER.indexOf(b); });
    });
    return rows;
  }

  /* 報告先の URL。https の絶対 URL だけを受け付ける（設定ファイルの引用符や区切りを壊さないように） */
  function cleanReportUrl(v) {
    var s = String(v || '').trim();
    if (!s) return '';
    if (/["'\s;,\\<>`]/.test(s)) return null;
    try {
      var u = new URL(s);
      return u.protocol === 'https:' ? u.href : null;
    } catch (e) { return null; }
  }

  function pushUnique(list, v) { if (list.indexOf(v) < 0) list.push(v); }

  /* CSP の指令を組み立てる。
     opts.hashes: { script: ['sha256-...'], style: [...] }（インラインの中身の hash。画面で計算して渡す）
     opts.allowStyleAttr: style 属性を許すか / opts.reportUrl: 報告先 / opts.forMeta: meta 要素向けか */
  function buildPolicy(ex, opts) {
    opts = opts || {};
    var d = {};
    var set = function (k) { if (!d[k]) d[k] = []; return d[k]; };
    set('default-src').push("'self'");
    ['script-src', 'style-src', 'img-src', 'font-src', 'connect-src'].forEach(function (k) { set(k).push("'self'"); });
    ex.items.forEach(function (it) {
      var c = it.cls;
      var list = set(it.kind);
      if (!list.length) list.push("'self'");
      if (c.type === 'external') pushUnique(list, c.origin);
      else if (c.type === 'scheme' || c.type === 'other') pushUnique(list, c.source);
    });
    if (!d['object-src']) d['object-src'] = ["'none'"];
    if (!d['base-uri']) d['base-uri'] = ["'self'"];
    if (!d['form-action']) d['form-action'] = ["'self'"];
    var h = opts.hashes || {};
    (h.script || []).forEach(function (x) { pushUnique(d['script-src'], "'" + x + "'"); });
    (h.style || []).forEach(function (x) { pushUnique(d['style-src'], "'" + x + "'"); });
    if (opts.allowStyleAttr && ex.inline.styleAttrs.length) d['style-src-attr'] = ["'unsafe-inline'"];
    if (!opts.forMeta) d['frame-ancestors'] = ["'self'"];
    var out = [];
    DIRECTIVE_ORDER.forEach(function (k) { if (d[k]) out.push([k, d[k].slice()]); });
    var rep = opts.forMeta ? '' : cleanReportUrl(opts.reportUrl);
    if (rep) {
      out.push(['report-uri', [rep]]);
      out.push(['report-to', ['csp-endpoint']]);
    }
    return out;
  }

  function policyString(dirs) {
    return dirs.map(function (p) { return p[0] + ' ' + p[1].join(' '); }).join('; ');
  }

  /* サーバーごとの書き出し。mode は 'report'（Report-Only）か 'enforce' */
  function headerName(mode) {
    return mode === 'enforce' ? 'Content-Security-Policy' : 'Content-Security-Policy-Report-Only';
  }

  function reportingHeader(reportUrl) {
    var r = cleanReportUrl(reportUrl);
    return r ? 'csp-endpoint="' + r + '"' : '';
  }

  function toNginx(policy, mode, reportUrl) {
    var lines = [];
    var rh = reportingHeader(reportUrl);
    if (rh) lines.push("add_header Reporting-Endpoints '" + rh + "' always;");
    lines.push('add_header ' + headerName(mode) + ' "' + policy + '" always;');
    return lines.join('\n');
  }

  function toApache(policy, mode, reportUrl) {
    var lines = [];
    var rh = reportingHeader(reportUrl);
    if (rh) lines.push("Header always set Reporting-Endpoints '" + rh + "'");
    lines.push('Header always set ' + headerName(mode) + ' "' + policy + '"');
    return lines.join('\n');
  }

  function toCloudflare(policy, mode, reportUrl) {
    var lines = ['/*'];
    var rh = reportingHeader(reportUrl);
    if (rh) lines.push('  Reporting-Endpoints: ' + rh);
    lines.push('  ' + headerName(mode) + ': ' + policy);
    return lines.join('\n');
  }

  /* CloudFront のレスポンスヘッダーポリシー（ResponseHeadersPolicyConfig）の JSON。
     Report-Only はセキュリティヘッダーの項目にないので、カスタムヘッダーとして足す */
  function toCloudFront(policy, mode, reportUrl, name) {
    var cfg = { Name: name || 'csp-from-yomikomi-daicho' };
    var custom = [];
    var rh = reportingHeader(reportUrl);
    if (rh) custom.push({ Header: 'Reporting-Endpoints', Value: rh, Override: true });
    if (mode === 'enforce') {
      cfg.SecurityHeadersConfig = { ContentSecurityPolicy: { ContentSecurityPolicy: policy, Override: true } };
    } else {
      custom.push({ Header: 'Content-Security-Policy-Report-Only', Value: policy, Override: true });
    }
    if (custom.length) cfg.CustomHeadersConfig = { Quantity: custom.length, Items: custom };
    return JSON.stringify(cfg, null, 2);
  }

  function escAttr(s) {
    return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  /* meta 要素は Report-Only を使えないため、常に強制の Content-Security-Policy になる */
  function toMeta(policy) {
    return '<meta http-equiv="Content-Security-Policy" content="' + escAttr(policy) + '">';
  }

  /* 外部送信の一覧の下書き（CSV）。Excel で文字化けしないよう、画面側で先頭に BOM を付ける */
  var CSV_HEAD = ['送信先のホスト', '種類', '件数', '送信先の事業者名', '送信される情報', '利用目的', 'オプトアウトの方法', 'メモ'];

  function csvCell(v) {
    var s = String(v == null ? '' : v);
    /* 表計算ソフトが式として読まないよう、= + - @ で始まる値の前に ' を付ける */
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function toCsv(rows, notes) {
    notes = notes || {};
    var lines = [CSV_HEAD.map(csvCell).join(',')];
    rows.filter(function (r) { return r.type === 'external'; }).forEach(function (r) {
      var n = notes[r.key] || {};
      lines.push([
        r.key,
        r.kinds.map(function (k) { return KIND_LABEL[k] || k; }).join('・'),
        r.count, n.company || '', n.info || '', n.purpose || '', n.optout || '', n.memo || ''
      ].map(csvCell).join(','));
    });
    return lines.join('\r\n') + '\r\n';
  }

  /* 保存してある外部送信のメモを、形を確かめてから使う */
  function sanitizeNotes(v) {
    var out = {};
    if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
    Object.keys(v).slice(0, 500).forEach(function (k) {
      var n = v[k];
      if (!/^https?:\/\/[^\s]+$/.test(k) || !n || typeof n !== 'object') return;
      var o = {};
      ['company', 'info', 'purpose', 'optout', 'memo'].forEach(function (f) {
        if (typeof n[f] === 'string') o[f] = n[f].slice(0, 500);
      });
      out[k] = o;
    });
    return out;
  }

  /* ハッシュ。SRI と CSP の hash はどちらも「アルゴリズム名-ダイジェストの base64」 */
  function toBase64(buf) {
    var bytes = new Uint8Array(buf);
    var bin = '';
    for (var i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(bin);
  }

  var ALG = { sha256: 'SHA-256', sha384: 'SHA-384', sha512: 'SHA-512' };

  function digest(alg, data) {
    /* crypto.subtle は https か localhost でしか使えない。使えなければ失敗の Promise を返す */
    if (typeof crypto === 'undefined' || !crypto.subtle || !ALG[alg]) return Promise.reject(new Error('digest unavailable'));
    var bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
    return crypto.subtle.digest(ALG[alg], bytes).then(function (buf) { return alg + '-' + toBase64(buf); });
  }

  /* SRI の integrity の値（ファイルの中身の bytes から） */
  function sri(bytes, alg) { return digest(alg || 'sha384', bytes); }

  /* CSP の hash-source（インラインの script・style の中身の文字列から。UTF-8 にしてから計算する） */
  function cspHash(text, alg) { return digest(alg || 'sha256', String(text)); }

  /* SRI を付けたタグの例。別オリジンから読むなら crossorigin が要る */
  function sriTag(kind, url, integrity) {
    var u = String(url || '').trim() || (kind === 'style' ? 'style.css' : 'script.js');
    var cross = /^(https?:)?\/\//i.test(u) ? ' crossorigin="anonymous"' : '';
    if (kind === 'style') return '<link rel="stylesheet" href="' + escAttr(u) + '" integrity="' + integrity + '"' + cross + '>';
    return '<script src="' + escAttr(u) + '" integrity="' + integrity + '"' + cross + '></script>';
  }

  var api = {
    DIRECTIVE_ORDER: DIRECTIVE_ORDER, KIND_LABEL: KIND_LABEL, CSV_HEAD: CSV_HEAD,
    decodeEntities: decodeEntities, parseAttrs: parseAttrs, tokenize: tokenize, srcsetUrls: srcsetUrls, cssRefs: cssRefs,
    pageBase: pageBase, classifyUrl: classifyUrl, extract: extract, ledger: ledger, cleanReportUrl: cleanReportUrl,
    buildPolicy: buildPolicy, policyString: policyString, headerName: headerName,
    toNginx: toNginx, toApache: toApache, toCloudflare: toCloudflare, toCloudFront: toCloudFront, toMeta: toMeta,
    csvCell: csvCell, toCsv: toCsv, sanitizeNotes: sanitizeNotes,
    toBase64: toBase64, sri: sri, cspHash: cspHash, sriTag: sriTag
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Yomikomi = api;
})(typeof window !== 'undefined' ? window : this);
