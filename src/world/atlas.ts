import type { Patch } from './frontier'

export type Observation = Pick<Patch, 'id' | 'world' | 'view' | 'points' | 'axes' | 'created' | 'source'>
export type Section = { scan: Observation; index: number }
export type Cluster = Section[]
const { abs, min, max, hypot, floor } = Math
const size = 0.32

function compatible(a: Section, b: Section, distance: number) {
  const s = a.scan,
    t = b.scan,
    i = a.index * 7,
    j = b.index * 7
  const p = s.points,
    q = t.points
  if (s.id === t.id || s.world !== t.world || p[i + 6] <= 0 || q[j + 6] <= 0) return false
  if (hypot(s.view.x - t.view.x, s.view.z - t.view.z) < 1.5) return false
  if (distance > min(size, 0.48 * min(p[i + 6], q[j + 6]))) return false
  const error = abs(p[i + 3] - q[j + 3]) + abs(p[i + 4] - q[j + 4]) + abs(p[i + 5] - q[j + 5])
  if (error > 0.42) return false
  if (!s.axes || !t.axes) return true
  const n = normal(s.axes, a.index * 6),
    m = normal(t.axes, b.index * 6)
  if (n[0] * m[0] + n[1] * m[1] + n[2] * m[2] < 0.78) return false
  // Two close, parallel surfaces separated along their normals are not one sheet.
  const gap = (v: number[]) =>
    abs(v[0] * (p[i] - q[j]) + v[1] * (p[i + 1] - q[j + 1]) + v[2] * (p[i + 2] - q[j + 2]))
  return max(gap(n), gap(m)) <= 0.018 + 0.14 * min(p[i + 6], q[j + 6])
}
function normal(a: Float32Array, i: number) {
  const x = a[i + 1] * a[i + 5] - a[i + 2] * a[i + 4]
  const y = a[i + 2] * a[i + 3] - a[i] * a[i + 5]
  const z = a[i] * a[i + 4] - a[i + 1] * a[i + 3]
  const norm = hypot(x, y, z) || 1
  return [x / norm, y / norm, z / norm]
}
function distance(a: Section, b: Section) {
  const i = a.index * 7,
    j = b.index * 7,
    p = a.scan.points,
    q = b.scan.points
  return hypot(p[i] - q[j], p[i + 1] - q[j + 1], p[i + 2] - q[j + 2])
}
function hashCell(x: number, y: number, z: number) {
  // Hash collisions only add candidates. The full position is checked below.
  return Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)
}

// Local sections of the same world are restricted to overlapping neighborhoods.
// Match the closest compatible cluster. Require agreement on EVERY pair, since
// noisy agreement A~B and B~C cannot safely imply A~C. One vote per camera.
export function validSample(scan: Observation, i: number) {
  const p = scan.points,
    r = abs(p[i + 6])
  if (!(r > 0 && r <= 3.2) || !Number.isFinite(p[i] + p[i + 1] + p[i + 2])) return false
  for (let k = i + 3; k < i + 6; k++) if (!(p[k] >= 0 && p[k] <= 1)) return false
  if (!scan.axes) return true
  const offset = (i / 7) * 6,
    a = scan.axes
  const u = hypot(a[offset], a[offset + 1], a[offset + 2])
  const v = hypot(a[offset + 3], a[offset + 4], a[offset + 5])
  if (!(min(u, v) > 0.00001 && max(u, v) <= r)) return false
  // Bound the actual aspect ratio even when the axes are nearly parallel.
  // det / trace² = k² / (1 + k²)² for singular value ratio k >= 1.
  const dot = a[offset] * a[offset + 3] + a[offset + 1] * a[offset + 4] + a[offset + 2] * a[offset + 5]
  const det = (u * v) ** 2 - dot ** 2
  return det > (6 / 37) ** 2 * (u * u + v * v) ** 2
}
export function overlaps(views: Observation[]) {
  const cells = new Map<number, Cluster[]>(),
    groups: Cluster[] = []
  const ordered = views.slice().sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  for (const scan of ordered) {
    const p = scan.points,
      start = groups.length
    for (let i = 0; i < p.length; i += 7) {
      if (!validSample(scan, i)) continue
      const sample = { scan, index: i / 7 }
      let best: Cluster | undefined
      if (p[i + 6] > 0 && cells.size) {
        const radius = min(size, 0.48 * p[i + 6])
        let nearest = radius + 1e-7
        for (let x = floor((p[i] - radius) / size); x <= floor((p[i] + radius) / size); x++)
          for (let y = floor((p[i + 1] - radius) / size); y <= floor((p[i + 1] + radius) / size); y++)
            for (
              let z = floor((p[i + 2] - radius) / size);
              z <= floor((p[i + 2] + radius) / size);
              z++
            ) {
              const bucket = cells.get(hashCell(x, y, z))
              if (!bucket) continue
              for (const group of bucket) {
                if (group[group.length - 1].scan === scan) continue
                const d = distance(group[0], sample)
                if (d >= nearest) continue
                if (
                  group.every((other, k) => compatible(other, sample, k ? distance(other, sample) : d))
                ) {
                  best = group
                  nearest = d
                }
              }
            }
      }
      if (best) best.push(sample)
      else groups.push([sample])
    }
    // Defer insertion until the next camera so dense scans never match themselves.
    for (let k = start; k < groups.length; k++) {
      const i = groups[k][0].index * 7
      if (p[i + 6] <= 0) continue
      const key = hashCell(floor(p[i] / size), floor(p[i + 1] / size), floor(p[i + 2] / size))
      let bucket = cells.get(key)
      if (!bucket) cells.set(key, (bucket = []))
      bucket.push(groups[k])
    }
  }
  return groups
}

const linear = (x: number) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)

// Partition-of-unity blend in linear light. Keep the sharpest tangent frame
// instead of averaging basis vectors, which may point in opposite directions.
export function glue(group: Cluster) {
  let w = 0,
    x = 0,
    y = 0,
    z = 0,
    r = 0,
    g = 0,
    b = 0
  let sharpest = group[0],
    finest = Infinity
  for (const item of group) {
    const p = item.scan.points,
      i = item.index * 7
    const scale = abs(p[i + 6]),
      weight = 1 / max(0.0001, scale * scale)
    if (scale < finest) {
      sharpest = item
      finest = scale
    }
    w += weight
    x += weight * p[i]
    y += weight * p[i + 1]
    z += weight * p[i + 2]
    r += weight * linear(p[i + 3])
    g += weight * linear(p[i + 4])
    b += weight * linear(p[i + 5])
  }
  const { scan, index } = sharpest
  let axes: ArrayLike<number>
  if (scan.axes) axes = scan.axes.subarray(index * 6, index * 6 + 6)
  else {
    // Old scans stored only a diameter and capture direction.
    const a = scan.view.yaw,
      s = finest * 0.27
    axes = [Math.cos(a) * s, 0, -Math.sin(a) * s, 0, s, 0]
  }
  return { x: x / w, y: y / w, z: z / w, r: r / w, g: g / w, b: b / w, axes }
}
