import { HALF_PI } from '../../../../../math/src/constants.ts'
import type { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import { Quaternion } from '../../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../../sdk-core/src/world/math/vector3.ts'
import { length2 } from '../../../../../math/src/vector/vector.ts'
import type { buildTransformHandles, TransformPart } from './transformHandles.ts'
import type { TransformMode } from './transformMath.ts'

type Parts = ReturnType<typeof buildTransformHandles>

/** Past this share of its length toward the camera, an axis is seen end on; under that other
 *  share, a ring or a square around it is seen edge on — and a ring is seen down its axis while
 *  the eye stands off it by less than that share. */
const END_ON = 0.99,
  EDGE_ON = 0.05

/** The axes the handles stand on, unit vectors, as `root` turns them. */
const UNIT = { x: new Vector3(1, 0, 0), y: new Vector3(0, 1, 0), z: new Vector3(0, 0, 1) }
/** The turn that lays a ring built around `+z` around each axis (`transformHandles.ts`), and its
 *  inverse. */
const AROUND = {
  x: new Quaternion().setFromAxisAngle(UNIT.y, HALF_PI),
  y: new Quaternion().setFromAxisAngle(UNIT.x, HALF_PI),
  z: new Quaternion(),
}
const BACK = {
  x: AROUND.x.clone().invert(),
  y: AROUND.y.clone().invert(),
  z: new Quaternion(),
}
const axisNow = new Vector3(),
  ahead = new Vector3(),
  eye = new Vector3(),
  inRing = new Vector3(),
  turn = new Quaternion(),
  spin = new Quaternion()

/** The direction toward the eye from the handles' centre, in the handles' own frame, written into
 *  `eye`: toward the camera in a perspective view, against the view in an orthographic one. */
function eyeOf(camera: Camera, parts: Parts) {
  const { root } = parts
  if (camera.projection === 'orthographic') eye.copy(ahead).negate()
  else camera.getWorldPosition(eye).sub(root.position)
  return eye.applyQuaternion(turn.copy(root.quaternion).invert())
}

/**
 * Turns `part` toward the eye (`eye`, the handles' frame) and says whether it is drawn, as three.js
 * turns its rotate handles each frame: a ring of the screen faces the camera, always drawn; a half
 * ring turns about its axis until its middle faces the eye, drawn unless the view looks down that
 * axis — then the whole ring is drawn in its stead, as Unreal draws a full ring in an orthographic
 * view that faces it (`bIsOrthoDrawingFullRing`).
 */
function faceEye(part: TransformPart, camera: Camera, parts: Parts) {
  const { mesh, facing, axis } = part
  if (facing === 'camera') {
    camera.getWorldQuaternion(spin)
    mesh.quaternion.copy(turn.copy(parts.root.quaternion).invert().multiply(spin))
    return true
  }
  inRing.copy(eye).applyQuaternion(BACK[axis!])
  const lookedDown = length2(inRing.x, inRing.y) < EDGE_ON * inRing.length()
  if (facing === 'whole') return lookedDown
  // The half ring spans the turn from +x to −x through +y: its middle, +y, turned to the eye.
  spin.setFromAxisAngle(UNIT.z, Math.atan2(inRing.y, inRing.x) - HALF_PI)
  mesh.quaternion.copy(turn.copy(AROUND[axis!]).multiply(spin))
  return !lookedDown
}

/**
 * Shows, turns and hides the parts of `mode` as `camera` sees them. In an orthographic view the
 * parts seen end on or edge on are hidden, as Unreal does not draw the axis of its widget that
 * points at the camera (`ShouldDrawAxis`): an arrow, shaft or cube along an axis that points at
 * the camera, a ring or square around an axis lying across the view; a perspective view shows them
 * all. A part that turns with the view (`TransformPart.facing`) is turned toward the eye
 * (`faceEye`). Only the parts of `mode`, the one drawn, are read. Returns whether a part of the
 * mode's group was shown or hidden — one that turns is drawn apart, shown or hidden by its own
 * guide.
 */
export function showParts(camera: Camera, parts: Parts, mode: TransformMode) {
  const ortho = camera.projection === 'orthographic'
  if (ortho) camera.getWorldDirection(ahead)
  if (parts.turning.length) eyeOf(camera, parts)
  let moved = false
  for (const part of parts.parts) {
    const { mesh, axis, lies, mode: of, facing } = part
    if (of !== mode) continue
    let shown = true
    if (ortho && axis) {
      const along = Math.abs(
        axisNow.copy(UNIT[axis]).applyQuaternion(parts.root.quaternion).dot(ahead),
      )
      shown = lies === 'along' ? along < END_ON : along > EDGE_ON
    }
    if (facing) shown = faceEye(part, camera, parts) && shown
    if (mesh.visible === shown) continue
    mesh.visible = shown
    if (!facing) moved = true
  }
  return moved
}
