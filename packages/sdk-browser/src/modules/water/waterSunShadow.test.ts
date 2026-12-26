// The sun's shadow is read once for the water's surface and its volume (#1743): the walk of the lights keeps its read, which the volume's sun uses.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { blendShader } from '../../blend/shader.ts'
import { waterWgsl } from './waterStageWgsl.ts'

const SLICE = 3
const SHARE = 0.25

/** The water's sun after a walk that read the light of `slice` on a surface that was `facing` it: its shadow, and how many reads both made. */
function sunAfter({ slice = SLICE, facing = true, thin = false, casts = true }) {
  let reads = 0
  const sun = {
    params: [0, SLICE, 0, 0],
    directionCone: [0, -1, 0, 0],
    colorIntensity: [1, 1, 1, 1],
  }
  const run = shaderRun<{
    waterKeepSun: () => void
    shadowFactor: (
      slice: number,
      light: object,
      P: number[],
      N: number[],
      facing: boolean,
    ) => number
    waterSunOf: (P: number[], N: number[]) => { shadow: number }
  }>(blendShader({}, { water: waterWgsl({}) }), ['waterKeepSun', 'shadowFactor', 'waterSunOf'], {
    ...{ shadowKept: -1, shadowKeptSlice: -2 },
    directLights: { forwardRank: 1, items: [sun] },
    water: { modes: [0, 0, 0, 1] },
    shadowFactorRead: (...[, , , , toward]: unknown[]) => (toward ? (reads++, SHARE) : 0),
    ...{ castsShadow: () => casts, thinSurface: () => thin },
    ...{ lightPatternOf: () => 1, airTintOf: () => [1, 1, 1], lightStrength: () => 1 },
  })
  const [P, N] = [
    [0, 0, 0],
    [0, 1, 0],
  ]
  run.waterKeepSun()
  run.shadowFactor(slice, sun, P, N, facing)
  return { shadow: run.waterSunOf(P, N).shadow, reads }
}

test('the volume is lit through the shadow the surface read, by that one read', () => {
  assert.deepEqual(sunAfter({}), { shadow: SHARE, reads: 1 })
})

test('the volume reads the sun’s shadow itself where the walk read none it can use', () => {
  assert.deepEqual(
    sunAfter({ facing: false }),
    { shadow: SHARE, reads: 1 },
    'a surface facing away',
  )
  assert.deepEqual(sunAfter({ slice: SLICE + 1 }), { shadow: SHARE, reads: 2 }, 'another light')
  assert.deepEqual(sunAfter({ thin: true }), { shadow: SHARE, reads: 2 }, 'a thin surface')
})

test('a sun that casts no shadow lights the volume whole', () => {
  assert.equal(sunAfter({ casts: false }).shadow, 1)
})
