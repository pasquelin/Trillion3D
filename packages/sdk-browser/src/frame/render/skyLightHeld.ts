import type { SkyLightPart } from '../../../../sdk-core/src/modules/sky/engine.ts'
import { skyShown } from '../../modules/sky/read/engine.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

/** The sky light each runtime holds, written where it is set (`setSkyLightSource`) and read by whoever needs only the
 *  light's settings — the distance fields' update, the occlusion's gate —: a leaf, so that none of them reaches the
 *  sky light's capture to read it. */
const held = new WeakMap<object, SkyLightPart>()

/** The sky light `rt` holds, none where it has no light or its sky is not shown (`skyShown`). */
export const heldSkyLight = (rt: Pick<WebgpuPagesRuntime, 'gpu'>) =>
  skyShown(rt) ? held.get(rt) : undefined

/** `rt` holds `part` from now on, or no light (`undefined`). */
export function holdSkyLight(rt: object, part: SkyLightPart | undefined) {
  if (part) held.set(rt, part)
  else held.delete(rt)
}
