import * as T from 'three/webgpu'
import {
  uniform,
  vec2,
  vec3,
  vec4,
  float,
  positionWorld,
  normalWorld,
  positionViewDirection,
  normalView,
  output,
  texture,
  smoothstep,
  dot,
  mix,
  time,
  sin,
  uv,
  screenSize,
  max,
  positionLocal,
  fract,
} from 'three/tsl'
import { noise, ramp } from './field'

type V = T.Node<'vec3'>
type F = T.Node<'float'>
type Surface = 'land' | 'stone' | 'wood' | 'leaves' | 'grass' | 'actor'
// Bake periodic billows and two octaves of fine brush grain once. The sky,
// their projected shadows, water and the terrain share these same samples.
export function cloudMap() {
  const side = 512,
    bytes = new Uint8Array(side * side * 4)
  function periodic(u: number, v: number, n: number) {
    const x = u * n,
      y = v * n
    const a = noise(x, y, 94),
      b = noise(x - n, y, 94),
      c = noise(x, y - n, 94),
      d = noise(x - n, y - n, 94)
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v
  }
  for (let i = 0; i < side * side; i++) {
    const u = (i % side) / side,
      v = Math.floor(i / side) / side
    let f = 0,
      amp = 0.58
    for (let n = 5; n <= 160; n *= 2) {
      f += periodic(u, v, n) * amp
      amp *= 0.51
    }
    bytes[i * 4] = 255 * ramp(0.32, 0.86, f)
    bytes[i * 4 + 1] = 255 * periodic(u, v, 45)
    bytes[i * 4 + 2] = 255 * periodic(u, v, 114)
    bytes[i * 4 + 3] = 255
  }
  const t = new T.DataTexture(bytes, side, side)
  t.wrapS = t.wrapT = T.RepeatWrapping
  t.magFilter = T.LinearFilter
  t.minFilter = T.LinearMipMapLinearFilter
  t.generateMipmaps = true
  t.needsUpdate = true
  return t
}

