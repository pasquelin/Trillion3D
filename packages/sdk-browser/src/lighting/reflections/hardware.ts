import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { isPending, isReady, REFLECTION_HIT_GROUP } from '../rays/sceneTrace/sceneMaskHold.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { mirrorRaysOf } from '../surfaceCache/lighting/surfaceLighting.ts'
import type { ReflectionSettings } from '../../../../sdk-core/src/contracts/reflectionOptions.ts'
import type { ReflectionTrace } from './traceState.ts'
import { wants } from './wanted.ts'
import { hardwareKernelKey, hardwareReflectionMaker } from './reflectionPipelines.ts'
import type { LightAtlasFormat } from '../../gpu/core/lightAtlasFormat.ts'

/** The scene trace the lighting made for this image's reflections where they cast their rays through the scene's triangles: none where the settings or the view say otherwise, or the scene has no acceleration structures. */
export function reflectionSceneRays(rt: WebgpuPagesRuntime, settings: ReflectionSettings) {
  return wants(rt, settings) ? mirrorRaysOf(rt.surfaceCache?.lighting, rt.run.frame) : undefined
}

/** The scene trace of this image and the compiled scene stage that casts the reflections' rays through it, none where the image's rays are
 *  marched through the field instead: the settings or the view say so, the lighting made no scene trace for them (the scene has no acceleration
 *  structures, its buffers do not fit), or the program is still compiling. */
export function hardwareReflections(
  rt: WebgpuPagesRuntime,
  reflection: ReflectionTrace,
  settings: ReflectionSettings,
  light: LightAtlasFormat,
  lit: boolean,
) {
  const rays = reflectionSceneRays(rt, settings)
  if (!rays) return undefined
  const key = hardwareKernelKey(light, lit)
  const stage = rays.sceneTrace.maskHold.use(
    'hardware reflections',
    key,
    hardwareReflectionMaker(reflection.device, key),
    isReady,
    isPending,
    REFLECTION_HIT_GROUP,
  )?.kernel
  noteMirrorProgram(rt, reflection, stage)
  return stage?.ready ? { rays, stage } : undefined
}

/** A still view is not held while the mirror rays' program compiles, nor on the one image that first casts them: their history starts
 *  there, and the images that make it whole are the ones a change is owed. */
function noteMirrorProgram(
  rt: WebgpuPagesRuntime,
  reflection: ReflectionTrace,
  stage: { readonly ready: boolean; readonly pending: boolean } | undefined,
) {
  if (stage?.pending) {
    reflection.mirrorProgramWaited = true
    if (rt.surfaceCache) rt.surfaceCache.busy = true
  } else if (stage?.ready && reflection.mirrorProgramWaited) {
    reflection.mirrorProgramWaited = false
    rt.run.gate.resourcesChanged(CAUSE.rayTracing)
  }
}
