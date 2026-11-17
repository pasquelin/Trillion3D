import { ambientCubemapPending } from '../../lighting/deferred/ambientCubemapFrame.ts'
import { skyCode } from '../../modules/sky/engine.ts'
import { cubeStepsOf } from '../../modules/sky/read/engine.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

/** What a barrier awaits for an image it owes at once: nothing, the image drawn. */
const NEXT_IMAGE = Promise.resolve()

/** The cube steps counted on a session's device when the barrier last drew an image for them. */
const answered = new WeakMap<WebgpuPagesRuntime, number>()

/**
 * The next image, while cube work that the images step is still owed (`pending`: the sky light's cubes
 * measured or written, the ambient chain made) and the image drawn since the last answer stepped it
 * (`cubeStepsOf`): a barrier then ends on the light the scene's cubes give. Bounded by that work's own
 * steps — the faces of a cube, the levels of a chain —: an image that moves none on (a kernel refused, a
 * view that no longer follows the work) ends the answer, kept ended until a step is made again. What
 * compiles or reads back meanwhile is the ledger's (`swapsSettled`), asked before it.
 */
export function cubeStepsOwed(rt: WebgpuPagesRuntime, pending: boolean) {
  if (!pending || rt.run.lost) {
    answered.delete(rt)
    return undefined
  }
  const steps = cubeStepsOf(rt.gpu.device)
  if (answered.get(rt) === steps) return undefined
  answered.set(rt, steps)
  return NEXT_IMAGE
}

/** The barrier's term of the cube work (`cubeStepsOwed`): the ambient chain's and the sky light's cubes. */
export const cubesOwed = (rt: WebgpuPagesRuntime) =>
  cubeStepsOwed(rt, ambientCubemapPending(rt) || skyCode()?.skyCubesPending(rt) === true)
