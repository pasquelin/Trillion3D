// The visibility raster's lots of the second FPS train (#1339, track A) leave the image as it was, on Chrome's path (no 64-bit
// atomic maximum): the scene of `rasterTrackPage.ts` drawn as the lots draw it, then without each of their steps (`RasterVariant`),
// and again as the lots draw it (the witness, which says what two worlds drawn alike share). Held: on every pixel the hardware
// raster's identifiers and the visibility (both rasters merged) name the same triangles, under the renaming of rows the cull's atomic
// appends make, and the scene's depth is the same word. A variant that gives a module back its text must have found the step's text
// there (none missing, at least one rewrite taken), every world makes its own software raster's module, so no world draws with
// another's, and every world's software raster wins pixels (`LEAST_SOFTWARE`): a world drawn by the hardware raster alone proves
// nothing of the steps.
//
//   node bench/dawn/proofs.ts tests/gpu/visibility/raster-track.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { loadPage, runOnDawn } from '../../kit/device/onDawn.ts'
import type { RasterReading, RasterVariant } from './rasterTrackPage.ts'
import { compareReadings, softwarePixels } from './readings.ts'

/** The lots' world, then each variant, the witness among them. */
const VARIANTS: RasterVariant[] = [
  'lot',
  'lot',
  'unordered',
  'readsOpaque',
  'atomicIds',
  'unseeded',
]
/** The variants that turn a setting off instead of giving a module back its text. */
const SETTINGS: readonly RasterVariant[] = ['lot', 'unordered']
/** The fewest pixels the software raster must win: a scene of few would prove little of its steps. */
const LEAST_SOFTWARE = 2000

const trackPage = async () =>
  (await loadPage(
    resolve(import.meta.dirname, 'rasterTrackPage.ts'),
    'visibilityRasterTrack',
  )) as typeof import('./rasterTrackPage.ts')

/** Asserts that `reading` opened as its variant asks: no error, a module of its own, every rewrite found, and the software raster
 *  drew it. */
function opened(reading: RasterReading, variant: RasterVariant) {
  assert.deepEqual(reading.errors, [], `${variant}: the device raised errors`)
  assert.ok(reading.modules > 0, `${variant}: no software raster module of its own`)
  assert.deepEqual(reading.missing, [], `${variant}: a module lacked the step's text`)
  // The scene's cutouts open the hardware depth's seed (`cutoutsPresent`): every world runs it.
  assert.ok(reading.seeds > 0, `${variant}: no image seeded the plane`)
  if (!SETTINGS.includes(variant)) assert.ok(reading.rewritten > 0, `${variant}: none rewritten`)
  const software = softwarePixels(reading)
  assert.ok(software >= LEAST_SOFTWARE, `${variant}: ${software} software pixels`)
}

test('the raster track’s steps leave the identifiers and the depth of every pixel as they were', async () => {
  const page = await trackPage()
  const errors: string[] = []
  const readings: RasterReading[] = await runOnDawn(page.run, VARIANTS, errors)
  assert.deepEqual(errors, [])
  readings.forEach((reading, k) => opened(reading, VARIANTS[k]))
  const [lot] = readings
  readings.slice(1).forEach((reading, k) => {
    const variant = VARIANTS[k + 1]
    const { ids, visibility, depth } = compareReadings(lot, reading)
    const software = softwarePixels(reading)
    const rewritten = reading.rewritten
    console.log(JSON.stringify({ variant, rewritten, software, ids, visibility, depth }))
    assert.equal(ids.count, 0, `${variant}: hardware identifiers part, first ${ids.at}`)
    assert.equal(visibility.count, 0, `${variant}: the visibility parts, first ${visibility.at}`)
    assert.deepEqual(
      [depth.farther, depth.nearer, depth.more],
      [0, 0, 0],
      `${variant}: the depth moved (largest ${depth.largest})`,
    )
  })
})
