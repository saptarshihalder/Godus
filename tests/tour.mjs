// Opt-in real-time browser soak. All actions go through ordinary game
// controls. No test-only hooks in the production renderer or storage.
import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { preview } from 'vite'
const server = await preview({
  preview: { host: '127.0.0.1', port: 4192, strictPort: true, open: false },
})
const seconds = Math.max(30, Number(process.env.SECONDS_TO_RUN || 300))
const software = process.env.SOFTWARE_GPU === '1'
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: [
    '--enable-precise-memory-info',
    '--disable-dev-shm-usage',
    ...(software
      ? [
          '--enable-unsafe-webgpu',
          '--enable-features=Vulkan',
          '--use-vulkan=swiftshader',
          '--use-angle=swiftshader',
          '--enable-unsafe-swiftshader',
        ]
      : []),
  ],
})
try {
  const page = await browser.newPage({
    viewport: software ? { width: 640, height: 390 } : { width: 1440, height: 900 },
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 240))
  })
  page.setDefaultTimeout(90000)
  await page.goto('http://127.0.0.1:4192')
  await page.locator('#explore').click()
  await page.locator('#viewport canvas').waitFor()
  await page.locator('#perf').click()
  await page.locator('#flight').click()
  await page.locator('#scan').click()
  await page.waitForFunction(() => document.querySelector('#status').textContent.includes('repairs'))
  console.log('Starting round trips with detail enabled', seconds, 'seconds')
  const report = await page.evaluate(async (seconds) => {
    const next = () => new Promise(requestAnimationFrame)
    const key = (code, down) =>
      window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code }))
    const edit = (value) => {
      const input = document.querySelector('#prompt')
      input.value = value
      document.querySelector('#send').click()
      if (input.value) throw Error('Unapplied edit ' + value)
    }
    const start = await next()
    let now = start,
      prev = start,
      lap = 0
    const frames = [],
      samples = []
    const step = async () => {
      const t = await next()
      const elapsed = t - now
      frames.push(elapsed)
      now = t
      if (t - prev >= 10000) {
        prev = t
        samples.push({
          seconds: (t - start) / 1000,
          heapMiB: performance.memory?.usedJSHeapSize / 1048576,
          stats: document.querySelector('#stats').textContent,
        })
      }
      return Math.min(0.085, elapsed / 1000)
    }
    // Carry the last frame's overshoot into the next leg. At low frame
    // rates a single extra step is enough to miss the next interaction.
    let forward = 0
    while (now - start < seconds * 1000) {
      key('ShiftLeft', true)
      key('KeyW', true)
      let broken = false,
        restored = false
      while (forward < 2.35) {
        forward += await step()
        if (!broken && forward > 1.3) {
          key('KeyE', true)
          key('KeyE', false)
          broken = true
        }
        if (!restored && forward > 1.76) {
          edit('rebuild')
          restored = true
        }
      }
      key('KeyW', false)
      edit(lap % 2 ? 'clear day' : 'rain and sunset')
      key('KeyS', true)
      while (forward > 0.001) forward -= await step()
      key('KeyS', false)
      key('ShiftLeft', false)
      lap++
    }
    frames.sort((a, b) => a - b)
    return {
      laps: lap,
      seconds: (now - start) / 1000,
      frames: frames.length,
      median: frames[Math.floor(frames.length * 0.5)],
      p95: frames[Math.floor(frames.length * 0.95)],
      samples,
    }
  }, seconds)
  await page.locator('#exit').click()
  await page.waitForFunction(() => document.querySelector('#notice').textContent.includes('Saved'))
  const saved = await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('godus')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const tx = open.result.transaction(['worlds', 'catalog'])
          const worlds = tx.objectStore('worlds').getAll(),
            pages = tx.objectStore('catalog').count()
          tx.oncomplete = () => {
            const world = worlds.result[0]
            resolve({ pose: world.pose, edits: world.events.map((e) => e.op), pages: pages.result })
            open.result.close()
          }
        }
      }),
  )
  await mkdir('artifacts', { recursive: true })
  await writeFile('artifacts/tour.json', JSON.stringify({ report, saved, errors }, null, 2))
  console.log({ ...report, samples: report.samples.slice(-1) }, saved.pose, saved.pages, 'scans')
  assert.deepEqual(errors, [])
  assert.ok(report.laps >= 1 && saved.pages > 0 && saved.pages <= 64)
  assert.equal(saved.edits.filter((e) => e.broken === true).length, report.laps)
  assert.equal(saved.edits.filter((e) => e.broken === false).length, report.laps)
  assert.ok(saved.edits.some((e) => e.weather === 'rain'))
  assert.ok(Math.hypot(saved.pose.x, saved.pose.z - 8) < 3)
  const samples = report.samples.map((s) => s.stats.match(/(\d+) chunks/)).filter(Boolean)
  assert.ok(samples.length && samples.every((m) => Number(m[1]) <= 45))
} finally {
  await browser.close()
  await server.close()
}
