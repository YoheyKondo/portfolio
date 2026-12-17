/* JWTデコード：画面に依存しない処理。ブラウザでは window.JwtDec、Node では module.exports で使う。
   署名の検証は Web Crypto（crypto.subtle）だけで行い、トークンや鍵をどこにも送らない・保存しない */
(function (root) {
  'use strict';

  var MAX_CHARS = 200000; // JWT としては十分に大きい。これを超える入力は読まない

  /* ---------- base64url ---------- */

  // 戻り値 { bytes, padded, standard }。base64url として読めなければ null
  function b64urlDecode(part) {
    var s = String(part);
    var info = { padded: /=+$/.test(s), standard: /[+/]/.test(s) };
    s = s.replace(/=+$/, '');
    if (!/^[A-Za-z0-9_+/-]*$/.test(s) || s.length % 4 === 1) return null;
    s = s.replace(/-/g, '+').replace(/_/g, '/');
    s += '===='.slice(0, (4 - s.length % 4) % 4);
    var bin;
    try { bin = atob(s); } catch (e) { return null; }
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    info.bytes = bytes;
    return info;
  }

  function b64urlEncode(bytes) {
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function utf8(bytes) {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch (e) { return null; }
  }

  /* ---------- 入力の掃除 ---------- */

  // 「Authorization: Bearer …」「Bearer …」、前後の引用符、途中の改行や空白を取り除く
  function clean(input) {
    var s = String(input).trim();
    var notes = [];
    var m = /^authorization\s*:\s*/i.exec(s);
    if (m) { s = s.slice(m[0].length); notes.push('「Authorization:」を取り除きました'); }
    m = /^bearer\s+/i.exec(s);
    if (m) { s = s.slice(m[0].length); notes.push('「Bearer」を取り除きました'); }
    if (/^(["']).*\1$/.test(s) && s.length > 1) { s = s.slice(1, -1); notes.push('前後の引用符を取り除きました'); }
    if (/\s/.test(s)) { s = s.replace(/\s+/g, ''); notes.push('途中の改行や空白を取り除きました'); }
    return { token: s, notes: notes };
  }

  /* ---------- 日時 ---------- */

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function ymdhms(ms) {
    var d = new Date(ms);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()) + ' ' + pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes()) + ':' + pad2(d.getUTCSeconds());
  }

  // 秒数の長さを「3 分」「2 時間 5 分」「4 日」のように言う
  function span(sec) {
    var s = Math.floor(Math.abs(sec));
    if (s < 60) return s + ' 秒';
    if (s < 3600) return Math.floor(s / 60) + ' 分';
    if (s < 86400) { var h = Math.floor(s / 3600), mi = Math.floor((s % 3600) / 60); return h + ' 時間' + (mi ? ' ' + mi + ' 分' : ''); }
    if (s < 86400 * 365) return Math.floor(s / 86400) + ' 日';
    return Math.floor(s / (86400 * 365.2425)) + ' 年';
  }
  function relative(diffSec) {
    if (Math.abs(diffSec) < 1) return 'ちょうど今';
    return diffSec > 0 ? 'あと ' + span(diffSec) : span(diffSec) + '前';
  }

  // 日本時間は UTC に 9 時間足して求める（1948〜1951 年の夏時間は考えない）。Intl の時刻表記の違いに左右されないように自前で書く
  function describeTime(sec, nowSec) {
    if (typeof sec !== 'number' || !isFinite(sec)) return null;
    var ms = sec * 1000;
    if (Math.abs(ms) > 8.64e15) return null;
    return {
      jst: ymdhms(Math.floor(ms / 1000) * 1000 + 9 * 3600000),
      utc: ymdhms(Math.floor(ms / 1000) * 1000).replace(' ', 'T') + 'Z',
      diff: sec - nowSec,
      rel: relative(sec - nowSec)
    };
  }

  var TIME_CLAIMS = ['exp', 'nbf', 'iat', 'auth_time'];

  function timeStatus(claim, diff) {
    if (claim === 'exp') return diff <= 0 ? { level: 'ng', text: '期限切れ（' + span(diff) + '前）' } : { level: 'ok', text: '有効（あと ' + span(diff) + '）' };
    if (claim === 'nbf') return diff > 0 ? { level: 'warn', text: 'まだ使えない（あと ' + span(diff) + 'で有効）' } : { level: 'ok', text: '有効になっている' };
    if (claim === 'iat') return diff > 0 ? { level: 'warn', text: '発行日時が未来（あと ' + span(diff) + '）' } : { level: '', text: relative(diff) + 'に発行' };
    return { level: '', text: relative(diff) };
  }

  var CLAIM_LABELS = {
    iss: '発行者', sub: '主体（ユーザーなど）', aud: '受け手', exp: '有効期限', nbf: '使えるようになる日時', iat: '発行日時', jti: 'トークンの ID',
    auth_time: '認証した日時', nonce: 'リプレイ対策の値', azp: '発行を求めた相手', scope: '権限の範囲', client_id: 'クライアントの ID',
    name: '名前', email: 'メールアドレス', email_verified: 'メールアドレスの確認', roles: '役割', groups: 'グループ', sid: 'セッションの ID', amr: '認証の方法', acr: '認証の強さ'
  };
  var HEADER_LABELS = {
    alg: '署名のアルゴリズム', typ: '種類', kid: '鍵の ID', cty: '中身の種類', enc: '暗号化の方式', zip: '圧縮',
    jku: '鍵の一覧の URL', jwk: '鍵そのもの', x5u: '証明書の URL', x5c: '証明書', x5t: '証明書の指紋', 'x5t#S256': '証明書の指紋（SHA-256）', crit: '必ず解釈する拡張'
  };

  /* ---------- 分解 ---------- */

  function parseJsonPart(part, name) {
    var d = b64urlDecode(part);
    if (!d) return { error: name + 'が base64url として読めません' };
    var text = utf8(d.bytes);
    if (text === null) return { error: name + 'が UTF-8 の文字として読めません', bytes: d.bytes, info: d };
    var json;
    try { json = JSON.parse(text); } catch (e) { return { text: text, bytes: d.bytes, info: d, json: undefined }; }
    return { text: text, bytes: d.bytes, info: d, json: json };
  }

  function isObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }

  function decode(input, nowSec) {
    if (nowSec === undefined) nowSec = Date.now() / 1000;
    var raw = String(input);
    if (raw.length > MAX_CHARS) return { kind: 'error', error: '長すぎます（' + MAX_CHARS.toLocaleString() + ' 文字まで）' };
    var c = clean(raw);
    var token = c.token;
    var r = { kind: 'error', token: token, notes: c.notes, warnings: [], times: [] };
    if (!token) { r.error = 'トークンを入力してください'; return r; }
    var parts = token.split('.');
    r.parts = parts;
    if (parts.length !== 3 && parts.length !== 5) {
      r.error = 'JWT は「.」で区切った 3 つ（暗号化した JWE は 5 つ）の部分からなります。この入力は ' + parts.length + ' つです';
      return r;
    }
    var head = parseJsonPart(parts[0], 'ヘッダー（1 つ目）');
    if (head.error) { r.error = head.error; return r; }
    if (!isObj(head.json)) { r.error = 'ヘッダー（1 つ目）が JSON のオブジェクトではありません'; return r; }
    r.header = head.json;
    r.headerText = head.text;
    var w = r.warnings;

    if (parts.length === 5) {
      r.kind = 'jwe';
      w.push({ level: 'warn', text: '暗号化されたトークン（JWE）です。中身は暗号文なので、受け手の鍵がないと読めません。ここで読めるのはヘッダーだけです' });
      return r;
    }
    r.kind = 'jws';
    if (head.info.padded || head.info.standard) w.push({ level: 'warn', text: 'ヘッダーに「=」「+」「/」が入っています。JWT は埋め草なしの base64url で書くので、受け取る側で拒まれることがあります' });

    var body = parseJsonPart(parts[1], 'ペイロード（2 つ目）');
    if (body.error && !body.bytes) { r.kind = 'error'; r.error = body.error; return r; }
    r.payloadText = body.text === undefined ? null : body.text;
    r.payload = isObj(body.json) ? body.json : null;
    if (body.info && (body.info.padded || body.info.standard)) w.push({ level: 'warn', text: 'ペイロードに「=」「+」「/」が入っています。JWT は埋め草なしの base64url で書きます' });
    if (r.header.b64 === false) w.push({ level: 'warn', text: 'ヘッダーの b64 が false（RFC 7797）です。このツールはペイロードを base64url として読むので、中身と検証の結果は正しくありません' });

    var sig = b64urlDecode(parts[2]);
    if (!sig) { r.kind = 'error'; r.error = '署名（3 つ目）が base64url として読めません'; return r; }
    r.signature = sig.bytes;
    r.signingInput = parts[0] + '.' + parts[1];

    var alg = r.header.alg;
    if (typeof alg !== 'string') w.push({ level: 'ng', text: 'ヘッダーに alg（署名のアルゴリズム）がありません' });
    else if (alg.toLowerCase() === 'none') {
      w.push({ level: 'ng', text: 'alg が none です。署名がなく、誰でも同じものを作れます。受け取る側では none のトークンを拒むようにします' });
      if (sig.bytes.length) w.push({ level: 'warn', text: 'alg が none なのに署名の部分が空ではありません' });
    } else {
      w.push({ level: 'warn', key: 'unverified', text: '署名はまだ確かめていません。中身は誰でも書き換えられるので、信用する前に下の「署名の検証」で鍵と照らし合わせてください' });
      if (!sig.bytes.length) w.push({ level: 'ng', text: '署名の部分が空です' });
    }
    if (r.header.jku || r.header.x5u || r.header.jwk || r.header.x5c) {
      w.push({ level: 'warn', text: 'ヘッダーに鍵や鍵の場所（jku / x5u / jwk / x5c）が書かれています。トークン自身が指す鍵で検証しても意味がないので、信頼できる所から得た鍵で検証します（このツールはその URL を開きません）' });
    }
    if (Array.isArray(r.header.crit)) w.push({ level: 'info', text: 'crit に挙がった拡張（' + r.header.crit.join(', ') + '）は、受け取る側が解釈できなければ拒むことになっています' });

    if (r.payload === null) {
      w.push({ level: 'info', text: r.payloadText === null ? 'ペイロードは UTF-8 の文字ではありません（バイナリ）' : 'ペイロードは JSON のオブジェクトではありません。JWT のクレームとしては読めません' });
      return r;
    }
    var p = r.payload;
    if (!('exp' in p)) w.push({ level: 'warn', text: 'exp（有効期限）がありません。漏れたら期限なく使えてしまうトークンです' });
    TIME_CLAIMS.forEach(function (k) {
      if (!(k in p)) return;
      var v = p[k];
      if (typeof v !== 'number') { w.push({ level: 'warn', text: k + ' が数値ではありません（1970-01-01T00:00:00Z からの秒数で書きます）' }); return; }
      var t = describeTime(v, nowSec);
      if (!t) { w.push({ level: 'warn', text: k + ' が日時として扱える範囲を超えています' }); return; }
      if (v > 1e11) w.push({ level: 'warn', text: k + ' が大きすぎます。秒ではなくミリ秒で入っているかもしれません' });
      var stt = timeStatus(k, t.diff);
      r.times.push({ claim: k, label: CLAIM_LABELS[k], value: v, jst: t.jst, utc: t.utc, rel: t.rel, status: stt.text, level: stt.level });
    });
    if (typeof p.exp === 'number' && typeof p.nbf === 'number' && p.nbf >= p.exp) w.push({ level: 'warn', text: 'nbf が exp と同じか後です。一度も使えないトークンです' });
    return r;
  }

  /* ---------- 鍵 ---------- */

  var ALGS = {
    HS256: { family: 'HS', hash: 'SHA-256', bits: 256 },
    HS384: { family: 'HS', hash: 'SHA-384', bits: 384 },
    HS512: { family: 'HS', hash: 'SHA-512', bits: 512 },
    RS256: { family: 'RS', hash: 'SHA-256' },
    RS384: { family: 'RS', hash: 'SHA-384' },
    RS512: { family: 'RS', hash: 'SHA-512' },
    PS256: { family: 'PS', hash: 'SHA-256', salt: 32 },
    PS384: { family: 'PS', hash: 'SHA-384', salt: 48 },
    PS512: { family: 'PS', hash: 'SHA-512', salt: 64 },
    ES256: { family: 'ES', hash: 'SHA-256', crv: 'P-256', size: 64 },
    ES384: { family: 'ES', hash: 'SHA-384', crv: 'P-384', size: 96 },
    ES512: { family: 'ES', hash: 'SHA-512', crv: 'P-521', size: 132 },
    EdDSA: { family: 'Ed', crv: 'Ed25519', size: 64 } // RFC 8037。Web Crypto が扱える Ed25519 だけ（Ed448 は扱わない）
  };

  function algInfo(alg) { return Object.prototype.hasOwnProperty.call(ALGS, alg) ? ALGS[alg] : null; }

  // DER の TLV を 1 つ読む。{ tag, start（値の先頭）, end（値の終わり）, next（次の TLV） }
  function tlv(bytes, p) {
    if (p + 2 > bytes.length) throw new Error('der');
    var tag = bytes[p], len = bytes[p + 1], q = p + 2;
    if (len & 0x80) {
      var k = len & 0x7f;
      if (k < 1 || k > 4 || q + k > bytes.length) throw new Error('der');
      len = 0;
      for (var i = 0; i < k; i++) len = len * 256 + bytes[q + i];
      q += k;
    }
    if (q + len > bytes.length) throw new Error('der');
    return { tag: tag, start: q, end: q + len, next: q + len };
  }

  // X.509 証明書から SubjectPublicKeyInfo を取り出す（Certificate → tbsCertificate の 7 つ目）
  function spkiFromCert(der) {
    var cert = tlv(der, 0);
    var tbs = tlv(der, cert.start);
    var p = tbs.start;
    var t = tlv(der, p);
    if (t.tag === 0xa0) { p = t.next; } // version
    for (var i = 0; i < 5; i++) p = tlv(der, p).next; // serial, signature, issuer, validity, subject
    var spki = tlv(der, p);
    return der.slice(p, spki.next);
  }

  function derLen(n) {
    if (n < 128) return [n];
    var out = [];
    while (n > 0) { out.unshift(n & 255); n = Math.floor(n / 256); }
    return [0x80 | out.length].concat(out);
  }
  function derSeq(tag, content) { return [tag].concat(derLen(content.length), content); }

  // PKCS#1 の RSA 公開鍵（BEGIN RSA PUBLIC KEY）を SPKI に包む。Web Crypto は SPKI しか読まないため
  function spkiFromPkcs1(pkcs1) {
    var algId = [0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00];
    var bitString = derSeq(0x03, [0x00].concat(Array.prototype.slice.call(pkcs1)));
    return new Uint8Array(derSeq(0x30, algId.concat(bitString)));
  }

  function base64Bytes(s) {
    var d = b64urlDecode(String(s).replace(/\s+/g, ''));
    return d ? d.bytes : null;
  }

  /* 貼られた鍵を読む。戻り値は { format: 'spki' | 'jwk' | 'raw', data, notes } か { error } */
  function readKey(text, alg, opt) {
    opt = opt || {};
    var info = algInfo(alg);
    var s = String(text || '');
    var t = s.trim();
    var notes = [];
    if (!t) return { error: info && info.family === 'HS' ? 'シークレットを入力してください' : '公開鍵を入力してください' };
    var pem = /-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/.exec(t);
    if (pem) {
      var label = pem[1];
      if (/PRIVATE KEY/.test(label)) return { error: '秘密鍵（' + label + '）です。署名の検証には公開鍵を使います。秘密鍵は人に渡したり貼ったりしないでください' };
      var der = base64Bytes(pem[2]);
      if (!der) return { error: 'PEM の中身が base64 として読めません' };
      if (info && info.family === 'HS') return { error: alg + ' は共有のシークレットで検証します。PEM の公開鍵は使えません' };
      try {
        if (label === 'PUBLIC KEY') return { format: 'spki', data: der, notes: notes };
        if (label === 'RSA PUBLIC KEY') { notes.push('PKCS#1 の RSA 公開鍵を SPKI に包んで読みました'); return { format: 'spki', data: spkiFromPkcs1(der), notes: notes }; }
        if (label === 'CERTIFICATE') { notes.push('証明書から公開鍵を取り出しました（証明書の期限や発行元は確かめていません）'); return { format: 'spki', data: spkiFromCert(der), notes: notes }; }
      } catch (e) { return { error: 'PEM の中身（' + label + '）を読めませんでした' }; }
      return { error: '「' + label + '」は読めません。PUBLIC KEY・RSA PUBLIC KEY・CERTIFICATE の PEM を入れてください' };
    }
    if (t[0] === '{') {
      var j;
      try { j = JSON.parse(t); } catch (e) { return { error: 'JWK の JSON が読めません' }; }
      if (Array.isArray(j.keys)) {
        var keys = j.keys.filter(isObj);
        var kid = opt.kid;
        var hit = kid !== undefined ? keys.filter(function (k) { return k.kid === kid; }) : [];
        if (hit.length) { j = hit[0]; notes.push('JWK の一覧から kid「' + kid + '」の鍵を選びました'); }
        else if (keys.length === 1) { j = keys[0]; if (kid !== undefined) notes.push('kid「' + kid + '」の鍵は一覧になく、ただ 1 つの鍵を使いました'); }
        else return { error: kid !== undefined ? 'JWK の一覧に kid「' + kid + '」の鍵がありません' : 'JWK の一覧に鍵が複数あり、トークンに kid がないため選べません' };
      }
      return jwkKey(j, alg, info, notes);
    }
    if (!info || info.family !== 'HS') return { error: '公開鍵は PEM（-----BEGIN PUBLIC KEY----- など）か JWK（{"kty": …}）で入れてください' };
    var bytes;
    if (opt.secretEnc === 'b64') {
      bytes = base64Bytes(s);
      if (!bytes) return { error: 'シークレットが base64 / base64url として読めません' };
    } else bytes = new TextEncoder().encode(s);
    return { format: 'raw', data: bytes, notes: notes };
  }

  function jwkKey(j, alg, info, notes) {
    if (!isObj(j) || typeof j.kty !== 'string') return { error: 'JWK に kty がありません' };
    if (typeof j.alg === 'string' && j.alg !== alg) notes.push('JWK の alg は ' + j.alg + ' ですが、トークンの ' + alg + ' として検証しました');
    if (j.use && j.use !== 'sig') notes.push('JWK の use が sig（署名）ではありません');
    var pub;
    // alg・key_ops・use を外し、公開の値だけで読む（Web Crypto が alg の食い違いや秘密鍵の値で失敗しないように）
    if (j.kty === 'RSA') { pub = { kty: 'RSA', n: j.n, e: j.e }; if (j.d) notes.push('秘密鍵の値（d など）が入っていました。公開鍵の部分だけを使いました'); }
    else if (j.kty === 'EC') { pub = { kty: 'EC', crv: j.crv, x: j.x, y: j.y }; if (j.d) notes.push('秘密鍵の値（d）が入っていました。公開鍵の部分だけを使いました'); }
    else if (j.kty === 'OKP') { pub = { kty: 'OKP', crv: j.crv, x: j.x }; if (j.d) notes.push('秘密鍵の値（d）が入っていました。公開鍵の部分だけを使いました'); }
    else if (j.kty === 'oct') {
      var k = typeof j.k === 'string' ? b64urlDecode(j.k) : null;
      if (!k) return { error: 'JWK（oct）の k が読めません' };
      if (info && info.family !== 'HS') return { error: alg + ' は公開鍵で検証します。oct の JWK は使えません' };
      return { format: 'raw', data: k.bytes, notes: notes };
    } else return { error: 'kty「' + j.kty + '」の JWK には対応していません' };
    if (info && info.family === 'HS') return { error: alg + ' は共有のシークレットで検証します。kty が ' + j.kty + ' の鍵は使えません' };
    var want = info && { RS: 'RSA', PS: 'RSA', ES: 'EC', Ed: 'OKP' }[info.family];
    if (want && j.kty !== want) return { error: alg + ' には kty が ' + want + ' の鍵が必要です（この鍵は ' + j.kty + '）' };
    if (info && (info.family === 'ES' || info.family === 'Ed') && j.crv !== info.crv) return { error: alg + ' には曲線 ' + info.crv + ' の鍵が必要です（この鍵は ' + j.crv + '）' };
    return { format: 'jwk', data: pub, notes: notes };
  }

  function importParams(info) {
    if (info.family === 'HS') return { name: 'HMAC', hash: info.hash };
    if (info.family === 'RS') return { name: 'RSASSA-PKCS1-v1_5', hash: info.hash };
    if (info.family === 'PS') return { name: 'RSA-PSS', hash: info.hash };
    if (info.family === 'ES') return { name: 'ECDSA', namedCurve: info.crv };
    return { name: 'Ed25519' };
  }
  function verifyParams(info) {
    if (info.family === 'HS') return { name: 'HMAC' };
    if (info.family === 'RS') return { name: 'RSASSA-PKCS1-v1_5' };
    if (info.family === 'PS') return { name: 'RSA-PSS', saltLength: info.salt };
    if (info.family === 'ES') return { name: 'ECDSA', hash: info.hash };
    return { name: 'Ed25519' };
  }

  /* 署名を確かめる。decoded は decode() の戻り値。戻り値 Promise<{ ok, level, message, notes }> */
  function verify(decoded, keyText, opt) {
    opt = opt || {};
    var g = typeof globalThis !== 'undefined' ? globalThis : root;
    var subtle = opt.subtle || (g.crypto && g.crypto.subtle);
    function done(ok, level, message, notes) { return Promise.resolve({ ok: ok, level: level, message: message, notes: notes || [] }); }
    if (!decoded || decoded.kind !== 'jws') return done(false, 'ng', '検証できるのは署名付きの JWT（3 つの部分）だけです');
    var alg = decoded.header.alg;
    if (typeof alg === 'string' && alg.toLowerCase() === 'none') return done(false, 'ng', 'alg が none なので、確かめる署名がありません');
    var info = algInfo(alg);
    if (!info) return done(false, 'ng', 'alg「' + alg + '」の検証には対応していません（HS・RS・PS・ES の 256 / 384 / 512 と EdDSA に対応）');
    if (!subtle) return done(false, 'ng', 'このブラウザでは Web Crypto が使えません（https のページで開いてください）');
    var key = readKey(keyText, alg, { secretEnc: opt.secretEnc, kid: decoded.header.kid });
    if (key.error) return done(false, 'ng', key.error);
    var notes = key.notes.slice();
    if (info.family === 'HS') {
      if (!key.data.length) return done(false, 'ng', 'シークレットが空です');
      if (key.data.length * 8 < info.bits) notes.push('シークレットが ' + key.data.length * 8 + ' ビットで、' + alg + ' に求められる ' + info.bits + ' ビットより短く、総当たりで見破られるおそれがあります。人が覚えられるパスワードをそのまま鍵にしないでください');
    }
    if (info.size && decoded.signature.length !== info.size) {
      var der = info.family === 'ES' && decoded.signature[0] === 0x30;
      return done(false, 'ng', '署名の長さが ' + decoded.signature.length + ' バイトで、' + alg + ' の ' + info.size + ' バイトと合いません' + (der ? '。DER 形式の ECDSA 署名のようです（JWS では r と s をそのまま並べた形にします）' : ''), notes);
    }
    var data = new TextEncoder().encode(decoded.signingInput);
    return Promise.resolve()
      .then(function () { return subtle.importKey(key.format, key.data, importParams(info), false, ['verify']); })
      .then(function (k) {
        return subtle.verify(verifyParams(info), k, decoded.signature, data).then(function (ok) {
          if (ok) return { ok: true, level: 'ok', message: '署名は正しいです（' + alg + '）。この鍵で作られ、作られたあと書き換えられていません', notes: notes };
          return { ok: false, level: 'ng', message: '署名が一致しません。鍵が違うか、トークンが書き換えられています', notes: notes };
        });
      }, function (e) {
        var msg = info.family === 'Ed' && e && e.name === 'NotSupportedError' ? 'このブラウザは Ed25519 の検証に対応していません' : '鍵を読み込めませんでした。鍵の種類が ' + alg + ' と合っているか確かめてください';
        return { ok: false, level: 'ng', message: msg, notes: notes };
      })
      .catch(function () { return { ok: false, level: 'ng', message: '検証の途中で失敗しました。鍵と alg の組み合わせを確かめてください', notes: notes }; });
  }

  var api = {
    clean: clean, decode: decode, verify: verify, readKey: readKey, algInfo: algInfo,
    b64urlDecode: b64urlDecode, b64urlEncode: b64urlEncode, describeTime: describeTime, relative: relative,
    spkiFromCert: spkiFromCert, spkiFromPkcs1: spkiFromPkcs1,
    CLAIM_LABELS: CLAIM_LABELS, HEADER_LABELS: HEADER_LABELS, MAX_CHARS: MAX_CHARS
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.JwtDec = api;
})(typeof window !== 'undefined' ? window : this);
