// The cuts kept from one opening to the next, in the origin's IndexedDB (`cutStoreIndexedDb.ts`),
// here an IndexedDB in memory (`memoryIndexedDb.fixture.ts`): a read never waits for a write, and
// a write keeps the weight of what is kept without reading every use; a page of an older version
// that holds the database never holds the cuts, nor does this one hold a newer version's, and a
// connection closed is opened again.
import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { MIB } from '../../../../math/src/constants.ts'
import type { PageCutPayload } from '../../../../sdk-core/src/page/taskContracts.ts'
import type { KeptCut } from './cutStore.ts'
import { indexedDbCutStore } from './cutStoreIndexedDb.ts'
import { memoryIndexedDb, withIndexedDb } from './memoryIndexedDb.fixture.ts'

const NAME = 'trillion3d-runtime-cuts'

/** One buffer, never touched, that the cuts below are views on: each weighs its whole length. */
const shared = new ArrayBuffer(200 * MIB)

/** A kept cut of one page on `buffer`: it weighs the buffer's length. */
const cutOn = (buffer = shared): KeptCut => ({
  cut: {
    pages: [{ index: new Uint32Array(buffer, 0, 1), geometry: new Uint8Array(buffer, 0, 1) }],
    groups: [],
    culling: {},
  } as unknown as PageCutPayload,
  digest: 0,
})

/** A store on an IndexedDB of its own, the clock at 0 and moved by `clock.tick`. */
function opened(body: (db: ReturnType<typeof memoryIndexedDb>) => Promise<void>) {
  const db = memoryIndexedDb()
  mock.timers.enable({ apis: ['Date'], now: 0 })
  return withIndexedDb(db.indexedDB, () => body(db)).finally(() => mock.timers.reset())
}

const uses = (db: ReturnType<typeof memoryIndexedDb>) => db.records(NAME, 'uses')!
const total = (db: ReturnType<typeof memoryIndexedDb>) => db.records(NAME, 'total')!.get('total')

test('a cut is read in a read-only transaction, then marked used in one of its own over the uses', () =>
  opened(async (db) => {
    const store = indexedDbCutStore()
    const cut = cutOn()
    await store.put('a', cut)
    await db.settled()
    mock.timers.tick(5)
    const asked = db.log.length
    assert.equal(await store.get('a'), cut)
    assert.equal(await store.get('none'), undefined)
    await db.settled()
    assert.deepEqual(
      db.log.slice(asked).map(({ mode, stores }) => `${mode} ${stores}`),
      ['readonly cuts', 'readwrite uses'],
      'a miss reads and marks nothing',
    )
    assert.deepEqual(uses(db).get('a'), { bytes: 200 * MIB, used: 5 })
  }))

test('the keys are listed once per connection: a key never kept reads nothing, so waits for no write', () =>
  opened(async (db) => {
    const writer = indexedDbCutStore()
    await writer.put('a', cutOn())
    await db.settled()
    const reader = indexedDbCutStore()
    const asked = db.log.length
    assert.equal(await reader.get('b'), undefined)
    assert.equal(await reader.get('c'), undefined)
    await writer.put('b', cutOn())
    await db.settled()
    assert.equal(await reader.get('b'), undefined, 'a key kept since the list is cut again')
    assert.ok(await reader.get('a'), 'a key the list holds is read')
    await db.settled()
    assert.deepEqual(
      db.log.slice(asked).map(({ mode, stores }) => `${mode} ${stores}`),
      ['readonly cuts', 'readwrite cuts,uses,total', 'readonly cuts', 'readwrite uses'],
      'one list, then the reads of the keys it holds alone',
    )
  }))

test('past the budget the least recently used go first, walked by the index of uses: no use is scanned', () =>
  opened(async (db) => {
    const store = indexedDbCutStore()
    for (const key of ['a', 'b']) {
      mock.timers.tick(1)
      await store.put(key, cutOn())
    }
    mock.timers.tick(1)
    const small = cutOn(new ArrayBuffer(16))
    for (let k = 0; k < 30; k++) await store.put(`small${k}`, small)
    await db.settled()
    mock.timers.tick(1)
    await store.get('a')
    await db.settled()
    mock.timers.tick(1)
    const asked = db.log.length
    await store.put('c', cutOn())
    await db.settled()
    const kept = db.records(NAME, 'cuts')!
    assert.deepEqual(
      ['a', 'b', 'c', 'small0'].map((key) => kept.has(key)),
      [true, false, true, true],
      '`a`, older than `b` but read since, stays',
    )
    assert.equal(total(db), 400 * MIB + 30 * 16, 'the sum kept, what was evicted taken off')
    assert.equal(uses(db).size, kept.size)
    const [write] = db.log.slice(asked)
    assert.equal(write.mode, 'readwrite')
    assert.equal(write.read, 3, "its use, the sum and `b`'s use: none of the 31 others")
  }))

