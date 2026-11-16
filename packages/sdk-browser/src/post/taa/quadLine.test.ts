// A still line under a render texel on the analysis grid of 2 × 2 (#1598), the grid the analysis
// runs on by default (`analysisStepOf`, the thin geometry detection off) and on the owner's page at
// every render scale, under a history twice the render's side (a page drawn at half the display's),
// on images where something moves elsewhere: the layers' word `(0, 0, 1, 3)` — surfaces may move
// apart, a still pixel's history reaching four whole histories (`stillReach`). Each image through the
// shipped texts (`lineSeries`, `stillLine.fixture.ts`): the witness of each render texel pooled by
// the most over the quad (`quadWord`), the image's colour and the history's at the quad's samples
// pooled as means of their light (`quadColor`, `phaseColorAt`), the words a render texel reads the
// grid's bilinear at its centre (`analysisAt`). A line 0.22 of a render texel wide (one millimetre at
// seven metres on the owner's chart, 0.45 of a display pixel), upright, over three cycles of the
// jitter, at four places of a quad: in its left texel, across its two texels, in its right texel,
// across into the next quad. By reading, the line darkens the history within the texel it lies in
// and the texel either side (the update's kernel reaches a texel and a half), which the witness
// covers (the ridge and the texels beside it), so the quads that hold a darker history are settled
// and the band's law cuts none of them. The twin with no witness is erased: the fixture sees the
// band's law at the step 2.
// Mutants, each red here, in `reprojectWgsl.ts`: `s/return max\(last,1u\)-1u;/return 0u;/` (no
// witness past its sighting),
// `s/fn stillWitnessed\(word:u32\)->bool\{return \(word>>\$\{WITNESS_SHIFT\}u\)!=0u;\}/fn stillWitnessed(word:u32)->bool{return false;}/`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { lineSeries, phasesOf, WALL, WIRE } from './stillLine.fixture.ts'
import { wholeHistoryStep } from './stillView.fixture.ts'

const STEP = 2
const PHASES = phasesOf(STEP)
/** Something moves elsewhere: surfaces may move apart, a still pixel's history reaching its most. */
const MOVING = [0, 0, 1, 3]
/** The history pixels of row 3 over render texels 24 to 39: quads 12 to 19. */
const PIXELS = Array.from({ length: 32 }, (_, i) => [48 + i, 3] as const)
/** The line's left side, in render texels: in quad 15's left texel, across its two, in its right
 *  texel, across into quad 16. */
const PLACES = [30.3, 30.85, 31.3, 31.85]
const WIDTH = 0.22

const series = (from: number, witness: boolean) =>
  lineSeries({
    step: STEP,
    from,
    width: WIDTH,
    witness,
    images: 3 * PHASES,
    pixels: PIXELS,
    layers: MOVING,
  })

for (const from of PLACES) {
  test(`a still line ${WIDTH} of a render texel wide from ${from}, witnessed, on the grid of 2 × 2 while something moves elsewhere: no validity falls over three cycles, and past the first no pixel moves by more than its share of a whole history an image`, () => {
    const { steps, drops } = series(from, true)
    const fallen = drops.findIndex((d) => d > 0)
    assert.equal(fallen, -1, `a validity fell by ${drops[fallen]} at the image ${fallen + 1}`)
    const largest = maxOf(steps.slice(PHASES))
    const most = wholeHistoryStep(WALL, WIRE)
    assert.ok(largest <= most, `an image moved a pixel by ${largest}, at most ${most}`)
  })
}

test('the same line on the grid of 2 × 2 with no witness is erased: the band’s law alone', () => {
  const { steps, drops } = series(PLACES[0], false)
  const past = maxOf(steps.slice(PHASES))
  assert.ok(maxOf(drops) > 0.5, `a validity fell by ${maxOf(drops)}`)
  assert.ok(past > wholeHistoryStep(WALL, WIRE), `a pixel moved past its share: ${past}`)
})
