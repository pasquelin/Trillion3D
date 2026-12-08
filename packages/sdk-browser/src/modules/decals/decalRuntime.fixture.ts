// A frame of the decals on the tests' device, its runtime faked as the decals read it: a 4×4 view
// looking down -z over [-10, 10]² — its one view, the device, the surfaces' colour layers, the depth
// and the lit image, where `targets` leaves them made —, the scene's decals `store`, the view's `diagnostic`, and the decals
// module's word on them (`gate`) where one is given. For the decals' frame tests
// (`decalFrame.test.ts`) and their row's (`decalsWanted.test.ts`).
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { SceneDecalStore } from '../../../../sdk-core/src/scene/decal/store.ts'
import { viewProj } from '../../frame/backend/helpers.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { SlotGate } from '../../session/world/worldModules.ts'
import { encodeDecalEmission, encodeDecals } from './decalFrame.ts'
import { translationList } from '../../../../math/src/matrix/matrix4.fixture.ts'

/** What a frame of the decals is drawn under besides its decals. */
type Under = { diagnostic?: string; targets?: boolean; gate?: SlotGate }

/** A frame of `store` on the tests' device: its runtime, its camera and its device's records. */
export function decalRuntime(
  store: SceneDecalStore | undefined,
  { diagnostic = 'beauty', targets = true, gate }: Under = {},
) {
  const made = fakeDevice()
  const usage = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
  const colours = made.device.createTexture({ size: [4, 4, 4], format: 'rgba16float', usage })
  const depth = made.device.createTexture({ size: [4, 4], format: 'depth32float', usage })
  const lit = made.device.createTexture({ size: [4, 4], format: 'rgba16float', usage })
  const view = {}
  const rt = {
    context: { sceneDecals: store, decalsGate: gate },
    views: { active: view, main: view, persistent: [] },
    gpu: {
      device: made.device,
      surfaces: targets ? { colours } : undefined,
      depthView: targets ? depth.createView() : undefined,
      hdrView: lit.createView(),
      targetSize: [4, 4],
      displaySize: [4, 4],
    },
    run: { diagnostic, graphClocks: { time: 0, realTime: 0 }, frame: 1 },
    vis: { mapLayer: new Map() },
  } as unknown as WebgpuPagesRuntime
  const cam = { eye: new Float64Array([0, 0, 10]), viewPoint: new Float64Array([0, 0, 1, 0]) }
  // An orthographic view of [-10, 10]², looking down -z.
  viewProj.set([0.1, 0, 0, 0, 0, 0.1, 0, 0, 0, 0, 0.01, 0, 0, 0, 0.5, 1])
  return { ...made, rt, cam: cam as unknown as EngineCamera }
}

/** What a frame's image draws with: its device, its runtime and its camera. */
type Frame = Pick<ReturnType<typeof decalRuntime>, 'device' | 'rt' | 'cam'>

/** The draws the decals of `frame` lay in an encoder of their own. */
export const decalsLaid = ({ device, rt, cam }: Frame) =>
  encodeDecals(rt, device, device.createCommandEncoder(), cam)

/** The draws an image of `frame` encodes: its decals laid, then their emission added. */
export function decalImage({ device, rt, cam }: Frame) {
  const encoder = device.createCommandEncoder()
  return encodeDecals(rt, device, encoder, cam) + encodeDecalEmission(rt, device, encoder)
}

/** A decal's place `x` metres along X. */
export { translationList as placed }

/** The compiles of the pipelines asked land. */
export const landed = () => new Promise((resolve) => setTimeout(resolve, 20))
