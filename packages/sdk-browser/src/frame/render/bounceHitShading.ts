import {
  hitShadingProbesRun,
  type HitShadingSettings,
} from '../../../../sdk-core/src/contracts/hitShadingOptions.ts'
import { waterFrontOf } from '../../modules/water/engine.ts'
import { lightGridOf } from '../../lighting/rays/lightGrid/lightGridFrame.ts'
import type { CacheHitShading } from '../../modules/bounce/engine.ts'
import { lightPatternResources } from '../../modules/lightPatterns/engine.ts'
import { lightProfileResources } from '../../modules/lightProfiles/engine.ts'
import { lightProfileStandIn } from '../../lighting/lightProfile/profileStandIn.ts'
import { preExposureOf } from '../../post/exposure/pre.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { viewKey } from '../backend/state/viewKey.ts'

/** What the hit shading keeps for one view: the record its image writes over (nothing is allocated an image), the image it was resolved for and the answer. */
interface Held {
  frame: number
  inputs: CacheHitShading | undefined
  answer: CacheHitShading | undefined
  /** Whether the image had the settings, the deferred program and the device to decide on: an answer of none is then the settings', not a lack of information. */
  decided: boolean
}

/** The holder of what the hit shading reads, one a view (a queued update keeps its own view's). */
const held = new WeakMap<object, Held>()

/** The inputs of this image, written over the view's record; none where the settings do not light the probes' hits. */
function resolve(rt: WebgpuPagesRuntime, mine: Held): CacheHitShading | undefined {
  const { reflection, deferred, device } = rt.gpu
  const settings: HitShadingSettings | undefined = reflection?.settings(
    rt.context,
    waterFrontOf(rt),
  ).hit
  mine.decided = !!settings && !!deferred && !!device
  if (!reflection || !settings || !deferred || !device || !hitShadingProbesRun(settings))
    return undefined
  const lightPattern =
    lightPatternResources(rt, 'lightPatternBounce') ?? deferred.placeholders.lightPattern
  const lightProfile = lightProfileResources(rt) ?? lightProfileStandIn(device)
  const exposure = preExposureOf(rt).exposure
  // The view's one light grid, prepared here once an image whoever asks (the reflections' hit shading prepares the same one).
  const lightGrid = lightGridOf(rt.gpu, device)
  const lightGridView = lightGrid.prepare(rt.lights.store, settings.lightGrid, rt.run.frame)
  if (!mine.inputs)
    return (mine.inputs = {
      settings,
      lightPattern,
      lightProfile,
      lightGrid,
      lightGridView,
      exposure,
    })
  mine.inputs.settings = settings
  mine.inputs.lightPattern = lightPattern
  mine.inputs.lightProfile = lightProfile
  mine.inputs.lightGridView = lightGridView
  mine.inputs.exposure = exposure
  return mine.inputs
}

/**
 * WHAT THE PROBE CACHE'S HIT SHADING NEEDS OF THIS IMAGE (`hardwareRayTracingLightingMode: 'hitShading'`, the settings of the reflections' family): the settings, the light patterns' atlas and the light profiles', as the bounce's lights read them (`lightPatternBounce`), and the exposure of the view as the CPU knows it (`preExposureOf`), not the GPU's uniform every view shares.
 * Checked first, so that an image where the settings do not light the probes' hits builds nothing: none then. Resolved once an image for a view, whoever asks (the view probes, the cache's queue).
 */
export function bounceHitShadingOf(rt: WebgpuPagesRuntime): CacheHitShading | undefined {
  const key = viewKey(rt.gpu)
  let mine = held.get(key)
  if (!mine)
    held.set(key, (mine = { frame: -1, inputs: undefined, answer: undefined, decided: false }))
  if (mine.frame !== rt.run.frame) {
    mine.frame = rt.run.frame
    mine.answer = resolve(rt, mine)
  }
  return mine.answer
}

/** What the probe cache follows (`bounceHitShadingOf`, and `null` where the image decided the settings do not light the probes' hits, `undefined` where it could not decide: the cache keeps its hit shading through an image with no information and gives it back on a decision against it). */
export function bounceHitShadingFollowOf(rt: WebgpuPagesRuntime) {
  const answer = bounceHitShadingOf(rt)
  return answer ?? (held.get(viewKey(rt.gpu))?.decided ? null : undefined)
}
