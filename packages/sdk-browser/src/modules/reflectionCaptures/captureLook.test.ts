// The captures' look (`ReflectionCaptures.due`) is done once for a run told and the version it
// leaves: a look that made the cube array again (`targetsFor` moves the version) is not done again
// by the next image of the same run, which finds the same captures due.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { REFLECTION_CAPTURE_RULES } from '../../../../sdk-core/src/contracts/reflectionCaptureOptions.ts'
import { resolveReflectionCapture } from '../../../../sdk-core/src/scene/reflectionCapture/contracts.ts'
import { gatedDevice } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { createReflectionCaptures } from './capture.ts'

test('a look that makes the cube array again is not done again by the next image of the same run', () => {
  const { device } = gatedDevice()
  const captures = createReflectionCaptures(device, {
    failed: () => {},
    landed: () => {},
    captured: () => {},
    due: () => {},
  })
  let looks = 0
  // Each look walks the captures' names once (`lookAtCaptures`): counted.
  const listed = new Proxy([resolveReflectionCapture({ id: 'hall' })], {
    get: (target, key, receiver) => {
      if (key === 'map') looks++
      return Reflect.get(target, key, receiver) as unknown
    },
  })
  const settings = resolveSettings(REFLECTION_CAPTURE_RULES, {})
  const run = { revision: 1, captures: listed, settings }
  captures.due(run)
  assert.equal(looks, 1, 'the first look makes the cube array')
  captures.due(run)
  captures.due(run)
  assert.equal(looks, 1, 'the same run, nothing made or lost: not looked at again')
  captures.dispose((held) => held.destroy())
})
