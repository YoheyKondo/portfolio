// 遊びの決まり (assets/rules.js) のテスト。npm test (node --test) で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'

const R = createRequire(import.meta.url)('../assets/rules.js')

test('通常攻撃は 4 段で、最後の段（コンボフィニッシュ）がいちばん強い', () => {
  assert.equal(R.COMBO.length, 4)
  assert.deepEqual(R.COMBO.map((c) => c.frame), ['atk1', 'atk2', 'atk3', 'fin'])
  const fin = R.COMBO[3]
  for (const c of R.COMBO.slice(0, 3)) assert.ok(fin.dmg > c.dmg && fin.reach > c.reach)
  for (const c of R.COMBO) assert.ok(c.act[0] < c.act[1] && c.act[1] <= c.dur, c.frame)
})

test('攻撃を押すと、受付の間なら次の段、早すぎれば持ち越し、遅すぎれば 1 段目に戻る', () => {
  assert.equal(R.nextCombo(-1, 0), 0)
  assert.equal(R.nextCombo(0, R.COMBO[0].next - 1), -1)
  assert.equal(R.nextCombo(0, R.COMBO[0].next), 1)
  assert.equal(R.nextCombo(2, R.COMBO[2].dur), 3)
  assert.equal(R.nextCombo(1, R.COMBO[1].dur + R.COMBO_GRACE + 1), 0)
  assert.equal(R.nextCombo(3, 5), -1, 'フィニッシュの途中では出せない')
  assert.equal(R.nextCombo(3, R.COMBO[3].dur), 0, 'フィニッシュの後は 1 段目から')
})

test('ゲージは種類ごとに増え、0 から最大までに収まる', () => {
  assert.equal(R.addGauge(0, 'hit'), R.GAUGE.hit)
  assert.equal(R.addGauge(R.GAUGE_MAX - 1, 'kill'), R.GAUGE_MAX)
  assert.equal(R.addGauge(NaN, 'hurt'), R.GAUGE.hurt)
  assert.equal(R.addGauge(10, 'nothing'), 10)
})

test('立ち絵の表情: 倒れた > 被弾 > 技 > 撃破・取得 > 体力が少ない > 操作なし > 通常', () => {
  const base = { hp: 5, maxHp: 5, down: false, hurtT: 0, skillT: 0, joyT: 0, joyKind: 'smile', idleT: 0 }
  assert.equal(R.pickFace(base), 'normal')
  assert.equal(R.pickFace({ ...base, idleT: 300 }), 'think')
  assert.equal(R.pickFace({ ...base, hp: 2, idleT: 300 }), 'trouble')
  assert.equal(R.pickFace({ ...base, hp: 2, joyT: 10 }), 'smile')
  assert.equal(R.pickFace({ ...base, joyT: 10, joyKind: 'wink' }), 'wink')
  assert.equal(R.pickFace({ ...base, joyT: 10, skillT: 5 }), 'fired')
  assert.equal(R.pickFace({ ...base, skillT: 5, hurtT: 5 }), 'surprise')
  assert.equal(R.pickFace({ ...base, hurtT: 5, down: true }), 'cry')
})

test('表情の名前は、立ち絵の画像に並べた 8 種のどれか', () => {
  const H = createRequire(import.meta.url)('../assets/heroes.js')
  for (const f of ['normal', 'smile', 'surprise', 'fired', 'think', 'trouble', 'cry', 'wink']) assert.ok(H.TALK.includes(f), f)
  assert.equal(H.TALK.length, 8)
})

test('歩きは待機・歩き・走りのこまを順に回し、跳ぶこまは上昇・頂点・下降の 3 つ', () => {
  assert.deepEqual([0, 10, 20, 30, 40].map(R.walkFrame), ['idleB', 'walk', 'run', 'walk', 'idleB'])
  assert.equal(R.walkFrame(-5), 'idleB')
  assert.equal(R.jumpFrame(-6), 'jumpUp')
  assert.equal(R.jumpFrame(0), 'jumpTop')
  assert.equal(R.jumpFrame(5), 'jumpDown')
})

