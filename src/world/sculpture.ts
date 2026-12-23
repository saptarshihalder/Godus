import * as T from 'three/webgpu'
import {
  Fn,
  Loop,
  Break,
  If,
  cameraPosition,
  cameraViewMatrix,
  cameraNear,
  cameraFar,
  modelWorldMatrix,
  modelWorldMatrixInverse,
  positionGeometry,
  varying,
  uniform,
  vec2,
  vec3,
  vec4,
  float,
  min,
  max,
  dot,
  sin,
  cos,
  reflect,
  mix,
  smoothstep,
  viewZToPerspectiveDepth,
  depth,
} from 'three/tsl'
import type { World } from '../model'
import type { Paint } from './paint'
import { height } from './land'

type V = T.Node<'vec3'>
type F = T.Node<'float'>

// Real hit depth for both the hardware z-buffer and the off-axis RGB-D pass.
export function packedDepth(viewZ: F) {
  const code = viewZ.negate().div(128).clamp(0, 1).mul(65535).add(0.5).floor()
  const high = code.div(256).floor()
  return vec3(high, code.sub(high.mul(256)), 0).div(255)
}

type Shape = 'lamp' | 'carving' | 'braid' | 'ring' | 'dome'
function field(p: V, shape: Shape) {
  if (shape === 'lamp') {
    // A continuous stone shaft, stepped collar, curved eaves and a glass
    // lamp. The profile is symmetric, so one ray loop suffices for all.
    const r = p.xz.length()
    const band = (y: number, width: number, h: number) => max(r.sub(width), p.y.sub(y).abs().sub(h))
    const shaft = band(-0.64, 0.19, 0.92)
    const base = min(band(-1.61, 0.42, 0.16), band(-1.43, 0.32, 0.094))
    const cap = min(band(0.28, 0.48, 0.094), band(0.16, 0.31, 0.084))
    const glass = vec3(p.x, p.y.sub(0.69).mul(0.8), p.z).length().sub(0.31)
    const eaves = max(
      r.sub(0.617),
      p.y.sub(1.07).sub(float(0.55).sub(r).max(0).pow(2).mul(1.31)).abs().sub(0.088),
    )
    return min(min(base, shaft), min(min(glass, cap), eaves)).mul(0.56)
  }
  if (shape === 'carving') {
    // Rounded basalt pierced through both faces. The chamfer on the
    // opening and the recessed inlay survive even at oblique angles.
    const q = p.abs().sub(vec3(0.74, 1.96, 0.32))
    const slab = q
      .max(0)
      .length()
      .add(min(max(q.x, max(q.y, q.z)), 0))
      .sub(0.13)
    const radius = vec2(p.x, p.y.sub(0.85)).length()
    const hole = float(0.39)
      .add(smoothstep(0.25, 0.45, p.z.abs()).mul(0.076))
      .sub(radius)
    const groove = vec2(radius.sub(0.644), p.z.abs().sub(0.46)).length().sub(0.047)
    return max(slab, max(hole, groove.negate())).mul(0.87)
  }
  if (shape === 'ring') {
    // A continuous bullnose around the segmented keystones.
    const profile = vec2(p.xy.length().sub(9.82), p.z)
    return profile.length().sub(0.23)
  }
  if (shape === 'dome') return max(p.length().sub(6.76), p.y.negate())
  // Two entwined arches. Fold the two sides into one conservative distance
  // estimate. A varying width and circular section keep the tips continuous.
  const y = p.y.clamp(-1.65, 1.65)
  const a = y.mul(1.72)
  const offset = vec2(cos(a), sin(a)).mul(cos(y.mul(0.95)).mul(0.72))
  const dy = p.y.sub(y)
  const arms = min(vec3(p.xz.sub(offset), dy).length(), vec3(p.xz.add(offset), dy).length())
    .sub(cos(y.mul(3.8)).mul(0.038).add(0.175))
    .mul(0.52)
  const pearl = p.length().sub(0.32)
  const base = max(p.xz.length().sub(0.71), p.y.add(1.94).abs().sub(0.23))
  return min(arms, min(pearl, base))
}

