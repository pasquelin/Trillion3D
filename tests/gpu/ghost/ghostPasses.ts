// What a ghost proof holds a moved world to (#1598), read where the engine states it — never a number
// set for a chart: by the history a chart isolates (`Isolation.history`, `bench/kit/charts/`), the
// images it takes to forget a change and the share of the mover a pixel it left may still carry in
// motion; for every chart, how far past its silhouette the image draws the mover this image (the
// temporal resolve's reach, or a render pixel the display upscales), and how many images back the
// motion blur streaks it.
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import type { World } from '../../../packages/sdk-browser/src/session/world/world.ts'
import type { History } from '../../../bench/kit/charts/chart.ts'
import type { MotionBlur } from '../../../packages/sdk-core/src/world/effect/motionBlur.ts'
import { taaForgettingImages } from '../../../packages/sdk-browser/src/post/taa/landing.ts'
import { taaReachPixels } from '../../../packages/sdk-browser/src/post/taa/resolveWgsl.ts'
import { readTemporalSetting } from '../../../packages/sdk-core/src/contracts/temporalOptions.ts'
import {
  effectiveAmount,
  effectiveTargetFps,
  motionBlurIdle,
} from '../../../packages/sdk-core/src/contracts/motionBlurOptions.ts'
import {
  imagesToForget,
  keptShare,
} from '../../../packages/sdk-browser/src/lighting/bounce/screen/historyReady.ts'

export interface PassLaw {
  /** The images a history that followed a change takes to forget the view before it, under one
   *  display step, read of the world as it opened: 0 for a pass that keeps no history of the
   *  image. */
  forgets(rt: WebgpuPagesRuntime, world: World): number
  /** The share of the mover a pixel it left `age` images before may still carry. */
  carried(rt: WebgpuPagesRuntime, world: World, age: number): number
}

/** The temporal resolve's (`post/taa/`). At rest: `taaForgettingImages` (`landing.ts`), what the
 *  hold draws on for (`taaConverging`, `frame/loop/everyImage.ts`), read as it reads it. In motion:
 *  a pixel the mover left was hidden by it, and disoccluded, its history restarts that image
 *  (`restarts`, `resolveWgsl.ts`): none of the mover. */
const TEMPORAL: PassLaw = {
  forgets(rt) {
    const frame = rt.gpu.temporal?.frame
    if (!frame) return 0
    const most = readTemporalSetting(rt, 'temporalHistorySampleCount')
    return taaForgettingImages(frame, rt.gpu.targetSize[0], rt.gpu.displaySize[0], most)
  },
  carried: () => 0,
}

/** The screen probes' (`lighting/bounce/screen/`). At rest: `screenProbesSettling` (`frame.ts`),
 *  `imagesToForget` of the frames the history holds at most, read as it reads them. In motion: near
 *  what moves the history is held to the fresh light's box, its count cut by how far it lay outside
 *  (`SP_TEMPORAL_HELD`, `temporalWgsl.ts`) by no stated count: a pixel left `age` images before
 *  keeps at most what a history never cut keeps of it (`keptShare`). */
const BOUNCE: PassLaw = {
  forgets(rt) {
    const store = rt.bounce.screen
    return store ? imagesToForget(store.read(rt.context).maxFramesAccumulated) : 0
  },
  carried(rt, _world, age) {
    const store = rt.bounce.screen
    return store ? keptShare(store.read(rt.context).maxFramesAccumulated, age) : 0
  },
}

/** The reflections', a mirror's and a rough lobe's (`lighting/reflections/temporalWgsl.ts`). At
 *  rest: any clamp, any motion cuts a history's count back to the setting's
 *  (`reflectionMaxFramesAccumulated`), which forgets a change within `imagesToForget` of it. In
 *  motion: where the mover's reflection left the pixel neither history is kept (`historyMover`,
 *  "no trail of it"): none of the mover. */
const REFLECTIONS: PassLaw = {
  forgets: (_rt, world) => imagesToForget(world.reflections.reflectionMaxFramesAccumulated),
  carried: () => 0,
}

/** The shadow maps' cache (`lighting/shadows/`) holds pages, no image: a placement that moved has the
 *  pages of its old box and of its new one staled the image it moves, and drawn again in that image
 *  (`casters/castDiffWgsl.ts`, `docs/shadows/one-frame.md`). Nothing to forget, none of the mover
 *  carried. */
const SHADOW_MAPS: PassLaw = { forgets: () => 0, carried: () => 0 }

/** Each history's law, by the name a chart isolates it by. */
const LAWS: Readonly<Record<History, PassLaw>> = {
  temporal: TEMPORAL,
  bounce: BOUNCE,
  reflections: REFLECTIONS,
  shadowMaps: SHADOW_MAPS,
}

/** The law a chart is held to: its history's; for a chart of every pass at once (`'every'`), their
 *  meeting — the most images any takes to forget, the most share any may still carry. */
export function lawOf(history: History | 'every'): PassLaw {
  if (history !== 'every') return LAWS[history]
  const all = Object.values(LAWS)
  return {
    forgets: (rt, world) => Math.max(...all.map((law) => law.forgets(rt, world))),
    carried: (rt, world, age) => Math.max(...all.map((law) => law.carried(rt, world, age))),
  }
}

/** How far past the mover's silhouette, in display pixels, `world` draws it this image: the temporal
 *  resolve's reach where it runs (`taaReachPixels`); else, drawn at a lower scale, a render pixel the
 *  display upscales; else none. */
export function edgeReach(rt: WebgpuPagesRuntime, world: World) {
  const [render] = rt.gpu.targetSize,
    [display] = rt.gpu.displaySize
  if (world.temporalAntialiasing !== 'off') return taaReachPixels(render, display)
  return render < display ? Math.ceil(display / render) : 0
}

/** The images back the motion blur streaks the image at `cadence` images a second: the streak is
 *  the blur's amount of the motion of one frame at its target rate (`motionBlurOptions.ts`), so
 *  that share of the images between at this cadence, a whole image at least where it streaks at
 *  all; none with no blur, or an idle one. */
export function streakImages(world: World, cadence: number) {
  const blur = world.effects.passes.find((pass): pass is MotionBlur => pass.kind === 'motionBlur')
  const values = world.motionBlur
  if (!blur || motionBlurIdle(blur, values)) return 0
  const fps = effectiveTargetFps(blur, values)
  return Math.ceil(effectiveAmount(blur, values) * (fps > 0 ? cadence / fps : 1))
}
