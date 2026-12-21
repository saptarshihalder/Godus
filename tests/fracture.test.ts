import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three/webgpu'
import { bottomOffset, fracture } from '../src/world/fracture'
import { dispose, structure } from '../src/world/land'
import { featured, landmark } from '../src/model'

function instances(root: T.Group) {
  root.updateWorldMatrix(true, true)
  const data: { geometry: T.BufferGeometry; color: T.Color; matrix: T.Matrix4 }[] = []
  root.traverse((mesh) => {
    if (!(mesh instanceof T.InstancedMesh)) return
    for (let i = 0; i < mesh.count; i++) {
      const matrix = new T.Matrix4(),
        color = new T.Color()
      mesh.getMatrixAt(i, matrix)
      mesh.getColorAt(i, color)
      data.push({ geometry: mesh.geometry, color, matrix: matrix.premultiply(mesh.matrixWorld) })
    }
  })
  return data
}

test('fracture conserves each original instance, material tint and world transform across all landmarks', () => {
  for (const illustrated of [false, true])
    for (const kind of landmark.options) {
      const original = structure(kind, featured[0].design, 1, true, illustrated)
      original.position.set(0, 2.17, -28)
      original.rotation.y = 0.71
      const before = instances(original)
      const parts = fracture(original)
      assert.ok(parts.length > 1 && parts.length <= 18, kind)
      assert.ok(parts.every(({ half }) => Math.min(half.x, half.y, half.z) > 0))
      const after = parts.flatMap(({ obj }) => instances(obj))
      assert.equal(after.length, before.length, kind)
      for (const { geometry, color, matrix } of before) {
        const found = after.findIndex(
          (p) =>
            p.geometry === geometry &&
            p.color.equals(color) &&
            matrix.elements.every((v, i) => Math.abs(v - p.matrix.elements[i]) < 0.00001),
        )
        assert.notEqual(found, -1, kind)
        after.splice(found, 1)
      }
      for (const { obj } of parts) dispose(obj)
      assert.deepEqual(instances(original), before)
      dispose(original)
    }
})
test('rotated debris stays above ground using the projected height of its corners', () => {
  const half = new T.Vector3(3, 5, 2)
  for (let i = 0; i < 24; i++) {
    const q = new T.Quaternion().setFromEuler(new T.Euler(i * 0.3, i * 0.7, i * 0.49))
    let height = 0
    for (const x of [-3, 3])
      for (const y of [-5, 5])
        for (const z of [-2, 2]) {
          height = Math.max(height, new T.Vector3(x, y, z).applyQuaternion(q).y)
        }
    assert.ok(Math.abs(height - bottomOffset(half, q)) < 1e-6)
  }
})
