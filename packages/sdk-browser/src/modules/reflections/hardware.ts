import {
  isPending,
  isSwapped,
  REFLECTION_HIT_GROUP,
} from '../../lighting/rays/sceneTrace/sceneMaskHold.ts'
import type { ReflectionTrace } from '../../lighting/reflections/traceState.ts'
import type { reflectionSceneRays } from '../../lighting/reflections/frame.ts'
import {
  hardwareKernelKey,
  hardwareReflectionKernels,
  hardwareReflectionMaker,
} from './reflectionPipelines.ts'
import type { LightAtlasFormat } from '../../gpu/core/lightAtlasFormat.ts'
import { frameRecord } from '../../frame/frameRecord.ts'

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
 *  program is still compiling — swapped in (`isSwapped`): the session's first image waits for it, a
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
    isSwapped,
    isPending,
    REFLECTION_HIT_GROUP,
  )?.kernel
  if (!stage?.ready) return undefined
  answer.rays = rays
  answer.stage = stage
  return answer
}
