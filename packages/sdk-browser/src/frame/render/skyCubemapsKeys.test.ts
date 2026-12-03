// The captures of a sky light asked again by the lower hemisphere's colour and coverage: the key of a
// specified cubemap's capture, and the look at a captured scene.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  cubemapKey,
  lookAtScene,
  newSceneCaptureState,
  type SkyLightInputs,
  type SkyLightTargets,
} from '../../modules/sky/kit.fixture.ts'
import {
  DEFAULT_SKY_QUALITY,
  type SkyLightPart,
} from '../../../../sdk-core/src/modules/sky/engine.ts'
import { resolveSkyLight } from '../../../../sdk-core/src/modules/sky/kit.fixture.ts'
import { LIGHT } from './skyCubemaps.fixture.ts'

/** The inputs a capture is keyed by, of a light whose fields are `fields`. */
function inputs(fields: Record<string, unknown>) {
  const part: SkyLightPart = resolveSkyLight({ ...LIGHT, ...fields }, DEFAULT_SKY_QUALITY)
  return { part } as unknown as SkyLightInputs
}

test('a specified cubemap is captured again when its lower hemisphere’s colour or coverage changes', () => {
  const cube = {} as GPUTexture
  const targets = { width: 128 } as SkyLightTargets
  const key = (fields: Record<string, unknown>) => cubemapKey(cube, 0, targets, inputs(fields), 1)
  const base = key({})
  assert.deepEqual(key({}), base, 'the same light, the same key')
  assert.notDeepEqual(key({ lowerHemisphereCoverage: 0.4 }), base)
  assert.notDeepEqual(key({ lowerHemisphereColor: [0.2, 0, 0] }), base)
})

test('a captured scene is asked again when its lower hemisphere’s colour or coverage changes, not for its flag', () => {
  const look = (fields: Record<string, unknown>) =>
    lookAtScene(state, inputs({ sourceType: 'capturedScene', realTimeCapture: false, ...fields }))
  const state = newSceneCaptureState()
  assert.equal(look({}), true, 'the first look asks')
  state.due = false
  assert.equal(look({}), false, 'the same light asks nothing')
  assert.equal(look({ lowerHemisphereCoverage: 0.4 }), true)
  state.due = false
  assert.equal(look({ lowerHemisphereCoverage: 0.4, lowerHemisphereColor: [0.2, 0, 0] }), true)
  state.due = false
  assert.equal(look({ lowerHemisphereCoverage: 0.4, lowerHemisphereColor: [0.2, 0, 0] }), false)
})
