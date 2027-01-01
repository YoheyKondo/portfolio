// ユルミ測りの判定 (assets/yurumi.js) のテスト。node --test yurumi-hakari/tests/ で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const Y = require('../assets/yurumi.js')

/* 区間を「lo-hi」の文字列の並びにする (hi がなければ lo-∞) */
function ranges(system, spec) {
  const p = Y.parse(system, spec)
  assert.equal(p.ok, true, `${system} ${spec}: ${p.error}`)
  return p.intervals.map((r) => `${r.lo.join('.')}-${r.hi ? r.hi.join('.') : '∞'}`).join(' ')
}
const level = (system, spec) => Y.classify(Y.parse(system, spec)).level
const row = (m, system) => m.rows.find((r) => r.system === system)

test('npm: README の ^ の例どおりに読む（0.x では左から最初の 0 でない桁を区切りにする）', () => {
  assert.equal(ranges('npm', '^1.2.3'), '1.2.3-2.0.0')
  assert.equal(ranges('npm', '^0.2.3'), '0.2.3-0.3.0')
  assert.equal(ranges('npm', '^0.0.3'), '0.0.3-0.0.4')
  assert.equal(ranges('npm', '^1.2.x'), '1.2.0-2.0.0')
  assert.equal(ranges('npm', '^0.0.x'), '0.0.0-0.1.0')
  assert.equal(ranges('npm', '^0.0'), '0.0.0-0.1.0')
  assert.equal(ranges('npm', '^1.x'), '1.0.0-2.0.0')
  assert.equal(ranges('npm', '^0.x'), '0.0.0-1.0.0')
})

test('npm: README の ~・x-range・ハイフンの例どおりに読む', () => {
  assert.equal(ranges('npm', '~1.2.3'), '1.2.3-1.3.0')
  assert.equal(ranges('npm', '~1.2'), '1.2.0-1.3.0')
  assert.equal(ranges('npm', '~1'), '1.0.0-2.0.0')
  assert.equal(ranges('npm', '~0.2'), '0.2.0-0.3.0')
  assert.equal(ranges('npm', '~0'), '0.0.0-1.0.0')
  assert.equal(ranges('npm', '*'), '0.0.0-∞')
  assert.equal(ranges('npm', ''), '0.0.0-∞')
  assert.equal(ranges('npm', '1.x'), '1.0.0-2.0.0')
  assert.equal(ranges('npm', '1.2'), '1.2.0-1.3.0')
  assert.equal(ranges('npm', '1'), '1.0.0-2.0.0')
  assert.equal(ranges('npm', '1.2.3 - 2.3.4'), '1.2.3-2.3.5')
  assert.equal(ranges('npm', '1.2 - 2.3.4'), '1.2.0-2.3.5')
  assert.equal(ranges('npm', '1.2.3 - 2.3'), '1.2.3-2.4.0')
  assert.equal(ranges('npm', '1.2.3 - 2'), '1.2.3-3.0.0')
})

test('npm: 省いた桁の比較は x としてまとめる（>1 は 2.0.0 以上、<=1.3 は 1.4.0 未満）', () => {
  assert.equal(ranges('npm', '>1'), '2.0.0-∞')
  assert.equal(ranges('npm', '>1.2'), '1.3.0-∞')
  assert.equal(ranges('npm', '<=1.3'), '0.0.0-1.4.0')
  assert.equal(ranges('npm', '<1.2'), '0.0.0-1.2.0')
  assert.equal(ranges('npm', '=1.2'), '1.2.0-1.3.0')
  assert.equal(ranges('npm', '1.2.3'), '1.2.3-1.2.4')
  assert.equal(ranges('npm', '>= 1.2.7 < 1.3.0'), '1.2.7-1.3.0')
  assert.equal(ranges('npm', '1.2.7 || >=1.2.9 <2.0.0'), '1.2.7-1.2.8 1.2.9-2.0.0')
})

test('npm: カンマ・~=・!= は書けないとして理由を返す', () => {
  for (const s of ['>=1.2, <2', '~=1.4', '!=1.5', '^1.2.3.4', 'abc']) {
    const p = Y.parse('npm', s)
    assert.equal(p.ok, false, s)
    assert.ok(p.error.length > 0)
  }
})

