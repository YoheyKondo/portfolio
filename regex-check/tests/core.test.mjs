// 正規表現チェッカー core.js のテスト（node --test）。
// 期待する値は、PHP 8.3.6（PCRE2 10.42）で実際に preg_match_all・preg_replace を動かして得た結果を書き写したもの。
// テストを動かすのに PHP は要らない。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const R = require('../assets/core.js');

const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const bytePos = (s, i) => R.utf8Length(s.slice(0, i));
function positions(res) {
  return res.matches.map((m) => [[m.bstart, m.bend], ...Array.from({ length: res.capCount }, (_, k) => (m.groups[k] ? [m.groups[k].bstart, m.groups[k].bend] : null))]);
}
function replacedHex(res) { return res.replacedBytes ? hex(res.replacedBytes) : hex(R.utf8(res.replaced)); }

// PHP 8.3.6（PCRE2 10.42）の preg_match_all（PREG_OFFSET_CAPTURE、位置はバイト）と preg_replace の結果
// [式, 文字列, 置換文字列, 一致ごとの [全体, グループ…] のバイト位置, 置換結果の 16 進数]
const PHP_OK = [
  ["/abc/","xabcabc","[$0]",[[[1,4]],[[4,7]]],"785b6162635d5b6162635d"],
  ["/$/","ab\n","#",[[[2,2]],[[3,3]]],"6162230a23"],
  ["/a$/","a\n","#",[[[0,1]]],"230a"],
  ["/a$/D","a\n","#",[],"610a"],
  ["/$/m","a\r\nb\n","#",[[[2,2]],[[4,4]],[[5,5]]],"610d230a62230a23"],
  ["/^/m","a\nb\n","#",[[[0,0]],[[2,2]]],"23610a23620a"],
  ["/^.+$/m","one\r\ntwo\r\n","<$0>",[[[0,4]],[[5,9]]],"3c6f6e650d3e0a3c74776f0d3e0a"],
  ["/./","\r\n","#",[[[0,1]]],"230a"],
  ["/a.c/s","a\nc","#",[[[0,3]]],"23"],
  ["/\\s+/u","a　b  cd﻿e","_",[[[1,4]],[[5,8]],[[9,11]]],"615f625f635f64efbbbf65"],
  ["/\\s+/","a　b \tc\u000bd","_",[[[5,7]],[[8,9]]],"61e38080625f635f64"],
  ["/\\d+/u","x12３４٥y","<$0>",[[[1,11]]],"783c3132efbc93efbc94d9a53e79"],
  ["/\\d+/","x12３４y","<$0>",[[[1,3]]],"783c31323eefbc93efbc9479"],
  ["/\\w+/u","abc 日本語_x é ok","[$0]",[[[0,3]],[[4,15]],[[16,18]],[[19,21]]],"5b6162635d205be697a5e69cace8aa9e5f785d205bc3a95d205b6f6b5d"],
  ["/\\w+/","abc 日本 ok","[$0]",[[[0,3]],[[11,13]]],"5b6162635d20e697a5e69cac205b6f6b5d"],
  ["/\\bcat\\b/u","cat concat ねこcat","[$0]",[[[0,3]]],"5b6361745d20636f6e63617420e381ade38193636174"],
  ["/\\h+/u","a \t　b\nc","_",[[[1,6]]],"615f620a63"],
  ["/\\v+/u","a\n\u000b\rb c","_",[[[1,4]],[[5,8]]],"615f625f63"],
  ["/\\R/","a\r\nb\nc\rd","|",[[[1,3]],[[4,5]],[[6,7]]],"617c627c637c64"],
  ["/\\Aab|cd\\z/","abcd","#",[[[0,2]],[[2,4]]],"2323"],
  ["/x\\Z/","x\n","#",[[[0,1]]],"230a"],
  ["/x\\z/","x\n","#",[],"780a"],
  ["/(?P<year>\\d{4})-(?P<m>\\d\\d)/","2024-05 1999-12","${m}/$1",[[[0,7],[0,4],[5,7]],[[8,15],[8,12],[13,15]]],"247b6d7d2f3230323420247b6d7d2f31393939"],
  ["/(?'w'\\w)\\k{w}/","aabbcd","<$1>",[[[0,2],[0,1]],[[2,4],[2,3]]],"3c613e3c623e6364"],
  ["/(?P<q>[\"'])\\w+(?P=q)/","\"ab\" 'cd' \"ef'","[$2]",[[[0,4],[0,1]],[[5,9],[5,6]]],"5b5d205b5d2022656627"],
  ["/\\x{3042}+/u","ああいあ","<$0>",[[[0,6]],[[9,12]]],"3ce38182e381823ee381843ce381823e"],
  ["/\\Qa.b*\\E+/","a.b**a.bb","#",[[[0,5]]],"23612e6262"],
  ["/[[:alpha:]]+[[:digit:]]/","abc1 de2","#",[[[0,4]],[[5,8]]],"232023"],
  ["/[[:punct:]]+/u","a!?¥＄！^b","#",[[[1,3]],[[8,12]]],"6123c2a5efbc842362"],
  ["/[[:^alpha:][:space:]]+/","ab12 cd","#",[[[2,5]]],"6162236364"],
  ["/a b # comment\n c/x","abc a b c","#",[[[0,3]]],"23206120622063"],
  ["/[a b]+/x","a b","#",[[[0,3]]],"23"],
  ["/a+/U","aaa","<$0>",[[[0,1]],[[1,2]],[[2,3]]],"3c613e3c613e3c613e"],
  ["/a+?/U","aaa","<$0>",[[[0,3]]],"3c6161613e"],
  ["/a/A","aab","#",[[[0,1]],[[1,2]]],"232362"],
  ["/\\Ga/","aaba","#",[[[0,1]],[[1,2]]],"23236261"],
  ["/(a)(?<n>b)\\1/n","abb ab a","<$1>",[[[0,3],[1,2]]],"3c623e2061622061"],
  ["/(a(?i)b|c)/","aB C c","[$1]",[[[0,2],[0,2]],[[3,4],[3,4]],[[5,6],[5,6]]],"5b61425d205b435d205b635d"],
  ["/((?i)a)b/","Ab AB","#",[[[0,2],[0,1]]],"23204142"],
  ["/(?i:a)b/","Ab AB","#",[[[0,2]]],"23204142"],
  ["/a(?-i)b/i","AB Ab","#",[[[3,5]]],"41422023"],
  ["/k/iu","KKk","#",[[[0,1]],[[1,4]],[[4,5]]],"232323"],
  ["/[a-z]+/i","ABCdef","#",[[[0,6]]],"23"],
  ["/é/i","É é","#",[[[3,5]]],"c3892023"],
  ["/é/iu","É é","#",[[[0,2]],[[3,5]]],"232023"],
  ["/\\p{Lu}/iu","aA","#",[[[1,2]]],"6123"],
  ["/a++a/","aaa","#",[],"616161"],
  ["/(?>a+)b/","aab ab","<$0>",[[[0,3]],[[4,6]]],"3c6161623e203c61623e"],
  ["/(a+)++b/","aab","[$1]",[[[0,3],[0,2]]],"5b61615d"],
  ["/\"[^\"]*+\"/","\"x\" \"y","#",[[[0,3]]],"23202279"],
  ["/x*/","abc","-",[[[0,0]],[[1,1]],[[2,2]],[[3,3]]],"2d612d622d632d"],
  ["/x*|b/","b","-",[[[0,0]],[[0,1]],[[1,1]]],"2d2d2d"],
  ["/a*?/","aa","-",[[[0,0]],[[0,1]],[[1,1]],[[1,2]],[[2,2]]],"2d2d2d2d2d"],
  ["/\\b/u","ab cd","|",[[[0,0]],[[2,2]],[[3,3]],[[5,5]]],"7c61627c207c63647c"],
  ["/(a)|b/","ab","[$1]",[[[0,1],[0,1]],[[1,2],null]],"5b615d5b5d"],
  ["/./","é","#",[[[0,1]],[[1,2]]],"2323"],
  ["/[é]/","é","#",[[[0,1]],[[1,2]]],"2323"],
  ["/./u","é🍣","#",[[[0,2]],[[2,6]]],"2323"],
  ["/\\p{Han}+/u","漢字・かな","<$0>",[[[0,9]]],"3ce6bca2e5ad97e383bb3ee3818be381aa"],
  ["/\\p{sc:Han}+/u","漢字・かな","<$0>",[[[0,6]]],"3ce6bca2e5ad973ee383bbe3818be381aa"],
  ["/\\p{Hiragana}+/u","ひらがなカタカナ","<$0>",[[[0,12]]],"3ce381b2e38289e3818ce381aa3ee382abe382bfe382abe3838a"],
  ["/(?<=a|bc)x/","ax bcx cx","#",[[[1,2]],[[5,6]]],"612320626323206378"],
  ["/(?<!\\d)\\d{3}(?!\\d)/","12 345 6789","[$0]",[[[3,6]]],"3132205b3334355d2036373839"],
  ["/\\012/","a\nb","#",[[[1,2]]],"612362"],
  ["/(a)\\1{2}/","aaa aa","#",[[[0,3],[0,1]]],"23206161"],
  ["/(a)(b)(c)(d)(e)(f)(g)(h)(i)(j)\\10/","abcdefghijj","#",[[[0,11],[0,1],[1,2],[2,3],[3,4],[4,5],[5,6],[6,7],[7,8],[8,9],[9,10]]],"23"],
  ["/\\cz|\\e/","\u001a\u001b","#",[[[0,1]],[[1,2]]],"2323"],
  ["/[\\d-]+/","12-34","#",[[[0,5]]],"23"],
  ["/[]a]+/","]a]","#",[[[0,3]]],"23"],
  ["/[^]a]+/","xy]a","#",[[[0,2]]],"235d61"],
  ["/a{2}|a{,2}/","aa a{,2}","#",[[[0,2]],[[3,8]]],"232023"],
  ["/(\\w)(\\w)/","abcd","$2$1",[[[0,2],[0,1],[1,2]],[[2,4],[2,3],[3,4]]],"62616463"],
  ["/(\\w)/","ab","\\1\\\\1\\$1$$1${1}0",[[[0,1],[0,1]],[[1,2],[1,2]]],"615c31243124616130625c31243124626230"],
  ["/(a)(b)?/","a","[$1|$2|${1}0|\\1|$12]",[[[0,1],[0,1],null]],"5b617c7c61307c617c5d"],
  ["#/path/(\\w+)#","/path/to","$1",[[[0,8],[6,8]]],"746f"],
  ["{a(b)c}","abc","[$1]",[[[0,3],[1,2]]],"5b625d"],
  ["~\\d+~","a12b","#",[[[1,3]]],"612362"],
  ["/\\p{L}+/u","abc日本ü1","#",[[[0,11]]],"2331"],
  ["/[[:upper:]]/i","aA","#",[[[0,1]],[[1,2]]],"2323"],
  ["/\\N+/","ab\ncd","#",[[[0,2]],[[3,5]]],"230a23"],
  ["/\\o{101}\\101/","AA","#",[[[0,2]]],"23"],
  ["/(*pla:a)a/","aa","#",[[[0,1]],[[1,2]]],"2323"],
  ["/(*FAIL)|a/","a","#",[[[0,1]]],"23"],
  ["/[[:<:]]a/","a ba a","#",[[[0,1]],[[5,6]]],"232062612023"],
  ["/a(?=b)/","ab ac","#",[[[0,1]]],"2362206163"],
  ["/^\\s*$/m","a\n\n  \nb","#",[[[2,5]]],"610a230a62"],
  ["/\\bé/u","é aé","#",[[[0,2]]],"232061c3a9"],
  ["/\\Bx/u","あx x","#",[[[3,4]]],"e38182232078"],
  ["/(?s).(?-s)./","\n\na\n","#",[[[1,3]]],"0a230a"],
  ["/a(?i)b/","ab aB AB","#",[[[0,2]],[[3,5]]],"232023204142"],
  ["/[^a]/i","Ab","#",[[[1,2]]],"4123"],
  ["/(?i)straße/u","STRASSE straẞe Straße","#",[[[8,16]],[[17,24]]],"5354524153534520232023"],
  ["/(a)\\1/i","aA Aa","#",[[[0,2],[0,1]],[[3,5],[3,4]]],"232023"],
  ["/x(?i)[a-c]+/","xABc Xa","#",[[[0,4]]],"23205861"],
  ["/(?i)σ+/u","Σσς","#",[[[0,6]]],"23"],
  ["/🍣+/u","a🍣🍣b","[$0]",[[[1,9]]],"615bf09f8da3f09f8da35d62"],
  ["/.(?=b)/","éb","#",[[[1,2]]],"c32362"],
  ["/[^a]+/","あa","<$0>",[[[0,3]]],"3ce381823e61"],
  ["/\\x{FF}/","ÿ","#",[],"c3bf"],
  ["/[\\x{3040}-\\x{309F}]+/u","カタひらがな","<$0>",[[[6,18]]],"e382abe382bf3ce381b2e38289e3818ce381aa3e"],
  ["/(\\d+)(?:px)?/","10px 20","$1em",[[[0,4],[0,2]],[[5,7],[5,7]]],"3130656d203230656d"],
  ["/(?:ab)*+c/","ababc","#",[[[0,5]]],"23"],
  ["/\\d{2,}?/","12345","[$0]",[[[0,2]],[[2,4]]],"5b31325d5b33345d35"],
  ["/^$/","","E",[[[0,0]]],"45"],
  ["/a|/","ab","-",[[[0,1]],[[1,1]],[[2,2]]],"2d2d622d"],
  ["/(?=a)|a/","aa","-",[[[0,0]],[[0,1]],[[1,1]],[[1,2]]],"2d2d2d2d"],
  ["/\\p{Xan}+/u","a1_b","#",[[[0,2]],[[3,4]]],"235f23"],
  ["/[[:graph:]]+/u","ab​c d","#",[[[0,6]],[[7,8]]],"232023"],
  ["/[\\p{L}&&]/u","a&","#",[[[0,1]],[[1,2]]],"2323"],
  ["/\\bx/","éx","#",[[[2,3]]],"c3a923"],
  ["/\\Bx/","éx","#",[],"c3a978"],
  ["/[[:word:]]+/u","ab_日本","#",[[[0,9]]],"23"],
  ["/(\\A)?x/","x","[$1]",[[[0,1],[0,0]]],"5b5d"],
  ["/(a?)??b/","ab","[$1]",[[[0,2],[0,1]]],"5b615d"],
  ["/x(?:a?){1,3}y/","xaay","#",[[[0,4]]],"23"],
  ["/\\N{2}/","ab\nc","#",[[[0,2]]],"230a63"],
];

