import type { SkyLightPart } from '../../../../sdk-core/src/modules/sky/skyLight.ts'

/** The sky light each runtime holds, written where it is set (`setSkyLightSource`) and read by whoever needs only the
 *  light's settings — the distance fields' update, the occlusion's gate —: a leaf, so that none of them reaches the
 *  sky light's capture to read it. */
const held = new WeakMap<object, SkyLightPart>()

/** The runtimes whose light is handed the sky module's backdrop's picture (`SkyLightInputs.backdrop`). */
const pictured = new WeakSet<object>()

/** The sky light `rt` holds, none where it has no light. */
export const heldSkyLight = (rt: object) => held.get(rt)

/** Whether the sky light `rt` holds is handed the backdrop's picture: a specified cubemap given no
 *  cube makes its cube of it (`skyLightGetsCube`'s `pictured`). */
export const heldSkyLightPictured = (rt: object) => pictured.has(rt)

/** `rt` holds `part` from now on, or no light (`undefined`), handed the backdrop's picture or not
 *  (`picture`). */
export function holdSkyLight(rt: object, part: SkyLightPart | undefined, picture = false) {
  if (part) held.set(rt, part)
  else held.delete(rt)
  if (part && picture) pictured.add(rt)
  else pictured.delete(rt)
}
