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
import type { Disposals } from './disposePage.ts'

test('worlds disposed in a row leave the device as the first left it', async () => {
  const result = (await runPageProof(
    resolve(import.meta.dirname, 'disposePage.ts'),
    'dispose',
  )) as PageProofResult & Disposals
  assertSoundProof(result)
  const { rounds, kinds } = result
  assert.equal(rounds.length, 2 * kinds.length, 'every kind of world, twice')
  console.log(JSON.stringify({ bytes: rounds.map((round) => round.bytes) }))
  for (const round of rounds) assert.deepEqual(round.labels, {}, `${round.kind}: still live`)
  for (const round of rounds) {
    assert.equal(round.runtimes, 0, `${round.kind}: its runtime still reached`)
    assert.deepEqual(round.reached, {}, `${round.kind}: destroyed, still reached`)
  }
  for (let i = kinds.length; i < rounds.length; i++)
    assert.equal(rounds[i].bytes, rounds[i - kinds.length].bytes, `world ${i}: ledger bytes`)
})
