import { height as elevation } from '../src/world/land'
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
  world.version = 2 // A saved, pre-illustration scan must keep its original supporting geometry.
  // The camera looks down at a solid plank. Only surface-backed samples
  // should survive, even if many cameras agree on the same bad position.
  const y = elevation(world, 0, 7.5) + 0.043
  world.pose = { x: 0, y: y + 4, z: 7.5 + 4 / Math.tan(1.53), yaw: 0, pitch: -1.53, fly: true }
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
          const y = w.pose!.y - 4
          for (let i = 0; i < 8; i++) {
            tx.objectStore('views').put({
              id: String(i),
              world: w.id,
              created: Date.now() - 300000,
              image: '',
              view: { id: String(i), x: i * 2, y: 28, z: 8, yaw: 0 },
              // A narrow ellipse beside a pathologically magnified sample.
              points: new Float32Array([
                0,
                y,
                7.5,
                1,
                0,
                1,
                0.5,
                0.53,
                y,
                7.5,
                1,
                0,
                1,
                0.5,
                -0.26,
                y + 2,
                7.5 + 2 / Math.tan(1.53),
                1,
                0,
                1,
                0.5,
              ]),
              axes: new Float32Array([
                0.082, 0, 0, 0, 0, 0.018, 0.39, 0, 0, 0, 0, 0.32, 0.04, 0, 0, 0, 0, 0.016,
              ]),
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
      // The center moves off the middle row during descent. Search the
      // whole crop so that camera motion alone cannot make this test pass.
      let count = 0,
        oversized = false,
        floating = false
      for (let y = 0; y < 180; y++)
        for (let x = 0; x < 180; x++)
          if (pink(x, y)) {
            count++
            if (x > 120) oversized = true
            if (x < 60) floating = true
          }
      return { aspect: width - height, oversized, floating, width, height, count }
    }, image.toString('base64'))
    console.log('Projected Gaussian', result)
    return result
  }
  await expect.poll(async () => (await measure()).aspect, { timeout: 45000 }).toBeGreaterThan(6)
  expect(await measure()).toMatchObject({ oversized: false, floating: false })
  await page.locator('#scan').click()
  await expect.poll(async () => (await measure()).count).toBe(0)
  await page.locator('#scan').click()
  await expect.poll(async () => (await measure()).aspect).toBeGreaterThan(6)
  // Approach the ellipse until its projected axes are too large to trust.
  // Drive via keyboard events, matching the simulation's capped timestep.
  await page.evaluate(async () => {
    const frame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve))
    let last = await frame(),
      elapsed = 0
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyQ' }))
    while (elapsed < 205) {
      const now = await frame()
      elapsed += Math.min(85, now - last)
      last = now
    }
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyQ' }))
  })
  await expect.poll(async () => (await measure()).count).toBe(0)
  expect(errors).toEqual([])
})

test('a fresh WebGPU scan saves sub-pixel surface frames without a model download', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.text().includes('Generation stopped')) console.log(m.text())
  })
  const forbidden: string[] = []
  page.on('request', (req) => {
    if (/huggingface|\.onnx|\/runtime\/|\/api\/generate/.test(req.url())) forbidden.push(req.url())
  })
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
              // The first bridge has empty air above its center. A diffuse tint
              // applied to packed depth moves distant instanced meshes into it.
              let ghosts = 0
              const points: Float32Array = p.points
              for (let i = 0; i < points.length; i += 7) {
                if (
                  Math.abs(points[i]) < 1 &&
                  points[i + 1] > 4 &&
                  points[i + 2] > -14 &&
                  points[i + 2] < 4
                )
                  ghosts++
              }
              let tilted = 0
              for (let i = 0; i < axes.length; i += 6) if (Math.abs(axes[i + 2]) > 0.005) tilted++
              resolve([
                p.points.length / 7,
                axes.length / 6,
                tilted,
                Number(axes.every(Number.isFinite)),
                ghosts,
              ])
            }
            request.onerror = () => reject(request.error)
          }
          db.onerror = () => reject(db.error)
        }),
    )
  await expect.poll(getScan, { timeout: 75000 }).toHaveLength(5)
  expect(forbidden).toEqual([])
  await expect(page.locator('#status')).toContainText('Local depth', { timeout: 75000 })
  await page.locator('#scan').click()
  const [count, frames, tilted, finite, ghosts] = await getScan()
  console.log('Scan sample count, tangent frames, sloped frames', count, frames, tilted)
  expect(count).toBeGreaterThan(500)
  expect(frames).toEqual(count)
  expect(tilted).toBeGreaterThan(50)
  expect(finite).toEqual(1)
  expect(ghosts).toEqual(0)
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

