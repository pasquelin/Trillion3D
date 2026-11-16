// The screen probes' ask at a frame's entry (`askScreenProbes`) reads nothing of their store where
// the bounced image is gathered by the irradiance field or the reservoirs: their occlusion's kernel is
// asked as they encode, and only a session waking for the bounce's code asks it ahead.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { gatherRuntime } from '../gatherRuntime.fixture.ts'
import { askScreenProbes } from './frame.ts'

test('a bounced image the field or the reservoirs gather: the ask answers at once, no store made', () => {
  const { device } = fakeDevice()
  for (const finalGatherMethod of ['irradianceField', 'reservoirs']) {
    const rt = gatherRuntime(device, {
      finalGatherMethod,
      screenProbeSceneTraces: true,
      screenProbeHardwareRayTracing: true,
    })
    assert.equal(askScreenProbes(rt, device), true, `${finalGatherMethod}: nothing owed`)
    assert.equal(rt.bounce.screen, undefined, `${finalGatherMethod}: no store read`)
  }
})
