import test from 'node:test'
import assert from 'node:assert/strict'
import type { GpuCut } from '../../gpu/core/selection.ts'
import type { GpuPageCache } from '../pages/pool/pages.ts'
import { createGroupClosure } from '../cut/groupClosure.ts'
import { createWebgpuResidencyQueue } from './queue.ts'
import { freshCuts, type QueueOptions } from './queueState.ts'
import { rec, world } from './sets.fixture.ts'
import { renumberHeld, renumberingOf } from '../../placement/ranks/rankMap.ts'

/** A readback asking for packed pages `pages`, a new object as each landing is. */
const readback = (pages: number[]) =>
  ({
    result: {
      requests: {
        ...{ pages, counts: pages.map(() => 1), priorities: pages.map(() => 1) },
        count: pages.length,
      },
    },
  }) as unknown as GpuCut

/** A queue over three pages, its pool taken on and the three resident, used in that order; the
 *  compactions of `owner`'s ranks followed. */
function residentThree(owner?: object) {
  const w = world(['a', 'b', 'c'].map((url) => rec(url, 0)))
  const { streamed } = w.sets,
    unit = (at: number) => w.tracking.units.of(w.tracking.keyOf(w.packed[at]))
  const placement = { baseOfRoot: new Int32Array(0), packedCount: 0 }
  const cache = {
    ...{ room: () => 0, rootRoom: () => 0, holds: () => true, rooted: () => false },
    ...{ get: () => undefined, takeDepartures() {}, residentPages: 3 },
  } as unknown as GpuPageCache
  const queue = createWebgpuResidencyQueue({
    ...{ tracking: w.tracking, sets: w.sets, packedPages: w.packed, settings: {}, owner },
    ...{ closure: createGroupClosure([], placement, w.packed), roots: [], placement },
    ...{ rankOf: () => -1, streamingSlots: () => 3, getCache: () => cache, getFrame: () => 0 },
    ...{ isLost: () => false, updatePins() {}, parentsOf: () => [], hasBytes: () => true },
    ...{ read: () => undefined, invalid: () => false, coverRank: () => 0, markLost() {} },
    ...{ traceEnabled: false, traceDiagnostic() {}, diagnosticFailure() {} },
  } as unknown as QueueOptions)
  queue.queueCuts({ cuts: [], first: null })
  for (let at = 0; at < 3; at++) {
    streamed.start(unit(at), w.packed[at])
    streamed.landed(unit(at))
  }
  const order = () => {
    const units: number[] = []
    for (let at = streamed.first; at >= 0; at = streamed.next(at)) units.push(at)
    return units
  }
  return { queue, unit, order }
}

test('a streaming page the update stops requesting moves to the end of the use order; one still requested stays where it stands', () => {
  const { queue, unit, order } = residentThree()
  queue.queueCuts({ cuts: [readback([0, 2])], first: null })
  assert.deepEqual(order(), [unit(0), unit(1), unit(2)], 'requested: left where they stand')
  queue.queueCuts({ cuts: [readback([2])], first: null })
  assert.deepEqual(order(), [unit(1), unit(2), unit(0)], 'the one let go: last used now')
})

test('the readbacks read before a compaction of the ranks are let go: the requests stand till a view adopts its next', () => {
  const owner = {}
  const { queue, unit, order } = residentThree(owner)
  queue.queueCuts({ cuts: [readback([0, 2])], first: null })
  // A compaction that lets no page go; the views let their readbacks go with it.
  const none = renumberingOf(0, () => true)
  renumberHeld(owner, { roots: none, packed: renumberingOf(3, () => true), items: none })
  queue.queueCuts({ cuts: [], first: null })
  assert.deepEqual(order(), [unit(0), unit(1), unit(2)], 'still requested where they stand')
})

test('the readbacks an update reads, the capture’s first, are lists the queue holds, written at each landing', () => {
  const s = { readFirst: null as GpuCut | null, readCuts: [] as GpuCut[], readAll: [] as GpuCut[] }
  const [capture, a, b] = [0, 1, 2].map((id) => ({ id }) as unknown as GpuCut)
  const read = freshCuts(s, { cuts: [a], first: capture })
  assert.deepEqual(read, [capture, a])
  assert.equal(freshCuts(s, { cuts: [a], first: capture }), undefined, 'the same: none read again')
  assert.equal(freshCuts(s, { cuts: [b, a], first: capture }), read, 'a landing: the same list')
  assert.deepEqual(read, [capture, b, a])
  const views = freshCuts(s, { cuts: [b], first: null })
  assert.deepEqual(views, [b])
  assert.equal(freshCuts(s, { cuts: [a], first: null }), views, 'no capture: the same list too')
  assert.deepEqual(views, [a])
})
