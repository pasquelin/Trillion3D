/**
 * THE PROGRAMS A LIGHT BRINGS THAT THE IMAGE'S TWIN DOES NOT HOLD: the contact shadows' code of the
 * lit program (`twinOf` leaves it out), the program of the pattern it wears. The light stays out of
 * the light store until they landed (`../../api/lightHold.ts`). Every other kind of light is lit at
 * once by the wide program compiled beside the image's own.
 */
import type { SceneLight } from '../../../../sdk-core/src/scene/light/contracts.ts'
import { contactShadowOfLight } from '../../../../sdk-core/src/scene/light/lightContactShadow.ts'
import { firstImageShown, trackSwapped } from '../../lighting/deferred/compileLedger.ts'
import { lightPatternLanding } from '../../modules/lightPatterns/engine.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { ended as sessionEnded } from './lateGraphs.ts'
import { NEEDS } from './contractLight.ts'
import { litNeedsPending } from './surfacePrograms.ts'

/** The compiles a light waits on, each followed once. */
const followed = new WeakSet<Promise<unknown>>()

/** Whether `light` casts a contact ray, the first of its world to. */
const firstContact = (rt: WebgpuPagesRuntime, light: SceneLight) =>
  !rt.lights.store.contacts &&
  light.castsShadow &&
  contactShadowOfLight(light).contactShadowLength > 0

/** Starts the programs an image with `light` binds and the session has not, after its first image:
 *  whether one still compiles, `ended` then called once it landed or was refused — a page's read
 *  waits for that, no frame does. Before the first image none is waited for here: that image waits
 *  for all it binds. */
export function lightProgramsLand(rt: WebgpuPagesRuntime, light: SceneLight, ended: () => void) {
  const { device } = rt.gpu
  if (!device || !firstImageShown(device)) return false
  const lit = firstContact(rt, light) ? litNeedsPending(rt, NEEDS.contact) : undefined,
    // Asked whatever the other answers: they compile together.
    pattern = lightPatternLanding(rt, device, light),
    compile = lit ?? pattern
  if (!compile) return false
  if (followed.has(compile)) return true
  followed.add(compile)
  const heard = () => {
    followed.delete(compile)
    if (!sessionEnded(rt, device)) ended()
  }
  trackSwapped(device, compile.then(heard, heard), 'light programs')
  return true
}
