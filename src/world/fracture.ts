import * as T from 'three/webgpu'

type Piece = {
  mesh: T.InstancedMesh<T.BufferGeometry, T.Material>
  index: number
  matrix: T.Matrix4
  center: T.Vector3
  distance: number
  site: number
}

// Partition actual building blocks with farthest-point Voronoi seeds. Work
// in world space so a keystone and its facing follow the same rigid motion.
// The unbroken object is never edited. Rebuild simply reveals it again.
export function fracture(root: T.Group) {
  const pieces: Piece[] = []
  root.updateWorldMatrix(true, true)
  root.traverse((mesh) => {
    if (!(mesh instanceof T.InstancedMesh)) return
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
    for (let index = 0; index < mesh.count; index++) {
      const matrix = new T.Matrix4()
      mesh.getMatrixAt(index, matrix)
      matrix.premultiply(mesh.matrixWorld)
      const center = new T.Vector3().setFromMatrixPosition(matrix)
      pieces.push({ mesh, index, matrix, center, distance: Infinity, site: 0 })
    }
  })
  if (!pieces.length) return []
  let seed = pieces[0].center
  const groups: Piece[][] = []
  while (groups.length < 18) {
    let farthest = 0
    const site = groups.length
    groups.push([])
    let next = seed
    for (const p of pieces) {
      const d = p.center.distanceToSquared(seed)
      if (d < p.distance) {
        p.site = site
        p.distance = d
      }
      if (p.distance > farthest) {
        next = p.center
        farthest = p.distance
      }
    }
    if (farthest < 1.4 ** 2) break
    seed = next
  }
  for (const p of pieces) groups[p.site].push(p)
  return groups.map((group) => {
    const obj = new T.Group()
    const bounds = new T.Box3()
    const batches = new Map<Piece['mesh'], Piece[]>()
    for (const p of group) {
      bounds.union(p.mesh.geometry.boundingBox!.clone().applyMatrix4(p.matrix))
      if (!batches.has(p.mesh)) batches.set(p.mesh, [])
      batches.get(p.mesh)!.push(p)
    }
    bounds.getCenter(obj.position)
    const half = bounds.getSize(new T.Vector3()).multiplyScalar(0.5)
    const local = new T.Matrix4().makeTranslation(-obj.position.x, -obj.position.y, -obj.position.z)
    const tint = new T.Color()
    for (const [source, members] of batches) {
      // World-owned shader graphs live until exit. Only copy materials
      // owned by individual meshes so rubble disposal is independent.
      const material = source.material.userData.reuse ? source.material : source.material.clone()
      const mesh = new T.InstancedMesh(source.geometry, material, members.length)
      mesh.castShadow = source.castShadow
      mesh.receiveShadow = source.receiveShadow
      members.forEach((p, i) => {
        mesh.setMatrixAt(i, p.matrix.premultiply(local))
        if (source.instanceColor) {
          source.getColorAt(p.index, tint)
          mesh.setColorAt(i, tint)
        }
      })
      obj.add(mesh)
    }
    return { obj, half }
  })
}

// Project a rotated bounding box onto the vertical axis for ground contact.
export function bottomOffset(half: T.Vector3, q: T.Quaternion) {
  const { x, y, z, w } = q
  return (
    2 * Math.abs(x * y + z * w) * half.x +
    Math.abs(1 - 2 * (x * x + z * z)) * half.y +
    2 * Math.abs(y * z - x * w) * half.z
  )
}
