import { depthUnit, footprint, side, step, focal } from './surface'

interface Frame {
  pixels: Uint8Array
  depth: Uint16Array
  matrix: number[]
}

// The renderer already knows the precise surface depth. Keep color and
// depth on the same ray, and mark discontinuities for reduced splat opacity.
function lift({ pixels, depth, matrix: m }: Frame) {
  const capacity = Math.ceil(side / step) ** 2
  const points = new Float32Array(capacity * 7)
  const axes = new Float32Array(capacity * 6)
  let count = 0
  for (let y = 1; y < side; y += step)
    for (let x = 1; x < side; x += step) {
      const k = y * side + x
      const raw = depth[k] * depthUnit
      if (raw < 1.5 || raw > 96) continue
      const offset = count * 7
      footprint(depth, k, m, axes, count * 6)
      const d = raw * 0.997
      const xx = ((x + 0.5) / focal - 1) * d
      const yy = (1 - (y + 0.5) / focal) * d
      for (let c = 0; c < 3; c++) {
        points[offset + c] = m[12 + c] + xx * m[c] + yy * m[c + 4] - d * m[c + 8]
        points[offset + c + 3] = pixels[k * 4 + c] / 255
      }
      const threshold = Math.max(0.6, raw * 0.1) / depthUnit
      const edge = (j: number) => Math.abs(depth[k] - depth[j]) > threshold
      points[offset + 6] =
        d *
        0.032 *
        (edge(k - 1) ||
        edge(k - side) ||
        x === side - 1 ||
        y === side - 1 ||
        edge(k + 1) ||
        edge(k + side)
          ? -1
          : 1)
      count++
    }
  return { points: points.subarray(0, count * 7), axes: axes.subarray(0, count * 6) }
}
self.onmessage = ({ data }: MessageEvent<Frame>) => {
  const result = lift(data)
  postMessage(result, { transfer: [result.points.buffer, result.axes.buffer] })
}
