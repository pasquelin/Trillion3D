// The stable sort a feedback's requests are served in (`requests.ts`, `sortStable`) makes nothing:
// measured as the optimiser compiles it, escape analysis off, on a process of its own
// (`scaleControlAlloc.fixture.ts`, imported first).
import { grown, SAMPLES } from '../../frame/scale/scaleControlAlloc.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mulberry32 } from '../../../../math/src/sequence/random.ts'
import { sortStable } from '../../../../math/src/sequence/stableSort.ts'

type Item = { key: number; at: number }
const byKeyDown = (a: Item, b: Item) => b.key - a.key

test('ten thousand sorts of three hundred items create no object', () => {
  const random = mulberry32(3)
  const items = Array.from({ length: 300 }, (_, at) => ({ key: Math.floor(random() * 50), at }))
  const list = items.slice(),
    scratch: Item[] = []
  const sort = () => {
    for (let i = 0; i < items.length; i++) list[i] = items[i]
    sortStable(list, list.length, byKeyDown, scratch)
  }
  sort()
  const bytes = grown(sort, [sortStable])
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} sorts`)
})
