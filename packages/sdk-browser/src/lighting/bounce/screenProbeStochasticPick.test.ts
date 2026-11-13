// The stochastic interpolation of the screen probes (`integrateWgsl.ts`): one probe of the four drawn by the pixel's blue noise, which
// the history averages over its images, but the four read where a mover stands near (the drawn probe's rays on moving surfaces) and the
// four disagree.

import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { integrateShader } from './screen/integratePassWgsl.ts'

const code = integrateShader(1, 1, 0, [4, 2], false, false, 1, true)

/** Four probes of a 4 × 4 grid at the corners of the tile (0, 0), weighed `weights`; each one's luminance along the normal `light`, the
 *  share of its rays that move `moving`; the blue noise 0.6 of the pixel draws the one its weights put there. */
const pick = (weights: number[], light: number[], moving: number[]) => {
  const atlas = [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ]
  const rank = (at: number[]) => atlas.findIndex((a) => a[0] === at[0] && a[1] === at[1])
  const run = shaderRun<{
    spReadsFour: (picked: object, one: object, N: number[]) => boolean
    spPickOne: (picked: object, pixel: number[]) => { atlas: number[][]; weights: number[] }
  }>(code, ['spReadsFour', 'spPickOne'], {
    sp: { grid: [4, 4, 0, 0], motion: [0.005, 10, 0.9, 0], frames: [0, 0, 0, 0] },
    // The probes' shares by index (`spIndexOf`: row by row of the grid).
    probeMoving: [moving[0], moving[1], 0, 0, moving[2], moving[3]],
    spProbeLuminance: (at: number[]) => light[rank(at)],
    blueNoiseScalar: () => 0.6,
  })
  const picked = { atlas, weights, valid: true }
  const one = run.spPickOne(picked, [3, 3])
  return { four: run.spReadsFour(picked, one, [0, 1, 0]), one }
}

test('near a mover the four probes are read where they disagree: a pixel between dark probes under a car and lit ones', () => {
  const border = pick([0.5, 0.5, 0, 0], [0.2, 1, 0, 0], [0.5, 0.5, 0, 0])
  assert.equal(border.four, true, 'their light 0.2 and 1: a speckle of either where one is drawn')
})

test('a still pixel reads the drawn probe’s share of moving rays alone: the others’ are never read where it moves none', () => {
  // The drawn probe (the second, 0.6 of the weights) sees nothing move; the first sees a car. Read by the four's shares, every pixel of
  // the stochastic level paid four reads more than its light's alpha takes.
  assert.equal(pick([0.5, 0.5, 0, 0], [0.2, 1, 0, 0], [0.5, 0.004, 0, 0]).four, false, 'the drawn probe still: one drawn')
  assert.equal(pick([0.5, 0.5, 0, 0], [0.2, 1, 0, 0], [0.004, 0.5, 0, 0]).four, true, 'the drawn probe sees the car: four read')
})

test('one probe is drawn where the history averages the draw — nothing moves — or where the four agree', () => {
  assert.equal(pick([0.5, 0.5, 0, 0], [0.2, 1, 0, 0], [0.004, 0.004, 0, 0]).four, false, 'still: its images average the draw')
  assert.equal(pick([0.5, 0.5, 0, 0], [1, 1.05, 0, 0], [0.5, 0.5, 0, 0]).four, false, 'within an eighth: the draw gives nothing')
  // The fast update takes a fifth of its share for nothing: a moving share under 0.02 at the inverse fraction 10 is no mover near.
  assert.equal(pick([0.5, 0.5, 0, 0], [0.2, 1, 0, 0], [0.015, 0.015, 0, 0]).four, false, 'under the fast update’s threshold')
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
    /if\(spFlag\(SP_FLAG_STOCHASTIC\)\)\{\n {2}let one=spPickOne\(picked,pixel\);\n {2}if\(!spReadsFour\(picked,one,s\.N\)\)\{picked=one;\}\n \}/,
  )
})
