import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { taaPhaseCount } from '../../post/taa/frame.ts'
import { verifyImages } from './convergeRules.ts'

/** A tile was served or left pending within a whole round of the jitter. */
export const texturesVerifying = (rt: WebgpuPagesRuntime) =>
  !!rt.vis.textures?.counters.verifying(verifyImages(taaPhaseCount(rt)))

/** The feedback word the opaque resolve speaks by: every pixel at a barrier; else the image's own
 *  pixels, which name what is missing while the last tiles served are verified. A blended fragment
 *  keeps to its own read (`writeViewFrame`). */
export const imageFeedbackWord = (rt: WebgpuPagesRuntime) =>
  rt.vis.textures?.feedback.phaseWord(rt.run.textureConverging, texturesVerifying(rt)) ?? 0
