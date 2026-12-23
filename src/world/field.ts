import { hash, random, type World, type Design } from '../model'

export const span = 48
export function nearestCamp(x: number, z: number) {
  const step = 3 * span
  return { x: Math.round((x + 13) / step) * step - 13, z: Math.round((z + 13) / step) * step - 13 }
}
function campDistance(x: number, z: number) {
  const c = nearestCamp(x, z)
  return hypot(x - c.x, z - c.z)
}
export type Region = Pick<World, 'seed' | 'design' | 'prompt' | 'atlas'>
export type TileJob = { world: Region; i: number; j: number; near: boolean }
const { sin, abs, floor, max, min, hypot } = Math
const sat = (x: number) => max(0, min(1, x))
export function ramp(a: number, b: number, x: number) {
  const t = sat((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
function at(x: number, y: number, s: number) {
  let v = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1031)
  v = Math.imul(v ^ (v >>> 13), 1274126177)
  return ((v ^ (v >>> 16)) >>> 0) / 4294967296
}
export function noise(x: number, y: number, s: number) {
  const i = floor(x),
    j = floor(y),
    u = ramp(0, 1, x - i),
    v = ramp(0, 1, y - j)
  return (
    (1 - v) * (at(i, j, s) * (1 - u) + at(i + 1, j, s) * u) +
    v * (at(i, j + 1, s) * (1 - u) + at(i + 1, j + 1, s) * u)
  )
}
export function path(z: number, w: Region) {
  if (w.atlas && (w.atlas.place || Math.abs(z + 28) < 19)) return 0
  // Keep a level spot for arrival and bring the path back to the landmark.
  const bend =
    2.8 * sin((z + 28) * 0.151) * ramp(5, -6, z) +
    ramp(34, 86, abs(z)) * 9 * sin(z * 0.043 + (w.seed % 4096) * 0.001534)
  return w.atlas ? bend * ramp(19, 35, abs(z + 28)) : bend
}
export function streamX(z: number, w: Region) {
  return (
    12 +
    5 * sin(z * 0.088 + 1.1) +
    2.1 * sin(z * 0.183) +
    ramp(30, 85, abs(z)) * 17 * sin(z * 0.04 + (w.seed % 7919) * 0.000793)
  )
}
export function basin(w: Region, x: number, z: number) {
  // The same analytic surface drives mesh generation, feet and physics.
  if (w.atlas) {
    const t = w.atlas.terrain
    const seed = w.seed,
      dx = abs(x - path(z, w))
    const a = noise(x / 43, z / 48, seed),
      b = noise(x / 13, z / 17, seed + 7)
    const rough = noise(x / 4, z / 4, seed + 12)
    let rise = 11 * a * a + 2 * b + rough * 0.45
    if (t.form === 'rock') rise = 3.6 * floor(rise / 2) + 6 * b + 7 * abs(a - 0.5)
    if (t.form === 'terrace') {
      const step = rise * 0.8
      rise = (floor(step) + ramp(0.72, 0.95, step - floor(step))) * 1.4
    }
    if (t.form === 'dunes')
      rise = (0.5 + 0.5 * sin(x * 0.29 + z * 0.13 + b * 4)) ** 2 * (3 + 5 * a) + 2 * a
    if (t.form === 'town') rise = floor(a * 4) * 0.5
    if (t.form === 'river') rise *= 0.55 + 0.45 * b
    const level = 1.55
    let ground = level + ((rise * t.relief) / 100 + (rough - 0.5) * 0.24) * ramp(3, 39, dx)
    const center = t.dist + (t.form === 'town' ? 0 : sin(z * 0.076) * 3.3 + sin(z * 0.032) * 5.2)
    if (t.width) {
      let bank = abs(x - center) - t.width
      if (t.id === 'island') bank = min(bank, 23 - hypot(x, z + 22) + 12 * b)
      if (t.id === 'lake' || t.id === 'oasis' || t.id === 'frozen lake')
        bank = hypot(x - center, (z + 24) * 0.5) - t.width
      if (t.id === 'delta' || t.id === 'swamp' || t.id === 'marsh')
        bank = min(bank, abs(x + center + sin(z * 0.12) * 9) - 5)
      ground += (-2 - ground) * (1 - ramp(-2, 2, bank)) * ramp(2, 6, dx)
    }
    const plaza = 1 - ramp(11, 15, abs(x))
    const zone = 1 - ramp(16, 21, abs(z + 28))
    const pad = w.atlas.subjects.length || w.atlas.classic ? plaza * zone : 0
    const road = t.form === 'town' ? 1 - ramp(8, 11, dx) : 0
    return ground + (level - ground) * max(road, pad)
  }
  const s = w.seed,
    b = w.design.biome
  const dx = abs(path(z, w) - x)
  const d = abs(x - streamX(z, w))
  const width = b === 'isles' ? 14 : b === 'bloom' ? 8 : b === 'ember' ? 2.8 : 5.3
  const ridge = noise(x * 0.016, z * 0.016, s),
    crease = noise(x * 0.042 + ridge, z * 0.042, s + 40)
  const blocks = 14 * ridge + 7 * crease
  const shelf = floor(blocks / 3) + ramp(0.27, 0.69, blocks / 3 - floor(blocks / 3))
  const slope = ramp(6, 58, dx)
  const peak = (b === 'isles' ? 0.52 : 1) * w.design.relief * slope
  const relief = peak * (shelf * 2.25 + 21 * max(0, ridge - 0.54) + 1.6 * noise(x * 0.14, z * 0.14, s))
  const high =
    1.34 +
    sin(z * 0.084) * 0.45 +
    sin(x * 0.14) * 0.38 +
    relief +
    (noise(x * 0.086, z * 0.086, s) - 0.4) * 1.23 * ramp(1, 7, dx)
  const shore = ramp(width - 1.7, width + 4.2, d)
  const crossing = ramp(26, 43, abs(z))
  const bed = 1 - shore
  const valley = high * shore - (b === 'ember' ? 0.9 : 2.2) * bed
  const land = high + (valley - high) * max(crossing, ramp(2, 6, dx))
  // Flatten each rest stop around its full footprint.
  const camp = 1 - ramp(5, 11, campDistance(x, z))
  return land * (1 - camp) + camp * 2.1
}
export function field(w: Region, x: number, z: number) {
  const y = basin(w, x, z),
    dx = basin(w, x + 0.5, z) - basin(w, x - 0.5, z),
    dz = basin(w, x, z + 0.5) - basin(w, x, z - 0.5)
  const slope = hypot(dx, dz)
  const moisture = sat(0.76 - ramp(0, 6, y) * 0.56 + 0.37 * noise(x * 0.052, z * 0.052, w.seed + 10))
  const lee = sat(0.52 + dx * 0.26 + dz * 0.22)
  const exposure = sat(0.35 + lee * 0.45 + y * 0.018)
  const pocket = sat((basin(w, x + 2, z + 2) + basin(w, x - 2, z - 2) - 2 * y) * 0.34)
  const city = w.atlas?.terrain.form === 'town'
  const trail = city
    ? 1 - ramp(3.4, 4, abs(x - path(z, w)))
    : 1 - ramp(0.76, 1.48, abs(x - path(z, w)) + noise(x * 0.57, z * 0.57, w.seed) * 0.53)
  const camp = w.atlas ? 0 : 1 - ramp(3.6, 6.5, campDistance(x, z))
  const density =
    (w.atlas ? (city ? 0.06 : min(1, w.atlas.terrain.trees * 0.048)) : 1) *
    (1 - max(trail, camp)) *
    ramp(0.12, 0.7, y) *
    (1 - ramp(0.34, 1.08, slope)) *
    (0.54 + moisture * 0.5)
  return { y, dx, dz, moisture, exposure, pocket, slope, trail: max(trail, camp), density }
}
// Meadow shade, sun, dry tips, exposed rock, path, distant cliffs, leaves.
export const hues: Record<Design['biome'], number[]> = {
  rift: [0x4c9458, 0xaad448, 0xffce51, 0x70808a, 0xecba6f, 0x51678b, 0x549c48],
  bloom: [0x429077, 0x8cc55c, 0xffb9cd, 0x746d87, 0xf6c796, 0x6a6598, 0xff80ab],
  ember: [0x937038, 0xd3973c, 0xffce63, 0x975e4a, 0xf4bc76, 0x80526e, 0xd57a22],
  frost: [0x9fc8e2, 0xf2fbff, 0xbad6f2, 0x657797, 0xd8eff4, 0x536ba0, 0x267985],
  isles: [0x1a9e76, 0x91db54, 0xffdd76, 0x568980, 0xffde94, 0x35709d, 0x239b70],
}
export type RGB = [number, number, number]
export const rgb = (hex: number): RGB =>
  [hex >> 16, (hex >> 8) & 255, hex & 255].map((x) => ((x / 255 + 0.055) / 1.055) ** 2.4) as RGB
export function mixRGB(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
}
export type Tree = { x: number; y: number; z: number; h: number; seed: number; pine: boolean }
export type Rock = { x: number; y: number; z: number; r: number; h: number; turn: number }
// Warm meadow prompts change the vegetation, including its silhouette.
// Keep the trail, camps and the deterministic tree stream independent.
export function season(w: Region) {
  if (w.design.biome !== 'rift' && w.design.biome !== 'isles') return 'normal'
  if (/autumn|fall foliage|maple|rust.red/i.test(w.prompt)) return 'autumn'
  return /golden|wheat|harvest|savann|amber|tall grass/i.test(w.prompt) ? 'harvest' : 'normal'
}
export function makeTile({ world: w, i, j, near }: TileJob) {
  const seed = hash([w.seed, i, j, 'terrain'].join('/')),
    r = random(seed)
  const b = w.design.biome,
    p = hues[b].map(rgb)
  if (w.atlas) {
    const t = w.atlas.terrain
    p[1] = rgb(t.tint)
    p[0] = mixRGB(p[1], p[3], 0.55)
    if (t.form === 'town') p[4] = rgb(0x756e68)
    if (t.trees === 0) p[2] = p[1]
  }
  const warm = season(w) !== 'normal'
  if (warm) {
    p[0] = rgb(0x8e983b)
    p[1] = rgb(0xe7b236)
    p[2] = rgb(0xffdf66)
  }
  const n = near ? 64 : 32,
    stride = n + 1
  const positions = new Float32Array(stride * stride * 3),
    normals = new Float32Array(positions.length),
    colors = new Float32Array(positions.length)
  const ox = (i - 0.5) * span,
    oz = (j - 0.5) * span
  for (let a = 0; a <= n; a++)
    for (let k = 0; k <= n; k++) {
      const x = ox + (k * span) / n,
        z = oz + (a * span) / n,
        idx = 3 * (a * stride + k)
      const f = field(w, x, z),
        h = f.y
      const len = hypot(1, f.dx, f.dz)
      positions.set([x, h, z], idx)
      normals.set([-f.dx / len, 1 / len, -f.dz / len], idx)
      const patch = noise(x * 0.16, z * 0.16, w.seed),
        speck = noise(x * 1.2, z * 1.2, w.seed + 6)
      let c = mixRGB(p[0], p[1], sat(patch * 0.64 + 0.93 - f.moisture * 0.94 + speck * 0.12))
      c = mixRGB(c, p[2], ramp(0.38, 0.19, f.moisture) * 0.59)
      c = mixRGB(c, p[3], ramp(0.41, 0.89, f.slope + speck * 0.13))
      c = mixRGB(c, p[4], max(f.trail, ramp(0.73, 0, h) * 0.83))
      const v = (0.79 + speck * 0.19 + patch * 0.18) * (1 - f.pocket * 0.39)
      colors.set([c[0] * v, c[1] * v, c[2] * v], idx)
    }
  // Odd boundary vertices sit on the chord of the coarse grid. Both
  // neighboring detail levels use the very same positions and attributes.
  if (near)
    for (let k = 1; k < n; k += 2)
      for (const end of [0, n]) {
        for (const [at, delta] of [
          [k + end * stride, 1],
          [end + k * stride, stride],
        ]) {
          for (const buffer of [positions, normals, colors])
            for (let c = 0; c < 3; c++) {
              const idx = 3 * at + c
              buffer[idx] = (buffer[idx - 3 * delta] + buffer[idx + 3 * delta]) * 0.5
            }
        }
      }
  const trees: Tree[] = [],
    rocks: Rock[] = []
  const tree = (x: number, z: number, h: number, pine: boolean) => {
    trees.push({ x, y: basin(w, x, z), z, h, pine, seed: hash([x, z, w.seed].join(':')) })
  }
  if (!w.atlas && !i && !j && b !== 'ember') {
    tree(-9.3 - r() * 2, -3.6 + r() * 2, 7.2 + r() * 2.4, b === 'frost')
    tree(-17.3, -15, 10.2, b === 'frost')
    if (basin(w, 8.3, 1.1) > 0.3) tree(8.3, 1.1, 6.6 + r() * 2, b === 'frost')
  }
  for (let k = 0; k < 90; k++) {
    const x = ox + span * r(),
      z = oz + span * r(),
      h = basin(w, x, z),
      dist = abs(x - path(z, w))
    if (
      h < 0.52 ||
      (w.atlas && ((w.atlas.place && dist < 22) || (abs(x) < 22 && abs(z + 28) < 18))) ||
      dist < 3.5 ||
      campDistance(x, z) < 6 ||
      hypot(x, z + 28) < 14 ||
      (!i && !j && z < 11 && abs(x) < 11)
    )
      continue
    const patch = noise(x * 0.042, z * 0.042, w.seed + 5)
    if (r() < w.design.foliage * (0.09 + patch * patch * 0.69)) {
      tree(
        x,
        z,
        3 + r() ** 1.5 * 7,
        b === 'frost' || (b !== 'bloom' && b !== 'isles' && (h > 9 || r() < 0.22)),
      )
    } else if (r() < (w.atlas?.terrain.form === 'town' ? 0 : 0.36)) {
      const size = 0.28 + r() ** 3 * (dist > 19 ? 4.4 : 1.32)
      rocks.push({ x, y: h - size * 0.31, z, r: size, h: size * (0.48 + r() * 1.55), turn: r() * 6.28 })
    }
  }
  // Each record stores position, stem length, direction, exposure and tint.
  // Generate denser cells near paths. LOD changes never advance the tree RNG.
  const clumps: number[] = [],
    blooms: number[] = []
  if (near) {
    const grass = random(seed ^ 9344)
    // Stratify extra samples along both shoulders. Interleave them with
    // the base distribution so a reduced draw count still covers the road.
    const samples = i === 0 ? 13800 : 8200
    for (let q = 0; q < samples; q++) {
      const z = oz + grass() * span
      const roadside = i === 0 && q % 3 === 0
      const x = roadside
        ? path(z, w) + (grass() < 0.5 ? -1 : 1) * (0.54 + grass() ** 1.55 * 4.25)
        : ox + grass() * span
      if (x < ox || x >= ox + span) continue
      const u = ((x - ox) * n) / span,
        v = ((z - oz) * n) / span,
        col = floor(u),
        row = floor(v)
      const o = (row * stride + col) * 3
      const interp = (array: Float32Array, c: number) => {
        const i = o + c,
          a = u - col,
          d = v - row
        return (
          (1 - d) * ((1 - a) * array[i] + a * array[i + 3]) +
          d * ((1 - a) * array[i + stride * 3] + a * array[i + stride * 3 + 3])
        )
      }
      const y = interp(positions, 1)
      if (w.atlas && abs(x) < 11 && abs(z + 28) < 16 && (w.atlas.subjects.length || w.atlas.classic))
        continue
      if (
        y < 0.1 ||
        abs(x - path(z, w)) < 0.53 ||
        (!w.atlas && campDistance(x, z) < 4) ||
        interp(normals, 1) < 0.72
      )
        continue
      const sample = field(w, x, z)
      const cover =
        b === 'frost'
          ? 0.24
          : b === 'ember'
            ? roadside
              ? 0.89
              : 0.3 + 0.57 * ramp(0.38, 0.67, noise(x * 0.124, z * 0.142, w.seed + 422))
            : 1
      if (grass() > sample.density * cover * (roadside ? 1.42 : 1)) continue
      const patch = noise(x * 0.22, z * 0.22, w.seed + 30)
      const len = (0.24 + grass() * 0.48 + patch * 0.24) * (b === 'frost' ? 0.68 : warm ? 1.57 : 1)
      const gold = ramp(warm || b === 'ember' ? 0.32 : 0.59, warm ? 0.78 : 0.85, patch) * 0.92
      const tint = mixRGB(mixRGB(p[0], p[1], 0.3 + grass() * 0.67), p[2], gold)
      clumps.push(x, y - 0.048, z, len, grass() * 6.283, sample.exposure, ...tint)
      if (
        grass() < 0.008 + 0.095 * ramp(0.63, 0.9, noise(x * 0.36, z * 0.36, w.seed + 23)) &&
        b !== 'frost'
      )
        blooms.push(x, y, z, len, grass())
    }
  }
  return {
    i,
    j,
    n,
    near,
    seed,
    positions,
    colors,
    normals,
    trees,
    rocks,
    grass: new Float32Array(clumps),
    flowers: new Float32Array(blooms),
  }
}
export type Tile = ReturnType<typeof makeTile>
