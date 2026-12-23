// ミツトモシのドット絵の道具 (assets/pix.js)・地形の絵 (assets/field-art.js) と、
// ヨルカケと同じ絵柄の主人公・敵・飛び道具 (assets/yoru-art.js) のテスト。
// 絵の見た目そのものは画面で確かめ、ここでは大きさ・形の決まりと、どの主人公・敵・様子でも絵が選べることを確かめる
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const PX = require('../assets/pix.js')
const YA = require('../assets/yoru-art.js')
const YK = require('../../yoru-kake/assets/rules.js')
const FA = require('../assets/field-art.js')
const WD = require('../assets/world.js')

const filled = (b) => b.d.filter((v) => v !== PX.EMPTY).length

test('楕円は中心について上下左右が対称に塗られる', () => {
  const b = new PX.Bmp(20, 20).ell(10, 10, 6, 4, '#ff0000')
  for (let y = 0; y < 20; y++) for (let x = 0; x < 20; x++) {
    assert.equal(b.get(x, y), b.get(19 - x, y))
    assert.equal(b.get(x, y), b.get(x, 19 - y))
  }
  assert.equal(b.get(10, 10), 0xff0000)
  assert.equal(b.get(3, 10), PX.EMPTY)
})

test('塗り方 on はすでに色のある所だけ、under は空いた所だけを塗る', () => {
  const b = new PX.Bmp(4, 1).rect(0, 0, 2, 1, '#111111')
  b.rect(0, 0, 4, 1, '#222222', 'on')
  assert.deepEqual([...b.d], [0x222222, 0x222222, PX.EMPTY, PX.EMPTY])
  b.rect(0, 0, 4, 1, '#333333', 'under')
  assert.deepEqual([...b.d], [0x222222, 0x222222, 0x333333, 0x333333])
})

test('縁取りは色のある所に接する空いた点だけを塗り、元の色は変えない', () => {
  const bmp = new PX.Bmp(5, 5)
  bmp.set(2, 2, '#ffffff')
  bmp.outline(0.5, '#000000')
  assert.equal(bmp.get(2, 2), 0xffffff)
  for (const [x, y] of [[1, 2], [3, 2], [2, 1], [2, 3]]) assert.equal(bmp.get(x, y), 0)
  assert.equal(bmp.get(1, 1), PX.EMPTY)
})

test('左右反転は 2 回で元に戻り、RGBA は空いた点を透明にする', () => {
  const b = new PX.Bmp(3, 1)
  b.set(0, 0, '#102030')
  assert.deepEqual([...b.flipX().flipX().d], [...b.d])
  assert.equal(b.flipX().get(2, 0), 0x102030)
  const rgba = b.rgba()
  assert.deepEqual([...rgba.slice(0, 4)], [0x10, 0x20, 0x30, 255])
  assert.equal(rgba[7], 0)
})

test('10 人の主人公は、ヨルカケのキャラから選んだ顔ぶれで、名前・得物が同じで、絵がある', () => {
  // ヨルカケは 2026-12-23 に 17 人になったが、ミツトモシの仲間は攻撃の種類を作った 10 人のまま
  assert.equal(WD.HERO_IDS.length, 10)
  for (const id of WD.HERO_IDS) assert.ok(YK.HEROES[id], id + ' はヨルカケのキャラ')
  for (const id of WD.HERO_IDS) {
    assert.equal(WD.HEROES[id].name, YK.HEROES[id].name, id)
    assert.equal(WD.HEROES[id].weapon, YK.HEROES[id].weapon, id)
    assert.ok(YA.SPRITES[id], id + ' の絵')
  }
})

test('どの主人公も、ゲームで使うこまがすべてヨルカケの絵にある', () => {
  const used = ['idleA', 'idleB', 'walk', 'run', 'dash', 'atk1', 'atk2', 'atk3', 'fin', 'sk1', 'sk2', 'hurtS', 'ko']
  for (const id of WD.HERO_IDS) for (const f of used) assert.ok(YA.SPRITES[id].frames[f], `${id} の ${f}`)
})

test('こまは様子で決まる：倒れ・痛み・ダッシュ・攻撃・溜め攻撃・歩き・立ち', () => {
  const p = { walk: 0, dash: 0, atk: 0, atkKind: '', atkFrame: 0, atkId: 0, hurt: 0, down: false }
  assert.equal(YA.heroFrame({ ...p, down: true }, 0), 'ko')
  assert.equal(YA.heroFrame({ ...p, hurt: 5 }, 0), 'hurtS')
  assert.equal(YA.heroFrame({ ...p, dash: 3 }, 0), 'dash')
  assert.equal(YA.heroFrame({ ...p, atk: 5, atkKind: 'ken', atkId: 4 }, 0), 'atk2')
  assert.equal(YA.heroFrame({ ...p, atk: 5, atkKind: 'jutsu' }, 0), 'sk1', '飛び道具は構えのこま')
  assert.equal(YA.heroFrame({ ...p, atk: 5, atkKind: 'ken2' }, 0), 'fin')
  assert.equal(YA.heroFrame({ ...p, atk: 5, atkKind: 'jutsu2' }, 0), 'sk2', '輪を出す溜めは必殺のこま')
  assert.deepEqual([0, 8, 16, 24, 32].map((walk) => YA.heroFrame({ ...p, walk: walk + 0.5 }, 0)), ['idleB', 'walk', 'run', 'walk', 'idleB'])
  assert.deepEqual([0, 36].map((t) => YA.heroFrame(p, t)), ['idleA', 'idleB'])
})

