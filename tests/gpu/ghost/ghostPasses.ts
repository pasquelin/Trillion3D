// What each chart's pass states it needs to forget (#1598), read from the engine's own code — never a
// number set for a chart: at rest, the images a history that followed a change takes to forget the
// view before it, read off the world's runtime as the hold reads it; in motion, the images past
// which a pixel the mover left holds none of it, from the way the pass drops such a pixel's
// history. A ghost proof asserts no signature in the wake past them.
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import { taaForgettingImages } from '../../../packages/sdk-browser/src/post/taa/landing.ts'
import { readTemporalSetting } from '../../../packages/sdk-core/src/contracts/temporalOptions.ts'

export interface PassForgets {
  /** The images a history takes to forget a change at rest, the world's as it opened. */
  atRest(rt: WebgpuPagesRuntime): number
  /** The images past which a pixel the mover left carries none of its signature in motion. */
  moving: number
}

export const PASSES: Readonly<Record<string, PassForgets>> = {
  'temporal-resolve': {
    // `taaForgettingImages` (`post/taa/landing.ts`): the images a history that followed a change
    // takes to forget the view before it, under one display step — what the hold draws on for
    // (`taaConverging`, `frame/loop/everyImage.ts`), read as it reads it.
    atRest(rt) {
      const frame = rt.gpu.temporal?.frame
      if (!frame) return 1
      const most = readTemporalSetting(rt, 'temporalHistorySampleCount')
      return taaForgettingImages(frame, rt.gpu.targetSize[0], rt.gpu.displaySize[0], most)
    },
    // A pixel the bar left was hidden by it: disoccluded, it restarts (`restarts`,
    // `post/taa/resolveWgsl.ts`), its history held to the image's own neighbourhood box (`clamped`)
    // — none of the bar from the image after it was left; the motion blur streaks the last image's
    // motion alone (`sdk-core/src/contracts/motionBlurOptions.ts`, "along the motion it had since
    // the last image"). So past the band of one image, none.
    moving: 2,
  },
}