test('保存が壊れていても既定値に戻し、知らないキャラはチームに入れない', () => {
  const def = { best: 0, points: 0, reached: 0, cleared: false, muted: false, team: ['tsubaki', 'yuki'], unlocked: [] }
  for (const t of [null, '', '{', '[]', '5', 'null', '"x"']) assert.deepEqual(R.parseSave(t, 3), def, String(t))
  assert.deepEqual(R.parseSave(JSON.stringify({ best: 12.7, reached: 2, cleared: true, muted: true, team: ['mao', 'yuki'], unlocked: ['mao', 'nobody'] }), 3),
    { best: 12, points: 0, reached: 2, cleared: true, muted: true, team: ['mao', 'yuki'], unlocked: ['mao'] })
  const bad = R.parseSave(JSON.stringify({ best: -1, reached: 3, cleared: 'yes', team: ['mao', 'yuki'] }), 3)
  assert.deepEqual(bad, def, 'まだ勝っていないライバルはチームに入れない')
  assert.deepEqual(R.parseSave(JSON.stringify({ hero: 'yuki' }), 3).team, ['yuki', 'tsubaki'], '前の版の保存（先に出るキャラだけ）も読める')
  assert.deepEqual(R.parseSave(JSON.stringify({ team: ['yuki', 'yuki'] }), 3).team, ['tsubaki', 'yuki'], '同じキャラ 2 人は不可')
})

test('チーム: 押したキャラが先に出て、それまで先に出ていたキャラが相棒になる', () => {
  assert.deepEqual(R.usable([]), ['tsubaki', 'yuki'], 'はじめは 2 人だけ')
  assert.deepEqual(R.usable(['suzu', 'kirara']), ['tsubaki', 'yuki', 'kirara', 'suzu'])
  assert.deepEqual(R.pickTeam(['tsubaki', 'yuki'], 'yuki', []), ['yuki', 'tsubaki'], '相棒を押すと入れ替わる')
  assert.deepEqual(R.pickTeam(['tsubaki', 'yuki'], 'tsubaki', []), ['tsubaki', 'yuki'])
  assert.deepEqual(R.pickTeam(['tsubaki', 'yuki'], 'mao', []), ['tsubaki', 'yuki'], 'まだ仲間でないキャラは選べない')
  assert.deepEqual(R.pickTeam(['tsubaki', 'yuki'], 'mao', ['mao']), ['mao', 'tsubaki'])
  assert.equal(R.mateOf(['mao', 'tsubaki'], 'mao'), 'tsubaki')
  assert.equal(R.mateOf(['mao', 'tsubaki'], 'tsubaki'), 'mao')
})

test('攻撃の当たりは、向いている側に伸びる', () => {
  const p = { x: 100, y: 50, w: 16, h: 44, facing: 1 }
  const r = R.hitBox(p, 30)
  assert.ok(r.x >= p.x + p.w - 8 && r.w === 30)
  const l = R.hitBox({ ...p, facing: -1 }, 30)
  assert.ok(l.x + l.w <= p.x + 8)
  const tall = R.hitBox(p, 50, 60, 4)
  assert.equal(tall.y + tall.h, p.y + p.h, '体より高い当たりは足もとから上へ伸ばす')
  assert.ok(R.overlap({ x: 0, y: 0, w: 10, h: 10 }, { x: 9, y: 9, w: 5, h: 5 }))
  assert.ok(!R.overlap({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 0, w: 5, h: 5 }))
})

