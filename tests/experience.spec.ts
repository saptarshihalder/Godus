import { featured, makeWorld } from '../src/model'
import { test, expect } from '@playwright/test'
test('create, move, fly, change gravity and reload a saved world', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => {
    console.log(e.message)
    errors.push(e.message)
  })
  await page.goto('/')
  await page.getByLabel('Next world').click()
  await expect(page.locator('h1')).toHaveText('Ember Reach')
  await page.locator('#prompt').fill('An ice valley at dusk')
  await page.locator('#send').click()
  await expect(page.locator('#viewport canvas')).toBeVisible()
  await expect(page.locator('#status')).toContainText('WebGPU')
  await page.locator('#flight').click()
  await expect(page.locator('#flight')).toHaveText('Walk')
  await page.keyboard.down('w')
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
      ),
  )
  await page.keyboard.up('w')
  await page.locator('#prompt').fill('Reverse gravity and make it rain')
  await page.locator('#send').click()
  await expect(page.locator('#prompt')).toHaveValue('')
  await page.locator('#exit').click()
  await expect(page.locator('#notice')).toContainText('Saved')
  await page.reload()
  await page.locator('#library').click()
  await expect(page.locator('.resume')).toContainText('1 edit')
  const world = await page.evaluate(
    async () =>
      new Promise<any>((ok) => {
        const db = indexedDB.open('godus')
        db.onsuccess = () => {
          const r = db.result.transaction('worlds').objectStore('worlds').getAll()
          r.onsuccess = () => ok(r.result[0])
        }
      }),
  )
  expect(world.pose.z).toBeLessThan(8)
  expect(world.events[0].op).toEqual({ gravity: 'reverse', weather: 'rain' })
  await page.locator('.resume').click()
  await expect(page.locator('#flight')).toHaveText('Walk')
  await page.locator('#exit').click()
  expect(errors).toEqual([])
})
test('touch layout and gallery', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.getByLabel('Moonveil').click()
  await expect(page.locator('h1')).toHaveText('Moonveil')
  await page.locator('#shuffle').click()
  await expect(page.locator('#prompt')).not.toHaveValue('')
  await page.locator('#help').click()
  await expect(page.getByRole('dialog')).toBeVisible()
})

test('WebGPU draws a fused ellipse from saved scans and hides it on toggle', async ({ page }) => {
  const world = makeWorld('saved scan', featured[0].design, true)
  world.pose = { x: 0, y: 28, z: 8, yaw: 0, pitch: 0, fly: true }
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await page.locator('#explore').waitFor()
  await page.evaluate(
    (w) =>
      new Promise<void>((resolve, reject) => {
        const db = indexedDB.open('godus')
        db.onsuccess = () => {
          const tx = db.result.transaction(['worlds', 'views'], 'readwrite')
          tx.objectStore('worlds').put(w)
          for (let i = 0; i < 8; i++) {
            tx.objectStore('views').put({
              id: String(i),
              world: w.id,
              created: Date.now() - 300000,
              image: '',
              view: { id: String(i), x: i * 2, y: 28, z: 8, yaw: 0 },
              // A narrow ellipse beside a pathologically magnified sample.
              points: new Float32Array([0, 28, 4, 1, 0, 1, 0.5, 0.53, 28, 4, 1, 0, 1, 0.5]),
              axes: new Float32Array([0.082, 0, 0, 0, 0.018, 0, 0.39, 0, 0, 0, 0.32, 0]),
            })
          }
          tx.oncomplete = () => {
            db.result.close()
            resolve()
          }
          tx.onerror = () => reject(tx.error)
        }
        db.onerror = () => reject(db.error)
      }),
    world,
  )
  await page.locator('#library').click()
  await page.locator('.resume').click()
  await expect(page.locator('#status')).toContainText('WebGPU')
  await page.addStyleTag({ content: '#aim { display:none }' })
  const measure = async () => {
    const image = await page.screenshot({ clip: { x: 350, y: 180, width: 180, height: 180 } })
    const result = await page.evaluate(async (data) => {
      const bitmap = await createImageBitmap(await (await fetch('data:image/png;base64,' + data)).blob())
      const ctx = new OffscreenCanvas(180, 180).getContext('2d')!
      ctx.drawImage(bitmap, 0, 0)
      const pixels = ctx.getImageData(0, 0, 180, 180).data
      const pink = (x: number, y: number) => {
        const i = (y * 180 + x) * 4
        return pixels[i] > 170 && pixels[i + 1] < 145 && pixels[i + 2] > 170
      }
      let width = 0,
        height = 0
      for (let i = 0; i < 180; i++) {
        if (pink(i, 90)) width++
        if (pink(90, i)) height++
      }
      return { aspect: width - height, oversized: pink(144, 90), width, height }
    }, image.toString('base64'))
    console.log('Projected Gaussian', result)
    return result
  }
  await expect.poll(async () => (await measure()).aspect, { timeout: 45000 }).toBeGreaterThan(6)
  expect((await measure()).oversized).toBe(false)
  // Approach the ellipse until its projected axes are too large to trust.
  // Drive via keyboard events, matching the simulation's capped timestep.
  await page.evaluate(async () => {
    const frame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve))
    let last = await frame(),
      elapsed = 0
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }))
    while (elapsed < 205) {
      const now = await frame()
      elapsed += Math.min(85, now - last)
      last = now
    }
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' }))
  })
  await expect.poll(async () => (await measure()).width).toBe(0)
  await page.locator('#scan').click()
  await expect.poll(async () => (await measure()).aspect).toBeLessThan(3)
  expect(errors).toEqual([])
})

