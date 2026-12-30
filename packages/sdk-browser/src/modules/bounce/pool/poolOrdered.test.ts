// The pool of a reference takes its slots and its budget in order (`POOL_ORDERED_SHADER`, #1573): the device runs a kernel's threads in
// any order, and the kernels a play runs give a cell another slot, and the budget to other probes, with that order. A reference drawn
// twice met two of them, and its light differed by a display step on some pixels.
import test from 'node:test'
import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'
import { cityPool } from './pool.fixture.ts'

/** Three images of a city read past the frame's budget, the threads run first to last or `reversed`: what each queued, and the slots. */
function images(reversed: boolean, ordered: boolean) {
  const eye = [100, 2, 100]
  const { pool, read } = cityPool(eye, reversed, ordered)
  const queued = [1, 2, 3].map((rank) => {
    read()
    return pool.image({ rank, eye, budget: 100 })
  })
  return { queued, slots: pool.slots }
}

/** Equal, said without the difference: that of two tables of thousands of words takes minutes to write. */
const same = (one: unknown, other: unknown) => assert.ok(isDeepStrictEqual(one, other), 'the same')

test("a reference's pool gives the same slots and traces the same probes whatever the order of the threads", () => {
  const forward = images(false, true)
  assert.ok(forward.queued.every((probes) => probes.length > 0))
  same(images(true, true), forward)
})

test("in order, the pool gives what a play's kernels give when their threads run first to last", () => {
  same(images(false, true), images(false, false))
})

test("a play's kernels follow the order of the threads: what a reference's kernels are for", () => {
  assert.ok(!isDeepStrictEqual(images(true, false).slots, images(false, false).slots))
})

test('a pool emptied gives its slots as one just made, whatever the images before held', () => {
  const eye = [100, 2, 100]
  const emptied = (before: number) => {
    const { pool, read } = cityPool(eye, false, true)
    for (let rank = 1; rank <= before; rank++) {
      read()
      pool.image({ rank, eye, budget: 100 })
    }
    read()
    const queued = pool.image({ rank: 4, eye, budget: 100, full: true })
    return { queued, table: [...pool.table] }
  }
  same(emptied(3), emptied(0))
})
