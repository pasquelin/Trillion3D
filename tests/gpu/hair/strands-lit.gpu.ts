// The hair strands are lit on a device that grants ten storage buffers a shader stage, as the browser of a common laptop does
// (#1722): the program that lights them once asked thirteen in its fragment stage, which such a device refuses, so that they were
// never lit; the kernels that trace their environment light through their voxels asked thirteen too. Lit by the walk of their cell's
// lights and by the sampled lighting alike, no device error, the strands shine before a black background, and the image is the one a
// device that grants more draws, to a display step (`assertWithinAStep`).
//
//   node bench/dawn/proofs.ts tests/gpu/hair/strands-lit.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { runPageOnDawn } from '../../kit/device/onDawn.ts'
import {
  assertWithinAStep,
  failedEvent,
  type PageProofEvent,
} from '../../kit/device/enginePageProof.ts'

/** The levels the green of a pixel rises by where a strand is seen lit. */
const LIT_LEVELS = 12

/** The pixels `lit` shows brighter than `bare` by `LIT_LEVELS`. */
const brighter = (lit: readonly number[], bare: readonly number[]) => {
  let count = 0
  for (let at = 1; at < lit.length; at += 4) if (lit[at]! - bare[at]! >= LIT_LEVELS) count++
  return count
}

test('strands are lit on a device of ten storage buffers a stage as on one that grants more', async (t) => {
  const { held, full } = await runPageOnDawn(
    resolve(import.meta.dirname, 'strandsLitPage.ts'),
    'strandsLit',
    (page: typeof import('./strandsLitPage.ts')) => page.run(),
    undefined,
  )
  assert.equal(held.granted, 10, 'the device is held to ten storage buffers')
  for (const run of [held, full]) {
    assert.deepEqual(run.errors, [], 'no device error')
    const failed = (run.events as PageProofEvent[]).filter(failedEvent)
    assert.deepEqual(failed, [], 'no failure told')
    for (const [name, shot] of Object.entries(run.shots)) assert.ok(shot.held, `${name} is held`)
  }
  const bare = held.shots.without!.pixels
  const seen = (['walked', 'sampled', 'sampledOnce'] as const).map((name) => {
    const { pixels } = held.shots[name]!
    return { name, pixels, lit: brighter(pixels, bare) }
  })
  console.log(
    JSON.stringify({ granted: full.granted, lit: seen.map(({ name, lit }) => [name, lit]) }),
  )
  // An adapter that grants no more has no image to compare with: the lit strands alone are proved, and the run says so.
  const compared = full.granted > held.granted
  if (!compared)
    t.diagnostic(
      `COMPARISON SKIPPED: the adapter grants ${full.granted} storage buffers a stage, no more than the held device`,
    )
  for (const { name, pixels, lit } of seen) {
    assert.ok(lit > 200, `${name}: ${lit} pixels show lit strands`)
    if (compared)
      assertWithinAStep(pixels, full.shots[name]!.pixels, `${name}, ten against ${full.granted}`)
  }
})