function trace(
  shape: Shape,
  half: T.Vector3,
  capture: ReturnType<typeof captureFlag>,
  tint: ReturnType<typeof skyTint>,
  shadowSteps: ReturnType<typeof quality>,
  paint?: Paint,
) {
  const m = new T.MeshBasicNodeMaterial({ side: T.BackSide, fog: false })
  m.allowOverride = false
  const box = uniform(half)
  const origin = varying(modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz)
  const ray = varying(positionGeometry.sub(origin))
  const map = (p: V) => field(p, shape)
  m.colorNode = Fn(() => {
    const dir = ray.normalize().toVar()
    // The back of the bounding box supplies an exit point, including when
    // flying inside. Intersect all three slab pairs for the entry point.
    const inv = dir.sign().div(dir.abs().max(0.000001))
    const lo = box.negate().sub(origin).mul(inv)
    const hi = box.sub(origin).mul(inv)
    const start = min(lo, hi)
    const entry = max(max(start.x, start.y), max(start.z, 0.092))
    const end = ray.length()
    const t = entry.toVar()
    const epsilon = t.mul(0.0004).clamp(0.001, 0.016).toVar()
    const hit = float(0).toVar()
    Loop(shape === 'braid' || shape === 'lamp' ? 52 : 30, () => {
      const d = map(origin.add(dir.mul(t)))
        .abs()
        .toVar()
      If(d.lessThan(epsilon), () => {
        hit.assign(1)
        Break()
      })
      t.addAssign(d)
      If(t.greaterThan(end), () => {
        Break()
      })
    })
    hit.lessThan(0.5).discard()
    const p = origin.add(dir.mul(t)).toVar()
    const viewZ = cameraViewMatrix.mul(modelWorldMatrix).mul(vec4(p, 1)).z
    depth.assign(viewZToPerspectiveDepth(viewZ, cameraNear, cameraFar)).toStack()

    // Tetrahedral gradient gives a continuous surface normal with four taps.
    const a = vec3(1, -1, -1),
      b = vec3(-1, -1, 1),
      c = vec3(-1, 1, -1),
      d = vec3(1, 1, 1)
    const tap = (u: V) => u.mul(map(p.add(u.mul(0.004))))
    const n = tap(a).add(tap(b)).add(tap(c)).add(tap(d)).normalize().toVar()
    const light = paint?.sun ?? vec3(-0.68, 0.65, 0.38).normalize()
    const origin2 = p.add(n.mul(0.024))
    const distance = float(0.055).toVar(),
      visibility = float(1).toVar()
    If(dot(n, light).greaterThan(0).and(shadowSteps.greaterThan(0)), () => {
      Loop(8, () => {
        const h = map(origin2.add(light.mul(distance))).toVar()
        visibility.assign(min(visibility, h.mul(9).div(distance).clamp(0, 1)))
        distance.addAssign(h.max(0.022))
        If(distance.greaterThan(2.6).or(visibility.lessThan(0.02)), () => {
          Break()
        })
      })
    })
    const energy = dot(n, light).max(0).mul(visibility)
    const diffuse = paint
      ? smoothstep(0.15, 0.175, energy)
          .mul(0.42)
          .add(smoothstep(0.62, 0.655, energy).mul(0.47))
      : energy
    const r = reflect(dir, n)
    const fresnel = dot(n, dir.negate()).clamp(0, 1).oneMinus().pow(4)
    const vein = sin(p.y.mul(9).add(sin(p.x.mul(7).add(p.z.mul(3))).mul(1.7)))
    const brass = smoothstep(0.92, 0.99, vein)
    const stone = vec3(0.081, 0.117, 0.118)
    const body = mix(paint ? mix(stone, paint.enamel.rgb, 0.37) : stone, vec3(0.75, 0.37, 0.092), brass)
    const sky = mix(vec3(0.067, 0.059, 0.045), vec3(0.55, 0.77, 0.96), smoothstep(-0.3, 0.6, r.y))
    const highlight = dot(r, light).max(0).pow(54).mul(visibility)
    const shade = body
      .mul(diffuse.mul(1.45).add(n.y.mul(0.12).add(0.27)))
      .add(sky.mul(fresnel.mul(0.54).add(0.09)))
      .add(vec3(1, 0.73, 0.35).mul(highlight.mul(2)))
      .mul(tint)
    const gem = (paint ? paint.lamp.rgb : vec3(0.85, 0.29, 0.055))
      .mul(n.y.mul(0.48).add(0.82))
      .add(vec3(0.85, 0.76, 0.47).mul(fresnel.add(highlight)))
    const glow =
      shape === 'lamp'
        ? p.y.sub(0.69).abs().lessThan(0.314).select(gem, shade)
        : shape === 'braid'
          ? p.length().lessThan(0.38).select(gem, shade)
          : shade
    return capture.greaterThan(0).select(packedDepth(viewZ), glow)
  })()
  const mesh = new T.Mesh(new T.BoxGeometry(2 * half.x, 2 * half.y, 2 * half.z), m)
  mesh.name = 'Traced ' + shape
  return mesh
}
const captureFlag = () => uniform(0)
const skyTint = () => uniform(new T.Color())
const quality = () => uniform(1)

export class Sculptures {
  capture = captureFlag()
  tint = skyTint()
  shadows = quality()
  root = new T.Group()
  constructor(world: World, paint?: Paint) {
    const add = (shape: Shape, half: T.Vector3, x: number, y: number, z: number) => {
      const mesh = trace(shape, half, this.capture, this.tint, this.shadows, paint)
      mesh.position.set(x, y, z)
      this.root.add(mesh)
    }
    // Do not add a planetarium shell or portal to a different subject.
    if (world.atlas && !world.atlas.classic) return
    const base = height(world, 0, -28)
    if (world.design.landmark === 'ring')
      add('ring', new T.Vector3(10.1, 10.1, 0.28), 0, base + 14, -26.59)
    if (world.design.landmark === 'dome') add('dome', new T.Vector3(6.8, 6.8, 6.8), 0, base + 11, -28)
    if (world.atlas) return
    if (paint)
      for (const x of [-7.5, 7.5]) {
        const foundation = height(world, x, -17)
        if (foundation > 0.28) add('carving', new T.Vector3(0.91, 2.12, 0.48), x, foundation + 1.84, -17)
      }
    // A pair of carved sentinels flanks the arrival path.
    for (const x of [-4.6, 4.6]) {
      const foundation = height(world, x, -2.8)
      if (paint && foundation < 0) continue
      const kind = world.design.landmark
      if (paint && (kind === 'gate' || kind === 'bridge' || kind === 'tree')) {
        add('lamp', new T.Vector3(0.66, 1.82, 0.66), x, foundation + 1.66, -2.8)
      } else if (paint && kind === 'pyramid') {
        add('carving', new T.Vector3(0.91, 2.12, 0.48), x, foundation + 1.84, -2.8)
      } else add('braid', new T.Vector3(1.04, 2.25, 1.04), x, foundation + 2.05, -2.8)
    }
  }
}
