import type { Pose, World } from '../model'
import { makeTile, type Tile, type TileJob } from './field'
import { grid } from './land'

export const tileId = (i: number, j: number) => i + ',' + j
export function schedule(p: Pose, vx: number, vz: number) {
  const x = grid(p.x),
    z = grid(p.z)
  const aheadX = -Math.sin(p.yaw) + vx * 0.12,
    aheadZ = -Math.cos(p.yaw) + vz * 0.12
  const ring = []
  for (let i = x - 4; i <= x + 4; i++)
    for (let j = z - 4; j <= z + 4; j++) {
      const d = Math.hypot(i - x, j - z)
      if (d > 3.72) continue
      const score =
        d -
        (0.42 * ((i - x) * aheadX + (j - z) * aheadZ)) / Math.max(0.1, d * Math.hypot(aheadX, aheadZ))
      ring.push({ i, j, near: d < 1.5, key: tileId(i, j), score })
    }
  return ring.sort((a, b) => a.score - b.score)
}

// One job in flight, two completed tiles at most. A change of course
// reprioritizes the pending work and drops stale results before GPU upload.
export class TerrainStream {
  private worker?: Worker
  private waiting?: (t: Tile | undefined) => void
  private closed = false
  private queue: Tile[] = []
  private tasks: ReturnType<typeof schedule> = []
  private stamp = ''
  private lastX: number
  private lastZ: number
  private velocity = [0, 0]
  constructor(
    private w: World,
    p: Pose,
  ) {
    this.lastX = p.x
    this.lastZ = p.z
    try {
      const worker = (this.worker = new Worker(new URL('./terrain.worker.ts', import.meta.url), {
        type: 'module',
      }))
      worker.onmessage = ({ data }: MessageEvent<Tile>) => this.finish(data)
      worker.onerror = () => {
        worker.terminate()
        this.worker = undefined
        this.finish(undefined)
      }
    } catch {
      this.worker = undefined
    }
  }
  private finish(tile?: Tile) {
    const done = this.waiting
    this.waiting = undefined
    done?.(tile)
  }
  private async generate({ i, j, near }: TileJob | ReturnType<typeof schedule>[number]) {
    const job = {
      world: { seed: this.w.seed, design: this.w.design, prompt: this.w.prompt, atlas: this.w.atlas },
      i,
      j,
      near,
    }
    if (this.worker) {
      const t = await new Promise<Tile | undefined>((resolve) => {
        this.waiting = resolve
        this.worker!.postMessage(job)
      })
      if (t || this.closed) return t
    }
    return makeTile(job)
  }
  async prime(p: Pose, put: (t: Tile) => void) {
    for (const entry of schedule(p, 0, 0).slice(0, 9)) {
      const tile = await this.generate(entry)
      if (this.closed || !tile) return
      put(tile)
    }
  }
  tick(
    p: Pose,
    dt: number,
    live: Map<string, { near: boolean }>,
    put: (t: Tile) => void,
    remove: (key: string) => void,
  ) {
    const v = this.velocity
    v[0] = v[0] * 0.76 + ((p.x - this.lastX) * 0.24) / Math.max(0.01, dt)
    v[1] = v[1] * 0.76 + ((p.z - this.lastZ) * 0.24) / Math.max(0.01, dt)
    this.lastX = p.x
    this.lastZ = p.z
    const stamp = [
      grid(p.x),
      grid(p.z),
      Math.round(p.yaw * 3),
      Math.round(v[0] / 7),
      Math.round(v[1] / 7),
    ].join('/')
    if (stamp !== this.stamp) {
      this.stamp = stamp
      this.tasks = schedule(p, v[0], v[1])
      const desired = new Set(this.tasks.map((t) => t.key))
      for (const id of live.keys()) if (!desired.has(id)) remove(id)
    }
    const tile = this.queue.shift()
    if (tile) {
      const key = tileId(tile.i, tile.j)
      if (
        live.get(key)?.near !== tile.near &&
        this.tasks.some((t) => t.key === key && t.near === tile.near)
      )
        put(tile)
    }
    if (!this.waiting && !this.closed) {
      const task = this.tasks.find((t) => live.get(t.key)?.near !== t.near)
      if (task)
        void this.generate(task).then((tile) => {
          if (tile && !this.closed) this.queue.push(tile)
        })
    }
  }
  stop() {
    this.closed = true
    this.worker?.terminate()
    this.finish()
    this.queue = []
  }
}
