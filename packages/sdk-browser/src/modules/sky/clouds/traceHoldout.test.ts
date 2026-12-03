// The cloud trace's alpha holdout: the coverage it writes, the image it writes only for a key that asks, and the composition that reads it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { cloudSetupOf } from './cloudModes.ts'
import { composeProgram } from './composeWgsl.ts'
import { cloudTraceProgram } from './traceWgsl.ts'
import { cloudTraceKeyText } from './traceExtraLayout.ts'
import { KEY, QUALITY } from './trace.fixture.ts'

/** The coverage the trace writes for the alpha holdout, of a ray that let `through` of its light by (the three channels), with the
 *  haze letting `air` and the fog `fog` through, the clouds holding out or not, and the haze and the fog holding out or not. */
function holdoutRun(
  through: number,
  air: number,
  fog: number,
  holds: { cloud: boolean; haze: boolean; fog: boolean },
) {
  const { cloudHoldout } = shaderRun<{
    cloudHoldout: (a: object, depth: number, dir: number[], pixel: number[]) => number
  }>(cloudTraceProgram({ ...KEY, holdout: true }), ['cloudHoldout'], {
    cloudTrace: { local: [0, holds.cloud ? 1 : 0, 0, 1] },
    frame: { hidden: [0, holds.haze ? 1 : 0, 0, 0] },
    cloudOrigin: [0, 0, 0],
    CLOUD_CM_TO_M: 0.01,
    cloudAir: () => [0, 0, 0, air],
    fogOverNoHaze: () => [0, 0, 0, fog],
    fogHoldout: () => holds.fog,
  })
  return cloudHoldout({ transmittance: [through, through, through] }, 1, [1, 0, 0], [0, 0])
}

test('the trace writes the alpha holdout’s coverage: the clouds’ own let through the haze and the fog, the haze’s and the fog’s behind', () => {
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`)
  const none = { cloud: false, haze: false, fog: false }
  near(holdoutRun(0.25, 0.5, 0.5, { ...none, cloud: true }), 0.75 * 0.5 * 0.5)
  near(holdoutRun(0.25, 0.5, 0.5, none), 0)
  // The haze that holds out: its coverage of the cloud's, then the fog in front of it lets it through.
  near(holdoutRun(0.25, 0.5, 0.5, { ...none, haze: true }), 0.75 * 0.5 * 0.5)
  // The fog that holds out: its coverage of the cloud's.
  near(holdoutRun(0.25, 1, 0.5, { ...none, fog: true }), 0.75 * 0.5)
  near(holdoutRun(1, 0.5, 0.5, { cloud: true, haze: true, fog: true }), 0)
})

test('the trace writes the holdout image only for a key that asks for it, and the composition reads it in place of the cloud colour', () => {
  assert.doesNotMatch(cloudTraceProgram(KEY), /holdoutOut|out\.holdout=cloudHoldout/)
  assert.match(
    cloudTraceProgram({ ...KEY, holdout: true }),
    /textureStore\(holdoutOut,id\.xy,vec4f\(traced\.holdout/,
  )
  assert.notEqual(cloudTraceKeyText(KEY), cloudTraceKeyText({ ...KEY, holdout: true }))
  const held = composeProgram(cloudSetupOf(QUALITY), true, true)
  assert.match(held, /return vec4f\(0\.0,0\.0,0\.0,cloud\.r\);/)
  assert.doesNotMatch(held, /holdoutAt/)
})
