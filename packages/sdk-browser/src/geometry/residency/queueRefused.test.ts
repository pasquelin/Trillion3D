// Load at best: a streaming page whose bytes fail for good is given up — never started again —, and
// who reads the refusal (`QueueOptions.refusalMoved`) is told its pages, once a move, so a root among
// them holds its sibling roots back no longer in the cut (`../cut/readiness.ts`, `refuse`).
import test from 'node:test'
import assert from 'node:assert/strict'
import type { GpuPageCache } from '../pages/pool/pages.ts'
import type { PageRec } from '../selection/types.ts'
import { createGroupClosure } from '../cut/groupClosure.ts'
import { createWebgpuResidencyQueue } from './queue.ts'
import type { QueueOptions } from './queueState.ts'
import { rec, world } from './sets.fixture.ts'

/** A queue over one page, `a`, on a pool with room whose loads all fail for good: what it tells of
 *  the refusals, and the failures it says. */
function refusingQueue() {
  const w = world([rec('a', 0)])
  const placement = { baseOfRoot: new Int32Array(0), packedCount: 0 }
  const cache = {
    ...{ room: () => 3, rootRoom: () => 0, holds: () => false, rooted: () => false },
    ...{ get: () => undefined, takeDepartures() {}, residentPages: 0 },
    load: async () => {
      throw new Error('PAGE_STREAM_FAILED: refused for good')
    },
  } as unknown as GpuPageCache
  const told: string[][] = [],
    said: string[] = []
  const queue = createWebgpuResidencyQueue({
    ...{ tracking: w.tracking, sets: w.sets, packedPages: w.packed, settings: {} },
    ...{ closure: createGroupClosure([], placement, w.packed), roots: [], placement },
    ...{ rankOf: () => -1, streamingSlots: () => 3, getCache: () => cache, getFrame: () => 0 },
    ...{ isLost: () => false, updatePins() {}, parentsOf: () => [], hasBytes: () => true },
    ...{ read: () => undefined, invalid: () => false, coverRank: () => 0, markLost() {} },
    ...{ traceEnabled: false, traceDiagnostic() {} },
    diagnosticFailure: (phase: string) => void said.push(phase),
    refusalMoved: (pages: readonly PageRec[]) => void told.push(pages.map((page) => page.url)),
  } as unknown as QueueOptions)
  return { queue, page: w.packed[0], sets: w.sets, told, said }
}

test('a streaming page whose install fails for good is given up and told once; taken back, told again', async () => {
  const { queue, page, sets, told, said } = refusingQueue()
  // A later holder brings it into the cover: loaded at the next update, its load failing for good.
  sets.holdCover([page], true)
  queue.queueCuts({ cuts: [], first: null })
  await queue.pending
  assert.deepEqual([queue.refused(page), told, said], [true, [['a']], ['coverage-upload-failed']])
  queue.queueCuts({ cuts: [], first: null })
  await queue.pending
  assert.equal(said.length, 1, 'never started again')
  queue.refuse([page])
  assert.deepEqual(told, [['a']], 'given up already: told nothing more')
  queue.refuse([page], false)
  assert.deepEqual([queue.refused(page), told], [false, [['a'], ['a']]], 'taken back: told')
})

test('the pages the opening could not read are given up and told; given up twice, told once', () => {
  const { queue, page, told } = refusingQueue()
  queue.refuse([page])
  queue.refuse([page])
  assert.deepEqual([queue.refused(page), told], [true, [['a']]])
})
