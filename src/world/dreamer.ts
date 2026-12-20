import * as T from 'three/webgpu'
import { positionView, vec3 } from 'three/tsl'
import { draw } from '../api'
import { views, storeView } from '../storage'
import { height } from './land'
import { GaussianLayer } from './splat-renderer'
import { side as N } from './surface'
import { selectView, type Anchor, type Patch } from './frontier'
import type { Game } from './runtime'
import type { Edit } from '../model'

async function guide(game: Game, a: Anchor) {
  const { renderer, scene, sky } = game
  const cam = new T.PerspectiveCamera(90, 1, 0.1, 160)
  cam.position.set(a.x, a.y, a.z)
  cam.rotation.set(-0.09, a.yaw, 0, 'YXZ')
  const target = new T.RenderTarget(N, N, { type: T.UnsignedByteType, colorSpace: T.SRGBColorSpace })
  const depth = new T.RenderTarget(N, N, { type: T.UnsignedByteType })
  const material = new T.MeshBasicNodeMaterial({ fog: false })
  const code = positionView.z.negate().div(128).clamp(0,1).mul(65535).add(0.5).floor()
  const high = code.div(256).floor()
  material.colorNode = vec3(high, code.sub(high.mul(256)), 0).div(255)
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
    game.dreamer!.layer.root,
  ]
  const prev = hidden.map((o) => o.visible)
  hidden.forEach((o) => (o.visible = false))
  let pending
  try {
    const color = read(target)
    sky.sky.visible = false
    renderer.setClearColor(0x000000, 1)
    scene.overrideMaterial = material
    pending = Promise.all([color, read(depth)])
  } finally {
    renderer.setClearColor(previousColor, previousAlpha)
    scene.overrideMaterial = null
    sky.sky.visible = true
    hidden.forEach((o, i) => (o.visible = prev[i]))
    renderer.setRenderTarget(null)
  }
  try {
    const [rgb, d] = await pending
    const pixels = new ImageData(N, N),
      z = new Uint16Array(N * N)
    const bytes = new Uint8Array(rgb.buffer, rgb.byteOffset, rgb.byteLength),
      db = new Uint8Array(d.buffer, d.byteOffset, d.byteLength)
    for (let y = 0; y < N; y++) {
      const off = (game.gpu ? y : N - y - 1) * N * 4
      pixels.data.set(bytes.subarray(off, off + N * 4), y * N * 4)
      for (let x = 0; x < N; x++) z[y * N + x] = db[off + x * 4] * 256 + db[off + x * 4 + 1]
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
export class Dreamer {
  patches: Patch[] = []
  loaded = false
  busy = false
  enabled: boolean
  next = 2
  worker?: Worker
  abort = new AbortController()
  generation = 0
  layer: GaussianLayer
  constructor(private game: Game) {
    this.layer = new GaussianLayer(game.camera, game.ui.message)
    this.layer.root.visible = this.enabled = game.world.ai
    game.scene.add(this.layer.root)
    views(game.world.id)
      .then((data) => {
        if (game.isDisposed) return
        this.patches = data
        this.loaded = true
        if (this.enabled) this.layer.build(data)
      })
      .catch(() => {
        this.loaded = true
      })
  }
  toggle() {
    this.enabled = !this.enabled
    if (this.enabled) {
      if (!this.layer.count) this.layer.build(this.patches)
      this.next = 0
      if (this.patches.length >= 8) this.game.ui.status('8 saved views · Detail enabled')
      this.game.ui.message(
        this.game.world.ai
          ? 'Cloud detail enabled'
          : 'Local neural reconstruction · First use downloads up to 65 MB',
      )
    } else {
      this.generation++
      this.layer.root.visible = false
      this.game.ui.status('Neural detail off')
    }
  }
  stop() {
    this.abort.abort()
    this.worker?.terminate()
    this.layer.stop()
  }
  summary() {
    return this.patches.length + ' views · ' + this.layer.count +
      ' Gaussians · ' + this.layer.stable + ' fused'
  }
  invalidate(op: Edit) {
    if (op.broken !== undefined || op.spawn) {
      this.generation++
      const pose = this.game.pose
      const x = pose.x - 6 * Math.sin(pose.yaw), z = pose.z - 6 * Math.cos(pose.yaw)
      for (const p of this.patches) {
        for (let i = 0; i < p.points.length; i += 7) {
          const px = p.points[i], pz = p.points[i+2]
          if ((op.broken !== undefined && Math.hypot(px,pz+28) < 16) ||
              (op.spawn && Math.hypot(px-x,pz-z) < 6)) p.points[i+6] = 0
        }
        void storeView(p).catch(() => {})
      }
      this.layer.build(this.patches, true)
    }
  }
  tick(dt: number) {
    const game = this.game
    this.layer.update(this.enabled, dt, game.sky.surfaceTint, this.patches)
    if (!this.enabled || !this.loaded) return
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
    if (version !== this.generation) return
    const image = game.world.ai
      ? await draw(game.world, view.id, frame.image, this.patches[0]?.image, signal)
      : frame.image
    signal.throwIfAborted()
    if (version !== this.generation) return
    this.worker ??= new Worker(new URL('../ml/inference.ts', import.meta.url), { type: 'module' })
    const previous = this.patches.at(-1)
    const result = await new Promise<{ points: Float32Array; axes: Float32Array; repaired: number; depthInferred: boolean }>(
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
      axes: result.axes,
      created: Date.now(),
    }
    this.patches.push(p)
    this.layer.build(this.patches)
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