test('Composer: 公式の説明どおり ~1.2 は 2.0 未満、~1.2.3 は 1.3 未満、~1 は ~1.0 と同じ', () => {
  assert.equal(ranges('composer', '~1.2'), '1.2.0-2.0.0')
  assert.equal(ranges('composer', '~1.2.3'), '1.2.3-1.3.0')
  assert.equal(ranges('composer', '~1'), '1.0.0-2.0.0')
  assert.equal(ranges('composer', '~0.2'), '0.2.0-1.0.0')
})

test('Composer: ^・ワイルドカード・ハイフンの範囲を VersionParser の規則どおりに読む', () => {
  assert.equal(ranges('composer', '^1.2.3'), '1.2.3-2.0.0')
  assert.equal(ranges('composer', '^0.3'), '0.3.0-0.4.0')
  assert.equal(ranges('composer', '^0.0.3'), '0.0.3-0.0.4')
  assert.equal(ranges('composer', '^0'), '0.0.0-1.0.0')
  assert.equal(ranges('composer', '^0.0'), '0.0.0-0.1.0')
  assert.equal(ranges('composer', '1.0.*'), '1.0.0-1.1.0')
  assert.equal(ranges('composer', '1.*'), '1.0.0-2.0.0')
  assert.equal(ranges('composer', '*'), '0.0.0-∞')
  assert.equal(ranges('composer', '1.0 - 2.0'), '1.0.0-2.1.0')
  assert.equal(ranges('composer', '1.0.0 - 2.1.0'), '1.0.0-2.1.1')
  assert.equal(ranges('composer', '1 - 2'), '1.0.0-3.0.0')
})

test('Composer: 省いた桁は 0 で埋める（1.2 は 1.2.0 だけ、>1.2 は 1.2.0 より大きい）', () => {
  assert.equal(ranges('composer', '1.2'), '1.2.0-1.2.1')
  assert.equal(ranges('composer', '>1.2'), '1.2.1-∞')
  assert.equal(ranges('composer', '<=1.3'), '0.0.0-1.3.1')
  assert.equal(ranges('composer', '>=1.0 <1.1 || >=1.2'), '1.0.0-1.1.0 1.2.0-∞')
  assert.equal(ranges('composer', '>=1.0,<2.0'), '1.0.0-2.0.0')
  assert.equal(ranges('composer', '>=1.0 <1.1 | >=1.2'), '1.0.0-1.1.0 1.2.0-∞')
  assert.equal(ranges('composer', '!=1.5'), '0.0.0-1.5.0 1.5.1-∞')
})

test('Composer: 安定度の指定・別名・ブランチを扱う', () => {
  assert.equal(ranges('composer', '^1.2@beta'), '1.2.0-2.0.0')
  assert.equal(ranges('composer', '1.0.0 as 1.0.x-dev'), '1.0.0-1.0.1')
  const br = Y.parse('composer', 'dev-main')
  assert.equal(br.meta.branch, true)
  assert.equal(Y.classify(br).level, 'danger')
  assert.equal(Y.parse('composer', '~>1.2').ok, false)
  assert.equal(Y.parse('composer', '1.2.3.4').ok, false)
})

test('pip: ~= は「>= V.N, == V.*」と同じ（~=2.2 は 3 未満、~=1.4.5 は 1.5 未満）', () => {
  assert.equal(ranges('pip', '~=2.2'), '2.2.0-3.0.0')
  assert.equal(ranges('pip', '~=1.4.5'), '1.4.5-1.5.0')
  assert.equal(ranges('pip', '~=2.2.0'), '2.2.0-2.3.0')
  assert.equal(ranges('pip', '~=2.2.post3'), '2.2.0-3.0.0')
  assert.equal(Y.parse('pip', '~=1').ok, false)
})

test('pip: == の前方一致・!=・比較を PEP 440 どおりに読む', () => {
  assert.equal(ranges('pip', '==1.1.*'), '1.1.0-1.2.0')
  assert.equal(ranges('pip', '==1.1'), '1.1.0-1.1.1')
  assert.equal(ranges('pip', '>1.7'), '1.7.1-∞')
  assert.equal(ranges('pip', '<=1.3'), '0.0.0-1.3.1')
  assert.equal(ranges('pip', '>= 1.0, != 1.3.4.*, < 2.0'), '1.0.0-1.3.4 1.3.5-2.0.0')
  assert.equal(Y.parse('pip', '~= 0.9, >= 1.0').intervals.length, 0)
  assert.equal(ranges('pip', ''), '0.0.0-∞')
})

