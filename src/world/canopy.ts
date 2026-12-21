import * as T from 'three/webgpu'
import { random, type Design } from '../model'
import { palettes, type chunk } from './land'
import { hues } from './field'
import { allocate, writeGaussian } from './gaussians'
import { gaussianMesh } from './splat-renderer'

// A small deterministic field on the tree crowns gives even the offline
// renderer soft silhouettes. Never include this layer in camera evidence.
export function canopy(c: ReturnType<typeof chunk>, design: Design, illustrated = false) {
  const perTree = illustrated ? 10 : 48
  const count = c.canopies.length * perTree
  const field = allocate(count)
  const order = new Uint32Array(6 * count)
  const randomValue = random(c.seed ^ 17839)
  const palette = palettes[design.biome],
    bloom = design.biome === 'bloom'
  const dark = new T.Color(illustrated ? hues[design.biome][6] : palette[4])
  const light = new T.Color(
    illustrated ? hues[design.biome][bloom ? 2 : 1] : bloom ? palette[5] : palette[0],
  )
  const tint = new T.Color()
  let i = 0
  for (const tree of c.canopies) {
    const { x, y, z, h, spread } = tree
    const phase = randomValue() * Math.PI * 2
    for (let j = 0; j < perTree; j++, i++) {
      const t = (j + randomValue()) / perTree
      const angle = phase + 2.39996323 * j
      const dx = Math.cos(angle),
        dz = Math.sin(angle)
      // V3 stores a center and radius per broadleaf branch. Lay fine
      // half-ellipses on the outside of those exact animated clusters.
      const branch = illustrated && spread === 1
      const radius = branch
        ? h * Math.sqrt(1 - (2 * t - 1) ** 2)
        : h * spread * (bloom ? Math.sqrt(1 - (2 * t - 1) ** 2) : 1 - 0.83 * t)
      const reach = radius * (branch ? 1.08 + randomValue() * 0.12 : 0.74 + 0.39 * randomValue())
      const height = branch ? h * 0.72 * (2 * t - 1) : h * (bloom ? 0.46 + 0.61 * t : 0.19 + 0.78 * t)
      const width = illustrated
        ? Math.min(0.155, h * (branch ? 0.072 : 0.023))
        : h * (bloom ? 0.092 : 0.021) + radius * 0.12
      const slope = bloom ? 0.26 : -0.53
      tint.copy(dark).lerp(light, (bloom ? 0.25 : 0.04) + t * 0.34 + randomValue() * 0.25)
      if (design.biome === 'frost' && j % 3 === 1) tint.set('#ddecfc')
      tint.multiplyScalar(0.59 + t * 0.38 + 0.32 * Math.max(0, dz - dx))
      writeGaussian(
        field,
        i,
        {
          x: x + dx * reach,
          y: y + height,
          z: z + dz * reach,
          r: tint.r,
          g: tint.g,
          b: tint.b,
          axes: [
            dx * width,
            slope * width,
            dz * width,
            -dz * width * 0.68,
            width * 0.43,
            dx * width * 0.68,
          ],
        },
        illustrated ? 0.57 : bloom ? 0.72 : 0.81,
        -1,
      )
      const v = 4 * i
      order.set([v, v + 1, v + 2, v, v + 2, v + 3], i * 6)
    }
  }
  return gaussianMesh({ ...field, stable: 0, now: 0 }, order, true)
}
