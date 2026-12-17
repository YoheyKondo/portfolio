// こいよみの仕組み (assets/core.js) と物語のデータ (assets/story.js) のテスト。npm test (node --test) で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const C = require('../assets/core.js')
const S = require('../assets/story.js')

// ---- 遊び方を決めて 30 日を通す ----
const ACT_FOR = { chi: 'study', tai: 'run', kan: 'sketch' }
const best = (run, ev) => {
  let bi = -1
  ev.choices.forEach((c, i) => { if (C.canChoose(run, c) && (bi < 0 || c.aff > ev.choices[bi].aff)) bi = i })
  return bi
}
const worst = (run, ev) => {
  let bi = -1
  ev.choices.forEach((c, i) => { if (C.canChoose(run, c) && (bi < 0 || c.aff < ev.choices[bi].aff)) bi = i })
  return bi
}

function play(p) {
  let r = C.newRun()
  for (let guard = 0; r.phase !== 'ending'; guard++) {
    assert.ok(guard < 200, '30 日で終わらない')
    assert.ok(C.validRun(r), `途中の状態が保存値として読めない: ${JSON.stringify(r)}`)
    if (r.phase === 'morning') r = r.sick ? C.sickRest(r) : C.doActivity(r, p.morning(r)).run
    else if (r.phase === 'evening') {
      const c = p.evening(r)
      if (!c) r = C.skipNight(r)
      else r = C.answerChat(r, c, (p.choose || best)(r, C.pickChat(r, c, S).ev), S).run
    } else if (r.phase === 'outing') {
      const o = r.sick ? null : p.outing(r)
      r = o ? C.goOut(r, o[0], o[1], S).run : C.stayHome(r)
    } else r = C.invite(r, p.invite(r))
  }
  return r
}

// 一人に絞って、その人の好きな能力を伸ばす遊び方
function focus(ch, extra = {}) {
  const fav = S.CHARACTERS[ch].fav
  return {
    morning(r) {
      if (r.fatigue >= 60) return 'rest'
      if (r.money < 1500) return 'work'
      if (r.stats[fav] < 55) return ACT_FOR[fav]
      for (const s of C.STATS) if (r.stats[s] < 45) return ACT_FOR[s]
      return 'rest'
    },
    evening: () => ch,
    outing(r) {
      const ps = Object.keys(S.PLACES).filter((p) => S.PLACES[p].cost <= r.money)
        .sort((a, b) => S.PLACES[b].like[ch] - S.PLACES[a].like[ch])
      return ps.length ? [ch, ps[0]] : null
    },
    invite: () => ch,
    ...extra,
  }
}

test('一人に絞って好きな能力を伸ばせば、その人の恋のエンディングになる', () => {
  for (const ch of C.CHARS) assert.equal(C.endingFor(play(focus(ch)), S), 'love-' + ch, ch)
})

test('毎晩の返事で冷たい答えばかり選ぶと、恋のエンディングには届かない', () => {
  for (const ch of C.CHARS) assert.equal(C.endingFor(play(focus(ch, { choose: worst })), S), 'friend', ch)
})

test('相手の好きな能力を伸ばさないと、親しくても友だちのまま', () => {
  const r = play(focus('hinata', { morning: (run) => (run.fatigue >= 60 ? 'rest' : 'work') }))
  assert.ok(r.aff.hinata >= C.LOVE_AFF)
  assert.equal(C.endingFor(r, S), 'friend')
})

test('三人に順番に送ると、だれとも恋のエンディングにならない', () => {
  let k = 0
  const r = play({
    morning: (run) => (run.fatigue >= 60 ? 'rest' : run.money < 2000 ? 'work' : ['study', 'run', 'sketch'][run.day % 3]),
    evening: () => C.CHARS[k++ % 3],
    outing: (run) => (run.money >= 2000 ? [C.CHARS[run.day % 3], 'aqua'] : null),
    invite: (run) => C.CHARS.reduce((a, b) => (run.aff[a] >= run.aff[b] ? a : b)),
  })
  for (const ch of C.CHARS) assert.ok(r.aff[ch] < C.LOVE_AFF, `${ch}: ${r.aff[ch]}`)
  assert.equal(C.endingFor(r, S), 'friend')
})

