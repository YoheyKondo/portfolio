// パーミッション計算の処理 (assets/core.js) のテスト。node --test chmod-calc/tests/ で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const C = require('../assets/core.js')

test('8 進数・記号・chmod の記号の形を相互に変換する', () => {
  assert.equal(C.toSymbolic(0o755), 'rwxr-xr-x')
  assert.equal(C.toSymbolic(0o644), 'rw-r--r--')
  assert.equal(C.toOctal(0o755), '0755')
  assert.equal(C.toShortOctal(0o755), '755')
  assert.equal(C.toShortOctal(0o4755), '4755')
  assert.equal(C.toChmodSymbolic(0o755), 'u=rwx,g=rx,o=rx')
  assert.equal(C.toChmodSymbolic(0o750), 'u=rwx,g=rx,o=')
  assert.equal(C.toChmodSymbolic(0o4755), 'u=rwxs,g=rx,o=rx')
  assert.equal(C.toChmodSymbolic(0o1777), 'u=rwx,g=rwx,o=rwxt')
})

test('特別なビットは実行権の有無で小文字 s・t と大文字 S・T を使い分ける', () => {
  assert.equal(C.toSymbolic(0o4755), 'rwsr-xr-x')
  assert.equal(C.toSymbolic(0o4644), 'rwSr--r--')
  assert.equal(C.toSymbolic(0o2755), 'rwxr-sr-x')
  assert.equal(C.toSymbolic(0o2745), 'rwxr-Sr-x')
  assert.equal(C.toSymbolic(0o1777), 'rwxrwxrwt')
  assert.equal(C.toSymbolic(0o1776), 'rwxrwxrwT')
})

test('8 進数は 1〜4 桁で読み、足りない桁は先頭の 0 として扱う（chmod と同じ）', () => {
  assert.equal(C.parse('644').mode, 0o644)
  assert.equal(C.parse('0755').mode, 0o755)
  assert.equal(C.parse('4755').mode, 0o4755)
  assert.equal(C.parse('7').mode, 0o007)
  assert.equal(C.parse('0o640').mode, 0o640)
  const z = C.parse('00755')
  assert.equal(z.mode, 0o755)
  assert.equal(z.leadingZero, true)
  assert.ok(C.parse('17755').error)
})

test('ls -l の形を、種類の文字や ACL の印があっても読む', () => {
  assert.deepEqual([C.parse('-rwxr-xr-x').mode, C.parse('-rwxr-xr-x').type], [0o755, '-'])
  assert.deepEqual([C.parse('drwxr-sr-x').mode, C.parse('drwxr-sr-x').type], [0o2755, 'd'])
  assert.equal(C.parse('drwxrwxrwt').mode, 0o1777)
  assert.equal(C.parse('-rw-r--r--.').mode, 0o644)
  assert.equal(C.parse('-rw-r--r--@').mode, 0o644)
  assert.equal(C.parse('rwSr-----').mode, 0o4640)
  assert.equal(C.parse('-rw-r--r-- 1 user staff 120 Dec 16 10:00 a.txt').mode, 0o644)
})

test('chmod のコマンドをそのまま貼っても、オプションとファイル名を外して読む', () => {
  assert.equal(C.parse('chmod 755 file').mode, 0o755)
  assert.equal(C.parse('sudo chmod -R 2775 /srv/share').mode, 0o2775)
  assert.equal(C.parse('chmod u=rwx,g=rx,o= dir').mode, 0o750)
  assert.equal(C.parse('chmod -x script.sh', 0o755).mode, 0o644)
  assert.ok(C.parse('chmod').error)
})