test('pip: ^ や ~ や演算子のない版は書けないとして、近い書き方を理由に添える', () => {
  assert.match(Y.parse('pip', '^1.2').error, /~=/)
  assert.match(Y.parse('pip', '~1.2').error, /~=/)
  assert.match(Y.parse('pip', '1.2.3').error, /==1\.2\.3/)
  assert.equal(Y.parse('pip', '>=1.2 <2').ok, false)
  assert.equal(Y.parse('pip', '1!2.0').ok, false)
  assert.equal(Y.parse('pip', '>=1.2.3.4').ok, false)
  assert.equal(Y.parse('pip', '>=1.2.0.0').ok, true)
})

test('Cargo: 公式の表どおり、演算子なしは ^ と同じで、~1.2 は 1.3 未満', () => {
  assert.equal(ranges('cargo', '1.2.3'), '1.2.3-2.0.0')
  assert.equal(ranges('cargo', '1.2'), '1.2.0-2.0.0')
  assert.equal(ranges('cargo', '1'), '1.0.0-2.0.0')
  assert.equal(ranges('cargo', '0.2.3'), '0.2.3-0.3.0')
  assert.equal(ranges('cargo', '0.2'), '0.2.0-0.3.0')
  assert.equal(ranges('cargo', '0.0.3'), '0.0.3-0.0.4')
  assert.equal(ranges('cargo', '0.0'), '0.0.0-0.1.0')
  assert.equal(ranges('cargo', '0'), '0.0.0-1.0.0')
  assert.equal(ranges('cargo', '^1.2.3'), '1.2.3-2.0.0')
  assert.equal(ranges('cargo', '~1.2.3'), '1.2.3-1.3.0')
  assert.equal(ranges('cargo', '~1.2'), '1.2.0-1.3.0')
  assert.equal(ranges('cargo', '~1'), '1.0.0-2.0.0')
  assert.equal(ranges('cargo', '*'), '0.0.0-∞')
  assert.equal(ranges('cargo', '1.*'), '1.0.0-2.0.0')
  assert.equal(ranges('cargo', '1.2.*'), '1.2.0-1.3.0')
})

test('Cargo: 比較は semver crate の説明どおり（>1.2 は 1.3.0 以上、=1.2 は 1.2.x）', () => {
  assert.equal(ranges('cargo', '>= 1.2.0'), '1.2.0-∞')
  assert.equal(ranges('cargo', '> 1'), '2.0.0-∞')
  assert.equal(ranges('cargo', '>1.2'), '1.3.0-∞')
  assert.equal(ranges('cargo', '< 2'), '0.0.0-2.0.0')
  assert.equal(ranges('cargo', '<=1.3'), '0.0.0-1.4.0')
  assert.equal(ranges('cargo', '= 1.2.3'), '1.2.3-1.2.4')
  assert.equal(ranges('cargo', '=1.2'), '1.2.0-1.3.0')
  assert.equal(ranges('cargo', '>= 1.2, < 1.5'), '1.2.0-1.5.0')
  assert.equal(Y.parse('cargo', '<1.2, ^1.2.2').intervals.length, 0)
  assert.equal(Y.parse('cargo', '>=1.2 <1.5').ok, false)
  assert.equal(Y.parse('cargo', '1.x || 2.x').ok, false)
  assert.equal(Y.parse('cargo', '>=1.*').ok, false)
  assert.equal(Y.parse('cargo', '').ok, false)
})

test('幅の4段階: 固定・狭い・広い・危険に分け、0.0.x の ^ は実質固定とする', () => {
  assert.equal(level('npm', '1.2.3'), 'fixed')
  assert.equal(level('npm', '^0.0.3'), 'fixed')
  assert.equal(level('npm', '~1.2.3'), 'narrow')
  assert.equal(level('npm', '^0.2.3'), 'narrow')
  assert.equal(level('npm', '^1.2.3'), 'wide')
  assert.equal(level('npm', '>=1.2.3'), 'danger')
  assert.equal(level('npm', '*'), 'danger')
  assert.equal(level('npm', '1.x || 2.x'), 'danger')
  assert.equal(level('npm', '<2.0.0'), 'danger')
  assert.equal(level('npm', '^0'), 'danger')
  assert.equal(level('composer', '~0.2'), 'danger')
  assert.equal(level('npm', '>=2 <1'), 'empty')
  assert.equal(level('pip', '^1'), 'error')
  assert.equal(level('npm', '1.2.3-beta.1'), 'fixed')
})

