import test from 'node:test'
import assert from 'node:assert/strict'
import type { GpuCut } from '../../gpu/core/selection.ts'
import type { GpuPageCache } from '../pages/pool/pages.ts'
import { createGroupClosure } from '../cut/groupClosure.ts'
import { createWebgpuResidencyQueue } from './queue.ts'
import type { QueueOptions } from './queueState.ts'
import { rec, world } from './sets.fixture.ts'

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

test('a streaming page the update stops requesting moves to the end of the use order; one still requested stays where it stands', () => {
  const w = world(['a', 'b', 'c'].map((url) => rec(url, 0)))
  const { streamed } = w.sets,
    unit = (at: number) => w.tracking.units.of(w.tracking.keyOf(w.packed[at]))
  const placement = { baseOfRoot: new Int32Array(0), packedCount: 0 }
  const cache = {
    ...{ room: () => 0, rootRoom: () => 0, holds: () => true, rooted: () => false },
    ...{ get: () => undefined, takeDepartures() {}, residentPages: 3 },
  } as unknown as GpuPageCache
  const queue = createWebgpuResidencyQueue({
    ...{ tracking: w.tracking, sets: w.sets, packedPages: w.packed, settings: {} },
    ...{ closure: createGroupClosure([], placement, w.packed), roots: [], placement },
    ...{ rankOf: () => -1, streamingSlots: () => 3, getCache: () => cache, getFrame: () => 0 },
    ...{ isLost: () => false, updatePins() {}, parentsOf: () => [], hasBytes: () => true },
    ...{ read: () => undefined, invalid: () => false, coverRank: () => 0, markLost() {} },
    ...{ traceEnabled: false, traceDiagnostic() {}, diagnosticFailure() {} },
  } as unknown as QueueOptions)
  // The pool taken on, then the three resident, used in that order.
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
  queue.queueCuts({ cuts: [readback([0, 2])], first: null })
  assert.deepEqual(order(), [unit(0), unit(1), unit(2)], 'requested: left where they stand')
  queue.queueCuts({ cuts: [readback([2])], first: null })
  assert.deepEqual(order(), [unit(1), unit(2), unit(0)], 'the one let go: last used now')
})