// PHP では値が変わる（ブラウザでは再現できず、注意を出すもの）
const PHP_APPROX = [
  ["/(?:(a)|b)+/","ab","<$1>",[[[0,2],[0,1]]],"3c613e"],
  ["/(a??){2,3}/","aa","<$1>",[[[0,0],[0,0]],[[0,1],[0,1]],[[1,1],[1,1]],[[1,2],[1,2]],[[2,2],[2,2]]],"3c3e3c613e3c3e3c613e3c3e"],
  ["/(a??){0,2}/","aa","<$1>",[[[0,0],[0,0]],[[0,1],[0,1]],[[1,1],[1,1]],[[1,2],[1,2]],[[2,2],[2,2]]],"3c3e3c613e3c3e3c613e3c3e"],
  ["/(a??)*/","aa","<$1>",[[[0,0],[0,0]],[[0,1],[1,1]],[[1,1],[1,1]],[[1,2],[2,2]],[[2,2],[2,2]]],"3c3e3c3e3c3e3c3e3c3e"],
  ["/(a*)+/","aa","<$1>",[[[0,2],[2,2]],[[2,2],[2,2]]],"3c3e3c3e"],
  ["/(?:(a)*+x|a)/","a","[$1]",[[[0,1],[0,1]]],"5b615d"],
];

