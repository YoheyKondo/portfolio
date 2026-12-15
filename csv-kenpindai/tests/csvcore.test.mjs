// CSV検品台の処理 (assets/csvcore.js) のテスト。node --test csv-kenpindai/tests/ で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const C = require('../assets/csvcore.js')

const utf8 = (s) => new TextEncoder().encode(s)
const bytes = (...a) => new Uint8Array(a)
// 検品結果から「種類 → 件数」だけを取り出す
const counts = (an) => Object.fromEntries(an.issues.map((s) => [s.id, s.count]))

test('文字コードを BOM 優先で判定し、UTF-8 として読めないバイト列は Shift_JIS として読む', () => {
  assert.deepEqual(C.detectEncoding(bytes()), { enc: 'empty', bom: false })
  assert.deepEqual(C.detectEncoding(utf8('id,name')), { enc: 'ascii', bom: false })
  assert.deepEqual(C.detectEncoding(bytes(0xEF, 0xBB, 0xBF, 0x61)), { enc: 'utf-8', bom: true })
  assert.deepEqual(C.detectEncoding(utf8('あ')), { enc: 'utf-8', bom: false })
  assert.deepEqual(C.detectEncoding(bytes(0xFF, 0xFE, 0x61, 0x00)), { enc: 'utf-16le', bom: true })
  assert.deepEqual(C.detectEncoding(bytes(0xFE, 0xFF, 0x00, 0x61)), { enc: 'utf-16be', bom: true })
  // 「あ」の Shift_JIS (82 A0) は UTF-8 として正しくない
  assert.deepEqual(C.detectEncoding(bytes(0x82, 0xA0)), { enc: 'shift_jis', bom: false })
  // 読むときは BOM を本文に含めず、Shift_JIS のファイルも文字列に直せる
  const withBom = C.decodeBytes(bytes(0xEF, 0xBB, 0xBF, 0x61, 0x2C, 0x62))
  assert.equal(withBom.text, 'a,b')
  assert.equal(withBom.bom, true)
  const sjis = C.decodeBytes(bytes(0x82, 0xA0, 0x2C, 0x61))
  assert.equal(sjis.text, 'あ,a')
  assert.equal(sjis.enc, 'shift_jis')
  assert.equal(sjis.bad, 0)
})

test('区切り文字を、行ごとの列数がそろうものから選ぶ (カンマ・タブ・セミコロン)', () => {
  assert.equal(C.detectDelimiter('a,b,c\n1,2,3\n'), ',')
  assert.equal(C.detectDelimiter('a\tb\tc\n1\t2\t3\n'), '\t')
  assert.equal(C.detectDelimiter('a;b\n1;2\n'), ';')
})

test('引用符で囲んだカンマ・改行・"" を1つの値として読み、レコードの開始行と改行コードを数える', () => {
  const p = C.parse('a,"b,c","d""e"\r\n1,"x\ny",3\nz', ',')
  assert.deepEqual(p.rows, [['a', 'b,c', 'd"e'], ['1', 'x\ny', '3'], ['z']])
  // 2件目のレコードは引用符の中で改行しているので、3件目は4行目から始まる
  assert.deepEqual(p.rowLine, [1, 2, 4])
  assert.deepEqual(p.eol, { crlf: 1, lf: 1, cr: 0 })
  assert.equal(p.unclosed, null)
  // 行末のカンマは空の値として残す
  assert.deepEqual(C.parse('a,\n', ',').rows, [['a', '']])
  assert.deepEqual(C.parse('', ',').rows, [])
})

test('閉じていない引用符と値の途中の引用符を、場所つきで報告する', () => {
  const unclosed = C.parse('a,b\n1,"x\n2,3\n', ',')
  assert.deepEqual(unclosed.unclosed, { row: 1, col: 1, line: 2 })
  // 閉じていない引用符から後ろは、最後まで1つの値として読まれる
  assert.deepEqual(unclosed.rows[1], ['1', 'x\n2,3\n'])
  const stray = C.parse('a,b"c,"d"x\n', ',')
  assert.deepEqual(stray.rows, [['a', 'b"c', 'dx']])
  assert.deepEqual(stray.stray, [[0, 1], [0, 2]])
})

test('表計算ソフトで値が変わる形 (先頭0・15桁超・指数・日付・時刻・数式) を種類ごとに見分ける', () => {
  const cases = {
    '0123': 'zero',
    '00123456789012345678': 'zero+long',
    '1234567890123456': 'long',
    '123456789012345': null, // 15桁ちょうどは丸められない
    '123E5': 'expo',
    '1-2': 'datey',
    '3/4': 'datey',
    '1-2-3': 'datey',
    'MAR1': 'datey',
    '13/13': null, // 月にも日にもならない組
    '12:30': 'timey',
    '=1+1': 'formula',
    '@SUM(A1)': 'formula',
    '＝1': 'formula',
    '-abc': 'formula',
    '-3': null, // 負の数は数式ではない
    '-1.5': null,
    '-': null, // 「-」だけは空欄の印として使われる
    '2024-01-02': null, // 年月日の日付はそのまま日付として扱う
    'abc': null,
    '': null
  }
  for (const [v, want] of Object.entries(cases)) assert.equal(C.excelRisk(v), want, v)
})

