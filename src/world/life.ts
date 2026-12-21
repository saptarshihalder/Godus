import * as T from 'three/webgpu'
import { random, type World } from '../model'
import { basin, nearestCamp, ramp } from './field'
import { Batch } from './land'
import { palette } from './palette'
import type { Paint } from './paint'
import { ease } from './surface'

const { sin, cos, PI, hypot, max } = Math
const tau = PI * 2

export function shelter(b: Batch, x: number, y: number, z: number, design: World['design']) {
  // Sloping striped canvas, a split awning, a drying rack and a stone hearth.
  const {
    bronze: wood,
    slate: shade,
    cloth: ochre,
    limestone: linen,
    light,
    verdigris,
  } = palette(design)
  b.add('glow', light, x - 1.36, y + 2.35, z + 2.18, 0.17, 0.29, 0.17)
  b.add('bark', wood, x - 1.36, y + 2.88, z + 2.18, 0.027, 0.65, 0.027)
  for (let j = -4; j <= 4; j++) {
    for (const s of [-1, 1]) {
      b.add(
        'plank',
        j % 3 === 0 ? ochre : linen,
        x - 1.4 + s * 0.98,
        y + 1.59,
        z + j * 0.48,
        3.86,
        0.103,
        0.492,
        0,
        -s * 1.009,
      )
    }
  }
  for (const end of [-2, 2]) {
    for (const side of [-1, 1])
      b.add('bark', wood, x - 1.4 + side * 0.86, y + 1.62, z + end, 0.088, 4.63, 0.088, 0, side * 0.56)
  }
  b.add('bark', wood, x - 1.4, y + 3.19, z, 0.105, 5.2, 0.105, 0, 0, PI / 2)
  b.add('box', shade, x - 1.4, y + 0.067, z, 3.36, 0.18, 3.94)
  for (let j = 0; j < 6; j++) {
    b.add(
      'plank',
      j === 5 ? ochre : linen,
      x - 1.4,
      y + 0.26 + j * 0.5,
      z - 2,
      3.57 - j * 0.58,
      0.51,
      0.11,
    )
    b.add('plank', ochre, x - 2.85 + 0.21 * j, y + 0.26 + j * 0.5, z + 2, 0.58 + j * 0.056, 0.51, 0.11)
  }
  for (const x0 of [x + 0.7, x + 3.1]) b.add('bark', shade, x0, y + 1.1, z - 2.55, 0.089, 2.24, 0.089)
  b.add('bark', wood, x + 1.9, y + 2.07, z - 2.55, 0.066, 3.15, 0.066, 0, PI / 2)
  for (let i = 0; i < 5; i++) {
    const x0 = x + 0.94 + i * 0.48
    b.add('plank', i % 2 ? verdigris : ochre, x0, y + 1.64, z - 2.55, 0.42, 0.88, 0.046, 0, 0.032)
    b.add('box', linen, x0, y + 1.4, z - 2.52, 0.32, 0.07, 0.04)
  }
  for (let i = 0; i < 9; i++)
    b.add(
      'stone',
      '#685547',
      x + 1.7 + cos((i * tau) / 9) * 0.53,
      y + 0.13,
      z + 0.6 + sin((i * tau) / 9) * 0.53,
      0.21,
      0.18,
      0.2,
      i,
    )
  for (let i = 0; i < 3; i++)
    b.add('bark', wood, x + 1.7, y + 0.19 + i * 0.067, z + 0.6, 0.1, 1.03, 0.1, i * 2, PI / 2)
  for (let i = 0; i < 2; i++)
    b.add('plank', wood, x + 2.9 + i * 0.25, y + 0.37, z + 2 + i * 0.81, 0.77, 0.74, 0.76, i)
}

