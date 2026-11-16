// A still line under a render texel is never erased while anything moves elsewhere (#1598). Two
// cycles of the jitter (74 images at half the display's side, 37 phases) of a dark upright line half
// a render texel wide on a lit wall — met by 19 of the 37 phases, at texel 14 alone —, the camera
// standing, the view never settled (`TaaView.draws.z` 0, as on every image where something moves
// elsewhere), the analysis on the render texels (the step 1), each image through the shipped texts
// (`lineSeries`, `stillLine.fixture.ts`). No validity ever falls, the first cycle's images
// included, and past the first cycle no pixel moves by more than its share of a whole history an
// image. The history update carries texel 14's sample into the history pixels up to a texel and a
// half from it, where texels 13 and 15 sample at some phases: within the first cycle, on an image
// whose jitter misses the line, the history's 3 × 3 at texels 13 to 15 was darker than the input
// everywhere and the witnessed texels lost their rejection and lift, the history held to the wall
// (red before the 5 × 5 history box of a settled texel, `holdText`: a validity fall of 0.85 at the
// image 31, more each cycle). The same series with no witness — its twin, what each mutant of the
// witness below makes of it — erases the line.
// Mutants, each red here: in `rejectionWgsl.ts`
// `s/settled\[r\]=phased\[r\]&&\(view\.draws\.z!=0u\|\|stillWitnessed\(word\[r\]\)\);/settled[r]=phased[r]\&\&view.draws.z!=0u;/`
// (`settledLift.test.ts` too),
// `s/if\(settled\[r\]\)\{historyBox\.lo\[r\]=wide\.first\.lo\[r\];historyBox\.hi\[r\]=wide\.second\.hi\[r\];\}//`
// (the 3 × 3 history box at a settled texel); in `reprojectWgsl.ts`
// `s/return max\(last,1u\)-1u;/return 0u;/` (none past its sighting),
// `s/fn stillWitnessed\(word:u32\)->bool\{return \(word>>\$\{WITNESS_SHIFT\}u\)!=0u;\}/fn stillWitnessed(word:u32)->bool{return false;}/`.
// A witness shorter than the line's gaps (`s/if\(ridge\)\{return min\(view\.draws\.w,255u\);\}/if(ridge){return 4u;}/`)
// is red in `reprojectKernel.test.ts`, which reads the phases the kernel writes at a sighting.
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { lineSeries, phasesOf, WALL, WIRE } from './stillLine.fixture.ts'
import { wholeHistoryStep } from './stillView.fixture.ts'

/** The history pixels of row 3 over render texels 12 to 17. */
const PIXELS = Array.from({ length: 12 }, (_, i) => [24 + i, 3] as const)

/** Two cycles of a line `width` wide from texel 14.3, at the step 1 of the analysis, its columns
 *  settled where witnessed (`witness`) or nowhere (`lineSeries`). */
const series = (width: number, witness: boolean) =>
  lineSeries({ step: 1, lines: [14.3], width, witness, images: 2 * phasesOf(1), pixels: PIXELS })

test('a still line under a render texel, witnessed, is never erased over two cycles of the jitter: no validity ever falls, and past the first cycle no pixel moves by more than its share of a whole history an image', () => {
  const most = wholeHistoryStep(WALL, WIRE)
  const { steps, drops } = series(0.5, true)
  const fallen = drops.findIndex((d) => d > 0)
  assert.equal(fallen, -1, `a validity fell by ${drops[fallen]} at the image ${fallen + 1}`)
  const largest = maxOf(steps.slice(phasesOf(1)))
  assert.ok(largest <= most, `an image moved a pixel by ${largest}, at most ${most}`)
})

// The witnessed series' twin, the same line over the same images, no column settled: what every
// mutant of the witness above makes of it. The band's law cuts the line on the images whose jitter
// misses it, its history held to the wall and its validity dropped. Over a cycle and four images
// (41) a quarter of a texel's line was not yet dark enough in the history for its cut to step past a
// share: the line half a texel wide is, within the first cycle.
test('the same line with no witness is erased: the band’s law alone', () => {
  const { steps, drops } = series(0.5, false)
  const past = maxOf(steps.slice(phasesOf(1)))
  assert.ok(maxOf(drops) > 0.5, `a validity fell by ${maxOf(drops)}`)
  assert.ok(past > wholeHistoryStep(WALL, WIRE), `a pixel moved past its share: ${past}`)
})