test('mist at dusk preserves dark beams and lit windows on the tower at phone size', async ({
  page,
}) => {
  await page.setViewportSize({ width: 460, height: 872 })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/?scene=bazaar')
  await expect(page.locator('#viewport canvas')).toBeVisible()
  await expect(page.locator('#worldName')).toHaveText('Kala Bazaar')
  await expect(page.locator('#status')).toContainText('WebGPU')
  // Sample the actual facade and belfry. The previous exponential fog
  // left nearly every pixel in this crop a similar shade of pale grey.
  const image = await page.screenshot({ clip: { x: 150, y: 265, width: 105, height: 148 } })
  const tones = await page.evaluate(async (data) => {
    const bitmap = await createImageBitmap(await (await fetch('data:image/png;base64,' + data)).blob())
    const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!
    ctx.drawImage(bitmap, 0, 0)
    const pixels = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data
    let dark = 0,
      glow = 0
    for (let i = 0; i < pixels.length; i += 4) {
      const [r, g, b] = [pixels[i], pixels[i + 1], pixels[i + 2]]
      if (r < 115 && g < 95 && b < 95) dark++
      if (r > 190 && g > 96 && r > b + 87) glow++
    }
    return { dark, glow }
  }, image.toString('base64'))
  expect(tones.dark).toBeGreaterThan(2000)
  expect(tones.glow).toBeGreaterThan(15)
  expect(errors).toEqual([])
})

test('custom prompt creates and persists a tunnel and an extra structure on WebGPU', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await page.locator('#prompt').fill('A tunnel in Chinsurah')
  await page.locator('#send').click()
  await expect(page.locator('#status')).toContainText('WebGPU')
  await page.locator('#prompt').fill('Add a windmill')
  await page.locator('#send').click()
  await expect(page.locator('#prompt')).toHaveValue('')
  await page.locator('#exit').click()
  await expect(page.locator('#notice')).toContainText('Saved')
  const w = await page.evaluate(
    () =>
      new Promise<any>((resolve, reject) => {
        const request = indexedDB.open('godus')
        request.onsuccess = () => {
          const rows = request.result.transaction('worlds').objectStore('worlds').getAll()
          rows.onsuccess = () => resolve(rows.result[0])
          rows.onerror = () => reject(rows.error)
        }
      }),
  )
  expect(w.atlas.subjects).toEqual(['tunnel'])
  expect(w.atlas.terrain.id).toBe('river town')
  expect(w.events[0].op.asset).toBe('windmill')
  expect(errors).toEqual([])
})

test('an imported notebook plan starts locally without initiating cloud inference', async ({ page }) => {
  const calls: string[] = []
  page.on('request', (request) => {
    if (request.method() === 'POST') calls.push(request.url())
  })
  const packet = {
    prompt: 'একটি আশ্রয়',
    design: { ...featured[0].design, name: 'Glacial refuge', cues: ['ice tunnel', 'snowfield'] },
  }
  await page.goto('/#plan=' + encodeURIComponent(JSON.stringify(packet)))
  await expect(page.locator('#worldName')).toHaveText('Glacial refuge')
  await expect(page.locator('#status')).toContainText('Local world')
  expect(new URL(page.url()).hash).toBe('')
  expect(calls).toEqual([])
})

test('private EKA-1 pairing requires a click and expires on reload', async ({ page }) => {
  const key = '1'.repeat(64)
  const calls: string[] = []
  await page.route('**/api/eka/**', (route) => {
    const req = route.request()
    expect(req.headers().authorization).toBe('Bearer ' + key)
    calls.push(new URL(req.url()).pathname)
    return route.fulfill({ json: { connected: true } })
  })
  await page.goto('/#eka=' + key)
  await expect(page.getByRole('button', { name: 'Connect for this tab' })).toBeVisible()
  expect(new URL(page.url()).hash).toBe('')
  expect(calls).toEqual([])
  await page.getByRole('button', { name: 'Connect for this tab' }).click()
  await expect(page.locator('#connection')).toBeVisible()
  expect(calls).toEqual(['/api/eka/ready'])
  await page.reload()
  await expect(page.locator('#connection')).toBeHidden()
  expect(calls).toHaveLength(1)
})

test('direct Hugging Face pairing checks the Space and uses its world plan', async ({ page }) => {
  const requests: string[] = []
  const headers = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'content-type',
    'access-control-allow-methods': 'POST,GET,OPTIONS',
  }
  await page.route('https://sample-godus.hf.space/**', (route) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    const path = new URL(req.url()).pathname
    requests.push(path)
    expect(req.headers().authorization).toBeUndefined()
    if (path === '/gradio_api/info')
      return route.fulfill({ headers, json: { named_endpoints: { '/plan': {} } } })
    if (path === '/gradio_api/call/plan') return route.fulfill({ headers, json: { event_id: 'id' } })
    return route.fulfill({
      headers,
      contentType: 'text/event-stream',
      body:
        'event: complete\ndata: ' +
        JSON.stringify([
          JSON.stringify({ ...featured[0].design, name: 'EKA wetland', cues: ['lighthouse', 'delta'] }),
        ]) +
        '\n\n',
    })
  })
  await page.goto('/#hf=sample-godus.hf.space')
  await expect(page.locator('#panel')).toContainText('sample-godus.hf.space')
  expect(requests).toEqual([])
  await page.getByRole('button', { name: 'Connect for this tab' }).click()
  await expect(page.locator('#connection')).toBeVisible()
  await page.locator('#prompt').fill('Unfamiliar shore')
  await page.locator('#send').click()
  await expect(page.locator('#worldName')).toHaveText('EKA wetland')
  expect(requests).toEqual(['/gradio_api/info', '/gradio_api/call/plan', '/gradio_api/call/plan/id'])
})
