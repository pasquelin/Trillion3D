// The reservoirs gather the indirect light the lighting reads (#1679), the sister of `indirect-light.gpu.ts` for the final gather
// `finalGatherAlgorithm: 'reservoirs'`, whose rays are cast through the scene's triangles (`viewProbeHardwareRayTracing`). A compiled
// ground alone (`reservoirScene.ts`) under a sky light of one radiance L in every direction (`SKY`): every ray a pixel casts
// over its hemisphere leaves the scene and meets L. The rays are drawn uniformly, each standing for 2 pi L times its cosine: a pixel
// alone, a few rays, reads the noise of their cosines, so the proof reads the mean over the image, thousands of pixels, all of them
// ground: the cosine law's irradiance, pi times L, channel by channel. Computed, not measured: the tolerance is
// the words' own rounding (the 11-11-10 word, six bits of mantissa: a 128th either way, a 64th for the third channel's five bits) and the
// dither their writers add (half a unit), a 25th in all. The reservoirs' words were once written a sixteenth of the light (the stored
// light's pre-exposure, which their light is not held under): the proof reads the light the lighting reads, out of the image's
// pre-exposure. A device that grants no hardware ray tracing, or a scene with no trace, fails the proof by name — never passes it silently.
//
//   node bench/dawn/proofs.ts tests/gpu/ghost/reservoir-light.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
  assertSoundProof,
  runPageProof,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'
import { SKY, type ReservoirReading } from './reservoirLightPage.ts'

/** The words' rounding and their writers' dither, as a share of the light (see the header). */
const TOLERANCE = 1 / 25

test('the reservoirs light a ground open to an even sky by pi times its radiance, as the lighting reads it', async () => {
  const page = resolve(import.meta.dirname, 'reservoirLightPage.ts')
  const result = (await runPageProof(page, 'reservoirLight')) as PageProofResult & ReservoirReading
  assertSoundProof(result)
  console.log(
    JSON.stringify({
      source: result.source,
      preExposure: result.preExposure,
      irradiance: result.irradiance,
    }),
  )
  assert.equal(result.missing ?? null, null, String(result.missing))
  assert.ok(result.held, 'the world holds its image')
  const want = SKY.map((c) => Math.PI * c)
  result.irradiance!.forEach((seen, c) =>
    assert.ok(
      Math.abs(seen - want[c]!) <= TOLERANCE * want[c]!,
      `channel ${c}: ${seen} read, pi times ${SKY[c]} is ${want[c]}`,
    ),
  )
})
