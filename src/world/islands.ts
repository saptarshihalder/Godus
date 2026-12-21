import * as T from 'three/webgpu'
import { texture, vec2, time, mix, vec3, uv, smoothstep, sin, positionLocal } from 'three/tsl'
import { random, type World } from '../model'
import { plant } from './grove'
import { Batch } from './land'
import type { Paint } from './paint'

const { cos, sin: S, PI } = Math
// Fractured sedimentary layers, each following the same radial cracks.
export function islands(w: World, paint: Paint, dynamic: Set<T.Object3D>) {
  const group = new T.Group(),
    trees = new Batch(),
    r = random(w.seed + 7)
  if (w.design.biome !== 'isles' && w.design.biome !== 'rift') return group
  const falls = new T.MeshBasicNodeMaterial({ transparent: true, side: T.DoubleSide, depthWrite: false })
  const flow = texture(paint.map, vec2(uv().x.mul(0.34), uv().y.mul(0.24).add(time.mul(0.19))))
  const edge = uv().x.sub(0.5).abs()
  falls.colorNode = mix(vec3(0.13, 0.64, 0.9), vec3(0.94, 1, 1), flow.r).mul(paint.tint)
  falls.opacityNode = smoothstep(0.01, 0.59, uv().y)
    .mul(smoothstep(0.55, 0.26, edge.add(flow.g.mul(0.17))))
    .mul(0.82)
  falls.positionNode = positionLocal.add(vec3(sin(time.add(positionLocal.y.mul(0.64))).mul(0.18), 0, 0))
  for (let k = 0; k < 10; k++) {
    const a = k === 0 ? -0.35 : k === 8 ? 0.61 : k * 2.4 - 0.04,
      R = 65 + r() * 69,
      x = Math.sin(a) * R,
      z = -Math.cos(a) * R
    const y = k === 0 ? 29 : 33 + r() * 30,
      scale = k === 0 ? 6.5 : 3.2 + r() * 8.5
    const n = 23,
      profile = [
        [0.16, -1.56],
        [0.55, -0.64],
        [0.81, -0.51],
        [0.78, -0.35],
        [0.92, -0.28],
        [1, -0.06],
        [0.98, 0.05],
        [0.74, 0.13],
        [0, 0.16],
      ]
    const pos: number[] = [],
      col: number[] = [],
      idx: number[] = []
    const colors = [
      0x2a3554, 0x575170, 0x4a4559, 0x87858e, 0x565060, 0x6a6b76, 0x4b874b, 0x93bd52, 0xa9dd59,
    ]
    for (let j = 0; j < n; j++) {
      const phi = (j * PI * 2) / n,
        v = 0.78 + 0.33 * r(),
        tilt = r() * 0.14
      for (let i = 0; i < profile.length; i++) {
        const [radius, h] = profile[i],
          len = scale * radius * v
        pos.push(x + len * cos(phi) * 1.29, y + scale * (h + tilt * radius), z + len * S(phi))
        col.push(...new T.Color(colors[i]).multiplyScalar(v).toArray())
        if (!i) continue
        const a = j * profile.length + i,
          b = ((j + 1) % n) * profile.length + i
        idx.push(a - 1, a, b, b, b - 1, a - 1)
      }
    }
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
    g.setAttribute('color', new T.Float32BufferAttribute(col, 3))
    g.setIndex(idx)
    g.computeVertexNormals()
    const m = paint.material('stone', true)
    m.side = T.DoubleSide
    group.add(new T.Mesh(g, m))
    for (let q = 0; q < 4; q++) {
      plant(
        trees,
        w,
        {
          x: x + (r() - 0.5) * scale * 1.25,
          y: y + scale * 0.15,
          z: z + (r() - 0.5) * scale,
          h: scale * (0.34 + r() * 0.52),
          seed: k * 87 + q,
          pine: q % 2 === 0,
        },
        false,
      )
    }
    if (k % 2 === 0) {
      const water = new T.Mesh(new T.PlaneGeometry(0.37 * scale, y + scale * 0.25, 1, 28), falls)
      water.position.set(x, y * 0.5, z + scale)
      water.rotation.y = -a
      group.add(water)
      dynamic.add(water)
    }
  }
  const top = paint.style(trees.build(true))
  for (const obj of top.children) if (obj.userData.paint === 'leaves') dynamic.add(obj)
  group.add(top)
  return group
}
