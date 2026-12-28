// ひらがなの言葉を、ローマ字（または、かなのまま）で打てたかを 1 文字ずつ判定する。
// 「し」は shi でも si でも、「っ」は次の子音を重ねても xtu でもよい、のように、よく使われる打ち方を全部受け付ける。
//
// Why not 正解のローマ字を 1 通りに決めて比べる: shi と si、chi と ti のように人によって打ち方が違い、
//   1 通りに決めると、慣れた打ち方をミスにされて遊べない。
// Why not 1 文字ずつのかなに分けるだけ: 「きゃ」(kya) や「っか」(kka) は 2 文字で 1 つの打ち方になるので、
//   2 文字のまとまり（単位）で候補を持つ。
(function () {
  'use strict';

  // 候補は、画面に出す打ち方（ヘボン式に近いもの）を先に書く
  const BASE = {
    'あ': ['a'], 'い': ['i', 'yi'], 'う': ['u', 'wu', 'whu'], 'え': ['e'], 'お': ['o'],
    'か': ['ka', 'ca'], 'き': ['ki'], 'く': ['ku', 'cu', 'qu'], 'け': ['ke'], 'こ': ['ko', 'co'],
    'さ': ['sa'], 'し': ['shi', 'si', 'ci'], 'す': ['su'], 'せ': ['se', 'ce'], 'そ': ['so'],
    'た': ['ta'], 'ち': ['chi', 'ti'], 'つ': ['tsu', 'tu'], 'て': ['te'], 'と': ['to'],
    'な': ['na'], 'に': ['ni'], 'ぬ': ['nu'], 'ね': ['ne'], 'の': ['no'],
    'は': ['ha'], 'ひ': ['hi'], 'ふ': ['fu', 'hu'], 'へ': ['he'], 'ほ': ['ho'],
    'ま': ['ma'], 'み': ['mi'], 'む': ['mu'], 'め': ['me'], 'も': ['mo'],
    'や': ['ya'], 'ゆ': ['yu'], 'よ': ['yo'],
    'ら': ['ra'], 'り': ['ri'], 'る': ['ru'], 'れ': ['re'], 'ろ': ['ro'],
    'わ': ['wa'], 'を': ['wo'],
    'が': ['ga'], 'ぎ': ['gi'], 'ぐ': ['gu'], 'げ': ['ge'], 'ご': ['go'],
    'ざ': ['za'], 'じ': ['ji', 'zi'], 'ず': ['zu'], 'ぜ': ['ze'], 'ぞ': ['zo'],
    'だ': ['da'], 'ぢ': ['di'], 'づ': ['du'], 'で': ['de'], 'ど': ['do'],
    'ば': ['ba'], 'び': ['bi'], 'ぶ': ['bu'], 'べ': ['be'], 'ぼ': ['bo'],
    'ぱ': ['pa'], 'ぴ': ['pi'], 'ぷ': ['pu'], 'ぺ': ['pe'], 'ぽ': ['po'],
    'ゔ': ['vu'],
    'ぁ': ['xa', 'la'], 'ぃ': ['xi', 'li'], 'ぅ': ['xu', 'lu'], 'ぇ': ['xe', 'le'], 'ぉ': ['xo', 'lo'],
    'ゃ': ['xya', 'lya'], 'ゅ': ['xyu', 'lyu'], 'ょ': ['xyo', 'lyo'], 'ゎ': ['xwa', 'lwa'],
    'っ': ['xtu', 'ltu', 'xtsu', 'ltsu'],
    'ー': ['-'], '、': [','], '。': ['.'], '・': ['/'], '！': ['!'], '？': ['?'],
  };

  // 2 文字で 1 つの打ち方になるもの（拗音など）。ここにないものも、1 文字ずつの組み合わせで打てる
  const PAIR = {
    'きゃ': ['kya'], 'きぃ': ['kyi'], 'きゅ': ['kyu'], 'きぇ': ['kye'], 'きょ': ['kyo'],
    'しゃ': ['sha', 'sya'], 'しぃ': ['syi'], 'しゅ': ['shu', 'syu'], 'しぇ': ['she', 'sye'], 'しょ': ['sho', 'syo'],
    'ちゃ': ['cha', 'tya', 'cya'], 'ちぃ': ['tyi', 'cyi'], 'ちゅ': ['chu', 'tyu', 'cyu'], 'ちぇ': ['che', 'tye', 'cye'], 'ちょ': ['cho', 'tyo', 'cyo'],
    'にゃ': ['nya'], 'にぃ': ['nyi'], 'にゅ': ['nyu'], 'にぇ': ['nye'], 'にょ': ['nyo'],
    'ひゃ': ['hya'], 'ひぃ': ['hyi'], 'ひゅ': ['hyu'], 'ひぇ': ['hye'], 'ひょ': ['hyo'],
    'みゃ': ['mya'], 'みぃ': ['myi'], 'みゅ': ['myu'], 'みぇ': ['mye'], 'みょ': ['myo'],
    'りゃ': ['rya'], 'りぃ': ['ryi'], 'りゅ': ['ryu'], 'りぇ': ['rye'], 'りょ': ['ryo'],
    'ぎゃ': ['gya'], 'ぎぃ': ['gyi'], 'ぎゅ': ['gyu'], 'ぎぇ': ['gye'], 'ぎょ': ['gyo'],
    'じゃ': ['ja', 'zya', 'jya'], 'じぃ': ['zyi', 'jyi'], 'じゅ': ['ju', 'zyu', 'jyu'], 'じぇ': ['je', 'zye', 'jye'], 'じょ': ['jo', 'zyo', 'jyo'],
    'ぢゃ': ['dya'], 'ぢぃ': ['dyi'], 'ぢゅ': ['dyu'], 'ぢぇ': ['dye'], 'ぢょ': ['dyo'],
    'びゃ': ['bya'], 'びぃ': ['byi'], 'びゅ': ['byu'], 'びぇ': ['bye'], 'びょ': ['byo'],
    'ぴゃ': ['pya'], 'ぴぃ': ['pyi'], 'ぴゅ': ['pyu'], 'ぴぇ': ['pye'], 'ぴょ': ['pyo'],
    'ふぁ': ['fa'], 'ふぃ': ['fi'], 'ふぇ': ['fe'], 'ふぉ': ['fo'], 'ふゅ': ['fyu'],
    'てぃ': ['thi'], 'てゅ': ['thu'], 'でぃ': ['dhi'], 'でゅ': ['dhu'],
    'とぅ': ['twu'], 'どぅ': ['dwu'],
    'うぃ': ['wi', 'whi'], 'うぇ': ['we', 'whe'], 'うぉ': ['who'],
    'ゔぁ': ['va'], 'ゔぃ': ['vi'], 'ゔぇ': ['ve'], 'ゔぉ': ['vo'],
    'つぁ': ['tsa'], 'つぃ': ['tsi'], 'つぇ': ['tse'], 'つぉ': ['tso'],
  };

  const N_OPTS = ['nn', 'xn', "n'"];
  const SMALL_TU = BASE['っ'];
  const VOWEL_LIKE = 'aiueony';

  // カタカナはひらがなに直して扱う（言葉の表にカタカナが混ざってもよいように）
  function toHira(s) {
    return String(s).replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
  }

  function product(a, b) {
    const out = [];
    a.forEach((x) => b.forEach((y) => out.push(x + y)));
    return out;
  }

  function uniq(list) { return Array.from(new Set(list)); }

  // かなの並びを単位に分ける。単位は { kana, opts }。「ん」は opts に 'nn' などを持ち、n だけで打てるかは判定のときに決める
  function parse(word) {
    const s = toHira(word);
    const units = [];
    let i = 0;
    while (i < s.length) {
      const c = s[i];
      if (c === 'っ' && i + 1 < s.length && s[i + 1] !== 'っ') {
        const next = unitAt(s, i + 1);
        if (next && next.kana !== 'ん') {
          const doubled = next.opts.filter((o) => !VOWEL_LIKE.includes(o[0]) && /^[a-z]/.test(o)).map((o) => o[0] + o);
          // 「っち」「っちゃ」は tchi・tcha とも打てる（多くの日本語入力が受け付ける）
          next.opts.filter((o) => o.startsWith('ch')).forEach((o) => doubled.push('t' + o));
          units.push({ kana: c + next.kana, opts: uniq(doubled.concat(product(SMALL_TU, next.opts))) });
          i += 1 + next.kana.length;
          continue;
        }
      }
      const u = unitAt(s, i);
      if (!u) throw new Error(`打てない文字: ${c}`);
      units.push(u);
      i += u.kana.length;
    }
    return units;
  }

  function unitAt(s, i) {
    const c = s[i];
    if (c === 'ん') return { kana: c, opts: N_OPTS.slice(), n: true };
    const two = s.slice(i, i + 2);
    if (PAIR[two]) return { kana: two, opts: uniq(PAIR[two].concat(product(BASE[two[0]], BASE[two[1]]))) };
    if (BASE[c]) return { kana: c, opts: BASE[c].slice() };
    if (/^[a-z0-9]$/.test(c)) return { kana: c, opts: [c] };
    return null;
  }

  // 打てる言葉か（表の検査に使う）
  function typeable(word) {
    try {
      return parse(word).length > 0;
    } catch (e) {
      return false;
    }
  }

  // 判定の状態。typed は打った文字（ローマ字・かなの混ざり）、i は今の単位、buf はその単位で打ったローマ字、kbuf はかなで打った分
  function start(word) {
    return { word: toHira(word), units: parse(word), i: 0, buf: '', kbuf: '', typed: '', done: false, misses: 0 };
  }

  function isHira(ch) { return /^[\u3041-\u3096\u30fc]$/.test(ch); }

  function finishUnit(st) {
    st.i += 1;
    st.buf = '';
    st.kbuf = '';
    if (st.i >= st.units.length) st.done = true;
  }

  // 次の単位の打ち始めとして key を受け付けるか（状態は変えない）
  function startsUnit(unit, key) {
    if (!unit) return false;
    return unit.opts.some((o) => o[0] === key);
  }

  // 1 文字を判定する。正しければ true を返して状態を進める。違えば false（状態は変えない）
  function feed(st, rawKey) {
    if (st.done) return false;
    const key = isHira(rawKey) ? rawKey : String(rawKey).toLowerCase();
    if (key.length !== 1) return false;
    const unit = st.units[st.i];

    // かなで打った（フリック入力・日本語入力で確定前のかな）
    if (isHira(key)) {
      if (st.buf) return false;
      const next = st.kbuf + key;
      if (!unit.kana.startsWith(next)) return false;
      st.kbuf = next;
      st.typed += key;
      if (st.kbuf === unit.kana) finishUnit(st);
      return true;
    }
    if (st.kbuf) return false;

    // 「ん」を n 1 つで済ませて、次の単位の打ち始めに入る（次が母音・y・n で始まらないときだけ）
    if (unit.n && st.buf === 'n' && !N_OPTS.some((o) => o.startsWith('n' + key))) {
      const after = st.units[st.i + 1];
      if (after && !VOWEL_LIKE.includes(key) && startsUnit(after, key)) {
        finishUnit(st);
        return feed(st, key);
      }
      return false;
    }

    const next = st.buf + key;
    const hits = unit.opts.filter((o) => o.startsWith(next));
    if (!hits.length) return false;
    st.buf = next;
    st.typed += key;
    // 候補と打ち切りが同時に合うとき（例はないが）は短いほうで進める。「ん」の n だけは上で扱うのでここでは止まる
    if (hits.includes(next)) finishUnit(st);
    return true;
  }

  // 次に打つべき文字（キーの案内と、苦手なキーの集計に使う）
  function expected(st) {
    if (st.done) return '';
    const g = guide(st);
    return g.rest[0] || '';
  }

  // 画面に出す打ち方。done はもう打った部分、rest は残り（今の単位は打ち始めに合う候補、ほかは先頭の候補）
  function guide(st) {
    let rest = '';
    for (let i = st.i; i < st.units.length; i++) {
      const u = st.units[i];
      if (i === st.i && st.kbuf) {
        rest += romajiOf(u.kana.slice(st.kbuf.length));
        continue;
      }
      if (u.n) {
        const after = st.units[i + 1];
        const single = after && after.opts[0] && !VOWEL_LIKE.includes(after.opts[0][0]);
        const want = single ? 'n' : 'nn';
        rest += i === st.i ? want.slice(Math.min(st.buf.length, want.length)) : want;
        continue;
      }
      if (i === st.i) {
        const o = u.opts.find((x) => x.startsWith(st.buf)) || u.opts[0];
        rest += o.slice(st.buf.length);
      } else rest += u.opts[0];
    }
    return { done: st.typed, rest };
  }

  // かなの並びのローマ字（案内用。打ち方の正解は 1 通りではない）
  function romajiOf(kana) {
    if (!kana) return '';
    return guide(start(kana)).rest;
  }

  // その言葉の打ち始めになれる文字（狙う敵を選ぶときと、同じ打ち始めの言葉を並べないために使う）
  function firstKeys(word) {
    const units = parse(word);
    const u = units[0];
    const keys = new Set(u.opts.map((o) => o[0]));
    keys.add(u.kana[0]);
    return keys;
  }

  // 残りの打鍵数の目安（案内の長さ）
  function remaining(st) { return guide(st).rest.length; }

  // ---- かなの入力（フリック入力・日本語入力の変換前のかな） ----------------------------
  const SMALL = { 'ぁ': 'あ', 'ぃ': 'い', 'ぅ': 'う', 'ぇ': 'え', 'ぉ': 'お', 'ゃ': 'や', 'ゅ': 'ゆ', 'ょ': 'よ', 'っ': 'つ', 'ゎ': 'わ' };
  // 濁点・半濁点・小さい字を取った元の字（が→か、ぱ→は、ゃ→や）
  function baseKana(ch) {
    if (SMALL[ch]) return SMALL[ch];
    const d = ch.normalize('NFD');
    return d.length > 1 ? d[0] : ch;
  }

  // フリック入力では、が は「か」を打ってから濁点で置き換える。次に打つべき字の元の字を打ったときは、
  // ミスにせず置き換えを待つ（true を返す）。Why not ミスにする: 濁点や小さい字のたびにミスになり、つながりが切れる
  function pendingBase(st, ch) {
    if (st.done || st.buf || !isHira(ch)) return false;
    const want = st.units[st.i].kana[st.kbuf.length];
    return !!want && want !== ch && baseKana(want) === ch;
  }

  // 変換前の文字列が prev から next に変わったとき、新しく打ったことにする字。
  // 後ろに足された字に加えて、最後の 1 字が置き換わったとき（濁点・小さい字）はその字も数える。それ以外の変わり方（変換など）は数えない
  function compositionDelta(prev, next) {
    let p = 0;
    while (p < prev.length && p < next.length && prev[p] === next[p]) p++;
    if (p === prev.length) return next.slice(p);
    if (prev.length - p === 1) return next.slice(p);
    return '';
  }

  // かなで打った字を、ローマ字の打鍵数に直す（打鍵の速さをローマ字と同じ物差しにする）。
  // 小さい字は前の字と合わせて 1 打増えるだけなので 1 打（き＋ゃ = ki＋1 = kya）
  function kanaKeys(ch) {
    if (SMALL[ch]) return 1;
    return isHira(ch) ? Math.max(1, romajiOf(ch).length) : 1;
  }

  const KUKana = { toHira, parse, typeable, start, feed, guide, expected, romajiOf, firstKeys, remaining, isHira, baseKana, pendingBase, compositionDelta, kanaKeys };
  if (typeof module !== 'undefined' && module.exports) module.exports = KUKana;
  else window.KUKana = KUKana;
})();
