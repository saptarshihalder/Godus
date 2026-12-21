import * as T from 'three/webgpu'
import { palette } from './palette'
import { hash, random, type Design, type Edit } from '../model'
import type { Batch } from './land'

const { sin, cos, PI } = Math
const tau = 2 * PI

// Build masonry one block at a time so a fracture can move each group
// with its original inlays, instead of substituting a debris effect.
export function monument(b: Batch, kind: NonNullable<Edit['spawn']>, d: Design, traced: boolean) {
  const { limestone, slate, bronze, gold, verdigris, cloth, light } = palette(d)
  const col = d.accent,
    r = random(hash(d.name + '/' + d.biome + '/' + kind))
  const pillar = (x: number, z: number, h: number, w: number) => {
    b.add('cylinder', limestone, x, h / 2, z, w, h, w)
    b.add('cylinder', slate, x, -2.42, z, w * 1.4, 5.14, w * 1.4)
    for (const [k, y] of [
      [1.48, 0.57],
      [1.15, 1.38],
      [1.12, h - 1],
      [1.43, h - 0.32],
    ]) {
      b.add('cylinder', slate, x, y, z, w * k, 0.51, w * k)
      b.add('cylinder', gold, x, y + 0.23, z, w * (k + 0.04), 0.092, w * (k + 0.04))
    }
  }
  const lantern = (x: number, y: number, z: number) => {
    b.add('glow', light, x, y, z, 0.34, 0.49, 0.34)
    for (const s of [-1, 1]) b.add('cylinder', slate, x, y + s * 0.37, z, 0.33, 0.09, 0.33)
    b.add('cone', gold, x, y - 0.58, z, 0.085, 0.36, 0.085)
  }
  // Each light and its roof are ordinary instances. Placing a second
  // landmark uses exactly the same kit and palette as the main building.
  const beacon = (x: number, y: number, z: number, h: number) => {
    b.add('drum', slate, x, y + h * 0.4, z, 0.41, h * 0.81, 0.41)
    b.add('drum', limestone, x, y + h * 0.43, z, 0.47, h * 0.72, 0.47)
    for (const dy of [0, h * 0.8]) b.add('drum', gold, x, y + dy, z, 0.64, 0.19, 0.64)
    lantern(x, y + h * 0.8 + 0.51, z)
    b.add('roof', verdigris, x, y + h * 0.8 + 1, z, 0.93, 1.19, 0.93)
    b.add('ball', gold, x, y + h * 0.8 + 2.18, z, 0.13, 0.29, 0.13)
  }
  const standard = (x: number, y: number, z: number, h: number) => {
    b.add('plank', cloth, x, y - h * 0.5, z, 1.38, h, 0.09)
    for (const a of [-1, 1]) b.add('plank', gold, x + a * 0.63, y - h * 0.5, z + 0.052, 0.074, h, 0.035)
    b.add('box', slate, x, y - 0.91, z + 0.07, 0.76, 0.76, 0.075, 0, PI / 4)
    b.add('box', gold, x, y - 0.91, z + 0.12, 0.47, 0.47, 0.061, 0, PI / 4)
    for (let i = -2; i <= 2; i++)
      b.add('plank', cloth, x + i * 0.275, y - h - 0.24 + 0.1 * Math.abs(i), z, 0.28, 0.51, 0.09)
    b.add('cylinder', bronze, x, y, z, 0.14, 1.93, 0.14, 0, PI / 2)
  }
  if (kind === 'ring') {
    const block = (
      a: number,
      radius: number,
      z: number,
      radial: number,
      arc: number,
      depth: number,
      c: string,
      turn = 0,
    ) => {
      b.add('box', c, radius * cos(a), 14 + radius * sin(a), z, radial, arc, depth, 0, a + turn)
    }
    for (let i = 0; i < 72; i++) {
      const a = (i * tau) / 72,
        major = i % 9 === 0,
        gap = i % 9 === 4 || i % 9 === 5
      block(a, 10.62, 0, 1.26, 0.958, 1.55, slate)
      block(a, 10.14, 0.85, 0.145, 0.91, 0.17, gold)
      block(a, 10.76, 0.8, 0.62, 0.88, 0.12, verdigris)
      block(a, 10.78, 0.9, 0.09, 0.78, 0.06, '#a4f5d2')
      if (gap) continue
      block(a, 11.74, 0, 1.18, 1.018, 1.46, i % 3 ? limestone : '#d0ae7c')
      block(a, 12.3, 0.82, 0.16, 1.045, 0.19, bronze)
      block(a, 11.69, 0.82, 0.34, 0.34, 0.17, slate, PI / 4)
      if (major) {
        block(a, 11.98, 0.94, 2.25, 2.25, 0.6, slate, PI / 4)
        block(a, 11.98, 1.29, 1.72, 1.72, 0.21, gold, PI / 4)
        block(a, 11.98, 1.45, 1.28, 1.28, 0.2, verdigris, PI / 4)
        block(a, 11.98, 1.61, 0.59, 0.59, 0.18, '#cffff4', PI / 4)
        if (i !== 54)
          b.add(
            'pyramid',
            gold,
            14.4 * cos(a),
            14 + 14.4 * sin(a),
            0,
            1.04,
            4,
            1.04,
            PI * 0.25,
            a - PI / 2,
          )
      }
    }
    for (let i = 0; i < 32; i++) {
      const a = (tau * i) / 32
      if (i % 4 === 0 || i === 23 || i === 25) continue
      block(a, 14.28, 0, 0.23, 2.71, 0.35, gold)
    }
    for (const s of [-1, 1]) {
      pillar(10.4 * s, 0, 6.7, 0.79)
      b.add('pyramid', verdigris, 10.4 * s, 7.46, 0, 1.72, 1.62, 1.72, PI / 4)
      standard(10.4 * s, 5.81, 1.26, 3.62)
      for (let k = 0; k < 4; k++) {
        const h = 3.62 - 0.62 * k
        b.add(
          'box',
          k % 2 ? limestone : slate,
          s * (11.9 + k * 1.14),
          h * 0.5 - 1.2,
          0,
          1.24,
          h + 2.4,
          3.22,
        )
        b.add('box', gold, s * (11.9 + k * 1.14), h, 0, 1.25, 0.16, 3.28)
      }
      beacon(14.15 * s, 2.42, 0, 2.77)
      for (let i = 0; i < 4; i++) {
        const a = ((i + 0.75) * PI) / 9
        b.add('glow', light, s * 10.72 * cos(a), 14 + 10.72 * sin(a), 1.11, 0.29, 0.29, 0.18)
      }
    }
  } else if (kind === 'bridge') {
    for (let i = -3; i <= 3; i++) {
      const x = i * 7,
        y = 8.5 - Math.abs(i) * 0.43
      b.add('box', limestone, x, y, 0, 7.04, 0.76, 4.1)
      for (const s of [-1, 1]) {
        b.add('plank', bronze, x, y + 1.2, s * 1.96, 7, 0.18, 0.23)
        for (const k of [-2.7, 0, 2.7]) b.add('box', slate, x + k, y + 0.67, s * 1.96, 0.2, 1.14, 0.2)
        for (let k = 0; k < 9; k++) {
          const a = ((k + 0.5) * PI) / 9
          b.add(
            'box',
            k === 4 ? gold : limestone,
            x + 3.42 * cos(a),
            y - 4.2 + 3.42 * sin(a),
            s * 1.38,
            0.92,
            1.3,
            0.96,
            0,
            a,
          )
        }
      }
      for (const sign of [-1, 1]) {
        const z = 2.11 * sign
        b.add('plank', verdigris, x, y - 0.41, z, 7.03, 0.39, 0.36)
        b.add('box', gold, x, y - 0.65, z, 7.06, 0.09, 0.39)
        for (const dx of [-3.25, 3.25]) {
          b.add('cylinder', slate, x + dx, y + 0.65, z, 0.19, 1.73, 0.19)
          b.add('glow', light, x + dx, y + 1.57, z, 0.17, 0.24, 0.17)
        }
      }
      if (Math.abs(i) === 2) {
        // An open-sided shelter. The walkway remains clear.
        for (const dx of [-2.2, 2.2])
          for (const side of [-1, 1]) {
            b.add('plank', bronze, x + dx, y + 2.1, side * 1.82, 0.31, 4.5, 0.31)
            lantern(x + dx, y + 3.22, side * 2.22)
          }
        b.add('box', slate, x, y + 4.34, 0, 5.68, 0.4, 4.6)
        b.add('roof', verdigris, x, y + 4.51, 0, 4.24, 3.33, 3.81)
        b.add('glow', light, x, y + 7.97, 0, 0.21, 0.41, 0.21)
      }
      if (Math.abs(i) === 1) standard(x, y + 0.2, 2.36, 2.34)
      if (i !== 0) pillar(x + Math.sign(x) * -3.5, 0, y, 1.15)
      if (Math.abs(i) === 3) pillar(x + Math.sign(x) * 3.5, 0, y, 1.22)
    }
  } else if (kind === 'gate') {
    for (const s of [-1, 1]) {
      const x = s * 5.35
      for (const k of [0, 1, 2]) beacon(s * (4.48 + k * 0.41), -1, 3.6 + k * 3.57, 2.67 - k * 0.35)
      for (const k of [0, 1, 2, 3, 4]) {
        const u = 1.05 + 1.85 * k,
          y = 11.56 + 0.023 * u * u
        b.add('plank', bronze, s * u, y - 0.32, -0.01, 0.22, 0.37, 4.3)
        if (k % 2 === 0) {
          const len = 1.14 + 0.93 * r()
          b.add('bark', gold, s * u, y - len * 0.5, 1.99, 0.034, len, 0.034)
          lantern(s * u, y - len, 1.99)
        }
      }
      b.add('box', '#d5432d', x, 6, 0, 1.06, 12, 1.06)
      for (const y of [0.62, 1.45, 8.8, 11.55])
        b.add('box', slate, x, y, 0, 1.36, y < 1 ? 1.5 : 0.33, 1.36)
      for (const y of [1.5, 8.94, 11.39]) b.add('box', gold, x, y, 0, 1.45, 0.12, 1.45)
      lantern(x, 8.05, 0.94)
      b.add('box', '#d5432d', s * 4.06, 10.22, 0, 8.22, 0.63, 0.93)
      for (let k = 0; k < 7; k++) {
        const u = s * (1.36 * k + 0.68),
          y = 12.47 + 0.029 * k * k
        for (const side of [-1, 1]) {
          b.add(
            'plank',
            k % 2 ? slate : verdigris,
            u,
            y + 0.36,
            side * 1.05,
            1.53,
            0.31,
            2.46,
            0,
            s * k * 0.041,
            side * 0.39,
          )
          if (side === 1)
            b.add('cylinder', gold, u, y + 0.95, 0, 0.138, 1.57, 0.138, 0, PI / 2 + s * k * 0.041)
        }
        b.add(
          'plank',
          verdigris,
          s * (1.36 * k + 0.68),
          12.42 + 0.029 * k * k,
          0,
          1.5,
          0.6,
          3.6,
          0,
          s * k * 0.041,
        )
        b.add(
          'box',
          gold,
          s * (1.36 * k + 0.68),
          12.1 + 0.029 * k * k,
          1.75,
          1.45,
          0.12,
          0.17,
          0,
          s * k * 0.041,
        )
      }
      for (let k = 0; k < 4; k++) {
        const u = 1 + k * 1.11
        b.add('box', limestone, s * u, 7.81 + u * u * 0.041, 0.1, 0.26, 0.67, 0.065, 0, s * 0.27)
      }
    }
    b.add('box', '#cc3727', 0, 11.48, 0, 19, 1.17, 1.2)
    b.add('box', slate, 0, 10.96, 0.83, 1.75, 2.26, 0.49)
    b.add('box', gold, 0, 10.96, 1.1, 0.91, 0.91, 0.13, 0, PI / 4)
    for (let i = -20; i <= 20; i++)
      b.add(
        'bark',
        bronze,
        i * 0.276,
        8.2 + i * i * 0.003,
        0.1,
        0.089,
        0.36,
        0.089,
        0,
        PI / 2 + i * 0.022,
      )
  } else if (kind === 'spire') {
    belfry(b, d)
  } else if (kind === 'dome') {
    for (let i = 0; i < 16; i++) {
      const a = (i * tau) / 16
      if (i !== 4 && i !== 12) pillar(6.45 * cos(a), 6.45 * sin(a), 10, 0.48)
      b.add('box', i % 2 ? slate : gold, 7.34 * cos(a), 10.45, 7.34 * sin(a), 0.46, 1.23, 2.77, -a)
      if (i % 2 === 0 && i !== 4) lantern(6.92 * cos(a), 8.17, 6.92 * sin(a))
      const u = a + PI / 16
      b.add('box', verdigris, 7.29 * cos(u), 10.55, 7.29 * sin(u), 0.48, 0.71, 2.22, -u)
      b.add('glow', light, 7.62 * cos(u), 10.58, 7.62 * sin(u), 0.16, 0.22, 0.22)
      // Scalloped arches between the colonnade supports.
      if (![3, 4, 11, 12].includes(i))
        for (let k = 0; k < 7; k++) {
          const v = ((k + 0.5) * PI) / 7,
            dz = 1.32 * cos(v)
          b.add(
            'box',
            k % 2 ? limestone : bronze,
            6.4 * cos(u) - dz * sin(u),
            8.14 + 1.38 * sin(v),
            6.4 * sin(u) + dz * cos(u),
            0.71,
            0.51,
            0.68,
            -u,
            0,
            -v,
          )
        }
    }
    for (const y of [9.82, 10.94]) b.add('cylinder', bronze, 0, y, 0, 7.92, 0.41, 7.92)
    if (!traced) b.add('ball', verdigris, 0, 11, 0, 6.75, 6.75, 6.75)
    for (let i = 0; i < 16; i++) {
      const a = (i * tau) / 16
      for (let j = 0; j < 9; j++) {
        const t = ((j + 0.5) * PI) / 18,
          R = 6.81 * cos(t)
        b.add('box', gold, R * cos(a), 11 + 6.81 * sin(t), R * sin(a), 0.124, 1.24, 0.12, -a, t)
      }
    }
    const y = 18
    b.add('cylinder', slate, 0, y, 0, 1.41, 1.15, 1.41)
    b.add('cone', gold, 0, y + 2.94, 0, 0.64, 5, 0.64)
    b.add('glow', light, 0, y + 4, 0, 0.74, 0.74, 0.74)
    for (const sign of [-1, 1]) {
      for (let k = 0; k < 32; k++) {
        const a = (tau * k) / 32
        b.add(
          'box',
          sign < 0 ? gold : verdigris,
          2.09 * cos(a),
          y + 3.98 + 1.71 * sin(a),
          sign * 1.17 * sin(a),
          0.435,
          0.126,
          0.129,
          0,
          a + PI / 2,
          sign * 0.6,
        )
      }
      beacon(sign * 3.82, -1, 6.41, 3.73)
    }
  } else if (kind === 'tree') {
    const root = new T.Vector3(0, -0.85, 0),
      fork = new T.Vector3(0.64, 9, 0.32)
    b.branch(root, fork, 2.06, bronze)
    for (let i = 0; i < 14; i++) {
      const a = (tau * i) / 14
      const v = new T.Vector3(7 * cos(a), 0, 7 * sin(a))
      b.branch(new T.Vector3(0, 3, 0), v, 1.02, bronze)
      v.y = 10 + r() * 8
      const elbow = new T.Vector3(v.x * 0.72, 9 + r() * 2.1, v.z * 0.69)
      b.branch(fork, elbow, 1.24, bronze)
      b.branch(elbow, v, 0.78, bronze)
      const foot = new T.Vector3(1.62 * cos(a), -0.42, 1.62 * sin(a))
      b.branch(foot, new T.Vector3(0.97 * cos(a + 0.65), 8.74, 0.97 * sin(a + 0.65)), 0.65, bronze)
      const fruit = v.clone()
      fruit.y -= 3.15 + r() * 2
      b.branch(v, fruit, 0.051, gold)
      lantern(fruit.x, fruit.y, fruit.z)
      const leafColor =
        d.biome === 'bloom'
          ? '#ff88af'
          : d.biome === 'frost'
            ? '#8bcaca'
            : d.biome === 'ember'
              ? '#e5902d'
              : '#51a96a'
      b.add('spray', leafColor, v.x, v.y + 1.35, v.z, 5.45, 4.04, 5.45, a)
      for (let j = 0; j < 6; j++)
        b.add(
          'leaf',
          r() > 0.21 ? leafColor : col,
          v.x + r() * 5 - 2.5,
          v.y + r() * 3,
          v.z + r() * 5 - 2.5,
          3.85,
          2.42,
          3.61,
          a,
        )
      if (i % 3 === 0) {
        const next = new T.Vector3(v.x * 0.49, v.y + 5.73, v.z * 0.49)
        b.branch(v, next, 0.52, bronze)
        b.add('leaf', leafColor, next.x, next.y, next.z, 5.2, 3.91, 5.2, a)
        b.add('spray', light, next.x, next.y, next.z, 5.72, 4.15, 5.69, a)
      }
    }
  } else if (kind === 'pyramid') {
    for (let j = 0; j < 16; j++) {
      const size = 21 - j * 1.08
      b.add('box', j % 4 === 3 ? bronze : limestone, 0, j + 0.34, 0, size, 1, size)
      for (const s of [-1, 1]) {
        b.add('box', slate, s * 1.78, j + 0.75, size / 2 + 0.69, 0.34, 1.53, 2)
        b.add('box', gold, s * 1.78, j + 1.56, size / 2 + 0.69, 0.36, 0.1, 2)
      }
      for (let k = 0; k < 3; k++)
        b.add('box', bronze, 0, j + k / 3, size / 2 + 1.28 - k * 0.18, 3.26, 0.35, 0.69)
    }
    for (const s of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const y = 1.88 + 4 * i,
          x = s * (7.36 - i * 1.31),
          z = 10.12 - 2.16 * i
        b.add('box', slate, x, y, z, 1.63, 3.8, 1.59)
        b.add('box', verdigris, x, y + 0.19, z + 0.89, 1.24, 2.93, 0.32)
        b.add('box', gold, x, y + 0.31, z + 1.14, 0.84, 0.84, 0.19, 0, PI / 4)
        b.add('glow', light, x, y + 0.31, z + 1.27, 0.21, 0.21, 0.14)
        b.add('pyramid', gold, x, y + 2.41, z, 1.16, 1.18, 1.16, PI / 4)
      }
      beacon(s * 3.4, -1, 11.67, 5.63)
      standard(s * 3.36, 3.57, 12.35, 2.41)
    }
    b.add('box', verdigris, 0, 17, 0, 4.7, 2.53, 4.7)
    b.add('pyramid', gold, 0, 19.94, 0, 4.3, 3.72, 4.3, PI / 4)
    b.add('box', col, 0, 17, 2.36, 1.32, 1.32, 0.14, 0, PI / 4)
  } else if (kind === 'lantern') lantern(0, 0, 0)
  else
    b.add(
      kind === 'rock' ? 'stone' : 'ball',
      kind === 'rock' ? slate : col,
      0,
      0.45,
      0,
      0.65,
      0.72,
      0.65,
    )
}
// An open street passes straight through the lower arcade. The octagonal
// drum, shutters and gallery all use the same eight local facade frames.
function belfry(b: Batch, d: Design) {
  const {
    limestone: plaster,
    bronze: ash,
    slate: ink,
    verdigris: tile,
    gold,
    cloth: red,
    light: accent,
  } = palette(d)
  const stone = '#aa7960',
    dark = '#213f53'
  const floor = (x: number, y: number, z: number, r: number, h: number, c: string) => {
    b.add('drum', c, x, y, z, r, h, r)
  }
  const roof = (x: number, y: number, z: number, r: number, h: number, c: string) => {
    b.add('roof', c, x, y, z, r, h, r)
    floor(x, y - 0.06, z, r * 0.985, 0.17, ink)
    floor(x, y + 0.05, z, r, 0.079, gold)
    floor(x, y + h, z, 0.115 * r, 0.38, gold)
    b.add('cone', gold, x, y + h + 0.78, z, 0.065 * r, 1.38, 0.065 * r)
  }
  function lantern(x: number, y: number, z: number, scale = 1) {
    b.add('glow', accent, x, y, z, 0.25 * scale, 0.53 * scale, 0.25 * scale)
    for (const s of [-1, 1])
      b.add('cylinder', ink, x, y + s * 0.32 * scale, z, 0.296 * scale, 0.113 * scale, 0.296 * scale)
    b.add('blade', gold, x, y - 0.51 * scale, z, 0.085 * scale, 0.41 * scale, 0.086 * scale, 0, PI)
  }
  // Stone abutments and a ring of alternating masonry voussoirs.
  for (const s of [-1, 1]) {
    const x = s * 4.28
    b.add('box', stone, x, 1.65, 0, 3.62, 8.52, 7.4)
    b.add('box', plaster, x, 4.98, 0, 3.61, 3.43, 7.54)
    for (const side of [-1, 1]) {
      const z = side * 3.82
      for (const k of [2.65, 5.92]) {
        b.add('box', ash, s * k, 2.58, z, 0.54, 7.1, 0.73)
        for (const y of [0.34, 1.15, 4.36, 5.9])
          b.add('box', y < 2 ? ink : gold, s * k, y, z, 0.71, y < 2 ? 0.44 : 0.18, 0.88)
      }
      for (let i = 0; i < 6; i++) {
        const a = ((i + 0.5) * PI) / 12
        b.add(
          'box',
          i % 2 ? plaster : stone,
          s * 2.9 * cos(a),
          3.12 + 2.85 * sin(a),
          z,
          0.93,
          0.78,
          0.66,
          0,
          s * a,
        )
      }
      b.add('plank', red, x, 4.87, z + side * 0.23, 1.21, 3.85, 0.11)
      for (const y of [3.32, 6.18]) b.add('box', gold, x, y, z + side * 0.3, 1.19, 0.13, 0.085)
      b.add('box', gold, x, 4.6, z + side * 0.32, 0.72, 0.72, 0.09, 0, PI / 4)
      b.add('box', tile, x, 4.6, z + side * 0.38, 0.39, 0.39, 0.08, 0, PI / 4)
      lantern(s * 2.33, 3.52, z + side * 0.32, 1.28)
    }
    // Flanking stalls, with curved stripes and a scalloped hanging edge.
    const u = s * 7.51
    for (const dz of [-1.3, 1.3])
      for (const dx of [-2, 2]) b.add('bark', ash, u + dx, 0.79, 4.6 + dz, 0.084, 4.24, 0.084)
    for (let i = -4; i <= 4; i++) {
      const shade = i % 2 === 0 ? plaster : s > 0 ? tile : red
      b.add('plank', shade, u + i * 0.49, 2.92, 4.15, 0.5, 0.13, 2.86, 0.0, 0, 0.315)
      b.add('plank', shade, u + i * 0.49, 2.44, 5.86, 0.5, 0.13, 0.97, 0.0, 0, 0.19)
      b.add('plank', shade, u + i * 0.49, 2.18, 6.25, 0.5, 0.35, 0.13)
      b.add('ball', shade, u + i * 0.49, 2.04, 6.25, 0.25, 0.148, 0.08)
    }
    b.add('plank', ash, u, 0.06, 5.65, 4.24, 1.69, 0.95)
    for (let k = -2; k <= 2; k++) {
      b.add('plank', stone, u + k * 0.76, 0.9, 5.65, 0.73, 0.23, 0.94)
      for (let j = 0; j < 3; j++)
        b.add(
          'ball',
          [red, gold, '#7db750'][j],
          u + k * 0.76 + 0.2 * (j - 1),
          1.1,
          5.63 + 0.09 * sin(k + j),
          0.15,
          0.16,
          0.19,
        )
    }
    lantern(u, 1.83, 5.09, 0.8)
  }
  for (const z of [-2.7, 0, 2.7]) b.add('plank', ink, 0, 5.96, z, 6, 0.64, 0.64)
  b.add('box', ash, 0, 6.68, 0, 12.72, 1.28, 8.8)
  b.add('box', ink, 0, 7.28, 0, 13.2, 0.35, 9.29)
  function gallery(x: number, y: number, z: number, r: number, h: number, open: boolean) {
    floor(x, y + h / 2, z, r, h, open ? ink : plaster)
    for (let k = 0; k < 8; k++) {
      const a = (k * PI) / 4
      function facing(
        d: number,
        u: number,
        v: number,
        w: number,
        l: number,
        depth: number,
        c: string,
        rot = 0,
      ) {
        b.add(
          'box',
          c,
          x + d * sin(a) + u * cos(a),
          y + v,
          z + d * cos(a) - u * sin(a),
          w,
          l,
          depth,
          a,
          rot,
        )
      }
      const rr = r * 0.93
      facing(rr, 0, h * 0.53, r * 0.42, h * 0.67, 0.14, ink)
      facing(rr + 0.09, 0, h * 0.55, r * 0.31, h * 0.47, 0.12, open ? '#864128' : dark)
      for (const side of [-1, 1]) {
        facing(rr + 0.12, r * 0.36 * side, h * 0.5, 0.14, h, 0.24, ash)
        facing(rr + 0.18, side * r * 0.1, h * 0.55, r * 0.16, h * 0.38, 0.09, '#ffab37')
        facing(rr + 0.2, side * r * 0.13, h * 0.86, r * 0.35, 0.16, 0.18, ink, -side * 0.56)
        facing(rr + 0.23, side * r * 0.1, h * 0.52, 0.05, h * 0.39, 0.1, ash)
      }
      if (open) lantern(x + sin(a) * (rr + 0.43), y + h * 0.52, z + cos(a) * (rr + 0.43), 1.25)
      facing(rr + 0.25, 0, h * 0.69, r * 0.4, 0.1, 0.13, ash)
      facing(rr + 0.18, 0, h * 0.22, r * 0.55, 0.19, 0.43, ash)
    }
    for (const level of [y, y + h]) {
      floor(x, level, z, r * 1.08, 0.31, ink)
      floor(x, level + 0.21, z, r * 1.089, 0.13, gold)
    }
  }
  gallery(0, 7.32, 0, 4.94, 5.6, false)
  roof(0, 12.96, 0, 6.34, 3.95, tile)
  gallery(0, 14.88, 0, 2.47, 4.27, true)
  roof(0, 19.3, 0, 3.58, 5.77, dark)
  b.add('glow', accent, 0, 26.02, 0, 0.27, 0.52, 0.27)
  // Wind vane and an asymmetric pennant.
  b.add('bark', ink, 0, 26.43, 0, 0.072, 3, 0.072)
  for (let i = 0; i < 9; i++) {
    b.add(
      'plank',
      i === 1 ? gold : red,
      0.18 + i * 0.34,
      27.28 + 0.18 * sin(i * 0.87),
      0.23 * sin(i * 0.76),
      0.41,
      1.01 - i * 0.082,
      0.094,
      -0.44 * cos(i * 0.76),
      0.24 * cos(i * 0.87),
    )
  }
  for (const s of [-1, 1]) {
    const x = s * 5.27,
      z = s * 0.9,
      h = s === 1 ? 13.8 : 11.57
    floor(x, 4.86, z, 1.65, 11.42, stone)
    gallery(x, 9.56, z, 1.52, h - 9.56, true)
    roof(x, h, z, 2.12, 3.48, tile)
  }
}
