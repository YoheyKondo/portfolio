// ウタツヅリの E2E テスト。iPhone・iPad（指で操作）と Mac の Safari（マウスで操作）の画面で、主な操作を通しで試す。
// 設定と動かし方は playwright.config.mjs。毎回まっさらなブラウザで開くので、最初は見本の4句（題「新春句会」）が入っている
import { test, expect } from '@playwright/test'
/* global window, document -- page.evaluate() に渡す関数はブラウザの中で動く */

const SAMPLE = ['元日の　寝坊をゆるす　鐘の音', '書き初めの　筆より先に　猫が来る', '年賀状　一言添えて　三日過ぎ']

// 見本の index 番目の作品（'title' は題）が紙面の上で描かれている位置（画面の座標）。
// 保存された紙面があればそれを、なければ見本の並べ方を tate.js で計算して使う（見本の並べ方は毎回同じ）
async function pointOf(page, index) {
  await page.locator('#cv').scrollIntoViewIfNeeded()
  return page.evaluate((index) => {
    const T = window.Tatekumi
    const raw = localStorage.getItem('tatekumi-cho:v1')
    const doc = raw ? T.sanitize(JSON.parse(raw)) : T.sampleDoc()
    const b = index === 'title' ? { ...doc.title, kind: 'title' } : { ...doc.items[index], kind: 'verse' }
    const r = T.bbox(b, doc)
    const cv = document.getElementById('cv').getBoundingClientRect()
    const k = cv.width / T.paper(doc).w
    return { x: cv.left + (r.left + r.w / 2) * k, y: cv.top + (r.top + Math.min(r.h / 2, 20)) * k }
  }, index)
}

async function tapOnce(page, hasTouch, p) {
  if (hasTouch) await page.touchscreen.tap(p.x, p.y)
  else await page.mouse.click(p.x, p.y)
}

async function doubleTap(page, hasTouch, p) {
  if (hasTouch) {
    await page.touchscreen.tap(p.x, p.y)
    await page.waitForTimeout(120)
    await page.touchscreen.tap(p.x, p.y)
  } else {
    await page.mouse.dblclick(p.x, p.y)
  }
}

const menu = page => page.locator('#itemMenu')
const listItem = (page, n) => page.locator('#list > li').nth(n)

test.beforeEach(async ({ page }) => {
  await page.goto('index.html')
  await expect(page.locator('#count')).toContainText('4件')
})

test('作品をダブルタップすると、その作品のメニューが開く', async ({ page, hasTouch }) => {
  await doubleTap(page, hasTouch, await pointOf(page, 1))
  await expect(menu(page)).toBeVisible()
  await expect(page.locator('#menuName')).toContainText('書き初め')
  await expect(page.locator('#menuPages').getByRole('button', { name: '1ページ目（いま）' })).toBeDisabled()
  await expect(page.locator('#menuPages').getByRole('button', { name: '新しいページ' })).toBeVisible()
})

test('1回だけ押したときはメニューを出さず、作品を選ぶだけ', async ({ page, hasTouch }) => {
  await tapOnce(page, hasTouch, await pointOf(page, 1))
  await expect(page.locator('#selPanel')).toBeVisible()
  await page.waitForTimeout(600)
  await expect(menu(page)).toBeHidden()
})

