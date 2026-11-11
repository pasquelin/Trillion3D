// The marked list, the heap and the span allocator, read each frame by the residency, the surface
// cache and the distance fields, keep V8's fast properties: their counts are data fields kept up to
// date, never accessors, which made each a dictionary, every call on it a lookup by name. The heap's form over a
// typed list sorts its indices in place.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createMarkedList } from './markedList.ts'
import { createHeap, sortIndicesByKey } from './heap.ts'
import { lcgRandom } from './random.ts'
import { createSpanAllocator } from './spanAllocator.ts'
import { dictionaries } from '../fastProperties.fixture.ts'

test('the lists keep fast properties, each one made', () => {
  for (let made = 0; made < 2; made++) {
    const heap = createHeap<number>((a, b) => a < b)
    assert.deepEqual(
      dictionaries({
        marked: createMarkedList(),
        heap,
        spans: createSpanAllocator(),
        growOnly: createSpanAllocator(true),
      }),
      [],
      `made ${made}`,
    )
  }
})

test("a marked list's list, count and bytes follow its adds, its consumes and its clears", () => {
  const marked = createMarkedList()
  assert.deepEqual([marked.count, marked.byteLength], [0, 32])
  for (const index of [3, 40, 3, 7, 9, 11, 13, 15, 17, 19]) marked.add(index)
  assert.equal(marked.count, 9, 'a mark already set is not listed again')
  assert.deepEqual([...marked.list.subarray(0, 9)], [3, 40, 7, 9, 11, 13, 15, 17, 19])
  assert.equal(marked.byteLength, 41 + marked.list.byteLength, 'the marks and the grown list')
  marked.consume(2)
  assert.deepEqual([marked.count, marked.list[0]], [7, 7])
  assert.equal(marked.add(3), true, 'a consumed index is listed again')
  marked.clear()
  assert.equal(marked.count, 0)
  assert.equal(marked.add(40), true)
})

test("a heap's size follows its pushes, takes and clears", () => {
  const heap = createHeap<number>((a, b) => a < b)
  for (const n of [5, 1, 4]) heap.push(n)
  assert.equal(heap.size, 3)
  assert.equal(heap.take(), 1)
  assert.equal(heap.take(7), undefined, 'past the heap: nothing taken')
  assert.equal(heap.size, 2)
  heap.clear()
  assert.equal(heap.size, 0)
})

test("a span allocator's extent follows its allocations and consolidations", () => {
  const spans = createSpanAllocator(),
    growOnly = createSpanAllocator(true)
  for (const allocator of [spans, growOnly]) {
    const first = allocator.allocate(4)
    allocator.allocate(2)
    assert.equal(allocator.extent, 6)
    allocator.release(first, 4)
    allocator.release(4, 2)
    allocator.consolidate()
  }
  assert.equal(spans.extent, 0, 'the room past the last in use given back')
  assert.equal(growOnly.extent, 6, 'the largest it has been')
})

test('indices are sorted in place by their keys, whatever their order and count, past the count untouched', () => {
  const random = lcgRandom(4)
  for (const count of [0, 1, 2, 3, 17, 100]) {
    const keys = Float64Array.from({ length: count }, () => Math.floor(random() * 1e9))
    const list = Int32Array.from({ length: count + 3 }, (_, at) =>
      at < count ? count - 1 - at : 99,
    )
    const expected = Array.from(list.subarray(0, count)).sort((a, b) => keys[a] - keys[b])
    sortIndicesByKey(list, count, keys)
    assert.deepEqual(Array.from(list.subarray(0, count)), expected)
    assert.deepEqual(Array.from(list.subarray(count)), [99, 99, 99], 'past the count untouched')
  }
})
