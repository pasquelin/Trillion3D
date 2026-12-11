// A scene whose lights cast contact shadows by the wavefront march (`contactShadowMethod` 1): a sun
// and three local lights at three distances, the shadows' code held as a stand-in that records the
// marches it is handed — for the tests of `encodeBendContactShadows`.
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { trackSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { families } from '../../session/host/families.ts'
import type { ShadowsCode } from '../../modules/shadows/engine.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'

const IDENTITY = Float64Array.from(IDENTITY_MATRIX4)

/** The lights, by id, and their ranks in the light buffer. */
const LIGHTS: Record<string, object> = {
  sun: { id: 'sun', kind: 'directional', castsShadow: true, direction: [0, -1, 0] },
  far: { id: 'far', kind: 'point', castsShadow: true, position: [0, 0, -20], range: 2 },
  near: { id: 'near', kind: 'point', castsShadow: true, position: [0, 0, -3], range: 2 },
  mid: { id: 'mid', kind: 'point', castsShadow: true, position: [0, 0, -8], range: 2 },
}
export const RANKS: Record<string, number> = { sun: 0, far: 1, near: 2, mid: 3 }

/** The session of the scene, `maxLights` marched at most, its camera and an encoder; `marched`
 *  lists the layers the stand-in code was handed, `hold` puts it in the shadows' family and `restore`
 *  gives the family back. */
export function bendScene(maxLights: number) {
  const { device } = fakeDevice()
  const views = Array.from({ length: 8 }, () => ({}) as GPUTextureView)
  const rt = {
    context: trackSettings({
      contactShadowMethod: 1,
      contactShadowMaxLights: maxLights,
      contactShadowOverrideLength: 1,
      contactShadowOverrideCastingIntensity: 1,
    }),
    lights: {
      store: {
        light: (id: string) => LIGHTS[id],
        slotOf: (id: string) => RANKS[id] ?? -1,
      },
      pagedShadow: {
        plan: {
          projected: [
            { id: 'far', kind: 'point' },
            {
              id: 'sun lane',
              kind: 'directional',
              clipmap: { light: LIGHTS.sun, lightDirection: [0, -1, 0] },
            },
            { id: 'near', kind: 'point' },
            { id: 'mid', kind: 'point' },
          ],
        },
      },
    },
    gpu: {
      device,
      surfaces: { views: () => views },
      depthView: {},
      deferred: {},
      targetSize: [64, 32],
    },
    // The frame gate the march's kernels swapped in tell as they land (`listSwapped`).
    run: { gate: { resourcesChanged() {} } },
  } as unknown as WebgpuPagesRuntime
  const cam = {
    viewProjection: IDENTITY,
    projection: IDENTITY,
    world: IDENTITY,
    viewPoint: new Float64Array(4),
    eye: [0, 0, 0],
    perspective: 1,
  } as unknown as EngineCamera
  const marched: number[] = []
  // The stages and the settings held, as the shadows' code holds its own (`bendPass.ts`): a fake
  // that made them at each call was the allocation measure's bytes.
  const stages: never[] = []
  const settings = { mode: 0, surfaceThickness: 0, fadeStart: 0, fadeLength: 1 }
  const code = {
    bendStages: () => stages,
    bendSettingsOf: () => settings,
    encodeBendContactShadow: (
      _device: GPUDevice,
      _encoder: GPUCommandEncoder,
      inputs: { layer: number },
    ) => (marched.push(inputs.layer), true),
  } as unknown as ShadowsCode
  const table = families as unknown as Record<'shadows', unknown>
  const family = families.shadows
  return {
    rt,
    cam,
    device,
    encoder: device.createCommandEncoder(),
    marched,
    hold: () => void (table.shadows = { ...family, held: () => code }),
    restore: () => void (table.shadows = family),
  }
}
