import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { viewLeft } from '../backend/state/viewAsked.ts'
import { viewKey } from '../backend/state/viewKey.ts'

/**
 * THE FLIGHTS NOBODY ENDS (#1773). Beside a view that moves, a still one holds before the probes' maps are filtered again, and is drawn
 * once more when the flight is over (`../../modules/bounce/pool/poolWaits.ts`). What a view waits for in a pool ends by the passes that
 * trace its light: none may run once that view is released, drawn no more by its host, or held without wanting it. ONE RULE: such a view
 * is let go (`endFlight`), in the three pools — the world's, the translucent light volume's, the diffuse grid's —, and the loop asks images
 * while a view beside the main one is awaited (`endLeftFlights`): one that may yet leave, or one held on a flight, drawn once it is over.
 */

/** The main images past which a view its host draws no more is let go, however rare its images were: the loop asks images till then. */
const LONGEST_FLIGHT = 60

/** The view of `key` is let go: none of the three pools waits for its light. */
export function endFlight({ bounce }: WebgpuPagesRuntime, key: object) {
  bounce.probes?.viewLeft(key)
  bounce.translucency?.probes?.viewLeft(key)
  bounce.diffuseGrid?.probes?.viewLeft(key)
}

/** Whether one of the pools waits for the light of the view of `key`. */
const awaits = ({ bounce }: WebgpuPagesRuntime, key: object) =>
  bounce.probes?.viewAwaited(key) ||
  bounce.translucency?.probes?.viewAwaited(key) ||
  bounce.diffuseGrid?.probes?.viewAwaited(key)

/** Whether `probes` would have the view of `key` drawn again for a light it waits for. */
const drawsAgain = (probes: WebgpuPagesRuntime['bounce']['probes'], key: object) =>
  !!probes?.viewAwaited(key) && probes.workingFor(key)

/** Whether one of them would: a view that holds all the same wants that light no more, its lamps off. */
const wouldDraw = ({ bounce }: WebgpuPagesRuntime, key: object) =>
  drawsAgain(bounce.probes, key) ||
  drawsAgain(bounce.translucency?.probes, key) ||
  drawsAgain(bounce.diffuseGrid?.probes, key)

/** At each image asked of the main view: the views their host draws no more (`viewLeft`) are let go. Whether another is still
 *  awaited: the loop has to see its next image, or its absence. */
export function endLeftFlights(rt: WebgpuPagesRuntime) {
  const { active, main, persistent, mainImages } = rt.views
  let awaited = false
  if (active !== main) return awaited
  for (const view of persistent) {
    const key = viewKey(view.gpu)
    if (!awaits(rt, key)) continue
    if (viewLeft(view, mainImages, LONGEST_FLIGHT)) endFlight(rt, key)
    else awaited = true
  }
  return awaited
}

/** The view in hand holds its still image: let go where it waits for a light it no longer wants. */
export function endUnwantedFlight(rt: WebgpuPagesRuntime) {
  const key = viewKey(rt.gpu)
  if (wouldDraw(rt, key)) endFlight(rt, key)
}
