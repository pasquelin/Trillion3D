// A still mirror's history that only the widening at rest keeps from the clamp (`temporalPixel`, run image after image in JavaScript by
// `shaderRun`, its history fed back): the reflected thing left the pixel and every ray round it now meets the wall, whose light the
// 3 × 3 holds alone, but the history carries a leftover of it and a spread the leftover swelled, which widens the box past the leftover.
// A history never vouches for itself: held by its own spread alone it settles no more, its count falls to the setting's and the leftover
// is forgotten by the setting's law, under one display step of it within `imagesToForget` of the setting, whatever its size (#1598).
// Mutant: `settled` taken where the clamp leaves the history in place, the widening included (`all(clamped==history)` alone), red — the
// history stays at 96 images and keeps half of its leftover.
import test from 'node:test'
import assert from 'node:assert/strict'
import { imagesToForget } from '../bounce/screen/historyReady.ts'
import { temporalPixelOf } from './temporalPixel.fixture.ts'
import { orthoView, runScope } from './temporalRun.fixture.ts'

const DEPTH = 10
/** The wall's light every ray round the pixel meets now, and the setting's images (`runScope`'s `denoise.x`). */
const WALL = 0.5
const SETTING = 12
const STILL = { known: true, shift: [0, 0, 0], moves: false }

/** The light and the count a still true mirror stores over `images` images from a settled history (96 images) of `WALL + left`, its
 *  spread three times the leftover. */
function forgetting(left: number, images: number) {
  let [light, moment, count] = [WALL + left, (WALL + left) ** 2 + (3 * left) ** 2, 96]
  const counts: number[] = []
  for (let k = 0; k < images; k++) {
    const HISTORY = {}
    const texel = [light, 1, moment, count, DEPTH, false]
    const stored = temporalPixelOf(0, {
      ...runScope(HISTORY, orthoView(false, DEPTH)),
      temporalShare: () => [WALL, 0, 0, 1],
      textureLoad: (texture: object) => (texture === HISTORY ? texel : [0, 0, 0, 0]),
      historyMover: (t: unknown[]) => t[5],
      freshHit: () => 20,
      temporalHitMotion: () => STILL,
      temporalWindow: () => ({
        centre: [WALL, 0, 0],
        extent: [0, 0, 0],
        low: [WALL, 0, 0],
        high: [WALL, 0, 0],
      }),
    })
    ;[light, moment, count] = [stored.light[0]!, stored.moment, stored.count]
    counts.push(count)
  }
  return { left: light - WALL, counts }
}

test('a leftover the widening alone holds is forgotten by the setting’s law, under one display step of it within imagesToForget, whatever its size', () => {
  const images = imagesToForget(SETTING)
  for (const left of [0.0025, 0.01, 0.04, 0.125, 0.25]) {
    const run = forgetting(left, images)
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