test('記号の形は GNU chmod と同じ規則で当てはめる', () => {
  const ap = (s, base, o) => C.applySymbolic(s, base, o).mode
  assert.equal(ap('u=rwx,g=rx,o=rx', 0), 0o755)
  assert.equal(ap('a+x', 0o644), 0o755)
  assert.equal(ap('g-w', 0o775), 0o755)
  assert.equal(ap('g=u', 0o754), 0o774)
  assert.equal(ap('o=u', 0o754), 0o757)
  // s は u・g にだけ、t は o（か a・省略）にだけ効く
  assert.equal(ap('o+s', 0o644), 0o644)
  assert.equal(ap('u+t', 0o644), 0o644)
  assert.equal(ap('a+s', 0o644), 0o6644)
  assert.equal(ap('o+t', 0o644), 0o1644)
  // = は書いていない特別なビットも消す。ただしディレクトリの setuid・setgid は残す
  assert.equal(ap('u=rwx', 0o4755), 0o755)
  assert.equal(ap('o=rwx', 0o1777), 0o777)
  assert.equal(ap('g=rx', 0o2755, { isDir: true }), 0o2755)
  assert.equal(ap('a=rx', 0o6755, { isDir: true }), 0o6555)
  // X はディレクトリか、すでにだれかに実行権があるときだけ
  assert.equal(ap('a+X', 0o644), 0o644)
  assert.equal(ap('a+X', 0o744), 0o755)
  assert.equal(ap('a+X', 0o644, { isDir: true }), 0o755)
})

test('u・g・o・a を省くと、umask で立っているビットは変えない', () => {
  const ap = (s, base, umask) => C.applySymbolic(s, base, { umask }).mode
  assert.equal(ap('+w', 0o644, 0o022), 0o644)
  assert.equal(ap('-w', 0o666, 0o022), 0o466)
  assert.equal(ap('=rw', 0, 0o022), 0o644)
  assert.equal(ap('=r', 0o777, 0o022), 0o444)
  assert.equal(ap('+r', 0, 0o077), 0o400)
  assert.equal(ap('a+w', 0o644, 0o022), 0o666)
})

test('読めない入力はエラーにして、例外を投げない', () => {
  for (const s of ['8', '99999', 'rwxr-x', 'u=abc', 'q+x', 'rwxrwxrwxrwx', '755 644', 'drwxr-xr-q', 'x'.repeat(300)]) {
    assert.ok(C.parse(s).error, s)
  }
  assert.equal(C.parse('  ').empty, true)
})

test('umask から新しいファイルとディレクトリのモードを出す', () => {
  assert.deepEqual([C.umask('022').file, C.umask('022').dir], [0o644, 0o755])
  assert.deepEqual([C.umask('077').file, C.umask('077').dir], [0o600, 0o700])
  assert.deepEqual([C.umask('002').file, C.umask('002').dir], [0o664, 0o775])
  assert.equal(C.umask('0022').mask, 0o022)
  assert.equal(C.umask('1022').ignoredHigh, true)
  assert.ok(C.umask('08').error)
  assert.ok(C.umask('').error)
})

test('ファイルとディレクトリで説明を変え、危ないモードに注意を出す', () => {
  const f = C.explain(0o755, false)
  assert.match(f.lines[0].text, /読む、書き換える、実行する/)
  const d = C.explain(0o755, true)
  assert.match(d.lines[0].text, /一覧/)
  assert.match(d.lines[0].text, /cd/)
  assert.match(C.explain(0o2775, true).notes[0], /グループ/)
  assert.ok(C.explain(0o777, true).warn.some((w) => /sticky がない/.test(w)))
  assert.ok(C.explain(0o777, false).warn.some((w) => /777/.test(w)))
  assert.equal(C.explain(0o1777, true).warn.some((w) => /sticky がない/.test(w)), false)
  assert.match(C.explain(0o733, true).lines[1].text, /実行権（x）がない|中に入る/)
  assert.equal(C.explain(0o644, false).warn.length, 0)
})

test('よく使うモードの一覧に 777 の注意が付いている', () => {
  assert.deepEqual(C.PRESETS.map((p) => p.mode), [0o600, 0o644, 0o700, 0o755, 0o775, 0o777])
  assert.equal(C.PRESETS.find((p) => p.mode === 0o777).warn, true)
})
