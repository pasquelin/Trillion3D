import { treeArrays } from '../../../../sdk-core/src/lighting/rayTracingTree.ts'
import { MIB } from '../../../../math/src/constants.ts'
import type { PageCutPayload } from '../../../../sdk-core/src/page/taskContracts.ts'
import type { CutStore } from './cutStore.ts'

/**
 * What the store keeps on disk at most, in bytes. A value declared, not derived: it stands for the
 * room an origin lends the cuts it keeps between openings. A smaller one only cuts again sooner
 * after edits, a larger one only takes more disk; no image changes with it.
 */
const CUT_STORE_BYTES = 512 * MIB

/** The database, its version — 2 indexes the uses by time and keeps their sum, a database of 1 is
 *  dropped on opening —, the cuts, their uses, the uses by time, and the sum of their weights. */
const NAME = 'trillion3d-runtime-cuts',
  VERSION = 2,
  CUTS = 'cuts',
  USES = 'uses',
  BY_USE = 'byUse',
  TOTAL = 'total'

/** What the store says of a kept cut: its weight and when it was last read or written. */
type Use = { bytes: number; used: number }

/** The bytes a kept cut weighs: the buffers its pages are views on, its tree (`treeArrays`: its deformation's among it) and its
 *  roots. */
function weight(cut: PageCutPayload) {
  const buffers = new Set<ArrayBufferLike>()
  for (const { index, geometry } of cut.pages) buffers.add(index.buffer).add(geometry.buffer)
  for (const array of treeArrays(cut.rayTracing)) buffers.add(array.buffer)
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

/** What an open waits on: a page of an older version holds the database and does not let it go. */
const blocked = () =>
  new DOMException('the cut store is held open by a page of an older version', 'InvalidStateError')

/**
 * The database, its stores made anew where it is older: what it kept is only a cache. Where a page
 * of an older version holds it open and does not let it go, the open is blocked: the promise
 * rejects then — the cuts go on without the store —, and the connection the open gives once that
 * page lets go is handed to `late`. An open connection closes as soon as a newer version asks
 * (`onversionchange`), so it never blocks it; `closed` hears it closed, by that or by the browser.
 */
function open(late: (db: IDBDatabase) => void, closed: () => void) {
  const request = indexedDB.open(NAME, VERSION)
  request.onupgradeneeded = () => {
    const db = request.result
    for (const name of Array.from(db.objectStoreNames)) db.deleteObjectStore(name)
    db.createObjectStore(CUTS)
    db.createObjectStore(USES).createIndex(BY_USE, 'used')
    db.createObjectStore(TOTAL)
  }
  let refused = false
  return new Promise<IDBDatabase>((resolve, reject) => {
    request.onblocked = () => {
      refused = true
      reject(blocked())
    }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => {
        db.close()
        closed()
      }
      db.onclose = closed
      if (refused) late(db)
      else resolve(db)
    }
  })
}

/** The least recently used cuts dropped, oldest first, until `total` bytes fit the budget — never
 *  `kept`, the one just written —: the index of uses walks only those it drops. The sum left. */
function evict(tx: IDBTransaction, total: number, kept: string) {
  if (total <= CUT_STORE_BYTES) return Promise.resolve(total)
  const walk = tx.objectStore(USES).index(BY_USE).openCursor()
  return new Promise<number>((resolve, reject) => {
    walk.onerror = () => reject(walk.error)
    walk.onsuccess = () => {
      const cursor = walk.result
      if (!cursor) return resolve(total)
      if (cursor.primaryKey !== kept) {
        tx.objectStore(CUTS).delete(cursor.primaryKey)
        cursor.delete()
        total -= (cursor.value as Use).bytes
      }
      if (total <= CUT_STORE_BYTES) resolve(total)
      else cursor.continue()
    }
  })
}

/** `key`'s use written in `tx`, the sum of the weights moved by what it replaces, and the least
 *  recently used evicted past the budget — the sum read and written once, no use scanned. */
async function account(tx: IDBTransaction, key: string, bytes: number) {
  const uses = tx.objectStore(USES),
    totals = tx.objectStore(TOTAL)
  const [old, total] = await Promise.all([
    done(uses.get(key) as IDBRequest<Use | undefined>),
    done(totals.get(TOTAL) as IDBRequest<number | undefined>),
  ])
  uses.put({ bytes, used: Date.now() } satisfies Use, key)
  totals.put(await evict(tx, (total ?? 0) - (old?.bytes ?? 0) + bytes, key), TOTAL)
}

