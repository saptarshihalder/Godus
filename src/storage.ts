import { openDB } from 'idb'
import type { World } from './model'
import type { Patch } from './world/frontier'
const ready = openDB('godus', 1, {
  upgrade(db) {
    db.createObjectStore('worlds', { keyPath: 'id' })
    db.createObjectStore('views', { keyPath: ['world', 'id'] }).createIndex('world', 'world')
  },
})
export const save = async (w: World) => {
  w.updated = Date.now()
  await (await ready).put('worlds', w)
}
export const list = async (): Promise<World[]> =>
  (await (await ready).getAll('worlds')).sort((a, b) => b.updated - a.updated)
export const storeView = async (p: Patch) => {
  await (await ready).put('views', p)
}
export const views = async (id: string): Promise<Patch[]> =>
  (await ready).getAllFromIndex('views', 'world', id)
export async function remove(id: string) {
  const tx = (await ready).transaction(['worlds', 'views'], 'readwrite')
  await tx.objectStore('worlds').delete(id)
  const store = tx.objectStore('views')
  for (const key of await store.index('world').getAllKeys(id)) await store.delete(key)
  await tx.done
}
