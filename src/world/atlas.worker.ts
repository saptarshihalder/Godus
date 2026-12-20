import { reconstruct, depthOrder, type SortRequest, type SortResult } from './gaussians'

let current = -1
let centers: Float32Array = new Float32Array()
self.onmessage = ({ data }: MessageEvent<SortRequest>) => {
  const { version, dir, scans } = data
  let field: SortResult['field']
  if (scans) {
    const { centers: positions, ...geometry } = reconstruct(scans, Date.now())
    centers = positions
    field = geometry
    current = version
  }
  if (version !== current) return
  const order = depthOrder(centers, dir)
  const transfer = [order.buffer]
  if (field) transfer.push(field.position.buffer, field.color.buffer, field.uv.buffer, field.life.buffer)
  postMessage({ version, order, field } satisfies SortResult, { transfer })
}
