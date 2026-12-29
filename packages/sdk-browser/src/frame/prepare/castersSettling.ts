import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { shadowsOn } from '../../lighting/shadows/pagedShadow/frame/pagedShadowGates.ts'
import { litByLamps } from './lit.ts'

/** Whether the image draws its lamps' shadows. */
const shadowsDrawn = (rt: WebgpuPagesRuntime) => litByLamps(rt) && shadowsOn(rt)

/** Whether a shadow caster moved — placed anew, posed by a skeleton, a morph or a bank, or offset by its graph — and fewer still frames
 *  than its settling asks were drawn since (`mobility.settling`): its shadow page is dynamic still. The age advances in the shadows'
 *  plan, and turns a caster static only over a previous frame's maps (`acceptsInvalidations`): with none, nothing is cached and nothing
 *  waits. An image that plans no shadow, no lamp left or a view of no light, ages no caster and shows no shadow of one: nothing waits. */
export const castersSettling = (rt: WebgpuPagesRuntime) =>
  !!rt.lights.mobility?.settling &&
  shadowsDrawn(rt) &&
  !!rt.lights.pagedShadow?.state.cache.acceptsInvalidations()

/** Whether something moved since the pages of the image's see-through surfaces were asked (`PagedShadowSettle.layersOwed`): the view is drawn until they are. */
export const layersOwed = (rt: WebgpuPagesRuntime) =>
  !!rt.lights.pagedShadow?.settle.layersOwed && shadowsDrawn(rt)

/** The moves of the shadow casters an image that draws shadows has seen, -1 in one that draws none: what the light the bounce's probes trace
 *  crosses moves with them, whether the shadow pages are cached (`castersSettling`) or drawn anew at each image (#1773). Those of a caster
 *  that pins its shadows to the cache count only while no cache holds them: held, its shadow stands however it moves. */
export function casterMovesSeen(rt: WebgpuPagesRuntime) {
  if (!shadowsDrawn(rt)) return -1
  const { mobility, pagedShadow } = rt.lights
  if (!mobility) return 0
  const held = pagedShadow?.state.cache.acceptsInvalidations()
  return mobility.casterMoves + (held ? 0 : mobility.pinnedMoves)
}
