// A still pixel's history keeps accumulating toward the mean of the jitter's cycle once it is whole,
// on an image where something moves under a view whose camera stood (`stillReach`,
// `TaaView.layers.w`): a wire thinner than a render pixel, seen at half the display's side under the
// jitter's 37 phases, moved its pixels by a few hundredths of its contrast at every well aligned image
// with a history of one — the shimmer of thin edges at a still view —, and moves them under two
// fifths of that with a reach of four (a quarter, by the weights), its mean over the cycle, so its
// sharpness, the same. What the reach
// does not reach is updated as it was, bit for bit, and the rejection keeps its share. The update
// runs in JavaScript from the shipped text (`stillView.fixture.ts`).
// Mutants, each red here:
// - `stillReach` returning one (`return 1.0`): the wire's swing stays a history of one's;
// - the history's validity not times the reach (`held*reach` → `held`), or the speed's clamp not
//   times it (`…,stable)*reach` → `…,stable)`): the same;
// - the validity not held to one (`min(…,1.0)` dropped): the stored validity is four;
// - no history whole asked (`*whole` dropped): a history still filling is not the one it was;
// - the slide not read (`let still=select(1.0,0.0,animated)`): a moving pixel is not the one it was;
// - the pixel animation not read (`animated` → `false` in `stillReach`): an animated pixel is not
//   the one it was;
// - the rejected weight times the reach (`prevMultiplier${S}(minRejection)*reach`): the image takes
//   less than the rejection's share.
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'
import { STILL_HISTORIES, STILL_SLIDE } from './historyWgsl.ts'
import { REPROJECT_BITS } from './reprojectWgsl.ts'
import { taaResolveShader } from './resolveWgsl.ts'
import {
  reprojectionWord,
  runImages,
  type HistoryFrame,
  type StillRun,
  type Texel,
} from './stillView.fixture.ts'

const BACKGROUND = [0.6, 0.6, 0.6, 1]
const WIRE = [0.03, 0.03, 0.03, 1]
const CONTRAST = BACKGROUND[0] - WIRE[0]
/** A vertical wire from render x 3.6 to 3.9: 0.6 of a history pixel, within history pixel 7. */
const wire = (x: number) => (x >= 3.6 && x < 3.9 ? WIRE : BACKGROUND)
/** The jitter's phases at half the display's side (`upscalePhases(8, 16)`). */
const CYCLE = 37
/** An image where something moves elsewhere (`z`) under a view that stood long (`w`, the reach whole). */
const MOVING_ELSEWHERE = [0, 0, 1, STILL_HISTORIES - 1]
/** The analysis keeping the history whole, its clamp lifted. */
const AGREES: Texel = [1, 1, 0, 0]
/** The history twice the render grid a side, 16 × 8 over 8 × 4; the pixels of row 3 around the wire. */
const BASE = {
  history: [16, 8],
  render: [8, 4],
  scene: wire,
  words: AGREES,
  colour: BACKGROUND,
  validity: 1,
  layers: MOVING_ELSEWHERE,
  pixels: Array.from({ length: 8 }, (_, i) => [4 + i, 3] as const),
} as const satisfies Partial<StillRun>

const SHIPPED = taaResolveShader()
/** The update as it was: one whole history, whatever stands. */
const ONE = { stillReach: () => 1 }

/** The history converged under a history of one: four cycles from a fresh start. */
let warmed: HistoryFrame | undefined
const warm = () =>
  (warmed ??= runImages({ ...BASE, fresh: true, images: 4 * CYCLE, stubs: ONE }, SHIPPED).last)
/** Eight cycles more from the converged history, the reach as the update holds it or one. */
const settled = (stubs?: Record<string, unknown>) =>
  runImages({ ...BASE, from: warm(), first: 4 * CYCLE, images: 8 * CYCLE, stubs }, SHIPPED)

/** Over the last `images` of `colours`, each pixel's largest change from an image to the next and
 *  its mean, in red. */
