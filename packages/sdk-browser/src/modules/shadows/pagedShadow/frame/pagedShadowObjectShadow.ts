import { objectShadowHoldKey } from '../../../../lighting/shadows/perObject/objectShadowHold.ts'
import type { ObjectShadowFrame } from '../../perObject/objectShadowFrame.ts'
import { projectedLightRect } from '../projection/perLightScissor.ts'
import { PER_LIGHT_MASK_FORMAT } from '../../../../lighting/shadows/pagedShadow/projection/maskFormat.ts'
import type { PagedShadowProjectionLight } from '../projection/projectionPass.ts'
import { sunCount } from '../../../../lighting/shadows/pagedShadow/projection/projectionView.ts'
import type { MaskContributor } from './maskContributors.ts'
import type { PagedShadowFrame } from './pagedShadowProject.ts'
import { frameRecord } from '../../../../frame/frameRecord.ts'

/** The format of the capsule layers the one-pass projection reads (`capsuleLocalLayers`): a layer holds the square root of a light's share. */
const LAYER_FORMAT: GPUTextureFormat = 'r8unorm'

const lightRect = new Int32Array(4)

/** The frame whose subjects the contributor reads back, set by `objectShadowContributor`; let go at
 *  a session's close. */
const given = frameRecord({ current: undefined as ObjectShadowFrame | undefined })

/**
 * The translucent object shadows of the local lights on the one-pass path, taken into the layers the projection reads where it packs a light's share, a
 * view each light of the frame (`capsuleLocalLayers`): each light's subjects are read back over the pixels the light reaches, the minimum of what the layer holds.
 */
function encodeOnePassLocalObjectShadows(
  frame: PagedShadowFrame,
  encoder: GPUCommandEncoder,
  translucent: ObjectShadowFrame,
  lights: readonly PagedShadowProjectionLight[],
  layers: readonly GPUTextureView[],
) {
  if (!translucent.drawn) return
  const [width, height] = frame.rt.gpu.targetSize
  for (let k = sunCount(lights); k < Math.min(lights.length, layers.length); k++) {
    const light = lights[k]!
    if (
      light.type === 'directional' ||
      !translucent.projector.lights.has(light.mapId) ||
      !projectedLightRect(
        lightRect,
        0,
        light.position,
        light.radius,
        frame.cam.view,
        frame.projection,
        frame.cam.perspective === 1,
        width,
        height,
      )
    )
      continue
    translucent.projector.local(
      encoder,
      light.mapId,
      layers[k]!,
      [lightRect[0]!, lightRect[1]!, lightRect[2]!, lightRect[3]!],
      LAYER_FORMAT,
    )
  }
}

/** The one contributor of the translucent object shadows: the projector of the frame it was last given, read back into the masks. Held, so a frame allocates none. */
const contributor: MaskContributor = {
  // A local light's subjects read back into its layer of the per-light mask.
  local(encoder, light, layer, rect) {
    if (given.current?.drawn && light.type !== 'directional')
      given.current.projector.local(encoder, light.mapId, layer, rect, PER_LIGHT_MASK_FORMAT)
  },
  onePassLayer(frame, encoder, lights, layers) {
    if (given.current)
      encodeOnePassLocalObjectShadows(frame, encoder, given.current, lights, layers)
  },
  // The suns' subjects read back into their layers of the suns' mask, once the suns' projection is encoded.
  sun(encoder, lights, suns, sunMask) {
    if (!given.current?.drawn) return
    for (let layer = 0; layer < suns; layer++)
      given.current.projector.sun(encoder, lights[layer]!.mapId, sunMask)
  },
  get holdKey() {
    return given.current ? objectShadowHoldKey(given.current) : 0
  },
}

/** The contributor of the translucent object shadows of `translucent`, to register with the projector. */
export function objectShadowContributor(translucent: ObjectShadowFrame): MaskContributor {
  given.current = translucent
  return contributor
}
