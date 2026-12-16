/* ニホンゴ関所：見本の式・落とし穴の文字・判定・気になる文字の説明・各言語への書き出し（画面に依存しない部分）
   ブラウザでは window.NihongoSekisho、Node では module.exports として使う。外部ライブラリなし。
   判定は JavaScript の RegExp で行う。PHP と HTML の pattern 属性に合わせた書き換えは、
   JavaScript と同じ結果になるように式を直す（見た目だけを置き換えると意味が変わる箇所があるため） */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.NihongoSekisho = api;
})(typeof self !== 'undefined' ? self : this, function () {
'use strict';

const MAX_RE = 2000;
const MAX_CASES_TEXT = 20000;
const MAX_LINES = 300;

/* ---------- 見本の式 ----------
   cases は [文字列, 通したいなら true / 弾きたいなら false]。見本ページ（mihon/*.html）と内容をそろえる */
const PRESETS = [
  {
    id: 'katakana',
    name: '全角カタカナ（長音符・ヴ対応）',
    re: '^[ァ-ヶー]+$',
    title: '全角カタカナで入力してください',
    desc: 'フリガナ欄などで、全角カタカナだけを通す式です。よく見る [ァ-ン] では漏れる長音符「ー」と「ヴ」「ヵ」「ヶ」を含めています。',
    cases: [
      ['カタカナ', true], ['コーヒー', true], ['ヴァイオリン', true], ['ヶ', true],
      ['ｶﾀｶﾅ', false], ['かたかな', false], ['カタカナ1', false], ['ジョン・スミス', false], ['ヤマダ　ハナコ', false], ['コ―ヒ―', false],
    ],
    points: [
      '[ァ-ン] は文字コードの並びで範囲を決めるため、「ン」より後ろにある「ヴ」「ヵ」「ヶ」と、範囲の外にある「ー」が入りません。',
      '「・」（中黒）は含めていません。外国の名前を受け付けるなら [ァ-ヶー・] のように足します。',
      '半角カナを全角に直してから判定したいときは、NFKC で正規化してから当てます（テスト台の「NFKC で正規化してから判定」）。',
    ],
  },
  {
    id: 'katakana-name',
    name: 'カタカナの氏名（姓と名の間に空白1つ）',
    re: '^[ァ-ヶー]+(?:[ 　][ァ-ヶー]+)?$',
    title: '全角カタカナで、姓と名の間に空白を1つ入れて入力してください',
    desc: '「ヤマダ　ハナコ」のように、姓と名の間に全角か半角の空白を1つだけ許すカタカナの氏名の式です。空白なしでも通します。',
    cases: [
      ['ヤマダ　ハナコ', true], ['ヤマダ ハナコ', true], ['ヤマダハナコ', true], ['ヴィクトリア', true],
      ['ヤマダ　　ハナコ', false], ['　ヤマダ', false], ['ヤマダ　', false], ['ﾔﾏﾀﾞ ﾊﾅｺ', false], ['ヤマダ ハナコ', false], ['ジョン・スミス', false],
    ],
    points: [
      '空白は [ 　]（半角と全角）に限っています。\\s を使うと、ノーブレークスペースなども通ります。',
      '先頭と末尾の空白は弾きます。入力欄で前後の空白を取り除いてから判定すると、利用者が迷いにくくなります。',
    ],
  },
  {
    id: 'hiragana',
    name: 'ひらがな（ふりがな欄）',
    re: '^[ぁ-ゖー]+$',
    title: 'ひらがなで入力してください',
    desc: 'ふりがな欄向けに、ひらがなと長音符だけを通す式です。「ゔ」「ゕ」「ゖ」も入るよう、範囲の終わりを「ゖ」にしています。',
    cases: [
      ['さくら', true], ['らーめん', true], ['ゔぁいおりん', true], ['ゖ', true],
      ['サクラ', false], ['sakura', false], ['さくら　', false], ['いすゞ', false], ['さくら1', false],
    ],
    points: [
      '[ぁ-ん] では「ゔ」「ゕ」「ゖ」が漏れます。どれも「ん」より後ろに並ぶ文字です。',
      '繰り返し記号「ゝ」「ゞ」は含めていません。社名や地名のふりがなで使うなら [ぁ-ゖーゝゞ] にします。',
    ],
  },
  {
    id: 'hiragana-name',
    name: 'ふりがなの氏名（姓と名の間に空白1つ）',
    re: '^[ぁ-ゖー]+(?:[ 　][ぁ-ゖー]+)?$',
    title: 'ひらがなで、姓と名の間に空白を1つ入れて入力してください',
    desc: '「やまだ　はなこ」のように、姓と名の間に全角か半角の空白を1つだけ許すふりがなの式です。',
    cases: [
      ['やまだ　はなこ', true], ['やまだ はなこ', true], ['やまだはなこ', true],
      ['やまだ　　はなこ', false], ['ヤマダ　ハナコ', false], ['やまだ​はなこ', false], ['やまだ　', false],
    ],
    points: [
      'ゼロ幅スペース（U+200B）は見えませんが、コピーした文字列に混ざることがあります。この式では弾きます。',
    ],
  },
  {
    id: 'zip',
    name: '郵便番号の書式（7桁・ハイフンは任意）',
    re: '^\\d{3}-?\\d{4}$',
    title: '郵便番号を半角数字7桁で入力してください（例：123-4567）',
    desc: '書式だけを確かめる式です。実在する番号かどうかは判定しません。JavaScript の \\d は半角数字だけですが、PHP の u 修飾子つきでは全角数字にも一致するので、書き出しでは [0-9] に直します。',
    cases: [
      ['123-4567', true], ['1234567', true],
      ['１２３－４５６７', false], ['123ー4567', false], ['123‐4567', false], ['123−4567', false], ['〒123-4567', false], ['12-34567', false], ['123-45678', false],
    ],
    points: [
      'ハイフンに見える文字は何種類もあります。全角のハイフンマイナス（U+FF0D）、ハイフン（U+2010）、マイナス記号（U+2212）、長音符「ー」はどれもこの式では弾きます。',
      '全角数字で入力されることが多いなら、NFKC で正規化してから判定すると「１２３－４５６７」も通ります。',
      'PHP では $ が末尾の改行の直前にも一致するため、書き出しでは D 修飾子を付けます。',
    ],
  },
  {
    id: 'alnum',
    name: '半角英数字のみ',
    re: '^[A-Za-z0-9]+$',
    title: '半角英数字で入力してください',
    desc: 'ID 欄などで、全角文字や記号の混入を弾く式です。\\w は「_」も含むので使っていません。',
    cases: [
      ['abc123', true], ['ABC', true], ['2026', true],
      ['ａｂｃ１２３', false], ['abc 123', false], ['abc_123', false], ['abc-123', false], ['ｱｲｳ', false],
    ],
    points: [
      'JavaScript の \\w は [A-Za-z0-9_] と同じですが、PHP の u 修飾子つきでは「あ」のような文字にも一致します。',
    ],
  },
  {
    id: 'kanji-name',
    name: '漢字・かなの氏名（4バイトの漢字に対応）',
    re: '^[\\p{Script=Han}ぁ-ゖァ-ヶー々〆]+(?:[ 　][\\p{Script=Han}ぁ-ゖァ-ヶー々〆]+)?$',
    title: '氏名を漢字かかなで入力してください',
    desc: '「𠮷」のような4バイトの漢字も通すよう、Unicode の文字種（Script=Han）で漢字を指定した氏名の式です。カタカナは \\p{Script=Katakana} にすると半角カナも入ってしまうので、範囲で書いています。',
    cases: [
      ['山田 花子', true], ['𠮷野 太郎', true], ['佐々木 一郎', true], ['髙橋 さくら', true], ['山﨑 ケン', true], ['〆木 ハナ', true],
      ['Yamada', false], ['山田1', false], ['山田　　花子', false], ['ｻﾄｳ', false], ['葛\u{E0100}城 花子', false],
    ],
    points: [
      'u フラグ（PHP では u 修飾子）がないと、「𠮷」は2つの単位に分かれて判定され、範囲や文字種に当たりません。',
      '「々」は漢字の文字種に入りますが、「〆」は入らないので別に足しています。',
      '異体字セレクタ（U+E0100 など）が付いた漢字は、見た目は1字でも2つの文字なので弾かれます。受け付けるなら \\p{Variation_Selector} を足す方法があります。PHP では古い PCRE だと使えないので、手元の PHP で確かめてください（PHP 8.3・PCRE2 10.42 では使えました）。',
    ],
  },
  {
    id: 'no-hankaku-kana',
    name: '半角カナを含まない',
    re: '^[^\\uFF61-\\uFF9F]+$',
    title: '半角カナは使えません。全角で入力してください',
    desc: 'ほかの文字は通し、半角カナ（半角の句読点・中黒・濁点を含む）だけを弾く式です。住所欄や備考欄で使います。',
    cases: [
      ['東京都千代田区', true], ['カタカナ', true], ['abc 123', true], ['ラーメン', true],
      ['ｶﾀｶﾅ', false], ['ﾗｰﾒﾝ', false], ['ﾊﾟﾝ', false], ['ﾞ', false],
    ],
    points: [
      '\\uFF61-\\uFF9F は半角の句読点「｡」から半濁点「ﾟ」までです。PHP では \\x{FF61}-\\x{FF9F} と書きます（書き出しで直します）。',
    ],
  },
];

/* ---------- 落とし穴の文字（テスト台の「落とし穴セット」） ---------- */
const TRAPS = [
  'コーヒー', 'ヴァイオリン', 'ヶ月', 'ヵ所', 'ジョン・スミス', 'コ―ヒ―', 'ヽ',
  'ｶﾀｶﾅ', 'ｶﾞｷﾞ', 'ﾊﾟﾝ', 'ﾗｰﾒﾝ', 'カ゛', 'ガ', 'ㇰ',
  'らーめん', 'ゔぁいおりん', 'いすゞ',
  '𠮷野', '髙橋', '山﨑', '佐々木', '〆切', '〇', '葛\u{E0100}城',
  '山田　花子', '山田 花子', '山田花子 ', '山田 花子', '山田​花子', '山田\t花子',
  '１２３－４５６７', '123ー4567', '123‐4567', '123−4567', '〒123-4567', '①②③',
  'ａｂｃ', 'abc', '㈱', '😀', '👨‍👩‍👧',
];

/* ---------- 気になる文字 ---------- */

const hex = (cp) => 'U+' + cp.toString(16).toUpperCase().padStart(4, '0');
const inRange = (cp, a, b) => cp >= a && cp <= b;

// 1 字ずつ、フォームの判定でつまずきやすい理由を返す（気にしなくてよい字は null）
function charNote(cp, ch) {
  if (cp === 0x30fc) return '長音符。カタカナの範囲 [ァ-ン] の外にある';
  if (cp === 0xff70) return '半角の長音符';
  if (cp === 0xff9e) return '半角の濁点。前の字と合わせて2文字で1字に見える';
  if (cp === 0xff9f) return '半角の半濁点。前の字と合わせて2文字で1字に見える';
  if (inRange(cp, 0xff61, 0xff65)) return '半角の句読点・中黒';
  if (inRange(cp, 0xff66, 0xff9d)) return '半角カナ';
  if (cp === 0x30f4) return '「ン」より後ろに並ぶので [ァ-ン] に入らない';
  if (cp === 0x30f5 || cp === 0x30f6) return '小書きのカ・ケ。「ン」より後ろに並ぶ';
  if (inRange(cp, 0x30f7, 0x30fa)) return 'ワ行の濁音。[ァ-ヶ] にも入らない';
  if (cp === 0x30fb) return '中黒。カタカナの範囲には入らない';
  if (cp === 0x30fd || cp === 0x30fe) return 'カタカナの繰り返し記号';
  if (cp === 0x3094) return '「ん」より後ろに並ぶので [ぁ-ん] に入らない';
  if (cp === 0x3095 || cp === 0x3096) return '小書きのか・け。「ん」より後ろに並ぶ';
  if (cp === 0x309d || cp === 0x309e) return 'ひらがなの繰り返し記号';
  if (cp === 0x3099 || cp === 0x309a) return '結合用の濁点・半濁点。前の字と合わせて1字に見えるが2文字。NFC で1字にまとまる';
  if (cp === 0x309b || cp === 0x309c) return '単独の濁点・半濁点。NFC でも前の字とまとまらない';
  if (inRange(cp, 0x31f0, 0x31ff)) return '小書きのカタカナ（拡張）。[ァ-ヶ] に入らない';
  if (cp === 0x3005) return '繰り返し記号。漢字の文字種（Script=Han）に入る';
  if (cp === 0x3006) return '漢字の文字種（Script=Han）に入らない';
  if (cp === 0x3007) return '漢数字のゼロ。漢字の文字種に入る';
  if (inRange(cp, 0xf900, 0xfaff)) return 'CJK 互換漢字。NFC/NFKC で別の字に置き換わることがある';
  if (inRange(cp, 0xfe00, 0xfe0f) || inRange(cp, 0xe0100, 0xe01ef)) return '異体字セレクタ。見えないが1文字として数える';
  if (cp === 0x200d) return 'ゼロ幅接合子（絵文字をつなぐ見えない文字）';
  if (cp === 0x200b) return 'ゼロ幅スペース（見えない）';
  if (cp === 0xfeff) return 'BOM／ゼロ幅のノーブレークスペース（見えない）';
  if (cp === 0x3000) return '全角スペース。JavaScript の \\s に入る';
  if (cp === 0x00a0) return 'ノーブレークスペース。JavaScript の \\s に入る';
  if (cp === 0x09) return 'タブ';
  if (inRange(cp, 0xff10, 0xff19)) return '全角数字。PHP の u 修飾子つきの \\d に一致する';
  if (inRange(cp, 0xff21, 0xff3a) || inRange(cp, 0xff41, 0xff5a)) return '全角英字';
  if (cp === 0xff0d) return '全角のハイフンマイナス';
  if (inRange(cp, 0x2010, 0x2015)) return 'ハイフン・ダッシュの仲間（半角の - とは別の字）';
  if (cp === 0x2212) return 'マイナス記号（半角の - とは別の字）';
  if (cp === 0x301c || cp === 0xff5e) return '波ダッシュ・全角チルダ（見た目が似た別の字）';
  if (cp === 0x3012) return '郵便記号';
  if (cp > 0xffff) {
    if (/\p{Extended_Pictographic}/u.test(ch)) return '絵文字。4バイト文字で、UTF-16 では2単位';
    return '4バイト文字。u フラグなしでは2つの単位に分かれる';
  }
  if (ch.normalize('NFKC') !== ch) return `互換文字。NFKC で「${ch.normalize('NFKC')}」に変わる`;
  return null;
}

// 文字列の中の気になる文字を、出てきた順に重複なしで返す。前後の半角空白も知らせる
function inspect(s) {
  const out = [];
  const seen = new Set();
  const chars = Array.from(String(s));
  chars.forEach((ch, i) => {
    const cp = ch.codePointAt(0);
    let note = charNote(cp, ch);
    if (cp === 0x20 && (i === 0 || i === chars.length - 1)) note = i === 0 ? '先頭の半角スペース' : '末尾の半角スペース';
    if (note && !seen.has(cp)) {
      seen.add(cp);
      out.push({ ch, code: hex(cp), note });
    }
  });
  return out;
}

// 見えない文字や空白を、表で見分けられる記号に置き換える
function visible(s) {
  return Array.from(String(s)).map((ch) => {
    const cp = ch.codePointAt(0);
    if (cp === 0x20) return '␣';
    if (cp === 0x3000) return '□';
    if (cp === 0x09) return '⇥';
    if (cp === 0x00a0) return '⍽';
    if (cp === 0x200b || cp === 0x200d || cp === 0xfeff || inRange(cp, 0xfe00, 0xfe0f) || inRange(cp, 0xe0100, 0xe01ef)) return `⟨${hex(cp)}⟩`;
    return ch;
  }).join('');
}

/* ---------- テスト文字列 ---------- */

// 1 行に 1 つ。行頭が「+ 」なら通したい、「- 」なら弾きたい文字列。空の行は飛ばす
function parseCases(text) {
  const out = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    if (line === '') continue;
    if (line.startsWith('+ ')) out.push({ text: line.slice(2), expect: true });
    else if (line.startsWith('- ')) out.push({ text: line.slice(2), expect: false });
    else out.push({ text: line, expect: null });
    if (out.length >= MAX_LINES) break;
  }
  return out.filter((c) => c.text !== '');
}

function casesToText(cases) {
  return cases.map(([text, expect]) => (expect === true ? '+ ' : expect === false ? '- ' : '') + text).join('\n');
}

/* ---------- 判定 ---------- */

function compile(source, flags) {
  try {
    return { re: new RegExp(source, flags), error: null };
  } catch (e) {
    return { re: null, error: String(e && e.message || e) };
  }
}

// opts: { u: u フラグを付けるか, nfkc: 判定の前に NFKC で正規化するか }
function run(source, cases, opts) {
  const o = { u: true, nfkc: false, ...(opts || {}) };
  const main = compile(source, o.u ? 'u' : '');
  if (main.error) return { error: main.error, rows: [], summary: null };
  const other = compile(source, o.u ? '' : 'u');
  const rows = cases.map((c) => {
    const value = o.nfkc ? c.text.normalize('NFKC') : c.text;
    const pass = main.re.test(value);
    const hints = [];
    if (o.nfkc && value !== c.text) hints.push(`NFKC で「${visible(value)}」にしてから判定`);
    if (!o.nfkc && !pass) {
      const k = c.text.normalize('NFKC');
      const n = c.text.normalize('NFC');
      if (n !== c.text && main.re.test(n)) hints.push('NFC で正規化すると通る');
      else if (k !== c.text && main.re.test(k)) hints.push(`NFKC で正規化すると通る（「${visible(k)}」になる）`);
    }
    if (other.re && other.re.test(value) !== pass) hints.push(o.u ? `u フラグなしだと「${pass ? '止' : '通'}」になる` : `u フラグありだと「${pass ? '止' : '通'}」になる`);
    const verdict = c.expect === null ? null : pass === c.expect ? 'ok' : 'ng';
    return { text: c.text, expect: c.expect, pass, verdict, chars: inspect(c.text), hints };
  });
  const withExpect = rows.filter((r) => r.verdict);
  return {
    error: null,
    rows,
    summary: {
      total: rows.length,
      passed: rows.filter((r) => r.pass).length,
      expected: withExpect.length,
      mismatched: withExpect.filter((r) => r.verdict === 'ng').length,
    },
  };
}

/* ---------- 式の分解 ----------
   JavaScript（u フラグ）の正規表現を、書き換えに必要な粒度の部品に分ける。
   完全な構文解析はしない（誤りのある式は書き出しの前に RegExp で弾く） */
function tokenize(source) {
  const a = Array.from(String(source));
  const out = [];
  let i = 0;
  let inClass = false;
  let depth = 0;
  const readUntil = (close) => {
    let j = i;
    while (j < a.length && a[j] !== close) j++;
    return j < a.length ? j : -1;
  };
  while (i < a.length) {
    const c = a[i];
    if (c === '\\') {
      const n = a[i + 1];
      let v = '\\';
      let end = i + 1;
      if (n === undefined) { end = i + 1; }
      else if ((n === 'u' || n === 'p' || n === 'P' || n === 'k') && a[i + 2] === (n === 'k' ? '<' : '{')) {
        i += 2;
        const j = readUntil(n === 'k' ? '>' : '}');
        i -= 2;
        end = j === -1 ? i + 2 : j + 1;
      } else if (n === 'u' && /^[0-9a-fA-F]{4}$/.test(a.slice(i + 2, i + 6).join(''))) end = i + 6;
      else if (n === 'x' && /^[0-9a-fA-F]{2}$/.test(a.slice(i + 2, i + 4).join(''))) end = i + 4;
      else if (n === 'c' && /[A-Za-z]/.test(a[i + 2] || '')) end = i + 3;
      else if (!inClass && /[1-9]/.test(n)) { end = i + 2; while (/[0-9]/.test(a[end] || '')) end++; }
      else end = i + 2;
      v = a.slice(i, end).join('');
      out.push({ k: 'esc', v, inClass, depth });
      i = end;
      continue;
    }
    if (inClass) {
      if (c === ']') { out.push({ k: 'classClose', v: c, inClass: false, depth }); inClass = false; }
      else out.push({ k: 'lit', v: c, inClass: true, depth });
      i++;
      continue;
    }
    if (c === '[') {
      const neg = a[i + 1] === '^';
      out.push({ k: 'classOpen', v: neg ? '[^' : '[', inClass: false, depth });
      inClass = true;
      i += neg ? 2 : 1;
      continue;
    }
    if (c === '(') {
      let v = '(';
      const rest = a.slice(i, i + 4).join('');
      if (rest.startsWith('(?<=') || rest.startsWith('(?<!')) v = rest;
      else if (rest.startsWith('(?:') || rest.startsWith('(?=') || rest.startsWith('(?!')) v = rest.slice(0, 3);
      else if (rest.startsWith('(?<')) {
        const j = a.indexOf('>', i);
        v = j === -1 ? '(?<' : a.slice(i, j + 1).join('');
      }
      out.push({ k: 'groupOpen', v, inClass: false, depth });
      depth++;
      i += Array.from(v).length;
      continue;
    }
    if (c === ')') { depth = Math.max(0, depth - 1); out.push({ k: 'groupClose', v: c, inClass: false, depth }); i++; continue; }
    const kind = c === '|' ? 'alt' : c === '^' ? 'start' : c === '$' ? 'end' : c === '.' ? 'dot' : 'lit';
    out.push({ k: kind, v: c, inClass: false, depth });
    i++;
  }
  return out;
}

/* ---------- PHP への書き出し ---------- */

// JavaScript の \s と同じ文字（MDN の Character classes に載っている一覧）
const JS_SPACE = '\\t\\n\\x{0B}\\f\\r\\x{20}\\x{A0}\\x{1680}\\x{2000}-\\x{200A}\\x{2028}\\x{2029}\\x{202F}\\x{205F}\\x{3000}\\x{FEFF}';
// PCRE は一般カテゴリの長い名前と「gc=」を受け付けないので、短い名前に直す
const GC_LONG = {
  Letter: 'L', Cased_Letter: 'L&', Uppercase_Letter: 'Lu', Lowercase_Letter: 'Ll', Titlecase_Letter: 'Lt', Modifier_Letter: 'Lm', Other_Letter: 'Lo',
  Mark: 'M', Nonspacing_Mark: 'Mn', Spacing_Mark: 'Mc', Enclosing_Mark: 'Me',
  Number: 'N', Decimal_Number: 'Nd', Letter_Number: 'Nl', Other_Number: 'No',
  Punctuation: 'P', Connector_Punctuation: 'Pc', Dash_Punctuation: 'Pd', Open_Punctuation: 'Ps', Close_Punctuation: 'Pe', Initial_Punctuation: 'Pi', Final_Punctuation: 'Pf', Other_Punctuation: 'Po',
  Symbol: 'S', Math_Symbol: 'Sm', Currency_Symbol: 'Sc', Modifier_Symbol: 'Sk', Other_Symbol: 'So',
  Separator: 'Z', Space_Separator: 'Zs', Line_Separator: 'Zl', Paragraph_Separator: 'Zp',
  Other: 'C', Control: 'Cc', Format: 'Cf', Surrogate: 'Cs', Private_Use: 'Co', Unassigned: 'Cn',
};
const GC_SHORT = new Set(Object.values(GC_LONG).concat(['LC']));

function phpProperty(v, notes) {
  const m = /^\\([pP])\{([^}]*)\}$/.exec(v);
  if (!m) return v;
  const [, p, body] = m;
  const eq = body.indexOf('=');
  const key = eq === -1 ? '' : body.slice(0, eq);
  const val = eq === -1 ? body : body.slice(eq + 1);
  // PCRE2 の \p{Han} は Script_Extensions で判定するため（「・」なども一致する）、sc: を付けて Script に限る
  if (key === 'Script' || key === 'sc' || key === 'Script_Extensions' || key === 'scx') {
    const ext = key === 'Script_Extensions' || key === 'scx';
    notes.add(`\\p{${key}=…} を \\p{${ext ? 'scx' : 'sc'}:…} に直しました。PHP の \\p{Han} のような書き方は Script_Extensions で判定され、「・」なども一致するためです。古い PHP では sc: や scx: が使えないことがあります。`);
    return `\\${p}{${ext ? 'scx' : 'sc'}:${val}}`;
  }
  if (key === 'General_Category' || key === 'gc' || key === '') {
    if (GC_LONG[val]) return `\\${p}{${GC_LONG[val] === 'L&' ? 'L&' : GC_LONG[val]}}`;
    if (GC_SHORT.has(val)) return `\\${p}{${val}}`;
    if (key === '') {
      notes.add(`\\${p}{${val}} は PHP（PCRE）の文字種として使えないことがあります。手元の PHP で確かめてください。`);
      return v;
    }
  }
  notes.add(`\\${p}{${body}} は PHP（PCRE）では書き方が違うか、使えないことがあります。`);
  return v;
}

