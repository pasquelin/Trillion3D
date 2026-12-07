import { invertMatrix4 } from '../../../../../math/src/matrix/matrix4Inverse.ts'
import { airlessAirOf, type AirlessAir } from '../../../lighting/atmosphere/airless.ts'
import {
  airlessPlanet,
  FRAME_FLOATS,
  writeAirFrame,
  type AirlessPlanet,
} from '../../../lighting/atmosphere/frame.ts'
import type { EngineCamera } from '../../../camera/engineCamera.ts'
import { viewProj } from '../../../frame/backend/helpers.ts'
import { noiseFrame } from '../../../frame/render/noiseFrame.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import type { Written } from '../../../frame/frameRecord.ts'
import { uniformBuffer } from '../../../gpu/core/uniformBlock.ts'
import { retireOrDestroy } from '../../../gpu/core/frameRetire.ts'

/**
 * THE FRAME OF THE CLOUDS' AIR WHERE THE SCENE HAS NO ATMOSPHERE: the stand-in tables of such an
 * air (`airlessAirOf`, the device's) and its frame, the session's, written for this image — the eye over the planet the clouds
 * stand on (`airlessPlanet`, the clouds part's own radius), the image's matrices and size — as the
 * atmosphere's own frame is where there is one (`encodeAtmosphere`). The clouds' shadow maps and
 * the trace read it; the first of them to ask in an image writes it, the same words for the image
 * the others draw. The clouds read the pre-exposure from their own block, not from the frame's.
 */

const frame = new Float32Array(FRAME_FLOATS)
const inverse = new Float64Array(16)
/** The planet the frame is written over, its radius the clouds part's, and what the frame is
 *  written with past it: the image's noise index. Written in place at each image. */
const planet: Written<AirlessPlanet> = airlessPlanet(0)
const extra = { frameIndex: 0 }
/** The stand-in air with the frame of `FRAME_FLOATS` floats a session writes. */
export type FramedAirlessAir = AirlessAir & { readonly frame: GPUBuffer }

/** What each runtime keeps of the air with no atmosphere: the device it was made on, the air with
 *  its frame, and the image the frame was last written for. */
type Kept = { device: GPUDevice; air: FramedAirlessAir; written: number }
const kept = new WeakMap<WebgpuPagesRuntime, Kept>()

/** What `rt` keeps on `device`, made where it keeps none or kept it on another device. */
function keptOn(rt: WebgpuPagesRuntime, device: GPUDevice) {
  let state = kept.get(rt)
  if (state?.device === device) return state
  releaseAirlessFrame(rt)
  const frame = uniformBuffer(device, 'Trillion3D no air frame', FRAME_FLOATS * 4)
  kept.set(rt, (state = { device, air: { ...airlessAirOf(device), frame }, written: -1 }))
  return state
}

/** The frame `rt` wrote given back, retired with the image that may still name it: at the sky's
 *  stop and the session's close (`releaseSky`). The stand-in tables are the device's. */
export function releaseAirlessFrame(rt: WebgpuPagesRuntime) {
  const state = kept.get(rt)
  if (!state) return
  kept.delete(rt)
  retireOrDestroy(state.device, state.air.frame)
}

/** The air of a scene with no atmosphere, its frame written for `cam`'s image over a planet of
 *  `planetRadiusKm` kilometres, once an image. */
export function writeAirlessFrame(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  cam: EngineCamera,
  planetRadiusKm: number,
): FramedAirlessAir {
  const state = keptOn(rt, device),
    { air } = state
  if (state.written === rt.run.frame) return air
  state.written = rt.run.frame
  const [width, height] = rt.gpu.targetSize
  invertMatrix4(inverse, viewProj)
  planet.planetRadius = planetRadiusKm
  extra.frameIndex = noiseFrame(rt)
  writeAirFrame(frame, cam, planet, viewProj, inverse, width, height, extra)
  device.queue.writeBuffer(air.frame, 0, frame)
  return air
}
