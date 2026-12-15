// ススハライ帖の段取りの組み立て (assets/plan.js) と場所のデータ (assets/areas.js) のテスト。
// node --test susuharai-cho/tests/ で実行する。
// 日付は端末の暦日で扱う作りなので、テストでも new Date(年, 月 - 1, 日, 12) で暦日を作り、時差に左右されないようにする
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const P = require('../assets/plan.js')
const A = require('../assets/areas.js')

const day = (y, m, d) => new Date(y, m - 1, d, 12)
// 場所のデータを段取りの入力の形にする
const toTasks = (areas) => areas.map((a) => ({ id: a.id, n: a.n, m: a.m, c: a.c, o: a.o }))
const defaultTasks = () => toTasks(A.AREAS.filter((a) => A.DEFAULT_SEL.includes(a.id)))

// 段取り表の中で、同じ日に入ってはいけない組み合わせがないことを確かめる
function assertNoConflictDay(result) {
  for (const d of result.days) {
    for (let i = 0; i < d.items.length; i++) {
      for (let j = i + 1; j < d.items.length; j++) {
        assert.equal(P.conflict(d.items[i].c, d.items[j].c), false, `${d.date} に ${d.items[i].id} と ${d.items[j].id}`)
      }
    }
  }
}

test('期間: 最終日は今年の大晦日 (空けるなら30日)、開始日は今日と12月1日の遅いほう', () => {
  assert.deepEqual(P.targetWindow(day(2026, 12, 15), false), {
    year: 2026, start: '2026-12-15', end: '2026-12-31', nye: '2026-12-31', nextYear: false, today: '2026-12-15'
  })
  const nov = P.targetWindow(day(2026, 11, 3), true)
  assert.equal(nov.start, '2026-12-01')
  assert.equal(nov.end, '2026-12-30')
  // 大晦日当日は、空けないならその日だけが期間
  const nye = P.targetWindow(day(2026, 12, 31), false)
  assert.equal(nye.start, '2026-12-31')
  assert.equal(nye.end, '2026-12-31')
})

test('期間: 今年の最終日を過ぎていれば翌年の年末を対象にする', () => {
  // 大晦日を空ける設定で12月31日なら、翌年の12月1日〜30日
  const w = P.targetWindow(day(2026, 12, 31), true)
  assert.equal(w.year, 2027)
  assert.equal(w.start, '2027-12-01')
  assert.equal(w.end, '2027-12-30')
  assert.equal(w.nextYear, true)
})

test('開始日: 保存された開始日は今日〜最終日の範囲だけ使い、範囲外や壊れた値なら既定の開始日', () => {
  const today = day(2026, 12, 15)
  const w = P.targetWindow(today, false)
  assert.equal(P.resolveStart('2026-12-20', today, w), '2026-12-20')
  assert.equal(P.resolveStart('2026-12-10', today, w), '2026-12-15')
  assert.equal(P.resolveStart('2027-01-02', today, w), '2026-12-15')
  assert.equal(P.resolveStart('garbage', today, w), '2026-12-15')
  assert.equal(P.resolveStart('2026-02-30', today, w), '2026-12-15')
  assert.equal(P.resolveStart(null, today, w), '2026-12-15')
})

test('持ち時間: 土日は休日の時間、平日は平日の時間。指定すれば12月29日以降も休日', () => {
  // 2026-12-25 は金曜日
  const days = P.buildDays('2026-12-25', '2026-12-31', { wd: 60, we: 120, yearEndOff: true })
  assert.deepEqual(days.map((d) => d.date), ['2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31'])
  assert.deepEqual(days.map((d) => d.dow), [5, 6, 0, 1, 2, 3, 4])
  assert.deepEqual(days.map((d) => d.cap), [60, 120, 120, 60, 120, 120, 120])
  const plain = P.buildDays('2026-12-25', '2026-12-31', { wd: 60, we: 120 })
  assert.deepEqual(plain.map((d) => d.off), [false, true, true, false, false, false, false])
  // 壊れた日付や逆の範囲では日がない
  assert.deepEqual(P.buildDays('bad', '2026-12-31', {}), [])
  assert.deepEqual(P.buildDays('2026-12-31', '2026-12-30', { wd: 1 }), [])
})

test('洗剤の系統: 塩素系と酸性タイプは同じ日にせず、わからないものは塩素系・酸性・わからない同士とも分ける', () => {
  assert.equal(P.conflict('cl', 'ac'), true)
  assert.equal(P.conflict('ac', 'cl'), true)
  assert.equal(P.conflict('unk', 'cl'), true)
  assert.equal(P.conflict('ac', 'unk'), true)
  assert.equal(P.conflict('unk', 'unk'), true)
  assert.equal(P.conflict('cl', 'cl'), false)
  assert.equal(P.conflict('unk', 'ne'), false)
  assert.equal(P.conflict('al', 'ac'), false)
})

