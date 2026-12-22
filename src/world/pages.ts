import type { World, Pose, EventLog } from '../model'
import type { Patch } from './frontier'

export type Page = Pick<
  Patch,
  'id' | 'world' | 'view' | 'created' | 'source' | 'revision' | 'appearance'
>
export const cloudLimit = 8
export const archiveLimit = 64
export function header(p: Patch): Page {
  const { id, world, view, created, source, revision, appearance } = p
  return { id, world, view, created, source, revision, appearance }
}

export function appearance(w: World, state: { light: string; weather: string; flood: boolean }) {
  // Earlier captures include the dense fog and the old tower silhouette.
  return w.version === 3
    ? [w.atlas?'atlas1':'illustration2', state.light, state.weather, Number(state.flood)].join('/')
    : undefined
}

export function capacity(memoryGiB: number, compact: boolean) {
  return compact || memoryGiB <= 4 ? 2 : memoryGiB <= 8 ? 3 : 4
}

// Fetch the leading working set, including a retention bonus so nearby
// headings don't alternate the same two pages in and out of GPU memory.
export function workingSet(
  p: Pose,
  pages: Page[],
  loaded: ReadonlySet<string>,
  limit: number,
  vx = 0,
  vz = 0,
) {
  const lead = Math.min(1.1, 12 / Math.max(1, Math.hypot(vx, vz)))
  const x = p.x + lead * vx,
    z = p.z + lead * vz
  const out = pages.map((page) => {
    const a = page.view
    const d = Math.hypot(p.x - a.x, p.z - a.z)
    const aim = Math.cos(p.yaw - a.yaw)
    const predicted = Math.hypot(x - a.x, z - a.z)
    const score = 0.57 * d + 0.43 * predicted + 8 * (1 - aim) - (loaded.has(page.id) ? 4 : 0)
    return { page, score, d }
  })
  return out
    .filter((o) => o.d < 99)
    .sort((a, b) => a.score - b.score || a.page.id.localeCompare(b.page.id))
    .slice(0, limit)
    .map((o) => o.page)
}

// Reserve room for future streets. Collect a stereo pair at the first stop,
// then require a meaningful move or turn before spending another view.
export function needsCapture(p: Pose, pages: Page[]) {
  if (pages.length >= archiveLimit) return false
  const local = pages.filter(
    ({ view: v }) => Math.hypot(v.x - p.x, v.z - p.z) < 14 && Math.cos(v.yaw - p.yaw) > 0.45,
  )
  return local.length < 2
}
export function predictPose(p: Pose, vx: number, vz: number): Pose {
  const lead = Math.min(0.85, 9 / Math.max(1, Math.hypot(vx, vz)))
  return { ...p, x: p.x + lead * vx, z: p.z + lead * vz }
}

export function replayEdits(p: Patch, events: EventLog[]) {
  for (let j = p.revision ?? 0; j < events.length; j++) {
    const { op, where } = events[j]
    if (op.broken === undefined && !op.spawn && !op.asset) continue
    const x = where.x - 6 * Math.sin(where.yaw),
      z = where.z - 6 * Math.cos(where.yaw)
    for (let i = 0; i < p.points.length; i += 7) {
      const px = p.points[i],
        pz = p.points[i + 2]
      const main =
        (p.appearance && Math.abs(px) < 25 && Math.abs(pz + 28) < 3) ||
        (p.appearance?.startsWith('atlas1/') && Math.abs(px)<15 && Math.abs(pz+28)<17) ||
        Math.hypot(px, pz + 28) < 16 ||
        Math.hypot(Math.abs(px) - 4.6, pz + 2.8) < 1.6
      if ((op.broken !== undefined && main) || ((op.spawn||op.asset) && Math.hypot(px - x, pz - z) < (op.asset?13:6)))
        p.points[i + 6] = 0
    }
  }
  p.revision = events.length
  return p
}

export function cloudSlots(w: World, pages: Page[]) {
  const used = pages.filter((p) => p.source === 'cloud' || (!p.source && w.ai)).length
  return Math.max(0, cloudLimit - Math.max(w.cloudAttempts ?? 0, used))
}
