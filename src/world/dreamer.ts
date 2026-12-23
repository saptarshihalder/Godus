import * as T from 'three/webgpu'
import { positionView, vec4 } from 'three/tsl'
import { catalog, pageFor, storeView } from '../storage'
import { height } from './land'
import { packedDepth } from './sculpture'
import { GaussianLayer } from './splat-renderer'
import { side as N } from './surface'
import { selectView, type Anchor, type Patch } from './frontier'
import type { Game } from './runtime'
import type { Edit } from '../model'
import {
  capacity,
  appearance,
  workingSet,
  header,
  needsCapture,
  predictPose,
  replayEdits,
  type Page,
} from './pages'

async function guide(game: Game, a: Anchor) {
  const { renderer, scene, sky } = game
  const cam = new T.PerspectiveCamera(90, 1, 0.1, 160)
  cam.position.set(a.x, a.y, a.z)
  cam.rotation.set(-0.09, a.yaw, 0, 'YXZ')
  const target = new T.RenderTarget(N, N, { type: T.UnsignedByteType, colorSpace: T.SRGBColorSpace })
  const depth = new T.RenderTarget(N, N, { type: T.UnsignedByteType })
  const material = new T.MeshBasicNodeMaterial({ fog: false })
  // Depth is data. The normal diffuse path multiplies even custom colors
  // by instanceColor, moving dark objects to a fictitious depth.
  material.fragmentNode = vec4(packedDepth(positionView.z), 1)
  const previousColor = renderer.getClearColor(new T.Color())
  const previousAlpha = renderer.getClearAlpha()
  const read = (t: T.RenderTarget) => {
    renderer.setRenderTarget(t)
    renderer.render(scene, cam)
    return renderer.readRenderTargetPixelsAsync(t, 0, 0, N, N)
  }
  const hidden = [
    sky.birds,
    sky.rain,
    sky.water,
    ...game.bodies.map((o) => o.obj),
    ...game.gaussianDecor,
    ...game.dynamic,
    game.dreamer!.layer.root,
  ]
  const prev = hidden.map((o) => o.visible)
  hidden.forEach((o) => (o.visible = false))
  let pending
  try {
    const color = read(target)
    sky.sky.visible = false
    renderer.setClearColor(0x000000, 1)
    game.sculptures.capture.value = 1
    scene.overrideMaterial = material
    pending = Promise.all([color, read(depth)])
  } finally {
    renderer.setClearColor(previousColor, previousAlpha)
    game.sculptures.capture.value = 0
    scene.overrideMaterial = null
    sky.sky.visible = true
    hidden.forEach((o, i) => (o.visible = prev[i]))
    renderer.setRenderTarget(null)
  }
  try {
    const [rgb, d] = await pending
    const pixels = new Uint8Array(N * N * 4),
      z = new Uint16Array(N * N)
    const bytes = new Uint8Array(rgb.buffer, rgb.byteOffset, rgb.byteLength),
      db = new Uint8Array(d.buffer, d.byteOffset, d.byteLength)
    for (let y = 0; y < N; y++) {
      const off = (game.gpu ? y : N - y - 1) * N * 4
      pixels.set(bytes.subarray(off, off + N * 4), y * N * 4)
      for (let x = 0; x < N; x++) z[y * N + x] = db[off + x * 4] * 256 + db[off + x * 4 + 1]
    }
    return { pixels, depth: z, matrix: cam.matrixWorld.toArray() }
  } finally {
    target.dispose()
    depth.dispose()
    material.dispose()
  }
}
type Capture = Awaited<ReturnType<typeof guide>>
type Lift = Pick<Patch, 'points' | 'axes'>
export class Dreamer {
  patches: Patch[] = []
  private pages: Page[] = []
  private loaded = false
  private busy = false
  private reading = false
  private revision = 0
  private tickAt = 0
  private next = 2
  private lastX: number
  private lastZ: number
  private vx = 0
  private vz = 0
  private prevTime = 0
  private limit = capacity(
    (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 6,
    matchMedia('(pointer:coarse)').matches,
  )
  private worker?: Worker
  private task = new AbortController()
  private idle?: number
  enabled: boolean
  layer: GaussianLayer
  constructor(private game: Game) {
    this.lastX = game.pose.x
    this.lastZ = game.pose.z
    this.layer = new GaussianLayer(game.camera, game.ui.message)
    this.layer.root.visible = this.enabled = game.world.ai
    game.scene.add(this.layer.root)
    catalog(game.world.id)
      .then((data) => {
        if (game.isDisposed) return
        this.pages = data
        this.loaded = true
      })
      .catch(() => {
        this.loaded = true
        game.ui.message('Storage unavailable · Using local detail')
      })
  }
  private cancel() {
    this.revision++
    this.task.abort()
    this.task = new AbortController()
    this.worker?.terminate()
    this.worker = undefined
    clearTimeout(this.idle)
  }
  toggle() {
    this.enabled = !this.enabled
    this.layer.root.visible = this.enabled
    this.cancel()
    if (!this.enabled) {
      this.layer.build([])
      this.patches = []
      this.game.ui.status('Gaussian detail off')
    } else {
      this.tickAt = this.next = 0
      this.game.ui.message('Gaussian scan · Using local surface depth')
    }
  }
  stop() {
    this.cancel()
    this.layer.stop()
  }
  summary() {
    return (
      this.patches.length +
      '/' +
      this.limit +
      ' resident · ' +
      this.pages.length +
      ' saved views\n' +
      this.layer.count +
      ' Gaussians · ' +
      this.layer.stable +
      ' fused'
    )
  }
  invalidate(op: Edit) {
    const changed = this.game.world.version === 3 && (op.light || op.weather || op.flood !== undefined)
    if (!changed && op.broken === undefined && !op.spawn && !op.asset) return
    this.cancel()
    // Never leave copies of removed geometry in a crossfade. Cold views
    // replay the same edit log before being paged in.
    if (changed) {
      // Retain pages for when the player returns to this lighting.
      this.patches = this.patches.filter(this.compatible)
      this.next = Math.max(this.next, this.game.time + 2.5)
      this.tickAt = 0
    }
    for (const p of this.patches) replayEdits(p, this.game.world.events)
    this.layer.build(this.patches, true)
  }
  private compatible = (p: Page) => p.appearance === appearance(this.game.world, this.game.sky.current)
  private select() {
    return workingSet(
      this.game.pose,
      this.pages.filter(this.compatible),
      new Set(this.patches.map((p) => p.id)),
      this.limit,
      this.vx,
      this.vz,
    )
  }
  private async refresh() {
    const selected = this.select()
    const version = this.revision,
      world = this.game.world
    const resident = new Map(this.patches.map((p) => [p.id, p]))
    if (selected.length === resident.size && selected.every((p) => resident.has(p.id))) return
    this.reading = true
    try {
      const result = await Promise.all(
        selected.map(({ id }) => resident.get(id) ?? pageFor(world.id, id)),
      )
      if (this.game.isDisposed || version !== this.revision) return
      this.patches = result.filter((p): p is Patch => !!p).map((p) => replayEdits(p, world.events))
      this.layer.build(this.patches)
      if (!this.busy)
        this.game.ui.status(this.patches.length + ' nearby · ' + this.pages.length + ' saved views')
    } finally {
      this.reading = false
    }
  }
  tick(dt: number) {
    const game = this.game,
      p = game.pose
    this.layer.update(this.enabled, dt, game.sky.surfaceTint, this.patches)
    if (!this.enabled || !this.loaded || game.time < this.tickAt) return
    this.tickAt = game.time + 0.35
    const elapsed = Math.max(0.1, game.time - this.prevTime)
    this.vx = (p.x - this.lastX) / elapsed
    this.vz = (p.z - this.lastZ) / elapsed
    this.lastX = p.x
    this.lastZ = p.z
    this.prevTime = game.time
    if (this.reading) return
    void this.refresh().catch(() => {
      this.tickAt = game.time + 5
    })
    if (this.busy || this.reading || game.time < this.next || !needsCapture(p, this.pages)) return
    const anchor = selectView(
      predictPose(p, this.vx, this.vz),
      this.pages.map((p) => p.view),
    )
    if (!anchor) return
    anchor.y = Math.max(anchor.y, height(game.world, anchor.x, anchor.z) + 2.6)
    this.busy = true
    this.next = game.time + 4
    const signal = this.task.signal
    this.generate(anchor, signal)
      .catch((e) => {
        if (game.isDisposed || signal.aborted) return
        console.warn('Detail capture failed', e)
        this.next = game.time + 15
        game.ui.status('Terrain ready · Retrying detail later')
      })
      .finally(() => {
        this.busy = false
        this.next = Math.max(this.next, game.time + 2)
        // Release the capture worker during long walks between scans.
        clearTimeout(this.idle)
        if (this.worker)
          this.idle = window.setTimeout(() => {
            if (!this.busy) {
              this.worker?.terminate()
              this.worker = undefined
            }
          }, 45000)
      })
  }
  private async lift(frame: Capture, signal: AbortSignal) {
    const worker = (this.worker ??= new Worker(new URL('./capture.worker.ts', import.meta.url), {
      type: 'module',
    }))
    return new Promise<Lift>((resolve, reject) => {
      let done = false
      const finish = (err?: Error, result?: Lift) => {
        if (done) return
        done = true
        clearTimeout(timeout)
        signal.removeEventListener('abort', cancel)
        worker.onmessage = worker.onerror = null
        if (err) {
          worker.terminate()
          if (worker === this.worker) this.worker = undefined
          reject(err)
        } else resolve(result!)
      }
      const cancel = () => finish(signal.reason)
      const timeout = window.setTimeout(() => finish(Error('Scan timeout')), 14000)
      signal.addEventListener('abort', cancel, { once: true })
      worker.onmessage = ({ data }) => (data.error ? finish(Error(data.error)) : finish(undefined, data))
      worker.onerror = () => finish(Error('Capture worker stopped'))
      worker.postMessage(frame, [frame.depth.buffer, frame.pixels.buffer])
    })
  }
  private async publish(p: Patch, signal: AbortSignal) {
    signal.throwIfAborted()
    this.pages = this.pages.filter((q) => q.id !== p.id).concat(header(p))
    // Invalidate any outstanding read of the previous page.
    this.revision++
    const wanted = new Set(this.select().map((q) => q.id))
    if (wanted.has(p.id)) {
      this.patches = this.patches.filter((q) => q.id !== p.id && wanted.has(q.id)).concat(p)
      this.layer.build(this.patches)
    }
    try {
      await storeView(p)
    } catch {
      this.next = Infinity
      this.game.ui.message('Storage full · Keeping current detail in memory')
    }
    signal.throwIfAborted()
  }
  private async generate(view: Anchor, signal: AbortSignal) {
    const game = this.game,
      w = game.world
    const revision = w.events.length
    game.ui.status('Scanning nearby surfaces…')
    const frame = await guide(game, view)
    signal.throwIfAborted()
    const result = await this.lift(frame, signal)
    if (!result.points.length) throw Error('Empty guide')
    await this.publish(
      {
        id: view.id,
        world: w.id,
        appearance: appearance(w, game.sky.current),
        view,
        points: result.points,
        axes: result.axes,
        source: 'local',
        revision,
        created: Date.now(),
      },
      signal,
    )
    game.ui.status(
      this.pages.length + (this.pages.length === 1 ? ' view · ' : ' views · ') + 'Local depth',
    )
  }
}
