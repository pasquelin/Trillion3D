// The cuts kept from one opening to the next, in the origin's IndexedDB (`cutStoreIndexedDb.ts`),
// here an IndexedDB in memory (`memoryIndexedDb.fixture.ts`): a read never waits for a write, and
// a write keeps the weight of what is kept without reading every use.
import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { MIB } from '../../../../math/src/constants.ts'
import type { PageCutPayload } from '../../../../sdk-core/src/page/taskContracts.ts'
import { indexedDbCutStore } from './cutStoreIndexedDb.ts'
import { memoryIndexedDb, withIndexedDb } from './memoryIndexedDb.fixture.ts'

const NAME = 'trillion3d-runtime-cuts'

/** One buffer, never touched, that the cuts below are views on: each weighs its whole length. */
const shared = new ArrayBuffer(200 * MIB)

/** A cut of one page on `buffer`: it weighs the buffer's length. */
const cutOn = (buffer = shared) =>
  ({
    pages: [{ index: new Uint32Array(buffer, 0, 1), geometry: new Uint8Array(buffer, 0, 1) }],
    groups: [],
    culling: {},
  }) as unknown as PageCutPayload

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
      ['readonly cuts', 'readwrite uses', 'readonly cuts'],
      'a miss marks nothing',
    )
    assert.deepEqual(uses(db).get('a'), { bytes: 200 * MIB, used: 5 })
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
    const store = indexedDbCutStore()
    assert.equal(await store.get('a'), undefined)
    await store.put('b', cutOn())
    await db.settled()
    assert.equal(total(db), 200 * MIB)
    assert.deepEqual([...uses(db).keys()], ['b'])
  }))
