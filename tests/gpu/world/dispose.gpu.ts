// Worlds opened and disposed in a row on one device the page keeps (`disposePage.ts`), generated and
// bench scenes in one loop: after each dispose the device holds no buffer or texture the world made
// (the count of live ones is zero), the engine's allocation ledger is back to what the first dispose
// left, and the second time a kind of world is opened the device holds exactly what it held after
// the first. A dispose that kept a texture shows here, and so does a world something of the engine
// still reaches once the collector ran — its runtime, or a resource it destroyed. The heap the
// collector leaves after the second cycle stays there over the six after, within its own noise; the
// process's resident bytes and the GPU's memory in use are printed beside it, cycle by cycle.
//
//   node bench/dawn/proofs.ts tests/gpu/world/dispose.gpu.ts
//   TRILLION3D_DISPOSE_SNAPSHOTS=<folder> node bench/dawn/proofs.ts tests/gpu/world/dispose.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
  runPageProof,
  assertSoundProof,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'
import { CYCLES, SETTLED_CYCLE, type Disposals } from './disposePage.ts'
import { heapBound } from '../../kit/device/objectHeap.ts'

/** The heap's objects the cycles after `SETTLED_CYCLE` may leave over it, compiled code left out
 *  (`heapBytes`: the JIT tiering a function up grows the heap with no object kept): four times the
 *  spread of the objects read back to back, collected, at its end (`heapBound`) — a move of that
 *  size is the collector's, not the code's —, and no less than 128 KB for reads that did not move:
 *  under the 170 KB a disposed world something kept holds, so one world kept over the cycles after
 *  is caught. */
const HEAP_FLOOR = 128 << 10

test('worlds disposed in a row leave the device as the first left it', async () => {
  const result = (await runPageProof(
    resolve(import.meta.dirname, 'disposePage.ts'),
    'dispose',
  )) as PageProofResult & Disposals
  assertSoundProof(result)
  const { rounds, kinds } = result
  assert.equal(rounds.length, CYCLES * kinds.length, 'every kind of world, at every cycle')
  /** The rounds that end a cycle of every kind. */
  const ends = rounds.filter((_, i) => (i + 1) % kinds.length === 0)
  const settled = ends[SETTLED_CYCLE - 1]!,
    bound = heapBound(result.noise, HEAP_FLOOR)
  console.log(
    JSON.stringify({
      bytes: rounds.map((round) => round.bytes),
      ...{ noise: result.noise, bound, objects: ends.map((round) => round.objects) },
      grown: ends.map((round) => round.objects - settled.objects),
      heap: ends.map((round) => round.heap),
      grownHeap: ends.map((round) => round.heap - settled.heap),
      rss: ends.map((round) => round.rss),
      gpu: ends.map((round) => round.gpu),
    }),
  )
  for (const round of rounds) {
    assert.deepEqual(round.labels, {}, `${round.kind}: still live`)
    assert.equal(round.runtimes, 0, `${round.kind}: its runtime still reached`)
    assert.deepEqual(round.reached, {}, `${round.kind}: destroyed, still reached`)
  }
  for (let i = kinds.length; i < rounds.length; i++)
    assert.equal(rounds[i].bytes, rounds[i - kinds.length].bytes, `world ${i}: ledger bytes`)
  // The heap after the collector, from the second cycle on: the first compiles the code the worlds
  // run; the proof keeps no log that grows (`disposePage.ts`), so what grows after is held by the
  // engine, cycle after cycle.
  const grown = ends.at(-1)!.objects - settled.objects
  assert.ok(
    grown <= bound,
    `the heap's objects grew ${grown} bytes after the second cycle, past ${bound}: ${ends.map((round) => round.objects)}`,
  )
})