test('17 人とも技を 3 つずつ持ち、絵のこまはシートの「スキル例」のどれかで、技の種類が決まっている', () => {
  assert.deepEqual(R.ROSTER, ['tsubaki', 'yuki', 'kirara', 'shizuku', 'mao', 'suzu', 'rin', 'sumire', 'honoka', 'touka', 'kanon', 'mai', 'hibiki', 'kei', 'akira', 'rena', 'hana'])
  const kinds = { skill: ['chain', 'shot'], move: ['burst', 'hop', 'dash'], special: ['overdrive', 'field', 'bigchain', 'batwave', 'claw', 'shadow', 'flame', 'charge', 'blast'] }
  for (const id of R.ROSTER) {
    const h = R.HEROES[id]
    assert.deepEqual(Object.keys(h.skills), ['skill', 'move', 'special'])
    // スズの駆（ダッシュ）だけは、シートの「ダッシュ」のこまを使う
    const frames = Object.values(h.skills).map((s) => s.frame).sort()
    assert.deepEqual(frames, id === 'suzu' ? ['dash', 'sk1', 'sk2'] : ['sk1', 'sk2', 'sk3'], id)
    for (const [slot, list] of Object.entries(kinds)) assert.ok(list.includes(h.kinds[slot]), `${id} ${slot}`)
    if (h.kinds.skill === 'shot') assert.ok(['heart', 'star', 'aqua', 'fire', 'bell', 'batShot', 'crystal', 'ink', 'tassel', 'pearl', 'fan', 'beat', 'spark', 'punch', 'rose'].includes(h.shot), `${id} の弾`)
    assert.ok(R.CLEAR_LINES[id].length >= 4, `${id} のクリアのひとこと`)
  }
  for (const id of R.RIVALS) assert.ok(R.JOIN_LINES[id], `${id} が仲間になるときのひとこと`)
  assert.equal(R.HEROES.shizuku.skills.special.name, 'チェーンスラッシュ', 'シズクの 2 つ目の技はチェーンスラッシュ')
})

test('通常攻撃は、シートの弧のエフェクトが届くくらい（体の前 40px 以上）まで当たる', () => {
  for (const c of R.COMBO) assert.ok(c.reach >= 40 && c.h >= 36, c.frame)
  assert.ok(R.COMBO[3].launch > 0, 'フィニッシュは敵を浮かせる')
})

test('楕円の軌道: 角度 0 は前、正は下。左向きでは左右が逆になる', () => {
  const r = R.ellipsePoint(100, 50, 40, 20, 0, 1)
  assert.deepEqual([r.x, r.y], [140, 50])
  const l = R.ellipsePoint(100, 50, 40, 20, 0, -1)
  assert.deepEqual([l.x, l.y], [60, 50])
  const down = R.ellipsePoint(100, 50, 40, 20, Math.PI / 2, 1)
  assert.ok(Math.abs(down.x - 100) < 1e-9 && Math.abs(down.y - 70) < 1e-9)
})

test('鎖の扇の判定: 掃いた角度の中で、楕円の内側だけに当たる', () => {
  // 前（右）を向き、上から前まで掃いた
  assert.ok(R.inSweep(130, 50, 100, 50, 40, 20, -2, 0.1, 1))
  assert.ok(!R.inSweep(150, 50, 100, 50, 40, 20, -2, 0.1, 1), '楕円の外')
  assert.ok(!R.inSweep(100, 69, 100, 50, 40, 20, -2, 0.1, 1), 'まだ掃いていない下側')
  assert.ok(!R.inSweep(70, 50, 100, 50, 40, 20, -2, 0.1, 1), '背中側')
  assert.ok(R.inSweep(70, 50, 100, 50, 40, 20, -2, 0.1, -1), '左向きなら左が前')
  assert.ok(!R.inSweep(101, 50, 100, 50, 40, 20, -2, 0.1, 1, 0.2), '内側の除く所')
})

test('バーストステップの弧は、始めと終わりが地面で、真ん中がいちばん高い', () => {
  assert.equal(R.hopOffset(0, 26), -0)
  assert.ok(Math.abs(R.hopOffset(1, 26)) < 1e-9)
  assert.ok(Math.abs(R.hopOffset(0.5, 26) + 26) < 1e-9)
  assert.ok(R.hopOffset(0.25, 26) > R.hopOffset(0.5, 26))
  assert.ok(Math.abs(R.hopOffset(2, 26)) < 1e-9, '範囲の外は地面')
})