test('a fresh WebGPU scan saves sub-pixel surface frames even without remote depth', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.text().includes('Generation stopped')) console.log(m.text())
  })
  // Exercise normal guide-depth fallback with the real bundled repair model.
  await page.route('https://huggingface.co/**', (r) => r.abort('internetdisconnected'))
  await page.goto('/')
  await page.locator('#explore').click()
  await expect(page.locator('#status')).toContainText('WebGPU')
  await page.locator('#scan').click()
  const getScan = () =>
    page.evaluate(
      () =>
        new Promise<number[]>((resolve, reject) => {
          const db = indexedDB.open('godus')
          db.onsuccess = () => {
            const request = db.result.transaction('views').objectStore('views').openCursor()
            request.onsuccess = () => {
              const p = request.result?.value
              db.result.close()
              if (!p) return resolve([])
              const axes: Float32Array = p.axes
              let tilted = 0
              for (let i = 0; i < axes.length; i += 6) if (Math.abs(axes[i + 2]) > 0.005) tilted++
              resolve([
                p.points.length / 7,
                axes.length / 6,
                tilted,
                Number(axes.every(Number.isFinite)),
              ])
            }
            request.onerror = () => reject(request.error)
          }
          db.onerror = () => reject(db.error)
        }),
    )
  await expect.poll(getScan, { timeout: 75000 }).toHaveLength(4)
  // The analytic pass comes first. The network later replaces the same id.
  await expect(page.locator('#status')).toContainText('repairs', { timeout: 75000 })
  await page.locator('#scan').click()
  const [count, frames, tilted, finite] = await getScan()
  console.log('Scan sample count, tangent frames, sloped frames', count, frames, tilted)
  expect(count).toBeGreaterThan(500)
  expect(frames).toEqual(count)
  expect(tilted).toBeGreaterThan(50)
  expect(finite).toEqual(1)
  expect(errors).toEqual([])
})

test('stalled verification can be cancelled into a playable local world with immediate edits', async ({
  page,
}) => {
  await page.route('**/api/config', (route) => route.fulfill({ json: { live: true, site: 'test' } }))
  let release!: () => void
  const held = new Promise<void>((r) => (release = r))
  const calls: string[] = []
  page.on('request', (req) => {
    const path = new URL(req.url()).pathname
    if (path.startsWith('/api/') && path !== '/api/config') calls.push(path)
  })
  await page.route('https://challenges.cloudflare.com/**', async (route) => {
    await held
    await route.abort().catch(() => {})
  })
  await page.goto('/')
  await page.locator('#prompt').fill('An alpine observatory surrounded by snowy pine trees at sunset')
  await page.locator('#send').click()
  await page.locator('#localNow').click()
  release()
  await expect(page.locator('#worldName')).toHaveText('Alpine Observatory')
  await expect(page.locator('#status')).toContainText('Local world')
  await page.locator('#prompt').fill('Destroy the landmark')
  await page.locator('#send').click()
  await expect(page.locator('#prompt')).toHaveValue('')
  await page.locator('#prompt').fill('Rebuild')
  await page.locator('#send').click()
  await expect(page.locator('#prompt')).toHaveValue('')
  expect(calls).toEqual([])
})