test('CSV の書き出しでは、数式として読まれる値にだけ先頭に \' を付け、負の数には付けない', () => {
  const r = C.neutralizeRows([['=1', '-3', '-x', 'a'], ['＝b', '', '+81']])
  assert.deepEqual(r.rows, [["'=1", '-3', "'-x", 'a'], ["'＝b", '', "'+81"]])
  assert.equal(r.n, 4)
})

test('検品で、先頭0・15桁超・数式・重複行・空行・列数のずれ・前後の空白・半角カナ・日付の書き方の混在を数える', () => {
  const csv = 'id,name,zip,date\r\n' +
    '001,ﾀﾅｶ,1234567890123456,2024/01/02\r\n' +
    '002, 鈴木 ,=1+1,2024-1-3\r\n' +
    '001,ﾀﾅｶ,1234567890123456,2024/01/02\r\n' +
    ',,,\r\n' +
    '003,佐藤\r\n'
  const { dec, delim, an } = C.inspect(utf8(csv))
  assert.equal(dec.enc, 'utf-8')
  assert.equal(delim, ',')
  assert.deepEqual(an.names, ['id', 'name', 'zip', 'date'])
  assert.equal(an.dataRows, 4)
  assert.deepEqual(counts(an), {
    colcount: 1, formula: 1, zero: 4, long: 2, datemix: 1, space: 1, kana: 2, dup: 1, blank: 1
  })
  // 重複・空行・列数のずれは、ファイルの何行目かで示す
  const dup = an.issues.find((s) => s.id === 'dup')
  assert.equal(dup.sub, '4行目')
  // 日付の書き方は、列の中で少ないほう (ハイフン・0なし) を混在として数える
  assert.deepEqual(an.issues.find((s) => s.id === 'datemix').cells, [[2, 3]])
  // 書き出しで文字列として守る列：先頭0の id 列と、数式・15桁超の zip 列
  assert.deepEqual(an.textCols, [true, false, true, false])
  assert.deepEqual(an.dateCols, [3])
})

test('検品で、改行コードの混在と同じ列の全角・半角数字の混在を見つけ、空のファイルでは何も報告しない', () => {
  const eol = C.inspect(utf8('a\n1\r\n2\n3\r4')).an
  const e = eol.issues.find((s) => s.id === 'eol')
  assert.equal(e.count, 4)
  assert.equal(e.sub, 'CRLF 1行・LF 2行・CR 1行')
  assert.deepEqual(counts(C.inspect(utf8('a\n１\n2\n')).an), { digitmix: 1 })
  const empty = C.inspect(bytes()).an
  assert.deepEqual(empty.issues, [])
  assert.equal(empty.total, 0)
  // 見出しなしで読むと、列名は A列・B列… になる
  const noHead = C.inspect(utf8('a,b\n1,2\n'), { header: false }).an
  assert.deepEqual(noHead.names, ['A列', 'B列'])
  assert.equal(noHead.dataRows, 2)
})

test('数値のセルにしてよい列は、0で始まらず15桁以内の数字だけの列に限る', () => {
  const an = C.inspect(utf8('a,b,c\n1,0012,x\n2.5,3,y\n-4,5,z\n')).an
  assert.deepEqual(an.numCols, [true, false, false])
  assert.equal(C.isSafeNumber('0'), true)
  assert.equal(C.isSafeNumber('-12.25'), true)
  assert.equal(C.isSafeNumber('012'), false)
  assert.equal(C.isSafeNumber('1.50'), false) // 末尾の0が消えるので文字列のまま
  assert.equal(C.isSafeNumber('-0'), false)
  assert.equal(C.isSafeNumber('1234567890123456'), false)
})

test('年月日の形の値から書き方の種類を読み、うるう年を考えて存在する日付かを判定する', () => {
  assert.deepEqual(C.dateInfo('2024/02/29'), { key: '/MMDD', valid: true, y: 2024, m: 2, d: 29, time: '' })
  assert.equal(C.dateInfo('2023-02-29').valid, false)
  assert.equal(C.dateInfo('2100-02-29').valid, false)
  assert.equal(C.dateInfo('2000-02-29').valid, true)
  assert.deepEqual(C.dateInfo('2024年1月5日 9:30'), { key: '年MDT', valid: true, y: 2024, m: 1, d: 5, time: '9:30' })
  assert.equal(C.dateInfo('20240101'), null)
})