// One matrix palette for every joint in the herd, camp and flock. A whole
// scene of articulated figures needs only one instanced draw per shape.
class Rig {
  root = new T.Group()
  private pieces: { node: T.Group; mesh: T.InstancedMesh; index: number }[] = []
  private round: T.InstancedMesh
  private taper: T.InstancedMesh
  private angular: T.InstancedMesh
  constructor(paint: Paint) {
    const material = paint.material('actor')
    const pool = (g: T.BufferGeometry, n: number) => {
      const m = new T.InstancedMesh(g, material, n)
      m.count = 0
      m.frustumCulled = false
      m.castShadow = m.receiveShadow = true
      m.instanceMatrix.setUsage(T.DynamicDrawUsage)
      this.root.add(m)
      return m
    }
    this.round = pool(new T.IcosahedronGeometry(1, 1), 260)
    this.taper = pool(new T.CylinderGeometry(0.54, 1, 1, 7), 180)
    this.angular = pool(new T.OctahedronGeometry(1), 120)
  }
  part(
    parent: T.Group,
    shape: 'round' | 'taper' | 'angular',
    color: string,
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    rx = 0,
    rz = 0,
  ) {
    const mesh = this[shape],
      node = joint(parent, x, y, z),
      index = mesh.count++
    node.scale.set(sx, sy, sz)
    node.rotation.set(rx, 0, rz)
    mesh.setColorAt(index, new T.Color(color))
    this.pieces.push({ node, mesh, index })
    return node
  }
  sync(skeleton: T.Group) {
    skeleton.updateMatrixWorld(true)
    for (const { node, mesh, index } of this.pieces) mesh.setMatrixAt(index, node.matrixWorld)
    for (const m of [this.round, this.taper, this.angular]) m.instanceMatrix.needsUpdate = true
  }
}
function joint(parent: T.Group, x = 0, y = 0, z = 0) {
  const g = new T.Group()
  g.position.set(x, y, z)
  parent.add(g)
  return g
}

export function grazingState(distance: number, phase: number) {
  return distance < 5 ? 'flee' : distance < 10 ? 'watch' : sin(phase) > 0.48 ? 'roam' : 'graze'
}

function gazelle(rig: Rig, root: T.Group, k: number, w: World) {
  const body = joint(root),
    neck = joint(body, 0, 0.96, 0.46),
    head = joint(neck, 0, 0.53, 0.19)
  const fur = k % 2 ? '#ae5f39' : '#d88a47',
    cream = '#fff0c9',
    hoof = '#342332'
  rig.part(body, 'round', fur, 0, 0.91, 0, 0.285, 0.335, 0.68)
  rig.part(body, 'round', cream, 0, 0.817, 0.11, 0.28, 0.245, 0.54)
  rig.part(body, 'angular', cream, 0, 1.07, -0.67, 0.084, 0.186, 0.096, -0.61)
  rig.part(neck, 'taper', fur, 0, 0.25, 0.08, 0.236, 0.63, 0.214, 0.35)
  rig.part(head, 'round', fur, 0, 0, 0.06, 0.165, 0.175, 0.25)
  rig.part(head, 'round', cream, 0, -0.056, 0.212, 0.113, 0.107, 0.162)
  rig.part(head, 'round', hoof, 0, -0.045, 0.36, 0.084, 0.065, 0.049)
  const legs: T.Group[] = [],
    knees: T.Group[] = []
  for (const s of [-1, 1]) {
    rig.part(head, 'angular', fur, s * 0.172, 0.15, 0, 0.09, 0.18, 0.05, 0.16, -s * 0.92)
    rig.part(head, 'round', hoof, s * 0.144, 0.015, 0.126, 0.024, 0.041, 0.033)
    if (k % 2 === 0) {
      rig.part(head, 'taper', hoof, s * 0.114, 0.28, -0.11, 0.048, 0.47, 0.047, -0.48, -s * 0.25)
      rig.part(head, 'taper', cream, s * 0.182, 0.575, -0.18, 0.024, 0.27, 0.024, 0.19, -s * 0.06)
    }
    for (const f of [-1, 1]) {
      const leg = joint(body, s * 0.14, 0.9, f * 0.403),
        knee = joint(leg, 0, -0.42, 0)
      legs.push(leg)
      knees.push(knee)
      rig.part(leg, 'taper', fur, 0, -0.2, 0, 0.108, 0.52, 0.125, PI)
      rig.part(knee, 'taper', hoof, 0, -0.19, 0, 0.057, 0.415, 0.064, PI)
      rig.part(knee, 'round', hoof, 0, -0.427, 0.018, 0.07, 0.061, 0.1)
    }
  }
  const size = 0.81 + (k % 3) * 0.11
  body.scale.setScalar(size)
  let heading = k * 2,
    stride = 0,
    region = '',
    bend = 0
  return (t: number, dt: number, p: T.Vector3, x: number, z: number, water: number) => {
    const key = x + ',' + z
    const homeX = x + 5.61 + cos(2.9 * k) * 3,
      homeZ = z + 1.75 + sin(2.9 * k) * 4
    if (region !== key) {
      region = key
      body.position.set(homeX, 0, homeZ)
    }
    const pt = body.position
    const phase = t * 0.67 + k * 3
    const d = hypot(p.x - pt.x, p.z - pt.z)
    const state = grazingState(d, phase)
    const desired =
      state === 'flee'
        ? Math.atan2(pt.x - p.x, pt.z - p.z)
        : state === 'watch'
          ? Math.atan2(p.x - pt.x, p.z - pt.z)
          : Math.atan2(homeX + cos(phase * 0.31) * 4 - pt.x, homeZ + sin(phase * 0.31) * 4 - pt.z)
    heading += Math.atan2(sin(desired - heading), cos(desired - heading)) * ease(dt, 0.32)
    const speed = state === 'flee' ? 4.7 : state === 'roam' ? 0.66 : 0
    const nx = pt.x + sin(heading) * speed * dt,
      nz = pt.z + cos(heading) * speed * dt
    if (basin(w, nx, nz) > water + 0.2) {
      pt.x = nx
      pt.z = nz
    }
    stride += dt * speed * 3.3
    pt.y = basin(w, pt.x, pt.z) + 0.014 + Math.abs(sin(stride)) * 0.021 * speed
    if (pt.y < water) pt.y = water - 0.36
    body.rotation.y = heading
    bend += (+(state === 'graze') - bend) * ease(dt, 0.34)
    neck.rotation.x = bend * 2.78 + sin(t * 2 + k) * 0.056
    head.rotation.x = -1.42 * bend
    for (let j = 0; j < 4; j++) {
      const swing = sin(stride + (j === 0 || j === 3 ? PI : 0)) * Math.min(0.71, speed)
      legs[j].rotation.x = swing
      knees[j].rotation.x = -max(0, swing) * 0.62
    }
  }
}

