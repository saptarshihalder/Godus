import { makeTile, type TileJob } from './field'
self.onmessage = ({ data }: MessageEvent<TileJob>) => {
  const tile = makeTile(data)
  postMessage(tile, {
    transfer: [
      tile.positions.buffer,
      tile.normals.buffer,
      tile.colors.buffer,
      tile.grass.buffer,
      tile.flowers.buffer,
    ],
  })
}
