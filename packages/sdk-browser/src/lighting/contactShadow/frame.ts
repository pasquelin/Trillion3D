import { wantsPixelModels } from '../../materials/surface/subsurface.ts'
import { cameraForward } from '../../camera/forward.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { viewProj } from '../../frame/backend/helpers.ts'

/**
 * Whether the opaque lit passes hold the code of the contact shadows: a light casts a ray of its own
 * (`LightStore.contacts`), or a surface may be of the eye or hair model, whose rays the models make
 * whatever the switch and the lights say (`wantsPixelModels`, the thin target that holds their data being
 * drawn). The key of the program reads it (`ContractKey.contactless`).
 */
export const castsContactShadows = (rt: WebgpuPagesRuntime) =>
  rt.lights.store.contacts > 0 || (!!rt.gpu.surfaces?.hasSubsurface && wantsPixelModels(rt))

/** Whether the lit passes' view carries what the contact shadows' rays project by: the opaque passes cast rays
 *  (`castsContactShadows`), or the translucent programs hold the code for the surfaces that ask
 *  (`BlendModePipelines.scene`). */
export const readsContactView = (rt: WebgpuPagesRuntime) =>
  castsContactShadows(rt) || !!rt.vis.blendPipelines?.scene?.contact

/** The camera's forward axis and the tangent of half its vertical field, a vec4 (`View.contact`). */
const CONTACT: [number, number, number, number] = [0, 0, -1, 1]

/** What a contact shadow's ray takes its length by in screen units, of `cam`: its forward axis and the tangent of half its vertical
 *  field (1 under an orthographic camera), one vec4 rewritten at each call — the lit passes' (`View.contact`) and the wavefront's. */
export function contactViewOf(cam: EngineCamera): Readonly<typeof CONTACT> {
  cameraForward(CONTACT, cam.world)
  CONTACT[3] = cam.perspective ? 1 / cam.projection[5] : 1
  return CONTACT
}

/** Hands the lit passes what their contact shadows' rays read of the view: the matrix the surfaces were
 *  drawn with, the camera's forward axis and the tangent of half its field. */
export function setContactShadowView(
  deferred: Pick<NonNullable<WebgpuPagesRuntime['gpu']['deferred']>, 'setContactShadows'>,
  cam: EngineCamera,
) {
  deferred.setContactShadows(viewProj, contactViewOf(cam))
}