test('クリアの立ち絵は 2 枚のどちらかで、ひとことはそのキャラの台詞から選ぶ', () => {
  const seen = new Set()
  for (let i = 0; i < 100; i++) {
    const c = R.pickClear('yuki', i / 100)
    assert.ok(c.art === 1 || c.art === 2)
    assert.ok(R.CLEAR_LINES.yuki.includes(c.line))
    seen.add(c.art + c.line)
  }
  assert.equal(seen.size, R.CLEAR_ARTS * R.CLEAR_LINES.yuki.length, 'どの組み合わせも出る')
  assert.ok(R.CLEAR_LINES.tsubaki.includes(R.pickClear('tsubaki', NaN).line))
  assert.ok(R.CLEAR_LINES.tsubaki.includes(R.pickClear('x', 0.3).line), '知らない名前はツバキ')
})

test('チェーンスラッシュは鎖の先が前へ来たら、弧と体のあいだの足もとの近い敵にも当たる', () => {
  // 肩 (100, 50)、楕円 92×52。前へ 20px・肩より 15px 下（足もとの近い敵）
  const near = [120, 65, 100, 50, 92, 52]
  assert.ok(!R.inSweep(...near, -2.05, 0.55, 1), '弧の終わりの角度までだけだと当たらない')
  assert.ok(R.inSweep(...near, -2.05, R.chainAngle(0.55), 1), '内側も当たる')
  assert.ok(R.inSweep(101, 51, 100, 50, 92, 52, -2.05, R.chainAngle(0.55), 1), '体のすぐ前も当たる')
  assert.ok(!R.inSweep(80, 65, 100, 50, 92, 52, -2.05, R.chainAngle(0.55), 1), '背中側の足もとには当たらない')
  assert.equal(R.chainAngle(-1), -1, '振り下ろす前は今の角度まで')
})

test('ツバキは空中でもう一度だけ跳べ、ユキは跳べない', () => {
  assert.equal(R.HEROES.tsubaki.jumps, 2)
  assert.equal(R.HEROES.yuki.jumps, 1)
  assert.ok(R.canAirJump('tsubaki', false, 0, 0))
  assert.ok(!R.canAirJump('tsubaki', false, 0, 1), '2 段目のあとは跳べない')
  assert.ok(!R.canAirJump('tsubaki', true, 0, 0), '地面では普通のジャンプ')
  assert.ok(!R.canAirJump('tsubaki', false, 3, 0), '崖から落ちた直後は普通のジャンプ')
  assert.ok(!R.canAirJump('yuki', false, 0, 0))
})

test('ライバル 4 人は、それぞれ固有の動きを持つ', () => {
  const h = (b, v, g) => (b * v) ** 2 / (2 * g) // 跳ぶ速さ b・重さ g のときの高さ
  const t = (b, v, g) => (2 * b * v) / g // 宙にいる時間
  const base = R.physics('yuki')
  assert.deepEqual(base, { grav: 1, jump: 1, fall: 1, run: 1, glide: 0, kb: 1, push: 1 }, 'ユキはふつうの跳び方')
  const mao = R.physics('mao')
  assert.ok(Math.abs(h(7.6, mao.jump, 0.42 * mao.grav) / h(7.6, 1, 0.42) - 1.5) < 1e-9, 'マオのジャンプは 1.5 倍の高さ')
  const sz = R.physics('shizuku')
  assert.ok(Math.abs(h(7.6, sz.jump, 0.42 * sz.grav) / h(7.6, 1, 0.42) - 1) < 1e-9, 'シズクの高さは同じ')
  assert.ok(t(7.6, sz.jump, 0.42 * sz.grav) / t(7.6, 1, 0.42) > 1.3, 'シズクは長く宙にいる')
  assert.equal(R.HEROES.mao.shot, 'batShot', 'マオの技の弾はコウモリ')
  assert.equal(R.HEROES.suzu.kinds.move, 'dash')
  assert.equal(R.HEROES.suzu.skills.move.chain, 2, 'スズのダッシュは 2 回続けて出せる')
  assert.ok(R.canAirJump('suzu', false, 0, 0) && !R.canAirJump('suzu', false, 0, 1), 'スズは 2 段ジャンプ')
  assert.ok(R.HEROES.kirara.skills.special.follow, 'キララの星の輪はついて動く')
})