test('段取り: 順番を崩さず持ち時間に詰め、塩素系の日に入らない酸性タイプは次の日へ移して知らせる', () => {
  const r = P.schedule(defaultTasks(), P.buildDays('2026-12-26', '2026-12-31', { wd: 60, we: 120, yearEndOff: true }))
  assert.deepEqual(r.days.map((d) => [d.date, d.items.map((x) => x.id)]), [
    ['2026-12-26', ['light', 'kanki', 'window', 'renji']],
    ['2026-12-27', ['sink', 'bathcl']],
    ['2026-12-28', ['toilet', 'genkan']],
    ['2026-12-29', []],
    ['2026-12-30', []],
    ['2026-12-31', []]
  ])
  assert.deepEqual(r.days.map((d) => d.used), [120, 65, 45, 0, 0, 0])
  assert.deepEqual(r.left, [])
  // トイレ (酸性) は、シンク (塩素系) のある27日を避けて28日へ
  assert.deepEqual(r.moved, [{
    id: 'toilet', n: 'トイレ', c: 'ac', from: '2026-12-27', to: '2026-12-28', withId: 'sink', withN: 'シンク・排水口', withC: 'cl'
  }])
  assertNoConflictDay(r)
})

test('段取り: 最終日までに入りきらない場所は入れずに知らせ、最終日より後の日は作らない', () => {
  const days = P.buildDays('2026-12-30', '2026-12-31', { wd: 60, we: 60 })
  const r = P.schedule(defaultTasks(), days)
  assert.deepEqual(r.days.map((d) => d.date), ['2026-12-30', '2026-12-31'])
  assert.deepEqual(r.left.map((x) => x.id), ['window', 'sink', 'bathcl', 'toilet', 'genkan'])
  for (const d of r.days) assert.ok(d.used <= d.cap, `${d.date} は持ち時間に収まる`)
  // 1日の持ち時間より長い場所は入らない
  const big = P.schedule([{ id: 'x', n: 'X', m: 200, c: 'ne', o: 1 }], days)
  assert.deepEqual(big.left.map((x) => x.id), ['x'])
})

test('段取り: どの持ち時間でも、塩素系と酸性タイプ (と系統不明) が同じ日に入らず、順番が前後しない', () => {
  // 全部の場所に、系統がわからない場所を2つ足す
  const tasks = toTasks(A.AREAS).concat([
    { id: 'u1', n: '不明1', m: 10, c: 'unk', o: 66 },
    { id: 'u2', n: '不明2', m: 10, c: 'unk', o: 67 }
  ])
  for (const [wd, we] of [[30, 60], [60, 120], [120, 240], [240, 480], [600, 600]]) {
    const r = P.schedule(tasks, P.buildDays('2026-12-01', '2026-12-31', { wd, we }))
    assertNoConflictDay(r)
    // 入った場所を順番どおりに並べたとき、日付が後戻りしない
    const placed = []
    r.days.forEach((d, i) => d.items.forEach((x) => placed.push({ o: x.o, i })))
    placed.sort((a, b) => a.o - b.o)
    for (let k = 1; k < placed.length; k++) assert.ok(placed[k].i >= placed[k - 1].i, `平日${wd}分・休日${we}分で順番が前後しない`)
    assert.equal(placed.length + r.left.length, tasks.length)
    for (const d of r.days) assert.ok(d.used <= d.cap)
  }
})

test('場所のデータ: id は重ならず、所要時間は正の分数、洗剤の系統は決まった一覧から選び、既定の選択は実在する', () => {
  const ids = A.AREAS.map((a) => a.id)
  assert.equal(new Set(ids).size, ids.length)
  for (const a of A.AREAS) {
    assert.ok(typeof a.n === 'string' && a.n.length > 0, `${a.id} の名前`)
    assert.ok(Number.isInteger(a.m) && a.m > 0, `${a.id} の所要時間`)
    assert.ok(Object.hasOwn(A.CHEM, a.c), `${a.id} の洗剤の系統 ${a.c}`)
    assert.ok(Number.isFinite(a.o), `${a.id} の順番`)
  }
  for (const id of A.DEFAULT_SEL) assert.ok(ids.includes(id), `既定の選択 ${id} がある`)
  // 既定のデータには、塩素系と酸性タイプの両方があり、分ける処理が働く
  assert.ok(A.AREAS.some((a) => a.c === 'cl') && A.AREAS.some((a) => a.c === 'ac'))
})

test('場所のデータ: 順番は「高い所 → 中ほど → 水まわり → 床・手前」で、玄関がいちばん最後', () => {
  const groups = ['高い所', '中ほど', '水まわり', '床・手前']
  const sorted = A.AREAS.slice().sort((a, b) => a.o - b.o)
  assert.equal(new Set(A.AREAS.map((a) => a.o)).size, A.AREAS.length)
  const rank = sorted.map((a) => groups.indexOf(a.g))
  assert.ok(rank.every((r) => r >= 0), 'すべて決まったグループに入る')
  for (let k = 1; k < rank.length; k++) assert.ok(rank[k] >= rank[k - 1], `${sorted[k].id} の順番`)
  assert.equal(sorted[sorted.length - 1].id, 'genkan')
})
