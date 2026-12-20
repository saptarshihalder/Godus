import * as T from 'three/webgpu'
import { positionView } from 'three/tsl'
import { draw } from '../api'
import { views, storeView } from '../storage'
import { height, dispose } from './land'
import { selectView, confirm, type Anchor, type Patch } from './frontier'
import type { Game } from './runtime'
import type { Edit } from '../model'

const N = 512
async function guide(game: Game, a: Anchor) {
  const { renderer, scene, sky } = game
  const cam = new T.PerspectiveCamera(90, 1, 0.1, 160)
  cam.position.set(a.x, a.y, a.z)
  cam.rotation.set(-0.09, a.yaw, 0, 'YXZ')
  const target = new T.RenderTarget(N, N, { type: T.UnsignedByteType, colorSpace: T.SRGBColorSpace })
  const depth = new T.RenderTarget(N, N, { type: T.UnsignedByteType })
  const material = new T.MeshBasicNodeMaterial({ fog: false })
  material.colorNode = positionView.z.negate().div(128)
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
    ...Array.from(game.dreamer?.meshes.values() ?? []),
  ]
  const prev = hidden.map((o) => o.visible)
  hidden.forEach((o) => (o.visible = false))
  let pending
  try {
    const color = read(target)
    sky.sky.visible = false
    scene.overrideMaterial = material
    pending = Promise.all([color, read(depth)])
  } finally {
    scene.overrideMaterial = null
    sky.sky.visible = true
    hidden.forEach((o, i) => (o.visible = prev[i]))
    renderer.setRenderTarget(null)
  }
  try {
    const [rgb, d] = await pending
    const pixels = new ImageData(N, N),
      z = new Uint8Array(N * N)
    const bytes = new Uint8Array(rgb.buffer, rgb.byteOffset, rgb.byteLength),
      db = new Uint8Array(d.buffer, d.byteOffset, d.byteLength)
    for (let y = 0; y < N; y++) {
      const off = (game.gpu ? y : N - y - 1) * N * 4
      pixels.data.set(bytes.subarray(off, off + N * 4), y * N * 4)
      for (let x = 0; x < N; x++) z[y * N + x] = db[off + x * 4]
    }
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = N
    canvas.getContext('2d')!.putImageData(pixels, 0, 0)
    return {
      image: canvas.toDataURL('image/jpeg', 0.88).split(',')[1],
      z,
      matrix: cam.matrixWorld.toArray(),
    }
  } finally {
    target.dispose()
    depth.dispose()
    material.dispose()
  }
}
function splats(p: Patch, confirmed: boolean) {
  const material = new T.MeshBasicMaterial({
    transparent: true,
    opacity: confirmed ? 0.93 : 0.67,
    side: T.DoubleSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  })
  const el = document.createElement('canvas')
  el.width = el.height = 32
  const ctx = el.getContext('2d')!,
    fade = ctx.createRadialGradient(16, 16, 0, 16, 16, 16)
  fade.addColorStop(0, 'white')
  fade.addColorStop(0.42, '#ffffffcc')
  fade.addColorStop(1, '#ffffff00')
  ctx.fillStyle = fade
  ctx.fillRect(0, 0, 32, 32)
  material.map = new T.CanvasTexture(el)
  const mesh = new T.InstancedMesh(new T.PlaneGeometry(), material, p.points.length / 7)
  const transform = new T.Object3D(),
    color = new T.Color()
  transform.rotation.set(-0.09, p.view.yaw, 0, 'YXZ')
  const pts = p.points
  let n = 0
  for (let i = 0; i < pts.length; i += 7) {
    if (Boolean(p.confirmed[i / 7]) !== confirmed) continue
    transform.position.fromArray(pts, i)
    transform.scale.setScalar(Math.abs(pts[i + 6]))
    transform.updateMatrix()
    mesh.setMatrixAt(n, transform.matrix)
    mesh.setColorAt(n++, color.fromArray(pts, i + 3).convertSRGBToLinear())
  }
  mesh.count = n
  mesh.computeBoundingSphere()
  return mesh
}
export class Dreamer {
  patches: Patch[] = []
  loaded = false
  busy = false
  enabled: boolean
  next = 2
  worker?: Worker
  abort = new AbortController()
  generation = 0
  meshes = new Map<Patch, T.Group>()
  constructor(private game: Game) {
    this.enabled = game.world.ai
    views(game.world.id)
      .then((data) => {
        if (game.isDisposed) return
        this.patches = data
        this.loaded = true
        if (this.enabled) for (const p of data) this.paint(p)
      })
      .catch(() => {
        this.loaded = true
      })
  }
  toggle() {
    this.enabled = !this.enabled
    if (this.enabled) {
      for (const p of this.patches) if (!this.meshes.has(p)) this.paint(p)
      this.next = 0
      if (this.patches.length >= 8) this.game.ui.status(this.summary())
      this.game.ui.message(
        this.game.world.ai
          ? 'Cloud detail enabled'
          : 'Local neural reconstruction · First use downloads up to 65 MB',
      )
    } else {
      this.generation++
      this.meshes.forEach((g) => (g.visible = false))
      this.game.ui.status('Neural detail off')
    }
  }
  stop() {
    this.abort.abort()
    this.worker?.terminate()
  }
  summary() {
    return (
      this.patches.length +
      ' views · ' +
      this.patches.reduce((n, p) => n + p.confirmed.reduce((a, b) => a + b, 0), 0) +
      ' stable splats'
    )
  }
  invalidate(op: Edit) {
    if (op.broken !== undefined || op.spawn) {
      this.generation++
      for (const p of this.patches) {
        const node = this.meshes.get(p)
        // Geometry edits invalidate projections near the modified landmark.
        const pose = this.game.pose
        const x = op.spawn ? pose.x - 6 * Math.sin(pose.yaw) : 0,
          z = op.spawn ? pose.z - 6 * Math.cos(pose.yaw) : -28
        for (let i = 0; i < p.points.length; i += 7)
          if (Math.hypot(p.points[i] - x, p.points[i + 2] - z) < (op.spawn ? 5 : 14)) p.points[i + 6] = 0
        if (node) this.paint(p)
        void storeView(p).catch(() => {})
      }
    }
  }
  paint(p: Patch) {
    const old = this.meshes.get(p)
    if (old) dispose(old)
    const g = new T.Group()
    g.add(splats(p, false), splats(p, true))
    g.visible = this.enabled
    this.meshes.set(p, g)
    this.game.scene.add(g)
  }
  tick() {
    const game = this.game
    if (!this.enabled || !this.loaded) return
    for (const [p, g] of this.meshes) {
      g.visible = Math.hypot(game.pose.x - p.view.x, game.pose.z - p.view.z) < 95
      const provisional = g.children[0] as T.Mesh<T.PlaneGeometry, T.MeshBasicMaterial>
      provisional.material.opacity = 0.67 * Math.max(0, 1 - (Date.now() - p.created) / 180000)
    }
    if (this.busy || this.next > game.time || this.patches.length >= 8) return
    this.next = game.time + 4
    const a = selectView(
      game.pose,
      this.patches.map((p) => p.view),
    )
    if (!a) return
    a.y = Math.max(a.y, height(game.world, a.x, a.z) + 2.6)
    this.busy = true
    this.generate(a)
      .catch((e) => {
        if (game.isDisposed) return
        console.warn('Generation stopped', e)
        this.next = Infinity
        game.ui.status('Terrain ready · Detail paused')
        game.ui.message('Live detail unavailable. You can keep exploring.')
      })
      .finally(() => {
        this.busy = false
      })
  }
  async generate(view: Anchor) {
    const game = this.game,
      version = this.generation,
      signal = this.abort.signal
    game.ui.status(
      (game.world.ai ? 'Imagining view ' : 'Scanning view ') + (this.patches.length + 1) + ' / 8',
    )
    const frame = await guide(game, view)
    signal.throwIfAborted()
    const image = game.world.ai
      ? await draw(game.world, view.id, frame.image, this.patches[0]?.image, signal)
      : frame.image
    signal.throwIfAborted()
    this.worker ??= new Worker(new URL('../ml/inference.ts', import.meta.url), { type: 'module' })
    const previous = this.patches.at(-1)
    const result = await new Promise<{ points: Float32Array; repaired: number; depthInferred: boolean }>(
      (resolve, reject) => {
        const worker = this.worker!
        worker.onmessage = (e) => (e.data.error ? reject(new Error(e.data.error)) : resolve(e.data))
        worker.onerror = reject
        signal.addEventListener('abort', () => reject(signal.reason), { once: true })
        worker.postMessage(
          {
            image,
            depth: frame.z,
            matrix: frame.matrix,
            previous: previous?.points,
            previousView: previous?.view,
            view,
            local: !game.world.ai,
          },
          [frame.z.buffer],
        )
      },
    )
    if (game.isDisposed || version !== this.generation) return
    const { points } = result
    if (!points.length) throw new Error('Empty depth buffer')
    const p: Patch = {
      id: view.id,
      world: game.world.id,
      view,
      image,
      points,
      confirmed: new Uint8Array(points.length / 7),
      created: Date.now(),
    }
    for (const old of this.patches) {
      confirm(old, p)
      this.paint(old)
      void storeView(old).catch(() => {})
    }
    this.patches.push(p)
    this.paint(p)
    await storeView(p)
    game.ui.status(
      this.patches.length +
        (this.patches.length === 1 ? ' view · ' : ' views · ') +
        result.repaired +
        ' repairs · ' +
        (result.depthInferred ? 'AI depth' : 'Guide depth'),
    )
  }
}
