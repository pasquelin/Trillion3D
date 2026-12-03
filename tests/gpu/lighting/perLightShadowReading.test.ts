// The per-light proof's reading (`perLightShadowReading.ts`): a pixel lies in one path's shadow alone only where that path darkens it
// past the threshold and the other leaves it lit — darker than the open image by no more than the masks' quantisation lets a lit share
// lose. A pixel both paths darken, on either side of the threshold, is no shadow of one path alone.
import test from 'node:test'
import assert from 'node:assert/strict'
import { darkenedApartOf } from './perLightShadowReading.ts'

/** One row of pixels, each an RGB colour (alpha one). */
const row = (...pixels: number[][]) => Uint8Array.from(pixels.flatMap((rgb) => [...rgb, 255]))

/** A pixel of the spot's lit cone, as the open image draws it (luminance 220.8). */
const OPEN = [238, 219, 188]
/** The same pixel in the umbra: darkened by some 110 levels. */
const SHADOWED = [120, 100, 80]

test('a pixel one path shadows and the other leaves lit is apart; one both darken, on either side of the threshold, is not', () => {
  const open = row(OPEN, OPEN, OPEN, OPEN)
  const onePass = row(
    // A device's reading: the one-pass path darkens it by 44 levels, the per-light one by 38 — both shadow it.
    [204, 173, 132],
    SHADOWED,
    SHADOWED,
    SHADOWED,
  )
  const perLight = row(
    [209, 179, 138],
    // Lit, as open.
    OPEN,
    // Lit but for the masks' quantisation: 6 levels darker, under 1/15 + 1/255 of the open pixel's 220.8.
    [232, 213, 183],
    // Darkened by 25 levels: past the quantisation, under the threshold — a share of the shadow, not none.
    [214, 194, 163],
  )
  const apart = darkenedApartOf(onePass, perLight, open, 4)
  assert.equal(apart.count, 2)
  assert.deepEqual(
    apart.samples.map((sample) => sample.x),
    [1, 2],
  )
  // Either path alone: the same pixels apart with the paths swapped.
  assert.equal(darkenedApartOf(perLight, onePass, open, 4).count, 2)
})
