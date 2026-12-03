// The colour history's stochastic rounding draws by the pixel and the image's draw index
// (`view.draws.x`), as the shading history's does (`keptGuide`): a still history a few steps of its
// format off a still image reaches it. Drawn by the image's rank among eight (`view.jitter.w`), each
// pixel met its eight draws again and again, and a move of a share of a step that none of them let
// pass never came: the history stopped short of the image, for good. The update runs in JavaScript
// from the shipped text (`stillView.fixture.ts`).
// Mutant, red here: the draw by the rank among eight again (`frameRandom(hp,u32(view.jitter.w))`):
// most pixels stay a step or more short of the image.
import test from 'node:test'
import assert from 'node:assert/strict'
import { taaResolveShader } from './resolveWgsl.ts'
import { runImages, type StillRun } from './stillView.fixture.ts'

/** A step of a half float between a quarter and a half: the history's below the image. */
const STEP = 2 ** -12
const IMAGE = [0.5, 0.5, 0.5, 1]
/** The history four steps under the image, whole. */
const HISTORY = [0.5 - 4 * STEP, 0.5 - 4 * STEP, 0.5 - 4 * STEP, 1]

/** Sixteen pixels of a still view drawn at the display's size, the image one grey, the analysis
 *  keeping the history whole and its clamp lifted: the image weighs its alignment's share of a
 *  sixteenth, a fraction of a step of the history's distance to it. */
const RUN: StillRun = {
  history: [8, 8],
  render: [8, 8],
  scene: () => IMAGE,
  words: [1, 1, 0, 0],
  colour: HISTORY,
  validity: 1,
  pixels: Array.from({ length: 16 }, (_, i) => [i % 8, i >> 3] as const),
  images: 320,
}

/** How many steps each pixel's last colour stands off the image. */
const stepsOff = (colours: number[][][]) =>
  colours.at(-1)!.map((colour) => Math.abs(colour[0] - IMAGE[0]) / STEP)

const SHIPPED = taaResolveShader()

test('a still history a few steps of its format off a still image reaches it: each image draws anew', () => {
  const off = stepsOff(runImages(RUN, SHIPPED).colours)
  assert.ok(off.filter((steps) => steps > 0).length <= 1, `steps off the image: ${off.join(' ')}`)
})

test('drawn by the rank among eight, the same history stops short of the image for good', () => {
  const ranked = SHIPPED.replace(
    'frameRandom(hp,view.draws.x)',
    'frameRandom(hp,u32(view.jitter.w))',
  )
  assert.notEqual(ranked, SHIPPED, 'the draw the update makes')
  const off = stepsOff(runImages(RUN, ranked).colours)
  assert.ok(off.filter((steps) => steps >= 1).length >= 4, `steps off the image: ${off.join(' ')}`)
})
