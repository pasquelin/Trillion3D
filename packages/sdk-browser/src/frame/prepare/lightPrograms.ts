/**
 * THE PROGRAMS A LIGHT BRINGS THAT THE IMAGE'S TWIN DOES NOT HOLD: the contact shadows' code of the
 * lit program (`twinOf` leaves it out), the program of the pattern it wears. The light stays out of
 * the light store until they landed (`../../api/lightHold.ts`), and the settings of the view that
 * make the store's lights cast contact rays out of their fold (`followContactShadows`). Every other
 * kind of light is lit at once by the wide program compiled beside the image's own.
 */
import { CONTACT_SHADOW_RULES } from '../../../../sdk-core/src/contracts/contactShadowOptions.ts'
import { resolveSettingsStamped } from '../../../../sdk-core/src/contracts/settingRules.ts'
import type { SceneLight } from '../../../../sdk-core/src/scene/light/contracts.ts'
import {
  NO_CONTACT_SHADOW_VIEW,
  type ContactShadowView,
} from '../../../../sdk-core/src/scene/light/contactShadowView.ts'
import {
  NO_LIGHT_SHADOW_VIEW,
  type LightShadowView,
} from '../../../../sdk-core/src/scene/light/shadowedBits.ts'
import { firstImageShown, trackOutcome } from '../../lighting/deferred/compileLedger.ts'
import { shadowsOn } from '../../lighting/shadows/pagedShadow/frame/pagedShadowGates.ts'
import { pagedShadowMapSettings } from '../../lighting/shadows/pagedShadow/frame/pagedShadowMapSettings.ts'
import { lightPatternLanding } from '../../modules/lightPatterns/engine.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { ended as sessionEnded } from './lateGraphs.ts'
import { NEEDS } from './contractLight.ts'
import { litNeedsPending } from './surfacePrograms.ts'

/** The compiles a light or a setting waits on, each followed once. */
const followed = new WeakSet<Promise<unknown>>()

/** `ended`, called once `compile` landed or was refused — a refusal said to the ledger as one —, a
 *  page's read waiting for it, no frame. */
function follow(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  compile: Promise<unknown>,
  ended: () => void,
) {
  if (followed.has(compile)) return
  followed.add(compile)
  const heard = () => {
    followed.delete(compile)
    if (!sessionEnded(rt, device)) ended()
  }
  trackOutcome(device, compile, 'swapped', 'light programs', heard, heard)
}

/** Starts the programs an image with `light` binds and the session has not, after its first image:
 *  whether one still compiles, `ended` then called once it landed or was refused. Before the first
 *  image none is waited for here: that image waits for all it binds. */
export function lightProgramsLand(rt: WebgpuPagesRuntime, light: SceneLight, ended: () => void) {
  const { device } = rt.gpu,
    { store } = rt.lights
  if (!device || !firstImageShown(device)) return false
  const rays =
      !store.contacts && store.castsContact(light) ? litNeedsPending(rt, NEEDS.contact) : undefined,
    // Asked whatever the other answers: they compile together.
    pattern = lightPatternLanding(rt, device, light),
    compile = rays ?? pattern
  if (!compile) return false
  follow(rt, device, compile, ended)
  return true
}

/** The view's contact shadow settings, read by the stamped reader into this one object (an image where
 *  no setting was written costs a compare), and the same with the rays off. */
const view: ContactShadowView = { ...NO_CONTACT_SHADOW_VIEW },
  noRays: ContactShadowView = { ...NO_CONTACT_SHADOW_VIEW }
const shadows: LightShadowView = { ...NO_LIGHT_SHADOW_VIEW }

/** Hands the light store the view's contact shadow settings, which it folds into every light's lanes
 *  (`SceneLightStore.setContactShadowView`), whether the dynamic shadows are on (`setShadowView`) and the settings of the lights' draw
 *  range (`setRangeView`); at the image's entry, before the lit program's key is read. The dynamic shadows are on where the shadow
 *  quality is above 0: below it no light has the dynamic shadow bit, so none casts a ray of its own (`LightShadowView.dynamicShadows`).
 *  Settings that make lights cast the first rays of a session past its first image are folded with the rays
 *  off, as the image was, until the program that casts them landed. */
export function followContactShadows(rt: WebgpuPagesRuntime) {
  const { store } = rt.lights
  resolveSettingsStamped(CONTACT_SHADOW_RULES, rt.context, view)
  shadows.dynamicShadows = shadowsOn(rt)
  const waits = !store.contacts && store.castsContactUnder(view, shadows) && raysCompile(rt)
  store.setShadowView(shadows)
  store.setContactShadowView(waits ? Object.assign(noRays, view, { contactShadows: false }) : view)
  store.setRangeView(pagedShadowMapSettings(rt).shadows)
}

/** Whether the lit program that casts contact rays still compiles past the first image, its landing
 *  asking the image that casts them. */
function raysCompile(rt: WebgpuPagesRuntime) {
  const { device } = rt.gpu
  if (!device || !firstImageShown(device)) return false
  const compile = litNeedsPending(rt, NEEDS.contact)
  if (compile) follow(rt, device, compile, () => rt.run.gate.resourcesChanged(CAUSE.programLanded))
  return !!compile
}
