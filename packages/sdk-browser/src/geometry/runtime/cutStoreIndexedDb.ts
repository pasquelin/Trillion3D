import { MIB } from '../../../../math/src/constants.ts'
import type { PageCutPayload } from '../../../../sdk-core/src/page/taskContracts.ts'
import type { CutStore } from './cutStore.ts'

/**
 * What the store keeps on disk at most, in bytes. A value declared, not derived: it stands for the
 * room an origin lends the cuts it keeps between openings. A smaller one only cuts again sooner
 * after edits, a larger one only takes more disk; no image changes with it.
 */
const CUT_STORE_BYTES = 512 * MIB

const NAME = 'trillion3d-runtime-cuts',
  CUTS = 'cuts',
  USES = 'uses'

/** What the store says of a kept cut: its weight and when it was last read or written. */
type Use = { bytes: number; used: number }

/** The bytes a kept cut weighs: the buffers its pages are views on, its tree and its roots. */
function weight(cut: PageCutPayload) {
  const buffers = new Set<ArrayBufferLike>()
  for (const { index, geometry } of cut.pages) buffers.add(index.buffer).add(geometry.buffer)
  if (cut.rayTracing) buffers.add(cut.rayTracing.nodes.buffer).add(cut.rayTracing.triangles.buffer)
  const roots = cut.roots?.drawn
  for (const array of [roots?.positions, roots?.normals, roots?.uvs, roots?.colors, roots?.indices])
    if (array) buffers.add(array.buffer)
  let bytes = 0
  for (const buffer of buffers) bytes += buffer.byteLength
  return bytes
}

const done = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

function open() {
  const request = indexedDB.open(NAME, 1)
  request.onupgradeneeded = () => {
    request.result.createObjectStore(CUTS)
    request.result.createObjectStore(USES)
  }
  return done(request)
}

/** Drops the least recently used cuts until what is kept weighs `budget` at most. */
async function evict(tx: IDBTransaction, budget: number) {
  const uses = tx.objectStore(USES)
  const [keys, values] = await Promise.all([
    done(uses.getAllKeys()),
    done(uses.getAll() as IDBRequest<Use[]>),
  ])
  const order = keys.map((key, i) => ({ key, ...values[i] })).sort((a, b) => a.used - b.used)
  let total = order.reduce((sum, use) => sum + use.bytes, 0)
  for (const use of order) {
    if (total <= budget) break
    tx.objectStore(CUTS).delete(use.key)
    uses.delete(use.key)
    total -= use.bytes
  }
}

/**
 * The cuts kept in the origin's IndexedDB from one opening to the next, opened by the first ask:
 * a read marks the cut used, a write evicts the least recently used past `budget` in the same
 * transaction, and a cut heavier than the whole budget is not kept. `put` hands IndexedDB the cut,
 * which copies it then and there, and returns without waiting for the disk. A database the
 * platform refuses (an opaque origin, a full disk) rejects, and the cutter then keeps nothing.
 */
export function indexedDbCutStore(budget = CUT_STORE_BYTES): CutStore {
  let db: Promise<IDBDatabase> | undefined
  const opened = () => (db ??= open())
  return {
    async get(key) {
      const tx = (await opened()).transaction([CUTS, USES], 'readwrite')
      const cut: unknown = await done(tx.objectStore(CUTS).get(key))
      const use = (await done(tx.objectStore(USES).get(key))) as Use | undefined
      if (cut !== undefined && use) tx.objectStore(USES).put({ ...use, used: Date.now() }, key)
      return cut
    },
    async put(key, cut) {
      const bytes = weight(cut)
      if (bytes > budget) return
      const tx = (await opened()).transaction([CUTS, USES], 'readwrite')
      tx.objectStore(CUTS).put(cut, key)
      tx.objectStore(USES).put({ bytes, used: Date.now() } satisfies Use, key)
      void evict(tx, budget).catch(() => {})
    },
  }
}
