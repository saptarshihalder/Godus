import * as T from 'three/webgpu'
import { random } from '../model'
const { sin, cos, PI } = Math

// Group many small silhouettes into one opaque, reusable mesh per species.
// Shade across the envelope of the branch, rather than each tiny polygon.
class Foliage {
  positions: number[] = []
  normals: number[] = []
  colors: number[] = []
  vertex(point: T.Vector3, normal: T.Vector3, light: number) {
    this.positions.push(...point.toArray())
    this.normals.push(...normal.toArray())
    this.colors.push(light, light, light * 0.91)
  }
  build() {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(this.positions, 3))
    g.setAttribute('normal', new T.Float32BufferAttribute(this.normals, 3))
    g.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3))
    return g
  }
}

// The central spine sits above drooping needles. Reuse its profile at
// distance, collapsing the smaller points into the sides of the bough.
export function cedar(close: boolean) {
  const mesh = new Foliage(),
    r = random(185)
  const outline = close
    ? [
        [0, 0],
        [0.36, -0.32],
        [0.69, -0.31],
        [0.6, -0.17],
        [0.9, -0.21],
        [0.79, -0.08],
        [1, 0],
        [0.73, 0.1],
        [0.86, 0.22],
        [0.56, 0.18],
        [0.63, 0.33],
        [0.33, 0.32],
      ]
    : [
        [0, 0],
        [0.48, -0.41],
        [1, 0],
        [0.48, 0.41],
      ]
  for (let j = 0; j < 11; j++) {
    const a = (2 * PI * j) / 11,
      reach = 0.77 + 0.36 * r(),
      fall = 0.28 + 0.19 * r()
    const dir = new T.Vector3(cos(a), 0, sin(a)),
      side = new T.Vector3(-sin(a), 0, cos(a))
    const normal = dir.clone().setY(0.82).normalize()
    const point = (x: number, z: number) =>
      dir
        .clone()
        .multiplyScalar(x * reach)
        .addScaledVector(side, z)
        .setY(0.26 - 0.29 * x - fall * Math.sqrt(x) - Math.abs(z) * 0.43 + 0.13 * x ** 6)
    const hub = point(0.44, 0)
    hub.y += 0.115
    const light = 0.76 + 0.38 * r()
    for (let i = 0; i < outline.length; i++) {
      mesh.vertex(hub, normal, light)
      for (const [x, z] of [outline[i], outline[(i + 1) % outline.length]]) {
        mesh.vertex(point(x, z), normal, light * (0.52 + x * 0.84))
      }
    }
  }
  return mesh.build()
}

export function leaves() {
  const mesh = new Foliage(),
    r = random(45)
  for (let i = 0; i < 38; i++) {
    const a = i * 2.4,
      y = (i + 0.5) / 19 - 1,
      reach = Math.sqrt(1 - y * y)
    const n = new T.Vector3(cos(a) * reach, y, sin(a) * reach)
    const lateral = new T.Vector3(-sin(a), 0, cos(a))
    const base = n.clone().multiplyScalar(0.79 + r() * 0.1)
    const normal = n
      .clone()
      .setY(y + 0.64)
      .normalize()
    const axis = lateral.clone().cross(n)
    for (let j = -1; j <= 1; j++) {
      const end = base
        .clone()
        .addScaledVector(n, 0.22 + 0.16 * r())
        .addScaledVector(lateral, 0.18 * j)
        .addScaledVector(axis, r() * 0.27 - 0.11)
      const mid = base.clone().lerp(end, 0.52)
      const side = lateral
        .clone()
        .multiplyScalar(0.052)
        .addScaledVector(axis, j * 0.064)
      const left = mid.clone().sub(side),
        right = mid.clone().add(side)
      const value = 0.66 + r() * 0.79
      for (const p of [base, left, end, end, right, base])
        mesh.vertex(p, normal, p === base ? 0.64 : value)
    }
  }
  return mesh.build()
}

// A broken escarpment with slanted strata, an undercut and a weathered
// shoulder. Build the rim from the same ring so the cap never floats.
export function outcrop() {
  const v: number[] = [],
    indices: number[] = [],
    colors: number[] = []
  const rings = [
    [-1, 0.8, 0.58],
    [-0.15, 1, 0.74],
    [0.12, 0.98, 0.98],
    [0.18, 0.92, 0.74],
    [0.21, 0.98, 1.1],
    [0.61, 0.82, 0.84],
    [0.85, 0.59, 1.26],
    [0.92, 0.49, 1.46],
  ]
  const sides = 11
  for (const [j, [y, width, shade]] of rings.entries()) {
    for (let k = 0; k < sides; k++) {
      const a = (k * 2 * PI) / sides,
        s = width * (1 + 0.16 * sin(a * 3) + 0.068 * cos(a * 5 + j))
      const x = cos(a) * s,
        z = sin(a) * s
      v.push(x + y * 0.16, y + 0.11 * x - 0.12 * z + 0.052 * sin(4 * a + 0.16 * j), z)
      colors.push(shade, shade, shade)
      const p = j * sides + k,
        q = j * sides + ((k + 1) % sides)
      if (j) indices.push(p - sides, p, q, q, q - sides, p - sides)
    }
  }
  const top = (rings.length - 1) * sides
  for (let i = 1; i < sides - 1; i++) indices.push(top, top + i + 1, top + i, 0, i, i + 1)
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(v, 3))
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  g.setIndex(indices)
  const rock = g.toNonIndexed()
  rock.computeVertexNormals()
  return rock
}
