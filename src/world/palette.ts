import * as T from 'three/webgpu'
import type { Design } from '../model'

// The planner can return any sRGB accent, including black or pure white.
// Keep a dark, midtone and light foundation in every region. Restrict
// the accent to dyed material, enamel and lamplight to preserve contrast.
const materials = {
  rift: ['#e6d7af', '#354359', '#936441', '#287565', '#b63e32'],
  frost: ['#d9e5ed', '#283758', '#7f5348', '#376098', '#a22943'],
  bloom: ['#ffe6ce', '#382343', '#874140', '#425684', '#dc3726'],
  isles: ['#ffe5af', '#193c53', '#a96a36', '#12897e', '#cc422a'],
  ember: ['#f7ca91', '#432a46', '#934e3c', '#22616a', '#c14130'],
}
export function palette(d: Design) {
  const [limestone, slate, bronze, verdigris, dye] = materials[d.biome]
  const accent = new T.Color(d.accent)
  const pigment = (base: string, k: number) => '#' + new T.Color(base).lerp(accent, k).getHexString()
  const cloth = pigment(dye, 0.38)
  const gold = pigment('#ffbf48', 0.18)
  const light = pigment('#ffbb41', 0.49)
  return { limestone, slate, bronze, verdigris, cloth, gold, light }
}
