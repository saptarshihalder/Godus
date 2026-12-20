import type { Pose } from '../model'
export type Anchor = { id: string; x: number; y: number; z: number; yaw: number }
export type Patch = {
  id: string
  world: string
  view: Anchor
  image: string
  points: Float32Array
  confirmed: Uint8Array
  created: number
}
const { sin, cos, round, PI } = Math
// Predict walking, strafing, and a reversal. Discretise surfaces into world-space cells.
export function footprints(a: Anchor) {
  const cells = new Map<string, number>()
  for (let i = 1; i <= 7; i++)
    for (let j = -i; j <= i; j++) {
      const x = round((a.x + 4 * (j * cos(a.yaw) - i * sin(a.yaw))) / 4)
      const z = round((a.z - 4 * (i * cos(a.yaw) + j * sin(a.yaw))) / 4)
      cells.set(x + ',' + z, (1 - 0.45 * Math.abs(j / i)) / (1 + i * 0.12))
    }
  return cells
}
export function candidates(p: Pose): Anchor[] {
  const poses: Anchor[] = []
  const yaw = (round(p.yaw / (PI / 4)) * PI) / 4
  for (const angle of [0, -1, 1, 2, -2, 4]) {
    for (const [ahead, side] of [
      [0, 0],
      [10, 0],
      [6, -5],
      [6, 5],
    ]) {
      const x = round((p.x - ahead * sin(yaw) + side * cos(yaw)) / 2) * 2,
        z = round((p.z - ahead * cos(yaw) - side * sin(yaw)) / 2) * 2
      const a = yaw + (angle * PI) / 4
      poses.push({ x, y: p.y, z, yaw: a, id: [x, z, ((round((a * 4) / PI) % 8) + 8) % 8].join('_') })
    }
  }
  return poses
}
export function selectView(p: Pose, done: Anchor[]) {
  const seen = new Map<string, number>()
  for (const view of done) for (const k of footprints(view).keys()) seen.set(k, (seen.get(k) ?? 0) + 1)
  const options = candidates(p)
  if (!done.length) return options[0]
  const desired = new Map<string, number>()
  for (const [i, weight] of [
    [0, 1],
    [1, 0.9],
    [6, 0.52],
    [11, 0.52],
    [12, 0.25],
    [16, 0.25],
    [20, 0.2],
  ]) {
    for (const [k, s] of footprints(options[i])) desired.set(k, (desired.get(k) ?? 0) + s * weight)
  }
  let best: Anchor | undefined,
    score = 0
  for (const a of options) {
    if (done.some((v) => v.id === a.id)) continue
    let benefit = 0
    for (const [k, s] of footprints(a)) {
      const n = seen.get(k) ?? 0
      benefit += s * (desired.get(k) ?? 0) * (n === 0 ? 1 : n === 1 ? 0.94 : 0.045)
    }
    if (benefit > score) {
      score = benefit
      best = a
    }
  }
  return best
}
// Compare RGB and geometry in both directions. Never use a reprojected copy as a second view.
export function confirm(a: Patch, b: Patch) {
  if (a.id === b.id || a.world !== b.world || Math.hypot(a.view.x - b.view.x, a.view.z - b.view.z) < 1.5)
    return
  const cells = new Map<string, number[]>()
  const key = (x: number, y: number, z: number) => [round(x * 2), round(y * 2), round(z * 2)].join(',')
  for (let i = 0; i < a.points.length; i += 7) {
    if (a.points[i + 6] <= 0) continue
    const k = key(a.points[i], a.points[i + 1], a.points[i + 2])
    if (!cells.has(k)) cells.set(k, [])
    cells.get(k)!.push(i)
  }
  for (let j = 0; j < b.points.length; j += 7) {
    if (b.points[j + 6] <= 0) continue
    const p = b.points,
      q = a.points
    for (const i of cells.get(key(p[j], p[j + 1], p[j + 2])) ?? []) {
      if (Math.hypot(p[j] - q[i], p[j + 1] - q[i + 1], p[j + 2] - q[i + 2]) > 0.32) continue
      if (
        Math.abs(p[j + 3] - q[i + 3]) + Math.abs(p[j + 4] - q[i + 4]) + Math.abs(p[j + 5] - q[i + 5]) >
        0.42
      )
        continue
      a.confirmed[i / 7] = 1
      b.confirmed[j / 7] = 1
      break
    }
  }
}
