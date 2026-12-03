// A cooked object's read: one for every caller until it lands, its failure reported once; one
// another request would meet again — a 4xx, an address cut off — refuses its shape while it is held.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import type { SharedShape } from '../sharedShapes.ts'
import { readShared } from './cookedReads.ts'

/** A tile's shape at `url`, held, never read yet. */
const shapeAt = (url: string): SharedShape => ({
  kind: 'tile',
  url,
  bytes: 0,
  handle: -1,
  users: 0,
  holders: 1,
  read: null,
  abort: null,
  landed: null,
  refused: false,
  listed: false,
})

test('a tile whose address is cut off is refused, reported once, never asked again while held', async (t) => {
  let asked = 0
  t.mock.method(globalThis, 'fetch', async () => {
    asked++
    throw new TypeError('Failed to fetch')
  })
  const failures: EngineError[] = []
  // An address no network serves: refused at once, by name.
  const shape = shapeAt('chrome-extension://kit/tile.bin')
  await assert.rejects(readShared(shape, (error) => failures.push(error)))
  await assert.rejects(readShared(shape, (error) => failures.push(error)))
  assert.equal(shape.refused, true)
  assert.deepEqual([asked, failures.length, failures[0].details.cutOff], [1, 1, true])
})
