import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import type { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import type { ViewCamera } from '../../camera/world.ts'
import { drawnAspect } from '../../api/viewportApi.ts'
import { drawnRect, rectAspect } from './viewRect.ts'
import type { ViewRect } from './views.ts'
import { createOrbitCameraControls } from '../../camera/controls/orbitControls.ts'
import { createFlyCameraControls } from '../../camera/controls/flyControls.ts'
import { createFirstPersonCameraControls } from '../../camera/controls/firstPersonControls.ts'
import { createVehicleCameraControls } from '../../camera/controls/vehicleControls.ts'
import { createTrackballCameraControls } from '../../camera/controls/trackballControls.ts'
import { createPanZoomCameraControls } from '../../camera/controls/panZoomControls.ts'
import { drawnZoom } from '../../../../math/src/projection/camera.ts'
import type { ControlCamera } from '../../camera/controls/types.ts'
import { families } from '../host/families.ts'

/**
 * The ways a page can steer the camera with the mouse and keyboard, or `'none'`. `'firstPerson'`
 * moves a camera; `'character'` moves a body — mass, gravity, jumps, collisions with the
 * world's physics — and looks through its eyes; `'avatar'` is an avatar `world.controls.possess` took,
 * its camera on its arm camera. `'fly'` and `'firstPerson'` move at
 * `world.controls.movementSpeed` and turn at `world.controls.lookSpeed`.
 */
export type WorldControls =
  | 'orbit'
  | 'fly'
  | 'firstPerson'
  | 'character'
  | 'avatar'
  | 'vehicle'
  | 'trackball'
  | 'panZoom'
  | 'none'

const position = new Vector3(),
  rotation = new Quaternion(),
  scale = new Vector3()

/**
 * Puts the world's camera on the one a session draws from: its world pose, ancestors resolved,
 * and its optics, at the shape of the canvas. The session's camera is its own object; the world's
 * is copied onto it number by number, never handed in.
 */
export function copyWorldCamera(camera: Camera, into: ViewCamera, aspect: number) {
  camera.updateWorldMatrix(true, false)
  camera.matrixWorld.decompose(position, rotation, scale)
  into.position.set(position.x, position.y, position.z)
  into.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w)
  // The target's offset from the eye, in the page camera's frame, which its world scale shapes:
  // in the copy's, which carries a rotation alone, it is that offset scaled.
  const { x, y, z } = camera.viewTarget
  into.viewTarget.set(x * scale.x, y * scale.y, z * scale.z)
  into.fov = camera.fov
  into.near = camera.near
  into.far = camera.far
  // The overscan widens the picture as a lower zoom does (`drawnZoom`): the engine draws the wider frustum.
  into.zoom = drawnZoom(camera)
  into.aspect = aspect
  const { left, right, top, bottom, fitAspect } = camera
  const box = camera.projection === 'orthographic' ? { left, right, top, bottom, fitAspect } : null
  // The box is handed on as declared, fitted where the projection is composed, at the shape it
  // is drawn at: the engine composes its own projection from it (`engineCamera.ts`).
  into.orthographic = box
  into._viewSet = camera._viewSet
  into.drawnFrom = camera
  into.updateProjectionMatrix()
  into.updateMatrixWorld()
}

const drawn: ViewRect = { x: 0, y: 0, width: 0, height: 0 }

/** Puts a session's camera on the page's `camera()`, at the shape of `canvas` — of the rectangle of
 *  it the main view is drawn over (`viewport()`, `world.viewport`), where there is one, and of the
 *  part of either at the camera's own shape where it keeps one (`drawnRect`) —: before the session
 *  reads anything for its first frame, then before every frame. */
export const followPageCamera =
  (camera: () => Camera, canvas: HTMLCanvasElement, viewport: () => ViewRect | undefined) =>
  (into: ViewCamera) => {
    const page = camera(),
      rect = drawnRect(canvas, viewport(), page, drawn)
    copyWorldCamera(page, into, rect ? rectAspect(canvas, rect) : drawnAspect(canvas))
  }

/** The controller a world drives its camera with, `none` for a page that poses it itself; `null`
 *  too for the character and an avatar while their family is on its way (`avatarUse.ts`). */
export function worldControls(kind: WorldControls, camera: ControlCamera, surface: HTMLElement) {
  switch (kind) {
    case 'orbit':
      return createOrbitCameraControls(camera, surface)
    case 'fly':
      return createFlyCameraControls(camera, surface)
    case 'firstPerson':
      return createFirstPersonCameraControls(camera, surface)
    case 'character':
    case 'avatar':
      return families.avatar.get()?.avatarCameraControls(kind, camera, surface) ?? null
    case 'vehicle':
      return createVehicleCameraControls(camera, surface)
    case 'trackball':
      return createTrackballCameraControls(camera, surface)
    case 'panZoom':
      return createPanZoomCameraControls(camera, surface)
    default:
      return null
  }
}
