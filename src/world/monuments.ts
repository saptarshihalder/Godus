import * as T from 'three/webgpu'
import { random, type Design, type Edit } from '../model'
import type { Batch } from './land'

const { sin, cos, PI } = Math
const tau = 2 * PI

// Build masonry one block at a time so a fracture can move each group
// with its original inlays, instead of substituting a debris effect.
export function monument(b: Batch, kind: NonNullable<Edit['spawn']>, d: Design, traced: boolean) {
  const limestone = '#e6d7af',
    slate = '#354359',
    bronze = '#936441',
    gold = '#ffbf48',
    verdigris = '#2d8980'
  const col = d.accent,
    r = random(127)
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
    b.add('cylinder', col, x, y, z, 0.28, 0.7, 0.28)
    for (const s of [-1, 1]) b.add('cylinder', slate, x, y + s * 0.37, z, 0.33, 0.09, 0.33)
    b.add('cone', gold, x, y - 0.58, z, 0.085, 0.36, 0.085)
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
      if (i !== 0) pillar(x + Math.sign(x) * -3.5, 0, y, 1.15)
      if (Math.abs(i) === 3) pillar(x + Math.sign(x) * 3.5, 0, y, 1.22)
    }
  } else if (kind === 'gate') {
    for (const s of [-1, 1]) {
      const x = s * 5.35
      b.add('box', '#d5432d', x, 6, 0, 1.06, 12, 1.06)
      for (const y of [0.62, 1.45, 8.8, 11.55])
        b.add('box', slate, x, y, 0, 1.36, y < 1 ? 1.5 : 0.33, 1.36)
      for (const y of [1.5, 8.94, 11.39]) b.add('box', gold, x, y, 0, 1.45, 0.12, 1.45)
      lantern(x, 8.05, 0.94)
      b.add('box', '#d5432d', s * 4.06, 10.22, 0, 8.22, 0.63, 0.93)
      for (let k = 0; k < 7; k++) {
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
  } else if (kind === 'dome' || kind === 'spire') {
    for (let i = 0; i < 16; i++) {
      const a = (i * tau) / 16
      if (i !== 4 && i !== 12) pillar(6.45 * cos(a), 6.45 * sin(a), 10, 0.48)
      b.add('box', i % 2 ? slate : gold, 7.34 * cos(a), 10.45, 7.34 * sin(a), 0.46, 1.23, 2.77, -a)
      if (i % 2 === 0 && i !== 4) lantern(6.92 * cos(a), 8.17, 6.92 * sin(a))
    }
    for (const y of [9.82, 10.94]) b.add('cylinder', bronze, 0, y, 0, 7.92, 0.41, 7.92)
    if (kind === 'dome') {
      if (!traced) b.add('ball', verdigris, 0, 11, 0, 6.75, 6.75, 6.75)
      for (let i = 0; i < 16; i++) {
        const a = (i * tau) / 16
        for (let j = 0; j < 9; j++) {
          const t = ((j + 0.5) * PI) / 18,
            R = 6.81 * cos(t)
          b.add('box', gold, R * cos(a), 11 + 6.81 * sin(t), R * sin(a), 0.124, 1.24, 0.12, -a, t)
        }
      }
    } else {
      for (let k = 0; k < 4; k++) {
        const rad = 6.46 - 1.28 * k,
          y = 13 + 4 * k
        b.add('cylinder', k % 2 ? limestone : verdigris, 0, y, 0, rad, 4.22, rad)
        b.add('cone', slate, 0, y + 2.83, 0, rad * 1.35, 2.6, rad * 1.35)
        for (let i = 0; i < 10; i++)
          b.add('box', gold, rad * cos((i * tau) / 10), y, rad * sin((i * tau) / 10), 0.37, 2.23, 0.38)
      }
    }
    const y = kind === 'dome' ? 18 : 27
    b.add('cylinder', slate, 0, y, 0, 1.41, 1.15, 1.41)
    b.add('cone', gold, 0, y + 2.94, 0, 0.64, 5, 0.64)
    b.add('ball', col, 0, y + 4, 0, 0.56, 0.56, 0.56)
  } else if (kind === 'tree') {
    const root = new T.Vector3(0, -0.85, 0),
      fork = new T.Vector3(0.64, 9, 0.32)
    b.branch(root, fork, 2.06, bronze)
    for (let i = 0; i < 14; i++) {
      const a = (tau * i) / 14
      const v = new T.Vector3(7 * cos(a), 0, 7 * sin(a))
      b.branch(new T.Vector3(0, 3, 0), v, 1.02, bronze)
      v.y = 10 + r() * 8
      b.branch(fork, v, 0.72, bronze)
      for (let j = 0; j < 6; j++)
        b.add(
          'leaf',
          r() > 0.21 ? '#51a96a' : col,
          v.x + r() * 5 - 2.5,
          v.y + r() * 3,
          v.z + r() * 5 - 2.5,
          3.85,
          2.42,
          3.61,
          a,
        )
      lantern(v.x, v.y - 2.9, v.z)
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
