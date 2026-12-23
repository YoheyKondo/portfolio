/* ヒモチ計の読み取りと計算：レスポンスヘッダーを読み、ブラウザと CDN それぞれで
   何秒新鮮に扱われ、いつ古いまま返され、いつ再検証されるかを求める（RFC 9111・RFC 5861 をもとにした目安） */
(function (root) {
'use strict';

const MAX_CHARS = 30000;
/* 明示の期限がなくても「見込み」でキャッシュしてよいステータス（RFC 9110 15.1） */
const HEURISTIC_STATUS = [200, 203, 204, 206, 300, 301, 308, 404, 405, 410, 414, 501];
/* delta-seconds の上限。これより大きい値は 2^31 として扱う（RFC 9111 1.2.2） */
const DELTA_MAX = 2147483648;
const YEAR = 31536000;

const RESPONSE_DIRECTIVES = ['max-age', 's-maxage', 'no-cache', 'no-store', 'private', 'public', 'must-revalidate', 'proxy-revalidate', 'immutable', 'stale-while-revalidate', 'stale-if-error', 'no-transform', 'must-understand'];
const REQUEST_ONLY = ['max-stale', 'min-fresh', 'only-if-cached'];
const SECONDS_DIRECTIVES = ['max-age', 's-maxage', 'stale-while-revalidate', 'stale-if-error'];
/* よくある書き間違い → 正しい名前 */
const TYPOS = {
  'maxage': 'max-age', 'max_age': 'max-age', 'max-ages': 'max-age', 'maxage-': 'max-age',
  'smaxage': 's-maxage', 's-max-age': 's-maxage', 's_maxage': 's-maxage', 'smax-age': 's-maxage',
  'nocache': 'no-cache', 'no_cache': 'no-cache', 'nostore': 'no-store', 'no_store': 'no-store',
  'mustrevalidate': 'must-revalidate', 'must_revalidate': 'must-revalidate',
  'stale-while-revalidation': 'stale-while-revalidate', 'stalewhilerevalidate': 'stale-while-revalidate', 'stale_while_revalidate': 'stale-while-revalidate',
  'stale-if-errors': 'stale-if-error', 'staleiferror': 'stale-if-error',
  'immutible': 'immutable', 'imutable': 'immutable', 'privat': 'private', 'pubilc': 'public'
};
const KNOWN_HEADERS = ['cache-control', 'cdn-cache-control', 'surrogate-control', 'expires', 'etag', 'last-modified', 'age', 'vary', 'set-cookie', 'date', 'pragma', 'content-type', 'status'];

/* ---------- ヘッダーの読み取り ---------- */

/* curl -I・curl -v・ブラウザの開発者ツールなどから貼ったヘッダーを読む。
   リダイレクトで応答が複数あるときは最後の応答を使う */
function parseHeaders(text) {
  const src = String(text || '').slice(0, MAX_CHARS).replace(/\r\n?/g, '\n');
  const lines = src.split('\n');
  let blocks = [];
  let cur = newBlock();
  function newBlock() { return {status: null, headers: {}, order: []}; }
  function add(name, value) {
    const n = name.toLowerCase();
    if (!cur.headers[n]) { cur.headers[n] = []; cur.order.push(n); }
    cur.headers[n].push(value.trim());
  }
  let lastName = null, ignored = 0, sawHeader = false;
  for (let k = 0; k < lines.length; k++) {
    let line = lines[k];
    if (/^\s*>/.test(line) || /^\s*\*/.test(line)) { lastName = null; continue; }  // curl -v のリクエスト行・情報行
    line = line.replace(/^\s*<\s?/, '');
    if (!line.trim()) { lastName = null; continue; }
    const st = line.match(/^\s*HTTP\/[\d.]+\s+(\d{3})\b/i) || line.match(/^\s*:status:?\s*(\d{3})\b/i);
    if (st) {
      if (cur.order.length || cur.status !== null) blocks.push(cur);
      cur = newBlock(); cur.status = Number(st[1]); lastName = null; continue;
    }
    if (/^[ \t]/.test(line) && lastName && cur.headers[lastName]) {  // 折り返された行（古い書き方）
      const a = cur.headers[lastName]; a[a.length - 1] += ' ' + line.trim(); continue;
    }
    const m = line.match(/^\s*([A-Za-z0-9!#$%&'*+.^_`|~-]+)\s*:\s?(.*)$/);
    if (m) { add(m[1], m[2]); lastName = m[1].toLowerCase(); sawHeader = true; continue; }
    /* 開発者ツールの「名前」「値」が行を分けて並ぶ形 */
    const bare = line.trim().toLowerCase();
    if (KNOWN_HEADERS.includes(bare) && k + 1 < lines.length && lines[k + 1].trim() && !/:/.test(lines[k + 1].split(' ')[0] || '')) {
      add(bare, lines[k + 1]); lastName = bare; sawHeader = true; k++; continue;
    }
    ignored++;
  }
  blocks.push(cur);
  blocks = blocks.filter(b => b.order.length || b.status !== null);
  let last = blocks.length ? blocks[blocks.length - 1] : newBlock();
  let bareValue = false;
  /* ヘッダー名を付けずに Cache-Control の値だけを貼ったとき */
  if (!sawHeader && ignored > 0) {
    const t = src.trim();
    if (t && t.split('\n').length <= 3) {
      const cc = parseCacheControl([t.replace(/\n/g, ', ')]);
      if (cc.list.some(d => RESPONSE_DIRECTIVES.includes(d.name))) {
        last = newBlock(); last.headers['cache-control'] = [t.replace(/\n/g, ', ')]; last.order.push('cache-control');
        blocks = [last]; ignored = 0; bareValue = true;
      }
    }
  }
  return {status: last.status, headers: last.headers, order: last.order, responses: blocks.length, ignored, bareValue};
}

function headerValue(h, name) {
  const v = h.headers[name];
  return v && v.length ? v.join(', ') : null;
}

/* ---------- Cache-Control ---------- */

/* カンマで区切る。引用符の中のカンマでは区切らない */
function splitList(s) {
  const out = [];
  let buf = '', q = false;
  for (let k = 0; k < s.length; k++) {
    const c = s[k];
    if (c === '"' && s[k - 1] !== '\\') q = !q;
    if (c === ',' && !q) { out.push(buf); buf = ''; } else buf += c;
  }
  out.push(buf);
  return out.map(x => x.trim()).filter(Boolean);
}

function parseCacheControl(values) {
  const list = [], issues = [], map = {};
  const joined = (values || []).filter(v => v !== null && v !== undefined).join(', ');
  for (const part of splitList(joined)) {
    const m = part.match(/^([^=\s]+)\s*(?:=\s*(.*))?$/);
    if (!m) { issues.push({type: 'syntax', raw: part}); continue; }
    const name = m[1].toLowerCase();
    let value = m[2] === undefined ? null : m[2].trim();
    let quoted = false;
    if (value !== null && /^".*"$/.test(value)) { value = value.slice(1, -1); quoted = true; }
    const d = {name, value, raw: part, seconds: null};
    if (SECONDS_DIRECTIVES.includes(name)) {
      if (value !== null && /^\d+$/.test(value)) d.seconds = Math.min(Number(value), DELTA_MAX);
      else issues.push({type: 'number', name, raw: part});
      if (quoted) issues.push({type: 'quoted', name, raw: part});
    }
    if (map[name]) issues.push({type: 'duplicate', name, raw: part});
    else map[name] = d;
    if (TYPOS[name]) issues.push({type: 'typo', name, suggest: TYPOS[name], raw: part});
    else if (REQUEST_ONLY.includes(name)) issues.push({type: 'request', name, raw: part});
    else if (!RESPONSE_DIRECTIVES.includes(name)) issues.push({type: 'unknown', name, raw: part});
    list.push(d);
  }
  const has = n => Object.prototype.hasOwnProperty.call(map, n);
  /* 秒数の指定は、最初に出てきた値を使う。読めない値はすでに古いとみなす（RFC 9111 4.2.1・5.2） */
  const sec = n => has(n) ? (map[n].seconds === null ? 0 : map[n].seconds) : null;
  return {
    list, issues, map, has, sec,
    noCacheFields: has('no-cache') && map['no-cache'].value ? map['no-cache'].value.split(',').map(x => x.trim().toLowerCase()).filter(Boolean) : null,
    privateFields: has('private') && map['private'].value ? map['private'].value.split(',').map(x => x.trim().toLowerCase()).filter(Boolean) : null
  };
}

/* ---------- 日付 ---------- */

/* HTTP の日付（IMF-fixdate・RFC 850・asctime）を読む。読めなければ null */
function parseDate(s) {
  if (!s) return null;
  const t = String(s).trim();
  if (!/[A-Za-z]{3}/.test(t) || !/\d{1,2}:\d{2}:\d{2}/.test(t)) return null;
  let ms = Date.parse(/GMT|UTC|[+-]\d{4}$/.test(t) ? t : t + ' GMT');
  if (Number.isNaN(ms)) {
    const m = t.match(/^\w+,\s*(\d{1,2})-(\w{3})-(\d{2})\s+(\d{2}:\d{2}:\d{2})/);  // RFC 850
    if (m) ms = Date.parse(m[1] + ' ' + m[2] + ' ' + (Number(m[3]) < 70 ? '20' : '19') + m[3] + ' ' + m[4] + ' GMT');
  }
  return Number.isNaN(ms) ? null : ms;
}

/* ---------- 種類の見分け ---------- */

const KIND_JA = {html: 'HTML ページ', hashed: 'ハッシュ付きの JS・CSS', static: 'JS・CSS・フォント', image: '画像', 'api-private': 'API（人ごとの内容）', 'api-public': 'API（誰でも同じ内容）', other: 'そのほか'};
function detectKind(h) {
  const ct = (headerValue(h, 'content-type') || '').toLowerCase();
  if (/text\/html|application\/xhtml/.test(ct)) return 'html';
  if (/^image\//.test(ct)) return 'image';
  if (/json|xml(?!.*svg)/.test(ct)) return 'api-public';
  if (/javascript|ecmascript|text\/css|font\/|woff/.test(ct)) return 'static';
  return 'other';
}

/* ---------- 1つの層の計算 ---------- */

/* shared: 共有キャッシュ（CDN）として計算するか。strict: s-maxage・proxy-revalidate があると古い配信を止める実装として計算するか */
function layer(cc, base, shared, strict) {
  const r = {stored: true, why: null, lifetime: 0, src: 'none', stale: 0, staleWhy: null, sie: 0, after: base.validator ? 'revalidate' : 'refetch', noCache: false, immutable: cc.has('immutable')};
  if (cc.has('no-store')) { r.stored = false; r.why = 'no-store'; return r; }
  if (shared && cc.has('private') && !cc.privateFields) { r.stored = false; r.why = 'private'; return r; }
  if (shared && cc.sec('s-maxage') !== null) { r.lifetime = cc.sec('s-maxage'); r.src = 's-maxage'; }
  else if (cc.sec('max-age') !== null) { r.lifetime = cc.sec('max-age'); r.src = 'max-age'; }
  else if (base.expires.present) {
    if (base.expires.ms === null) { r.lifetime = 0; r.src = 'expires-invalid'; }
    else { r.lifetime = Math.max(0, Math.floor((base.expires.ms - base.dateMs) / 1000)); r.src = 'expires'; }
  } else if (base.lastModified !== null && base.dateKnown && (HEURISTIC_STATUS.includes(base.status) || cc.has('public'))) {
    r.lifetime = Math.max(0, Math.floor((base.dateMs - base.lastModified) / 10000));  // 経過の 10%
    r.src = 'heuristic';
  }
  if (cc.has('no-cache') && !cc.noCacheFields) { r.noCache = true; r.lifetime = 0; }
  const swr = cc.sec('stale-while-revalidate') || 0;
  const mustRevalidate = cc.has('must-revalidate') || (shared && cc.has('proxy-revalidate'));
  if (swr > 0) {
    if (r.noCache) r.staleWhy = 'no-cache';
    else if (mustRevalidate) r.staleWhy = cc.has('must-revalidate') ? 'must-revalidate' : 'proxy-revalidate';
    else if (strict && cc.has('s-maxage')) r.staleWhy = 's-maxage';
    else r.stale = swr;
  }
  r.sie = (!r.noCache && !mustRevalidate) ? (cc.sec('stale-if-error') || 0) : 0;
  return r;
}

/* ---------- 診断 ---------- */

function analyze(text, opts) {
  const o = opts || {};
  const h = parseHeaders(text);
  if (!h.order.length) return {ok: false, error: h.responses ? 'ヘッダーが見つかりません。「名前: 値」の行を貼ってください' : 'ヘッダーを貼ってください'};
  const nowMs = typeof o.now === 'number' ? o.now : Date.now();
  const cc = parseCacheControl(h.headers['cache-control'] || []);
  const cdnRaw = h.headers['cdn-cache-control'];
  const cdnCc = cdnRaw ? parseCacheControl(cdnRaw) : cc;
  const dateMs = parseDate(headerValue(h, 'date'));
  const expRaw = h.headers.expires ? h.headers.expires[0] : null;
  const ageRaw = h.headers.age ? h.headers.age[0] : null;
  const ageOk = ageRaw !== null && /^\d+$/.test(ageRaw.trim());
  const age = ageOk ? Math.min(Number(ageRaw.trim()), DELTA_MAX) : 0;
  const etag = headerValue(h, 'etag');
  const lmRaw = headerValue(h, 'last-modified');
  const varyList = splitList(headerValue(h, 'vary') || '').map(v => v.toLowerCase());
  const setCookie = h.headers['set-cookie'] || [];
  const status = h.status || 200;
  const base = {
    status,
    dateMs: dateMs === null ? nowMs : dateMs,
    dateKnown: dateMs !== null,
    expires: {present: expRaw !== null, ms: parseDate(expRaw)},
    lastModified: parseDate(lmRaw),
    validator: !!(etag || parseDate(lmRaw) !== null),
    varyStar: varyList.includes('*')
  };
  const kind = o.kind && o.kind !== 'auto' && KIND_JA[o.kind] ? o.kind : detectKind(h);
  const useCdn = o.layer !== 'none';

  const lanes = [];
  const add = (id, label, r) => { r.id = id; r.label = label; r.remaining = r.stored ? r.lifetime - age : null; lanes.push(r); return r; };
  const br = add('browser', 'ブラウザ', layer(cc, base, false, false));
  let cdn = null, strict = null;
  if (useCdn) {
    cdn = add('cdn', 'CDN（汎用の解釈）', layer(cdnCc, base, true, false));
    const s = layer(cdnCc, base, true, true);
    if (s.stale !== cdn.stale) strict = add('cdn-strict', 'CDN（s-maxage があると古い配信を止める実装）', s);
  }

  const warnings = buildWarnings({h, cc, cdnCc, cdnRaw, base, age, ageRaw, ageOk, etag, lmRaw, varyList, setCookie, status, kind, br, cdn, strict, useCdn});
  const order = {bad: 0, mid: 1, info: 2, good: 3};
  warnings.sort((a, b) => order[a.sev] - order[b.sev]);

  return {
    ok: true, parsed: h, status, kind, kindDetected: detectKind(h), cacheControl: headerValue(h, 'cache-control'),
    cdnCacheControl: cdnRaw ? cdnRaw.join(', ') : null,
    age, lanes, warnings, headline: headline(lanes, age),
    range: autoRange(lanes, age)
  };
}

/* ---------- 警告 ---------- */

function buildWarnings(x) {
  const W = [];
  const w = (sev, code, title, body) => W.push({sev, code, title, body});
  const {cc, cdnCc, base, age, setCookie, varyList, kind, br, cdn, strict, useCdn, etag} = x;
  const sharedStores = useCdn ? cdn.stored : (!cc.has('private') && !cc.has('no-store'));

  if (!x.h.headers['cache-control'] && !x.h.headers.expires) {
    if (base.lastModified !== null && base.dateKnown && br.src === 'heuristic') {
      w('mid', 'heuristic', 'Cache-Control がないので、見込みでキャッシュされます', 'Last-Modified から Date までの経過（' + fmtDur(Math.floor((base.dateMs - base.lastModified) / 1000)) + '）の 1 割ほど、つまり約 ' + fmtDur(br.lifetime) + ' を、ブラウザや CDN が自分で決めて新鮮とみなすことがあります。意図した時間があるなら Cache-Control で書いてください。');
    } else w('info', 'none', 'キャッシュの指定がありません', 'Cache-Control も Expires もないので、多くのキャッシュは保存しても使う前に確認するか、保存しません。CDN では管理画面の既定の時間が使われることがあります。');
  }
  for (const is of cc.issues.concat(x.cdnRaw ? cdnCc.issues.map(i => Object.assign({cdn: true}, i)) : [])) {
    const where = is.cdn ? 'CDN-Cache-Control の ' : '';
    if (is.type === 'typo') w('bad', 'typo', where + '「' + is.name + '」は「' + is.suggest + '」の書き間違いかもしれません', '知らない名前の指定は、キャッシュに無視されます。この指定は効いていません。');
    else if (is.type === 'number') w('bad', 'number', where + is.name + ' の値が秒数として読めません', '「' + is.raw + '」は 0 以上の整数（秒）で書きます。読めない値は、すでに古い（0 秒）として扱われます。');
    else if (is.type === 'quoted') w('mid', 'quoted', where + is.name + ' の値を引用符で囲んでいます', '仕様では秒数を引用符で囲みません。読めるキャッシュもありますが、無視されることがあります。');
    else if (is.type === 'duplicate') w('mid', 'duplicate', where + is.name + ' が2回あります', '最初の値を使うキャッシュと、古いとみなすキャッシュがあります。1つにまとめてください（ここでは最初の値で計算しています）。');
    else if (is.type === 'request') w('mid', 'request', where + is.name + ' はリクエスト用の指定です', 'レスポンスに書いても意味がありません。');
    else if (is.type === 'unknown') w('info', 'unknown', where + '「' + is.name + '」は一般的な指定ではありません', '知らない指定はキャッシュに無視されます。特定のサービス向けの指定なら問題ありません。');
    else w('mid', 'syntax', where + '読めない部分があります', '「' + is.raw + '」');
  }
  if (cc.has('no-store') && cc.has('no-cache')) w('info', 'both', 'no-store と no-cache が両方あります', 'no-store が優先され、どこにも保存されません。保存させたくないなら no-store だけで足ります。「保存してよいが毎回確認する」が目的なら no-store を外してください。');
  else if (cc.has('no-store') && (cc.has('max-age') || cc.has('s-maxage') || cc.has('public'))) w('mid', 'store-conflict', 'no-store と、保存を前提にした指定がまじっています', 'no-store があると max-age・s-maxage・public は意味を持ちません。どちらの意図かを決めて片方にしてください。');
  if (cc.has('no-cache') && !cc.noCacheFields && (cc.sec('max-age') || 0) > 0) w('info', 'nocache-maxage', 'no-cache があるので、max-age の間も毎回確認します', 'no-cache は「保存してよいが、使う前に毎回オリジンに確認する」という意味です。max-age の時間だけ確認なしで使わせたいなら no-cache を外します。');
  if (cc.noCacheFields) w('info', 'nocache-field', 'no-cache に項目名（' + cc.noCacheFields.join(', ') + '）が付いています', 'その項目を外せば確認なしで使ってよい、という意味です。対応していないキャッシュでは、ただの no-cache として毎回確認になることがあります。');
  if (cc.has('private') && cc.has('s-maxage')) w('mid', 'private-smaxage', 'private なのに s-maxage があります', 'private の応答は CDN などの共有キャッシュに保存されないので、s-maxage は使われません。');
  if (cc.has('private') && cc.has('public')) w('mid', 'private-public', 'private と public が両方あります', 'より厳しい private として扱うのが安全です。どちらか1つにしてください。');

  if (setCookie.length) {
    if (!cc.has('private') && !cc.has('no-store') && (cc.has('public') || cc.has('s-maxage') || (cdn && cdn.stored && cdn.lifetime > 0))) {
      w('bad', 'cookie-public', (cc.has('public') ? 'public' : '共有キャッシュに保存できる指定') + 'なのに Set-Cookie があります', 'CDN が Cookie 付きの応答を保存すると、別の人に同じ Cookie（ログインの情報など）が渡るおそれがあります。Set-Cookie を付ける応答は private か no-store にするか、Cookie を別の応答で配ってください。多くの CDN は既定で Set-Cookie 付きの応答を保存しませんが、設定しだいで保存します。');
    } else if (cc.has('private') || cc.has('no-store')) w('good', 'cookie-private', 'Set-Cookie のある応答を共有キャッシュに保存させていません', cc.has('no-store') ? 'no-store なので、どこにも保存されません。' : 'private なので、CDN には保存されず、本人のブラウザにだけ残ります。');
  }
  if (base.varyStar) w('bad', 'vary-star', 'Vary: * は、実質どこでも使い回されません', 'どのリクエストにも一致しないとみなされ、キャッシュがあっても毎回取りに行きます。保存させたくないなら no-store を使うほうが意図が伝わります。');
  if (varyList.includes('cookie')) w(sharedStores ? 'bad' : 'mid', 'vary-cookie', 'Vary: Cookie で、CDN のヒット率がほぼゼロになります', 'Cookie の値ごとに別のキャッシュになるため、アクセス解析などの Cookie が付くだけで、人ごとに別の保存になります。人ごとに変わる内容なら private に、同じ内容なら Vary から Cookie を外してください。');
  if (varyList.includes('user-agent')) w('mid', 'vary-ua', 'Vary: User-Agent でキャッシュが細かく分かれます', 'ブラウザの版ごとに別のキャッシュになり、CDN ではほとんど当たらなくなります。スマホ・PC で出し分けるなら、出し分け用の短いヘッダーを使う方法があります。');
  if (x.h.headers.pragma && !x.h.headers['cache-control']) w('mid', 'pragma', 'Pragma はレスポンスでは効きません', 'Pragma: no-cache は古い HTTP/1.0 のリクエスト用です。レスポンスでは Cache-Control を使ってください。');
  if (base.expires.present) {
    if (base.expires.ms === null) w('mid', 'expires-invalid', 'Expires の値が日付として読めません', '「' + x.h.headers.expires[0] + '」のような値は、すでに期限切れとして扱われます（0 や -1 を書く慣習があります）。');
    if (cc.has('max-age') || cc.has('s-maxage')) w('info', 'expires-ignored', 'max-age があるので Expires は使われません', 'Cache-Control の max-age（共有キャッシュでは s-maxage）が優先されます。');
    else if (base.expires.ms !== null && !base.dateKnown) w('info', 'no-date', 'Date がないので、いまの時刻との差で計算しました', 'Expires の期限は、応答の Date との差で決まります。');
  }
  if (x.ageRaw !== null && !x.ageOk) w('mid', 'age-invalid', 'Age の値が読めません', 'Age は秒数（整数）です。ここでは 0 秒として計算しました。');
  if (age > 0) {
    const shared = useCdn ? cdn : null;
    if (br.stored && br.lifetime > 0 && age >= br.lifetime) w('mid', 'age-over', 'ブラウザに届いた時点で、すでに期限が切れています', 'Age が ' + fmtDur(age) + ' で、ブラウザの新鮮な時間 ' + fmtDur(br.lifetime) + ' を過ぎています。ブラウザは次に使うとき確認に行きます。Age は CDN に置かれていた時間で、ブラウザの持ち時間からも差し引かれます。');
    else if (br.stored && br.lifetime > age) w('info', 'age-browser', 'ブラウザの持ち時間からも Age が引かれます', 'max-age は応答が作られてからの時間なので、CDN に ' + fmtDur(age) + ' 置かれていた分、ブラウザで新鮮な残りは ' + fmtDur(br.lifetime - age) + ' になります。');
    if (shared && shared.stored && shared.lifetime > 0 && age > shared.lifetime) w('mid', 'age-cdn-over', 'CDN の期限より Age が長くなっています', '期限切れの内容が配られている（古いまま返す時間か、オリジンの障害時の配信）か、CDN の設定で期限が延びている可能性があります。');
  }
  if (cc.has('must-revalidate') && (cc.sec('stale-while-revalidate') || 0) > 0) w('mid', 'swr-mustreval', 'stale-while-revalidate と must-revalidate がぶつかっています', 'must-revalidate は「期限が切れたら確認なしで使わない」という指定なので、古いまま返す時間は使われません。');
  if (strict) w('info', 'swr-smaxage', 'CDN によっては、s-maxage があると stale-while-revalidate が効きません', '仕様（RFC 9111）では、s-maxage は proxy-revalidate の意味も含みます。これを文字どおりに守る CDN では、期限が切れると古い内容を返さず、毎回オリジンに取りに行きます。時間軸の3本目がその場合です。CDN の時間を分けたいなら、CDN の管理画面で時間を決めるか、CDN-Cache-Control を使う方法があります。');
  if (x.cdnRaw) w('info', 'cdn-cc', 'CDN-Cache-Control を CDN の計算に使いました', 'CDN-Cache-Control（RFC 9213）に対応した CDN は、Cache-Control より優先して使います。対応していない CDN では Cache-Control が使われます。ブラウザは CDN-Cache-Control を見ません。');
  if (x.h.headers['surrogate-control']) w('info', 'surrogate', 'Surrogate-Control は計算に入れていません', '一部の CDN が独自に読むヘッダーで、たいてい CDN が取り除いてから配ります。CDN の時間はその CDN の説明で確かめてください。');
  if (!HEURISTIC_STATUS.includes(base.status) && base.status && !cc.has('max-age') && !cc.has('s-maxage') && !base.expires.present) w('info', 'status', 'ステータス ' + base.status + ' は、期限の指定がないと保存されにくい応答です', '200・301・404 などは見込みでもキャッシュされますが、それ以外は期限を書いたときだけ保存されるのが基本です。');

  /* 種類ごとの注意 */
  if (kind === 'html') {
    if (br.stored && br.lifetime >= 3600 && !br.noCache) w('mid', 'html-long', 'HTML を ' + fmtDur(br.lifetime) + ' 持たせています', 'HTML は JS・CSS の新しいファイル名を指しているので、長く残ると更新が届かず、古い HTML が新しいファイルを読めなくなることがあります。HTML は no-cache（毎回確認）か短い時間にするのが一般的です。');
    if (cc.has('immutable')) w('bad', 'html-immutable', 'HTML に immutable が付いています', 'immutable は「この URL の中身は決して変わらない」という宣言です。同じ URL で中身が変わる HTML に付けると、再読み込みしても更新が届きません。');
  }
  if (kind === 'hashed' && !(br.lifetime >= 2592000)) w('info', 'hashed-short', 'ハッシュ付きのファイルは、もっと長く持たせられます', 'ファイル名にハッシュが入っていれば、中身が変わると URL も変わります。public, max-age=31536000, immutable にすると、再訪問のたびの確認がなくなります。');
  if (kind === 'api-private' && sharedStores && !cc.has('private')) w('bad', 'api-private', '人ごとの内容なのに、共有キャッシュに保存できる指定です', 'CDN が保存すると、別の人に同じ内容が返るおそれがあります。private か no-store にしてください。');
  if (cc.has('immutable') && br.stored && br.lifetime > 0 && br.lifetime < 86400 && kind !== 'html') w('info', 'immutable-short', 'immutable のわりに新鮮な時間が短めです', 'immutable は新鮮な間の確認を省く指定なので、max-age が短いと効果は小さくなります。');

  if (base.validator) {
    if (etag && /^W\//.test(etag)) w('good', 'etag-weak', '弱い ETag があります', '再検証で 304（変更なし）を返せます。W/ 付きは「中身がほぼ同じ」の意味で、圧縮の違いなどを区別しません。');
    else if (etag) w('good', 'etag', 'ETag があります', '期限が切れても、変わっていなければ 304 で済むので、転送量を抑えられます。');
    else w('good', 'lm', 'Last-Modified があります', '期限が切れても、変わっていなければ 304 で済みます。秒より細かい更新は区別できないので、よく変わるものは ETag のほうが確実です。');
  } else if (br.stored && !(cc.has('no-store'))) w('info', 'no-validator', 'ETag も Last-Modified もありません', '期限が切れると、変わっていなくても毎回全体を取り直します。どちらかを付けると 304 で済むようになります。');
  return W;
}

/* ---------- 見出しと時間軸 ---------- */

function headline(lanes, age) {
  const stored = lanes.filter(l => l.stored);
  if (!stored.length) return 'どの層にも保存されません。毎回オリジンに取りに行きます';
  let best = null;
  for (const l of stored) {
    const until = l.lifetime + l.stale - age;
    if (until > 0 && (!best || until > best.until)) best = {l, until};
  }
  if (!best) return stored.some(l => l.noCache) ? '保存はされますが、使う前に毎回オリジンに確認します' : 'すでに期限切れです。次に使うときは確認か取り直しになります';
  const who = best.l.id === 'browser' ? 'ブラウザ' : 'CDN';
  const tail = best.l.stale > 0 && best.l.lifetime - age < best.until ? '（古いまま返す時間を含む）' : '';
  return '更新しても、' + who + 'はあと最長 ' + fmtDur(best.until) + tail + '、いまの内容を返します';
}

const RANGES = [60, 120, 300, 600, 900, 1200, 1800, 3600, 7200, 10800, 21600, 43200, 86400, 172800, 604800, 1209600, 2592000, 7776000, 15552000, YEAR];
function autoRange(lanes, age) {
  let m = age;
  for (const l of lanes) if (l.stored) m = Math.max(m, l.lifetime + l.stale);
  for (const r of RANGES) if (m * 1.12 <= r) return r;
  return YEAR;
}

/* 時間軸の帯の区間（秒）。0 は応答が作られた時点 */
function segments(lane, range) {
  if (!lane.stored) return [{kind: 'nostore', from: 0, to: range}];
  const out = [];
  const push = (kind, from, to) => { const a = Math.max(0, Math.min(range, from)), b = Math.max(0, Math.min(range, to)); if (b > a) out.push({kind, from: a, to: b}); };
  push('fresh', 0, lane.lifetime);
  push('stale', lane.lifetime, lane.lifetime + lane.stale);
  push(lane.after, lane.lifetime + lane.stale, range);
  return out;
}

function ticks(range) {
  const n = 4;
  const out = [];
  for (let k = 0; k <= n; k++) out.push({at: range * k / n, label: k === 0 ? '0' : fmtDur(Math.round(range * k / n))});
  return out;
}

/* ---------- 数の表示 ---------- */

function fmtDur(sec) {
  if (sec === null || sec === undefined || Number.isNaN(sec)) return '—';
  let s = Math.round(Math.abs(sec));
  const neg = sec < 0 ? '-' : '';
  if (s < 60) return neg + s + '秒';
  if (s >= YEAR && s % YEAR === 0) return neg + (s / YEAR) + '年';
  const parts = [];
  const units = [[86400, '日'], [3600, '時間'], [60, '分'], [1, '秒']];
  for (const [u, name] of units) {
    if (s >= u) { parts.push(Math.floor(s / u) + name); s %= u; }
    if (parts.length === 2) break;
  }
  return neg + parts.join('');
}

/* ---------- 設定の書き出し ---------- */

const POLICIES = {
  'revalidate': {value: 'no-cache', ja: '保存してよいが、使う前に毎回確認（変わっていなければ 304）'},
  'private-revalidate': {value: 'private, no-cache', ja: '本人のブラウザにだけ残し、毎回確認'},
  'immutable': {value: 'public, max-age=31536000, immutable', ja: '1年持たせ、再読み込みでも確認しない'},
  'hour': {value: 'public, max-age=3600, stale-while-revalidate=86400', ja: '1時間新鮮、その後1日は古いまま返しつつ取り直す'},
  'day': {value: 'public, max-age=86400, stale-while-revalidate=604800', ja: '1日新鮮、その後1週間は古いまま返しつつ取り直す'},
  'short': {value: 'public, max-age=30, stale-while-revalidate=30', ja: '30秒だけ新鮮、その後30秒は古いまま返しつつ取り直す'},
  'private-short': {value: 'private, max-age=60', ja: '本人のブラウザにだけ1分残す'},
  'no-store': {value: 'no-store', ja: 'どこにも保存しない'}
};
const TYPES = [
  {id: 'html', ja: 'HTML ページ', def: 'revalidate', why: '同じ URL で中身が変わるので、毎回確認する。変わっていなければ 304 で軽い', nginx: '~* \\.html?$', apache: {files: '\\.html?$'}, path: '/'},
  {id: 'hashed', ja: 'ハッシュ付きの JS・CSS（app.3f9a1c2e.js など）', def: 'immutable', why: '中身が変わると名前も変わるので、長く持たせても古くならない', nginx: '~* "\\.[0-9a-f]{8,}\\.(?:m?js|css)$"', apache: {files: '\\.[0-9a-f]{8,}\\.(m?js|css)$'}, path: '/assets/*'},
  {id: 'static', ja: 'ハッシュなしの JS・CSS・フォント', def: 'hour', why: '名前が変わらないので、短めに持たせて裏で取り直す', nginx: '~* \\.(?:m?js|css|woff2?)$', apache: {files: '\\.(m?js|css|woff2?)$'}, path: '/static/*'},
  {id: 'image', ja: '画像', def: 'day', why: '差し替えは少なく、少し古くても困りにくい', nginx: '~* \\.(?:png|jpe?g|gif|webp|avif|svg|ico)$', apache: {files: '\\.(png|jpe?g|gif|webp|avif|svg|ico)$'}, path: '/images/*'},
  {id: 'api-private', ja: 'API（ログインした人ごとの内容）', def: 'no-store', why: '人ごとに違う内容を、どの層にも残さない', nginx: '^~ /api/private/', apache: {uri: '^/api/private/'}, path: '/api/private/*'},
  {id: 'api-public', ja: 'API（誰が見ても同じ内容）', def: 'short', why: 'CDN で受け止めて、オリジンへの問い合わせを減らす', nginx: '^~ /api/public/', apache: {uri: '^/api/public/'}, path: '/api/public/*'}
];

/* choices: {typeId: policyId}。custom: 診断したヘッダーの値（policy が 'diagnosed' のとき使う） */
function resolve(choices, custom) {
  return TYPES.map(t => {
    const p = (choices && choices[t.id]) || t.def;
    let value;
    if (p === 'diagnosed' && custom) value = sanitizeValue(custom);
    else value = (POLICIES[p] || POLICIES[t.def]).value;
    return {type: t, policy: p, value};
  });
}
/* 設定ファイルに入れる値から、改行・引用符・制御文字を取り除く */
function sanitizeValue(v) {
  return String(v).replace(/[\r\n"\\`$;{}<>]/g, ' ').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 300) || 'no-cache';
}

function genNginx(rows) {
  const L = ['# ヒモチ計で作ったひな形。パスと値は自分のサイトに合わせて変えてください', '# location の中で add_header を書くと、外側（server）の add_header は引き継がれません', ''];
  /* 正規表現の location は上から順に当てはめるので、ハッシュ付き（より狭い条件）を先に書く。^~ の前方一致は長いほうが勝つ */
  for (const r of rows) {
    L.push('# ' + r.type.ja);
    L.push('location ' + r.type.nginx + ' {');
    if (r.type.id.startsWith('api')) L.push('    # アプリ側でも Cache-Control を付けているなら、二重にならないよう次の行を有効にする', '    # proxy_hide_header Cache-Control;');
    L.push('    add_header Cache-Control "' + r.value + '";');
    if (r.type.id === 'html') L.push('    etag on;  # 既定でオン。304 で返すために必要');
    L.push('}', '');
  }
  return L.join('\n').trimEnd() + '\n';
}
function genApache(rows) {
  const L = ['# ヒモチ計で作ったひな形（.htaccess。mod_headers が必要）', '# パスと値は自分のサイトに合わせて変えてください', '<IfModule mod_headers.c>'];
  /* あとに書いた設定が優先されるので、ハッシュ付き（より狭い条件）をハッシュなしの後ろに書く */
  const order = rows.filter(r => r.type.id !== 'hashed');
  const hashed = rows.find(r => r.type.id === 'hashed');
  if (hashed) order.splice(order.findIndex(r => r.type.id === 'static') + 1, 0, hashed);
  for (const r of order) {
    L.push('  # ' + r.type.ja);
    if (r.type.apache.files) L.push('  <FilesMatch "' + r.type.apache.files + '">', '    Header set Cache-Control "' + r.value + '"', '  </FilesMatch>');
    else L.push('  <If "%{REQUEST_URI} =~ m#' + r.type.apache.uri + '#">', '    Header set Cache-Control "' + r.value + '"', '  </If>');
  }
  L.push('</IfModule>');
  return L.join('\n') + '\n';
}
function genHeaders(rows) {
  const L = ['# ヒモチ計で作ったひな形（_headers 形式）。パスは自分のサイトの置き場所に合わせて変えてください', '# 1つのパスが複数の規則に当てはまると、ヘッダーが合わさることがあるので、規則が重ならないようにします', ''];
  for (const r of rows) {
    L.push('# ' + r.type.ja);
    if (r.type.id === 'html') L.push('# トップ（/）のほか、HTML のページのパスを同じ形で足す（例: /about/）');
    L.push(r.type.path, '  Cache-Control: ' + r.value, '');
  }
  return L.join('\n').trimEnd() + '\n';
}

const API = {MAX_CHARS, HEURISTIC_STATUS, RANGES, KIND_JA, POLICIES, TYPES, parseHeaders, headerValue, parseCacheControl, parseDate, detectKind, layer, analyze, segments, ticks, autoRange, fmtDur, resolve, sanitizeValue, genNginx, genApache, genHeaders};
if (typeof module !== 'undefined' && module.exports) module.exports = API;
else root.HimochiCache = API;
})(typeof window !== 'undefined' ? window : this);
