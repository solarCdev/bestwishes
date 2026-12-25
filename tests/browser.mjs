import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

// No writes to the live project. Keep the real transport and intercept the
// requests at the browser boundary, including a lost response during release.
process.env.VITE_SUPABASE_URL = 'https://test.invalid'
const server = await createServer({ server: { host: '127.0.0.1', port: 5193 } })
await server.listen()
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
  args: ['--enable-unsafe-swiftshader'],
})
const errors = []
async function run(mobile) {
  const width = mobile ? 360 : 760,
    height = mobile ? 700 : 490
  const page = await browser.newPage({
    viewport: { width, height },
    isMobile: mobile,
    hasTouch: mobile,
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(16000)
  const calls = []
  const state = (m) => page.waitForSelector('body[data-mode="' + m + '"]', { state: 'attached' })
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.text().includes('THREE.WebGLProgram') || m.text().includes('INVALID_OPERATION'))
      errors.push(m.text())
  })
  await page.route('https://test.invalid/**', async (route) => {
    const { operation, payload } = route.request().postDataJSON()
    calls.push({ operation, payload })
    const replies = {
      session: { session: 'test.9999999999999.token' },
      read: {
        id: crypto.randomUUID(),
        nickname: '여행자',
        content: '<img src=x onerror=alert(1)>\n행복 🌠',
      },
      submit: { id: crypto.randomUUID() },
      report: { reported: true },
    }
    const failed = operation === 'submit' && calls.filter((c) => c.operation === 'submit').length === 1
    await route.fulfill({
      json: replies[operation],
      status: failed ? 503 : 200,
      headers: { 'access-control-allow-origin': '*' },
    })
  })
  await page.addInitScript(() => {
    // Hold animation at the opening shot until a selection is made.
    const raf = window.requestAnimationFrame
    window.hold = true
    window.requestAnimationFrame = (cb) => raf((t) => cb(window.hold ? 1 : t))
    Object.defineProperty(navigator, 'share', {
      value: async (data) => {
        window.shared = data.url
      },
    })
  })
  if (mobile) {
    await page.addInitScript(() => {
      Object.defineProperty(document, 'fullscreenEnabled', { value: false })
    })
  }
  await page.goto(server.resolvedUrls.local[0])
  await page.waitForSelector('h1.show')
  assert.equal(calls.length, 0)
  const toggle = page.locator('#fullscreen')
  if (mobile) {
    assert.equal(await toggle.isVisible(), false)
  } else {
    await toggle.click()
    await page.waitForSelector('#fullscreen[aria-label="전체화면 종료"]')
    assert.ok(await page.evaluate(() => document.fullscreenElement === document.documentElement))
    await toggle.click()
    await page.waitForSelector('#fullscreen[aria-label="전체화면"]')
    assert.ok(await page.evaluate(() => !document.fullscreenElement))
    await toggle.click()
    await page.waitForSelector('#fullscreen[aria-label="전체화면 종료"]')
    await page.evaluate(() => document.exitFullscreen())
    await page.waitForSelector('#fullscreen[aria-label="전체화면"]')
  }
  await page.locator('#share').evaluate((b) => b.click())
  assert.equal(await page.evaluate(() => window.shared), server.resolvedUrls.local[0])
  const clickLantern = async () => {
    const k = Math.min(1, width / height / 0.98)
    const f = (height * 0.5) / Math.tan(((mobile ? 65 : 57) * Math.PI) / 360)
    const d = Math.cos(0.22) + 0.335 * Math.sin(0.22)
    const x = width / 2 - (0.32 * k * f) / d
    const y = height / 2 + ((0.335 * Math.cos(0.22) - Math.sin(0.22)) * f) / d
    if (mobile) await page.touchscreen.tap(x, y)
    else await page.mouse.click(x, y)
    await state('approach')
  }
  await clickLantern()
  if (mobile) {
    const cdp = await page.context().newCDPSession(page)
    for (const [type, y] of [
      ['touchStart', 450],
      ['touchMove', 380],
      ['touchEnd', 0],
    ])
      await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: y ? [{ x: 180, y }] : [] })
  } else await page.keyboard.press('ArrowRight')
  await state('fly')
  await clickLantern()
  await page.evaluate(() => (window.hold = false))
  await state('read')
  assert.match(await page.textContent('#content'), /^<img/)
  assert.equal(await page.locator('article img').count(), 0)
  await page.click('#report')
  await page.waitForSelector('#report:disabled')
  await page.click('#continue')
  await state('fly')
  await page.click('#wish')
  await state('write')
  await page.fill('#message', '🌠'.repeat(301))
  await page.click('#pack')
  assert.match(await page.textContent('#error'), /300/)
  await page.fill('#message', '행복하자 🌠')
  await page.fill('#name', '새해')
  await page.click('#mint')
  await page.click('#pack')
  await state('ready')
  assert.equal(calls.filter((c) => c.operation === 'submit').length, 0)
  await page.click('#release')
  await page.waitForSelector('#notice:not([hidden])')
  await state('ready')
  await page.click('#edit')
  await state('write')
  assert.equal(await page.inputValue('#message'), '행복하자 🌠')
  assert.equal(await page.getAttribute('#mint', 'aria-pressed'), 'true')
  await page.click('#pack')
  await state('ready')
  if (mobile) {
    const cdp = await page.context().newCDPSession(page)
    for (const [type, y] of [
      ['touchStart', 400],
      ['touchMove', 180],
      ['touchEnd', 0],
    ])
      await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: y ? [{ x: 180, y }] : [] })
  } else await page.click('#release')
  await state('release')
  await state('fly')
  const writes = calls.filter((c) => c.operation === 'submit')
  assert.equal(writes.length, 2)
  assert.deepEqual(writes[0], writes[1])
  await page.click('#wish')
  await state('write')
  await page.setViewportSize({ width: 700, height: 350 })
  await page.keyboard.press('Escape')
  await state('fly')
  await page.close()
  console.log(mobile ? 'Mobile' : 'Desktop', 'flow passed')
}
try {
  await run(false)
  await run(true)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  await server.close()
}
