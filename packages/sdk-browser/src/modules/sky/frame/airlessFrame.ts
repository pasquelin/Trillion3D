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

/**
 * THE FRAME OF THE CLOUDS' AIR WHERE THE SCENE HAS NO ATMOSPHERE: the stand-in tables of such an
 * air (`airlessAirOf`) and its frame, written for this image — the eye over the planet the clouds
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
/** The image each runtime's frame was last written for. */
const written = new WeakMap<WebgpuPagesRuntime, number>()

/** The air of a scene with no atmosphere, its frame written for `cam`'s image over a planet of
 *  `planetRadiusKm` kilometres, once an image. */
export function writeAirlessFrame(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  cam: EngineCamera,
  planetRadiusKm: number,
): AirlessAir {
  const air = airlessAirOf(device)
  if (written.get(rt) === rt.run.frame) return air
  written.set(rt, rt.run.frame)
  const [width, height] = rt.gpu.targetSize
  invertMatrix4(inverse, viewProj)
  planet.planetRadius = planetRadiusKm
  extra.frameIndex = noiseFrame(rt)
  writeAirFrame(frame, cam, planet, viewProj, inverse, width, height, extra)
  device.queue.writeBuffer(air.frame, 0, frame)
  return air
}
