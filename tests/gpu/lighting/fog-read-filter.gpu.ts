// The fog's volume read through the default filter draws a slanting edge without stairs
// (`fogReadFilterPage.ts`): on generated scenes — a spot's wide cone in an even fog, its upper edge
// at 10°, 20° and 30° over the rows, seen from 8 and 16 metres, at the `low` level (cells of 16
// pixels) — the image is read back and the slope of the beam's ramps is compared across the lines of
// texel centres and across the lines half a cell off them. The bilinear read's slope jumps on the
// centres' lines alone (the corners of its contour, `fogReadFilter.test.ts`): its jumps there stand
// above the dither's, measured on the lines between. The cubic B-spline's slope is continuous: no
// line is set apart. The law holds through the default and breaks through `trilinear`, both drawn in
// the same run.
//
// The bounds, from a model of the image — a half-plane's ramp one cell wide, or a ramp rising as the
// square root of the distance over one or four cells (a cone's chord near its rim), averaged over
// each cell, read at each pixel through the bilinear and the B-spline filter, quantised to bytes with
// a dither of half a step — at 10°, 20° and 30°: the trilinear jumps' ratio, centres over between,
// 1.54 to 4.69 (the softest ramp at 10° the least); the cubic one's 0.99 to 1.14; the cubic excess
// over the dither (on − off) 0.02 to 0.13 of the trilinear one's.
//
//   node bench/dawn/proofs.ts tests/gpu/lighting/fog-read-filter.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { assertSoundProof, runPageProof } from '../../kit/device/enginePageProof.ts'

/** What one filter's image of a scene measured (`jumps`, `fogReadFilterPage.ts`). */
type Jumps = {
  filter: string
  held: boolean
  peak: number
  pixels: [number, number]
  on: number
  off: number
  ratio: number
}
type Reading = {
  angle: number
  distance: number
  error?: string
  default?: Jumps
  trilinear?: Jumps
}

/** The least ratio the trilinear read's corners give: the model's least, 1.54, less its spread. */
const CORNERED = 1.4
/** The most ratio a read with no corner gives: the model's most, 1.14, and its spread. */
const UNCORNERED = 1.25
/** The most share of the trilinear excess over the dither the default read keeps: the model's
 *  most, 0.13, doubled. */
const KEPT = 0.25

test('a slanting edge of the fog’s volume turns no corner through the default read, a corner a cell through trilinear', async () => {
  const result = (await runPageProof(
    resolve(import.meta.dirname, 'fogReadFilterPage.ts'),
    'fogReadFilter',
  )) as { readings?: Reading[] } & Parameters<typeof assertSoundProof>[0]
  assertSoundProof(result)
  const readings = result.readings ?? []
  for (const reading of readings) console.log(JSON.stringify(reading))
  assert.equal(readings.length, 6, 'three angles at two distances')
  for (const { angle, distance, error, default: cubic, trilinear } of readings) {
    const where = `${angle}° at ${distance} m`
    assert.equal(error, undefined, `${where}: ${error}`)
    assert.equal(cubic!.filter, 'tricubic', `${where}: the default filter`)
    assert.equal(trilinear!.filter, 'trilinear', where)
    for (const read of [cubic!, trilinear!])
      assert.ok(
        read.pixels.every((count) => count >= 500),
        `${where} ${read.filter}: ${read.pixels} pixels`,
      )
    // A measure that does not see the linear read's stairs proves nothing of the cubic one's.
    assert.ok(trilinear!.ratio >= CORNERED, `${where} trilinear: ratio ${trilinear!.ratio}`)
    assert.ok(cubic!.ratio <= UNCORNERED, `${where} tricubic: ratio ${cubic!.ratio}`)
    const [kept, whole] = [cubic!.on - cubic!.off, trilinear!.on - trilinear!.off]
    assert.ok(kept <= KEPT * whole, `${where}: an excess of ${kept} against ${whole}`)
  }
})
