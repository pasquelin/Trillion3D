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
import type { cost, longTurn, turn } from './waterTurnPage.ts'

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

type Returns = PageProofResult & Awaited<ReturnType<typeof longTurn>>
const mean = (values: readonly number[]) => values.reduce((sum, v) => sum + v, 0) / values.length

/** How far each first image back is from the one held after it: `tone`, its mean against that one's, a share of it; `grain`, the mean
 *  distance of a channel, in levels of 255. */
const farOf = ({ returns }: Returns) =>
  returns.map(({ first, held }) => ({
    tone: mean(first) / mean(held) - 1,
    grain: mean(first.map((v, at) => Math.abs(v - held[at]!))),
  }))

/** The most the tone of the water may move in its first image back: a hundredth, the least contrast an eye tells two flat tones by. */
const MOST_TONE = 0.01
/** The most levels the grain may pass that of the same return to a volume made all along: the rounding of a channel, one. */
const MOST_GRAIN = 1

test('back after a long look away, the first image of the water is of the light it holds, as grained as if its volume had never rested', async () => {
  const rested = (await runPageProof(PAGE, 'waterTurn', 'longTurn')) as Returns
  assertSoundProof(rested)
  const kept = (await runPageProof(PAGE, 'waterTurn', 'longTurnKept')) as Returns
  assertSoundProof(kept)
  const far = { rested: farOf(rested), kept: farOf(kept) }
  const drawn = ({ returns }: Returns) => returns.map(({ away, volume }) => [away, volume])
  const tones = [rested, kept].map(({ returns, unlit }) => [mean(returns[0]!.held), mean(unlit)])
  console.log(JSON.stringify({ far, tones, rested: drawn(rested), kept: drawn(kept) }))
  assert.ok([...rested.returns, ...kept.returns].every(({ away }) => away > 8))
  assert.ok(
    rested.returns.every(({ volume }) => volume === 0),
    'at rest',
  )
  assert.ok(
    kept.returns.every(({ volume }) => volume === 1),
    'made all along',
  )
  const lit = mean(rested.returns[0]!.held) / mean(rested.unlit) - 1
  assert.ok(lit > 10 * MOST_TONE, `the volume lights the water: ${lit} of its tone`)
  const worst = (key: 'tone' | 'grain', of = far.rested) =>
    of.reduce((most, one) => Math.max(most, Math.abs(one[key])), 0)
  assert.ok(worst('tone') <= MOST_TONE, `${worst('tone')} of its tone`)
  assert.ok(worst('grain') <= worst('grain', far.kept) + MOST_GRAIN, `${worst('grain')} levels`)
})

const middle = (values: number[]) => values.toSorted((a, b) => a - b)[values.length >> 1]!

/** The most the middle of `values` strays from its true place by noise alone: three times the standard error of a median, over rounds
 *  enough that this is less than twice it was over nine. The spread is read off the median distance to the middle, which a round the
 *  machine disturbed does not widen. Never less than `step`, the grid the clock's times lie on: rounds that all read the same say no more
 *  than that the difference is under one step of it. */
function strayOf(values: number[], step: number) {
  const centre = middle(values),
    spread = 1.4826 * middle(values.map((value) => Math.abs(value - centre)))
  return Math.max(step, (3 * 1.2533 * spread) / Math.sqrt(values.length))
}

/** The most a run may stray and still say anything, in milliseconds: past it the machine was too busy to measure. */
const MOST_STRAY = 0.4

test('out of view, the water has the image encode the passes of the scene without it, one for one, in a time no longer than the measure tells', async () => {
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