test('だれにも連絡しないと、誘っても断られて、ひとりのエンディングになる', () => {
  const r = play({ morning: () => 'study', evening: () => null, outing: () => null, invite: () => 'shizuku' })
  assert.equal(r.accepted, false)
  assert.equal(C.endingFor(r, S), 'solo')
  const alone = play({ morning: () => 'rest', evening: () => null, outing: () => null, invite: () => null })
  assert.equal(C.endingFor(alone, S), 'solo')
})

// ---- 日付と場面 ----
test('4 月 1 日は木曜で、日曜はお出かけ、29 日の夜は誘い、30 日は灯台まつり', () => {
  assert.equal(C.dateLabel(1).weekday, '木')
  assert.deepEqual([...Array(30)].map((_, i) => i + 1).filter(C.isSunday), [4, 11, 18, 25])
  assert.equal(C.startPhase(4), 'outing')
  assert.equal(C.startPhase(5), 'morning')
  assert.equal(C.startPhase(30), 'ending')
  let r = { ...C.newRun(), day: 29 }
  r = C.doActivity(r, 'study').run
  assert.equal(r.phase, 'invite')
})

// ---- 朝の過ごし方 ----
test('朝の過ごし方で能力・お金・疲れが変わり、夜になる', () => {
  const r0 = C.newRun()
  const s = C.doActivity(r0, 'study')
  assert.equal(s.run.stats.chi, 16)
  assert.equal(s.run.fatigue, 12)
  assert.equal(s.run.phase, 'evening')
  assert.equal(r0.stats.chi, 10, '元の状態を書き換えない')
  const w = C.doActivity(r0, 'work')
  assert.equal(w.run.money, r0.money + 3000)
  assert.equal(w.earned, 3000)
  const rest = C.doActivity({ ...r0, fatigue: 25 }, 'rest')
  assert.equal(rest.run.fatigue, 0, '疲れは 0 より下がらない')
})

test('疲れが 70 以上だと伸びが半分になり、100 に達すると次の朝は寝込む', () => {
  const tired = C.doActivity({ ...C.newRun(), fatigue: 70 }, 'run')
  assert.equal(tired.tired, true)
  assert.equal(tired.gains.tai, 3)
  const sick = C.doActivity({ ...C.newRun(), fatigue: 90 }, 'work')
  assert.equal(sick.fellSick, true)
  assert.equal(sick.run.fatigue, 100)
  let r = C.skipNight(sick.run)
  assert.equal(r.sick, true)
  assert.throws(() => C.doActivity(r, 'study'), '寝込んだ朝は過ごし方を選べない')
  r = C.sickRest(r)
  assert.equal(r.sick, false)
  assert.equal(r.fatigue, 60)
})

test('能力は 100 を超えない', () => {
  const r = { ...C.newRun(), stats: { chi: 98, tai: 10, kan: 10 } }
  assert.equal(C.doActivity(r, 'study').run.stats.chi, 100)
})

// ---- 夜のメッセージ ----
test('同じ人に送ると話が順に進み、親しさが足りない夜は短い会話になる', () => {
  let r = { ...C.newRun(), phase: 'evening' }
  assert.equal(C.pickChat(r, 'koharu', S).kind, 'event')
  r = C.answerChat(r, 'koharu', 0, S).run
  assert.equal(r.chat.koharu, 1)
  assert.equal(r.aff.koharu, S.EVENTS.koharu[0].choices[0].aff)
  assert.equal(r.day, 2)
  // 3 つ目の出来事は親しさ 12 から
  r = { ...r, phase: 'evening', chat: { ...r.chat, koharu: 2 }, aff: { ...r.aff, koharu: 5 } }
  const p = C.pickChat(r, 'koharu', S)
  assert.equal(p.kind, 'filler')
  const after = C.answerChat(r, 'koharu', 0, S).run
  assert.equal(after.chat.koharu, 2, '短い会話では話は進まない')
  assert.equal(after.filler.koharu, 1)
})

