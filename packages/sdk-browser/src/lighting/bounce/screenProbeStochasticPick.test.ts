// The stochastic interpolation of the screen probes (`integrateWgsl.ts`): one probe of the four drawn by the pixel's blue noise, which
// the history averages over its images, but the four read where the fast update cuts that history and the four disagree; the four's
// spread, the noise of what the pixel reads, left for the temporal pass.

import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { integrateShader } from '../../modules/bounce/screen/integratePassWgsl.ts'

const code = integrateShader(1, 1, 0, [4, 2], false, false, 1, true)

/** Four probes of a 4 × 4 grid at the corners of the tile (0, 0), weighed `weights`; each one's luminance along the normal `light`, the
 *  share of its rays that move `moving`. */
const pick = (weights: number[], light: number[], moving: number[]) => {
  const atlas = [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ]
  const rank = (at: number[]) => atlas.findIndex((a) => a[0] === at[0] && a[1] === at[1])
  const run = shaderRun<{
    spProbesSpread: (picked: object, N: number[]) => number[]
    spReadsFour: (picked: object) => boolean
    spPickOne: (picked: object, pixel: number[]) => { atlas: number[][]; weights: number[] }
  }>(code, ['spProbesSpread', 'spReadsFour', 'spPickOne'], {
    sp: { grid: [4, 4, 0, 0], motion: [0.005, 10, 0.9, 0], frames: [0, 0, 0, 0] },
    // The probes' shares by index (`spIndexOf`: row by row of the grid).
    probeMoving: [moving[0], moving[1], 0, 0, moving[2], moving[3]],
    spProbeLuminance: (at: number[]) => light[rank(at)],
    blueNoiseScalar: () => 0.6,
  })
  const picked = { atlas, weights, valid: true }
  const spread = run.spProbesSpread(picked, [0, 1, 0])
  return { four: run.spReadsFour(picked), one: run.spPickOne(picked, [3, 3]), spread }
}

test('under the fast update the four probes are read, whatever they give: a pixel between dark probes under a car and lit ones, and four that agree', () => {
  const border = pick([0.5, 0.5, 0, 0], [0.2, 1, 0, 0], [0.5, 0.5, 0, 0])
  assert.equal(border.four, true, 'their light 0.2 and 1: a speckle of either where one is drawn')
  // Within an eighth of each other (#1598): drawn, a grain of that eighth over the road round a moving car, its history too short to average it.
  assert.equal(
    pick([0.5, 0.5, 0, 0], [1, 1.05, 0, 0], [0.5, 0.5, 0, 0]).four,
    true,
    'within an eighth',
  )
})

test('one probe is drawn where the history averages the draw: nothing moves, or under the fast update’s threshold', () => {
  assert.equal(
    pick([0.5, 0.5, 0, 0], [0.2, 1, 0, 0], [0.004, 0.004, 0, 0]).four,
    false,
    'still: its images average the draw',
  )
  assert.equal(
    pick([0.5, 0.5, 0, 0], [1, 1.05, 0, 0], [0.004, 0.004, 0, 0]).four,
    false,
    'still, within an eighth',
  )
  // The fast update takes a fifth of its share for nothing: a moving share under 0.02 at the inverse fraction 10 cuts no history.
  assert.equal(
    pick([0.5, 0.5, 0, 0], [0.2, 1, 0, 0], [0.015, 0.015, 0, 0]).four,
    false,
    'under the fast update’s threshold',
  )
  assert.equal(pick([0.5, 0.5, 0, 0], [0.2, 1, 0, 0], [0.03, 0.03, 0, 0]).four, true, 'past it')
})

test('the draw is the one the interpolation always made: by the blue noise over the weights, weighed whole', () => {
  // 0.6 of the weights 0.25 each falls in the third probe.
  const { one } = pick([0.25, 0.25, 0.25, 0.25], [1, 1, 1, 1], [0, 0, 0, 0])
  assert.deepEqual(one.atlas, [
    [0, 1],
    [0, 1],
    [0, 1],
    [0, 1],
  ])
  assert.deepEqual(one.weights, [1, 0, 0, 0])
  assert.match(
    code,
    /let spread=spProbesSpread\(picked,s\.N\);\n if\(spFlag\(SP_FLAG_STOCHASTIC\)&&!spReadsFour\(picked\)\)\{picked=spPickOne\(picked,pixel\);\}/,
  )
})

test('the four probes’ spread is the noise of what the pixel reads, left beside its light for the temporal pass: none where one probe weighs', () => {
  // A dark probe and a lit one at a half each: a mean of 0.6, a deviation of 0.4, two thirds of the mean — what one drawn of them makes of an image.
  const border = pick([0.5, 0.5, 0, 0], [0.2, 1, 0, 0], [0, 0, 0, 0]).spread
  assert.ok(Math.abs(border[0]! - 0.6) < 1e-9 && Math.abs(border[1]! - 0.16) < 1e-9, `${border}`)
  assert.deepEqual(
    pick([1, 0, 0, 0], [0.7, 0.2, 0, 0], [0, 0, 0, 0]).spread,
    [0.7, 0],
    'one probe: no spread',
  )
  assert.match(
    code,
    /0u,0u,select\(sqrt\(spread\.y\)\/max\(spread\.x,1e-6\),-1\.0,picked\.estimated\)\);/,
  )
})
