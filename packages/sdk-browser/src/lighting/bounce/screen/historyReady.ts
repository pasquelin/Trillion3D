import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { lightInputsReady } from '../../lightInputsReady.ts'

/**
 * WHETHER THE VIEW PROBES' HISTORY MAY BEGIN: the light the probes gather is the light of the scene's surfaces — the surface atlas's
 * imprints, which their rays read at their hits — under its shadows and its textures. While one of them is still on its way, an image's
 * gather is not the scene's: a history accumulated from it keeps a residue that depends on the instant they came, which two worlds of
 * one scene do not share. The history therefore begins with its inputs ready — the shadows landed, the textures whole — and the cache's
 * lighting begun (its latch `begun`, which waits for the same inputs): not its establishment, which a moving camera never reaches. Once begun, the history accumulates and rejects by pixel what changed.
 */
export function probeInputsReady(
  rt: Pick<WebgpuPagesRuntime, 'lights' | 'vis' | 'run' | 'context' | 'surfaceAtlas' | 'gpu'>,
) {
  const cache = rt.surfaceAtlas
  return lightInputsReady(rt) && (!cache || !!cache.lighting?.begun)
}

/**
 * The view's history after an image cast with its inputs `ready` (`probeInputsReady`): it begins at the first image with them ready — before, nothing is carried
 * and nothing counted — and, begun, is carried and counted whatever the inputs do after (a shadow redrawn, an imprint captured as the camera moves is the light
 * changing, which the history follows, not the light being unlit).
 */
export function followHistory(
  view: { history: boolean; frame: number; begun: boolean },
  ready: boolean,
) {
  view.begun ||= ready
  view.history = view.begun
  view.frame = view.begun ? view.frame + 1 : 0
}

/** @internal The steps a display tells apart over its range: what a history forgets down to (`imagesToForget`). */
export const DISPLAY_STEPS = 256
const LOG_DISPLAY_STEPS = Math.log(DISPLAY_STEPS)

/**
 * The images a history of `most` frames takes to forget a change to what a display tells apart: an exponential average of `most + 1`
 * frames (`accumulationShare`) keeps the share `most / (most + 1)` of what it held at each image, so after `most` images it still holds more than a
 * third of the old light — a view held there shows the old light's residue, which two worlds that reached the same
 * view by other histories do not share — and it is under one display step of the range (`DISPLAY_STEPS`) after this
 * many. None for a history of none (`most` 0), which keeps nothing.
 */
export function imagesToForget(most: number) {
  return ceilDiv(LOG_DISPLAY_STEPS, Math.log(1 + 1 / most))
}
