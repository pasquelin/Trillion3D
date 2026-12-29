// A session whose cut holds one object casting both body shadows from a sphere, its depth drawn
// and its flags made, its shadows on: read by the host's tests (`hostAlloc.test.ts`,
// `capsuleImageEnd.test.ts`).
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { IDENTITY_MATRIX4 } from '../../../../../math/src/matrix/matrix4.ts'
import { trackSettings } from '../../../../../sdk-core/src/contracts/settingRules.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import type { EngineCamera } from '../../../camera/engineCamera.ts'

/** The session, its camera, an encoder, and `drawDepth`, which gives its image a depth of its own. */
export function castingSession() {
  const { device } = fakeDevice()
  const placedSwitches = {
    castCapsuleDirectShadow: true,
    castCapsuleIndirectShadow: true,
    shadowCapsules: [{ bone: 'none', kind: 'sphere', center: [1, 0, 0], radius: 0.5 }],
    capsuleIndirectShadowMinVisibility: 0.1,
  }
  const node = { placedSwitches, matrixWorld: { elements: IDENTITY_MATRIX4.slice() } }
  let depth: object = {}
  const views = [{}, {}, {}, {}, {}, {}]
  const rt = {
    context: trackSettings({}),
    layout: {
      selectionRoots: [{ pages: [{ drawSource: { node } }] }],
      ranksEpoch: 0,
      rootIndex: { revision: 0 },
    },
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
    world: IDENTITY_MATRIX4.slice(),
    projection: IDENTITY_MATRIX4.slice(),
    near: 0.1,
    far: 100,
    perspective: 1,
  } as unknown as EngineCamera
  /** The image's depth replaced by one of its own: the one before named by the session no more. */
  const drawDepth = () => void (depth = {})
  return { rt, cam, encoder: device.createCommandEncoder(), depth: () => depth, drawDepth }
}
