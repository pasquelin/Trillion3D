// The view probes' ask at a frame's entry (`askViewProbes`) reads nothing of their store where
// the bounced image is gathered by the diffuse grid or the reservoirs: their occlusion's kernel is
// asked as they encode, and only a session waking for the bounce's code asks it ahead. The scene trace
// the reservoirs' rays are cast through is kept ahead of the image that wakes it (`reservoirsTraced`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { reservoirsTraced } from '../../../lighting/bounce/screen/cast.ts'
import { gatherRuntime } from '../gatherRuntime.fixture.ts'
import { askViewProbes } from './frame.ts'

test('a bounced image the field or the reservoirs gather: the ask answers at once, no store made', () => {
  const { device } = fakeDevice()
  for (const finalGatherAlgorithm of ['diffuseGrid', 'reservoirs']) {
    const rt = gatherRuntime(device, {
      finalGatherAlgorithm,
      viewProbeSceneTraces: true,
      viewProbeHardwareRayTracing: true,
    })
    assert.equal(askViewProbes(rt, device), true, `${finalGatherAlgorithm}: nothing owed`)
    assert.equal(rt.bounce.screen, undefined, `${finalGatherAlgorithm}: no store read`)
  }
})

test("the reservoirs' scene trace kept while the session wakes for the bounce's code, none for a bounce off", () => {
  const { device } = fakeDevice()
  const rt = gatherRuntime(
    device,
    {
      finalGatherAlgorithm: 'reservoirs',
      viewProbeSceneTraces: true,
      viewProbeHardwareRayTracing: true,
    },
    false,
  )
  assert.equal(reservoirsTraced(rt), false, 'the bounce off: none')
  rt.bounce.waking = true
  assert.equal(
    reservoirsTraced(rt),
    true,
    'waking for its code: kept ahead of the image that wakes it',
  )
})
