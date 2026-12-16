/* サブネット計算：画面に依存しない処理。ブラウザでは window.CidrCalc、Node では module.exports で使う。
   IPv4 も IPv6 も BigInt で扱う。Number のビット演算は 32 ビットの符号付きになり、
   /0 や 255.x.x.x で符号が反転するうえ、IPv6 の 128 ビットは入らないため */
(function (root) {
  'use strict';

  var MAX_INPUT = 200;        // 1 つの入力欄に受け付ける文字数
  var MAX_SPLIT_ROWS = 256;   // 分割の一覧に並べる行数の上限
  var MAX_SPLIT_COUNT = 65536; // 「N 個に分ける」の N の上限

  function bitsOf(v) { return v === 4 ? 32 : 128; }
  function fullMask(v) { return (1n << BigInt(bitsOf(v))) - 1n; }
  function maskOf(v, prefix) {
    var host = BigInt(bitsOf(v) - prefix);
    return (fullMask(v) >> host) << host;
  }

  // ---------- 読み取り ----------

  function parseIPv4(s) {
    var parts = String(s).split('.');
    if (parts.length !== 4) return { error: 'IPv4 アドレスは 4 つの数字を . で区切って書きます（例：192.168.1.10）' };
    var value = 0n;
    for (var i = 0; i < 4; i++) {
      var p = parts[i];
      if (p === '') return { error: '. と . のあいだが空です' };
      if (!/^\d{1,3}$/.test(p) || Number(p) > 255) return { error: '「' + p + '」は 0〜255 の数字ではありません' };
      // 010 を 8 進数として読むソフトがあり、人によって読み方が変わるため受け付けない
      if (p.length > 1 && p[0] === '0') return { error: '「' + p + '」のように先頭に 0 を付けた数字は使えません（8 進数として読むソフトがあり紛らわしいため）' };
      value = (value << 8n) | BigInt(Number(p));
    }
    return { value: value };
  }

  // ":" で区切った 16 進数の並び。allowV4 なら末尾に 1.2.3.4 の形を 2 区切り分として書ける
  function hexGroups(part, allowV4) {
    if (part === '') return { groups: [] };
    var list = part.split(':'), groups = [];
    for (var i = 0; i < list.length; i++) {
      var g = list[i];
      if (g.indexOf('.') >= 0) {
        if (!allowV4 || i !== list.length - 1) return { error: 'IPv4 の形（1.2.3.4）が書けるのは末尾だけです' };
        var v4 = parseIPv4(g);
        if (v4.error) return { error: '末尾の IPv4 の部分：' + v4.error };
        groups.push(Number(v4.value >> 16n), Number(v4.value & 0xffffn));
      } else if (/^[0-9a-f]{1,4}$/.test(g)) {
        groups.push(parseInt(g, 16));
      } else {
        return { error: g === '' ? ': が続きすぎているか、端に 1 つだけあります' : '「' + g + '」は 16 進数 4 桁までの区切りではありません' };
      }
    }
    return { groups: groups };
  }

  function parseIPv6(s) {
    var t = String(s).toLowerCase();
    if (!/^[0-9a-f:.]+$/.test(t)) return { error: 'IPv6 アドレスに使えない文字があります（使えるのは 0-9・a-f・: と、末尾の IPv4 の部分の .）' };
    var halves = t.split('::');
    if (halves.length > 2) return { error: ':: は 1 か所にしか書けません' };
    var tailPart = halves.length === 2 ? 1 : 0; // IPv4 の形を書いてよいのは、最後の部分の末尾だけ
    var parts = [];
    for (var h = 0; h < halves.length; h++) {
      var r = hexGroups(halves[h], h === tailPart);
      if (r.error) return r;
      parts.push(r.groups);
    }
    var groups;
    if (halves.length === 1) {
      groups = parts[0];
      if (groups.length !== 8) return { error: '区切りが ' + groups.length + ' 個です。:: で省略しないときは 8 個書きます' };
    } else {
      var n = parts[0].length + parts[1].length;
      if (n > 7) return { error: ':: で省略するときは、ほかの区切りを 7 個までにします' };
      groups = parts[0].concat(new Array(8 - n).fill(0), parts[1]);
    }
    var value = 0n;
    for (var k = 0; k < 8; k++) value = (value << 16n) | BigInt(groups[k]);
    return { value: value };
  }

  function parseAddress(s) {
    var t = String(s).trim();
    if (t === '') return { error: 'アドレスが空です' };
    if (t.indexOf(':') >= 0) {
      var r6 = parseIPv6(t);
      return r6.error ? r6 : { v: 6, value: r6.value };
    }
    var r4 = parseIPv4(t);
    return r4.error ? r4 : { v: 4, value: r4.value };
  }

  // 1 が左に続いて 0 が右に続く形なら、その 1 の数（そうでなければ -1）
  function prefixFromMask(mask) {
    var p = 0;
    for (var i = 31; i >= 0; i--) {
      if ((mask >> BigInt(i)) & 1n) p++;
      else break;
    }
    return maskOf(4, p) === mask ? p : -1;
  }

  /* 入力の形：10.0.0.0/16、192.168.1.10 255.255.255.0、192.168.1.10/255.255.255.0、
     アドレスだけ（/32 や /128 として扱う）、2001:db8::/32。IPv6 のゾーン ID（%eth0）は外して読む */
  function parseInput(raw) {
    var s = String(raw).trim();
    if (s === '') return { empty: true };
    if (s.length > MAX_INPUT) return { error: '長すぎます（' + MAX_INPUT + ' 文字まで）' };
    var notes = [];
    var addrPart, pfxPart = null, viaMask = false;
    var slash = s.indexOf('/');
    if (slash >= 0) {
      addrPart = s.slice(0, slash).trim();
      pfxPart = s.slice(slash + 1).trim();
    } else {
      var sp = s.split(/\s+/);
      if (sp.length > 2) return { error: '区切りが多すぎます。「アドレス/長さ」か「アドレス ネットマスク」の形で入れてください' };
      addrPart = sp[0];
      if (sp.length === 2) pfxPart = sp[1];
    }
    var pct = addrPart.indexOf('%');
    if (pct >= 0 && addrPart.indexOf(':') >= 0) {
      notes.push('ゾーン ID（' + addrPart.slice(pct) + '）は計算に関係しないため外しました');
      addrPart = addrPart.slice(0, pct);
    }
    var a = parseAddress(addrPart);
    if (a.error) return { error: a.error };
    var bits = bitsOf(a.v), prefix;
    if (pfxPart === null) {
      prefix = bits;
      notes.push('長さ（/のあとの数）がないため、このアドレス 1 つだけの /' + bits + ' として計算しています');
    } else if (/^\d{1,3}$/.test(pfxPart)) {
      prefix = Number(pfxPart);
      if (prefix > bits) return { error: (a.v === 4 ? 'IPv4' : 'IPv6') + ' の長さは 0〜' + bits + ' です' };
    } else if (a.v === 4 && pfxPart.indexOf('.') >= 0) {
      var m = parseIPv4(pfxPart);
      if (m.error) return { error: 'ネットマスク：' + m.error };
      prefix = prefixFromMask(m.value);
      viaMask = true;
      if (prefix < 0) {
        var inv = prefixFromMask(m.value ^ 0xffffffffn);
        if (inv < 0) return { error: 'ネットマスクの 1 のビットが左から続いていません（例：255.255.255.0）' };
        prefix = inv;
        notes.push('ワイルドカードマスク（ネットマスクの 0 と 1 を入れ替えた形）として読みました。ネットマスクは ' + formatIPv4(maskOf(4, inv)) + ' です');
      }
    } else if (a.v === 6) {
      return { error: 'IPv6 は「アドレス/長さ」の形で入れてください（例：2001:db8::/32）' };
    } else {
      return { error: '「' + pfxPart + '」は長さ（0〜32）でもネットマスクでもありません' };
    }
    return { v: a.v, addr: a.value, prefix: prefix, viaMask: viaMask, notes: notes };
  }

  // ---------- 書き出し ----------

  function formatIPv4(value) {
    return [24n, 16n, 8n, 0n].map(function (sh) { return String((value >> sh) & 255n); }).join('.');
  }

  function groups6(value) {
    var g = [];
    for (var i = 7; i >= 0; i--) g.push(Number((value >> BigInt(i * 16)) & 0xffffn));
    return g;
  }

  // RFC 5952：先頭の 0 を省き、2 つ以上続く 0 の区切りのうち最も長いもの（同じ長さなら前）を :: にする。
  // IPv4 射影アドレス（::ffff:0:0/96）は末尾を 1.2.3.4 の形で書く（同 5 章）
  function formatIPv6(value) {
    var g = groups6(value);
    var tail = null;
    if (value >> 32n === 0xffffn) { tail = formatIPv4(value & 0xffffffffn); g = g.slice(0, 6); }
    var best = -1, bestLen = 0;
    for (var i = 0; i < g.length;) {
      if (g[i] !== 0) { i++; continue; }
      var j = i;
      while (j < g.length && g[j] === 0) j++;
      if (j - i > bestLen) { best = i; bestLen = j - i; }
      i = j;
    }
    var hex = g.map(function (n) { return n.toString(16); });
    var out;
    if (bestLen >= 2) {
      out = hex.slice(0, best).join(':') + '::' + hex.slice(best + bestLen).join(':');
      if (tail && best + bestLen < g.length) out += ':';
    } else {
      out = hex.join(':');
      if (tail) out += ':';
    }
    return tail ? out + tail : out;
  }

  function explodeIPv6(value) {
    return groups6(value).map(function (n) { return ('000' + n.toString(16)).slice(-4); }).join(':');
  }

  function format(v, value) { return v === 4 ? formatIPv4(value) : formatIPv6(value); }

  function bitString(v, value) {
    var s = value.toString(2);
    return '0'.repeat(bitsOf(v) - s.length) + s;
  }

  // 大きな数を 3 桁ごとに , で区切る（BigInt の toLocaleString が古いブラウザで使えないことがあるため自前で）
  function groupDigits(n) {
    return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  // ---------- 特別な用途の範囲（IANA の特別用途レジストリと RFC 5771） ----------

  var SPECIAL4 = [
    ['0.0.0.0/8', 'this', '「このネットワーク」（送信元の未設定などに使う）', 'RFC 791'],
    ['10.0.0.0/8', 'private', 'プライベートアドレス', 'RFC 1918'],
    ['100.64.0.0/10', 'shared', '共有アドレス空間（通信事業者のキャリアグレード NAT 用）', 'RFC 6598'],
    ['127.0.0.0/8', 'loopback', 'ループバック（自分自身）', 'RFC 1122'],
    ['169.254.0.0/16', 'linklocal', 'リンクローカル（DHCP で取れないときの自動設定など）', 'RFC 3927'],
    ['172.16.0.0/12', 'private', 'プライベートアドレス', 'RFC 1918'],
    ['192.0.0.0/24', 'ietf', 'IETF のプロトコル用', 'RFC 6890'],
    ['192.0.2.0/24', 'doc', '説明書き用（TEST-NET-1）', 'RFC 5737'],
    ['192.88.99.0/24', 'deprecated', '廃止された範囲（6to4 リレー）', 'RFC 7526'],
    ['192.168.0.0/16', 'private', 'プライベートアドレス', 'RFC 1918'],
    ['198.18.0.0/15', 'benchmark', '機器の性能試験用', 'RFC 2544'],
    ['198.51.100.0/24', 'doc', '説明書き用（TEST-NET-2）', 'RFC 5737'],
    ['203.0.113.0/24', 'doc', '説明書き用（TEST-NET-3）', 'RFC 5737'],
    ['224.0.0.0/4', 'multicast', 'マルチキャスト', 'RFC 5771'],
    ['224.0.0.0/24', 'multicast', 'マルチキャスト（ローカルネットワーク制御用。ルーターを越えて転送されない）', 'RFC 5771'],
    ['239.0.0.0/8', 'multicast', 'マルチキャスト（組織の中だけで使う範囲）', 'RFC 5771'],
    ['240.0.0.0/4', 'reserved', '将来のための予約', 'RFC 1112'],
    ['255.255.255.255/32', 'broadcast', '限定ブロードキャスト', 'RFC 919']
  ];
  var SPECIAL6 = [
    ['::/128', 'unspecified', '未指定アドレス', 'RFC 4291'],
    ['::1/128', 'loopback', 'ループバック（自分自身）', 'RFC 4291'],
    ['::ffff:0:0/96', 'mapped', 'IPv4 射影アドレス（IPv4 のアドレスを IPv6 の形で表す）', 'RFC 4291'],
    ['64:ff9b::/96', 'translation', 'IPv4 と IPv6 の変換用', 'RFC 6052'],
    ['64:ff9b:1::/48', 'translation', 'IPv4 と IPv6 の変換用（組織の中だけで使う）', 'RFC 8215'],
    ['100::/64', 'discard', '捨てる宛先（届かせないための範囲）', 'RFC 6666'],
    ['2001::/23', 'ietf', 'IETF のプロトコル用', 'RFC 2928'],
    ['2001::/32', 'teredo', 'Teredo（IPv4 越しの IPv6 トンネル）', 'RFC 4380'],
    ['2001:2::/48', 'benchmark', '機器の性能試験用', 'RFC 5180'],
    ['2001:db8::/32', 'doc', '説明書き用', 'RFC 3849'],
    ['2002::/16', '6to4', '6to4', 'RFC 3056'],
    ['3fff::/20', 'doc', '説明書き用', 'RFC 9637'],
    ['fc00::/7', 'ula', 'ユニークローカル（組織の中だけで使う。IPv4 のプライベートアドレスに当たる）', 'RFC 4193'],
    ['fe80::/10', 'linklocal', 'リンクローカル（同じリンクの中だけで使う）', 'RFC 4291'],
    ['ff00::/8', 'multicast', 'マルチキャスト', 'RFC 4291']
  ];

  function buildTable(rows) {
    return rows.map(function (r) {
      var p = parseInput(r[0]);
      var m = maskOf(p.v, p.prefix);
      return { cidr: r[0], v: p.v, prefix: p.prefix, start: p.addr & m, end: (p.addr & m) | (fullMask(p.v) ^ m), kind: r[1], label: r[2], rfc: r[3] };
    });
  }
  var TABLE = null;
  function specialTable() {
    if (!TABLE) TABLE = buildTable(SPECIAL4).concat(buildTable(SPECIAL6));
    return TABLE;
  }

  /* 範囲全体が入る、いちばん細かい特別な範囲を返す。どれにも入らなければ、
     範囲の中に含まれている特別な範囲を contains に並べる（例：0.0.0.0/0） */
  function classify(v, start, end) {
    var t = specialTable(), within = null, contains = [];
    for (var i = 0; i < t.length; i++) {
      var r = t[i];
      if (r.v !== v) continue;
      if (r.start <= start && end <= r.end) {
        if (!within || r.prefix > within.prefix) within = r;
      } else if (start <= r.start && r.end <= end) {
        contains.push(r);
      }
    }
    if (within) contains = [];
    return { within: within, contains: contains, privateUse: !!within && within.kind === 'private' };
  }

  // ---------- 計算 ----------

  function analyze(v, addr, prefix) {
    var bits = bitsOf(v), m = maskOf(v, prefix), host = fullMask(v) ^ m;
    var network = addr & m, last = network | host;
    var r = {
      v: v, prefix: prefix, addr: addr, network: network, last: last,
      total: 1n << BigInt(bits - prefix), mask: m, wildcard: host,
      hostBitsSet: addr !== network,
      cidr: format(v, network) + '/' + prefix,
      kind: classify(v, network, last)
    };
    if (v === 4) {
      if (prefix <= 30) { r.broadcast = last; r.firstHost = network + 1n; r.lastHost = last - 1n; r.usable = r.total - 2n; r.special = null; }
      else if (prefix === 31) { r.broadcast = null; r.firstHost = network; r.lastHost = last; r.usable = 2n; r.special = 31; }
      else { r.broadcast = null; r.firstHost = network; r.lastHost = network; r.usable = 1n; r.special = 32; }
    }
    return r;
  }

  /* AWS の VPC のサブネット（2026年12月に AWS のドキュメントで確認）：
     IPv4 は /16〜/28、各サブネットの先頭 4 つと最後の 1 つは使えない。
     IPv6 は /44〜/64 を 4 刻み、同じく先頭 4 つと最後の 1 つは使えない */
  function aws(v, network, prefix) {
    var total = 1n << BigInt(bitsOf(v) - prefix), last = network + total - 1n;
    if (v === 4 && (prefix < 16 || prefix > 28)) return { ok: false, error: 'AWS の VPC のサブネットに使える IPv4 の大きさは /16〜/28 です（いまは /' + prefix + '）' };
    if (v === 6 && (prefix < 44 || prefix > 64 || prefix % 4 !== 0)) return { ok: false, error: 'AWS の VPC のサブネットに使える IPv6 の大きさは /44〜/64 の 4 刻み（/44・/48・/52・/56・/60・/64）です（いまは /' + prefix + '）' };
    var reserved = v === 4 ? [
      { addr: network, use: 'ネットワークアドレス' },
      { addr: network + 1n, use: 'VPC のルーター' },
      { addr: network + 2n, use: 'AWS の予約（VPC の DNS サーバーは VPC の範囲の先頭 +2。各サブネットの先頭 +2 も予約される）' },
      { addr: network + 3n, use: 'AWS が将来のために予約' },
      { addr: last, use: 'ブロードキャストアドレス（VPC はブロードキャストに対応しないため予約）' }
    ] : [
      { addr: network, use: 'AWS の予約' },
      { addr: network + 1n, use: 'VPC のルーター' },
      { addr: network + 2n, use: 'AWS の予約' },
      { addr: network + 3n, use: 'AWS の予約' },
      { addr: last, use: 'AWS の予約' }
    ];
    return { ok: true, reserved: reserved, usable: total - 5n, firstHost: network + 4n, lastHost: last - 1n };
  }

  // 1 つの範囲の「使えるアドレスの数」。IPv6 は一般の計算では区別しないため null
  function usableOf(v, prefix, awsMode) {
    var total = 1n << BigInt(bitsOf(v) - prefix);
    if (awsMode) {
      var ok = v === 4 ? prefix >= 16 && prefix <= 28 : prefix >= 44 && prefix <= 64 && prefix % 4 === 0;
      return ok ? total - 5n : null;
    }
    if (v === 6) return null;
    return prefix <= 30 ? total - 2n : prefix === 31 ? 2n : 1n;
  }

  // by：'count'（N 個に分ける）か 'prefix'（/x に分ける）
  function split(v, network, prefix, by, n) {
    var bits = bitsOf(v), newPrefix, note = null;
    if (!Number.isInteger(n)) return { error: '整数を入れてください' };
    if (by === 'count') {
      if (n < 1 || n > MAX_SPLIT_COUNT) return { error: '分ける数は 1〜' + MAX_SPLIT_COUNT + ' です' };
      var k = 0;
      while ((1 << k) < n) k++;
      newPrefix = prefix + k;
      if (newPrefix > bits) return { error: '/' + prefix + ' は ' + n + ' 個に分けられません（/' + bits + ' より細かくできないため）' };
      if ((1 << k) !== n) note = n + ' 個ちょうどには分けられないため、' + (1 << k) + ' 個（/' + newPrefix + '）に分けています。CIDR の範囲は 2 の累乗の数にしか分けられません';
    } else {
      if (n < prefix) return { error: '/' + prefix + ' より大きい /' + n + ' には分けられません。/' + prefix + '〜/' + bits + ' を入れてください' };
      if (n > bits) return { error: '/' + bits + ' より細かくはできません' };
      newPrefix = n;
    }
    var count = 1n << BigInt(newPrefix - prefix), size = 1n << BigInt(bits - newPrefix);
    var shown = count < BigInt(MAX_SPLIT_ROWS) ? Number(count) : MAX_SPLIT_ROWS;
    var rows = [];
    for (var i = 0; i < shown; i++) {
      var start = network + BigInt(i) * size;
      rows.push({ network: start, last: start + size - 1n, cidr: format(v, start) + '/' + newPrefix });
    }
    return { newPrefix: newPrefix, count: count, size: size, rows: rows, truncated: count > BigInt(shown), note: note };
  }

  // 範囲 r（analyze の結果）にアドレスが入るか
  function contains(r, text) {
    var a = parseAddress(String(text).replace(/%.*$/, ''));
    if (a.error) return { error: a.error };
    if (a.v !== r.v) return { error: (r.v === 4 ? 'IPv4' : 'IPv6') + ' の範囲に ' + (a.v === 4 ? 'IPv4' : 'IPv6') + ' のアドレスは入りません' };
    return { inside: r.network <= a.value && a.value <= r.last, value: a.value };
  }

  // CIDR の範囲は、重なるなら必ずどちらかがもう一方を含む
  function relation(a, b) {
    if (a.v !== b.v) return 'version';
    if (a.last < b.network || b.last < a.network) return 'disjoint';
    if (a.network === b.network && a.prefix === b.prefix) return 'same';
    return a.prefix < b.prefix ? 'a-contains-b' : 'b-contains-a';
  }

  var api = {
    parseIPv4: parseIPv4, parseIPv6: parseIPv6, parseAddress: parseAddress, parseInput: parseInput,
    prefixFromMask: prefixFromMask, maskOf: maskOf, formatIPv4: formatIPv4, formatIPv6: formatIPv6,
    explodeIPv6: explodeIPv6, format: format, bitString: bitString, groupDigits: groupDigits,
    classify: classify, analyze: analyze, aws: aws, usableOf: usableOf, split: split,
    contains: contains, relation: relation, bitsOf: bitsOf,
    MAX_SPLIT_ROWS: MAX_SPLIT_ROWS, MAX_SPLIT_COUNT: MAX_SPLIT_COUNT, MAX_INPUT: MAX_INPUT
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CidrCalc = api;
})(typeof window !== 'undefined' ? window : this);