// PHP でもエラーになるもの [式, PHP の警告]
const PHP_ERRORS = [
  ["/a+/r","Unknown modifier 'r'"],
  ["/(?<=a+)x/","Compilation failed: lookbehind assertion is not fixed length at offset 0"],
  ["/(?<n>a)|(?<n>b)/","Compilation failed: two named subpatterns have the same name (PCRE2_DUPNAMES not set) at offset 13"],
  ["/[\\w-.]/","Compilation failed: invalid range in character class at offset 3"],
  ["/a**/","Compilation failed: quantifier does not follow a repeatable item at offset 2"],
];

// 再現できない書き方
const PHP_UNSUPPORTED = ["/\\X/u","/(?R)?a/","/a\\Kb/","/(?|(a)|(b))/","/(?(1)a|b)/"];

// JavaScript の式を書き直した PHP の式。PHP で動かして JavaScript と同じ位置に一致したもの
// [JS の式, フラグ, 文字列, 書き直した式, 一致のバイト位置]
const JS_TO_PHP = [
  ["^\\d+$","gm","12\r\n34\n５６","/(?<![^\\n\\r\\x{2028}\\x{2029}])[0-9]+(?![^\\n\\r\\x{2028}\\x{2029}])/u",[[[0,2]],[[4,6]]]],
  [".+","g","ab\rcd ef","/[^\\n\\r\\x{2028}\\x{2029}]+/u",[[[0,2]],[[3,5]],[[8,10]]]],
  ["\\w+","g","abc 日本 x_1","/[A-Za-z0-9_]+/u",[[[0,3]],[[11,14]]]],
  ["\\bcat\\b","g","cat ねこcat","/(?:(?<=[A-Za-z0-9_])(?![A-Za-z0-9_])|(?<![A-Za-z0-9_])(?=[A-Za-z0-9_]))cat(?:(?<=[A-Za-z0-9_])(?![A-Za-z0-9_])|(?<![A-Za-z0-9_])(?=[A-Za-z0-9_]))/u",[[[0,3]],[[10,13]]]],
  ["\\s+","g","a　b﻿cd","/[\\t-\\r \\x{A0}\\x{1680}\\x{2000}-\\x{200A}\\x{2028}\\x{2029}\\x{202F}\\x{205F}\\x{3000}\\x{FEFF}]+/u",[[[1,4]],[[5,8]]]],
  ["[^]+","g","a\nb","/.+/us",[[[0,3]]]],
  ["a$","g","a\n","/a$/uD",[]],
  ["(?<y>\\d{4})-(\\d\\d)","g","2024-05","/(?<y>[0-9]{4})-([0-9][0-9])/u",[[[0,7],[0,4],[5,7]]]],
  ["\\u3042+","gu","ああい","/あ+/u",[[[0,6]]]],
  ["\\p{Script=Han}+","gu","漢字・","/\\p{sc:Han}+/u",[[[0,6]]]],
  ["colou?r","gi","COLOR colour","/colou?r/iu",[[[0,5]],[[6,12]]]],
  ["(?<=\\$)\\d+","g","$12 13","/(?<=\\$)[0-9]+/u",[[[1,3]]]],
  ["\\v","g","\u000b\n","/\\x0B/u",[[[0,1]]]],
  ["x[]|y","g","xy","/x(?!)|y/u",[[[1,2]]]],
  ["[\\d\\s]+","g","1 2　３","/[0-9\\t-\\r \\x{A0}\\x{1680}\\x{2000}-\\x{200A}\\x{2028}\\x{2029}\\x{202F}\\x{205F}\\x{3000}\\x{FEFF}]+/u",[[[0,6]]]],
  ["\\x41\\cA","g","A\u0001","/A\\x01/u",[[[0,2]]]],
  ["a.c","gs","a\nc","/a.c/us",[[[0,3]]]],
  ["\\D+","g","12ab３","/(?:(?:[^0-9]))+/u",[[[2,7]]]],
  ["[^\\W_]+","g","ab_cd","/(?:(?:(?![_])(?=[A-Za-z0-9_])[\\s\\S]))+/u",[[[0,2]],[[3,5]]]],
  ["\\B.","g","ab","/(?:(?<=[A-Za-z0-9_])(?=[A-Za-z0-9_])|(?<![A-Za-z0-9_])(?![A-Za-z0-9_]))[^\\n\\r\\x{2028}\\x{2029}]/u",[[[1,2]]]],
  ["🍣.","gu","🍣🍣x","/🍣[^\\n\\r\\x{2028}\\x{2029}]/u",[[[0,8]]]],
  ["(a)|b","g","ab","/(a)|b/u",[[[0,1],[0,1]],[[1,2],null]]],
  ["^","gm","a\r\nb\n","/(?<![^\\n\\r\\x{2028}\\x{2029}])/u",[[[0,0]],[[2,2]],[[3,3]],[[5,5]]]],
  ["$","gm","a\r\nb","/(?![^\\n\\r\\x{2028}\\x{2029}])/u",[[[1,1]],[[2,2]],[[4,4]]]],
  ["k","giu","K","/k/iu",[[[0,3]]]],
  ["/","g","a/b","#/#u",[[[1,2]]]],
  ["#","g","a#/","/#/u",[[[1,2]]]],
  ["'\\\\","g","'\\","/'\\\\/u",[[[0,2]]]],
  ["\\.","y",".a.","/\\./uA",[[[0,1]]]],
];

