// A still thin line keeps its contrast when the light on the wall behind it changes evenly (#1598):
// the owner's cloud. A mover's indirect light moves over a wall by a few levels; the shading
// rejection finds every history of the wall outside the image's 3 × 3 and rejects it whole there;
// the history update then weighs the image alone, and a line under a render texel, which only the
// history holds whole (each image's samples miss it at most phases), is erased to the wall inside
// the cloud until its phases come back. The geometry stood still on every pixel: what changed is
// the light, which the history can take on (a factor of its colour, the same for the line and the
// wall), not a surface it must forget.
// The step-2 series (`lineSeries`, `stillLine.fixture.ts`; the layout of `quadLine.test.ts`): the
// line 0.22 of a render texel wide in quad 15's left texel, two cycles at rest, then the light on
// the wall and the line steps by 2 % or 20 % and stays. On every image after the step, the line's
// contrast (how far below the wall its darkest pixel stands, a share of the wall) stays within 5 %
// of the range it held over the cycle before; from the fourth image after the step, the wall
// holds its new light within a tenth of the step and the store's rounding.
// Red on the shipped text: the rejection drops the line's history at the step.
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'
import { lineSeries, phasesOf, WALL } from './stillLine.fixture.ts'

const STEP = 2
const PHASES = phasesOf(STEP)
/** Something moves elsewhere: surfaces may move apart, a still pixel's history reaching its most. */
const MOVING = [0, 0, 1, 3]
/** The history pixels of row 3 over render texels 24 to 39, the first a wall's six texels away. */
const PIXELS = Array.from({ length: 32 }, (_, i) => [48 + i, 3] as const)
/** The image the light steps at: two cycles at rest. */
const STEPPED = 2 * PHASES

/** How far below the wall (the first pixel) the line's darkest pixel stands, a share of the wall. */
const contrastOf = (row: readonly number[]) => 1 - minOf(row) / row[0]

for (const gain of [1.02, 1.2]) {
  test(`a still line keeps its contrast when the light on the wall behind it steps by ${Math.round((gain - 1) * 100)} %, and the wall takes the new light within four images`, () => {
    const { colours } = lineSeries({
      step: STEP,
      from: 30.3,
      width: 0.22,
      witness: true,
      images: STEPPED + PHASES,
      pixels: PIXELS,
      layers: MOVING,
      light: (image) => (image < STEPPED ? 1 : gain),
    })
    const rest = colours.slice(STEPPED - PHASES, STEPPED).map(contrastOf)
    const least = minOf(rest),
      most = maxOf(rest)
    colours.slice(STEPPED).forEach((row, i) => {
      const contrast = contrastOf(row)
      assert.ok(
        contrast >= 0.95 * least && contrast <= 1.05 * most,
        `image ${i} after the step: the line's contrast ${contrast}, at rest ${least} to ${most}`,
      )
    })
    colours.slice(STEPPED + 4).forEach((row, i) => {
      const off = Math.abs(row[0] - gain * WALL)
      const allowed = 0.1 * (gain - 1) * WALL + 2 ** -10
      assert.ok(
        off <= allowed,
        `image ${i + 4} after the step: the wall ${off} off, at most ${allowed}`,
      )
    })
  })
}
