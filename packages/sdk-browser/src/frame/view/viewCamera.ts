import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { ViewCamera } from '../../camera/world.ts'
import type { ViewHold } from './viewRevision.ts'

/** A replacement describing the identical view is continuous, even when a host hands over a
 * fresh camera wrapper each image. A cut is explicit — the camera's `temporalRevision` moved — or
 * the camera was put elsewhere: its eye or one of its axes jumped from the last frame entry's as no
 * continuous motion does (`ViewHold.jump`, `../../camera/cameraJump.ts`), as the reference resets a
 * view on a large camera movement, so a page that teleports its camera by writing its pose leaves
 * no history of the view before. A projection switched — perspective to orthographic or back —
 * cuts once, as the reference sets its view's `CameraCut` where the projection's kind differs from
 * the previous image's (`FViewUniformShaderParameters`): no history drawn under the other
 * projection is reprojected. */
export function trackViewCamera(
  view: ViewHold,
  camera: ViewCamera,
  cam: EngineCamera,
  width: number,
  height: number,
) {
  const revision = camera.temporalRevision ?? 0
  // Read at every entry, so the jump holds the camera of the last.
  const jumped = view.jump.read(cam)
  const cut =
    jumped ||
    view.cameraRevision !== revision ||
    view.perspective !== cam.perspective ||
    (view.camera !== camera && !view.fingerprint.same(cam, width, height))
  view.camera = camera
  view.cameraRevision = revision
  view.perspective = cam.perspective
  if (cut) view.temporalRevision++
  return cut
}
