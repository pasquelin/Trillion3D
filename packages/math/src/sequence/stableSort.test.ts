// The stable sort orders as the built-in (its allocation count is proved beside the engine's
// caller, `requestsSortAlloc.test.ts` in sdk-browser).
import test from 'node:test'
import assert from 'node:assert/strict'
import { mulberry32 } from './random.ts'
import { sortStable } from './stableSort.ts'

type Item = { key: number; at: number }
const byKey = (a: Item, b: Item) => a.key - b.key
const byKeyDown = (a: Item, b: Item) => b.key - a.key

test('a list sorts as the built-in sorts it, ties in their order, in lists of every length', () => {
  const random = mulberry32(1570),
    scratch: Item[] = []
  for (const count of [0, 1, 2, 3, 15, 16, 17, 31, 33, 100, 257, 1000, 4100]) {
    for (const keys of [3, 1000, 1e9]) {
      const items = Array.from({ length: count + 5 }, (_, at) => ({
        key: Math.floor(random() * keys),
        at,
      }))
      for (const compare of [byKey, byKeyDown]) {
        const list = items.slice(),
          reference = items.slice(0, count).sort(compare)
        sortStable(list, count, compare, scratch)
        assert.deepEqual(list.slice(0, count), reference, `${count} items, ${keys} keys`)
        assert.deepEqual(list.slice(count), items.slice(count), 'the tail past the count untouched')
      }
    }
  }
})
