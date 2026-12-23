import { street } from '../atlas/scene'
import { shelter } from './life'
import * as T from 'three/webgpu'
import {
  attribute,
  vec3,
  mix,
  cameraPosition,
  smoothstep,
  sin,
  cos,
  positionGeometry,
  uniform,
  vec4,
  cameraViewMatrix,
} from 'three/tsl'
import { random, type World } from '../model'
import { type Tile, type Tree, hues, span, basin, path, season } from './field'
import { Batch, structure, type chunk } from './land'
import { type Paint } from './paint'

const { sin: S, cos: C } = Math
export function plant(
  b: Batch,
  w: World,
  t: Tree,
  near: boolean,
  crowns?: ReturnType<typeof chunk>['canopies'],
) {
  const { x, y, z, h } = t,
    r = random(t.seed)
  const biome = w.design.biome,
    red = season(w) === 'autumn' && !t.pine,
    base = new T.Color(red ? 0xe35428 : hues[biome][6]),
    dark = new T.Color(red ? 0x98253e : biome === 'bloom' ? 0x952d81 : 0x15546a)
  const tip = new T.Color(
    red
      ? 0xffce39
      : biome === 'bloom'
        ? 0xffdddf
        : biome === 'frost'
          ? 0xf5ffff
          : biome === 'ember'
            ? 0xffd579
            : 0xc7e535,
  )
  const root = new T.Vector3(x, y - h * 0.09, z),
    joint = new T.Vector3(x + (r() - 0.5) * h * 0.13, y + h * 0.42, z + (r() - 0.5) * h * 0.16)
  if (near) {
    const knee = root.clone().lerp(joint, 0.55)
    knee.x += h * 0.018 * C(t.seed)
    knee.z += h * 0.028 * S(t.seed)
    b.branch(root, knee, h * 0.077, '#704936')
    b.branch(knee, joint, h * 0.054, '#845539')
  } else b.branch(root, joint, h * 0.064, '#694128')
  if (near) {
    for (let k = 0; k < 4; k++) {
      const a = 1.57 * k + 1.1
      b.branch(
        new T.Vector3(x, y + 0.12 * h, z),
        new T.Vector3(x + C(a) * h * 0.17, y - 0.03 * h, z + S(a) * h * 0.16),
        h * 0.045,
        '#59392b',
      )
    }
  }
  if (t.pine) {
    b.branch(joint, new T.Vector3(x, y + h * 0.92, z), h * 0.035, '#533729')
    if (near) crowns?.push({ x, y, z, h, spread: 0.36 })
    for (let k = 0; k < 5; k++) {
      const width = h * (0.334 - k * 0.054) * (0.87 + r() * 0.23)
      b.add(
        near ? 'fern' : 'fir',
        base
          .clone()
          .lerp(dark, 0.37)
          .lerp(tip, (biome === 'frost' ? 0.45 : 0.04) + k * 0.085),
        x,
        y + h * (0.38 + 0.127 * k),
        z,
        width,
        (0.36 - 0.018 * k) * h,
        width,
        k * 0.81 + r() * 0.42,
        0.033 * S(k + x),
      )
    }
    return
  }
  const bright = r() * 0.18,
    detail = random(t.seed ^ 385)
  for (let k = 0; k < 7; k++) {
    const a = k * 2.4 + r() * 0.6,
      reach = h * (k === 0 ? 0.07 : 0.18 + r() * 0.22)
    const top = new T.Vector3(
      x + reach * C(a),
      y + h * (k === 0 ? 0.94 : 0.55 + r() * 0.29),
      z + reach * S(a),
    )
    const size = h * (0.18 + r() * 0.084)
    const color = base
      .clone()
      .lerp(dark, 0.28)
      .lerp(tip, bright + 0.26 * ((top.y - y) / h - 0.46))
    if (near) {
      const elbow = joint.clone().lerp(top, 0.56)
      elbow.y -= h * 0.072
      elbow.x += h * 0.038 * S(a)
      elbow.z -= h * 0.038 * C(a)
      b.branch(joint, elbow, h * 0.033, '#794834')
      b.branch(elbow, top, h * 0.022, '#86533c')
    } else if (k < 4) b.branch(joint, top, h * 0.03, '#58392c')
    b.add(
      near ? 'leaf' : 'stone',
      color,
      top.x,
      top.y,
      top.z,
      size,
      size * 0.61,
      size * 0.95,
      a,
      0.13 * C(a),
    )
    if (!near) continue
    crowns?.push({ x: top.x, y: top.y, z: top.z, h: size, spread: 1 })
    b.add(
      'spray',
      color.clone().lerp(tip, 0.17),
      top.x,
      top.y + 0.012 * h,
      top.z,
      size * 1.1,
      size * 0.7,
      size * 1.08,
      a,
    )
    for (let j = 0; j < 5; j++) {
      const angle = a + j * 1.27
      const lobe = size * (0.32 + detail() * 0.29)
      b.add(
        'bud',
        color.clone().lerp(tip, detail() * 0.24),
        top.x + size * 0.73 * C(angle),
        top.y + size * (detail() * 0.42 - 0.15),
        top.z + size * 0.73 * S(angle),
        lobe,
        lobe * 0.66,
        lobe,
        angle,
        0.28 * S(angle),
      )
    }
  }
}

