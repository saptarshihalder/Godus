import { monument } from './monuments'
import { basin } from './field'
import * as T from 'three/webgpu'
import { hash, random, type World, type Design, type Edit } from '../model'
const { sin, cos, abs, max, min, floor, PI } = Math
const tau = 2 * PI
export const size = 48
export function grid(n: number) {
  return floor(n / size + 0.5)
}
function smooth(x: number) {
  x = max(0, min(1, x))
  return x * x * (3 - 2 * x)
}
function noise(x: number, z: number, seed: number) {
  const i = floor(x),
    j = floor(z),
    f = smooth(x - i),
    g = smooth(z - j)
  function point(x: number, y: number) {
    let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1031)) | 0
    n = Math.imul(n ^ (n >>> 13), 1274126177)
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295
  }
  return (
    (point(i, j) * (1 - f) + point(i + 1, j) * f) * (1 - g) +
    (point(i, j + 1) * (1 - f) + point(i + 1, j + 1) * f) * g
  )
}
export function river(z: number) {
  return 12 + 5 * sin(0.062 * z) + 3 * sin(0.13 * z)
}
export function height(w: World, x: number, z: number) {
  if (w.version === 3) return basin(w, x, z)
  const s = w.seed,
    b = w.design.biome,
    n = (k: number) => noise(x / k, z / k, s)
  const path = smooth((abs(x) - 1.65) / 6)
  const hills =
    (1.3 * n(8) + 0.45 * n(3) + 0.2 * n(0.87) + 6 * n(28) + 32 * max(0, n(50) - 0.39) ** 1.25) *
    w.design.relief
  const wet = b === 'bloom' || b === 'isles',
    channel = smooth((abs(x - river(z)) - (wet ? 12 : 4)) / 4)
  const base = 0.9 + sin(z * 0.16) * 0.22
  if (w.version === 2) {
    // Smooth alluvial terraces near the path. Ramp alpine relief in over
    // the outer valley so the first landmark has a clear line of sight.
    const slope = smooth((abs(x) - 3) / 29)
    const shoulder = path * (0.58 + 0.6 * n(7) + 0.15 * n(1.3))
    const bed = wet ? 3.1 : 2.45
    return (
      base +
      0.065 * n(2) +
      shoulder +
      path * (channel * (wet ? 0.55 : 1) * hills * slope - (1 - channel) * bed)
    )
  }
  return (
    base +
    path * ((channel * (wet ? 0.7 : 1) * hills - 3.2) * (1 - smooth((6 - abs(x)) / 6))) +
    0.08 * n(2)
  )
}
export const palettes = {
  rift: ['#729548', '#394d31', '#626150', '#c3af73', '#284834', '#a5ce4d', '#2a8b87'],
  frost: ['#d3eeff', '#6e9cae', '#617188', '#f3fbff', '#0c3941', '#a2cfdf', '#30668a'],
  bloom: ['#59516e', '#2a3342', '#493e53', '#ae8882', '#a0487b', '#ff9eae', '#21376a'],
  isles: ['#83bf6d', '#30574a', '#6d6857', '#f4dca5', '#156343', '#7cc25a', '#24b7bf'],
  ember: ['#d58b56', '#ad5537', '#944730', '#f4ba7e', '#863924', '#e6a547', '#793419'],
}
export function dispose(root: T.Object3D) {
  root.traverse((o) => {
    if (o instanceof T.Mesh || o instanceof T.Points) {
      if (o instanceof T.InstancedMesh) o.dispose()
      if (!o.geometry.userData.reuse) o.geometry.dispose()
      for (const m of [o.material].flat())
        if (!m.userData.reuse) {
          if (!m.map?.userData.reuse) m.map?.dispose()
          m.dispose()
        }
    }
  })
  root.removeFromParent()
}
// Irregular ridged skirts with gravity-bent tips replace regular cones.
function branchTier() {
  const g = new T.ConeGeometry(0.86, 1, 15, 2, true)
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const k = (i % 16) % 15,
      row = Math.floor(i / 16),
      rim = row / 2
    const s = (1 + 0.33 * sin(k * 3.04) + 0.19 * sin(k * 12.934)) * (1.54 - rim * 0.56)
    p.setXYZ(i, p.getX(i) * s, p.getY(i) + rim * (0.13 * sin(k * 4.98) - 0.06 * s), p.getZ(i) * s)
  }
  g.computeVertexNormals()
  return g
}
function crown() {
  const g = new T.IcosahedronGeometry(1, 1),
    pos = g.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i)
    const r = 1 + 0.13 * sin(x * 7 + z * 9) * cos(y * 11 - z * 4) + 0.11 * sin(x * 9 - y * 5)
    pos.setXYZ(i, x * r, y * r, z * r)
  }
  g.computeVertexNormals()
  return g
}
// A shared spray cuts a serrated, hand-drawn silhouette into the canopy.
// Polygon leaves don't need alpha textures or transparent sorting.
function leaves() {
  const positions: number[] = [],
    normals: number[] = [],
    colors: number[] = []
  const r = random(45)
  for (let i = 0; i < 64; i++) {
    const theta = i * 2.4,
      y = r() * 1.8 - 0.9,
      reach = Math.sqrt(1 - y * y)
    const n = new T.Vector3(cos(theta) * reach, y, sin(theta) * reach)
    const center = n.clone().multiplyScalar(0.93 + r() * 0.12)
    const right = new T.Vector3(-sin(theta), 0, cos(theta)).multiplyScalar(0.038 + r() * 0.066)
    const axis = n
      .clone()
      .multiplyScalar(0.12 + r() * 0.12)
      .add(new T.Vector3(0, r() * 0.22 - 0.14, 0))
    const a = center.clone().sub(axis),
      b = center.clone().add(right),
      c = center.clone().add(axis),
      d = center.clone().sub(right)
    const normal = n
      .clone()
      .add(new T.Vector3(0, 0.84, 0))
      .normalize()
    const v = 0.72 + r() * 0.66
    for (const pt of [a, b, c, c, d, a]) {
      positions.push(...pt.toArray())
      normals.push(...normal.toArray())
      colors.push(v, v, v * 0.8)
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  g.setAttribute('normal', new T.Float32BufferAttribute(normals, 3))
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  return g
}
const geos = {
  spray: leaves(),
  leaf: crown(),
  bud: new T.IcosahedronGeometry(1),
  petal: new T.OctahedronGeometry(1),
  bark: new T.CylinderGeometry(0.55, 1, 1, 7),
  fern: branchTier(),
  stone: new T.DodecahedronGeometry(1),
  box: new T.BoxGeometry(1, 1, 1),
  plank: new T.BoxGeometry(1, 1, 1),
  pine: branchTier(),
  cone: new T.ConeGeometry(1, 1, 7),
  cylinder: new T.CylinderGeometry(0.92, 1, 1, 10),
  ball: new T.IcosahedronGeometry(1, 1),
  pyramid: new T.ConeGeometry(1, 1, 4),
  blade: new T.ConeGeometry(1, 1, 3),
}
for (const geo of Object.values(geos)) geo.userData.reuse = true
let grain: T.DataTexture | undefined
function stoneNoise() {
  if (grain) return grain
  const n = 256,
    data = new Uint8Array(n * n * 4),
    r = random(881)
  for (let i = 0; i < n * n; i++) {
    const x = i % n,
      z = i >> 8
    const h =
      noise(x / 27, z / 27, 89) * 0.32 +
      noise(x / 7, z / 7, 97) * 0.26 +
      noise(x / 2, z / 2, 17) * 0.32 +
      r() * 0.1
    const c = 146 + Math.floor(109 * h)
    data.set([c, c, c, 255], i * 4)
  }
  grain = new T.DataTexture(data, n, n)
  grain.wrapT = grain.wrapS = T.RepeatWrapping
  grain.magFilter = T.LinearFilter
  grain.minFilter = T.LinearMipMapLinearFilter
  grain.generateMipmaps = true
  grain.userData.reuse = true
  grain.needsUpdate = true
  return grain
}
const maps = new Map<string, T.Texture>()
function surfaceMap(name: string, repeat = 1) {
  if (typeof document === 'undefined') return stoneNoise()
  const existing = maps.get(name)
  if (existing) return existing
  const t = new T.TextureLoader().load('/materials/' + name + '.jpg')
  t.wrapS = t.wrapT = T.RepeatWrapping
  t.repeat.set(repeat, repeat)
  t.anisotropy = 4
  t.userData.reuse = true
  maps.set(name, t)
  return t
}
type Shape = keyof typeof geos
type Part = { m: T.Matrix4; c: T.Color }
const tmp = new T.Object3D()
export class Batch {
  parts = new Map<Shape, Part[]>()
  add(
    kind: Shape,
    color: string | T.Color,
    x: number,
    y: number,
    z: number,
    a: number,
    b: number,
    c: number,
    ry = 0,
    rz = 0,
    rx = 0,
  ) {
    tmp.position.set(x, y, z)
    tmp.scale.set(a, b, c)
    tmp.rotation.set(rx, ry, rz, 'YXZ')
    tmp.updateMatrix()
    let group = this.parts.get(kind)
    if (!group) this.parts.set(kind, (group = []))
    group.push({ m: tmp.matrix.clone(), c: new T.Color(color) })
  }
  branch(a: T.Vector3, b: T.Vector3, width: number, color: string) {
    const d = b.clone().sub(a)
    const q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), d.clone().normalize())
    const m = new T.Matrix4().compose(
      a.clone().lerp(b, 0.5),
      q,
      new T.Vector3(width, d.length() * 1.08, width),
    )
    if (!this.parts.has('bark')) this.parts.set('bark', [])
    this.parts.get('bark')!.push({ m, c: new T.Color(color) })
  }
  build(illustrated = false) {
    const root = new T.Group()
    for (const [shape, parts] of this.parts) {
      const wood = shape === 'plank',
        stone = shape === 'stone' || shape === 'box'
      const mat = new T.MeshLambertMaterial({
        vertexColors: shape === 'spray',
        map: illustrated
          ? null
          : wood
            ? surfaceMap('brown_planks_03')
            : stone
              ? surfaceMap('mossy_rock')
              : stoneNoise(),
        side: shape === 'pine' ? T.DoubleSide : T.FrontSide,
      })
      mat.color.setScalar(wood ? 1.6 : stone ? 1.82 : 1)
      const mesh = new T.InstancedMesh(geos[shape], mat, parts.length)
      mesh.userData.paint =
        shape === 'bud' || shape === 'leaf' || shape === 'fern' || shape === 'spray'
          ? 'leaves'
          : shape === 'plank' || shape === 'bark'
            ? 'wood'
            : 'stone'
      mesh.castShadow = shape !== 'blade' && shape !== 'spray' && shape !== 'bud' && shape !== 'petal'
      mesh.receiveShadow = true
      parts.forEach((p, i) => {
        mesh.setMatrixAt(i, p.m)
        mesh.setColorAt(i, p.c)
      })
      mesh.computeBoundingSphere()
      root.add(mesh)
    }
    return root
  }
}
function tree(
  b: Batch,
  d: Design,
  x: number,
  y: number,
  z: number,
  h: number,
  r: () => number,
  near = true,
) {
  const p = palettes[d.biome],
    pink = d.biome === 'bloom'
  let spread = 0.55
  b.add('cylinder', '#48332a', x, y + h * 0.32, z, h * 0.055, h * 0.66, h * 0.055)
  if (pink) {
    for (let i = 0; i < 5; i++) {
      const a = (tau * i) / 5,
        dx = h * 0.26 * cos(a),
        dz = h * 0.26 * sin(a)
      b.add(
        'box',
        '#493041',
        x + dx * 0.5,
        y + h * 0.51,
        z + dz * 0.5,
        h * 0.05,
        h * 0.47,
        h * 0.05,
        -a,
        -0.75,
      )
      b.add(
        'stone',
        new T.Color(p[4]).lerp(new T.Color(p[5]), 0.5 + r() * 0.5),
        x + dx,
        y + h * (0.68 + r() * 0.2),
        z + dz,
        h * 0.36,
        h * 0.27,
        h * 0.33,
        a,
      )
    }
  } else {
    const wide = r() > 0.5 ? 0.245 : 0.145
    spread = wide
    for (let j = 0; j < 5; j++) {
      const radius = wide * h * (1 - j * 0.165)
      b.add(
        near ? 'pine' : 'cone',
        new T.Color(p[4])
          .lerp(new T.Color(p[5]), j * 0.036 + r() * 0.048)
          .lerp(new T.Color(0xe5f4f7), d.biome === 'frost' ? 0.06 + j * 0.107 : 0),
        x,
        y + h * (0.36 + j * 0.14),
        z,
        radius,
        h * 0.49,
        radius,
        j,
        0.048 * cos(j * x),
      )
    }
  }
  return spread
}
export function structure(
  kind: NonNullable<Edit['spawn']>,
  design: Design,
  scale = 1,
  traced = false,
  illustrated = false,
) {
  const b = new Batch(),
    r = random(761),
    col = design.accent
  const stone = '#695441',
    pale = '#dec095',
    dark = '#41312a'
  if (illustrated) monument(b, kind, design, traced)
  else if (kind === 'ring') {
    for (let i = 0; i < 68; i++) {
      const a = (tau * i) / 68,
        x = cos(a),
        y = sin(a),
        g = [7, 8, 18, 26, 39, 60].includes(i)
      const R = g ? 13 + r() * 2 : 11
      b.add(
        'box',
        new T.Color(stone).multiplyScalar(0.55 + r()),
        R * x,
        14 + R * y,
        0,
        g ? 1.35 : 2.34,
        0.99,
        2.1,
        r() * 0.14,
        a,
      )
      if (!g) {
        for (const radius of [10.1, 11.7])
          b.add('box', pale, x * radius, 14 + y * radius, 1.08, 0.11, 0.97, 0.13, 0, a)
        b.add('box', dark, x * 11, 14 + y * 11, 1.1, 0.68, 0.68, 0.12, 0, a + PI / 4)
        b.add('box', col, x * 11, 14 + y * 11, 1.18, 0.25, 0.25, 0.08, 0, a + PI / 4)
      }
    }
    for (let i = 0; i < 70; i++) {
      const a = r() * tau,
        R = 12.7 + r() * 4,
        h = 0.06 + r() ** 3 * 0.65
      b.add('stone', stone, R * cos(a), 14 + sin(a) * R, r() * 5 - 2, h, h * 1.3, h, a, a)
    }
  } else if (kind === 'gate') {
    for (const x of [-5, 5]) {
      b.add('cylinder', '#c43222', x, 6, 0, 0.55, 12, 0.55)
      for (const j of [1, 8.2, 11.1]) b.add('cylinder', dark, x, j, 0, 0.7, j === 1 ? 2 : 0.42, 0.7)
    }
    b.add('box', '#cf4730', 0, 8.7, 0, 15, 0.68, 0.7)
    b.add('box', '#b03928', 0, 11.6, 0, 18, 0.99, 1.2)
    b.add('box', dark, 0, 12.3, 0, 19, 0.5, 1.5)
    for (const i of [-1, 1]) b.add('box', dark, i * 10.1, 12.56, 0, 2, 0.5, 1.5, 0, i * 0.33)
    b.add('box', pale, 0, 10.1, 0.5, 1.4, 2.25, 0.4)
    for (let i = -6; i <= 6; i++)
      b.add('ball', col, i * 0.66, 7.45 - 0.86 * cos(i * 0.25), 0.35, 0.16, 0.23, 0.16)
  } else if (kind === 'bridge') {
    for (let i = -5; i <= 5; i++) {
      b.add('box', pale, i * 5, 8, 0, 5.1, 1, 4)
      for (const s of [-1, 1]) b.add('box', stone, i * 5, 9, s * 1.9, 5, 0.6, 0.36)
      if (i !== 0) b.add('box', stone, i * 5, 1, 0, 1.6, 14, 4)
    }
  } else if (kind === 'dome' || kind === 'spire') {
    for (let i = 0; i < 14; i++) {
      const a = (tau * i) / 14
      if (i !== 3 && i !== 4) b.add('cylinder', pale, 6 * cos(a), 5, 6 * sin(a), 0.56, 10, 0.56)
    }
    for (const h of [9.8, 10.7]) b.add('cylinder', stone, 0, h, 0, 7.9, 0.68, 7.9)
    if (kind === 'dome') {
      if (!traced) b.add('ball', pale, 0, 11, 0, 6.7, 6.7, 6.7)
      for (let i = 0; i < 14; i++) {
        const a = (tau * i) / 14
        for (const h of [0.4, 9.45]) b.add('cylinder', dark, 6 * cos(a), h, 6 * sin(a), 0.76, 0.65, 0.76)
      }
      for (const h of [9.34, 10.22, 11.04]) b.add('cylinder', col, 0, h, 0, 7.96, 0.13, 7.96)
    } else b.add('cone', dark, 0, 17, 0, 7, 14, 7)
    b.add('cone', col, 0, kind === 'dome' ? 18 : 24, 0, 0.4, 7, 0.4)
  } else if (kind === 'tree') tree(b, design, 0, 0, 0, 14, r)
  else if (kind === 'pyramid') {
    for (let j = 0; j < 22; j++)
      b.add('box', j % 3 ? stone : pale, 0, j * 0.75, 0, 18 - j * 0.81, 0.78, 18 - j * 0.81)
  } else b.add('ball', col, 0, 1, 0, 0.6, 0.6, 0.6)
  const root = b.build(illustrated)
  if (kind === 'ring') {
    const gl = new T.Mesh(
      new T.TorusGeometry(9.88, 0.135, 8, 100),
      new T.MeshBasicMaterial({ color: '#fff4b5' }),
    )
    gl.position.y = 14
    root.add(gl)
  }
  root.scale.setScalar(scale)
  return root
}
export function chunk(w: World, i: number, j: number, near: boolean) {
  const s = hash([w.seed, i, j].join(',')),
    r = random(s),
    p = palettes[w.design.biome]
  const b = new Batch(),
    cx = i * size,
    cz = j * size
  const segments = near ? 64 : 24,
    geo = new T.PlaneGeometry(size, size, segments, segments).rotateX(-PI / 2)
  const pos = geo.attributes.position,
    colors = []
  for (let k = 0; k < pos.count; k++) {
    const x = cx + pos.getX(k),
      z = cz + pos.getZ(k),
      y = height(w, x, z)
    pos.setXYZ(k, x, y, z)
    const shade = noise(x * 0.28, z * 0.28, w.seed)
    const slope = abs(height(w, x + 1, z) - y) + abs(height(w, x, z + 1) - y)
    const c = new T.Color(p[1])
      .lerp(new T.Color(p[0]), shade)
      .lerp(new T.Color(p[2]), smooth((slope - 0.38) * 2))
    if (abs(x) < 1.6 || y < 0.3) c.lerp(new T.Color(p[3]), 0.8)
    c.multiplyScalar(0.78 + 0.24 * noise(x * 2, z * 2, w.seed))
    colors.push(...c.toArray())
  }
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geo.computeVertexNormals()
  const snow = w.design.biome === 'frost',
    sand = w.design.biome === 'ember' || w.design.biome === 'isles'
  const tex = surfaceMap(snow ? 'snow_02' : sand ? 'coast_sand_01' : 'rocky_trail', 8)
  const ground = new T.Mesh(
    geo,
    new T.MeshLambertMaterial({ map: tex, vertexColors: true, flatShading: false }),
  )
  ground.material.color.setScalar(snow ? 1.42 : 1.58)
  ground.receiveShadow = true
  ground.castShadow = true
  const canopies: { x: number; y: number; z: number; h: number; spread: number }[] = []
  const blockers: { x: number; z: number; r: number }[] = []
  for (let n = 0; n < 128; n++) {
    const x = cx + (r() - 0.5) * size,
      z = cz + (r() - 0.5) * size,
      y = height(w, x, z)
    if (abs(x) < 3.2 || y < 0 || (w.version === 2 && abs(x) < 8 && z > -8 && z < 10)) continue
    if (r() < w.design.foliage * 0.63) {
      const h = r() ** 2 * 6 + 1.4
      const spread = tree(b, w.design, x, y - 0.12, z, h, r, near)
      if (near) canopies.push({ x, y: y - 0.12, z, h, spread })
      if (h > 3) blockers.push({ x, z, r: h * 0.05 })
    } else {
      const h = 0.15 + r() ** 4 * 2.1,
        cliff = h > 1.65 && abs(x) > 21 && r() > 0.5,
        wide = cliff ? h * 2 : h
      b.add(
        'stone',
        new T.Color(p[2]).multiplyScalar(0.51 + r() * 0.64),
        x,
        y - 0.3,
        z,
        wide,
        cliff ? h * 4 : h * 0.84,
        wide,
        r() * tau,
        0.23,
      )
      if (h > 0.85) blockers.push({ x, z, r: wide * 0.72 })
    }
  }
  if (i === 0) {
    for (let m = -20; m <= 20; m += 8)
      for (const side of [-1, 1]) {
        const z = cz + m,
          y = height(w, 0, z)
        if (w.version === 2 && abs(z - 4) < 1) continue
        b.add('box', '#52483e', side * 2.15, y + 0.56, z, 0.19, 1.4, 0.19)
        b.add('box', w.design.accent, side * 2.15, y + 1.47, z, 0.33, 0.43, 0.33)
        b.add('pyramid', '#302d2c', side * 2.15, y + 1.8, z, 0.39, 0.27, 0.39, PI * 0.25)
      }
    for (let k = 0; k < 48; k++) {
      const z = cz - 23.5 + k
      b.add(
        'plank',
        new T.Color('#c29c74').multiplyScalar(0.72 + r() * 0.3),
        0,
        height(w, 0, z) - 0.08,
        z,
        3,
        0.22,
        0.94,
        0.012 * r(),
      )
    }
  }
  if (near) {
    for (let t = 0; t < 1750; t++) {
      const x = cx + (r() - 0.5) * size,
        z = cz + (r() - 0.5) * size,
        y = height(w, x, z)
      if (abs(x) < 1.59 || y < 0) continue
      const h = 0.12 + r() * 0.42
      b.add('blade', r() > 0.35 ? p[0] : p[4], x, y + h * 0.17, z, 0.094, h, 0.072, 0, r() - 0.5)
      if (w.design.biome !== 'frost' && r() < 0.18)
        b.add('stone', r() < 0.65 ? w.design.accent : p[5], x, y + h * 0.7, z, 0.09, 0.085, 0.09)
    }
  }
  if (i === 0 && w.version === 2) {
    for (const sign of [-1, 1]) {
      for (let j = 0; j < 16; j++) {
        const z = cz - 22.5 + j * 3
        b.add('plank', '#996949', sign * 1.49, height(w, 0, z) + 0.06, z, 0.12, 0.14, 3.01)
      }
    }
  }
  const root = b.build()
  root.add(ground)
  if (i !== 0 || abs(j) > 1) {
    const a = random(s + 876),
      list = w.design.motifs
    if (a() < 0.5) {
      const k = list[floor(a() * list.length)],
        m = structure(k, w.design, 0.42 + a() * 0.61)
      const x = i === 0 ? cx + 12 : cx
      m.position.set(x, height(w, x, cz) - 0.12, cz)
      root.add(m)
    }
  }
  if (!near)
    root.traverse((o) => {
      o.castShadow = false
    })
  return { root, blockers, near, canopies, seed: s }
}
