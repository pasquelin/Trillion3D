// Worlds opened and disposed in a row on one device the page keeps (`disposePage.ts`), generated and
// bench scenes in one loop: after each dispose the device holds no buffer or texture the world made
// (the count of live ones is zero), the engine's allocation ledger is back to what the first dispose
// left, and the second time a kind of world is opened the device holds exactly what it held after
// the first. A dispose that kept a texture shows here, and so does a world something of the engine
// still reaches once the collector ran — its runtime, or a resource it destroyed.
//
//   node bench/dawn/proofs.ts tests/gpu/world/dispose.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
  runPageProof,
  assertSoundProof,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'
import { CYCLES, type Disposals } from './disposePage.ts'

/** The heap a cycle of every kind may leave over the last ones: a world kept is caught at 170 KB. */
const HEAP_SLACK = 6 << 20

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
  console.log(
    JSON.stringify({
      bytes: rounds.map((round) => round.bytes),
      heap: ends.map((round) => round.heap),
      rss: ends.map((round) => round.rss),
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
  // run; what grows after is code tiered up and the proof's own event log, a megabyte a cycle or
  // two. A world something kept — its scene, its tables — holds far more than this bound a world.
  const grown = ends.at(-1)!.heap - ends[1].heap
  assert.ok(
    grown < HEAP_SLACK,
    `the heap grew ${grown} bytes over the last cycles: ${ends.map((round) => round.heap)}`,
  )
})
