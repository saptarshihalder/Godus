import { test } from 'node:test'
import assert from 'node:assert/strict'
import { offlineDesign, makeWorld, featured, type Pose } from '../src/model'
import { validSample } from '../src/world/atlas'
import {
  capacity,
  cloudSlots,
  workingSet,
  needsCapture,
  predictPose,
  replayEdits,
  type Page,
} from '../src/world/pages'
import type { Patch } from '../src/world/frontier'
import { selectView } from '../src/world/frontier'

const pose: Pose = { x: 0, y: 2, z: 0, yaw: 0, pitch: 0, fly: false }
function page(index: number): Page {
  return {
    id: String(index),
    world: 'x',
    created: index,
    view: { id: String(index), x: 0, y: 2, z: -index * 8, yaw: 0 },
  }
}
test('returning to a street pages in the original observations with a bounded working set', () => {
  const all = Array.from({ length: 64 }, (_, i) => page(i))
  const resident = new Set<string>()
  const query = (z: number) => {
    const chosen = workingSet({ ...pose, z }, all, resident, capacity(4, true))
    resident.clear()
    for (const item of chosen) resident.add(item.id)
    return Array.from(resident)
  }
  assert.deepEqual(query(0), ['0', '1'])
  assert.deepEqual(query(-504), ['63', '62'])
  assert.deepEqual(query(0), ['0', '1'])
  assert.deepEqual(query(-800), [])
  assert.ok(workingSet(pose, all, new Set(), capacity(16, false)).length <= 4)
  assert.equal(predictPose(pose, 0, -60).z, -9)
})
test('the planner saves cloud calls when stationary and the budget survives eviction', () => {
  const w = makeWorld('valley', featured[0].design, true)
  const pages: Page[] = []
  for (let t = 0; t < 10; t++) {
    if (!needsCapture(pose, pages)) break
    const view = selectView(
      pose,
      pages.map((p) => p.view),
    )!
    pages.push({ ...page(t), view, id: view.id, source: 'cloud' })
  }
  assert.equal(pages.length, 2)
  assert.equal(needsCapture({ ...pose, z: -40 }, pages), true)
  assert.equal(cloudSlots(w, pages), 6)
  w.cloudAttempts = 8
  assert.equal(cloudSlots(w, []), 0)
  assert.equal(cloudSlots(w, pages), 0)
})
test('cold pages replay structural edits and cannot restore removed sculptures', () => {
  const patch: Patch = {
    ...page(0),
    image: '',
    points: new Float32Array([
      4.6, 2, -2.8, 0.2, 0.3, 0.2, 0.2, 0, 4, -28, 0.2, 0.3, 0.2, 0.2, 51, 6, -28, 0.2, 0.2, 0.3, 0.3,
    ]),
  }
  const changes = [{ op: { broken: true }, at: 0, prompt: 'break', where: pose }]
  replayEdits(patch, changes)
  assert.equal(patch.points[6], 0)
  assert.equal(patch.points[13], 0)
  assert.ok(patch.points[20] > 0)
  assert.equal(patch.revision, 1)
  replayEdits(patch, changes)
  assert.ok(patch.points[20] > 0)
})
test('reject nonfinite, oversized, collapsed and severely stretched tangents', () => {
  const patch: Patch = { ...page(0), image: '', points: new Float32Array([0, 1, 2, 0.1, 0.2, 0.2, 0.8]) }
  for (const radius of [NaN, Infinity, 4, 0, 0.00001, 0.7]) {
    patch.axes = new Float32Array([0.09, 0, 0, 0, radius, 0])
    assert.equal(validSample(patch, 0), false)
  }
  patch.axes = new Float32Array([0.09, 0, 0, -0.09, 0.001, 0])
  assert.equal(validSample(patch, 0), false)
  patch.axes = new Float32Array([0.09, 0, 0, 0, 0.08, 0])
  assert.ok(validSample(patch, 0))
})
test('an alpine observatory survives local fallback without turning into a tree', () => {
  const d = offlineDesign('An alpine observatory surrounded by snowy pine trees at sunset')
  assert.deepEqual(
    [d.name, d.biome, d.landmark, d.weather, d.light],
    ['Alpine Observatory', 'frost', 'dome', 'clear', 'dusk'],
  )
})