test('リン・スミレ・ホノカは、作風に合う固有の動きを持つ', () => {
  const base = R.comboFor('yuki')
  assert.deepEqual(base.map((c) => c.reach), R.COMBO.map((c) => c.reach), 'ユキの通常攻撃はそのまま')
  const rin = R.comboFor('rin')
  rin.forEach((c, i) => assert.ok(c.reach >= R.COMBO[i].reach * 1.25, `リンの剣は遠くまで届く（${i + 1} 段目）`))
  assert.ok(R.physics('rin').run > 1, 'リンは速く走る')
  assert.ok(R.canAirJump('rin', false, 0, 0), 'リンは 2 段ジャンプ')
  assert.equal(R.HEROES.rin.skills.move.chain, 1, 'リンの突進は 1 回ずつ')
  const sum = R.comboFor('sumire')
  sum.forEach((c, i) => assert.ok(c.h >= R.COMBO[i].h * 1.35, `スミレの大筆は上下に広い（${i + 1} 段目）`))
  assert.ok(R.physics('sumire').kb < 1, 'スミレは飛ばされにくい')
  assert.ok(R.HEROES.sumire.skills.special.slow, '墨フィールドの中の敵は遅くなる')
  assert.ok(!R.canAirJump('sumire', false, 0, 0))
  const ho = R.comboFor('honoka')
  assert.equal(ho[0].reach, R.COMBO[0].reach, 'ホノカの 1 段目はそのまま')
  assert.ok(ho[3].reach >= R.COMBO[3].reach * 1.45, 'ホノカのフィニッシュの炎は遠くまで届く')
  assert.ok(R.physics('honoka').glide > 0 && R.physics('honoka').glide < 7, 'ホノカは押したまま落ちるとゆっくり')
  for (const id of ['rin', 'sumire', 'honoka']) assert.ok(R.RIVALS.includes(id), `${id} はライバル戦で仲間になる`)
})

test('トウカは戟で遠くまで突け（上下は狭い）、技の穂先は敵を貫き、駆と必殺は前への突進', () => {
  const tk = R.comboFor('touka')
  tk.forEach((c, i) => {
    assert.ok(c.reach >= R.COMBO[i].reach * 1.35, `戟は遠くまで届く（${i + 1} 段目）`)
    assert.ok(c.h < R.COMBO[i].h, `上下の当たりは狭い（${i + 1} 段目）`)
  })
  assert.ok(tk[3].reach > tk[0].reach, 'フィニッシュがいちばん遠い')
  const sk = R.HEROES.touka.skills
  assert.equal(R.HEROES.touka.shot, 'tassel')
  assert.ok(sk.skill.pierce, 'タッセルピアースは敵を貫く')
  assert.equal(R.HEROES.touka.kinds.move, 'dash')
  assert.equal(sk.move.chain, 1, 'ランタンラッシュは 1 回ずつ')
  assert.ok(sk.move.tip > 26, '戟の先まで当たる（リンの剣より長い）')
  assert.equal(R.HEROES.touka.kinds.special, 'charge')
  assert.ok(!R.canAirJump('touka', false, 0, 0), 'ジャンプは 1 段')
  assert.ok(R.RIVALS.includes('touka') && !R.STARTERS.includes('touka'), 'ライバル戦で勝つと仲間になる')
  assert.ok(R.JOIN_LINES.touka && R.CLEAR_LINES.touka.length === 4)
})

test('キャラ紹介: 17 人とも得物・固有の動き・大きな絵 2 枚を持つ', () => {
  for (const id of R.ROSTER) {
    const h = R.HEROES[id]
    assert.ok(typeof h.weapon === 'string' && h.weapon.length > 0, `${id} の得物`)
    assert.ok(Array.isArray(h.traits) && h.traits.length >= 1, `${id} の固有の動き`)
    for (const n of [1, 2]) assert.ok(existsSync(new URL('../' + R.artFile(id, n), import.meta.url)), R.artFile(id, n))
  }
})

