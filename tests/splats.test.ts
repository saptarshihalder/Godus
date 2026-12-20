import test from 'node:test'
import assert from 'node:assert/strict'
import { depthUnit, footprint, side, ease } from '../src/world/surface'
import { depthOrder, reconstruct } from '../src/world/gaussians'
import type { Observation } from '../src/world/atlas'

const identity = [1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]
test('tangent covariance follows the surface but never spans a silhouette', () => {
  const k = 256*side+256, axes = new Float32Array(6)
  const z = new Uint16Array(side*side).fill(Math.round(10/depthUnit))
  z[k+3] += 55
  z[k-3] -= 55
  footprint(z,k,identity,axes,0)
  assert.ok(axes[0] > 0 && axes[4] < 0 && axes[2] < -0.07)
  z[k+3] = 60000
  z[k-3] = z[k]
  footprint(z,k,identity,axes,0)
  assert.equal(Math.abs(axes[2]), 0)
  assert.ok(axes[0] < Math.abs(axes[4]))
  assert.ok(depthUnit < 0.002)
})

function sample(id: number, x: number, red = 0.4): Observation {
  return {
    id: String(id), world: 'atlas', created: 1000,
    view: { id: String(id), x: id*3, y: 2, z: 3, yaw: 0 },
    points: new Float32Array([x,0,-4,red,0.4,0.45,0.3]),
    axes: new Float32Array([0.1,0,0,0,0.05,0]),
  }
}

test('gluing crosses spatial hash boundaries and is invariant to arrival order', () => {
  const a = sample(0,0.31,0.2), b = sample(1,0.33,0.5)
  const field = reconstruct([a,b],500000)
  assert.deepEqual(reconstruct([b,a],500000), field)
  assert.equal(field.stable,1)
  assert.equal(field.position.length,12)
  assert.ok(Math.abs(field.centers[0]-0.32)<1e-5)
  assert.ok(Math.abs(field.color[0]-0.12357)<0.0001)
  assert.equal(field.life[1],-1)
  assert.equal(reconstruct([a],500000).position.length,0)
  b.points[6] = 0
  assert.equal(reconstruct([a,b],500000).stable,0)
})

test('pairwise compatibility blocks chained evidence and unrelated surfaces', () => {
  const a = sample(0,0), b = sample(1,0.10), c = sample(2,-0.10)
  const field = reconstruct([a,b,c],2000)
  assert.equal(field.stable,1)
  assert.equal(field.position.length,24)
  b.axes![4] *= -1
  assert.equal(reconstruct([a,b],2000).stable,0)
  b.axes![4] *= -1
  b.points[2] += 0.08
  assert.equal(reconstruct([a,b],2000).stable,0)
})

test('depth sorting draws far splats first and reverses when turning around', () => {
  const centers = new Float32Array([0,0,-1, 0,0,-5, 0,0,-2])
  const first = depthOrder(centers,[0,0,-1]), second = depthOrder(centers,[0,0,1])
  assert.deepEqual([first[0],first[6],first[12]], [4,8,0])
  assert.deepEqual([second[0],second[6],second[12]], [0,8,4])
  assert.equal(depthOrder(new Float32Array(),[0,0,1]).length,0)
})

test('exponential camera smoothing is independent of the frame interval', () => {
  for (const fps of [24,30,60,144]) {
    let result = 0
    for (let i=0; i<fps; i++) result += (1-result)*ease(1/fps,0.47)
    assert.ok(Math.abs(result-ease(1,0.47)) < 1e-12)
  }
})

test('resampling a local surface does not give it full generated texture opacity', () => {
  const a = sample(0,0), b = sample(1,0.03)
  a.source = 'guide'
  b.source = 'local'
  const local = reconstruct([a,b],2000)
  b.source = 'cloud'
  const generated = reconstruct([a,b],2000)
  assert.deepEqual(local.position,generated.position)
  assert.ok(local.life[0] > 0 && local.life[0] < generated.life[0] / 4)
  assert.ok(generated.life[0] > 0.8)
})
