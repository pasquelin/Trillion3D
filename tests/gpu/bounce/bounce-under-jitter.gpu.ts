// The screen probes' bounce is the same under a sub-pixel jitter as in a steady frame (#1566): on the reference proof's emitter
// world, the probes' output over 64 frames drawn with the temporal antialiasing's own jitter has the mean light of 64 frames
// drawn steady, on the far wall and on the halo round the lamp, within 1 % (`bounceUnderJitterPage.ts`). A screen hit read in the
// last image where the change of jitter moved it took the light of the surface its ray came from: the light was lost.
//
//   node bench/dawn/proofs.ts tests/gpu/bounce/bounce-under-jitter.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
  assertSoundProof,
  runPageProof,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'
import type { run } from './bounceUnderJitterPage.ts'

/** The most the jittered frames' mean light may lie from the steady frames', as a share of it. */
const BOUND = 0.01

test('the screen probes bounce as much light under the antialiasing’s jitter as in steady frames', async () => {
  const result = (await runPageProof(
    resolve(import.meta.dirname, 'bounceUnderJitterPage.ts'),
    'bounceUnderJitter',
  )) as PageProofResult & Awaited<ReturnType<typeof run>>
  assertSoundProof(result)
  const { held, steady, jittered } = result
  console.log(JSON.stringify({ steady, jittered }))
  assert.equal(held, true)
  assert.deepEqual([steady.frames, jittered.frames], [64, 64])
  assert.equal(steady.jitters, 0, 'the steady frames are drawn without a jitter')
  assert.ok(jittered.jitters >= 8, `the antialiasing's own jitter: ${jittered.jitters} offsets`)
  for (const region of ['far', 'halo'] as const) {
    assert.ok(steady[region] > 0, `${region}: the bounce lights it`)
    const apart = jittered[region] / steady[region] - 1
    assert.ok(
      Math.abs(apart) <= BOUND,
      `${region}: jittered ${jittered[region]}, steady ${steady[region]}, ${(100 * apart).toFixed(1)} %`,
    )
  }
})
