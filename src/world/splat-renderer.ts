import * as T from 'three/webgpu'
import {
  attribute,
  cameraPosition,
  cameraNear,
  cameraFar,
  viewportLinearDepth,
  positionView,
  dot,
  exp,
  float,
  dFdx,
  dFdy,
  screenSize,
  positionWorld,
  smoothstep,
  uniform,
  uv,
} from 'three/tsl'
import { lifetime, type Field, type SortRequest, type SortResult } from './gaussians'
import type { Patch } from './frontier'
import { dispose } from './land'
import { ease } from './surface'

export function gaussianMesh(field: Field, order: Uint32Array, foliage = false) {
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.BufferAttribute(field.position, 3))
  geometry.setAttribute('uv', new T.BufferAttribute(field.uv, 2))
  geometry.setAttribute('splatTint', new T.BufferAttribute(field.color, 3))
  geometry.setAttribute('splatLife', new T.BufferAttribute(field.life, 2))
  geometry.setIndex(new T.BufferAttribute(order, 1).setUsage(T.DynamicDrawUsage))

  const material = new T.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    fog: foliage,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  })
  material.forceSinglePass = true
  const fade = uniform(1),
    seconds = uniform(0),
    tint = uniform(new T.Color(0xffffff))
  const stamp = attribute('splatLife', 'vec2')
  const age = stamp.y.lessThan(0).select(float(1), stamp.y.sub(seconds).div(lifetime).clamp(0, 1))
  const distance = positionWorld.sub(cameraPosition).length()
  const visible = float(1)
    .sub(smoothstep(foliage ? 26 : 70, foliage ? 45 : 98, distance))
    .mul(smoothstep(0.45, 1.55, distance))
  // A screen-space derivative is a column of the inverse projection
  // Jacobian. det(J)/||J||F is a conservative lower bound on its smallest
  // singular value. It detects a stretched axis even if the other collapses.
  const xy = uv()
  const dx = dFdx(xy),
    dy = dFdy(xy)
  const area = dx.x.mul(dy.y).sub(dx.y.mul(dy.x)).abs()
  const norm = dot(dx, dx).add(dot(dy, dy)).max(1e-12).sqrt()
  const density = area.div(norm).mul(screenSize.y.div(720))
  const confidence = foliage ? smoothstep(1 / 27, 1 / 12, density) : smoothstep(1 / 17, 1 / 12, density)
  // EWA pixel integration with the full 2x2 covariance, including shear.
  // Fold the pixel box into the variance, then normalize the kernel energy.
  const xx = dx.x.mul(dx.x).add(dy.x.mul(dy.x)).div(12).add(1)
  const yy = dx.y.mul(dx.y).add(dy.y.mul(dy.y)).div(12).add(1)
  const off = dx.x.mul(dx.y).add(dy.x.mul(dy.y)).div(12)
  const det = xx.mul(yy).sub(off.mul(off)).max(1)
  const q = xy.x
    .mul(xy.x)
    .mul(yy)
    .add(xy.y.mul(xy.y).mul(xx))
    .sub(xy.x.mul(xy.y).mul(off).mul(2))
    .div(det)
    .max(0)
  const kernel = exp(q.mul(-0.5)).div(det.sqrt()).mul(confidence)
  material.colorNode = attribute('splatTint', 'vec3').mul(tint)
  // A normal z-test hides samples behind a wall but accepts every floating
  // fragment in front of it. Require a solid surface just behind the sample
  // too. The same viewport depth copy serves both fields during transitions.
  const viewRange = positionView.z.negate()
  const solid = viewportLinearDepth.mul(cameraFar.sub(cameraNear)).add(cameraNear)
  const gap = solid.sub(viewRange).abs().div(viewRange.max(1))
  const support = foliage ? float(1) : float(1).sub(smoothstep(0.006, 0.018, gap))
  material.opacityNode = kernel.mul(stamp.x).mul(age).mul(visible).mul(fade).mul(support)
  const mesh = new T.Mesh(geometry, material)
  mesh.renderOrder = -2
  return { mesh, fade, seconds, tint, now: field.now }
}
type Layer = ReturnType<typeof gaussianMesh>

