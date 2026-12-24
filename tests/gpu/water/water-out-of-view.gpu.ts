// Thin water out of the view costs the image nothing and is whole in the first image it enters (`waterTurnPage.ts`): no pass of it
// encoded with the camera's back to it; the first image of a turn towards it, for a world that never showed it and for one that
// did, to the bit the image held after; and the passes of the view without it, those of the scene without water, one for one, in the
// GPU's time of them, within what the difference of two neighbour measures strays by.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import {
  assertSoundProof,
  runPageProof,
  type PageProofResult,
} from '../../kit/device/enginePageProof.ts'
import { gaps } from '../../kit/device/patternImage.ts'
import type { cost, turn } from './waterTurnPage.ts'

const PAGE = resolve(import.meta.dirname, 'waterTurnPage.ts')

test('a turn of the camera towards the water shows it whole in the first image it enters', async () => {
  const result = (await runPageProof(PAGE, 'waterTurn', 'turn')) as PageProofResult &
    Awaited<ReturnType<typeof turn>>
  assertSoundProof(result)
  const { first, held, back, without, away, entered } = result
  assert.equal(away, 0, 'no pass of the water behind the camera')
  assert.ok(entered > 0)
  assert.ok(gaps(without, held).texels > 0, 'the water shows')
  assert.deepEqual([first.images, back.images], [1, 1])
  assert.equal(gaps(first.pixels, held).texels, 0, 'never shown before')
  assert.equal(gaps(back.pixels, held).texels, 0, 'shown before')
})

const middle = (values: number[]) => values.toSorted((a, b) => a - b)[values.length >> 1]!

/** The most the middle of `values` strays from its true place by noise alone: four times the standard error of a median, so that some
 *  three runs in a thousand pass it, and never less than `step`, the grid of the clock they were read on, which equal rounds do not
 *  beat. The spread is read off the median distance to the middle, which a round the machine disturbed does not widen. */
function strayOf(values: number[], step: number) {
  const centre = middle(values),
    spread = 1.4826 * middle(values.map((value) => Math.abs(value - centre)))
  return Math.max(step, (4 * 1.2533 * spread) / Math.sqrt(values.length))
}

/** The most a run may stray and still say anything, in milliseconds: past it the machine was too busy to measure. */
const MOST_STRAY = 0.5

test('out of view, the water has the image encode no pass and takes no time of the GPU', async () => {
  const result = (await runPageProof(PAGE, 'waterTurn', 'cost')) as PageProofResult &
    Awaited<ReturnType<typeof cost>>
  assertSoundProof(result)
  const { withWater, without, passes, step } = result
  // The list first: no clock moves it.
  assert.ok(passes.without.length > 0)
  assert.deepEqual(passes.withWater, passes.without)
  // Round by round: the two measures of a round are neighbours, at one clock of the GPU, and what drifts over the run leaves their
  // difference alone.
  const extra = withWater.map((ms, round) => ms - without[round]!),
    stray = strayOf(extra, step)
  console.log(JSON.stringify({ withWater, without, extra: middle(extra), stray, step }))
  assert.ok(stray <= MOST_STRAY, `too noisy a run to tell: ${stray} ms`)
  // The hair past it is the sum of doubles.
  assert.ok(middle(extra) <= stray + 1e-9, `${middle(extra)} ms more, ${stray} allowed`)
})
