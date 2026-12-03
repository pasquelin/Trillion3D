// The visibility raster's lots of the second FPS train (#1339, track A) leave the image as it was, on Chrome's path (no 64-bit
// atomic maximum): the scene of `rasterTrackPage.ts` drawn as the lots draw it, then without each of their steps (`RasterVariant`),
// and without them all at once (`before`: as the image was before the lots), and again as the lots draw it (the witness, which says
// what two worlds drawn alike share). Held: on every pixel the hardware raster's identifiers and the visibility (both rasters
// merged) name the same triangles, under the renaming of rows the cull's atomic appends make, and the scene's depth is the same
// word. A variant that gives a module back its text must have found the step's text there (none missing, at least one rewrite
// taken), every world makes its own software raster's module, so no world draws with another's, and every world's software raster
// wins pixels (`LEAST_SOFTWARE`): a world drawn by the hardware raster alone proves nothing of the steps. On the one surface both
// rasters draw along edges its halves share (`seamSheet.ts`), each raster wins pixels (`LEAST_SEAM`) and no pixel cracks between
// them, in every world: the comparisons then hold that seam alike under every step. The witness is held
// first, by the cut its held image shows and then by its pixels: two worlds drawn alike that rest on other cuts — another level of
// a surface, which another raster then draws — say nothing of the steps, and the run says so by name. Every world's counts and
// every comparison are printed before any is held, each comparison's parted pixels by the rasters that won them in the two worlds
// (`compareReadings`).
//
//   node bench/dawn/proofs.ts tests/gpu/visibility/raster-track.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { loadPage, runOnDawn } from '../../kit/device/onDawn.ts'
import type { RasterReading, RasterVariant } from './rasterTrackPage.ts'
import { compareReadings, distinct, softwarePixels } from './readings.ts'

/** The lots' world, then each variant, the witness among them, and the world without any step last. */
const VARIANTS: RasterVariant[] = [
  'lot',
  'lot',
  'unordered',
  'readsOpaque',
  'atomicIds',
  'unseeded',
  'before',
]
/** Each world's name in what is printed and held: the second world drawn as the lots draw is the witness. */
const NAMES = ['lot', 'witness', ...VARIANTS.slice(2)]
/** The variants that turn a setting off instead of giving a module back its text. */
const SETTINGS: readonly RasterVariant[] = ['lot', 'unordered']
/** The fewest pixels the software raster must win: a scene of few would prove little of its steps. */
const LEAST_SOFTWARE = 2000
/** The fewest pixels each raster must win about the seam of the surface both draw: a seam neither side of which is seen is none. */
const LEAST_SEAM = 500

const trackPage = async () =>
  (await loadPage(
    resolve(import.meta.dirname, 'rasterTrackPage.ts'),
    'visibilityRasterTrack',
  )) as typeof import('./rasterTrackPage.ts')

/** What world `k` drew: the pixels its software raster won, its hardware raster's distinct identifiers, the cut its held image
 *  shows and what it rests on (`restTerms.ts`), the seam's box, rasters and cracks (`seamSheet.ts`), its rewrites and the passes
 *  that set its seed. */
const drawn = (reading: RasterReading, k: number) => ({
  world: NAMES[k],
  softwarePixels: softwarePixels(reading),
  distinctHardwareIds: distinct(reading.ids),
  cut: reading.cut,
  rest: reading.rest,
  seam: reading.seam,
  rewritten: reading.rewritten,
  seeds: reading.seeds,
})
/** The clusters and the triangles of the cut a world's held image shows. */
const cutDrawn = ({ cut }: RasterReading) => [cut.clusters, cut.selectedTriangles]

/** Asserts that world `k` opened as its variant asks: no error, a module of its own, every rewrite found, the software raster
 *  drew it, and both rasters drew the seam with no crack between them. */
function opened(reading: RasterReading, k: number) {
  const [variant, name] = [VARIANTS[k], NAMES[k]]
  assert.deepEqual(reading.errors, [], `${name}: the device raised errors`)
  assert.ok(reading.modules > 0, `${name}: no software raster module of its own`)
  assert.deepEqual(reading.missing, [], `${name}: a module lacked the step's text`)
  // The scene's cutouts open the hardware depth's seed (`cutoutsPresent`): every world runs it.
  assert.ok(reading.seeds > 0, `${name}: no image seeded the plane`)
  if (!SETTINGS.includes(variant)) assert.ok(reading.rewritten > 0, `${name}: none rewritten`)
  const software = softwarePixels(reading)
  assert.ok(software >= LEAST_SOFTWARE, `${name}: ${software} software pixels`)
  const { seam } = reading
  assert.ok(
    Math.min(seam.software, seam.hardware) >= LEAST_SEAM,
    `${name}: the seam's rasters won ${seam.software} and ${seam.hardware} pixels`,
  )
  assert.equal(seam.cracks, 0, `${name}: the seam cracks, first ${seam.at}`)
}

test('the raster track’s steps leave the identifiers and the depth of every pixel as they were', async () => {
  const page = await trackPage()
  const errors: string[] = []
  const readings: RasterReading[] = await runOnDawn(page.run, VARIANTS, errors)
  assert.deepEqual(errors, [])
  readings.forEach((reading, k) => console.log(JSON.stringify(drawn(reading, k))))
  const [lot, witness] = readings
  const compared = readings.slice(1).map((reading, k) => {
    const comparison = compareReadings(lot, reading)
    console.log(JSON.stringify({ variant: NAMES[k + 1], ...comparison }))
    return comparison
  })
  readings.forEach(opened)
  assert.deepEqual(
    cutDrawn(witness),
    cutDrawn(lot),
    'witness: two worlds drawn alike rest on other cuts, so no step is judged',
  )
  compared.forEach(({ ids, visibility, depth }, k) => {
    const variant = NAMES[k + 1]
    const cut = `cut ${cutDrawn(readings[k + 1])}, lot's ${cutDrawn(lot)}`
    assert.equal(ids.count, 0, `${variant}: hardware identifiers part, first ${ids.at}; ${cut}`)
    assert.equal(
      visibility.count,
      0,
      `${variant}: the visibility parts, first ${visibility.at}; ${cut}`,
    )
    assert.deepEqual(
      [depth.farther, depth.nearer, depth.more],
      [0, 0, 0],
      `${variant}: the depth moved (largest ${depth.largest}); ${cut}`,
    )
  })
})