function gradient() {
  const t = new T.DataTexture(
    new Uint8Array([
      13, 13, 13, 255, 13, 13, 13, 255, 13, 13, 13, 255, 26, 26, 26, 255, 119, 119, 119, 255, 119, 119,
      119, 255, 235, 235, 235, 255, 235, 235, 235, 255,
    ]),
    8,
    1,
  )
  t.needsUpdate = true
  return t
}
const bands = gradient()
export class Paint {
  sun = uniform(new T.Vector3(-0.49, 0.55, -0.6).normalize())
  wet = uniform(0)
  tier = uniform(1)
  dusk = uniform(0)
  dark = uniform(0)
  tint = uniform(new T.Color())
  breeze = uniform(1)
  constructor(public map: T.Texture) {}
  wind(p: V) {
    const phase = p.x.mul(0.39).add(p.z.mul(0.21)).sub(time.mul(2.3))
    return sin(phase)
      .mul(0.46)
      .add(sin(phase.mul(2.7).add(p.z.mul(0.6))).mul(0.16))
      .add(0.58)
      .mul(this.breeze)
  }
  shadow(p: V) {
    const ray = this.sun.xz.div(this.sun.y.max(0.16))
    const c = texture(
      this.map,
      p.xz
        .add(ray.mul(float(82).sub(p.y)))
        .mul(0.003)
        .sub(vec2(0.009, 0.004).mul(time)),
    ).r
    return smoothstep(0.52, 0.71, c).mul(0.29).oneMinus()
  }
  // Each layer of streamed ground and instance-colored scenery can reuse
  // its node graph. Uniforms are scoped to this world and released on exit.
  private shared = new Map<string, T.MeshToonNodeMaterial>()
  batch(kind: Surface, vertexColors = false) {
    const key = kind + Number(vertexColors)
    let m = this.shared.get(key)
    if (!m) {
      m = this.material(kind, vertexColors)
      m.userData.reuse = true
      this.shared.set(key, m)
    }
    return m
  }
  dispose() {
    this.shared.forEach((m) => m.dispose())
    this.shared.clear()
  }
  material(kind: Surface, vertexColors = false) {
    const leaves = kind === 'leaves',
      grass = kind === 'grass'
    const m = new T.MeshToonNodeMaterial({
      gradientMap: bands,
      vertexColors,
      side: leaves || grass ? T.DoubleSide : T.FrontSide,
    })
    const edge = dot(normalView, positionViewDirection).abs().oneMinus()
    const back = dot(normalWorld, this.sun).mul(0.5).add(0.5)
    const rim = smoothstep(0.59, 0.94, edge)
      .mul(back)
      .mul(this.dark.oneMinus())
      .mul(leaves ? 0.27 : 0.125)
    m.emissiveNode = vec3(1, 0.78, 0.33).mul(rim)
    const p = positionWorld
    let pigment = this.shadow(p)
    if (kind === 'land' || kind === 'stone' || kind === 'wood') {
      const coord = kind === 'land' ? p.xz : vec2(p.x.add(p.z.mul(0.65)), p.y.add(p.z.mul(0.38)))
      const stroke = texture(this.map, coord.mul(vec2(0.033, kind === 'wood' ? 0.29 : 0.077))).g
      pigment = pigment.mul(smoothstep(0.35, 0.67, stroke).mul(0.16).add(0.88))
      if (kind !== 'wood') pigment = pigment.mul(this.wet.mul(-0.27).add(1))
    }
    if (leaves) {
      const wind = this.wind(positionLocal).mul(0.093)
      m.positionNode = positionLocal.add(vec3(wind, wind.mul(0.22), wind.mul(0.36)))
      const fleck = texture(this.map, p.xy.add(p.zy.mul(0.35)).mul(0.155)).g
      pigment = pigment.mul(smoothstep(0.47, 0.59, fleck).mul(0.3).add(0.84))
    }
    m.colorNode = vec3(pigment)
    // Opaque alpha is free until the final composite. Use it to attenuate
    // contours on foliage and to keep grass from turning into black needles.
    if (leaves || grass) m.outputNode = vec4(output.rgb, grass ? 0 : 0.27)
    return m
  }
  style(root: T.Object3D) {
    root.traverse((obj) => {
      if (!(obj instanceof T.Mesh) || !(obj.material instanceof T.MeshLambertMaterial)) return
      const old = obj.material
      const kind = obj.userData.paint ?? 'stone'
      const next =
        obj instanceof T.InstancedMesh
          ? this.batch(kind, old.vertexColors)
          : this.material(kind, old.vertexColors)
      // Instance colors hold the authored palette. Discard the compensating
      // gain on the old photographic textures.
      if (!(obj instanceof T.InstancedMesh))
        next.colorNode = (next.colorNode as V).mul(vec3(...old.color.toArray()))
      obj.material = next
      old.dispose()
    })
    return root
  }
  sky(dir: V, horizon: V, zenith: V, night: F) {
    const up = dir.y.max(0.012),
      sun = dot(dir, this.sun).max(0)
    const plane = dir.xz.div(up.add(0.07)).mul(0.246).sub(vec2(0.009, 0.004).mul(time))
    const shape = texture(this.map, plane)
    const fine = texture(this.map, plane.mul(2.2).add(vec2(0.04, 0).mul(time.mul(0.06))))
    const f = shape.r.mul(0.83).add(fine.r.mul(0.17)).add(this.wet.mul(0.15))
    const thickness = smoothstep(0.38, 0.61, f)
    const rim = smoothstep(0.02, 0.15, f.sub(texture(this.map, plane.add(this.sun.xz.mul(0.04))).r))
    const color = mix(horizon, zenith, smoothstep(0, 0.66, up).pow(0.75))
    const coverage = smoothstep(0.39, 0.446, f).mul(smoothstep(0, 0.09, up))
    const base = mix(vec3(0.5, 0.73, 0.91), vec3(0.79, 0.31, 0.22), this.dusk)
    const shade = mix(base, vec3(0.13, 0.21, 0.33), this.wet)
    const light = mix(vec3(1.04, 1.12, 1.23), vec3(1.4, 0.93, 0.44), this.dusk)
    const silver = rim
      .mul(0.68)
      .add(smoothstep(0.48, 0.78, f).mul(0.55))
      .add(thickness.mul(0.13))
      .mul(this.wet.mul(-0.75).add(1))
    const clouds = mix(shade, light, silver.clamp()).mul(mix(vec3(1), vec3(0.08, 0.08, 0.16), night))
    const radiance = mix(vec3(1, 0.92, 0.65), vec3(1, 0.48, 0.14), this.dusk).mul(
      night.mul(-0.93).add(1),
    )
    const halo = sun.pow(5).mul(0.21).add(sun.pow(47).mul(0.68)).add(sun.pow(380).mul(1.8))
    const stars = fract(sin(dot(uv().mul(1450).floor(), vec2(67.12, 15.3))).mul(14321))
      .step(0.998)
      .mul(night)
    return mix(color.add(stars), clouds, coverage)
      .add(radiance.mul(halo).mul(coverage.mul(-0.53).add(1)))
      .add(smoothstep(0.9988, 0.9991, sun).mul(coverage.mul(-0.72).add(1)))
  }
  water(p: V, base: V, horizon: V, view: V, gap: F) {
    const u = p.xz,
      gust = this.wind(p)
    const flow = vec2(u.x.mul(0.016), u.y.mul(0.078)).add(vec2(-0.01, 0.057).mul(time))
    const wave = texture(this.map, flow)
    const wave2 = texture(this.map, flow.mul(1.6).add(vec2(0.04, -0.085).mul(time)))
    const n = vec3(
      wave.g.sub(0.5).mul(0.23),
      1,
      wave2.r.sub(0.5).mul(0.42).add(gust.mul(0.04)),
    ).normalize()
    const fresnel = dot(view, n).abs().clamp().oneMinus().pow(3)
    const sparkle = dot(view, n.mul(dot(n, this.sun).mul(2)).sub(this.sun)).max(0)
    const stripes = smoothstep(0.64, 0.7, wave.r.mul(0.6).add(wave2.g.mul(0.4)))
    const ink = mix(base.mul(0.63), base.mul(1.64), smoothstep(0.28, 0.42, wave.r)).mul(this.tint)
    const edge = float(1).sub(smoothstep(0.05, 0.65, gap.add(wave.g.mul(0.18))))
    return mix(ink, horizon, fresnel.mul(0.72))
      .mul(this.shadow(p))
      .add(
        vec3(0.77, 0.98, 1)
          .mul(stripes.mul(0.5).add(edge.mul(0.84)))
          .mul(this.tint),
      )
      .add(
        vec3(1, 0.87, 0.51)
          .mul(smoothstep(0.964, 0.996, sparkle))
          .mul(this.dark.oneMinus()),
      )
  }
}
// Apply a colored line to the nearer side only. A relative discontinuity
// in reciprocal camera depth is invariant under resolution changes.
export function composite(scene: ReturnType<typeof import('three/tsl').pass>, paint: Paint) {
  const tex = scene.getTextureNode(),
    depth = scene.getTextureNode('depth')
  const p = uv(),
    step = vec2(1).div(screenSize)
  const d = depth.sample(p).r
  const distance = scene.getViewZNode().negate()
  const taps = [vec2(1, 0), vec2(-1, 0), vec2(0, 1), vec2(0, -1)]
  let jump: F = float(0),
    bloom: V = vec3(0)
  for (const offset of taps) {
    const delta = step.mul(offset)
    jump = max(jump, depth.sample(p.add(delta)).r.sub(d))
    const bright = tex.sample(p.add(delta.mul(3))).rgb
    bloom = bloom.add(bright.mul(smoothstep(0.79, 1, dot(bright, vec3(0.24, 0.64, 0.12)))))
  }
  const c = tex.sample(p)
  const line = smoothstep(0.064, 0.26, jump.div(d.oneMinus().max(0.00001)))
    .mul(c.a)
    .mul(smoothstep(34, 135, distance).oneMinus())
  const ink = mix(c.rgb, c.rgb.mul(0.31).add(vec3(0.017, 0.018, 0.044)), line.mul(0.86))
  const graded = ink.mul(1.03).add(bloom.mul(0.034).mul(paint.tier))
  return vec4(graded, 1)
}
