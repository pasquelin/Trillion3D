// The clouds' reconstruction carries a pixel into the last image by the camera's motion alone, so it reads no history for a ray
// behind the last eye (#1676): its last clip position has a w below zero, and its division by w mirrors it across the screen,
// onto another place's history (`lastPlace`). A ray in front of the eye reads its history as before. Run in JavaScript from the
// shipped text; the light shafts and the fog are held by `lighting/cameraHistoriesBehind.test.ts`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { BEHIND, Mat, STILL } from '../../../materials/texture/shaderRunMatrix.fixture.ts'
import { resolveSettings } from '../../../../../sdk-core/src/contracts/settingRules.ts'
import { SKY_QUALITY_RULES } from '../../../../../sdk-core/src/modules/sky/engine.ts'
import {
  DEPTH,
  PIXEL,
  SIDE,
  texture,
  type V,
} from '../../../lighting/screenSpaceTracing/screenSpaceRun.fixture.ts'
import { cloudSetupOf } from './cloudModes.ts'
import { reconstructProgram } from './reconstructWgsl.ts'

/** Whether the clouds' reconstruction reads the history for the pixel, the last view-projection `motion` and this one's
 *  inverse the identity. */
function cloudReads(motion: Mat) {
  const setup = cloudSetupOf(resolveSettings(SKY_QUALITY_RULES, {}))
  const { reproject } = shaderRun<{ reproject: (position: V) => { valid: boolean } }>(
    reconstructProgram(setup, true),
    ['reproject'],
    {
      view: {
        inverseViewProj: STILL,
        previousViewProj: motion,
        destination: [SIDE, SIDE, 1 / SIDE, 1 / SIDE],
        offset: [0, 0, 0, 0],
        depthTerms: [0, DEPTH, 0, 1],
        distances: [0, 0, 0, 0],
        traced: { coordRect: [0, 0, SIDE - 1, SIDE - 1], uvRect: [0, 0, 1, 1] },
      },
      tracedDepth: texture(() => [1, 1, 1, 1]),
    },
  )
  return reproject([PIXEL[0]! + 0.5, PIXEL[1]! + 0.5]).valid
}

test('the clouds read no history for a ray behind the last eye; in front of it, they do', () => {
  assert.equal(cloudReads(BEHIND), false)
  assert.equal(cloudReads(STILL), true)
})