// Five curved ribbons share one root record. The vertices are instanced
// directly from the worker buffers without creating a matrix per blade.
function meadow(tile: Tile, paint: Paint) {
  const g = new T.InstancedBufferGeometry()
  const vertices: number[] = [],
    indices: number[] = [],
    normals: number[] = []
  for (let i = 0; i < 5; i++) {
    const a = i * 2.4,
      k = vertices.length / 3,
      spread = 0.108 + i * 0.062
    for (const [s, h] of [
      [-1, 0],
      [1, 0],
      [-1, 0.56],
      [1, 0.56],
      [0, 1],
    ]) {
      const t = spread * (0.27 + h * h)
      const width = (1 - h * 0.55) * s * 0.041
      vertices.push(C(a) * t + S(a) * width, h * (1 - i * 0.097), S(a) * t - C(a) * width)
      normals.push(0.19 * C(a), 0.98, 0.19 * S(a))
    }
    indices.push(k, k + 1, k + 2, k + 2, k + 1, k + 3, k + 2, k + 3, k + 4)
  }
  g.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  g.setAttribute('normal', new T.Float32BufferAttribute(normals, 3))
  g.setIndex(indices)
  const buffer = new T.InstancedInterleavedBuffer(tile.grass, 9)
  g.setAttribute('rootPos', new T.InterleavedBufferAttribute(buffer, 3, 0))
  g.setAttribute('stem', new T.InterleavedBufferAttribute(buffer, 3, 3))
  g.setAttribute('tint', new T.InterleavedBufferAttribute(buffer, 3, 6))
  g.instanceCount = tile.grass.length / 9
  g.boundingSphere = new T.Sphere(new T.Vector3(tile.i * span, 9, tile.j * span), 43)
  const root = attribute('rootPos', 'vec3'),
    stem = attribute('stem', 'vec3')
  const m = paint.material('grass')
  const delta = root.sub(cameraPosition),
    d = delta.xz.length()
  const near = smoothstep(13, 20, d).oneMinus()
  const age = uniform(0)
  const fade = smoothstep(32, 65, d).oneMinus().mul(age)
  const ca = cos(stem.y),
    sa = sin(stem.y),
    p = positionGeometry
  const tip = p.y.mul(stem.x).mul(fade)
  const wind = paint.wind(root).mul(stem.z).mul(tip.mul(p.y)).mul(0.65).add(tip.mul(0.17))
  const push = smoothstep(0.12, 1.32, delta.length().sub(1.42)).oneMinus().mul(tip)
  const bend = wind.mul(0.62).add(push.mul(delta.x).mul(0.34))
  const size = near.mul(0.25).add(0.85)
  m.positionNode = root.add(
    vec3(
      p.x.mul(ca).sub(p.z.mul(sa)).mul(size).add(bend),
      tip.mul(push.mul(-0.35).add(1)),
      p.x.mul(sa).add(p.z.mul(ca)).mul(size).add(wind.mul(0.23)).add(push.mul(delta.z).mul(0.36)),
    ),
  )
  m.normalNode = cameraViewMatrix.mul(vec4(0.06, 1, -0.13, 0)).xyz.normalize()
  const leaf = attribute('tint', 'vec3')
  const bright = paint.wind(root).mul(0.14).add(0.82)
  const blade = leaf.mul(p.y.mul(1.18).add(0.37)).mul(bright).mul(paint.shadow(root))
  m.colorNode = blade
  // Sun transmitted through the upper edge of the grass, with a broad
  // wind-driven ripple. Keep the roots dark and the tips readable at dusk.
  const glint = smoothstep(0.37, 1, p.y).mul(paint.wind(root).mul(0.28).add(0.18))
  m.emissiveNode = mix(leaf, vec3(1, 0.59, 0.08), paint.dusk.mul(0.68))
    .mul(glint)
    .mul(paint.dark.oneMinus())
  const mesh = new T.Mesh(g, m)
  mesh.receiveShadow = true
  mesh.name = 'Windblown meadow'
  return { mesh, age, count: g.instanceCount }
}
export type Meadow = ReturnType<typeof meadow>

