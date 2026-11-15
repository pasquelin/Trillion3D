// A still mirror's history after the eye stopped (`temporalPixel`, run image after image in JavaScript by `shaderRun`, its history fed
// back): what the eye's motion left in it — a reflection's edge resampled between texels, the block's light carried onto the wall —
// lies within the box the edge's 3 × 3 draws, the block's light beside the wall's, so the clamp leaves it in place and it settles. It
// grows past the setting's images only once it stood settled longer than the setting's law takes to forget (`imagesToForget`): the
// leftover is under one display step of itself at the forget count, its count the setting's until then, and it grows on after
// (#1598). Grown at once from the image the eye stopped at, it kept 12 / 82 of it there.
// Mutant: the count grown wherever it settles (`&&f32(settledRun)>reflectionView.forgetImages` removed from `temporalPixel`), red.
import test from 'node:test'
import assert from 'node:assert/strict'
import { imagesToForget } from '../bounce/screen/historyReady.ts'
import { temporalPixelOf } from './temporalPixel.fixture.ts'
import { orthoView, runScope } from './temporalRun.fixture.ts'

const DEPTH = 10
/** The wall's light the pixel's own ray meets, the block's a neighbour's meets, and the setting's images (`runScope`'s `denoise.x`). */
const WALL = 0.5
const BLOCK = 1
const SETTING = 12
const STILL = { known: true, shift: [0, 0, 0], moves: false }

/** The leftover and the counts a still true mirror stores over `images` images from the history the eye's motion left it: the wall's
 *  light and `left` of the block's over it, the setting's images, none of them settled yet. */
function stopped(left: number, images: number) {
  let [light, moment, count, settled] = [WALL + left, (WALL + left) ** 2, SETTING, 0]
  const counts: number[] = []
  for (let k = 0; k < images; k++) {
    const HISTORY = {}
    const texel = [light, 1, moment, count, DEPTH, false, settled]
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
        high: [BLOCK, 0, 0],
      }),
    })
    ;[light, moment, count, settled] = [
      stored.light[0]!,
      stored.moment,
      stored.count,
      stored.settled,
    ]
    counts.push(count)
  }
  return { left: light - WALL, counts }
}

test('a leftover the eye’s motion left within an edge’s box is forgotten by the setting’s law before the history grows past it, under one display step of it at the forget count, whatever its size', () => {
  const images = imagesToForget(SETTING)
  for (const left of [0.0025, 0.01, 0.04, 0.125, 0.25, 0.4]) {
    const run = stopped(left, images)
    assert.ok(
      run.counts.every((count) => count === SETTING),
      `a leftover of ${left}: counts ${run.counts}`,
    )
    assert.ok(
      Math.abs(run.left) <= left / 256,
      `a leftover of ${left}: ${run.left} after ${images} images`,
    )
  }
})

test('settled past the forget count, the history grows on, an image an image: full length where nothing changed', () => {
  const run = stopped(0.04, imagesToForget(SETTING) + 10)
  assert.equal(run.counts.at(-1), SETTING + 10)
})