test('1つの指定を4方式で測り、~1.2 の食い違い（Composer だけ 2.0 未満）を説明する', () => {
  const m = Y.measure('~1.2')
  assert.equal(m.agree, false)
  assert.equal(row(m, 'npm').level, 'narrow')
  assert.equal(row(m, 'cargo').level, 'narrow')
  assert.equal(row(m, 'composer').level, 'wide')
  assert.equal(row(m, 'pip').level, 'error')
  assert.equal(row(m, 'pip').alternative.text, '~=1.2.0')
  assert.ok(m.hints.some((h) => h.key === 'tilde2' && /~1\.2\.0/.test(h.text)))
})

test('演算子のない 1.2.3 は npm・Composer で固定、Cargo で ^1.2.3 と説明する', () => {
  const m = Y.measure('1.2.3')
  assert.equal(row(m, 'npm').level, 'fixed')
  assert.equal(row(m, 'composer').level, 'fixed')
  assert.equal(row(m, 'cargo').level, 'wide')
  assert.ok(m.hints.some((h) => h.key === 'bare3'))
})

test('>1.2 は npm・Cargo と Composer・pip で下限が違うことを説明する', () => {
  const m = Y.measure('>1.2')
  assert.equal(m.agree, false)
  assert.equal(row(m, 'npm').text, '1.3.0 以上（上限なし）')
  assert.equal(row(m, 'pip').text, '1.2.1 以上（上限なし）')
  assert.ok(m.hints.some((h) => h.key === 'partial-cmp'))
})

test('^0.2.3 は書ける3方式で一致し、食い違いなしとする', () => {
  const m = Y.measure('^0.2.3')
  assert.equal(m.agree, true)
  assert.equal(row(m, 'pip').alternative.text, '~=0.2.3')
})

test('区間を各方式の書き方に直す', () => {
  const I = (lo, hi) => [{ lo, hi }]
  assert.equal(Y.syntaxFor(I([1, 2, 0], [2, 0, 0]), 'npm'), '^1.2.0')
  assert.equal(Y.syntaxFor(I([1, 2, 0], [2, 0, 0]), 'pip'), '~=1.2')
  assert.equal(Y.syntaxFor(I([1, 2, 3], [2, 0, 0]), 'pip'), '>=1.2.3,<2.0.0')
  assert.equal(Y.syntaxFor(I([1, 2, 3], [1, 3, 0]), 'composer'), '~1.2.3')
  assert.equal(Y.syntaxFor(I([1, 2, 3], [1, 3, 0]), 'pip'), '~=1.2.3')
  assert.equal(Y.syntaxFor(I([1, 2, 3], [1, 2, 4]), 'cargo'), '=1.2.3')
  assert.equal(Y.syntaxFor(I([1, 2, 3], [1, 2, 4]), 'pip'), '==1.2.3')
  assert.equal(Y.syntaxFor(I([1, 0, 0], null), 'cargo'), '>=1.0.0')
  assert.equal(Y.syntaxFor(I([1, 0, 0], [3, 0, 0]), 'cargo'), '>=1.0.0, <3.0.0')
  assert.equal(Y.syntaxFor([{ lo: [1, 0, 0], hi: [1, 1, 0] }, { lo: [2, 0, 0], hi: null }], 'pip'), null)
  // 直した書き方を読み直すと同じ区間になる
  for (const sys of Y.SYSTEMS) {
    const iv = [{ lo: [1, 4, 2], hi: [1, 5, 0] }]
    assert.ok(Y.sameIntervals(Y.parse(sys, Y.syntaxFor(iv, sys)).intervals, iv), sys)
  }
})

test('版の一覧と照合し、方式ごとに選ばれる版を出す（~1.2 は npm で 1.2.5、Composer で 1.9.9）', () => {
  const r = Y.checkVersions('~1.2', Y.SAMPLE_VERSIONS)
  assert.equal(r.picked.npm.version, '1.2.5')
  assert.equal(r.picked.cargo.version, '1.2.5')
  assert.equal(r.picked.composer.version, '1.9.9')
  assert.equal(r.picked.pip, null)
  assert.equal(r.rows[0].version, '2.1.0')
  const v199 = r.rows.find((x) => x.version === '1.9.9')
  assert.equal(v199.differs, true)
  assert.equal(v199.cells.pip, 'n/a')
})

