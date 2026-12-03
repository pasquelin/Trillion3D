import { SKY_LIGHT_READ_WORDS, writeSkyLightRead } from '../../modules/sky/read/engine.ts'
import { skyCode } from '../../modules/sky/engine.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { skyOcclusionUse } from '../../lighting/distanceField/ao/state.ts'
import { capturePreExposure } from './skyLightFog.ts'
import { skyLightColorScale, skyLightReady, skyLightStateOf } from './skyLightState.ts'

/**
 * The light's read uniform written for the view drawn now (`writeSkyLightRead`), after the capture's
 * step of the image, and again once the occlusion is drawn: the surface imprints and the bounce read its
 * light and cube words, the indirect pass the occlusion's (`mode`, `indirectPassWgsl.ts`). The words: the light's colour, black where the view's `skyLighting` override is off, the
 * cube of the ready capture, its last mip and the layer of it that is ready, and, for a real-time
 * capture, the inverse of the pre-exposure it is written with. Nothing while no cube is ready: the
 * programs read the stand-in.
 */
export function writeSkyLightParams(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const state = skyLightStateOf(rt)
  const ready = skyLightReady(state)
  if (!ready || !state.source) return
  const { skyLighting } = rt.views.active.overrides
  state.params ??= device.createBuffer({
    label: 'Trillion3D sky light read',
    size: SKY_LIGHT_READ_WORDS * 4,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  const words = writeSkyLightRead(
    state.uniform,
    state.source.part,
    ready.mips,
    skyLighting,
    // The ready cube's light carried to the backdrop's intensity of now (`readCaptured`).
    skyLightColorScale(state.source) * ready.scale,
    skyOcclusionUse(rt),
    { layer: ready.layer, blend: ready.blend },
    capturePreExposure(rt),
    // The sky's code's: none while it is absent, as no light is set then.
    skyCode()?.skyLightDiffuseTraced(rt) === true,
  )
  device.queue.writeBuffer(state.params, 0, words.buffer, words.byteOffset, words.byteLength)
}