test('能力が足りない返事は選べない', () => {
  const r = { ...C.newRun(), phase: 'evening', chat: { hinata: 1, shizuku: 0, koharu: 0 } }
  const ev = C.pickChat(r, 'hinata', S).ev
  const locked = ev.choices.findIndex((c) => c.need)
  assert.ok(locked >= 0)
  assert.equal(C.canChoose(r, ev.choices[locked]), false)
  assert.throws(() => C.answerChat(r, 'hinata', locked, S))
})

test('仲良くなった人は、連絡しない夜ごとに親しさが 1 下がる（まだ遠い人は下がらない）', () => {
  const r = { ...C.newRun(), phase: 'evening', aff: { hinata: 40, shizuku: 29, koharu: 50 } }
  const next = C.skipNight(r)
  assert.deepEqual(next.aff, { hinata: 39, shizuku: 29, koharu: 49 })
  const sent = C.answerChat(r, 'koharu', 0, S).run
  assert.equal(sent.aff.hinata, 39)
  assert.ok(sent.aff.koharu > 50)
})

// ---- 日曜 ----
test('日曜のお出かけは、相手の好きな場所ほど親しくなり、お金と疲れを使う', () => {
  const r = { ...C.newRun(), day: 4, phase: 'outing' }
  const love = C.goOut(r, 'shizuku', 'planet', S)
  assert.equal(love.grade, 3)
  assert.equal(love.run.aff.shizuku, C.OUTING_AFF[3])
  assert.equal(love.run.money, r.money - S.PLACES.planet.cost)
  assert.equal(love.run.stats.chi, 13)
  assert.equal(love.run.day, 5)
  assert.equal(love.run.phase, 'morning')
  assert.equal(C.goOut(r, 'hinata', 'planet', S).grade, 1)
  assert.throws(() => C.goOut({ ...r, money: 100 }, 'hinata', 'aqua', S), 'お金が足りないと行けない')
  assert.equal(C.stayHome({ ...r, fatigue: 50, sick: true }).sick, false)
})

// ---- 灯台まつり ----
test('誘った相手の親しさが足りないと断られる', () => {
  const r = { ...C.newRun(), day: 29, phase: 'invite', aff: { hinata: 34, shizuku: 35, koharu: 0 } }
  assert.equal(C.invite(r, 'hinata').accepted, false)
  assert.equal(C.invite(r, 'shizuku').accepted, true)
  assert.equal(C.invite(r, null).accepted, false)
  assert.equal(C.invite(r, 'shizuku').phase, 'ending')
})

test('恋のエンディングは、親しさ 80 と、相手の好きな能力 45 の両方が要る', () => {
  const base = { ...C.newRun(), day: 30, phase: 'ending', invitee: 'koharu', accepted: true }
  const at = (aff, kan) => C.endingFor({ ...base, aff: { ...base.aff, koharu: aff }, stats: { ...base.stats, kan } }, S)
  assert.equal(at(80, 45), 'love-koharu')
  assert.equal(at(79, 45), 'friend')
  assert.equal(at(80, 44), 'friend')
})

// ---- 名前と保存値 ----
test('名前は前後の空白と制御文字を除き、8 文字までにする。空なら既定の名前', () => {
  assert.equal(C.cleanName('  みなと  '), 'みなと')
  assert.equal(C.cleanName('あいうえおかきくけこ'), 'あいうえおかきく')
  assert.equal(C.cleanName('a\u0000b‮c'), 'abc')
  assert.equal(C.cleanName(''), C.DEFAULT_NAME)
  assert.equal(C.cleanName(null), C.DEFAULT_NAME)
})

test('壊れた保存値は捨てて、最初から遊べる状態に戻す', () => {
  const ids = Object.keys(S.ENDINGS)
  for (const raw of [null, '', '{', '[]', '5', 'null', '{"run":{"day":"x"}}']) {
    const s = C.parseSave(raw, ids)
    assert.equal(s.run, null, raw)
    assert.deepEqual(s.endings, [])
  }
  const good = C.newRun()
  const s = C.parseSave(JSON.stringify({ name: 'みなと', run: good, endings: ['solo', 'solo', 'nope', 3] }), ids)
  assert.deepEqual(s.run, good)
  assert.deepEqual(s.endings, ['solo'])
  assert.equal(s.name, 'みなと')
  assert.deepEqual(s.look, C.DEFAULT_LOOK, '見た目を保存していない古いデータは既定の見た目')
})

