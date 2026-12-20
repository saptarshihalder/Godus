import { glue, overlaps, type Observation } from './atlas'

export type Direction = [number, number, number]
export type Surface = ReturnType<typeof glue>
export const lifetime = 180
const bins = 4096

// Emit a perspective-correct, +/- 3 sigma quad. The two (possibly sheared)
// tangent axes are in world units. Fragments reconstruct their Gaussian from UV.
export function allocate(count: number) {
  return {
    position: new Float32Array(count * 12),
    color: new Float32Array(count * 12),
    uv: new Float32Array(count * 8),
    life: new Float32Array(count * 8),
    centers: new Float32Array(count * 3),
  }
}
export type Buffers = ReturnType<typeof allocate>
export function writeGaussian(
  field: Buffers, i: number, s: Surface, opacity: number, remaining: number,
) {
  const a = s.axes
  field.centers.set([s.x,s.y,s.z], i*3)
  for (let j = 0; j < 4; j++) {
    const u = j === 0 || j === 3 ? -3 : 3, v = j < 2 ? -3 : 3
    const k = 4*i+j
    field.position[3*k]   = s.x + u*a[0] + v*a[3]
    field.position[3*k+1] = s.y + u*a[1] + v*a[4]
    field.position[3*k+2] = s.z + u*a[2] + v*a[5]
    field.color[3*k] = s.r
    field.color[3*k+1] = s.g
    field.color[3*k+2] = s.b
    field.uv[2*k] = u
    field.uv[2*k+1] = v
    field.life[2*k] = opacity
    field.life[2*k+1] = remaining
  }
}
export function reconstruct(scans: Observation[], now: number) {
  const groups = overlaps(scans).filter(group =>
    group.length > 1 || now - group[0].scan.created < lifetime * 1000,
  )
  const field = allocate(groups.length)
  let stable = 0
  for (const [i, group] of groups.entries()) {
    const confirmed = group.length > 1, { scan, index } = group[0]
    const age = Math.max(0, (now-scan.created)/1000)
    const edge = scan.points[index*7+6] < 0
    if (confirmed) stable++
    // A low-resolution resample of the current scene should never paint
    // over its own fine texture. Retain more weight for generated detail.
    const resampled = group.every(({scan}) => scan.source === 'guide' || scan.source === 'local')
    const opacity = (confirmed ? 0.89 : edge ? 0.39 : 0.64) * (resampled ? 0.18 : 1)
    writeGaussian(field,i,glue(group),opacity,
      confirmed ? -1 : lifetime-age)
  }
  return { ...field, stable, now }
}
export type Field = Omit<ReturnType<typeof reconstruct>, 'centers'>

// Counting sort by camera-space z. Translation subtracts a common constant
// from every depth, so a new permutation is only needed after rotation.
export function depthOrder(centers: Float32Array, dir: Direction) {
  const n = centers.length/3
  const depths = new Float32Array(n), offsets = new Uint32Array(bins)
  let near = Infinity, far = -Infinity
  for (let i = 0; i < n; i++) {
    depths[i] = centers[i*3]*dir[0] + centers[i*3+1]*dir[1] + centers[i*3+2]*dir[2]
    near = Math.min(near,depths[i])
    far = Math.max(far,depths[i])
  }
  const scale = (bins-1)/Math.max(1e-6,far-near)
  for (let i = 0; i < n; i++) {
    const bucket = Math.min(bins-1, Math.floor((far-depths[i])*scale))
    depths[i] = bucket
    offsets[bucket]++
  }
  let total = 0
  for (let i = 0; i < bins; i++) {
    const count = offsets[i]
    offsets[i] = total
    total += count
  }
  const order = new Uint32Array(n*6)
  for (let i = 0; i < n; i++) {
    const j = 6*offsets[depths[i]]++, v = i*4
    order[j] = order[j+3] = v
    order[j+1] = v+1
    order[j+2] = order[j+4] = v+2
    order[j+5] = v+3
  }
  return order
}

export type SortRequest = { version: number; dir: Direction; scans?: Observation[] }
export type SortResult = { version: number; order: Uint32Array; field?: Field }