test('プレリリースは、同じ3桁のプレリリースを書いたときだけ入れる（npm・Cargo）', () => {
  const r = Y.checkVersions('>=1.3.0-beta.1 <2', '1.3.0-beta.1 1.3.0-beta.2 1.4.0-beta.1 2.0.0-rc.1 1.3.0')
  const cell = (v) => r.rows.find((x) => x.version === v).cells.npm
  assert.equal(cell('1.3.0-beta.2'), 'yes')
  assert.equal(cell('1.4.0-beta.1'), 'no')
  assert.equal(cell('2.0.0-rc.1'), 'no')
  assert.equal(cell('1.3.0'), 'yes')
})

test('Composer: 安定度の指定があればその安定度以上のプレリリースを入れ、<2 は 2.0.0 の RC を入れない', () => {
  const r = Y.checkVersions('^1.2@beta', '1.3.0-beta1 1.3.0-alpha1 2.0.0-RC1 1.3.0')
  const cell = (v) => r.rows.find((x) => x.version === v).cells.composer
  assert.equal(cell('1.3.0-beta1'), 'yes')
  assert.equal(cell('1.3.0-alpha1'), 'no')
  assert.equal(cell('2.0.0-RC1'), 'no')
  const plain = Y.checkVersions('^1.2', '1.3.0-beta1 1.3.0')
  assert.equal(plain.rows.find((x) => x.version === '1.3.0-beta1').cells.composer, 'no')
})

test('pip: 当てはまるリリース版がなければプレリリースを選ぶ。>1.7 は 1.7 の post を入れない', () => {
  const r = Y.checkVersions('>1.9', '1.9 2.0a1 2.0b2')
  assert.deepEqual(r.picked.pip, { version: '2.0b2', preFallback: true })
  const post = Y.checkVersions('>1.7', '1.7.0.post1 1.7.1')
  assert.equal(post.rows.find((x) => x.version === '1.7.0.post1').cells.pip, 'no')
  assert.equal(post.rows.find((x) => x.version === '1.7.1').cells.pip, 'yes')
})

test('版の一覧は JSON の配列・npm view の time 形式・空白区切りのどれでも読む', () => {
  assert.deepEqual(Y.extractVersions('["1.0.0","1.1.0"]'), ['1.0.0', '1.1.0'])
  assert.deepEqual(Y.extractVersions('{"created":"2020","1.0.0":"2020","1.1.0":"2021"}'), ['1.0.0', '1.1.0'])
  assert.deepEqual(Y.extractVersions('1.0.0, 1.1.0\n1.2.0 1.0.0'), ['1.0.0', '1.1.0', '1.2.0'])
  assert.deepEqual(Y.extractVersions('Available versions: 2.32.3, 2.32.2'), ['2.32.3', '2.32.2'])
})

test('package.json: 配布タグ・Git のブランチ・workspace を見分け、危険な行を先に並べる', () => {
  const r = Y.scanManifest(Y.SAMPLES.npm)
  assert.equal(r.ok, true)
  assert.equal(r.system, 'npm')
  const by = Object.fromEntries(r.rows.map((x) => [x.name, x]))
  assert.equal(by.lodash.level, 'danger')
  assert.equal(by.react.level, 'danger')
  assert.equal(by['my-fork'].level, 'danger')
  assert.equal(by['shared-config'].level, 'skip')
  assert.equal(by['left-pad'].level, 'fixed')
  assert.equal(by.dayjs.level, 'narrow')
  assert.equal(by.express.level, 'wide')
  assert.equal(by.axios.suggestions[0].text, '^1.6.0')
  assert.equal(by.express.suggestions[0].text, '~4.19.2')
  assert.equal(r.rows[0].level, 'danger')
  assert.equal(Y.scanManifest('{"dependencies":{"a":"github:x/y#0123abc"}}').rows[0].level, 'fixed')
  assert.equal(Y.scanManifest('{"dependencies":{"a":"npm:b@^1.2.0"}}').rows[0].level, 'wide')
  assert.equal(Y.scanManifest('{"dependencies":{"a":"v1.2.3"}}').rows[0].level, 'fixed')
  assert.equal(Y.scanManifest('{"dependencies":{"a":"next"}}').rows[0].level, 'danger')
})

