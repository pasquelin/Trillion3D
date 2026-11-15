// What each chart's pass states it needs to forget (#1598), read from the engine's own code — never a
// number set for a chart: at rest, the images a history that followed a change takes to forget the
// view before it, read off the world's runtime or settings as the hold reads them; in motion, the
// images past which a pixel the mover left holds none of it, from the way the pass drops such a
// pixel's history — `null` where the pass states no such number: its in-motion reading is printed,
// not asserted. A ghost proof asserts no signature in the wake past them.
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import type { World } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { taaForgettingImages } from '../../../packages/sdk-browser/src/post/taa/landing.ts'
import { readTemporalSetting } from '../../../packages/sdk-core/src/contracts/temporalOptions.ts'

export interface PassForgets {
  /** The images a history takes to forget a change at rest, read of the world as it opened. */
  atRest(rt: WebgpuPagesRuntime, world: World): number
  /** The images past which a pixel the mover left carries none of its signature in motion. */
  moving: number | null
}

/** The temporal resolve's, which the contact shadow's grain is resolved through. At rest,
 *  `taaForgettingImages` (`post/taa/landing.ts`): the images a history that followed a change takes
 *  to forget the view before it, under one display step — what the hold draws on for
 *  (`taaConverging`, `frame/loop/everyImage.ts`), read as it reads it. In motion, a pixel the mover
 *  left was hidden by it: disoccluded, it restarts (`restarts`, `post/taa/resolveWgsl.ts`), its
 *  history held to the image's own neighbourhood box (`clamped`) — none of the mover from the image
 *  after it was left; the motion blur streaks the last image's motion alone
 *  (`sdk-core/src/contracts/motionBlurOptions.ts`, "along the motion it had since the last image").
 *  So past the band of one image, none. */
const TEMPORAL: PassForgets = {
  atRest(rt) {
    const frame = rt.gpu.temporal?.frame
    if (!frame) return 1
    const most = readTemporalSetting(rt, 'temporalHistorySampleCount')
    return taaForgettingImages(frame, rt.gpu.targetSize[0], rt.gpu.displaySize[0], most)
  },
  moving: 2,
}

export const PASSES: Readonly<Record<string, PassForgets>> = {
  'temporal-resolve': TEMPORAL,
}
