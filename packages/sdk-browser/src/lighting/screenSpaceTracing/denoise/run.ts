import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { noiseFrame } from '../../../frame/render/noiseFrame.ts'
import type { DenoiseRun } from './frame.ts'

/** The denoiser run of this image: its samples, its pre-convolutions and whether it accumulates over the images, numbered among the view's
 *  own images (`run.viewImages`): one another view drew between two of them leaves its history whole. */
export function denoiseRun(
  rt: WebgpuPagesRuntime,
  samples: number,
  preConvolution: number,
  temporal: boolean,
): DenoiseRun {
  const frame = rt.gpu.reflection!.frame
  return {
    samples,
    preConvolution,
    temporal,
    frame: rt.run.viewImages,
    cut: !!frame.historyCut,
    noiseFrame: noiseFrame(rt) % 8,
    exposure: frame.preExposure ?? 1,
  }
}
