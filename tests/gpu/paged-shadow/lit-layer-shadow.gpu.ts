// The nearest translucent layer lit by the sampled lighting (`sampledLightsFrontLayer`, `FrontOutputs` 3) takes its sun's shadow
// as the opaque surface does (#1679): its front pass writes its own model's flags and, in its shaded variant, the front layer's thin
// mark (`FRONT_THIN_FLAG`), and the suns' projection onto the layer makes of its pixel the receiver its fragment's own trace makes
// (`PAGED_SHADOW_FRONT_LAYER`: thin where marked thin, no coat, no thin transmission's opacity), never reading the opaque surface's
// thin transmission under it. The share of the sun a pixel keeps under the slats — its image under them over its
// image without them — is the opaque receiver's, its mean within two hundredths; and the band its fragments read that share from
// is made (the traced radiance three bands tall). Red too where no band is made: the fragments trace their own share. Red where the projection read the layer's thin
// mark over the opaque surface's target, which lets the whole light through: the slats leave no shadow (before 2674a4e417).
//
//   node bench/dawn/proofs.ts tests/gpu/paged-shadow/lit-layer-shadow.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
  runPageProof,
  publishAndVerify,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'
import type { Shots } from './litLayerShadowPage.ts'
import { shadedPixels } from './frontLayerProof.ts'
import { pixelLuminance } from './shadowScene.ts'

/** The mean share of the light `slats` keeps over `open`, over the pixels `open` lights. */
function meanShare(slats: number[], open: number[]) {
  const [a, b] = [Uint8Array.from(slats), Uint8Array.from(open)]
  let sum = 0,
    count = 0
  for (let i = 0; i < a.length / 4; i++) {
    const lit = pixelLuminance(b, i)
    if (lit < 8) continue
    sum += pixelLuminance(a, i) / lit
    count++
  }
  return sum / Math.max(1, count)
}

test("the lit front layer keeps the opaque surface's share of its sun under the slats", async () => {
  const result = (await runPageProof(
    resolve(import.meta.dirname, 'litLayerShadowPage.ts'),
    'litLayerShadow',
  )) as PageProofResult & Shots
  publishAndVerify({ ...result, passes: {} })
  const { lit, litOpen, opaque, opaqueOpen } = result
  for (const [name, shot] of Object.entries({ lit, litOpen, opaque, opaqueOpen }))
    assert.ok(shot.held && shot.pixels.length > 0, `${name}: not held`)
  const { shaded, pixels } = shadedPixels(lit.pixels, litOpen.pixels)
  const shares = {
    lit: meanShare(lit.pixels, litOpen.pixels),
    opaque: meanShare(opaque.pixels, opaqueOpen.pixels),
  }
  console.log(JSON.stringify({ shaded, pixels, shares, bands: result.bands }))
  // The band its fragments read the sun's share from is made, the last of the three: without it they trace their own.
  assert.equal(
    result.bands,
    3,
    'the reflections’, the sampled lighting’s and the suns’ shadow’s bands',
  )
  assert.ok(shaded > pixels / 2, `the slats shade the lit layer: ${shaded} of ${pixels}`)
  assert.ok(
    Math.abs(shares.lit - shares.opaque) <= 0.02,
    `the lit layer keeps ${shares.lit} of its sun, the opaque surface ${shares.opaque}`,
  )
})
