import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { launch } from './harness.js'
const app = await launch()
let browser
try {
  browser = await chromium.launch()
  const problems = []
  async function open(url, width = 1280) {
    const p = await browser.newPage({ viewport: { width, height: 900 } })
    p.on('pageerror', (e) => problems.push(e.message))
    p.setDefaultTimeout(6500)
    await p.goto(url)
    return p
  }
  async function inspect(p, screenshot = false) {
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    assert.deepEqual(problems, [])
    if (screenshot && process.env.CAPTURE === '1') await p.screenshot({ path: 'docs/preview.png' })
  }
  const p = await open(app.url)
  await p.waitForSelector('#create')
  await p.fill('[name=title]', '웹 기초 확인 시험')
  await p.fill('[name=names]', '참가자 A\n참가자 B')
  await inspect(p, true)
  await p.click('#create button')
  const link = await p.locator('a.btn').first().getAttribute('href')
  const mobile = await open(link, 390)
  await mobile.waitForSelector('#answers')
  await mobile.fill('textarea', 'url')
  await mobile.locator('input[value="p"]').check()
  await inspect(mobile)
  await mobile.click('#answers button')
  await mobile.waitForSelector('#refresh')
  await p.click('#release')
  await mobile.click('#refresh')
  await mobile.getByText('10 / 10점', { exact: true }).waitFor()
  await inspect(mobile)
  console.log('Browser workflow passed')
} finally {
  await browser?.close()
  await app.close()
}
