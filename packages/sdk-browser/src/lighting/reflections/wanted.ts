/** WHETHER THIS IMAGE'S REFLECTIONS AND TRACED TRANSLUCENCY CAST THEIR RAYS THROUGH THE SCENE'S
 *  TRIANGLES: the reflections' rules, which the lighting reads to keep the scene trace for the image
 *  (`surfaceAtlas/lighting/frame.ts`) and the blended surfaces' front pass reads, with no kernel. */
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { wantsContractLighting } from '../../frame/prepare/lit.ts'
import { waterFrontOf } from '../../modules/water/engine.ts'
import { drawsLit } from '../../visibility/shader/shadeMode.ts'
import type { ReflectionSettings } from '../../../../sdk-core/src/contracts/reflectionOptions.ts'
import { castsSceneRays } from '../../../../sdk-core/src/contracts/reflectionResolve.ts'
import {
  tracedTranslucencyOn,
  type TracedTranslucencyValues,
} from '../../../../sdk-core/src/contracts/tracedTranslucencyOptions.ts'
import type { MeshFieldTraceSettings } from '../../../../sdk-core/src/contracts/meshFieldTraceOptions.ts'
import { meshTraceSettingsOf } from '../bounce/screen/meshStage.ts'
import { rayTracingHeld } from '../rays/sceneTrace/runtimeRays.ts'

/**
 * Whether this image traces the meshes' fields for the reflections: the project's switch and the quality's allowance, the view's detail flag (`meshFieldTrace`), the reflections' own
 * (`reflectionMeshFieldTrace`) and the scene traces. The sharp rays the stage answers then go on through the triangles from the same list.
 */
export const meshesTraceReflections = (trace: MeshFieldTraceSettings, sceneTraces: boolean) =>
  sceneTraces && trace.enabled && trace.reflections

/** Whether this image's opaque reflections trace the meshes' fields on `device` (`meshesTraceReflections`), the settings and the device's grant
 *  read (`meshTraceSettingsOf`), whatever the stage's kernels' compiling (`../../modules/reflections/trace/meshes.ts`). */
const reflectionMeshesTraced = (
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  settings: Pick<ReflectionSettings, 'sceneTraces'>,
) => meshesTraceReflections(meshTraceSettingsOf(rt, device), settings.sceneTraces)

/** Whether this image's front reflections, the panes', can trace the meshes' fields on `device`: the opaque ones do
 *  (`reflectionMeshesTraced`) and the front surface's scene stage runs. The front layer then holds the list of its rays. */
export function reflectionFrontMeshesTraced(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const settings = rt.gpu.reflection!.settings(rt.context, waterFrontOf(rt))
  return settings.frontSceneTraces && reflectionMeshesTraced(rt, device, settings)
}

/**
 * THE SCENE STAGE'S RAYS THROUGH THE SCENE'S TRIANGLES (`sceneTraceHardware.ts`), whether this image casts them: the view is the main one — the
 * scene trace the lighting makes is written for its eye, `SceneRays` — and traces its reflections of a lit image through the scene, and either the
 * settings ask every mirror ray the field's march came near a surface with to go on through the triangles (`reflectionHardwareRayTracing`,
 * `castsSceneRays`), or the sharp rays the meshes' fields stage answers do, by default: where the stage traces this image's reflections
 * (`reflectionMeshesTraced`) and the scene's acceleration structures are held at no read (`rayTracingHeld`: the run-time meshes' trees, a
 * compiled file only where the page or the level read it already). A mirror then shows a mesh near it by its triangles, exactly, on the screen
 * or off it; nothing is fetched for it. A session that counts (`reflectionStatistics`) takes this path as well: the field stage before it
 * counts every ray, and this stage, which binds no counters, only refines a mirror's.
 */
export function wants(rt: WebgpuPagesRuntime, device: GPUDevice, settings: ReflectionSettings) {
  if (!settings.marchesField || rt.views.active !== rt.views.main) return false
  return (
    castsSceneRays(settings) || (rayTracingHeld(rt) && reflectionMeshesTraced(rt, device, settings))
  )
}

/** Whether this image's reflections want the scene trace made for their rays (`LightingInputs.probes`): the lighting then keeps it for the image
 *  (`mirrorRaysOf`) whatever else is traced, once the scene has acceleration structures. */
export function reflectionsTraced(rt: WebgpuPagesRuntime) {
  const reflection = rt.gpu.reflection
  return (
    !!reflection &&
    wantsContractLighting(rt) &&
    drawsLit(rt.run.diagnostic) &&
    wants(rt, reflection.device, reflection.settings(rt.context, waterFrontOf(rt)))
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
