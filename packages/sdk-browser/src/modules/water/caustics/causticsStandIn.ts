import { oncePerSharedDevice } from '../../../gpu/core/deviceTenure.ts'
import { postSamplers } from '../../../gpu/core/postSamplers.ts'
import { standInBuffer, zeroImage } from '../../../gpu/core/standIns.ts'
import { arrayView } from '../../../gpu/core/textureViews.ts'
import type { WaterCausticsRead } from '../../../lighting/deferred/program.ts'
import {
  CAUSTIC_MAP_FLOATS,
  CAUSTIC_MAP_FORMAT,
  CAUSTIC_REACH_WORDS,
  CAUSTIC_VIEW_FLOATS,
} from './layout.ts'

/** What the sun's pass that holds the read of the caustics is given where the image drew none: uniforms of zeros, under whose water
 *  no point lies. Made once for a device, the first time such a program is bound. */
export const causticsStandIn = oncePerSharedDevice((device: GPUDevice): WaterCausticsRead => {
  const zeros = (name: string, words: number, usage: number) =>
    standInBuffer(device, `Trillion3D no caustics ${name}`, words * 4, usage)
  return {
    map: zeros('map', CAUSTIC_MAP_FLOATS, GPUBufferUsage.UNIFORM),
    view: zeros('view', CAUSTIC_VIEW_FLOATS, GPUBufferUsage.UNIFORM),
    reach: zeros('reach', CAUSTIC_REACH_WORDS, GPUBufferUsage.STORAGE),
    texture: arrayView(zeroImage(device, CAUSTIC_MAP_FORMAT)),
    sampler: postSamplers(device).mipped,
  }
})
