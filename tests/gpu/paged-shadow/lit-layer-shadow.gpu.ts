// The nearest translucent layer lit by the sampled lighting (`sampledLightsFrontLayer`, `FrontOutputs` 3) takes its sun's shadow
// as the opaque surface does (#1679): its front pass writes its own model's flags — a thin layer's transmission mark among them —,
// and the suns' projection onto the layer reads its model and its lobes' mark alone (`PAGED_SHADOW_FRONT_FLAGS`), never the
// opaque surface's thin transmission under it. The share of the sun a pixel keeps under the slats — its image under them over its
// image without them — is the opaque receiver's, its mean within two hundredths. Red where the projection read the layer's thin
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
  for (const [name, shot] of Object.entries(result).filter(([, v]) => (v as Shots['lit'])?.pixels))
    assert.ok((shot as Shots['lit']).held, `${name}: not held`)
  const { lit, litOpen, opaque, opaqueOpen } = result
  const { shaded, pixels } = shadedPixels(lit.pixels, litOpen.pixels)
  const shares = {
    lit: meanShare(lit.pixels, litOpen.pixels),
    opaque: meanShare(opaque.pixels, opaqueOpen.pixels),
  }
  console.log(JSON.stringify({ shaded, pixels, shares }))
  assert.ok(shaded > pixels / 2, `the slats shade the lit layer: ${shaded} of ${pixels}`)
  assert.ok(
    Math.abs(shares.lit - shares.opaque) <= 0.02,
    `the lit layer keeps ${shares.lit} of its sun, the opaque surface ${shares.opaque}`,
  )
})