test('主人公の見た目は、決まった選択肢だけを読み、知らない値は既定に戻す', () => {
  const ids = Object.keys(S.ENDINGS)
  const look = { hair: 'tied', hairColor: 'gin', skin: 's3', outfit: 'mori' }
  assert.deepEqual(C.parseSave(JSON.stringify({ look }), ids).look, look)
  const odd = C.parseSave(JSON.stringify({ look: { hair: 'long', hairColor: '<b>', skin: 7, outfit: null, extra: 'x' } }), ids).look
  assert.deepEqual(odd, { ...C.DEFAULT_LOOK, hair: 'long' })
  assert.deepEqual(C.cleanLook('long'), C.DEFAULT_LOOK)
})

test('日付と場面が合わない保存値は、つづきとして読まない', () => {
  const r = C.newRun()
  assert.equal(C.validRun({ ...r, day: 4, phase: 'morning' }), false, '日曜の朝')
  assert.equal(C.validRun({ ...r, day: 5, phase: 'outing' }), false, '平日のお出かけ')
  assert.equal(C.validRun({ ...r, day: 29, phase: 'evening' }), false, '29 日は誘いの夜')
  assert.equal(C.validRun({ ...r, day: 30, phase: 'morning' }), false)
  assert.equal(C.validRun({ ...r, day: 12, phase: 'ending' }), false)
  assert.equal(C.validRun({ ...r, aff: { hinata: 1, shizuku: 1 } }), false)
  assert.equal(C.validRun({ ...r, invitee: 'stranger' }), false)
  assert.equal(C.validRun({ ...r, day: 4, phase: 'outing' }), true)
})

// ---- 物語のデータの形 ----
test('物語のデータがそろっている（三人分の出来事・会話・お出かけ・誘い、5 つのエンディング）', () => {
  const statKeys = new Set(C.STATS)
  for (const ch of C.CHARS) {
    assert.ok(statKeys.has(S.CHARACTERS[ch].fav), ch)
    assert.equal(S.EVENTS[ch].length, 8, ch)
    assert.equal(S.FILLERS[ch].length, 6, ch)
    let prevMin = -1
    for (const ev of [...S.EVENTS[ch], ...S.FILLERS[ch]]) {
      assert.ok(ev.lines.length > 0)
      assert.ok(ev.choices.length >= 2 && ev.choices.length <= 3)
      assert.ok(ev.choices.some((c) => !c.need), '能力が足りなくても選べる返事がある')
      for (const c of ev.choices) {
        assert.ok(c.t && c.reply.length > 0 && Number.isInteger(c.aff))
        for (const s of Object.keys(c.need || {})) assert.ok(statKeys.has(s), s)
      }
    }
    for (const ev of S.EVENTS[ch]) {
      assert.ok(ev.min >= prevMin, '出来事の min は順に大きくなる')
      prevMin = ev.min
    }
    for (const p of Object.keys(S.PLACES)) {
      assert.ok(S.OUTINGS[ch][p].length > 0, `${ch} ${p}`)
      assert.ok([1, 2, 3].includes(S.PLACES[p].like[ch]))
    }
    assert.ok(S.INVITE[ch].yes.length && S.INVITE[ch].no.length)
    assert.equal(S.ENDINGS['love-' + ch].char, ch)
  }
  assert.deepEqual(Object.keys(S.ENDINGS).sort(), ['friend', 'love-hinata', 'love-koharu', 'love-shizuku', 'solo'])
  // ひとりのエンディングは地の文だけ（話し相手がいない）
  for (const line of [...S.ENDINGS.solo.lines, ...S.ENDINGS.solo.after]) assert.equal(typeof line, 'object')
})
