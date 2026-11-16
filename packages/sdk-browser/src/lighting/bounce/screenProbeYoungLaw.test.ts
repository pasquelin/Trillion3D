// The screen probes' young history's law (`youngWgsl.ts`, `youngHistory.ts`): the footprint a count gives — its radius, its taps, its
// half angle and how young it is — and the one law's pieces, the weighted tonemap, the fade, the reach, the taps and the edge weight.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { youngShader } from '../../modules/bounce/screen/youngWgsl.ts'
import * as law from '../../../../math/src/wgsl/youngHistory.ts'
import { LONGEST } from './temporalPixel.fixture.ts'
import { near } from './screenProbeYoung.fixture.ts'

test('the footprint’s law: the probe tile over √(frames + 1), sixteen taps over frames + 1 from four, a half angle from a radian, faded out at eight frames', () => {
  const { spYoungFootprint } = shaderRun<{
    spYoungFootprint: (frames: number) => {
      radius: number
      taps: number
      halfAngle: number
      young: number
    }
  }>(youngShader(true), ['spYoungFootprint'], {
    sp: { size: [64, 64, 16, 0], counts: [LONGEST, 0, 0, 0] },
  })
  const law = [0, 1, 3, 7, 8, 10].map((n) => spYoungFootprint(n))
  assert.deepEqual(
    law.map((f) => f.taps),
    [16, 8, 4, 4, 4, 4],
  )
  law.forEach((f, i) =>
    near(f.radius, 16 / Math.sqrt([0, 1, 3, 7, 8, 10][i] + 1), `radius ${i}`, 1e-6),
  )
  near(law[0].halfAngle, 1, 'a radian with no frame', 1e-6)
  near(law[5].halfAngle, 0.35, '0.35 for the longest', 1e-6)
  assert.deepEqual(
    law.map((f) => f.young),
    [1, 7 / 8, 5 / 8, 1 / 8, 0, 0],
  )
  // A history held to fewer frames than eight is settled at its longest.
  const short = shaderRun<{ spYoungFootprint: (frames: number) => { young: number } }>(
    youngShader(true),
    ['spYoungFootprint'],
    { sp: { size: [64, 64, 16, 0], counts: [4, 0, 0, 0] } },
  )
  assert.equal(short.spYoungFootprint(4).young, 0)
})

test('the young history’s one law: the weighted tonemap and back, the fade, the reach and the taps by the count, the edge weight', () => {
  const run = shaderRun<{
    weightedTonemap: (c: number[], heavy: number) => number[]
    weightedUntonemap: (c: number[], heavy: number) => number[]
    youngShare: (frames: number, settled: number) => number
    youngRadius: (tile: number, frames: number) => number
    youngTaps: (most: number, least: number, frames: number) => number
    edgeWeight: (scale: number, away: number, across: number) => number
  }>(wgslModule(...Object.values(law)), Object.keys(law), {})
  near(run.weightedTonemap([1, 1, 1], 2)[0], 1 / 3, 'c / (1 + heavy · L)', 1e-6)
  near(run.weightedUntonemap([1 / 3, 1 / 3, 1 / 3], 2)[0], 1, 'and back', 1e-5)
  near(run.weightedUntonemap([1, 1, 1], 1)[0], 1e4, 'held off the pole, at a ten-thousandth', 1)
  assert.deepEqual(
    [0, 2, 8, 10].map((n) => run.youngShare(n, 8)),
    [1, 0.75, 0, 0],
  )
  near(run.youngRadius(16, 3), 8, 'the tile over √(n + 1)', 1e-6)
  assert.deepEqual(
    [0, 1, 3, 7].map((n) => run.youngTaps(16, 4, n)),
    [16, 8, 4, 4],
  )
  near(run.edgeWeight(-5000, 0, 0.5), 0.25, 'on the plane: the agreement squared', 1e-6)
  near(run.edgeWeight(-5000, 0.01, 1), Math.SQRT1_2, '2^(scale · away²)', 1e-6)
})