for (const [pattern, subject, replacement, expected, expectedReplace] of PHP_OK) {
  test(`PHP と同じ位置・グループ・置換になる：${JSON.stringify(pattern)} に ${JSON.stringify(subject)}`, () => {
    const res = R.runPhp(pattern, subject, { replacement });
    assert.equal(res.ok, true, res.error && res.error.msg);
    assert.deepEqual(positions(res), expected);
    assert.equal(replacedHex(res), expectedReplace);
  });
}

for (const [pattern, subject, replacement, expected] of PHP_APPROX) {
  test(`PHP と結果が変わる書き方では、ずれるかもしれないと注意を出す：${pattern}`, () => {
    const res = R.runPhp(pattern, subject, { replacement });
    assert.equal(res.ok, true);
    assert.notDeepEqual(positions(res), expected, 'この組み合わせはブラウザでは PHP と同じにならない');
    assert.ok(res.approx.length > 0);
    for (const k of res.approx) assert.ok(R.APPROX[k], k);
  });
}

for (const [pattern, phpWarning] of PHP_ERRORS) {
  test(`PHP でエラーになる式は、エラーとして返す：${pattern}`, () => {
    const res = R.runPhp(pattern, 'abc', { replacement: '' });
    assert.equal(res.ok, false);
    assert.equal(res.error.kind, 'php');
    assert.ok(phpWarning.includes(res.error.en), res.error.en + ' / ' + phpWarning);
    assert.ok(res.error.msg.length > 0);
  });
}

