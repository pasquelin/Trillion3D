// A reflection's screen hit is read in the last image at the pixel it was found at (#1581): on the reference proof's lamp world
// with bulbs over a polished floor, the floor's light over 64 frames drawn with the temporal antialiasing's own jitter is that of
// 64 frames drawn steady, where it shows the lamp, the bulbs and the wall, within 1 % — the floor an opaque mirror, whose
// reflection the trace answers, and a half-transparent pane, whose reflection the march of the last lit image answers
// (`reflectionUnderJitterPage.ts`). A hit read where the change of jitter moved it took the light of the surface its ray came from.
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
import type { run } from './reflectionUnderJitterPage.ts'

/** The most the jittered frames' mean light may lie from the steady frames', as a share of it. */
const BOUND = 0.01

test('a polished floor reflects as much light under the antialiasing’s jitter as in steady frames', async () => {
  const result = (await runPageProof(
    resolve(import.meta.dirname, 'reflectionUnderJitterPage.ts'),
    'reflectionUnderJitter',
  )) as PageProofResult & Awaited<ReturnType<typeof run>>
  assertSoundProof(result)
  const { floor, pane } = result
  console.log(JSON.stringify({ floor, pane }))
  for (const [site, { held, steady, jittered }] of Object.entries({ floor, pane })) {
    assert.equal(held, true, `${site}: held`)
    assert.deepEqual([steady.frames, jittered.frames], [64, 64], site)
    assert.equal(steady.jitters, 0, `${site}: the steady frames are drawn without a jitter`)
    assert.ok(
      jittered.jitters >= 8,
      `${site}: the antialiasing's own jitter, ${jittered.jitters} offsets`,
    )
    for (const region of ['lamp', 'bulbs', 'wall'] as const) {
      assert.ok(steady[region] > 0, `${site} ${region}: the floor reflects it`)
      const apart = jittered[region] / steady[region] - 1
      assert.ok(
        Math.abs(apart) <= BOUND,
        `${site} ${region}: jittered ${jittered[region]}, steady ${steady[region]}, ${(100 * apart).toFixed(2)} %`,
      )
    }
  }
})
