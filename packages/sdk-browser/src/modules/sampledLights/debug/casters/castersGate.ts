/**
 * WHETHER AN IMAGE CASTS THE SHADOW CASTER VIEWS' RAYS (`casters.ts`), always loaded: the surface
 * atlas's lighting makes the image's scene trace for them (`lighting/surfaceAtlas/lighting/frame.ts`)
 * whether the sampled lighting's code arrived or not. Settings read, no pass.
 */
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { followSampledLights } from '../../sampledRead.ts'
import { VISUALIZE, visualizeViewOf } from '../modes.ts'

/** @internal Whether the numbered view `view` is one the rays paint: the shadow casters, their quality
 *  and the overview that holds both. */
export const castersView = (view: number) =>
  view === VISUALIZE.overview ||
  view === VISUALIZE.shadowCasters ||
  view === VISUALIZE.shadowCasterQuality

/**
 * Whether this image wants the rays: the main view draws a caster view and the settings let the rays
 * through the scene's triangles. The lighting then makes the scene trace for the image
 * (`LightingInputs.probes`), whatever else is traced.
 */
export function castersTraced(rt: WebgpuPagesRuntime) {
  if (rt.views.active !== rt.views.main) return false
  const values = followSampledLights(rt)
  return (
    values.sampledLightsHardwareRayTracing &&
    castersView(visualizeViewOf(values, rt.run.diagnostic))
  )
}