test('再現できない書き方は動かさずに知らせる', () => {
  for (const pattern of PHP_UNSUPPORTED) {
    const res = R.runPhp(pattern, 'ab', {});
    assert.equal(res.ok, false, pattern);
    assert.ok(res.error.kind === 'unsupported' || res.error.kind === 'php', pattern);
  }
  for (const p of ['/(?R)?a/', '/a\\Kb/', '/(?|(a)|(b))/', '/\\X/u', '/(*SKIP)a/', '/(*UTF)a/', '/a(?C1)/', '/(?1)(a)/', '/a\\Gb/']) {
    const res = R.runPhp(p, 'ab', {});
    assert.equal(res.error.kind, 'unsupported', p);
  }
});

for (const [src, flags, subject, expectedPattern, phpMatches] of JS_TO_PHP) {
  test(`JavaScript の式を、PHP で同じ位置に一致する式に書き直す：/${src}/${flags}`, () => {
    const r = R.jsToPhp(src, flags, '');
    assert.equal(r.ok, true);
    assert.equal(r.pattern, expectedPattern);
    const re = new RegExp(src, flags.replace(/[gy]/g, '') + (flags.includes('y') ? 'yd' : 'gd'));
    const list = [];
    let m;
    while ((m = re.exec(subject))) { list.push(m); if (!m[0]) re.lastIndex++; if (!re.global && !re.sticky) break; }
    assert.deepEqual(list.map((x) => x.indices.map((ix) => (ix ? [bytePos(subject, ix[0]), bytePos(subject, ix[1])] : null))), phpMatches);
  });
}

