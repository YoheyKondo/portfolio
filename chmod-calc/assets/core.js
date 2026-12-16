/* パーミッション計算：画面に依存しない処理。ブラウザでは window.ChmodCalc、Node では module.exports で使う。
   モードは 0〜0o7777 の整数で持つ（上の桁から setuid 4000・setgid 2000・sticky 1000、所有者・グループ・その他の rwx） */
(function (root) {
  'use strict';

  var SUID = 0o4000, SGID = 0o2000, STICKY = 0o1000;
  var CLASS = { u: 0o700, g: 0o070, o: 0o007 };
  var PERM = { r: 0o444, w: 0o222, x: 0o111 };
  var SHIFT = { u: 6, g: 3, o: 0 };
  // chmod のオプション（モードの前に書くもの）。-x などはモードなので含めない
  var OPTION = /^(-R|-v|-c|-f|--recursive|--verbose|--changes|--silent|--quiet|--preserve-root|--no-preserve-root|--dereference|--no-dereference|-[RvcfHLP]+)$/;

  function pad(n, len) { var s = n.toString(8); while (s.length < len) s = '0' + s; return s; }

  // 4 桁の 8 進数（0755）
  function toOctal(mode) { return pad(mode & 0o7777, 4); }
  // chmod に渡す短い形：特別なビットがなければ 3 桁（755）、あれば 4 桁（4755）
  function toShortOctal(mode) { return mode & 0o7000 ? pad(mode & 0o7777, 4) : pad(mode & 0o777, 3); }

  // rwxr-xr-x。実行のビットと特別なビットの組み合わせで s / S / t / T にする（ls -l と同じ）
  function toSymbolic(mode) {
    var out = '';
    ['u', 'g', 'o'].forEach(function (c) {
      var bits = (mode >> SHIFT[c]) & 7;
      var special = c === 'u' ? mode & SUID : c === 'g' ? mode & SGID : mode & STICKY;
      var exec = bits & 1;
      var sch = c === 'o' ? 't' : 's';
      out += (bits & 4 ? 'r' : '-') + (bits & 2 ? 'w' : '-');
      out += special ? (exec ? sch : sch.toUpperCase()) : (exec ? 'x' : '-');
    });
    return out;
  }

  // chmod u=rwx,g=rx,o=rx の形。特別なビットは u の s・g の s・o の t で表す
  function toChmodSymbolic(mode) {
    return ['u', 'g', 'o'].map(function (c) {
      var bits = (mode >> SHIFT[c]) & 7;
      var s = c + '=' + (bits & 4 ? 'r' : '') + (bits & 2 ? 'w' : '') + (bits & 1 ? 'x' : '');
      if (c === 'u' && mode & SUID) s += 's';
      if (c === 'g' && mode & SGID) s += 's';
      if (c === 'o' && mode & STICKY) s += 't';
      return s;
    }).join(',');
  }

  function parseOctal(s) {
    var t = s.replace(/^0o/i, '');
    if (!/^[0-7]+$/.test(t)) return null;
    var body = t.replace(/^0+(?=.)/, '');
    if (body.length > 4) return { error: '8 進数は 4 桁まで（0〜7777）です' };
    return { mode: parseInt(body, 8), leadingZero: t.length > 4 && t.length > body.length };
  }

  // ls -l や stat -c %A の形（-rwxr-xr-x、drwxr-sr-x、末尾の + . @ も受け付ける）
  function parseLs(s) {
    var m = /^([-dlcbpsD]?)([r-])([w-])([xsS-])([r-])([w-])([xsS-])([r-])([w-])([xtT-])[+.@]?$/.exec(s);
    if (!m) return null;
    var mode = 0;
    var t = m.slice(2);
    if (t[0] === 'r') mode |= 0o400;
    if (t[1] === 'w') mode |= 0o200;
    if (t[2] === 'x' || t[2] === 's') mode |= 0o100;
    if (t[2] === 's' || t[2] === 'S') mode |= SUID;
    if (t[3] === 'r') mode |= 0o040;
    if (t[4] === 'w') mode |= 0o020;
    if (t[5] === 'x' || t[5] === 's') mode |= 0o010;
    if (t[5] === 's' || t[5] === 'S') mode |= SGID;
    if (t[6] === 'r') mode |= 0o004;
    if (t[7] === 'w') mode |= 0o002;
    if (t[8] === 'x' || t[8] === 't') mode |= 0o001;
    if (t[8] === 't' || t[8] === 'T') mode |= STICKY;
    return { mode: mode, type: m[1] || null };
  }

  /* chmod の記号の形（u=rwx,g=rx,o=rx・a+x・g-w・o=・g=u・u+X）を base に当てはめる。
     GNU chmod の決まりに合わせる（/tmp で実際の chmod と突き合わせて確かめた）：
     - u・g・o・a を省くと a と同じだが、umask で立っているビットは変えない
     - = は対象のビットを消してから立てる。ディレクトリでは、書いていない setuid・setgid は残す
     - s は u と g にだけ、t は o（か a・省略）にだけ効く
     - X はディレクトリか、すでにだれかに実行権があるときだけ x として働く */
  function applySymbolic(text, base, opt) {
    opt = opt || {};
    var isDir = !!opt.isDir, umask = (opt.umask == null ? 0o022 : opt.umask) & 0o777;
    var mode = base & 0o7777;
    var clauses = String(text).split(',');
    var usedImplicit = false;
    for (var i = 0; i < clauses.length; i++) {
      var m = /^([ugoa]*)((?:[-+=](?:[ugo]|[rwxXst]*))+)$/.exec(clauses[i]);
      if (!m) return { error: '「' + clauses[i] + '」は chmod の記号の形として読めません（例：u=rwx,g=rx,o=rx・a+x・g-w）' };
      var who = m[1], implicit = who === '';
      if (implicit) usedImplicit = true;
      var targets = implicit || who.indexOf('a') >= 0 ? 'ugo' : who;
      var classMask = 0, specials = 0;
      for (var c = 0; c < targets.length; c++) {
        classMask |= CLASS[targets[c]];
        if (targets[c] === 'u') specials |= SUID;
        if (targets[c] === 'g') specials |= SGID;
        if (targets[c] === 'o') specials |= STICKY;
      }
      var actions = m[2].match(/[-+=](?:[ugo]|[rwxXst]*)/g);
      for (var k = 0; k < actions.length; k++) {
        var op = actions[k][0], perms = actions[k].slice(1);
        var add = 0;
        if (/^[ugo]$/.test(perms)) {
          var src = (mode >> SHIFT[perms]) & 7;
          add = src * 0o111;
        } else {
          for (var p = 0; p < perms.length; p++) {
            var ch = perms[p];
            if (PERM[ch]) add |= PERM[ch];
            else if (ch === 'X') { if (isDir || mode & 0o111) add |= 0o111; }
            else if (ch === 's') add |= SUID | SGID;
            else if (ch === 't') add |= STICKY;
          }
        }
        add &= classMask | (specials & (SUID | SGID | STICKY));
        // s と t は、それぞれの対象を書いたときだけ効く（u+t・o+s は何もしない）
        add &= ~(0o7000 & ~specials);
        if (implicit) add &= ~umask;
        if (op === '+') mode |= add;
        else if (op === '-') mode &= ~add;
        else {
          var clear = classMask | specials;
          if (isDir) clear &= ~((SUID | SGID) & ~add);
          mode = (mode & ~clear) | add;
        }
      }
    }
    return { mode: mode, implicit: usedImplicit };
  }

  /* どの形でも読む：8 進数（644・0755・4755）、ls -l の形、記号の形、chmod のコマンド全体。
     返り値の relative は、記号の + / - を使い、元のモードに左右されること */
  function parse(input, base, opt) {
    var s = String(input).trim();
    if (s === '') return { empty: true };
    if (s.length > 200) return { error: '長すぎます（200 文字まで）' };
    var tokens = s.split(/\s+/);
    var command = false;
    if (tokens[0] === 'chmod' || tokens[0] === 'sudo') {
      command = true;
      if (tokens[0] === 'sudo') tokens.shift();
      if (tokens[0] === 'chmod') tokens.shift();
      while (tokens.length && OPTION.test(tokens[0])) tokens.shift();
      if (!tokens.length) return { error: 'chmod のあとにモード（755 や u+x）を書いてください' };
    }
    var t = tokens[0];
    if (!command && tokens.length > 1) {
      // ls -l の 1 行をそのまま貼ったとき（-rw-r--r-- 1 user group ...）は先頭だけを読む
      var lsHead = parseLs(t);
      if (lsHead) return { mode: lsHead.mode, type: lsHead.type, form: 'ls' };
      return { error: '空白で区切られた部分があります。モードだけか、chmod のコマンドの形で入れてください' };
    }
    var oct = parseOctal(t);
    if (oct) return oct.error ? oct : { mode: oct.mode, form: 'octal', leadingZero: oct.leadingZero };
    var ls = parseLs(t);
    if (ls) return { mode: ls.mode, type: ls.type, form: 'ls' };
    var sym = applySymbolic(t, base || 0, opt);
    if (sym.error) return { error: command ? sym.error : '8 進数（755）・rwxr-xr-x・-rwxr-xr-x・u=rwx,g=rx,o=rx のどれかの形で入れてください' };
    var relative = /[-+]/.test(t) || /=[ugo]/.test(t) || /X/.test(t) || !/^(?:[ugoa]*=[rwxst]*)(?:,[ugoa]*=[rwxst]*)*$/.test(t);
    return { mode: sym.mode, form: 'symbolic', relative: relative, implicit: sym.implicit };
  }

  // umask（022 など）から、新しいファイルとディレクトリのモード。ファイルは 666、ディレクトリは 777 から引く
  function umask(text) {
    var s = String(text).trim();
    if (!/^[0-7]{1,4}$/.test(s)) return { error: 'umask は 8 進数 1〜4 桁で入れてください（例：022）' };
    var raw = parseInt(s, 8), m = raw & 0o777;
    return { mask: m, file: 0o666 & ~m, dir: 0o777 & ~m, ignoredHigh: raw !== m };
  }

  var WHO = { u: '所有者', g: 'グループ', o: 'その他の人' };

  // 意味の説明（ファイルとディレクトリで変わる）。warn は気をつけたいこと
  function explain(mode, isDir) {
    var lines = [];
    ['u', 'g', 'o'].forEach(function (c) {
      var b = (mode >> SHIFT[c]) & 7, can = [];
      if (isDir) {
        if (b & 4) can.push('中のファイル名の一覧を見る');
        if (b & 1) can.push('中に入る（cd）・中のファイルを開く');
        if (b & 2) can.push(b & 1 ? '中にファイルを作る・消す・名前を変える' : '書き込み権はあるが実行権（x）がないため、中にファイルを作ったり消したりはできない');
      } else {
        if (b & 4) can.push('読む');
        if (b & 2) can.push('書き換える');
        if (b & 1) can.push('実行する' + (b & 4 ? '' : '（スクリプトは読めないと実行できない）'));
      }
      lines.push({ who: WHO[c], text: can.length ? can.join('、') : '何もできない' });
    });
    var notes = [];
    if (mode & SUID) notes.push(isDir ? 'setuid：ディレクトリでは、一部のシステムで、中に作ったファイルの所有者をディレクトリと同じにする。多くのシステムでは効果がない' : (mode & 0o100 ? 'setuid：実行すると、実行した人ではなくファイルの所有者の権限で動く' : 'setuid（S）：所有者の実行権がないため、意味をもたない'));
    if (mode & SGID) notes.push(isDir ? 'setgid：中に作ったファイルのグループが、このディレクトリのグループになる（共同作業のディレクトリで使う）' : (mode & 0o010 ? 'setgid：実行すると、ファイルのグループの権限で動く' : 'setgid（S）：グループの実行権がないため、実行時のグループの切り替えは起きない'));
    if (mode & STICKY) notes.push(isDir ? 'sticky：中のファイルを消したり名前を変えたりできるのは、そのファイルかディレクトリの所有者だけ（/tmp で使う）' : 'sticky：ファイルに付けても、今の多くのシステムでは効果がない');
    var warn = [];
    if (mode & 0o002) {
      if (isDir && !(mode & STICKY)) warn.push('その他の人が書き込めるうえ sticky がないため、だれでも中のファイルを消したり名前を変えたりできます');
      else if (!isDir) warn.push('その他の人（このコンピューターのだれでも）が書き換えられます');
    }
    if ((mode & 0o777) === 0o777) warn.push('777 はだれにでもすべてを許します。必要な人にだけ許すモードにしてください');
    if (mode & SUID && !isDir && mode & 0o100) warn.push('setuid のプログラムは所有者（root など）の権限で動くため、中身に問題があると権限を奪われるおそれがあります');
    if (!(mode & 0o400) && !(mode & 0o200)) warn.push('所有者自身も読み書きできません');
    return { lines: lines, notes: notes, warn: warn };
  }

  var PRESETS = [
    { mode: 0o600, note: '本人だけが読み書きできる。秘密鍵やパスワードを書いた設定ファイルに' },
    { mode: 0o644, note: 'ふつうのファイル。本人は読み書き、ほかの人は読むだけ' },
    { mode: 0o700, note: '本人だけが使えるディレクトリや、本人だけが実行するスクリプトに' },
    { mode: 0o755, note: 'ふつうのディレクトリや実行ファイル。ほかの人は読む・実行するだけ' },
    { mode: 0o775, note: 'グループで共同作業するディレクトリに。グループの人も書き込める' },
    { mode: 0o777, note: 'だれでも何でもできる。思わぬ書き換えや削除を招くため、ふつうは使わない', warn: true }
  ];

  var api = {
    toOctal: toOctal, toShortOctal: toShortOctal, toSymbolic: toSymbolic, toChmodSymbolic: toChmodSymbolic,
    parse: parse, parseLs: parseLs, applySymbolic: applySymbolic, umask: umask, explain: explain, PRESETS: PRESETS,
    SUID: SUID, SGID: SGID, STICKY: STICKY
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ChmodCalc = api;
})(typeof window !== 'undefined' ? window : this);
