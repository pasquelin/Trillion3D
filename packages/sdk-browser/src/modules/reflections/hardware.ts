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

/** The scene trace of this image and the compiled scene stage that casts the reflections' rays through it, none where the image's rays are
 *  marched through the field instead: the settings or the view say so, the lighting made no scene trace for them (the scene has no acceleration
 *  structures, its buffers do not fit), or the program is still compiling. One record written in place, read within the image. */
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
  if (!stage?.ready) return undefined
  answer.rays = rays
  answer.stage = stage
  return answer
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