test('a write never evicts its own cut, even one older by its key than those it ties in time', () =>
  opened(async (db) => {
    const store = indexedDbCutStore()
    for (const key of ['b', 'c', 'a']) await store.put(key, cutOn())
    await db.settled()
    assert.deepEqual([...db.records(NAME, 'cuts')!.keys()].sort(), ['a', 'c'])
    assert.equal(total(db), 400 * MIB)
  }))

test('a cut written again under its key weighs once, and one heavier than the budget is not kept', () =>
  opened(async (db) => {
    const store = indexedDbCutStore()
    await store.put('a', cutOn())
    await store.put('a', cutOn())
    await db.settled()
    assert.equal(total(db), 200 * MIB)
    const asked = db.log.length
    await store.put('huge', cutOn(new ArrayBuffer(513 * MIB)))
    await db.settled()
    assert.equal(db.log.length, asked, 'no transaction')
    assert.equal(db.records(NAME, 'cuts')!.has('huge'), false)
  }))

test('a database of the first version is dropped on opening, its cuts with it', () =>
  opened(async (db) => {
    const first = db.indexedDB.open(NAME, 1)
    first.onupgradeneeded = () => {
      first.result.createObjectStore('cuts')
      first.result.createObjectStore('uses')
    }
    await new Promise((resolve) => (first.onsuccess = resolve))
    const tx = first.result.transaction(['cuts', 'uses'], 'readwrite')
    tx.objectStore('cuts').put(cutOn(), 'a')
    tx.objectStore('uses').put({ bytes: 200 * MIB, used: 0 }, 'a')
    await db.settled()
    // The page that wrote it is closed.
    first.result.close()
    const store = indexedDbCutStore()
    assert.equal(await store.get('a'), undefined)
    await store.put('b', cutOn())
    await db.settled()
    assert.equal(total(db), 200 * MIB)
    assert.deepEqual([...uses(db).keys()], ['b'])
  }))

/** `promise`, or a refusal naming it still waiting after 100 ms: a wait for ever fails at once. */
const soon = <T>(promise: Promise<T>) =>
  Promise.race([
    promise,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('still waiting')), 100)),
  ])

/** A connection to the cuts at `version`, as a page of that version opens it: it lets go of the
 *  database for a newer version only where it hears it (`yields`). */
async function pageAt(db: ReturnType<typeof memoryIndexedDb>, version: number, yields: boolean) {
  const request = db.indexedDB.open(NAME, version)
  request.onupgradeneeded = () =>
    request.result.objectStoreNames.contains('cuts') || request.result.createObjectStore('cuts')
  await new Promise((resolve) => (request.onsuccess = resolve))
  if (yields) request.result.onversionchange = () => request.result.close()
  return request.result
}

test('a page of an older version that holds the database open leaves the cuts without the store, until it lets go', () =>
  opened(async (db) => {
    const old = await pageAt(db, 1, false)
    const store = indexedDbCutStore()
    // Was: the open waited for the old page for ever, and every cut with it.
    await assert.rejects(soon(store.get('a')), { name: 'InvalidStateError' })
    await assert.rejects(soon(store.put('a', cutOn())), { name: 'InvalidStateError' })
    assert.equal(db.opens(), 2, 'one open asked, its refusal answering each ask')
    old.close()
    await db.settled()
    await store.put('a', cutOn())
    assert.ok(await store.get('a'), 'the open, once through, serves the next asks')
    assert.equal(db.opens(), 2)
    db.closeConnections(NAME, true)
    assert.ok(await store.get('a'), 'that connection closed, another opened')
    assert.equal(db.opens(), 3)
  }))

test('a newer version is never blocked: the store lets go of the database as soon as it is asked', () =>
  opened(async (db) => {
    const store = indexedDbCutStore()
    await store.put('a', cutOn())
    await db.settled()
    // Was: no word of a version change was heard, and the newer page waited for ever.
    await soon(pageAt(db, 3, true))
    await assert.rejects(store.get('a'), { name: 'VersionError' }, 'this page keeps nothing since')
  }))

test('a connection the browser closes is dropped, and the next ask opens the database again', () =>
  opened(async (db) => {
    const store = indexedDbCutStore()
    await store.put('a', cutOn())
    await db.settled()
    db.closeConnections(NAME, true)
    // Was: the closed connection stayed held, every ask refused by it.
    assert.ok(await store.get('a'), 'read through a new connection')
    assert.equal(db.opens(), 2)
    // Closed with no word: the ask that finds it so is refused, the next opens again.
    db.closeConnections(NAME, false)
    await assert.rejects(store.get('a'), { name: 'InvalidStateError' })
    assert.ok(await store.get('a'))
    assert.equal(db.opens(), 3)
  }))
