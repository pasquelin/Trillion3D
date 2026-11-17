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
// across into the next quad — two lines a series, thirteen grid texels apart, past the reach of the
// measure's chain of 3 × 3 operators (six) and of the history update's words (one), each within the
// band's written columns. By reading, a line darkens the history within the texel it lies in and
// the texel either side (the update's kernel reaches a texel and a half), which the witness covers
// (the ridge and the texels beside it), so the quads that hold a darker history are settled and the
// band's law cuts none of them. The twin with no witness loses its validity: the fixture sees the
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
/** The history pixels of row 3 over the render texels six before a line's quad to eight after it. */
const around = (quad: number) =>
  Array.from({ length: 32 }, (_, i) => [4 * quad - 12 + i, 3] as const)
/** The lines' left sides, in render texels, two a series: in quad 9's left texel and across quad
 *  22's two texels; in quad 9's right texel and across from quad 22 into quad 23. */
const SERIES = [
  [18.3, 44.85],
  [19.3, 45.85],
]
const WIDTH = 0.22

const series = (lines: readonly number[], witness: boolean) =>
  lineSeries({
    step: STEP,
    lines,
    width: WIDTH,
    witness,
    images: 3 * PHASES,
    pixels: lines.flatMap((from) => around(Math.floor(from / STEP))),
    layers: MOVING,
  })

for (const lines of SERIES) {
  test(`still lines ${WIDTH} of a render texel wide from ${lines.join(' and ')}, witnessed, on the grid of 2 × 2 while something moves elsewhere: no validity falls over three cycles, and past the first no pixel moves by more than its share of a whole history an image`, () => {
    const { steps, drops } = series(lines, true)
    const fallen = drops.findIndex((d) => d > 0)
    assert.equal(fallen, -1, `a validity fell by ${drops[fallen]} at the image ${fallen + 1}`)
    const largest = maxOf(steps.slice(PHASES))
    const most = wholeHistoryStep(WALL, WIRE)
    assert.ok(largest <= most, `an image moved a pixel by ${largest}, at most ${most}`)
  })
}

// The witnessed series' twin, the same line over the same images, no grid texel settled: what every
// mutant of the witness above makes of it, the band's law cutting the line on the images whose
// jitter misses it. A line 0.22 of a texel wide is met by about a fifth of the phases, so it is cut
// several times a cycle, each time before its history darkened far: the validity falls (to an eighth
// and the image's share, `rejectedValidityDrop`, where the grid texels the bilinear words read were
// all cut), which the witnessed series refuses outright; its pixels need not step past a share. A
// fall of more than a quarter of a whole history is the cut's, never a store's rounding (a code, a
// 255th).
test('the same line on the grid of 2 × 2 with no witness loses its validity: the band’s law alone', () => {
  const { drops } = series(SERIES[0].slice(0, 1), false)
  assert.ok(maxOf(drops) > 0.25, `a validity fell by ${maxOf(drops)}`)
})