function keeper(rig: Rig, root: T.Group, k: number) {
  const body = joint(root),
    torso = joint(body, 0, 0.84, 0),
    coat = k ? '#ba4b39' : '#307d8a',
    boot = '#372434',
    skin = k ? '#ae6648' : '#e4a474'
  rig.part(torso, 'taper', coat, 0, 0.19, 0, 0.304, 0.71, 0.225)
  rig.part(torso, 'taper', boot, 0, 0.068, 0, 0.265, 0.1, 0.199)
  rig.part(torso, 'round', skin, 0, 0.68, 0, 0.176, 0.207, 0.168)
  rig.part(torso, 'round', boot, 0, 0.716, -0.067, 0.186, 0.204, 0.138)
  rig.part(torso, 'taper', '#e9b860', 0, 0.866, 0, 0.34, 0.13, 0.352)
  rig.part(torso, 'taper', '#b97d38', 0, 0.97, 0, 0.214, 0.14, 0.213)
  rig.part(torso, 'round', '#ffbf43', 0, 0.515, 0, 0.218, 0.072, 0.197)
  const legs: T.Group[] = [],
    arms: T.Group[] = []
  for (const s of [-1, 1]) {
    rig.part(torso, 'round', boot, s * 0.065, 0.71, 0.15, 0.018, 0.032, 0.017)
    const arm = joint(torso, 0.209 * s, 0.422, 0)
    arms.push(arm)
    rig.part(arm, 'taper', coat, s * 0.048, -0.21, 0, 0.111, 0.42, 0.125, PI, s * 0.2)
    rig.part(arm, 'round', skin, s * 0.103, -0.475, 0.027, 0.074, 0.136, 0.08, -0.31)
    const leg = joint(body, 0.112 * s, 0.83, 0)
    legs.push(leg)
    rig.part(leg, 'taper', '#343456', 0, -0.349, 0, 0.122, 0.713, 0.12, PI)
    rig.part(leg, 'round', boot, 0, -0.739, 0.047, 0.099, 0.106, 0.178)
  }
  return (t: number, x: number, z: number, y: number) => {
    const phase = t * 0.39
    body.position.set(x + (k ? 2.2 : 0.33), y, z + (k ? 3.61 : 1.7 + sin(phase) * 1.87))
    body.rotation.y = k ? -2.84 : PI * 0.5 - sin(cos(phase) * 1.56) * 1.16
    const step = k ? 0 : sin(t * 5.2) * cos(phase) * 0.47
    torso.rotation.x = k ? 0.14 + 0.17 * sin(phase * 3) : 0.065
    for (let j = 0; j < 2; j++) {
      legs[j].rotation.x = j ? step : -step
      arms[j].rotation.x = k ? -0.8 + 0.34 * sin(t * 1.8 + j) : -(legs[j].rotation.x + 0.17)
    }
  }
}