test('絵は足もとを当たり判定の下の端に、頭の中心を主人公の位置に合わせ、左向きは反転した位置で描く', () => {
  const [, , w, h, hx, fy] = YA.SPRITES.tsubaki.frames.idleA
  const r = YA.heroRect('tsubaki', 'idleA', 'r', 100, 50)
  assert.equal(r.w, w / 2)
  assert.equal(r.h, h / 2)
  assert.equal(r.x + hx / 2, 100)
  assert.equal(r.y + fy / 2, 50)
  const l = YA.heroRect('tsubaki', 'idleA', 'l', 100, 50)
  assert.equal(l.x + (w - hx) / 2, 100)
})

test('どの区画の地形も、どのエリアの色でも 1 マス 64 点で、すき間なく塗られる', () => {
  for (const [id, room] of Object.entries(WD.ROOMS)) {
    const b = FA.room(room.rows, { lit: true, opened: false, gateG: false, gateB: id === 'yashiro' }, room.area, room.at[0] * WD.COLS, room.at[1] * WD.ROWS)
    assert.equal(b.w, WD.COLS * FA.T, id)
    assert.equal(b.h, WD.ROWS * FA.T, id)
    assert.equal(filled(b), b.w * b.h, `${id} に塗り残しがない`)
  }
})

test('すべての敵とボスに、ヨルカケの敵の絵と色が決まっている', () => {
  for (const [k, d] of Object.entries(WD.ENEMIES)) {
    const look = YA.ENEMY_LOOK[k]
    assert.ok(look, k)
    const pics = YA.enemyPics(k)
    assert.ok(pics.length >= 2, k)
    if (d.ai === 'boss') assert.ok((look.scale || 2) > 2, k + ' は大きく描く')
  }
})

test('色を回しても輪郭と白は変わらず、形も変わらない。当たったときの白い写しも同じ形', () => {
  const base = YA.enemyPics('koke')[0]
  const teal = YA.enemyPics('kaeru')[0]
  assert.equal(teal.w, base.w)
  let changed = 0
  for (let i = 0; i < base.data.length; i += 4) {
    assert.equal(teal.data[i + 3], base.data[i + 3], '形が変わった')
    const hex = '#' + [0, 1, 2].map((j) => base.data[i + j].toString(16).padStart(2, '0')).join('')
    if (base.data[i + 3] && (hex === YA.LINE || hex === '#ffffff')) assert.deepEqual([...teal.data.slice(i, i + 3)], [...base.data.slice(i, i + 3)])
    else if (base.data[i + 3] && teal.data[i] !== base.data[i]) changed++
  }
  assert.ok(changed > 50, '色が変わっていない')
  const w = YA.whiten(base)
  for (let i = 0; i < w.data.length; i += 4) assert.equal(w.data[i + 3], base.data[i + 3])
})

test('敵のこまは様子で変わる：ぷにゅは跳ぶと伸び、ほかは時間でこまを替える', () => {
  assert.equal(YA.enemyFrame({ st: 'hop', z: 5 }, 0, 'slime'), 2)
  assert.equal(YA.enemyFrame({ st: 'hop', z: 0 }, 0, 'slime'), 1)
  assert.notEqual(YA.enemyFrame({ st: 'idle' }, 0, 'bat'), YA.enemyFrame({ st: 'idle' }, 6, 'bat'))
})

test('主人公の飛び道具は撃った人の得物の絵、敵の弾は種類ごとの絵になる', () => {
  assert.equal(YA.shotPic({ k: 'bolt', o: 0 }, 'yuki').pic, 'heart')
  assert.equal(YA.shotPic({ k: 'bolt', o: 1 }, 'honoka').pic, 'fire')
  assert.equal(YA.shotPic({ k: 'arrow', o: 0 }, 'kirara').pic, 'star')
  assert.equal(YA.shotPic({ k: 'boom', o: 0 }, 'mao').pic, 'batShot')
  for (const k of ['spore', 'seed', 'wisp', 'ember', 'bubble']) assert.ok(YA.shotImage(YA.shotPic({ k, o: -1 }, '')).w > 0, k)
})