test('PHP の式を書き直した JavaScript の式は、空の一致がなければ PHP と同じ位置に一致する', () => {
  let n = 0;
  for (const [pattern, subject, , expected] of PHP_OK) {
    const c = R.compilePhp(pattern);
    if (!c.ok || !c.utf || c.tree.empty) continue;
    const d = R.phpToJs(pattern);
    const m = /^\/([\s\S]*)\/([a-z]*)$/.exec(d.literal);
    const map = d.groupShift ? d.groupShift.split('、').map((t) => t.split('→').map(Number)) : null;
    const got = [...subject.matchAll(new RegExp(m[1], m[2] + 'd'))].map((x) => {
      const row = x.indices.map((ix) => (ix ? [bytePos(subject, ix[0]), bytePos(subject, ix[1])] : null));
      return map ? [row[0], ...map.map(([, j]) => row[j])] : row;
    });
    assert.deepEqual(got, expected, pattern + ' → ' + d.literal);
    n++;
  }
  assert.ok(n >= 20);
});

test('置換文字列を書き直す（PHP で同じ結果になることを確かめた組み合わせ）', () => {
  const cases = [
    ['(\\w)(\\w)', 'g', '$2$1', '$2$1'], ['(\\d+)', 'g', '[$&]', '[$0]'], ['(a)', 'g', '$$1', '\\$1'], ['(a)', 'g', '\\1\\\\', '\\\\1\\\\\\'],
    ['(a)', 'g', '$10', '${1}0'], ['(?<x>a)', 'g', '<$<x>>', '<$1>'], ['(a)', 'g', '${1}', '\\${1}'], ['(a)(b)(c)(d)(e)(f)(g)(h)(i)(j)', 'g', '$10$1x', '${10}$1x'],
  ];
  for (const [src, flags, js, php] of cases) assert.equal(R.jsToPhp(src, flags, js).replacement, php, js);
  assert.equal(R.phpToJs('/(\\w)(\\w)/', '$2\\1${1}0').replacement, '$2$1$010');
  assert.equal(R.phpToJs('/(a)/', '\\$1 $$1 \\\\').replacement, '$$1 $$$1 \\');
  assert.equal(R.phpToJs('/a/', '$0$').replacement, '$&$$');
  assert.equal(R.phpToJs('/(?>(a))(b)/', '$2-$1').replacement, '$3-$2');
  assert.equal(R.jsToPhp('(a)', 'g', '$`').ok, true);
  assert.equal(R.jsToPhp('(a)', 'g', '$`').unsupported[0].code, 'jsBeforeAfter');
});

