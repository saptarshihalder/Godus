import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as T from 'three/webgpu'
import { biome, landmark, layout, featured, makeWorld, offlineDesign, stateOf } from '../src/model'
import { basin, field, makeTile, nearestCamp, span } from '../src/world/field'
import { height, dispose, Batch, structure } from '../src/world/land'
import { plant } from '../src/world/grove'
import { grazingState, Life } from '../src/world/life'
import { Paint } from '../src/world/paint'
import { FrameBudget } from '../src/world/quality'
import { schedule } from '../src/world/stream'
import { appearance, header, replayEdits } from '../src/world/pages'
const world = makeWorld('test', featured[0].design)
const pose = { x: 0, y: 2, z: 8, yaw: 0, pitch: 0, fly: false }
test('old saves retain both historical terrains while new worlds use the basin', () => {
  assert.equal(world.version, 3)
  for (const [version, y] of [
    [1, 1.1550732133776056],
    [2, 1.146765140106235],
  ] as const)
    assert.ok(Math.abs(height({ ...world, version }, 0, 8) - y) < 1e-9)
  assert.equal(height(world, 0, 8), basin(world, 0, 8))
})
test('near and far tiles agree on geometry, normals and pigment across positive and negative seams', () => {
  const job = { world, i: -1, j: 0, near: true }
  const a = makeTile(job)
  for (const axis of ['i', 'j'] as const) {
    const b = makeTile({ ...job, [axis]: job[axis] + 1, near: false })
    const edge = (n: number, k: number, end: number) =>
      axis === 'i' ? k * (n + 1) + end : end * (n + 1) + k
    for (const attr of ['positions', 'normals', 'colors'] as const) {
      for (let k = 0; k <= a.n; k++)
        for (let c = 0; c < 3; c++) {
          const read = (q: number) => b[attr][edge(b.n, q, 0) * 3 + c]
          const expected = Math.fround((read(Math.floor(k / 2)) + read(Math.ceil(k / 2))) / 2)
          assert.equal(a[attr][edge(a.n, k, a.n) * 3 + c], expected)
        }
    }
  }
})
test('returning from a different level of detail preserves the forest and primary branch locations', () => {
  const job = { world, i: 0, j: 0, near: true }
  const a = makeTile(job),
    b = makeTile({ ...job, near: false })
  assert.deepEqual(a.trees, b.trees)
  assert.deepEqual(a.rocks, b.rocks)
  assert.ok(a.grass.length > 0 && a.grass.length % 9 === 0 && b.grass.length === 0)
  assert.deepEqual(makeTile(job).grass, a.grass)
  const near = new Batch(),
    far = new Batch()
  plant(near, world, a.trees[0], true)
  plant(far, world, b.trees[0], false)
  const positions = (b: Batch, key: 'leaf' | 'stone') =>
    b.parts.get(key)!.map(({ m }) => m.elements.slice(12, 15))
  assert.deepEqual(positions(near, 'leaf'), positions(far, 'stone'))
})
test('each biome has dry camp floors, bounded moisture and a walkable arrival', () => {
  const prompts = ['ring', 'cherry shrine', 'desert pyramid', 'alpine dome', 'island bridge']
  const found = new Set()
  for (const p of prompts) {
    const w = makeWorld(p, offlineDesign(p))
    found.add(w.design.biome)
    assert.ok(basin(w, 0, 8) > 0.4)
    for (const i of [-3, 0, 3]) {
      const { x, z } = nearestCamp(i * span, 0)
      assert.equal(basin(w, x, z + 3.61), 2.1)
      const f = field(w, x, z)
      assert.equal(f.density, 0)
      assert.ok([f.moisture, f.exposure, f.pocket].every((v) => v >= 0 && v <= 1))
    }
  }
  assert.deepEqual(found, new Set(biome.options))
})
test('movement priorities rotate with the player and have a bounded working set', () => {
  for (const x of [-940, -24.01, 0, 24, 7432]) {
    const plan = schedule({ ...pose, x }, 0, 0)
    assert.equal(new Set(plan.map((t) => t.key)).size, 45)
    assert.equal(plan.filter((t) => t.near).length, 9)
    assert.equal(plan[1].j, -1)
    assert.equal(schedule({ ...pose, x, yaw: Math.PI }, 0, 0)[1].j, 1)
    assert.equal(schedule({ ...pose, x }, 25, 0)[1].i, plan[0].i + 1)
  }
})
test('wildlife reacts to distance and the joint palette stays finite after a flood and a camp change', () => {
  assert.deepEqual(
    [3, 7, 12, 12].map((d, i) => grazingState(d, i === 3 ? 1 : 0)),
    ['flee', 'watch', 'graze', 'roam'],
  )
  const texture = new T.Texture()
  const life = new Life(world, new Paint(texture))
  let draws = 0
  for (const x of [0, -9, 60, 100, 144]) {
    life.tick(x, 0.016, new T.Vector3(x, 4, 0), x === 100 ? 3.7 : 0)
    life.root.traverse((node) => {
      if (!(node instanceof T.InstancedMesh)) return
      draws++
      assert.ok(node.count > 0 && node.count <= node.instanceMatrix.count)
      assert.ok(node.instanceMatrix.array.every(Number.isFinite))
    })
  }
  assert.equal(draws, 15)
  dispose(life.root)
  texture.dispose()
})
test('a lighting edit separates captured colors and the bridge mask covers its outer arches', () => {
  const state = stateOf(world)
  const tag = appearance(world, state)
  const patch = {
    id: '0',
    world: world.id,
    created: 0,
    view: { ...pose, id: '0' },
    appearance: tag,
    image: '',
    points: new Float32Array([23, 4, -28, 1, 1, 1, 1, 29, 4, -28, 1, 1, 1, 1]),
  }
  assert.equal(header(patch).appearance, tag)
  assert.notEqual(tag, [state.light, state.weather, Number(state.flood)].join('/'))
  assert.notEqual(appearance(world, { ...state, light: 'night' }), tag)
  assert.notEqual(appearance(world, { ...state, flood: true }), tag)
  assert.notEqual(appearance(world, { ...state, weather: 'rain' }), tag)
  assert.equal(appearance({ ...world, version: 2 }, state), undefined)
  replayEdits(patch, [{ at: 0, where: pose, prompt: 'break', op: { broken: true } }])
  assert.equal(patch.points[6], 0)
  assert.equal(patch.points[13], 1)
})
test('adaptive budgets ignore isolated stalls, drop work under sustained misses and recover slowly', () => {
  for (const compact of [false, true]) {
    const budget = new FrameBudget(compact, false)
    const tick = (n: number, ms: number) => {
      while (n-- > 0) budget.sample(ms)
    }
    assert.equal(budget.target, compact ? 30 : 60)
    const initial = budget.scale
    tick(1, 640)
    tick(29, 1000 / budget.target)
    assert.equal(initial, budget.scale)
    tick(60, 1500 / budget.target)
    assert.ok(budget.scale < initial)
    tick(5, 190)
    tick(5, 190)
    assert.equal(budget.rayShadows, false)
    assert.equal(budget.shadowSize, 512)
    const low = budget.scale
    tick(179, 1000 / budget.target)
    assert.equal(budget.scale, low)
    tick(1, 1000 / budget.target)
    assert.ok(budget.scale > low)
  }
})
test('harvest grass grows taller without perturbing the trail or the tree generator', () => {
  const job = { world, i: 0, j: 0, near: true }
  const a = makeTile(job)
  const b = makeTile({ ...job, world: { ...world, prompt: 'Golden grass' } })
  assert.deepEqual(a.positions, b.positions)
  assert.deepEqual(a.trees, b.trees)
  assert.ok(b.grass[3] > a.grass[3] * 1.5)
  assert.notDeepEqual(a.colors, b.colors)
})