test('2026-12-23 に加わった 7 人は、得物に合った固有の動きを持つ', () => {
  const base = R.COMBO
  const ka = R.comboFor('kanon')
  ka.forEach((c, i) => assert.ok(c.reach >= base[i].reach * 1.2, `カノンの杖は遠くまで届く（${i + 1} 段目）`))
  assert.ok(R.physics('kanon').grav < 1, 'カノンは宙に長くいられる')
  R.comboFor('mai').forEach((c, i) => assert.ok(c.h >= base[i].h * 1.25, `マイの扇は上下に広い（${i + 1} 段目）`))
  assert.ok(R.canAirJump('mai', false, 0, 0) && R.HEROES.mai.skills.skill.pierce, 'マイは 2 段ジャンプで、扇は貫く')
  assert.ok(R.physics('hibiki').push > 1.5, 'ヒビキは敵を遠くへ押し返す')
  assert.ok(R.physics('kei').run > 1 && R.canAirJump('kei', false, 0, 0), 'ケイは速く走れて 2 段ジャンプ')
  const ak = R.comboFor('akira')
  ak.forEach((c, i) => {
    assert.ok(c.reach < base[i].reach, `アキラの拳は短い（${i + 1} 段目）`)
    assert.equal(c.dmg, base[i].dmg * 2, `アキラの拳は 2 倍強い（${i + 1} 段目）`)
  })
  assert.ok(R.physics('akira').kb < 1 && R.HEROES.akira.skills.skill.short, 'アキラは飛ばされにくく、拳圧は近くまで')
  assert.ok(R.physics('rena').jump > 1 && R.comboFor('rena')[0].h > base[0].h, 'レナは高く跳べて、蹴りが上まで届く')
  assert.ok(R.comboFor('hana')[3].dmg > base[3].dmg && R.HEROES.hana.skills.move.chain === 2, 'ハナは強い連打と 2 回のステップ')
  assert.equal(R.HEROES.hana.skills.special.heal, 1, 'ハナの必殺で体力が 1 戻る')
  for (const id of ['hibiki', 'kei', 'akira', 'hana']) {
    assert.equal(R.HEROES[id].kinds.special, 'blast')
    assert.ok(['ring', 'impact', 'bigHeart'].includes(R.HEROES[id].skills.special.shot), `${id} の必殺の弾の絵`)
  }
  for (const id of ['kanon', 'mai', 'hibiki', 'kei', 'akira', 'rena', 'hana']) assert.ok(R.RIVALS.includes(id) && R.JOIN_LINES[id], `${id} はライバル戦で仲間になる`)
  assert.deepEqual(R.comboFor('tsubaki').map((c) => c.dmg), base.map((c) => c.dmg), 'ほかのキャラの強さはそのまま')
})

test('ポイント: 保存に足され、後から加わった子ほど値段が高く、足りれば解放できる（2026-12-23 ユーザー決定）', () => {
  const sv = R.parseSave(JSON.stringify({ best: 10, points: 4200, unlocked: ['kirara'] }), 9)
  assert.equal(sv.points, 4200)
  assert.equal(R.parseSave(JSON.stringify({ points: -5 }), 9).points, 0, '壊れた値は 0')
  assert.equal(R.parseSave(null, 9).points, 0)
  for (const id of R.RIVALS) assert.ok(R.priceOf(id) > 0, id + ' に値段がある')
  for (const id of R.STARTERS) assert.equal(R.priceOf(id), 0, id + ' ははじめから使える')
  assert.ok(R.priceOf('kirara') < R.priceOf('rin') && R.priceOf('rin') < R.priceOf('touka') && R.priceOf('touka') < R.priceOf('hana'), '後から加わった子ほど高い')
  const r1 = R.buy(sv, 'shizuku')
  assert.ok(r1.ok)
  assert.equal(r1.save.points, 4200 - R.priceOf('shizuku'))
  assert.ok(r1.save.unlocked.includes('shizuku'))
  assert.equal(sv.points, 4200, 'もとの保存は変えない')
  assert.ok(!R.buy(sv, 'hana').ok, '足りなければ解放できない')
  assert.ok(!R.buy(sv, 'kirara').ok, 'もういる子は買えない')
})
