// The editor's case of a shadow that moves with the camera: a crate alone under a still sun, its
// planks shading the gaps between them, seen from 1.7, 1.2 and 0.9 metres (`crateScene.ts`). The
// light lives in the world: a point of the crate the shadow takes from one distance it takes from
// the others, but within a shadow edge's two pixels, where the finer clipmap level of a nearer eye
// may draw the edge a texel elsewhere. The points are found by a ray through the farthest view, and
// each view that sees one reads its pixel (`crateShadowReading.ts`): the framing changes with the
// distance, so the shadow is compared point for point, not as a count of pixels, which the reading
// prints beside it. Printed for the diagnosis, per distance: the shadow maps' page counters, the
// clipmap's first level, bias and levels, the descent's node peak past its budget and the overflows
// seen (`crateSelfShadowPage.ts`); per pair of views, the points whose shadow differs by the levels
// their distances fall in, and how many lie on a level's sphere — an arc.
//
//   node bench/dawn/proofs.ts tests/gpu/paged-shadow/crate-self-shadow.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
  assertSoundProof,
  runPageProof,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'
import type { CrateShots } from './crateSelfShadowPage.ts'

/** The share of the points two views both see off every shadow edge whose shadow may differ: a few
 *  in a hundred, the penumbra's own pixels left aside by the edge rule. */
const FEW = 0.03

test(
  'a still crate under a still sun is shaded alike from 1.7, 1.2 and 0.9 metres',
  {
    timeout: 600_000,
  },
  async () => {
    const result = (await runPageProof(
      resolve(import.meta.dirname, 'crateSelfShadowPage.ts'),
      'crateSelfShadow',
    )) as PageProofResult & Partial<CrateShots>
    const { held, shadow, reading } = result
    console.log(JSON.stringify({ held, shadow, reading }, null, 2))
    assertSoundProof(result)
    assert.ok(held && reading && shadow, 'every view drawn and read')
    assert.deepEqual(held, [true, true, true], 'each view held, the sun casting and not')
    for (const [k, view] of reading.views.entries()) {
      assert.ok(view.points > 1000, `view ${k} sees ${view.points} points of the crate`)
      assert.ok(view.pointsShaded > 0, `view ${k}: the planks shade the crate`)
    }
    for (const pair of reading.pairs)
      assert.ok(
        pair.share <= FEW,
        `views ${pair.views.join(' and ')}: ${pair.flipped} of ${pair.compared} points shaded ` +
          `otherwise off every edge (${JSON.stringify(pair.byLevels)}, ${pair.onSphere} on a sphere)`,
      )
  },
)
