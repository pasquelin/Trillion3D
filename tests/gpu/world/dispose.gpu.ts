// Worlds opened and disposed in a row on one device the page keeps (`disposePage.ts`), generated and
// bench scenes in one loop: after each dispose the device holds no buffer or texture the world made
// (the count of live ones is zero), the engine's allocation ledger is back to what the first dispose
// left, and the second time a kind of world is opened the device holds exactly what it held after
// the first. A dispose that kept a texture shows here, and so does a world something of the engine
// still reaches once the collector ran — its runtime, or a resource it destroyed. The heap the
// collector leaves — its objects and the bytes behind its array buffers — grows by no cycle from the
// second on past its own noise, the JIT held still (`holdJitStill`); the process's resident bytes
// and the GPU's memory in use are printed beside it, cycle by cycle.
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
import { grownByCycle, heapBound, holdJitStill } from '../../kit/device/objectHeap.ts'

// The JIT held still before the page loads: what the cycles read is what the program keeps.
holdJitStill()

/** What the program keeps the cycles from `SETTLED_CYCLE` on may grow by the cycle, compiled code
 *  left out (`heapBytes`: the JIT tiering a function up grows the heap with no object kept): four
 *  times the spread of what it keeps read back to back, collected, at its end (`heapBound`) — a move of that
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
      ...{ noise: result.noise, bound, kept: ends.map((round) => round.kept) },
      grown: ends.map((round) => round.kept - settled.kept),
      buffers: ends.map((round) => round.buffers),
      heap: ends.map((round) => round.heap),
      grownHeap: ends.map((round) => round.heap - settled.heap),
      rss: ends.map((round) => round.rss),
      gpu: result.gpu,
    }),
  )
  for (const round of rounds) {
    assert.deepEqual(round.labels, {}, `${round.kind}: still live`)
    assert.equal(round.runtimes, 0, `${round.kind}: its runtime still reached`)
    assert.deepEqual(round.reached, {}, `${round.kind}: destroyed, still reached`)
  }
  for (let i = kinds.length; i < rounds.length; i++)
    assert.equal(rounds[i].bytes, rounds[i - kinds.length].bytes, `world ${i}: ledger bytes`)
  // What the program keeps after the collector, from the second cycle on: the first compiles the
  // code the worlds run; the proof keeps no log that grows (`disposePage.ts`), so what grows by the
  // cycle after is held by the engine (`grownByCycle`: the least of the last third of cycle ends
  // over the least of the first).
  const grown = grownByCycle(ends.slice(SETTLED_CYCLE - 1))
  assert.ok(
    grown <= bound,
    `what the program keeps grew ${grown} bytes by the cycle from the second on, past ${bound}: ${ends.map((round) => round.kept)}`,
  )
})