export class Life {
  root = new T.Group()
  private rig: Rig
  private skeleton = new T.Group()
  private residents = joint(this.skeleton)
  private herd: ReturnType<typeof gazelle>[]
  private people: ReturnType<typeof keeper>[]
  private birds: { body: T.Group; wings: T.Group[]; phase: number }[] = []
  private flames = new T.Group()
  constructor(
    private w: World,
    paint: Paint,
  ) {
    const r = random(w.seed)
    const rig = (this.rig = new Rig(paint))
    this.root.add(rig.root, this.flames)
    this.herd = Array.from({ length: 4 }, (_, i) => gazelle(rig, this.residents, i, w))
    this.people = [keeper(rig, this.residents, 0), keeper(rig, this.residents, 1)]
    for (let i = 0; i < 18; i++) {
      const body = joint(this.skeleton)
      rig.part(body, 'round', '#383446', 0, 0, 0, 0.087, 0.073, 0.27)
      const wings = [-1, 1].map((s) => {
        const wing = joint(body)
        rig.part(wing, 'angular', '#343040', s * 0.31, 0.04, -0.05, 0.4, 0.038, 0.19, 0, s * 0.16)
        return wing
      })
      this.birds.push({ body, wings, phase: r() * tau })
    }
    const g = new T.ConeGeometry(0.19, 1, 5)
    for (let i = 0; i < 5; i++) {
      const m = new T.Mesh(g, new T.MeshBasicNodeMaterial({ color: i % 2 ? '#ff6b1f' : '#ffeb67' }))
      m.position.set(0.22 * cos(i * 2.5), 0, 0.22 * sin(i * 2.5))
      this.flames.add(m)
    }
  }
  tick(t: number, dt: number, p: T.Vector3, water: number) {
    const { x, z } = nearestCamp(p.x, p.z)
    const d = hypot(x - p.x, z - p.z)
    const fade = water > 2.1 ? 0 : 1 - ramp(53, 69, d)
    this.residents.scale.setScalar(fade)
    // Scale around the local camp, not the world origin at the tile boundary.
    this.residents.position.set(x, 2.1, z).multiplyScalar(1 - fade)
    for (const walk of this.herd) walk(t, dt, p, x, z, water)
    for (const act of this.people) act(t, x, z, 2.1)
    this.flames.position.set(x + 1.7, 2.41, z + 0.6)
    this.flames.scale.setScalar(fade)
    this.flames.children.forEach((m, i) => {
      m.scale.y = 0.52 + 0.18 * sin(t * 12 + i * 2) + 0.16 * sin(t * 19 + i)
      m.position.y = m.scale.y * 0.4
      m.rotation.z = 0.19 * sin(t * 7 + i)
    })
    const summoned = this.w.events.some((e) => e.op.spawn === 'flock')
    this.birds.forEach(({ body, wings, phase }, i) => {
      const a = t * 0.19 + i * 0.047 + phase * 0.026
      const radius = 24 + sin(i * 3) * 4
      body.position.set(
        x + cos(a) * radius,
        17 + sin(a * 2 + i) * 1.5 + phase * 0.4,
        z - 21 + sin(a) * radius,
      )
      body.rotation.y = -a
      body.rotation.z = 0.21 * cos(a)
      body.scale.setScalar(
        summoned || (i < 10 && this.w.design.biome !== 'ember') ? 1 - ramp(59, 71, d) : 0,
      )
      const flap = 0.15 + sin(t * 8 + phase) * 0.76 * ramp(-0.65, 0.23, sin(t * 1.4 + phase))
      wings[0].rotation.z = -flap
      wings[1].rotation.z = flap
    })
    this.rig.sync(this.skeleton)
  }
}
