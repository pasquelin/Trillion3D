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
import { imagesToForget } from '../../../packages/sdk-browser/src/lighting/bounce/screen/historyReady.ts'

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

/** The reflections', a mirror's and a rough lobe's. At rest: any clamp, any motion cuts a history's
 *  count back to the setting's (`reflectionMaxFramesAccumulated`, a settled mirror's longer count
 *  included: `lighting/reflections/temporalWgsl.ts`), which forgets a change under one display step
 *  within `imagesToForget` of it — read of the world's settings. In motion: where the mover's
 *  reflection left the pixel neither history is kept (`historyMover`, "no trail of it"), the image
 *  after; so past the band of one image, none. */
const REFLECTIONS: PassForgets = {
  atRest: (_rt, world) => imagesToForget(world.reflections.reflectionMaxFramesAccumulated),
  moving: 2,
}

export const PASSES: Readonly<Record<string, PassForgets>> = {
  'temporal-resolve': TEMPORAL,
  'indirect-light': {
    // `screenProbesSettling` (`lighting/bounce/screen/frame.ts`): the probes' history forgets a
    // change under one display step within `imagesToForget` of the frames it holds at most, and the
    // hold draws on until then — read of the settings as it reads them.
    atRest(rt) {
      const store = rt.bounce.screen
      return store ? imagesToForget(store.read(rt.context).maxFramesAccumulated) : 1
    },
    // No number of images is stated for the light a mover leaves: near what moves the history is
    // held to the pre-blurred fresh light's box, its count cut by how far it lay outside
    // (`SP_TEMPORAL_HELD`, `lighting/bounce/screen/temporalWgsl.ts`), by no stated count.
    moving: null,
  },
  // The contact shadow keeps no history (`lighting/contactShadow/contactShadowWgsl.ts`, a ray
  // through this image's depth): what holds it over the images is the resolve's history.
  'contact-shadow': TEMPORAL,
  // A placement that moved has the pages of its old box and of its new one staled the image it
  // moves (`lighting/shadows/casters/castDiffWgsl.ts`, `if(moved)`), and staled pages are drawn
  // again in that image: none waits (`tests/gpu/vsm/camera-stop.gpu.ts`). So the image after the
  // stop holds no page of a place the caster left, and in motion no pixel it left one image before.
  'shadow-cache': { atRest: () => 1, moving: 1 },
  'mirror-reflection': REFLECTIONS,
  'rough-reflection': REFLECTIONS,
}