/** `key` marked used now, in a transaction of its own over the uses alone: a read waits for no
 *  write, nor a write for it. */
async function touch(db: IDBDatabase, key: string) {
  const uses = db.transaction(USES, 'readwrite').objectStore(USES)
  const use = (await done(uses.get(key))) as Use | undefined
  if (use) uses.put({ ...use, used: Date.now() } satisfies Use, key)
}

/** The keys each connection's database held as it was first asked, and those written since, one
 *  list per connection (`indexedDbCutStore`): a list that failed is asked again by the next ask. */
function keyLists() {
  const listed = new WeakMap<IDBDatabase, Promise<Set<IDBValidKey>>>()
  return (database: IDBDatabase) => {
    let keys = listed.get(database)
    if (!keys) {
      const all = database.transaction(CUTS, 'readonly').objectStore(CUTS).getAllKeys()
      keys = done(all).then(
        (held) => new Set(held),
        (error: unknown) => {
          listed.delete(database)
          throw error
        },
      )
      listed.set(database, keys)
    }
    return keys
  }
}

/**
 * The cuts kept in the origin's IndexedDB from one opening to the next, opened by the first ask,
 * whose keys it lists then, once per connection (`keyLists`): a key that list lacks reads nothing. A
 * read-only transaction over the cuts waits for every write begun before it, and on a first visit
 * every cut is a miss: the page workers, cutting at once, each waited for the others' writes, which
 * made their cuts one at a time. A key kept since the list, by another worker or page, is cut again
 * here, as a cut met by two workers at once already was. A read, in a read-only transaction, then
 * marks the cut used; a write keeps the sum of the weights
 * and evicts the least recently used past `CUT_STORE_BYTES` in the same transaction, oldest first by
 * the index of uses; a cut heavier than the whole budget is not kept. `put` hands IndexedDB the cut,
 * which copies it then and there, and returns without waiting for the disk. A database the platform
 * refuses (an opaque origin, a full disk) or that a page of an older version holds (`open`)
 * rejects, and the cutter then keeps nothing: a blocked open is asked once, its refusal answering
 * every ask until it opens. A connection closed — by a newer version, or by the browser — is
 * dropped, and the next ask opens the database again.
 */
export function indexedDbCutStore(): CutStore {
  let db: Promise<IDBDatabase> | undefined
  const keysOf = keyLists()
  const opened = () => {
    if (db) return db
    // What this open stands for while it is the store's: its promise, then the connection it
    // gave late.
    let mine: Promise<IDBDatabase> = open(
      (late) => {
        if (db === mine) db = mine = Promise.resolve(late)
        else late.close()
      },
      () => {
        if (db === mine) db = undefined
      },
    )
    // The refusal is the cutter's to hear, ask by ask: an open nobody awaits is no unhandled one.
    mine.catch(() => {})
    return (db = mine)
  }
  /** What `make` asks of the connection, with it: a connection that can no longer answer — closed
   *  with no word heard — is dropped, the next ask opening the database again. */
  const within = async <T>(make: (database: IDBDatabase) => T) => {
    const held = opened()
    const database = await held
    try {
      return { database, made: make(database) }
    } catch (error) {
      if (db === held) db = undefined
      throw error
    }
  }
  /** The connection and a transaction of it over `stores` (`within`). */
  const transaction = async (stores: string | string[], mode: IDBTransactionMode) => {
    const { database, made } = await within((database) => database.transaction(stores, mode))
    return { database, tx: made }
  }
  return {
    async get(key) {
      const { made: keys } = await within(keysOf)
      if (!(await keys).has(key)) return undefined
      const { database, tx } = await transaction(CUTS, 'readonly')
      const cut: unknown = await done(tx.objectStore(CUTS).get(key))
      if (cut !== undefined) void touch(database, key).catch(() => {})
      return cut
    },
    async put(key, kept) {
      const bytes = weight(kept.cut)
      if (bytes > CUT_STORE_BYTES) return
      const { made: keys } = await within(keysOf)
      const { tx } = await transaction([CUTS, USES, TOTAL], 'readwrite')
      tx.objectStore(CUTS).put(kept, key)
      void keys.then((held) => held.add(key)).catch(() => {})
      void account(tx, key, bytes).catch(() => {})
    },
  }
}
