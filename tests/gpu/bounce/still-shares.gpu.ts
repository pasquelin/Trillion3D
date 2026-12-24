// The view probes traced a share an image (`viewProbeAmortizedTracing`) and by fewer, guided rays (`viewProbeGuidedRays`) keep a still
// view's bounced light: on a world lit by one small lamp, the far wall's mean light and its grain (`stillSharesPage.ts`) against
// those with both off. A reused light landed again at each image by the tile's noise grew: the light rose with the period. (#1663)
//
//   node bench/dawn/proofs.ts tests/gpu/bounce/still-shares.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { type PageProofResult, soundPageProof } from '../../kit/device/enginePageProof.ts'
import type { run } from './stillSharesPage.ts'

/** The bounds, set before the first run: the mean light within 8 % (with both off, the texels no ray fell in are filled by their
 *  neighbours, which alone reads some 5 % over in the furnace of `stillReuse.test.ts`), the grain at most twice, and the light of the last
 *  frames within 3 % of the first ones': a light that feeds on itself goes on rising. */
const LIGHT = 0.08
const GRAIN = 2
const DRIFT = 0.03

test('a still view keeps its bounced light and its grain, the probes traced a share an image, their rays guided, or both', async () => {
  const { runs } = (await soundPageProof(
    resolve(import.meta.dirname, 'stillSharesPage.ts'),
    'stillShares',
  )) as PageProofResult & Awaited<ReturnType<typeof run>>
  console.log(JSON.stringify(runs))
  for (const [name, { held }] of Object.entries(runs)) assert.ok(held, name)
  const { off, ...shares } = runs
  assert.ok(off!.light > 0 && off!.grain > 0, 'a wall lit by the bounce, with a grain')
  assert.equal(Object.keys(shares).length, 4)
  for (const [name, { frames, light, grain, halves }] of Object.entries(shares)) {
    assert.equal(frames, off!.frames, name)
    assert.ok(Math.abs(light / off!.light - 1) < LIGHT, `${name}: ${light} for ${off!.light}`)
    assert.ok(grain < GRAIN * off!.grain, `${name}: a grain of ${grain} for ${off!.grain}`)
    assert.ok(Math.abs(halves[1]! / halves[0]! - 1) < DRIFT, `${name}: ${halves}`)
  }
})
