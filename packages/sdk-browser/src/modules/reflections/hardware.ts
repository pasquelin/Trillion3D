import {
  isPending,
  isStarted,
  REFLECTION_HIT_GROUP,
} from '../../lighting/rays/sceneTrace/sceneMaskHold.ts'
import type { ReflectionTrace } from '../../lighting/reflections/traceState.ts'
import type { reflectionSceneRays } from '../../lighting/reflections/frame.ts'
import {
  hardwareKernelKey,
  hardwareOwnRayMaker,
  hardwareReflectionKernels,
  hardwareReflectionMaker,
} from './reflectionPipelines.ts'
import type { LightAtlasFormat } from '../../gpu/core/lightAtlasFormat.ts'
import { frameRecord } from '../../frame/frameRecord.ts'
import type { SceneRays } from '../../lighting/surfaceAtlas/lighting/surfaceLighting.ts'

/** The scene trace of an image and the compiled scene stage that casts the reflections' rays through it (`hardwareReflections`). */
interface HardwareReflections {
  rays: NonNullable<ReturnType<typeof reflectionSceneRays>>
  stage: ReturnType<typeof hardwareReflectionKernels>
}

/** What `hardwareReflections` answers, written in place each image. */
const answer = frameRecord({ rays: undefined, stage: undefined } as unknown as HardwareReflections)

/** The scene trace of this image `rays` (`reflectionSceneRays`, read once an image by its staging)
 *  and the compiled scene stage that casts the reflections' rays through it, none where the image's
 *  rays are marched through the field instead: the settings or the view say so, the lighting made no
 *  scene trace for them (the scene has no acceleration structures, its buffers do not fit), or the
 *  program is still compiling — started (`isStarted`, #1677): no image waits for it, the session's first one included, a
 *  page's read too, and its landing draws a view at rest again. One record written in place, read
 *  within the image. */
export function hardwareReflections(
  reflection: ReflectionTrace,
  rays: ReturnType<typeof reflectionSceneRays>,
  light: LightAtlasFormat,
  lit: boolean,
) {
  if (!rays) return undefined
  const key = hardwareKernelKey(light, lit)
  const stage = rays.sceneTrace.maskHold.use(
    'hardware reflections',
    key,
    hardwareReflectionMaker(reflection.device, key),
    isStarted,
    isPending,
    REFLECTION_HIT_GROUP,
  )?.kernel
  if (!stage?.ready) return undefined
  answer.rays = rays
  answer.stage = stage
  return answer
}

/** Whether kernels are compiled: asked of the own rays' kernels, which are never waited for (`hardwareOwnRays`). */
const isReady = (kernel: { readonly ready: boolean }) => kernel.ready

/** The kernels of the own rays of the blocks on an outline (`trace/ownRaysWgsl.ts`), asked of the scene trace `rays` the image casts its sharp
 *  rays through — by an image that may cast them alone (its triangles' stage runs, `ownRaysRun`) —, over the set of programs the scene stage runs
 *  on (`REFLECTION_HIT_GROUP`: the own rays keep their triangles in its records, and cut the same masks) and its key (`lit`, whether it marks the
 *  hits to light again: then with the hit shading of a round); none until they are compiled, never waited for — the outlines keep the blend of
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
