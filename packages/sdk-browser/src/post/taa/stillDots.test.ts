// A column of dots under a render texel stands still at any frame rate: a perforated cladding on a
// far tower, dark dots of a display pixel on a lit wall, one render texel apart down a column — the
// texture of a stand-in (no depth), or holes through the cladding (farther than it: the depth's
// witness finds no ridge in them) —, the camera standing while something moves elsewhere (the
// layers' word `(0, 0, 1, 3)`: no view settles), the analysis on the grid of 2 × 2 under a history
// twice the render's side (a render scale of a half), the level rejecting by the flicker. Each
// image through the shipped texts (`lineSeries`, `stillLine.fixture.ts`): the flicker measure over
// the band, its history kept image to image, a still quad settled where its swings recur
// (`flickerReadText`, `rejectionWgsl.ts`), the rejection, the history update. The dots lie half a
// render texel wide from 30.3, over the middle half of each texel's height: the jitter meets them at
// 9 of its 37 phases (the cycle's samples 1, 2, 10, 13, 22, 25, 28, 34 and 37), at most eight
// images apart.
// Law, from image `STEADY` to the end of the second cycle: no validity falls (nothing cuts the
// history at rest); no pixel moves by more than its share of a whole history an image
// (`wholeHistoryStep`); the dots never fade — their depth below the wall (the darkest pixel's) never
// under 0.8 of its depth at `STEADY` — and come back, deeper at the end than at `STEADY`.
// `STEADY`: the quads settle at the jitter's third swing at the dots, met at image 0, missed at 2,
// met again at 9, missed at 10 (two flickers, a swing and its return, `swingsRecur`), and their
// history takes back the 16 samples the band's law cut before (`historySampleLaws`): image 26. The
// dots erased before it come back at the pace of the history, which a still whole pixel's stretches
// to four histories (`stillReach`, 64 samples): slowly — run, a depth of 0.040 at image 26 for a
// mean of 0.087 over the window, rising. A depth asked of image 26 against the window's mean asked
// a convergence the history does not make that soon: the law's error, not the code's.
// Red before the cure: the replay of the rejection on the flicker history's own luma counted no
// swing, the quads never settled, the band's law cut the dots at the images that missed them: a
// validity fell at every such image. Mutants, each red here: in `flickerMeasureWgsl.ts` the still
// quad's luma the replayed one (`if(phased[r]){lumas[r]=…;continue;}` → nothing); its gradient the
// replay's (`if(phased[r]){g=…;history[r]=…;}` → nothing: one sign, no swing); in
// `rejectionWgsl.ts` the settling of the quads whose swings recur taken out
// (`settled[r]=settled[r]||(phased[r]&&swingsRecur(flick.count[r]));` → nothing).
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'
import { historySampleLaws } from './historyWgsl.ts'
import { lineSeries, phasesOf, WALL, WIRE } from './stillLine.fixture.ts'
import { wholeHistoryStep } from './stillView.fixture.ts'

const STEP = 2
const PHASES = phasesOf(STEP)
/** Something moves elsewhere: surfaces may move apart, a still pixel's history reaching its most. */
const MOVING = [0, 0, 1, 3]
/** The history pixels of rows 2 and 3 — the dots' render row — over render texels 24 to 39, the
 *  first a wall's six texels from the dots. */
const PIXELS = [2, 3].flatMap((y) => Array.from({ length: 32 }, (_, i) => [48 + i, y] as const))
/** The dots' top and height in a render texel's height. */
const DOTS = [0.25, 0.5] as const
/** The image the quads settle at, the jitter's third swing at the dots (above). */
const SETTLED = 10
/** The first image the law holds at: the settled quads' history whole again. */
const STEADY = SETTLED + historySampleLaws(1).samples

/** How far below the wall (the lightest pixel) the darkest pixel stands, a share of the wall. */
const depthOf = (row: readonly number[]) => 1 - minOf(row) / maxOf(row)

/** The series: the dots of a texture, or holes, at a frame rate. */
const CASES: [string, boolean, number][] = [
  ['a texture’s dots at 15 images a second', false, 15],
  ['a texture’s dots at 30 images a second', false, 30],
  ['a texture’s dots at 60 images a second', false, 60],
  ['holes at 15 images a second', true, 15],
]

for (const [name, hole, rate] of CASES) {
  test(`a column of ${name} under a render texel stands still from image ${STEADY}: no validity falls, no pixel moves by more than its share of a whole history an image, the dots never fade and come back`, () => {
    const { steps, drops, colours } = lineSeries({
      step: STEP,
      lines: [30.3],
      width: 0.5,
      witness: hole,
      images: 2 * PHASES,
      pixels: PIXELS,
      layers: MOVING,
      dots: DOTS,
      hole,
      frameMs: 1000 / rate,
    })
    const most = wholeHistoryStep(WALL, WIRE)
    // `steps[k]` and `drops[k]` are image k + 1's.
    steps.slice(STEADY - 1).forEach((step, k) => {
      assert.ok(step <= most, `image ${STEADY + k}: a pixel moved by ${step}, at most ${most}`)
    })
    drops.slice(STEADY - 1).forEach((drop, k) => {
      assert.ok(drop <= 0, `image ${STEADY + k}: a validity fell by ${drop}`)
    })
    const depths = colours.slice(STEADY).map(depthOf)
    depths.forEach((depth, k) => {
      assert.ok(depth >= 0.8 * depths[0], `image ${STEADY + k}: the dots ${depth} below the wall`)
    })
    assert.ok(depths.at(-1)! > depths[0], `the dots come back: ${depths[0]}, then ${depths.at(-1)}`)
  })
}
