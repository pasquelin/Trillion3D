// The back of a thin translucent layer lit from behind takes its sun's shadow as its own trace takes it (#1679): the band of the
// front layer's shadow holds the face the view sees, projected along its normal, and a fragment reads it only for that face
// (`pagedShadowFrontShare`); the back, lit along `-N`, traces its own, so the slats between the sun and the layer shade the light
// it transmits. Red where the back reads the band of its face, which the projection culled as facing away from the sun: lit whole,
// the slats leave no shadow on the transmitted light (before 2674a4e417).
//
//   node bench/dawn/proofs.ts tests/gpu/paged-shadow/thin-back-shadow.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
  runPageProof,
  publishAndVerify,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'
import type { Shots } from './thinBackShadowPage.ts'
import { shadedPixels } from './frontLayerProof.ts'

test("a thin layer lit from behind transmits its sun's light shaded by what stands between them", async () => {
  const result = (await runPageProof(
    resolve(import.meta.dirname, 'thinBackShadowPage.ts'),
    'thinBackShadow',
  )) as PageProofResult & Shots
  publishAndVerify({ ...result, passes: {} })
  const { slats, open } = result
  for (const [name, shot] of Object.entries({ slats, open }))
    assert.ok(shot.held && shot.pixels.length > 0, `${name}: not held`)
  const { shaded, pixels } = shadedPixels(slats.pixels, open.pixels)
  console.log(JSON.stringify({ shaded, pixels }))
  // As the opaque receiver's in the blended receiver's proof (`blend-shadow.gpu.ts`): the slats shade most of the receiver.
  assert.ok(shaded > pixels / 2, `the slats shade the transmitted light: ${shaded} of ${pixels}`)
})
