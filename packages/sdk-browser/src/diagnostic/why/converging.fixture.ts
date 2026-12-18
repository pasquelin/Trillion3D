// A view whose temporal pass converges, five images of history and no change, with a reader of why
// its images are drawn: what `why.test.ts` and `holdTrace.test.ts` hold the progress to.
import { temporalRt } from '../../frame/loop/hold.fixture.ts'
import { deferredLightingHarness } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { taaForgettingImages, taaHistoryImages } from '../../post/taa/landing.ts'
import { openWhy } from './window.ts'

/** The run of a view whose temporal pass holds five images and never changed, a device the hold
 *  draws on and a reader of why: `first` told the run before its history is written. */
export function converging(first?: (rt: ReturnType<typeof temporalRt>['rt']) => void) {
  const { rt, frame } = temporalRt()
  const { device } = deferredLightingHarness()
  first?.(rt)
  Object.assign(frame, { hasHistory: true, accumulated: 5, sample: 5 % frame.phases })
  const reader = openWhy(rt.run.gate.why!)
  return { rt, frame, device, reader }
}

/** The progress a hold compares on the `frame` of `converging`: five images, none since a change. */
export const convergingProgress = (frame: ReturnType<typeof converging>['frame']) => ({
  sinceChange: null,
  forgetting: taaForgettingImages(frame, 64, 64),
  images: 5,
  needed: taaHistoryImages(frame, 64, 64),
})
