import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { ViewCamera } from '../../camera/world.ts'
import type { ViewHold } from './viewRevision.ts'

/** A replacement describing the identical view is continuous, even when a host hands over a
 * fresh camera wrapper each image. Explicit cuts do not depend on a pose-distance heuristic. A
 * projection switched — perspective to orthographic or back — cuts once, as the reference sets its
 * view's `CameraCut` where the projection's kind differs from the previous image's
 * (`FViewUniformShaderParameters`): no history drawn under the other projection is reprojected. */
export function trackViewCamera(
  view: ViewHold,
  camera: ViewCamera,
  cam: EngineCamera,
  width: number,
  height: number,
) {
  const revision = camera.temporalRevision ?? 0
  const cut =
    view.cameraRevision !== revision ||
    view.perspective !== cam.perspective ||
    (view.camera !== camera && !view.fingerprint.same(cam, width, height))
  view.camera = camera
  view.cameraRevision = revision
  view.perspective = cam.perspective
  if (cut) view.temporalRevision++
  return cut
}
