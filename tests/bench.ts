import { footprints, selectView, type Anchor } from '../src/world/frontier'
import type { Pose } from '../src/model'
export function benchmark(policy: 'uniform' | 'speculative') {
  const views: Anchor[] = [],
    observed = new Map<string, Set<string>>()
  let seen = 0,
    desired = 0
  for (let t = 0; t < 64; t++) {
    const p: Pose = {
      x: 4 * Math.sin(t * 0.2),
      y: 3,
      z: 10 - Math.min(t, 64 - t) * 2,
      yaw: t < 32 ? 0 : Math.PI,
      pitch: 0,
      fly: false,
    }
    if (t % 8 === 0) {
      const a = policy === 'uniform' ? { ...p, id: String(t) } : selectView(p, views)
      if (a) {
        views.push(a)
        for (const cell of footprints(a).keys()) {
          if (!observed.has(cell)) observed.set(cell, new Set())
          observed.get(cell)!.add([a.x, a.z].join(','))
        }
      }
    }
    for (const key of footprints({ ...p, id: 'actual' }).keys()) {
      desired++
      if (observed.has(key)) seen++
    }
  }
  return {
    policy,
    images: views.length,
    unique: observed.size,
    multiView: [...observed.values()].filter((o) => o.size > 1).length,
    coverage: Math.round((1000 * seen) / desired) / 10,
  }
}
if (process.argv[1].endsWith('bench.ts')) console.table([benchmark('uniform'), benchmark('speculative')])
