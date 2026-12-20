import { openDB } from 'idb'
import type { World } from './model'
import type { Patch } from './world/frontier'
import { header, type Page } from './world/pages'
const ready = openDB('godus', 2, {
  upgrade(db, old) {
    if (old < 1) {
      db.createObjectStore('worlds', { keyPath: 'id' })
      db.createObjectStore('views', { keyPath: ['world', 'id'] }).createIndex('world', 'world')
    }
    if (old < 2)
      db.createObjectStore('catalog', { keyPath: ['world', 'id'] }).createIndex('world', 'world')
  },
  blocking() {
    void ready.then((db) => db.close())
  },
})
export const save = async (w: World) => {
  w.updated = Date.now()
  await (await ready).put('worlds', w)
}
export const list = async (): Promise<World[]> =>
  (await (await ready).getAll('worlds')).sort((a, b) => b.updated - a.updated)
export async function storeView(p: Patch) {
  const tx = (await ready).transaction(['views', 'catalog'], 'readwrite')
  await Promise.all([tx.objectStore('views').put(p), tx.objectStore('catalog').put(header(p)), tx.done])
}
export async function pageFor(world: string, id: string): Promise<Patch | undefined> {
  return (await ready).get('views', [world, id])
}
export async function catalog(world: string): Promise<Page[]> {
  const db = await ready
  const pages: Page[] = await db.getAllFromIndex('catalog', 'world', world)
  // Older saves have no header. Migrate one at a time on first use.
  const ids = new Set(pages.map((p) => p.id))
  for (const key of await db.getAllKeysFromIndex('views', 'world', world)) {
    const id = (key as string[])[1]
    if (ids.has(id)) continue
    const patch = await pageFor(world, id)
    if (!patch) continue
    const page = header(patch)
    await db.put('catalog', page)
    pages.push(page)
  }
  return pages
}
export async function remove(id: string) {
  const tx = (await ready).transaction(['worlds', 'views', 'catalog'], 'readwrite')
  await tx.objectStore('worlds').delete(id)
  for (const name of ['views', 'catalog']) {
    const store = tx.objectStore(name)
    for (const key of await store.index('world').getAllKeys(id)) await store.delete(key)
  }
  await tx.done
}