export class GaussianLayer {
  readonly root = new T.Group()
  private current?: Layer
  private old?: Layer
  private worker?: Worker
  private version = 0
  private sorting = false
  private last = new T.Vector3()
  private direction = new T.Vector3()
  private start = 0
  private lastSort = 0
  private expireAt = Infinity
  stable = 0
  count = 0

  constructor(
    private camera: T.Camera,
    private report: (message: string) => void,
  ) {}
  private request(patches?: Patch[]) {
    this.lastSort = performance.now()
    this.camera.getWorldDirection(this.last)
    const request: SortRequest = { version: this.version, dir: this.last.toArray() }
    if (patches)
      request.scans = patches.map(({ view, id, world, points, axes, created, source }) => ({
        view,
        id,
        world,
        points,
        axes,
        created,
        source,
      }))
    this.sorting = true
    this.worker!.postMessage(request)
  }
  build(patches: Patch[], invalidated = false) {
    this.version++
    if (invalidated || !patches.length) this.clear()
    if (!patches.length) {
      this.sorting = false
      this.worker?.terminate()
      this.worker = undefined
      return
    }
    this.expireAt = Math.max(...patches.map((p) => p.created)) + lifetime * 1000
    if (!this.worker) {
      this.worker = new Worker(new URL('./atlas.worker.ts', import.meta.url), { type: 'module' })
      this.worker.onmessage = ({ data }: MessageEvent<SortResult>) => {
        if (data.version !== this.version) return
        this.sorting = false
        if (data.field) {
          if (!data.order.length) {
            this.clear()
            return
          }
          if (this.old) dispose(this.old.mesh)
          this.old = this.current
          this.current = gaussianMesh(data.field, data.order)
          this.current.fade.value = 0
          this.start = performance.now()
          this.count = data.order.length / 6
          this.stable = data.field.stable
          this.root.add(this.current.mesh)
        } else if (this.current) {
          const index = this.current.mesh.geometry.index!
          index.array.set(data.order)
          index.needsUpdate = true
        }
      }
      this.worker.onerror = () => {
        this.worker?.terminate()
        this.worker = undefined
        this.sorting = false
        this.report('Detail processing paused. The landscape is still playable.')
      }
    }
    this.request(patches)
  }
  update(enabled: boolean, dt: number, light: T.Color, patches: Patch[]) {
    this.root.visible = enabled
    if (!enabled || !this.current) return
    if (!this.sorting && this.count > this.stable && Date.now() >= this.expireAt) {
      // Drop expired triangles, including their sorting and raster costs.
      if (this.stable) this.build(patches)
      else this.clear()
      return
    }
    const now = performance.now()
    const t = Math.min(1, (now - this.start) / 480)
    const blend = t * t * (3 - 2 * t)
    this.current.fade.value = blend
    this.current.seconds.value = (Date.now() - this.current.now) / 1000
    this.current.tint.value.lerp(light, ease(dt, 0.25))
    if (this.old) {
      this.old.fade.value = 1 - blend * blend
      if (t === 1) {
        dispose(this.old.mesh)
        this.old = undefined
      }
    }
    if (!this.worker || this.sorting || !this.count || now - this.lastSort < 65) return
    this.camera.getWorldDirection(this.direction)
    if (this.last.dot(this.direction) < 0.99966) this.request()
  }
  private clear() {
    if (this.old) dispose(this.old.mesh)
    if (this.current) dispose(this.current.mesh)
    this.old = this.current = undefined
    this.stable = this.count = 0
  }
  stop() {
    this.version++
    this.worker?.terminate()
    this.clear()
    this.root.removeFromParent()
  }
}