test('near and far pine boughs follow the same backbone and share a bounded silhouette', () => {
  const tree = { x: 0, y: 2, z: 1, h: 8, seed: 371, pine: true }
  const near = new Batch(),
    far = new Batch()
  plant(near, world, tree, true)
  plant(far, world, tree, false)
  assert.deepEqual(near.parts.get('fern'), far.parts.get('fir'))
  const counts = [near, far].map((batch) => {
    const root = batch.build(true)
    const branch = root.children.find((mesh) => mesh.userData.paint === 'leaves') as T.InstancedMesh
    const geometry = branch.geometry
    geometry.computeBoundingBox()
    const bounds = geometry.boundingBox!
    assert.ok(bounds.max.x > 0.78 && bounds.min.x < -0.78)
    assert.ok(bounds.min.y > -0.62 && bounds.max.y < 0.5)
    for (const key of ['position', 'normal', 'color']) {
      const a = geometry.getAttribute(key)
      assert.ok(a.array.every(Number.isFinite))
      assert.equal(a.count, geometry.getAttribute('position').count)
    }
    dispose(root)
    return geometry.getAttribute('position').count
  })
  assert.ok(counts[1] <= counts[0] / 2)
})

test('every biome and landmark combination builds lit illustrated geometry from a planner layout', () => {
  for (const region of biome.options) {
    for (const kind of landmark.options) {
      const design = layout.parse({
        ...world.design,
        name: 'Far shore',
        biome: region,
        landmark: kind,
        weather: 'mist',
        light: 'dusk',
        accent: '#4377ea',
      })
      const cloud = makeWorld('An unfamiliar coast beyond the horizon', design, true)
      const local = makeWorld(cloud.prompt, design)
      assert.equal(cloud.version, 3)
      assert.equal(cloud.seed, local.seed)
      for (const main of [true, false]) {
        const root = structure(kind, design, main ? 1 : 0.38, main, cloud.version === 3)
        const meshes = root.children.filter((m): m is T.InstancedMesh => m instanceof T.InstancedMesh)
        assert.ok(
          meshes.some((m) => m.userData.paint === 'glow'),
          kind + ' ' + region,
        )
        for (const m of meshes) {
          assert.ok(m.instanceMatrix.array.every(Number.isFinite))
          assert.ok(m.instanceColor?.array.every(Number.isFinite))
        }
        dispose(root)
      }
    }
  }
})
test('local designs honor named architecture and pigments and vary unspecified arrivals reproducibly', () => {
  const explicit = offlineDesign('A jade bridge over a tropical sea')
  assert.equal(explicit.landmark, 'bridge')
  assert.equal(explicit.accent, '#40cf90')
  const arrivals = new Set()
  for (let i = 0; i < 12; i++) {
    const prompt = 'Land of whispers ' + i
    const design = offlineDesign(prompt)
    assert.deepEqual(offlineDesign(prompt), design)
    assert.ok(!design.motifs.includes(design.landmark))
    arrivals.add(design.landmark)
  }
  assert.ok(arrivals.size > 1)
})
