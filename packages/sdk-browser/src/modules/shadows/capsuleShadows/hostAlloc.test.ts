// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { trackSettings } from '../../../../../sdk-core/src/contracts/settingRules.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import type { EngineCamera } from '../../../camera/engineCamera.ts'
import type { VsmProjectionLight } from '../vsm/projection/projectionPass.ts'
import { capsuleLightMask, capsuleSkyShadows, encodeCapsuleSunMasks } from './host.ts'

// What the capsule shadows prepare for an image whose objects cast them — the casters listed, their
// shapes and light records written, the sky's pass and the lights' mask handed to the passes that
// call them back — is written into the session's records, nothing made: where each image filtered
// and summed the objects into new lists, made the shapes' ranges, a translation, a record's
// position, the frame's sources and a closure for the sky and for the lights.

const identity = () => new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])

/** A session whose cut holds one object casting both shadows from a sphere, its depth drawn and
 *  its flags made, its shadows on. */
function castingSession() {
  const { device } = fakeDevice()
  const placedSwitches = {
    castCapsuleDirectShadow: true,
    castCapsuleIndirectShadow: true,
    shadowCapsules: [{ bone: 'none', kind: 'sphere', center: [1, 0, 0], radius: 0.5 }],
    capsuleIndirectShadowMinVisibility: 0.1,
  }
  const node = { placedSwitches, matrixWorld: { elements: identity() } }
  const depth = {},
    views = [{}, {}, {}, {}, {}, {}]
  const rt = {
    context: trackSettings({}),
    layout: { selectionRoots: [{ pages: [{ drawSource: { node } }] }], ranksEpoch: 0 },
    vis: { gpuHiz: { depth: () => depth } },
    gpu: {
      device,
      surfaces: { views: () => views },
      targetSize: [64, 64],
      allocatedSize: [64, 64],
    },
    run: { depthDrawn: true, frame: 1, gate: {} },
    lights: {},
  } as unknown as WebgpuPagesRuntime
  const cam = {
    world: identity(),
    projection: identity(),
    near: 0.1,
    far: 100,
    perspective: 1,
  } as unknown as EngineCamera
  return { rt, cam, encoder: device.createCommandEncoder() }
}

const NO_LIGHTS: readonly VsmProjectionLight[] = []

test("an image's capsule shadows are prepared allocating nothing, the session's passes handed again", () => {
  const { rt, cam, encoder } = castingSession()
  const sky = capsuleSkyShadows(rt, cam),
    mask = capsuleLightMask(rt, cam)
  assert.ok(sky && mask, 'both shadows cast')
  assert.deepEqual([capsuleSkyShadows(rt, cam), capsuleLightMask(rt, cam)], [sky, mask])
  const sunMask = {} as GPUTextureView
  let other = 0
  const bytes = grown(() => {
    if (capsuleSkyShadows(rt, cam) !== sky || capsuleLightMask(rt, cam) !== mask) other++
    encodeCapsuleSunMasks(rt, cam, encoder, NO_LIGHTS, 0, sunMask)
  }, [capsuleSkyShadows, capsuleLightMask, encodeCapsuleSunMasks])
  assert.equal(other, 0, 'the same passes at every image')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})
