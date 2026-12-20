// The guide is a square 90 degree pinhole camera. RG stores an unsigned
// 16-bit linear distance. Zero is the sky and 65535 is beyond our capture.
export const side = 512
export const step = 3
export const depthUnit = 128 / 65535
export const focal = side / 2
const { abs, min, max } = Math

// Use the actual surface tangent rather than a disc facing the capture camera.
// Scale columns of the lifting Jacobian to one standard deviation. The world
// covariance is uuᵀ + vvᵀ, including shear. Do not span a depth discontinuity.
export function footprint(
  depth: Uint16Array,
  k: number,
  m: number[],
  out: Float32Array,
  offset: number,
) {
  const x = k % side, y = Math.floor(k / side)
  const d = depth[k] * depthUnit
  const sx = (x + 0.5) / focal - 1, sy = 1 - (y + 0.5) / focal
  const pitch = d * step / focal
  const limit = max(0.012, 3.5 * pitch)
  for (let axis = 0; axis < 2; axis++) {
    const stride = axis ? step * side : step
    const at = axis ? y : x
    const before = at >= step ? depth[k - stride] * depthUnit : 0
    const after = at < side - step ? depth[k + stride] * depthUnit : 0
    const left = before > 0 && abs(d - before) < limit
    const right = after > 0 && abs(after - d) < limit
    const slope = left && right ? (after - before) / 2 : left ? d - before : right ? after - d : 0
    const dx = (axis ? 0 : pitch) + sx * slope
    const dy = (axis ? -pitch : 0) + sy * slope
    const scale = (left && right ? 0.74 : 0.49) * min(1, 3 * pitch / Math.hypot(dx, dy, slope))
    for (let c = 0; c < 3; c++)
      out[offset + axis * 3 + c] = scale * (dx * m[c] + dy * m[4 + c] - slope * m[8 + c])
  }
}

export function ease(dt: number, seconds: number) {
  return -Math.expm1(-max(0, dt) / seconds)
}