function toPHPPattern(source) {
  const notes = new Set();
  let hasEnd = false;
  const parts = tokenize(source).map((t) => {
    if (t.k === 'esc') {
      const v = t.v;
      if (v === '\\d') { notes.add('\\d を [0-9] に直しました。PHP の u 修飾子つきでは \\d が全角数字などにも一致するためです。'); return t.inClass ? '0-9' : '[0-9]'; }
      if (v === '\\w') { notes.add('\\w を [A-Za-z0-9_] に直しました。PHP の u 修飾子つきでは \\w がかなや漢字にも一致するためです。'); return t.inClass ? 'A-Za-z0-9_' : '[A-Za-z0-9_]'; }
      if (v === '\\s') { notes.add('\\s を、JavaScript の \\s と同じ文字の一覧に直しました（PHP とは含む文字が少し違うため）。'); return t.inClass ? JS_SPACE : `[${JS_SPACE}]`; }
      if (v === '\\D' || v === '\\W' || v === '\\S') {
        const body = v === '\\D' ? '0-9' : v === '\\W' ? 'A-Za-z0-9_' : JS_SPACE;
        if (!t.inClass) { notes.add(`${v} を JavaScript と同じ意味の否定の文字クラスに直しました。`); return `[^${body}]`; }
        notes.add(`文字クラスの中の ${v} は、PHP の u 修飾子つきでは JavaScript と意味が変わります。式を書き換えて確かめてください。`);
        return v;
      }
      if (v === '\\v') return '\\x{0B}';
      if (/^\\u[0-9a-fA-F]{4}$/.test(v)) return `\\x{${v.slice(2).toUpperCase()}}`;
      if (/^\\u\{[0-9a-fA-F]+\}$/.test(v)) return `\\x{${v.slice(3, -1).toUpperCase()}}`;
      if (/^\\[pP]\{/.test(v)) return phpProperty(v, notes);
      if (v === '\\/') return v;
      return v;
    }
    if (t.v === '/') return '\\/';
    if (t.k === 'dot') { notes.add('. を [^\\n\\r\\x{2028}\\x{2029}] に直しました。PHP の . は \\r や U+2028 にも一致するためです。'); return '[^\\n\\r\\x{2028}\\x{2029}]'; }
    if (t.k === 'end') hasEnd = true;
    if (t.k === 'groupOpen' && (t.v === '(?<=' || t.v === '(?<!')) notes.add('後読み (?<= ) は、PHP では長さが決まっていないとエラーになることがあります。');
    return t.v;
  });
  if (hasEnd) notes.add('$ が末尾の改行の直前にも一致しないよう、D 修飾子を付けています。');
  return { pattern: parts.join(''), modifiers: hasEnd ? 'uD' : 'u', notes: [...notes] };
}

// PHP の単一引用符の文字列に入れる（\ の後ろが \ か ' か文字列の終わりのときだけ \ を重ねる）
function phpQuote(s) {
  let out = '';
  const a = Array.from(s);
  for (let i = 0; i < a.length; i++) {
    const c = a[i];
    if (c === '\\') {
      const n = a[i + 1];
      if (n === '\\') { out += '\\\\\\\\'; i++; continue; }
      if (n === "'") { out += "\\\\\\'"; i++; continue; }
      if (n === undefined) { out += '\\\\'; continue; }
      out += '\\';
      continue;
    }
    out += c === "'" ? "\\'" : c;
  }
  return `'${out}'`;
}

function toPHP(source, opts) {
  const o = { nfkc: false, ...(opts || {}) };
  const p = toPHPPattern(source);
  const lines = [];
  if (o.nfkc) lines.push('// intl 拡張の Normalizer で、半角カナや全角英数字を NFKC で直してから判定する', '$value = Normalizer::normalize($value, Normalizer::FORM_KC);');
  lines.push('// 不正な UTF-8 のときは false が返るので、=== 1 で通過を確かめる');
  lines.push(`if (preg_match(${phpQuote('/' + p.pattern + '/' + p.modifiers)}, $value) === 1) {`, '    // 通過', '}');
  return { code: lines.join('\n'), pattern: p.pattern, modifiers: p.modifiers, notes: p.notes };
}

/* ---------- JavaScript への書き出し ---------- */

function toJSPattern(source) {
  return tokenize(source).map((t) => (t.k === 'lit' && t.v === '/' ? '\\/' : t.v)).join('');
}

function toJS(source, opts) {
  const o = { nfkc: false, ...(opts || {}) };
  const lines = [`const re = /${toJSPattern(source)}/u;`];
  if (o.nfkc) lines.push("const normalized = value.normalize('NFKC');", 'if (re.test(normalized)) {');
  else lines.push('if (re.test(value)) {');
  lines.push('  // 通過', '}');
  return { code: lines.join('\n') };
}

/* ---------- HTML の pattern 属性への書き出し ----------
   pattern は v フラグで、^(?: と )$ で囲んで評価される（MDN の pattern 属性の解説）。
   v フラグでは文字クラスの中の ( ) [ { } / - | を \ でエスケープする必要がある */
const V_RESERVED_IN_CLASS = new Set(['(', ')', '[', '{', '}', '/', '|']);
const V_DOUBLE = new Set(Array.from('&!#$%*+,.:;<=>?@^`~'));

function toHTMLPattern(source) {
  const notes = new Set();
  const toks = tokenize(source);
  // 一番外側の先頭の ^ と末尾の $ を外す
  const hasTopAlt = toks.some((t) => t.k === 'alt' && t.depth === 0);
  let first = 0;
  let last = toks.length;
  if (toks[0] && toks[0].k === 'start') { first = 1; }
  if (last > first && toks[last - 1].k === 'end' && toks[last - 1].depth === 0) last -= 1;
  if (first === 1 || last < toks.length) notes.add('先頭の ^ と末尾の $ を外しました。pattern 属性は値の全体に一致したときだけ通すので、付けなくても同じです。');
  if (first === 0 || last === toks.length) notes.add('元の式は ^ か $ がなく、部分一致で使う式かもしれません。pattern 属性では値の全体に一致する必要があります。');
  if (hasTopAlt) notes.add('式の一番外側に | があるため、^ と $ を外すと意味が変わることがあります。全体を (?: ) で囲んでから試してください。');
  const body = toks.slice(first, last);
  // 文字クラスの中の - が範囲を表すかどうかを決める
  const out = [];
  for (let i = 0; i < body.length; i++) {
    const t = body[i];
    if (t.k !== 'classOpen') { out.push(t.v); continue; }
    out.push(t.v);
    const items = [];
    let j = i + 1;
    while (j < body.length && body[j].k !== 'classClose') items.push(body[j++]);
    const atom = (x) => x && (x.k === 'lit' || (x.k === 'esc' && !/^\\[dDwWsSpP]/.test(x.v)));
    let n = 0;
    const emit = [];
    while (n < items.length) {
      const x = items[n];
      if (atom(x) && items[n + 1] && items[n + 1].k === 'lit' && items[n + 1].v === '-' && atom(items[n + 2])) {
        emit.push(litV(x), '-', litV(items[n + 2]));
        n += 3;
        continue;
      }
      if (x.k === 'lit' && x.v === '-') { emit.push('\\-'); notes.add('文字クラスの中の - を \\- にしました（v フラグでは必要です）。'); n++; continue; }
      if (x.k === 'lit' && V_DOUBLE.has(x.v) && items[n + 1] && items[n + 1].k === 'lit' && items[n + 1].v === x.v) {
        emit.push(x.v, '\\' + x.v);
        n += 2;
        continue;
      }
      emit.push(litV(x));
      n++;
    }
    out.push(...emit);
    if (j < body.length) out.push(body[j].v);
    i = j;
  }
  function litV(x) {
    if (x.k === 'lit' && V_RESERVED_IN_CLASS.has(x.v)) {
      notes.add('文字クラスの中の ( ) [ { } / | を \\ でエスケープしました（v フラグでは必要です）。');
      return '\\' + x.v;
    }
    return x.v;
  }
  return { pattern: out.join(''), notes: [...notes] };
}

const escAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function supportsV() {
  try { new RegExp('', 'v'); return true; } catch (e) { return false; }
}

// HTML 版の式を、ブラウザと同じ ^(?: )$ と v フラグで評価し、元の式（u フラグ）と結果を比べる
function checkHTML(source, cases) {
  const h = toHTMLPattern(source);
  if (!supportsV()) return { ...h, error: null, supported: false, diffs: [] };
  const c = compile(`^(?:${h.pattern})$`, 'v');
  if (c.error) return { ...h, error: c.error, supported: true, diffs: [] };
  const orig = compile(source, 'u');
  const diffs = [];
  if (orig.re) {
    for (const k of cases) {
      if (k.text === '') continue;
      const a = orig.re.test(k.text);
      const b = c.re.test(k.text);
      if (a !== b) diffs.push({ text: k.text, orig: a, html: b });
    }
  }
  return { ...h, error: null, supported: true, diffs };
}

function toHTML(source, title) {
  const h = toHTMLPattern(source);
  const t = title || '入力できる文字を説明する文';
  return { code: `<input type="text" name="field" pattern="${escAttr(h.pattern)}" title="${escAttr(t)}" required>`, pattern: h.pattern, notes: h.notes };
}

/* ---------- 保存値 ---------- */

const DEFAULTS = Object.freeze({ preset: PRESETS[0].id, re: PRESETS[0].re, cases: casesToText(PRESETS[0].cases), u: true, nfkc: false });

// localStorage から読んだ値を確かめ、形の違う項目は既定値に戻す
function normalizeState(raw) {
  const s = { ...DEFAULTS };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return s;
  if (typeof raw.re === 'string') s.re = raw.re.slice(0, MAX_RE);
  if (typeof raw.cases === 'string') s.cases = raw.cases.slice(0, MAX_CASES_TEXT);
  s.preset = PRESETS.some((p) => p.id === raw.preset) ? raw.preset : '';
  if (typeof raw.u === 'boolean') s.u = raw.u;
  if (typeof raw.nfkc === 'boolean') s.nfkc = raw.nfkc;
  return s;
}

const presetById = (id) => PRESETS.find((p) => p.id === id) || null;

return {
  MAX_RE, MAX_CASES_TEXT, MAX_LINES, PRESETS, TRAPS, DEFAULTS,
  inspect, visible, parseCases, casesToText, run, tokenize,
  toPHPPattern, phpQuote, toPHP, toJSPattern, toJS, toHTMLPattern, toHTML, checkHTML, supportsV, escAttr,
  normalizeState, presetById,
};
});
