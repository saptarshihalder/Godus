import { depthUnit, footprint, side as N, step } from '../world/surface'
import type * as ORT from 'onnxruntime-web'
const runtime = '/runtime/'
let ort: typeof ORT,
  half = false,
  fp16 = false
const T = 64,
  area = T * T
async function init() {
  ort = await import(/* @vite-ignore */ location.origin + runtime + 'ort.mjs')
  const adapter = await navigator.gpu?.requestAdapter()
  const hardware = !!adapter && !adapter.info.isFallbackAdapter
  if (!hardware) options.executionProviders = ['wasm']
  half = hardware && typeof Float16Array !== 'undefined' && adapter.features.has('shader-f16')
  fp16 = half
  ort.env.wasm.numThreads = 1
  ort.env.wasm.wasmBinary = await assemble('wasm')
}
async function bytes(url: string) {
  const res = await fetch(url, { signal: AbortSignal.timeout(90000) })
  if (!res.ok) throw Error('Unable to load ' + url)
  return new Uint8Array(await res.arrayBuffer())
}
async function assemble(name: string) {
  const parts: string[] = await (await fetch(runtime + name + '.json')).json()
  // Release each chunk before fetching the next one. Do not materialize
  // a second complete copy of the model alongside the assembled buffer.
  const last = await bytes(runtime + parts[parts.length - 1])
  const unit = 4 * 1024 * 1024
  const buffer = new Uint8Array((parts.length - 1) * unit + last.length)
  buffer.set(last, (parts.length - 1) * unit)
  for (let i = 0; i < parts.length - 1; i++) {
    const block = await bytes(runtime + parts[i])
    if (block.length !== unit) throw Error('Truncated inference chunk')
    buffer.set(block, i * unit)
  }
  return buffer
}
const options = { executionProviders: navigator.gpu ? ['webgpu', 'wasm'] : ['wasm'] }
let model: ORT.InferenceSession | undefined, depthNet: ORT.InferenceSession | undefined