export function dressTile(w: World, tile: Tile, paint: Paint) {
  const b = new Batch(),
    root = new T.Group(),
    blockers: ReturnType<typeof chunk>['blockers'] = []
  const { i, j, near, n } = tile
  const geo = new T.PlaneGeometry(span, span, n, n)
  geo.setAttribute('position', new T.BufferAttribute(tile.positions, 3))
  geo.setAttribute('normal', new T.BufferAttribute(tile.normals, 3))
  geo.setAttribute('color', new T.BufferAttribute(tile.colors, 3))
  const ground = new T.Mesh(geo, paint.batch('land', true))
  ground.receiveShadow = true
  ground.castShadow = near
  root.add(ground)
  const canopies: ReturnType<typeof chunk>['canopies'] = []
  for (const tree of tile.trees) {
    plant(b, w, tree, near, canopies)
    blockers.push({ x: tree.x, z: tree.z, r: tree.h * 0.065 })
  }
  for (const stone of tile.rocks) {
    const { x, y, z, r, h, turn } = stone
    const color = new T.Color(hues[w.design.biome][3])
    b.add('crag', color, x, y, z, r, h, r * 0.9, turn, 0.14 * S(turn))
    if (r > 1) blockers.push({ x, z, r: r * 0.72 })
    if (h > 0.95) {
      for (const side of [-1, 1]) {
        b.add(
          'crag',
          color.clone().multiplyScalar(1 + 0.14 * side),
          x + 0.66 * r * C(turn) * side,
          y,
          z - 0.66 * r * S(turn) * side,
          r * 0.62,
          h * (0.62 + 0.14 * side),
          r * 0.69,
          turn + side * 0.34,
          -side * 0.21,
        )
      }
    }
  }
  // Low clusters of pebbles and stone flecks break up the path underfoot.
  if (i === 0) {
    const r = random(tile.seed ^ 912)
    for (let k = 0; k < 116; k++) {
      const z = j * span + (r() - 0.5) * span,
        x = path(z, w) + (r() - 0.5) * 3.8
      for (let q = 0; q < 3; q++) {
        const px = x + r() * 0.4,
          pz = z + r() * 0.37,
          y = basin(w, px, pz),
          s = 0.018 + r() ** 2 * 0.112
        if (y > 0.52)
          b.add(
            'stone',
            r() < 0.65 ? '#b38b61' : '#ead4a6',
            px,
            y + 0.003,
            pz,
            s * 1.53,
            s * 0.33,
            s * 0.82,
            r() * Math.PI,
          )
      }
    }
  }
  if (near)
    for (let k = 0; k < tile.flowers.length; k += 5) {
      const x = tile.flowers[k],
        y = tile.flowers[k + 1],
        z = tile.flowers[k + 2],
        len = tile.flowers[k + 3],
        u = tile.flowers[k + 4]
      b.add('bark', '#729437', x, y + len * 0.5, z, 0.014, len, 0.014)
      const petals = u < 0.47 ? '#fff8dd' : u < 0.81 ? '#ffaf1a' : '#f7776d'
      for (let a = 0; a < 5; a++) {
        const t = a * 1.257
        b.add(
          'petal',
          petals,
          x + C(t) * 0.043,
          y + len,
          z + S(t) * 0.043,
          0.061,
          0.026,
          0.038,
          -t,
          0.31,
        )
      }
      b.add('petal', '#ffa323', x, y + len + 0.016, z, 0.03, 0.023, 0.03)
    }
  if (w.atlas && tile.i === 0) street(w, b, tile.j, tile.seed, blockers)
  if (
    (!w.atlas || (!w.atlas.place && w.atlas.terrain.trees > 15)) &&
    tile.i % 3 === 0 &&
    tile.j % 3 === 0
  ) {
    const x = tile.i * span - 13,
      z = tile.j * span - 13
    shelter(b, x, w.atlas ? basin(w, x, z) : 2.1, z, w.design)
    blockers.push({ x: x - 1.4, z, r: 1.98 })
  }
  const grove = b.build(true)
  paint.style(grove)
  for (const mesh of grove.children) {
    if (!near) mesh.castShadow = false
    if (mesh.userData.paint === 'leaves') mesh.userData.transient = true
  }
  root.add(grove)
  const cover = near && tile.grass.length ? meadow(tile, paint) : undefined
  if (cover) {
    cover.mesh.userData.transient = true
    root.add(cover.mesh)
  }
  // The road crosses the river at its actual intersection, supported by piers.
  const planks = new Batch()
  if (Math.abs(i) < 2)
    for (let k = 0; k < 48; k++) {
      const z = j * 48 - 23.5 + k,
        x = path(z, w)
      if (Math.round(x / 48) !== i || basin(w, x, z) > 0.46) continue
      const yaw = Math.atan(path(z + 0.5, w) - path(z - 0.5, w))
      planks.add('plank', '#b17b50', x, 0.42, z, 3.12, 0.2, 1 / Math.cos(yaw) - 0.03, yaw)
      if (k % 4 === 0)
        for (const sign of [-1, 1]) {
          planks.add('bark', '#704934', x + sign * 1.45, -0.81, z, 0.13, 3.81, 0.13)
          planks.add('cylinder', '#ebb855', x + sign * 1.45, 1, z, 0.14, 0.1, 0.14)
        }
    }
  if (planks.parts.size) root.add(paint.style(planks.build(true)))
  if (!w.atlas && (i || Math.abs(j) > 1) && tile.seed % 5 === 0) {
    const list = w.design.motifs
    const item = structure(list[tile.seed % list.length], w.design, 0.55, false, true)
    const x = i * 48 - 9,
      z = j * 48
    item.position.set(x, basin(w, x, z), z)
    root.add(paint.style(item))
  }
  return { root, blockers, near, canopies, seed: tile.seed, cover }
}
