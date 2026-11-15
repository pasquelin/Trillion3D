// The root cover's table of holders takes the bytes of the keys the catalogue held at most, never a
// room reserved for the id space: a growth keeps every holder, a compaction drops the keys past its
// count, and a reader that holds the owner reads the grown table at once.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createCoverKeys, fitCoverKeys } from './coverKeys.ts'
import { createKeyUnion } from '../cut/adoption/keyUnion.ts'
import { createDenseKeySet } from '../cut/adoption/denseKeys.ts'

test('a growth keeps every holder, its new keys held by none, in a buffer of no reserved room', () => {
  const keys = createCoverKeys(4)
  const made = keys.holders.buffer as ArrayBuffer & { resizable: boolean }
  assert.equal(made.resizable, false, 'as made: no room reserved past its bytes')
  assert.equal(made.byteLength, 4, 'as made: a byte a key')
  keys.holders.set([0, 2, 0, 1])
  for (const count of [5, 9, 40, 41]) {
    fitCoverKeys(keys, count)
    const { holders } = keys
    assert.equal(holders.length, count, `${count}: one byte a key`)
    assert.deepEqual([...holders.subarray(0, 4)], [0, 2, 0, 1], `${count}: the holders kept`)
    assert.ok(
      holders.subarray(4).every((held) => held === 0),
      `${count}: the keys it brought held by none`,
    )
    const buffer = holders.buffer as ArrayBuffer & { resizable: boolean }
    assert.equal(buffer.resizable, false, `${count}: no room reserved past the buffer's bytes`)
    assert.ok(buffer.byteLength <= 2 * count, `${count}: the room of the one growth rule`)
  }
})

test('a compaction drops the keys past its count: grown over again, they are held by none', () => {
  const keys = createCoverKeys(6)
  keys.holders.set([1, 0, 3, 0, 2, 1])
  fitCoverKeys(keys, 3)
  assert.deepEqual([...keys.holders], [1, 0, 3])
  fitCoverKeys(keys, 6)
  assert.deepEqual([...keys.holders], [1, 0, 3, 0, 0, 0], 'the keys given back come back free')
})

test('a reader holding the owner reads the table a growth replaced at once', () => {
  const keys = createCoverKeys(2)
  const union = createKeyUnion({ members: createDenseKeySet(), covered: keys })
  fitCoverKeys(keys, 64)
  keys.holders[40] = 1
  union.retain(40)
  assert.equal(union.members.count, 0, 'a covered key the growth brought stays out of the members')
  union.retain(41)
  assert.equal(union.members.count, 1, 'a key the cover holds not is listed')
})
