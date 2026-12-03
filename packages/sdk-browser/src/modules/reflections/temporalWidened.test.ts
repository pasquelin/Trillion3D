// A still mirror's history where the reflected thing left the pixel (`temporalPixel`, run image after image in JavaScript by
// `shaderRun`, its history fed back): every ray round it now meets the wall, whose light the 3 × 3 holds alone, but the history carries a
// leftover of it and a spread the leftover swelled. A true mirror's box at rest is the 3 × 3's least and most, widened by nothing: its
// ray is its own pixel's, so the 3 × 3 holds its answers' mean, and the leftover is gone at the first image — the lead's films of the
// mirror chart (#1598) showed a thin outline of the blue block's reflection along its old silhouette on all five images after it left,
// the widening by the history's own spread keeping it (the setting's images long). A near mirror is widened by its rough share alone, and
// a history held by its own spread alone never vouches for itself: its count no more than the setting's, its leftover forgotten by the
// setting's law, under one display step of it within `imagesToForget` of the setting.
// Mutant: in `temporalWgsl.ts`, `*atLight*(1.0-mirrorShare),atRest);` as `*atLight,atRest);`, red (the true mirror's leftover kept).
import test from 'node:test'
import assert from 'node:assert/strict'
import { imagesToForget } from '../../lighting/bounce/screen/historyReady.ts'
import { stillMirrorImage } from './temporalRun.fixture.ts'

const DEPTH = 10
/** The wall's light every ray round the pixel meets now, and the setting's images (`runScope`'s `denoise.x`). */
const WALL = 0.5
const SETTING = 12

/** The light and the count a still lobe of `rough` stores over `images` images from a settled history (96 images) of `WALL + left`,
 *  its spread three times the leftover. */
function forgetting(left: number, images: number, rough: number) {
  let [light, moment, count] = [WALL + left, (WALL + left) ** 2 + (3 * left) ** 2, 96]
  const counts: number[] = []
  for (let k = 0; k < images; k++) {
    const texel = [light, 1, moment, count, DEPTH, false]
    const stored = stillMirrorImage(texel, DEPTH, WALL, WALL, rough)
    ;[light, moment, count] = [stored.light[0]!, stored.moment, stored.count]
    counts.push(count)
  }
  return { left: light - WALL, counts }
}

test('a true mirror’s leftover where the reflected thing left is gone at the first image, whatever its size and its spread: the wall’s light', () => {
  for (const left of [0.0025, 0.01, 0.04, 0.125, 0.25, 1]) {
    const run = forgetting(left, 1, 0)
    assert.ok(Math.abs(run.left) < 1e-12, `a leftover of ${left}: ${run.left} left after one image`)
  }
})

test('a near mirror’s leftover its rough share of the widening holds is forgotten by the setting’s law, under one display step of it within imagesToForget', () => {
  const images = imagesToForget(SETTING)
  // The biased glass of a pane of 0.05, traced at 0.025: half a mirror, half the widening.
  for (const left of [0.0025, 0.01, 0.04, 0.125]) {
    const run = forgetting(left, images, 0.025)
    assert.ok(
      run.counts.every((count) => count <= SETTING),
      `a leftover of ${left}: counts ${run.counts}`,
    )
    assert.ok(
      Math.abs(run.left) <= left / 256,
      `a leftover of ${left}: ${run.left} after ${images} images`,
    )
  }
})
