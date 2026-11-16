/** WHETHER THIS IMAGE'S REFLECTIONS AND TRACED TRANSLUCENCY CAST THEIR RAYS THROUGH THE SCENE'S
 *  TRIANGLES: the reflections' rules, which the lighting reads to keep the scene trace for the image
 *  (`surfaceAtlas/lighting/frame.ts`) and the blended surfaces' front pass reads, with no kernel. */
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { wantsContractLighting } from '../../frame/prepare/lit.ts'
import { waterFrontOf } from '../../modules/water/engine.ts'
import { drawsLit } from '../../visibility/shader/shadeMode.ts'
import {
  castsSceneRays,
  type ReflectionSettings,
} from '../../../../sdk-core/src/contracts/reflectionOptions.ts'
import {
  tracedTranslucencyOn,
  type TracedTranslucencyValues,
} from '../../../../sdk-core/src/contracts/tracedTranslucencyOptions.ts'

/**
 * THE SCENE STAGE'S RAYS THROUGH THE SCENE'S TRIANGLES (`sceneTraceHardware.ts`), whether this image casts them: the view is the main one — the
 * scene trace the lighting makes is written for its eye, `SceneRays` — and traces its reflections of a lit image, the settings say so
 * (`reflectionHardwareRayTracing`, the scene traced). A session that counts (`reflectionStatistics`) takes this path as well: the
 * field stage before it counts every ray, and this stage, which binds no counters, only refines a mirror's.
 */
export function wants(rt: WebgpuPagesRuntime, settings: ReflectionSettings) {
  return castsSceneRays(settings) && rt.views.active === rt.views.main
}

/** Whether this image's reflections want the scene trace made for their rays (`LightingInputs.probes`): the lighting then keeps it for the image
 *  (`mirrorRaysOf`) whatever else is traced, once the scene has acceleration structures. */
export function reflectionsTraced(rt: WebgpuPagesRuntime) {
  const reflection = rt.gpu.reflection
  return (
    !!reflection &&
    wantsContractLighting(rt) &&
    drawsLit(rt.run.diagnostic) &&
    wants(rt, reflection.settings(rt.context, waterFrontOf(rt)))
  )
}

/** The traced translucency's settings of the image, resolved with the reflections', when the view is the main one of a perspective camera lit by the contract's lighting and the scene is traced through its triangles. */
export function tracedTranslucencyValuesOf(
  rt: WebgpuPagesRuntime,
): TracedTranslucencyValues | undefined {
  const reflection = rt.gpu.reflection
  if (
    !reflection ||
    rt.views.active !== rt.views.main ||
    rt.run.gate.cam.perspective !== 1 ||
    !wantsContractLighting(rt) ||
    !drawsLit(rt.run.diagnostic)
  )
    return undefined
  const { traced } = reflection.settings(rt.context, waterFrontOf(rt))
  return tracedTranslucencyOn(traced) ? traced : undefined
}

/** Whether the lighting keeps the scene trace for this image because the see-through surfaces are traced (`LightingInputs.probes`). */
export const tracedTranslucencyTraced = (rt: WebgpuPagesRuntime) => !!tracedTranslucencyValuesOf(rt)
