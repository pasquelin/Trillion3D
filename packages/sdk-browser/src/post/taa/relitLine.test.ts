// A still thin line keeps its contrast when the light on the wall behind it changes evenly (#1598):
// the owner's cloud. A mover's indirect light moves over a wall by a few levels; the shading
// rejection finds every history of the wall outside the image's 3 × 3 and rejects it whole there;
// the history update then weighs the image alone, and a line under a render texel, which only the
// history holds whole (each image's samples miss it at most phases), is drawn as this image's samples
// show it: a whole render texel dark where they meet it, erased to the wall where they miss it — on
// the page most images miss it, so it reads erased —, its validity dropped, until its phases come
// back. The geometry stood still on every pixel: what changed is the light, which the history can
// take on (a factor of its colour, the same for the line and the wall), not a surface it must forget.
// The step-2 series (`lineSeries`, `stillLine.fixture.ts`; the layout of `quadLine.test.ts`): the
// line 0.22 of a render texel wide in quad 15's left texel, two cycles at rest, then the light on the
// wall and the line steps up or down by 2 % or 20 % and stays, beside the same run left at rest. On
// each of the eight images after the step the line's contrast (how far below the wall its darkest
// pixel stands, a share of the wall) is within 5 % of the run at rest's at the same image — the
// history still converges, so a cycle before is no measure of it —, and from the fourth image the
// wall holds its new light within a tenth of the step and the store's rounding.
import test from 'node:test'
import assert from 'node:assert/strict'
import { minOf } from '../../../../math/src/sequence/lists.ts'
import { lineSeries, type LineState, phasesOf, WALL } from './stillLine.fixture.ts'

const STEP = 2
const PHASES = phasesOf(STEP)
/** Something moves elsewhere: surfaces may move apart, a still pixel's history reaching its most. */
const MOVING = [0, 0, 1, 3]
/** The history pixels of row 3 over render texels 24 to 39, the first a wall's six texels away. */
const PIXELS = Array.from({ length: 32 }, (_, i) => [48 + i, 3] as const)
/** The images after the step. */
const AFTER = 8

const run = (images: number, light?: (image: number) => number, start?: LineState) =>
  lineSeries({
    step: STEP,
    lines: [30.3],
    width: 0.22,
    witness: true,
    images,
    pixels: PIXELS,
    layers: MOVING,
    light,
    start,
  })

/** How far below the wall (the first pixel) the line's darkest pixel stands, a share of the wall. */
const contrastOf = (row: readonly number[]) => 1 - minOf(row) / row[0]

/** Two cycles at rest, then the same run at rest on. */
const rest = run(2 * PHASES)
const still = run(AFTER, undefined, rest.state)

for (const gain of [1.02, 1.2, 0.98, 0.8]) {
  test(`a still line keeps its contrast when the light on the wall behind it steps by ${Math.round((gain - 1) * 100)} %, and the wall takes the new light within four images`, () => {
    const { colours } = run(AFTER, () => gain, rest.state)
    colours.forEach((row, i) => {
      const contrast = contrastOf(row),
        atRest = contrastOf(still.colours[i])
      assert.ok(
        Math.abs(contrast - atRest) <= 0.05 * atRest,
        `image ${i} after the step: the line's contrast ${contrast}, at rest ${atRest}`,
      )
    })
    colours.slice(4).forEach((row, i) => {
      const off = Math.abs(row[0] - gain * WALL)
      const allowed = 0.1 * Math.abs(gain - 1) * WALL + 2 ** -10
      assert.ok(
        off <= allowed,
        `image ${i + 4} after the step: the wall ${off} off, at most ${allowed}`,
      )
    })
  })
}
