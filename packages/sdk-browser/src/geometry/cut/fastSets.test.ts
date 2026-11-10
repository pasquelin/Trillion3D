// The cut's sparse maps and dense sets, and the residency's changed runs, made by the hundred and
// read each frame, keep V8's fast properties: their sizes, counts and bytes are data fields kept by
// their writes, never accessors, which made each a dictionary, every call on it a lookup by name.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createSparseInts } from './sparseInts.ts'
import { createDenseKeySet } from './adoption/denseKeys.ts'
import { createChangedRuns } from '../residency/ranges.ts'
import { dictionaries } from '../../../../../tests/kit/assert/fastProperties.ts'

test('the maps, sets and runs keep fast properties, each made twice and written', () => {
  for (let made = 0; made < 2; made++) {
    const sparse = createSparseInts(),
      dense = createDenseKeySet([]),
      runs = createChangedRuns(4)
    for (let key = 0; key < 40; key += 3) {
      sparse.set(key, key + 1)
      dense.add(key)
      runs.mark(key)
    }
    runs.runs()
    assert.deepEqual(dictionaries({ sparse, dense, runs }), [], `made ${made}`)
  }
})

test("a sparse map's size, tables and bytes follow its writes, its growth and its release", () => {
  const map = createSparseInts()
  assert.deepEqual([map.size, map.byteLength], [0, 0])
  for (let key = 0; key < 100; key++) map.set(key, 1)
  assert.equal(map.size, 100)
  assert.equal(map.byteLength, map.keys.byteLength + map.values.byteLength)
  assert.ok(map.byteLength >= 2 * 4 * 200, 'grown past half full')
  for (let key = 0; key < 100; key++) map.set(key, 0)
  assert.deepEqual([map.size, map.byteLength], [0, 0], 'emptied by its writes, its tables released')
})

test("a dense set's list, count and bytes follow its adds, removes and clears", () => {
  const set = createDenseKeySet()
  const empty = set.byteLength
  for (let key = 0; key < 20; key++) set.add(key * 7)
  assert.equal(set.count, 20)
  const grown = set.byteLength
  assert.ok(grown > empty, 'its rank map and list grown')
  assert.equal(set.list[19], 133)
  set.remove(0)
  assert.deepEqual([set.count, set.list[0]], [19, 133], 'the last member takes the hole')
  set.clear()
  assert.equal(set.count, 0)
  assert.ok(set.byteLength <= grown, 'its rank map kept small or released')
})

test("the changed runs' count and bytes follow their marks, takes and clears", () => {
  const runs = createChangedRuns()
  for (const index of [9, 2, 3, 2, 30]) runs.mark(index)
  assert.equal(runs.count, 4)
  const bytes = runs.byteLength
  assert.ok(bytes > 0)
  assert.deepEqual([...runs.take()], [2, 3, 9, 30])
  assert.equal(runs.count, 0, 'a take clears every mark')
  assert.ok(runs.byteLength > bytes, 'the taken list counted')
  runs.mark(1)
  runs.clear()
  assert.equal(runs.count, 0)
})