test('composer.json: php や ext- は対象外にし、~7.8 には3桁で書く案を出す', () => {
  const r = Y.scanManifest(Y.SAMPLES.composer)
  assert.equal(r.system, 'composer')
  const by = Object.fromEntries(r.rows.map((x) => [x.name, x]))
  assert.equal(by.php.level, 'skip')
  assert.equal(by['ext-mbstring'].level, 'skip')
  assert.equal(by['example/legacy'].level, 'danger')
  assert.equal(by['example/legacy'].range, '')
  assert.equal(by['guzzlehttp/guzzle'].level, 'wide')
  const sugg = by['guzzlehttp/guzzle'].suggestions
  assert.equal(sugg.length, 1)
  assert.equal(sugg[0].text, '~7.8.0')
})

test('requirements.txt: 指定なし・URL・オプション行・環境の条件を読み分ける', () => {
  const r = Y.scanManifest(Y.SAMPLES.requirements + '\n-r base.txt\ncolorama>=0.4 ; sys_platform == "win32"')
  assert.equal(r.system, 'pip')
  const by = Object.fromEntries(r.rows.map((x) => [x.name, x]))
  assert.equal(by.numpy.level, 'danger')
  assert.equal(by.numpy.spec, '（指定なし）')
  assert.equal(by.mylib.level, 'danger')
  assert.equal(by['-r'].level, 'skip')
  assert.equal(by.urllib3.level, 'fixed')
  assert.equal(by.Django.level, 'wide')
  assert.equal(by.rich.level, 'narrow')
  assert.match(by.colorama.reason, /sys_platform/)
})

test('pyproject.toml: [project] の dependencies と optional-dependencies を読み、Poetry の表は読まないと知らせる', () => {
  const t = '[project]\nname = "x"\ndependencies = [\n  "httpx>=0.27",\n  "attrs==23.2.0",\n]\n\n[project.optional-dependencies]\ntest = ["pytest~=8.1"]\n\n[tool.poetry.dependencies]\nfoo = "^1.0"\n'
  const r = Y.scanManifest(t)
  assert.equal(r.format, 'pyproject')
  assert.deepEqual(r.rows.map((x) => x.name).sort(), ['attrs', 'httpx', 'pytest'])
  assert.match(r.note, /Poetry/)
})

test('Cargo.toml: 文字列・表・dotted key・[dependencies.名前]・git・path・workspace を読む', () => {
  const t = [
    '[dependencies]',
    'serde = "1.0"',
    'tokio = { version = "1.37", features = ["full"] }',
    'foo = { git = "https://example.com/foo.git", rev = "abc123" }',
    'bar = { path = "../bar" }',
    'baz.workspace = true',
    '',
    '[dependencies.qux]',
    'version = "~0.3.1"',
    'optional = true',
    '',
    "[target.'cfg(windows)'.dependencies]",
    'winapi = "0.3"',
  ].join('\n')
  const r = Y.scanManifest(t)
  assert.equal(r.system, 'cargo')
  const by = Object.fromEntries(r.rows.map((x) => [x.name, x]))
  assert.equal(by.serde.level, 'wide')
  assert.equal(by.tokio.level, 'wide')
  assert.equal(by.tokio.spec, '1.37')
  assert.equal(by.foo.level, 'fixed')
  assert.equal(by.bar.level, 'skip')
  assert.equal(by.baz.level, 'skip')
  assert.equal(by.qux.level, 'narrow')
  assert.equal(by.winapi.level, 'narrow')
})

test('読めない入力には理由を返す', () => {
  assert.equal(Y.scanManifest('').ok, false)
  assert.match(Y.scanManifest('{"dependencies": }').error, /JSON/)
  assert.equal(Y.scanManifest('{"dependencies":{}}').ok, false)
})

test('待機期間の設定例: pnpm は分、npm は日、Renovate は "3 days" の形で書く', () => {
  const c = Y.releaseAgeConfigs(3)
  assert.match(c.pnpm, /^minimumReleaseAge: 4320$/m)
  assert.equal(c.npm, 'min-release-age=3')
  assert.deepEqual(JSON.parse(c.renovate), { minimumReleaseAge: '3 days', internalChecksFilter: 'strict' })
  assert.equal(JSON.parse(Y.releaseAgeConfigs(1).renovate).minimumReleaseAge, '1 day')
  assert.equal(Y.releaseAgeConfigs(0).days, 1)
  assert.equal(Y.releaseAgeConfigs(500).days, 90)
  assert.equal(Y.releaseAgeConfigs('abc').days, 1)
})