async function repair(x: Float32Array) {
  if (!model) {
    try {
      model = await ort.InferenceSession.create(
        half ? await bytes('/models/repair-fp16.onnx') : await assemble('repair'),
        options,
      )
    } catch {
      fp16 = false
      model = await ort.InferenceSession.create(await assemble('repair'), {
        executionProviders: ['wasm'],
      })
    }
  }
  const dims = [1, 12, T, T]
  const tile = fp16
    ? new ort.Tensor('float16', new Uint16Array(new Float16Array(x).buffer), dims)
    : new ort.Tensor('float32', x, dims)
  const out = (await model.run({ tile })).repair
  return fp16
    ? new Float32Array(new Float16Array((out.data as Uint16Array).buffer))
    : (out.data as Float32Array)
}
async function predict(ctx: OffscreenCanvasRenderingContext2D, bitmap: ImageBitmap) {
  const s = 266
  if (!depthNet) {
    const base =
      'https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/4472b7362082ad9968fee890ca0f1e5aca36b93d/onnx/'
    const data = await bytes(base + (half ? 'model_q4f16.onnx' : 'model_quantized.onnx'))
    depthNet = await ort.InferenceSession.create(data, half ? options : { executionProviders: ['wasm'] })
  }
  ctx.drawImage(bitmap, 0, 0, s, s)
  const img = ctx.getImageData(0, 0, s, s).data
  const arr = new Float32Array(s * s * 3)
  for (let c = 0; c < 3; c++)
    for (let i = 0; i < s * s; i++)
      arr[i + c * s * s] = (img[i * 4 + c] / 255 - [0.485, 0.456, 0.406][c]) / [0.229, 0.224, 0.225][c]
  const result = (await depthNet.run({ pixel_values: new ort.Tensor('float32', arr, [1, 3, s, s]) }))[
    depthNet.outputNames[0]
  ]
  const data = result.data as Float32Array
  return (i: number) => data[Math.floor((Math.floor(i / N) * s) / N) * s + Math.floor(((i % N) * s) / N)]
}
interface Location {
  x: number
  z: number
  yaw: number
}
interface Work {
  view: Location
  previousView?: Location
  local: boolean
  image: string
  draft?: boolean
  depth: Uint16Array
  matrix: number[]
  previous?: Float32Array
}
async function lift({ image, depth, matrix: m, previous, view, previousView, local, draft }: Work) {
  const ctx = new OffscreenCanvas(N, N).getContext('2d', { willReadFrequently: true })!
  const bitmap = await createImageBitmap(
    new Blob([Uint8Array.from(atob(image), (x) => x.charCodeAt(0))]),
  )
  let sample: ((i: number) => number) | undefined
  try {
    if (!local && !draft) sample = await predict(ctx, bitmap)
  } catch (e) {
    console.warn('Using rendered guide depth', e)
  }
  ctx.drawImage(bitmap, 0, 0, N, N)
  bitmap.close()
  const rgb = ctx.getImageData(0, 0, N, N).data
  // Fit relative inverse depth to the renderer. Only trust small residuals around real surfaces.
  let sx = 0,
    sy = 0,
    sxx = 0,
    sxy = 0,
    n = 0
  if (sample)
    for (let i = 0; i < depth.length; i += 13)
      if (depth[i] * depthUnit > 2 && depth[i] * depthUnit < 95) {
        const x = sample(i),
          y = 1 / (depthUnit * depth[i])
        sx += x
        sy += y
        sxx += x * x
        sxy += x * y
        n++
      }
  const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx),
    intercept = (sy - slope * sx) / n
  const z = new Float32Array(depth.length),
    prior = new Float32Array(depth.length * 4)
  for (let i = 0; i < z.length; i++) {
    const raw = depth[i] * depthUnit
    if (raw < 1.5 || raw > 96) continue
    const est = sample && slope > 0 ? 1 / (sample(i) * slope + intercept) : raw
    z[i] = raw + (Math.abs(est - raw) < raw * 0.1 ? (est - raw) * 0.06 : 0)
  }
  // Z-buffer the previous RGB-D view into this anchor, rejecting occluded history.
  if (previous)
    for (let i = 0; i < previous.length; i += 7) {
      const x = previous[i] - m[12],
        y = previous[i + 1] - m[13],
        d = previous[i + 2] - m[14]
      const dist = -(x * m[8] + y * m[9] + d * m[10])
      if (dist <= 0 || !previous[i + 6]) continue
      const px = Math.floor(256 * (1 + (x * m[0] + y * m[1] + d * m[2]) / dist)),
        py = Math.floor(256 * (1 - (x * m[4] + y * m[5] + d * m[6]) / dist))
      if (px < 1 || px > 510 || py < 1 || py > 510) continue
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const j = (py + dy) * N + px + dx
          if (Math.abs(dist - z[j]) > 0.45 || (prior[4 * j + 3] && prior[4 * j + 3] < dist)) continue
          for (let c = 0; c < 3; c++) prior[j * 4 + c] = previous[i + 3 + c]
          prior[j * 4 + 3] = dist
        }
    }
  // When running locally, reproject the last sparse scan and fill unmatched edges
  // using a lower-resolution guide. Retain original samples for verification.
  const low = local && !draft ? ctx.createImageData(64, 64) : undefined
  if (low) {
    ctx.drawImage(ctx.canvas, 0, 0, 512, 512, 0, 0, 64, 64)
    low.data.set(ctx.getImageData(0, 0, 64, 64).data)
  }
  const masks = new Uint8Array(z.length),
    tiles = new Map<number, number>()
  for (let i = N; i < z.length; i++) {
    if (!z[i]) continue
    if (
      (i % N !== 0 && Math.abs(z[i] - z[i - 1]) > Math.max(0.6, z[i] * 0.1)) ||
      Math.abs(z[i] - z[i - N]) > Math.max(0.6, z[i] * 0.1)
    ) {
      masks[i] = 1
      const k = Math.floor(i / N / T) * 8 + Math.floor((i % N) / T)
      tiles.set(k, 1 + (tiles.get(k) ?? 0))
    }
  }
  let repaired = 0
  for (const [tile] of [...tiles].sort((a, b) => b[1] - a[1]).slice(0, draft ? 0 : 5)) {
    const x = new Float32Array(12 * area)
    const at = (i: number) =>
      Math.floor(tile / 8) * T * N + (tile % 8) * T + Math.floor(i / T) * N + (i % T)
    for (let i = 0; i < area; i++) {
      const k = at(i),
        ok = +!!prior[k * 4 + 3]
      for (let c = 0; c < 3; c++) {
        x[i + area * c] =
          low && masks[k]
            ? low.data[(Math.floor(k / N / 8) * 64 + Math.floor((k % N) / 8)) * 4 + c] / 255
            : rgb[k * 4 + c] / 255
        x[i + area * (3 + c)] = prior[k * 4 + c]
      }
      x[i + area * 6] = 1 / (1 + z[k] * 0.08)
      x[i + area * 7] = masks[k]
      if (previousView) {
        const deltaX = view.x - previousView.x,
          deltaZ = view.z - previousView.z
        const dx = (deltaX * Math.cos(view.yaw) - deltaZ * Math.sin(view.yaw)) / (z[k] + 1)
        x[i + area * 8] = Math.max(-0.27, Math.min(0.27, dx + Math.sin(previousView.yaw - view.yaw)))
        x[i + area * 9] = Math.max(
          -0.27,
          Math.min(
            0.27,
            (((k / N - 256) / 256) * (deltaZ * Math.cos(view.yaw) + deltaX * Math.sin(view.yaw))) /
              (z[k] + 1),
          ),
        )
      }
      x[i + area * 10] = ok
      x[i + area * 11] = 1 - ok
    }
    const out = await repair(x)
    for (let i = 0; i < area; i++) {
      const k = at(i)
      if (!masks[k] || out[i + area * 4] < 0.5) continue
      for (let c = 0; c < 3; c++) rgb[k * 4 + c] = out[c * area + i] * 255
      z[k] += Math.max(-0.1, Math.min(0.1, (x[6 * area + i] - out[3 * area + i]) * 3))
      repaired++
    }
  }
  const points: number[] = []
  const axes = new Float32Array(Math.ceil(N / step) ** 2 * 6)
  for (let y = 1; y < N; y += step)
    for (let x = 1; x < N; x += step) {
      const k = y * N + x
      if (!z[k]) continue
      footprint(depth, k, m, axes, (points.length / 7) * 6)
      const raw = depth[k] * depthUnit
      const d = Math.min(raw * 0.999, Math.max(raw * 0.992, z[k] - raw * 0.003)),
        xx = ((x + 0.5) / 256 - 1) * d,
        yy = (1 - (y + 0.5) / 256) * d
      for (let c = 0; c < 3; c++) points.push(m[12 + c] + xx * m[c] + yy * m[c + 4] - d * m[c + 8])
      for (let c = 0; c < 3; c++) points.push(rgb[k * 4 + c] / 255)
      points.push(d * 0.032 * (masks[k] ? -1 : 1))
    }
  return {
    points: new Float32Array(points),
    axes: axes.slice(0, (points.length / 7) * 6),
    repaired,
    depthInferred: !!sample && slope > 0,
  }
}
self.onmessage = async ({ data }: MessageEvent<Work>) => {
  try {
    if (!data.draft && !ort) await init()
    const result = await lift(data)
    postMessage(result, { transfer: [result.points.buffer, result.axes.buffer] })
  } catch (e) {
    postMessage({ error: String(e) })
  }
}
