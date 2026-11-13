// A reflection's screen hit is read in the last image at the pixel it was found at (#1581), and where the jitter moved a small
// surface's edge, at the pixel beside it that showed it (`reflectionPastShown`): on the reference proof's lamp world with bulbs over
// a polished floor, the floor's light over frames drawn with the temporal antialiasing's own jitter is that of as many frames drawn at
// each of its offsets held in turn, where it shows the lamp, the bulbs and the wall, within 1 % — the floor an opaque mirror, whose
// reflection the trace answers, the same with the reflections' accumulation off (each image's rays alone: what the trace loses under
// the jitter, the accumulation apart), and a half-transparent pane, whose reflection the march of the last lit image answers
// (`reflectionUnderJitterPage.ts`). A hit read where the change of jitter moved it took the light of the surface its ray came from; a
// hit on a bulb's edge refused because the last image's jitter drew the bulb a pixel over left the floor black there.
//
//   node bench/dawn/proofs.ts tests/gpu/reflections/reflection-under-jitter.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
  assertSoundProof,
  runPageProof,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'
import { TAA_SAMPLES } from '../../../packages/sdk-browser/src/post/taa/jitter.ts'
import type { run } from './reflectionUnderJitterPage.ts'

/** The most the jittered frames' mean light may lie from the offsets held, as a share of it. */
const BOUND = 0.01
/** The images each run reads: six of each offset (`reflectionUnderJitterPage.ts`, `EACH`). */
const READ = 6 * TAA_SAMPLES

test('a polished floor reflects as much light under the antialiasing’s jitter as with each of its offsets held', async () => {
  const result = (await runPageProof(
    resolve(import.meta.dirname, 'reflectionUnderJitterPage.ts'),
    'reflectionUnderJitter',
  )) as PageProofResult & Awaited<ReturnType<typeof run>>
  assertSoundProof(result)
  const { floor, raw, pane } = result
  console.log(JSON.stringify({ floor, raw, pane }))
  for (const [site, { held, offsets, jittered }] of Object.entries({ floor, raw, pane })) {
    assert.equal(held, true, `${site}: held`)
    assert.deepEqual([offsets.frames, jittered.frames], [READ, READ], site)
    assert.equal(offsets.jitters, TAA_SAMPLES, `${site}: each of the antialiasing's offsets held`)
    assert.equal(jittered.jitters, TAA_SAMPLES, `${site}: the antialiasing's own jitter`)
    // Something is reflected before anything is compared: the lamp and the bulbs, sixty times the white, at least twice the wall's
    // light in the floor's pixels that mirror them — a floor that reflects nothing shows the three alike and holds no claim.
    for (const region of ['lamp', 'bulbs'] as const)
      assert.ok(
        offsets[region] > 2 * offsets.wall,
        `${site} ${region}: the floor reflects it (${offsets[region]} against the wall's ${offsets.wall})`,
      )
    for (const region of ['lamp', 'bulbs', 'wall'] as const) {
      assert.ok(offsets[region] > 0, `${site} ${region}: the floor reflects it`)
      const apart = jittered[region] / offsets[region] - 1
      assert.ok(
        Math.abs(apart) <= BOUND,
        `${site} ${region}: jittered ${jittered[region]}, offsets held ${offsets[region]}, ${(100 * apart).toFixed(2)} %`,
      )
    }
  }
})