test('PHP の単一引用符の文字列に入れると、PHP で元の式に戻る', () => {
  const pairs = [["/a\\/b/u", "'/a\\/b/u'"], ["/it's/", "'/it\\'s/'"], ['/\\\\/', "'/\\\\\\\\/'"], ["/a\\\\\\'/", "'/a\\\\\\\\\\\\\\'/'"], ['/x\\/', "'/x\\/'"], ["/\\'/", "'/\\\\\\'/'"]];
  for (const [raw, quoted] of pairs) assert.equal(R.phpQuote(raw), quoted);
  // 単一引用符ごと貼られた式も読める
  assert.deepEqual(R.runPhp("'/it\\'s/'", "it's", {}).matches.map((m) => m.text), ["it's"]);
});

test('区切り文字を選び、式の中の同じ文字をエスケープする', () => {
  assert.equal(R.delimit('abc', 'u'), '/abc/u');
  assert.equal(R.delimit('a/b', 'u'), '#a/b#u');
  assert.equal(R.delimit('a/#~%!@b', ''), '/a\\/#~%!@b/');
  assert.equal(R.jsToPhp('a\\/b', 'g', '').pattern, '#a/b#u');
});

test('PHP の区切り文字と修飾子を読む', () => {
  assert.deepEqual(R.parsePhpPattern('  /a/iu').mods, { i: true, u: true });
  assert.equal(R.parsePhpPattern('{a{2}b}x').body, 'a{2}b');
  assert.equal(R.parsePhpPattern('(a(b)c)').body, 'a(b)c');
  assert.equal(R.parsePhpPattern('#a\\#b#').body, 'a\\#b');
  assert.equal(R.parsePhpPattern('/a/ i\n').mods.i, true);
  assert.match(R.parsePhpPattern('/a/q').error.en, /Unknown modifier 'q'/);
  assert.match(R.parsePhpPattern('/a/e').error.en, /no longer supported/);
  assert.match(R.parsePhpPattern('/abc').error.en, /No ending delimiter/);
  assert.match(R.parsePhpPattern('abc').error.en, /alphanumeric/);
  assert.match(R.parsePhpPattern('   ').error.en, /Empty/);
  assert.match(R.parsePhpPattern('{abc').error.en, /'}'/);
});

test('u 修飾子なしでは UTF-8 のバイト単位で一致し、位置は文字の先頭に寄せる', () => {
  const res = R.runPhp('/./', 'é', {});
  assert.deepEqual(res.matches.map((m) => [m.bstart, m.bend]), [[0, 1], [1, 2]]);
  assert.deepEqual(res.matches.map((m) => [m.start, m.end]), [[0, 0], [0, 1]]);
  assert.ok(res.warnings.length > 0);
  const u = R.runPhp('/./u', 'é🍣', {});
  assert.deepEqual(u.matches.map((m) => [m.start, m.end, m.bstart]), [[0, 1, 0], [1, 3, 2]]);
});

test('u 修飾子つきでサロゲートの片方があると、PHP と同じくエラーにする', () => {
  assert.equal(R.runPhp('/a/u', 'a\uD800', {}).ok, false);
  assert.equal(R.runPhp('/a/', 'a\uD800', {}).ok, true);
  assert.equal(R.runPhp('/\\x{D800}/u', 'a', {}).ok, false);
});

test('一致の数と文字列の長さに上限がある', () => {
  const many = R.runPhp('/a/', 'a'.repeat(1500), {});
  assert.equal(many.matches.length, R.LIMITS.matches);
  assert.equal(many.truncated, true);
  const js = R.execute({ flavor: 'js', pattern: 'a', flags: 'g', text: 'a'.repeat(1500) });
  assert.equal(js.matches.length, R.LIMITS.matches);
  assert.equal(R.execute({ flavor: 'js', pattern: 'a', flags: 'g', text: 'a'.repeat(R.LIMITS.text + 1) }).error.kind, 'limit');
  assert.equal(R.execute({ flavor: 'php', pattern: '/' + 'a'.repeat(R.LIMITS.pattern + 1) + '/', text: 'a' }).error.kind, 'limit');
  assert.equal(R.execute({ flavor: 'js', pattern: 'a'.repeat(R.LIMITS.pattern + 1), text: 'a' }).error.kind, 'limit');
});

