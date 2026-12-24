import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { viewLeft } from '../backend/state/viewAsked.ts'
import { viewKey } from '../backend/state/viewKey.ts'

/**
 * THE FLIGHTS NOBODY ENDS (#1773). Beside a view that moves, a still one holds before the probes' maps are filtered again, and is drawn
 * once more when the flight is over (`../../modules/bounce/pool/poolWaits.ts`). A flight ends by the passes that trace its light: none
 * runs once the view that flew is released, drawn no more by its host, or held, and every other view holds. It is then ended here.
 */

/** The view of `key` is released, or flies no more: none of the three pools — the world's, the translucent light volume's, the diffuse
 *  grid's — waits for its light. */
export function endFlight({ bounce }: WebgpuPagesRuntime, key: object) {
  bounce.probes?.viewLeft(key)
  bounce.translucency?.probes?.viewLeft(key)
  bounce.diffuseGrid?.probes?.viewLeft(key)
}

/** Whether one of them waits for the light the view of `key` moved for. */
const flies = ({ bounce }: WebgpuPagesRuntime, key: object) =>
  bounce.probes?.viewMoves(key) ||
  bounce.translucency?.probes?.viewMoves(key) ||
  bounce.diffuseGrid?.probes?.viewMoves(key)

/** At each image asked of the main view: the flights of the views their host draws no more (`viewLeft`) end. Whether one may yet be: a view
 *  still flying, whose next image or whose absence the loop has to see. */
export function endLeftFlights(rt: WebgpuPagesRuntime) {
  const { active, main, persistent, mainImages } = rt.views
  let flying = false
  if (active !== main) return flying
  for (const view of persistent) {
    const key = viewKey(view.gpu)
    if (!flies(rt, key)) continue
    if (viewLeft(view, mainImages)) endFlight(rt, key)
    else flying = true
  }
  return flying
}

/** The view in hand holds: a flight a pool still waits for is one it no longer wants the light of — its lamps off —, and ends. Whether it
 *  had one: the views held on it are to be asked again. */
export function endHeldFlight(rt: WebgpuPagesRuntime) {
  const key = viewKey(rt.gpu)
  if (!flies(rt, key)) return false
  endFlight(rt, key)
  return true
}
