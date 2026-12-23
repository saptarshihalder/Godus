import type { Pose } from '../model'
export type Anchor = { id: string; x: number; y: number; z: number; yaw: number }
export type Patch = {
  id: string
  world: string
  view: Anchor
  image?: string
  source?: 'cloud' | 'local' | 'guide'
  revision?: number
  appearance?: string
  points: Float32Array
  // One pair of tangent vectors per sample. Older IndexedDB saves omit them.
  axes?: Float32Array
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
