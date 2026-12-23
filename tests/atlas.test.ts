import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as T from 'three/webgpu'
import { compose, assetForEdit } from '../src/atlas/plan'
import { recipes, landscapes } from '../src/atlas/catalog'
import { build } from '../src/atlas/build'
import { model, walls, slide } from '../src/atlas/scene'
import { Batch, dispose } from '../src/world/land'
import { makeTile, basin } from '../src/world/field'
import { makeWorld, offlineDesign, featured } from '../src/model'

function create(prompt: string) {
  return compose(makeWorld(prompt, offlineDesign(prompt)))
}

test('different geometry for over 200 distinct subjects, without counting aliases or colors', () => {
  const signatures = new Set<string>()
  for (const r of recipes) {
    for (const alias of r.words) assert.equal(assetForEdit(alias), r.id, alias)
    const b = new Batch()
    build(b, r, featured[0].design)
    let count = 0
    const key = JSON.stringify(
      [...b.parts].map(([name, parts]) => [
        name,
        parts.map((p) => {
          count++
          assert.ok(p.m.elements.every(Number.isFinite))
          assert.ok(p.m.determinant() > 0, r.id)
          return p.m.elements.map((x) => +x.toFixed(4))
        }),
      ]),
    )
    assert.ok(count > 0 && count < 512, r.id)
    assert.ok(!signatures.has(key), r.id)
    signatures.add(key)
  }
  assert.ok(signatures.size > 200)
})

test('terrain profiles change geometry for a fixed seed and keep an accessible arrival', () => {
  const profiles = new Set<string>()
  for (const profile of landscapes) {
    const w = create(profile.id)
    w.seed = 441
    assert.equal(w.atlas?.terrain.id, profile.id)
    assert.ok(basin(w, 0, 8) > 1)
    const values = []
    for (let z = -80; z < 90; z += 7) for (let x = -60; x < 65; x += 5) values.push(basin(w, x, z))
    assert.ok(values.every(Number.isFinite))
    profiles.add(JSON.stringify(values))
  }
  assert.equal(profiles.size, landscapes.length)
})

test('a tunnel in Chinsurah is roofed with two open ends, a dry walkable axis and solid walls', () => {
  const w = create('a tunnel in chinsurah')
  assert.deepEqual(w.atlas?.subjects, ['tunnel'])
  assert.equal(w.atlas?.place, 'bengal')
  assert.equal(w.atlas?.terrain.id, 'river town')
  assert.equal(w.atlas?.classic, undefined)
  const root = model(w, 'tunnel')
  root.position.set(0, basin(w, 0, -28), -28)
  const blocks = walls(root)
  assert.ok(blocks.length > 1)
  assert.ok(slide(blocks, 0, -28, 9, -28).x < 4)
  for (let z = 8; z >= -49; z -= 0.5) {
    assert.equal(slide(blocks, 0, z, 0, z - 0.5).z, z - 0.5)
    assert.equal(basin(w, 0, z), 1.55)
  }
  const ray = new T.Raycaster(new T.Vector3(0, 3.3, 8), new T.Vector3(0, 0, -1), 0, 63)
  assert.equal(ray.intersectObject(root, true).length, 0)
  ray.set(new T.Vector3(0, 3.3, -28), new T.Vector3(0, 1, 0))
  assert.ok(ray.intersectObject(root, true).length > 0)
  const restored = JSON.parse(JSON.stringify(w))
  for (const world of [w, restored]) {
    const tile = makeTile({ world, i: 0, j: -1, near: true })
    assert.equal(tile.trees.filter((t) => Math.abs(t.x) < 4).length, 0)
    assert.equal(tile.rocks.filter((t) => Math.abs(t.x) < 4).length, 0)
  }
  dispose(root)
})

test('explicit subjects outrank planner guesses, and saves and aliases preserve interpretation', () => {
  const cloud = compose(makeWorld('Railway tunnel in Chinsurah', featured[0].design, true), [
    'palace',
    'tower',
  ])
  assert.deepEqual(cloud.atlas?.subjects, ['railway tunnel'])
  assert.equal(cloud.atlas?.terrain.id, 'river town')
  assert.equal(create('চুঁচুড়া সুড়ঙ্গ').atlas?.subjects[0], 'tunnel')
  assert.equal(create('tunnel in CHINSURA').atlas?.place, 'bengal')
  const mixed = create('a bakery and a windmill above rice terraces')
  assert.deepEqual(mixed.atlas?.subjects, ['bakery', 'windmill'])
  assert.equal(mixed.atlas?.terrain.form, 'terrace')
  assert.deepEqual(create('a cave without a castle').atlas?.subjects, ['cave'])
  assert.equal(assetForEdit('add a train station'), 'train station')
  assert.equal(assetForEdit('teleport'), undefined)
  const unknown = create('a parliament of talking socks')
  assert.ok(unknown.atlas?.interpretation)
  assert.deepEqual(unknown.atlas?.subjects, [])
  assert.equal(unknown.atlas?.classic, undefined)
  const inferred = compose(makeWorld('an orbital outpost', featured[0].design, true), [
    'space station',
    'moon',
  ])
  assert.deepEqual(inferred.atlas?.subjects, ['space station'])
  assert.equal(inferred.atlas?.terrain.id, 'moon')
  assert.equal(makeWorld('earlier save', featured[0].design).atlas, undefined)
})
