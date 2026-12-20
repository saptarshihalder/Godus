import test from 'node:test'
import assert from 'node:assert/strict'
import {
  makeWorld,
  featured,
  parseEdit,
  offlineDesign,
  stateOf,
  operation,
  layout,
  type Edit,
} from '../src/model'
import { height } from '../src/world/land'
import { reconstruct } from '../src/world/gaussians'
import { selectView, type Patch } from '../src/world/frontier'
import { charge } from '../worker/quota'
import { benchmark } from './bench'

test('world regeneration preserves terrain independently of travel order and edits', () => {
  const a = makeWorld('A valley', featured[0].design)
  const points = Array.from({ length: 300 }, (_, i) => [i - 100, i * 7])
  const elevations = points.map(([x, z]) => height(a, x, z))
  const b = JSON.parse(JSON.stringify(a))
  b.events.push({ op: { broken: true, gravity: 'low' } }, { op: { broken: false, light: 'night' } })
  assert.equal(stateOf(b).broken, false)
  assert.equal(stateOf(b).gravity, 'low')
  assert.deepEqual(
    points
      .reverse()
      .map(([x, z]) => height(b, x, z))
      .reverse(),
    elevations,
  )
  assert.notEqual(height(makeWorld('Desert', featured[1].design), 66, 80), height(a, 66, 80))
})
test('local director accepts 100 multilingual command fixtures', () => {
  const rows: [Edit, string, string, string][] = [
    [{ weather: 'rain' }, 'rain', 'बारिश', 'বৃষ্টি'],
    [{ weather: 'snow' }, 'snow', 'बर्फ', 'বরফ'],
    [{ weather: 'clear' }, 'clear', 'साफ', 'পরিষ্কার'],
    [{ weather: 'mist' }, 'mist', 'कोहरा', 'কুয়াশা'],
    [{ light: 'day' }, 'day', 'दिन', 'দিন'],
    [{ light: 'night' }, 'night', 'रात', 'রাত'],
    [{ light: 'dusk' }, 'sunset', 'शाम', 'সন্ধ্যা'],
    [{ light: 'eclipse' }, 'eclipse', 'ग्रहण', 'গ্রহণ'],
    [{ gravity: 'reverse' }, 'reverse gravity', 'गुरुत्व उल्टा', 'মাধ্যাকর্ষণ উল্টে'],
    [{ gravity: 'normal' }, 'normal gravity', 'सामान्य', 'স্বাভাবিক'],
    [{ flood: true }, 'flood', 'बाढ़', 'বন্যা'],
    [{ flood: false }, 'drain', 'पानी घटाओ', 'জল কম'],
    [{ broken: true }, 'destroy the ring', 'तोड़ो', 'ভেঙে'],
    [{ broken: false }, 'repair', 'पुनर्निर्माण', 'মেরামত'],
    [{ spawn: 'flock' }, 'birds', 'पक्षी', 'পাখি'],
    [{ spawn: 'orb' }, 'orb', 'गोला', 'গোলক'],
    [{ spawn: 'lantern' }, 'lantern', 'लालटेन', 'ফানুস'],
    [{ spawn: 'rock' }, 'boulder', 'पत्थर', 'পাথর'],
    [{ spawn: 'tree' }, 'tree', 'पेड़', 'গাছ'],
    [{ spawn: 'bridge' }, 'bridge', 'पुल', 'সেতু'],
    [{ spawn: 'spire' }, 'spire', 'मीनार', 'টাওয়ার'],
    [{ spawn: 'gate' }, 'gate', 'द्वार', 'দরজা'],
    [{ spawn: 'pyramid' }, 'pyramid', 'पिरामिड', 'পিরামিড'],
    [{ spawn: 'ring' }, 'portal', 'वलय', 'বলয়'],
    [{ spawn: 'dome' }, 'dome', 'गुंबद', 'গম্বুজ'],
  ]
  let count = 0
  for (const [expected, en, hi, bn] of rows) {
    for (const prompt of [en, 'Please make it ' + en + ' now', hi + ' करो', bn + ' করো']) {
      assert.deepEqual(parseEdit(prompt), expected, prompt)
      count++
    }
  }
  assert.equal(count, 100)
  assert.deepEqual(parseEdit('Rain at sunset'), { weather: 'rain', light: 'dusk' })
})
test('schema rejects executable, empty and unbounded edits', () => {
  for (const v of [{ js: 'foo()' }, {}, { spawn: 'dragon' }, { gravity: 500 }])
    assert.equal(operation.safeParse(v).success, false)
  for (const p of ['tropical island', 'ancient pyramid', 'a winter mountain', 'neon city'])
    layout.parse(offlineDesign(p))
})
test('no same-pose, wrong color, synthetic or cross-world confirmations', () => {
  function patch(x: number, red = 1, radius = 0.2): Patch {
    return {
      view: { id: String(x), x, y: 0, z: 0, yaw: 0 },
      id: String(x),
      world: 'a',
      image: '',
      points: new Float32Array([0.1, 3, 4, red, 1, 0, radius]),
      created: 0,
    }
  }
  const a = patch(0)
  for (const p of [patch(0), patch(0.3), patch(3, 0), patch(3, 1, -0.2), { ...patch(2), world: 'b' }]) {
    assert.equal(reconstruct([a,p], 1000).stable, 0)
  }
  const b = patch(3)
  const fused = reconstruct([a,b], 1000)
  assert.equal(fused.stable, 1)
  assert.equal(fused.centers.length, 3)
})
test('new view avoids duplicate requests and planner uses equal image budgets', () => {
  const p = { x: 0, y: 2, z: 0, yaw: 0, pitch: 0, fly: false }
  const first = selectView(p, [])!
  assert.notEqual(selectView(p, [first])!.id, first.id)
  assert.equal(benchmark('speculative').images, benchmark('uniform').images)
})
test('quota blocks at the visitor and global budget boundaries', () => {
  assert.equal(charge('generate', 917, 0), 0)
  assert.equal(charge('event', 0, 8936), 0)
  assert.equal(charge('world', 895, 8935), 65)
})
