import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import {
  isPending,
  isReady,
  REFLECTION_HIT_GROUP,
} from '../../lighting/rays/sceneTrace/sceneMaskHold.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import type { ReflectionSettings } from '../../../../sdk-core/src/contracts/reflectionOptions.ts'
import type { ReflectionTrace } from '../../lighting/reflections/traceState.ts'
import { reflectionSceneRays } from '../../lighting/reflections/frame.ts'
import {
  hardwareKernelKey,
  hardwareOwnRayMaker,
  hardwareReflectionMaker,
} from './reflectionPipelines.ts'
import type { LightAtlasFormat } from '../../gpu/core/lightAtlasFormat.ts'
import type { SceneRays } from '../../lighting/surfaceCache/lighting/surfaceLighting.ts'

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
  const rays = reflectionSceneRays(rt, reflection.device, settings)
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

/** The kernels of the own rays of the blocks on an outline (`trace/ownRaysWgsl.ts`), asked of the scene trace `rays` the image casts its sharp
 *  rays through — by an image that may cast them alone (its triangles' stage runs, `ownRaysRun`) —, over the set of programs the scene stage runs
 *  on (`REFLECTION_HIT_GROUP`: the own rays keep their triangles in its records, and cut the same masks) and its key (`lit`, whether it marks the
 *  hits to light again: then with the hit lighting of a round); none until they are compiled, never waited for — the outlines keep the blend of
 *  the grid's rays meanwhile. */
export function hardwareOwnRays(
  rays: SceneRays,
  device: GPUDevice,
  light: LightAtlasFormat,
  lit: boolean,
) {
  const key = hardwareKernelKey(light, lit)
  const stage = rays.sceneTrace.maskHold.use(
    'own rays',
    key,
    hardwareOwnRayMaker(device, key),
    isReady,
    isPending,
    REFLECTION_HIT_GROUP,
  )?.kernel
  return stage?.ready ? stage : undefined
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
