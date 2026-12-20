// Keep each static asset under the temporary Workers 5 MiB limit.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs'
const dir = 'public/runtime/',
  base = 'node_modules/onnxruntime-web/dist/'
mkdirSync(dir, { recursive: true })
copyFileSync(base + 'ort.webgpu.bundle.min.mjs', dir + 'ort.mjs')
for (const [file, name] of [
  [base + 'ort-wasm-simd-threaded.asyncify.wasm', 'wasm'],
  ['research/repair.onnx', 'repair'],
]) {
  const data = readFileSync(file),
    size = 4 * 1024 * 1024
  const pieces = []
  for (let i = 0; i < data.length; i += size) {
    const filename = name + '.' + i / size + '.bin'
    writeFileSync(dir + filename, data.subarray(i, i + size))
    pieces.push(filename)
  }
  writeFileSync(dir + name + '.json', JSON.stringify(pieces))
}