test('JavaScript の式は、ブラウザの RegExp の結果をそのまま返す', () => {
  const r = R.execute({ flavor: 'js', pattern: '(?<y>\\d{4})-(\\d\\d)', flags: 'g', text: '2024-05 ２０２４-０５', replacement: '$2/$<y>' });
  assert.equal(r.matches.length, 1);
  assert.deepEqual(r.matches[0].groups.map((g) => [g.name, g.text]), [['y', '2024'], [null, '05']]);
  assert.equal(r.replaced, '05/2024 ２０２４-０５');
  const lit = R.parseJsInput('/a.c/gis', 'g');
  assert.deepEqual([lit.source, lit.flags, lit.literal], ['a.c', 'gis', true]);
  assert.equal(R.parseJsInput('/a/b', 'g').literal, false, '正しくないフラグならリテラルとして読まない');
  const one = R.execute({ flavor: 'js', pattern: 'a', flags: '', text: 'aaa', replacement: 'b' });
  assert.equal(one.matches.length, 1);
  assert.equal(one.replaced, 'baa');
  const empty = R.execute({ flavor: 'js', pattern: '', flags: 'gu', text: '🍣a' });
  assert.deepEqual(empty.matches.map((m) => m.start), [0, 2, 3], 'u フラグでは空の一致が絵文字の途中に入らない');
  const bad = R.execute({ flavor: 'js', pattern: '(', flags: 'g', text: 'a' });
  assert.equal(bad.ok, false);
  assert.equal(bad.error.kind, 'js');
});

test('おかしな入力でも例外を投げない', () => {
  for (const req of [{}, { flavor: 'php' }, { flavor: 'php', pattern: null, text: undefined }, { flavor: 'js', pattern: 123, text: 456 }, { flavor: 'x', pattern: '/', text: '' }]) {
    assert.doesNotThrow(() => R.execute(req));
  }
  for (const p of ['/[/', '/(?</', '/\\/', '/a{2,1}/', '/[z-a]/', '/\\p{Nope}/u', '/(?P=x)/', '/\\k<x>/', '/\\g{0}/', '/(?<n>a)\\g{-2}/', '/(*X)/', '/[[:foo:]]/', '/\\c/', '/\\o{8}/', '/\\x{110000}/u', '/(?#/']) {
    const r = R.runPhp(p, 'abc', {});
    assert.equal(r.ok, false, p);
    assert.ok(r.error.msg, p);
  }
  for (const s of ['(', '[', '\\', 'a{', '(?<', '\\k<x>', '[\\d-z]']) assert.doesNotThrow(() => R.jsToPhp(s, 'g', '$1'));
});

test('違いの一覧に、意味がずれる書き方を挙げる', () => {
  const codes = (r) => r.notes.map((n) => n.code);
  assert.deepEqual(codes(R.phpToJs('/^\\d+.$/u')).sort(), ['dollar', 'dot', 'ucpDigit'].sort());
  assert.ok(codes(R.phpToJs('/\\s/')).includes('asciiSpace'));
  assert.ok(codes(R.phpToJs('/é/')).includes('bytes'));
  assert.ok(codes(R.phpToJs('/a++/')).includes('atomic'));
  assert.ok(codes(R.jsToPhp('^\\w.$', 'gm', '')).includes('jsMultiline'));
  assert.ok(codes(R.jsToPhp('\\p{Lu}', 'giu', '')).includes('jsPropI'));
  assert.ok(codes(R.jsToPhp('(?<=a+)b', 'g', '')).includes('jsLookbehind'));
  assert.equal(R.jsToPhp('[a&&b]', 'gv', '').ok, false);
  const n = R.phpToJs('/(?P<y>\\d{4})/u', '$1');
  assert.equal(n.literal, '/(?<y>\\p{Nd}{4})/gu');
  assert.equal(n.snippet.split('\n')[1], "const result = text.replace(/(?<y>\\p{Nd}{4})/gu, '$1');");
  assert.equal(R.jsToPhp('\\d+', 'g', '').snippet, "preg_match_all('/[0-9]+/u', $text, $m);");
  assert.equal(R.jsToPhp('\\d+', '', '').snippet, "preg_match('/[0-9]+/u', $text, $m);");
});
