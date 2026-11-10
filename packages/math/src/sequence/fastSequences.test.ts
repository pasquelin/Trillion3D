// The marked list, the heap and the span allocator, read each frame by the residency, the surface
// cache and the distance fields, keep V8's fast properties: their counts are data fields kept up to
// date, never accessors, which made each a dictionary, every call on it a lookup by name.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createMarkedList } from './markedList.ts'
import { createHeap } from './heap.ts'
import { createSpanAllocator } from './spanAllocator.ts'
import { dictionaries } from '../../../../tests/kit/assert/fastProperties.ts'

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
