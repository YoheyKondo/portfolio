// タテクミ帖のファイルの保存 (assets/hozon.js) のうち、端末の見分けと大きさの判定のテスト
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const H = require('../assets/hozon.js')

const IPHONE_SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'
const IPAD_DESKTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15'
const IPHONE_CHROME = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1'
const IPHONE_LINE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/14.19.0'
const IPAD_WEBVIEW = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)'
const WINDOWS_CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const ANDROID_INSTAGRAM = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 Instagram 358.0.0.0'

const nav = (userAgent, maxTouchPoints = 0) => ({ userAgent, maxTouchPoints })

test('iPhone と、Mac を名乗る iPad を iOS とみなし、パソコンの Mac は iOS としない', () => {
  assert.equal(H.isIOS(nav(IPHONE_SAFARI, 5)), true)
  assert.equal(H.isIOS(nav(IPAD_DESKTOP, 5)), true)
  assert.equal(H.isIOS(nav(IPAD_DESKTOP, 0)), false)
  assert.equal(H.isIOS(nav(WINDOWS_CHROME, 0)), false)
})

test('LINE・Instagram などのアプリの中のブラウザと、Safari を名乗らない iOS の画面を見分ける', () => {
  assert.equal(H.isInAppBrowser(nav(IPHONE_LINE, 5)), true)
  assert.equal(H.isInAppBrowser(nav(ANDROID_INSTAGRAM, 5)), true)
  assert.equal(H.isInAppBrowser(nav(IPAD_WEBVIEW, 5)), true)
})

test('iOS の Safari と Chrome、パソコンのブラウザはアプリの中とみなさない', () => {
  assert.equal(H.isInAppBrowser(nav(IPHONE_SAFARI, 5)), false)
  assert.equal(H.isInAppBrowser(nav(IPHONE_CHROME, 5)), false)
  assert.equal(H.isInAppBrowser(nav(IPAD_DESKTOP, 5)), false)
  assert.equal(H.isInAppBrowser(nav(WINDOWS_CHROME, 0)), false)
})

test('大きさは 1MB 以上を小数1桁の MB、それ未満を切り上げない KB で表す', () => {
  assert.equal(H.formatSize(12345), '12KB')
  assert.equal(H.formatSize(100), '1KB')
  assert.equal(H.formatSize(1.5 * 1024 * 1024), '1.5MB')
})

test('コンビニ印刷の上限は 10MB で、余裕を持たせた目安を超えたら収まらないとみなす', () => {
  assert.equal(H.CONBINI_LIMIT, 10 * 1024 * 1024)
  assert.equal(H.fitsConbini(9 * 1024 * 1024), true)
  assert.equal(H.fitsConbini(H.CONBINI_TARGET + 1), false)
  assert.equal(H.fitsConbini(10 * 1024 * 1024), false)
})

test('コンビニ印刷向けに作り直す手順は、解像度も画質も下がっていく順に並ぶ', () => {
  const s = H.CONBINI_STEPS
  assert.ok(s.length >= 2)
  for (let i = 1; i < s.length; i++) {
    assert.ok(s[i].dpi < s[i - 1].dpi)
    assert.ok(s[i].quality < s[i - 1].quality)
  }
})