test('直して書き出すとき、空行と重複行を除き、前後の空白・半角カナ・日付の書き方をそろえ、足りない列を空欄で埋める', () => {
  const csv = 'id,name,date\n001,ｶﾞｯｺｳ,2024-1-3\n\n001,ｶﾞｯｺｳ,2024-1-3\n002, 鈴木 ,2024/12/31\n003\n'
  const { parsed, an } = C.inspect(utf8(csv))
  const t = C.transform(parsed, an, { dedupe: true, kana: true, date: 'slash' })
  assert.deepEqual(t.rows, [
    ['id', 'name', 'date'],
    ['001', 'ガッコウ', '2024/01/03'],
    ['002', '鈴木', '2024/12/31'],
    ['003', '', '']
  ])
  // src は元のファイルでの行の添字
  assert.deepEqual(t.src, [0, 1, 4, 5])
  // 既定の設定では半角カナも日付も変えない
  const plain = C.transform(parsed, an)
  assert.deepEqual(plain.rows[1], ['001', 'ｶﾞｯｺｳ', '2024-1-3'])
  assert.equal(plain.rows.length, 5)
})

test('CSV に書くとき、区切り・引用符・改行を含む値だけを引用符で囲み、" を "" にする', () => {
  assert.equal(C.toCSV([['a', 'b,c', 'd"e'], ['x\ny', '', 'z']]), 'a,"b,c","d""e"\r\n"x\ny",,z\r\n')
  assert.equal(C.toCSV([['a', 'b,c']], { delim: '\t', eol: '\n' }), 'a\tb,c\n')
  assert.equal(C.toCSV([['a']], { quoteAll: true }), '"a"\r\n')
  assert.equal(C.toCSV([]), '')
})

test('Shift_JIS で書き出すとき、表せない文字を近い文字か 〓 に置き換え、NEC 選定 IBM 拡張ではなく IBM 拡張のコードを使う', () => {
  assert.deepEqual([...C.encodeSJIS('あa').bytes], [0x82, 0xA0, 0x61])
  assert.deepEqual([...C.encodeSJIS('ｱ').bytes], [0xB1])
  // 纊 は ED40 (NEC 選定 IBM 拡張) と FA5C (IBM 拡張) の2か所にある。WHATWG と同じく FA5C を使う
  assert.deepEqual([...C.encodeSJIS('纊').bytes], [0xFA, 0x5C])
  const s = C.sjisSafe('𠮷野家〜😀')
  assert.equal(s.v, '吉野家～〓')
  assert.deepEqual(s.repl, [['𠮷', '吉'], ['〜', '～'], ['😀', '〓']])
  // 置き換えた場所の一覧には、元の行番号と列を入れる
  const r = C.sjisRows([['a', '😀']], [7])
  assert.deepEqual(r.rows, [['a', '〓']])
  assert.deepEqual(r.list, [{ row: 7, out: 0, col: 1, from: '😀', to: '〓' }])
  assert.deepEqual([...C.encodeUTF8('a', true)], [0xEF, 0xBB, 0xBF, 0x61])
})

test('.xlsx を無圧縮 ZIP で組み立て、先頭0の値は文字列のセル、数値にしてよい列は数値のセルで書く', () => {
  // CRC32 は ZIP の仕様どおりの値 (「123456789」の検査値)
  assert.equal(C.crc32(utf8('123456789')), 0xCBF43926)
  const x = C.buildXlsx([['id', 'n'], ['001', '5']], { header: true, numCols: [false, true] })
  assert.deepEqual(x.warn, [])
  const zip = C.concatBytes(x.parts)
  assert.deepEqual([...zip.subarray(0, 4)], [0x50, 0x4B, 0x03, 0x04]) // ローカルファイルヘッダー
  assert.deepEqual([...zip.subarray(zip.length - 22, zip.length - 18)], [0x50, 0x4B, 0x05, 0x06]) // 終端
  assert.equal(new DataView(zip.buffer).getUint16(zip.length - 22 + 10, true), 6) // 入っているファイルの数
  const xml = new TextDecoder().decode(zip)
  assert.ok(xml.includes('<c r="A2" t="inlineStr" s="1"><is><t xml:space="preserve">001</t></is></c>'))
  assert.ok(xml.includes('<c r="B2"><v>5</v></c>'))
  // 見出し行は数値の列でも文字列 (太字の書式 s="2") で書く
  assert.ok(xml.includes('<c r="A1" t="inlineStr" s="2">'))
  assert.equal(C.safeSheetName("'a/b:c*'"), 'a_b_c_')
  assert.equal(C.xmlEsc('<a&"b">\x01'), '&lt;a&amp;&quot;b&quot;&gt;')
})
