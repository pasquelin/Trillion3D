import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { PreExposure } from '../../post/exposure/pre.ts'
import type { TaaFrameState } from '../../post/taa/frameState.ts'
import type { LightShaftFrame } from './run.ts'

/** What the shafts' temporal pass takes of an image (`LightShaftFrame.temporal`), written in place
 *  by each (`shaftTemporal`). */
type FrameTemporal = NonNullable<LightShaftFrame['temporal']>
export type ShaftTemporal = { -readonly [K in keyof FrameTemporal]: FrameTemporal[K] }

/** What the shafts' temporal pass takes of the image, written into `out` (made by the first image
 *  that filters, `undefined` before): the temporal state, the camera, and the image's exposure — the
 *  one the CPU knows, read once (`PreExposure.exposure`), in both places that take it — with the
 *  pre-exposure the light was written by. None where the view keeps no temporal state. Allocation-free
 *  once `out` is made. */
export function shaftTemporal(
  temporal: { readonly frame: TaaFrameState } | undefined,
  camera: Pick<EngineCamera, 'viewProjection' | 'eye'>,
  pre: Pick<PreExposure, 'now' | 'exposure'>,
  out: ShaftTemporal | undefined,
): ShaftTemporal | undefined {
  if (!temporal?.frame.active) return undefined
  const state = temporal.frame
  if (!out)
    return { state, camera, applied: pre.exposure, pre: pre.now, frameExposure: pre.exposure }
  out.state = state
  out.camera = camera
  out.applied = pre.exposure
  out.pre = pre.now
  out.frameExposure = pre.exposure
  return out
}