test('メニューの「新しいページ」で、作品が2ページ目に移る', async ({ page, hasTouch }) => {
  await doubleTap(page, hasTouch, await pointOf(page, 0))
  await menu(page).getByRole('button', { name: '新しいページ' }).click()
  await expect(menu(page)).toBeHidden()
  await expect(page.locator('#pages button')).toHaveCount(2)
  await expect(page.getByRole('button', { name: '2ページ目' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('#stageStatus')).toContainText('2ページ目に移しました')
  await expect(listItem(page, 0)).toContainText('2ページ目')
  await expect(listItem(page, 1)).toContainText('1ページ目')
})

test('2ページ目に移した作品は、メニューから1ページ目に戻せる', async ({ page, hasTouch }) => {
  await doubleTap(page, hasTouch, await pointOf(page, 0))
  await menu(page).getByRole('button', { name: '新しいページ' }).click()
  await expect(listItem(page, 0)).toContainText('2ページ目')
  await page.waitForTimeout(500) // 紙面が保存されるのを待つ（pointOf が保存した位置を読む）
  await doubleTap(page, hasTouch, await pointOf(page, 0))
  await menu(page).getByRole('button', { name: '1ページ目', exact: true }).click()
  await expect(listItem(page, 0)).toContainText('1ページ目')
})

test('メニューの「PDFに出さない」で、作品が紙面から外れ、一覧には残る', async ({ page, hasTouch }) => {
  await doubleTap(page, hasTouch, await pointOf(page, 1))
  await menu(page).getByRole('button', { name: 'PDFに出さない' }).click()
  await expect(menu(page)).toBeHidden()
  await expect(page.locator('#count')).toContainText('4件（PDFに出す 3件）')
  await expect(page.getByRole('checkbox', { name: '2番目をPDFに出す' })).not.toBeChecked()
  await expect(listItem(page, 1)).toContainText('PDFに出さない')
  await expect(page.locator('#stageStatus')).toContainText('PDFに出さないようにしました')
  // チェックを入れ直すと戻る
  await page.getByRole('checkbox', { name: '2番目をPDFに出す' }).check()
  await expect(page.locator('#count')).toContainText('4件（PDFに出す 4件）')
})

test('メニューの「文字を直す」で、作品の文字が入力欄に戻る', async ({ page, hasTouch }) => {
  await doubleTap(page, hasTouch, await pointOf(page, 1))
  await menu(page).getByRole('button', { name: '文字を直す' }).click()
  await expect(page.locator('#qText')).toHaveValue(SAMPLE[1])
  await expect(page.locator('#bAdd')).toHaveText('直した内容にする')
})

test('メニューは「閉じる」で閉じ、紙面は変わらない', async ({ page, hasTouch }) => {
  await doubleTap(page, hasTouch, await pointOf(page, 2))
  await menu(page).getByRole('button', { name: '閉じる' }).click()
  await expect(menu(page)).toBeHidden()
  await expect(page.locator('#pages button')).toHaveCount(1)
  await expect(page.locator('#count')).toContainText('4件（PDFに出す 4件）')
})

test('題をダブルタップすると、題のメニューが開き「PDFに出さない」は出ない', async ({ page, hasTouch }) => {
  await doubleTap(page, hasTouch, await pointOf(page, 'title'))
  await expect(menu(page)).toBeVisible()
  await expect(page.locator('#menuName')).toContainText('新春句会')
  await expect(menu(page).getByRole('button', { name: 'PDFに出さない' })).toBeHidden()
  await expect(menu(page).getByRole('button', { name: '題を直す' })).toBeVisible()
})

test('作品を入れて「紙面に足す」を押すと、一覧と紙面に足される', async ({ page }) => {
  await page.locator('#qName').fill('朝のうた')
  await page.locator('#qAuthor').fill('作詞 見本')
  await page.locator('#qText').fill('まどをあけて\nひかりを入れる')
  await page.getByRole('button', { name: '紙面に足す' }).click()
  await expect(page.locator('#count')).toContainText('5件')
  await expect(page.locator('#list')).toContainText('朝のうた')
})

test('「？」を押すと説明が出て、「くわしく」でガイドの窓がその節から開き、戻るで閉じる', async ({ page }) => {
  await page.getByRole('button', { name: '「自動で並べ直す」の説明' }).click()
  const box = page.locator('#tipArrange')
  await expect(box).toBeVisible()
  await box.getByRole('link', { name: 'くわしく' }).click()
  const dlg = page.getByRole('dialog', { name: '使い方ガイド' })
  await expect(dlg).toBeVisible()
  await expect(dlg.getByRole('heading', { name: '紙面を見て整える' })).toBeInViewport()
  await page.goBack()
  await expect(dlg).toBeHidden()
  await expect(page).toHaveURL(/index\.html$/)
})

test('「PDFを保存」でPDFができる（iPhone・iPadでは保存のボタンを出す）', async ({ page, isMobile }) => {
  if (isMobile) {
    await page.getByRole('button', { name: 'PDFを保存' }).click()
    await expect(page.locator('#pdfReady')).toBeVisible({ timeout: 45_000 })
    await expect(page.getByRole('link', { name: 'PDFをダウンロード' })).toBeVisible()
    await expect(page.locator('#pdfReadyMsg')).toContainText('ページのPDF')
  } else {
    const download = page.waitForEvent('download', { timeout: 45_000 })
    await page.getByRole('button', { name: 'PDFを保存' }).click()
    expect((await download).suggestedFilename()).toMatch(/\.pdf$/)
  }
})

test('「コンビニで印刷する」にチェックを入れると、10MB以下のPDFになる', async ({ page }) => {
  await page.getByLabel('コンビニで印刷する（10MBまでに小さくする）').check()
  await page.getByRole('button', { name: 'PDFを保存' }).click()
  const msg = page.locator('#pdfReadyMsg')
  await expect(msg).toContainText('ページのPDF', { timeout: 45_000 })
  const m = (await msg.textContent()).match(/（([\d.]+)(KB|MB)）/)
  expect(m, 'ファイルの大きさが出る').not.toBeNull()
  const mb = m[2] === 'MB' ? Number(m[1]) : Number(m[1]) / 1024
  expect(mb).toBeLessThanOrEqual(10)
})