function measure(colours: Texel[][], images: number) {
  const tail = colours.slice(-images - 1)
  return BASE.pixels.map((_, p) => {
    let swing = 0,
      sum = 0
    for (let n = 1; n < tail.length; n++) {
      swing = Math.max(swing, Math.abs(tail[n][p][0] - tail[n - 1][p][0]))
      sum += tail[n][p][0]
    }
    return { swing, mean: sum / (tail.length - 1) }
  })
}
const mostSwing = (pixels: { swing: number }[]) => maxOf(pixels.map((p) => p.swing))

test("a still wire under the jitter settles: its pixels' swing two fifths of a history of one's at most, their means the same", () => {
  const one = measure(settled(ONE).colours, 3 * CYCLE)
  const run = settled()
  const four = measure(run.colours, 3 * CYCLE)
  // A history of one moves the wire's pixels by a few hundredths of its contrast an image.
  assert.ok(mostSwing(one) > 0.015 * CONTRAST, `a history of one: ${mostSwing(one)}`)
  assert.ok(
    mostSwing(four) < 0.4 * mostSwing(one),
    `a reach of four: ${mostSwing(four)}, one: ${mostSwing(one)}`,
  )
  // The wire is drawn as dark and as wide: each pixel's mean over three cycles is the history of
  // one's, the darkest well under the background.
  for (const [p, { mean }] of four.entries())
    assert.ok(Math.abs(mean - one[p].mean) < 0.04 * CONTRAST, `${p}: ${mean} ${one[p].mean}`)
  assert.ok(minOf(one.map((p) => p.mean)) < BACKGROUND[0] - 0.25 * CONTRAST)
  // The validity counts one whole history: a history that reaches further is whole.
  assert.ok(
    run.validities.flat().every((v) => v === 1),
    'validity one',
  )
})

test('a history the reach does not reach is updated as it was, bit for bit', () => {
  const from = warm(),
    first = 4 * CYCLE
  const cases: Record<string, StillRun> = {
    // Two slides an image: past the still pixel's slide.
    'a pixel moving two slides an image': {
      ...BASE,
      from,
      first,
      images: CYCLE,
      vector: [(4 * STILL_SLIDE) / BASE.history[0], 0],
    },
    'a still image, whose view is held once whole': {
      ...BASE,
      from,
      first,
      images: CYCLE,
      layers: [0, 0, 0, 0],
    },
    'a pixel animation': {
      ...BASE,
      from,
      first,
      images: CYCLE,
      word: reprojectionWord(1, REPROJECT_BITS.animated),
    },
    'a history still filling': { ...BASE, fresh: true, images: 24 },
  }
  for (const [name, run] of Object.entries(cases)) {
    const shipped = runImages(run, SHIPPED),
      before = runImages({ ...run, stubs: ONE }, SHIPPED)
    assert.deepEqual(shipped.colours, before.colours, `${name}: colours`)
    assert.deepEqual(shipped.validities, before.validities, `${name}: validities`)
  }
  // Still filling: no pixel's history in its last sample yet.
  const filling = runImages(cases['a history still filling'], SHIPPED)
  assert.ok(
    filling.validities.at(-1)!.every((v) => v < 15 / 16),
    'filling',
  )
})

test("a still pixel's history that reaches four takes the image at least by the rejection's share", () => {
  // Two colours of one tone weight (`R + 2G + B` alike): the share is the blend's.
  const history = [0.4, 0.1, 0.4, 1],
    image = [0.1, 0.4, 0.1, 1]
  const share = (blend: number, stubs?: Record<string, unknown>) => {
    const { colours } = runImages(
      {
        history: [8, 8],
        render: [8, 8],
        scene: () => image,
        words: [blend, 1, 0, 0],
        colour: history,
        validity: 1,
        layers: MOVING_ELSEWHERE,
        pixels: [[3, 3]],
        images: 1,
        stubs,
      },
      SHIPPED,
    )
    return (colours[0][0][0] - history[0]) / (image[0] - history[0])
  }
  for (const blend of [0.5, 0.9, 0.98])
    assert.ok(share(blend) > 1 - blend - 0.002, `blend ${blend}: ${share(blend)}`)
  // Kept whole, the image weighs a quarter of what it weighed in a history of one.
  assert.ok(share(1) < share(1, ONE) / 3, `${share(1)}, one: ${share(1, ONE)}`)
})
