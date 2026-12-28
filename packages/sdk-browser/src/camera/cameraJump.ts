import { DEG2RAD } from '../../../math/src/constants.ts'
import { sameElements } from '../../../math/src/matrix/matrixElements.ts'
import { length3 } from '../../../math/src/vector/vector.ts'
import type { EngineCamera } from './engineCamera.ts'

/** The eye's move from one frame entry to the next, in metres, past which the camera is taken to
 *  have been put there, not moved: no camera travels 6 km a second. */
export const CAMERA_JUMP_METRES = 100

/** The turn of one of the camera's three axes from one frame entry to the next, in degrees, past
 *  which the camera is taken to have been put there. */
const CAMERA_JUMP_DEGREES = 75
const JUMP_COSINE = Math.cos(CAMERA_JUMP_DEGREES * DEG2RAD)

/** The cosine of the angle between the axes at `at` (0, 4 or 8: a column) of the column-major world
 *  matrices `a` and `b`, each column's length divided out; 1, no turn, for an axis of no length. */
function axisCosine(a: ArrayLike<number>, b: ArrayLike<number>, at: number) {
  const ax = a[at],
    ay = a[at + 1],
    az = a[at + 2],
    bx = b[at],
    by = b[at + 1],
    bz = b[at + 2]
  const lengths = length3(ax, ay, az) * length3(bx, by, bz)
  return lengths > 0 ? (ax * bx + ay * by + az * bz) / lengths : 1
}

/** How far the eye of a camera at `now` stands from one at `before` (column-major world matrices):
 *  the whole move under a perspective, its share across the view's axis under an orthographic
 *  projection (`orthographic`), which draws the same image wherever its eye stands along its axis
 *  — the engine moves it onto its near plane there (`orthoPlanes`, `world.ts`). */
function eyeMove(before: ArrayLike<number>, now: ArrayLike<number>, orthographic: boolean) {
  const dx = now[12] - before[12],
    dy = now[13] - before[13],
    dz = now[14] - before[14]
  const whole = length3(dx, dy, dz)
  const axis = length3(now[8], now[9], now[10])
  if (!orthographic || !(axis > 0)) return whole
  const along = (dx * now[8] + dy * now[9] + dz * now[10]) / axis
  return Math.sqrt(Math.max(whole * whole - along * along, 0))
}

/** Whether a camera at `now` stands more than `metres` from one at `before` (`eyeMove`), or has one of its right, up and back axes
 *  turned past the angle of cosine `cosine` (column-major world matrices). */
function cameraPast(
  before: ArrayLike<number>,
  now: ArrayLike<number>,
  orthographic: boolean,
  metres: number,
  cosine: number,
) {
  return (
    eyeMove(before, now, orthographic) > metres ||
    axisCosine(before, now, 0) < cosine ||
    axisCosine(before, now, 4) < cosine ||
    axisCosine(before, now, 8) < cosine
  )
}

/** @internal Whether a camera at `now` is one at `before` put elsewhere (column-major world matrices): its
 *  eye moved past `CAMERA_JUMP_METRES`, or one of its axes turned past `CAMERA_JUMP_DEGREES`. */
export function cameraJumped(
  before: ArrayLike<number>,
  now: ArrayLike<number>,
  orthographic = false,
) {
  return cameraPast(before, now, orthographic, CAMERA_JUMP_METRES, JUMP_COSINE)
}

/** Whether a camera has left the place it was last held at by more than `metres`, or `degrees` of turn, or changed its lens (its projection):
 *  what is made for one place of the camera and kept while it stays near. The first reading has left; nothing is allocated per read. */
export function createCameraReach(metres: number, degrees: number) {
  const world = new Float64Array(16),
    projection = new Float64Array(16)
  const cosine = Math.cos(degrees * DEG2RAD)
  let held = false
  return {
    left: (cam: Pick<EngineCamera, 'world' | 'projection' | 'perspective'>) =>
      !held ||
      !sameElements(projection, cam.projection) ||
      cameraPast(world, cam.world, cam.perspective === 0, metres, cosine),
    hold(cam: Pick<EngineCamera, 'world' | 'projection'>) {
      world.set(cam.world)
      projection.set(cam.projection)
      held = true
    },
  }
}

/**
 * THE JUMP OF A VIEW'S CAMERA, read at each frame entry: whether the camera moved since the last
 * entry as no continuous motion does (`cameraJumped`). A page that puts its camera elsewhere by
 * writing its pose — a cut between two shots, a teleport — cuts the view's histories as one that
 * moves `temporalRevision` does (`../frame/view/viewCamera.ts`). Each view holds its own
 * (`ViewHold.jump`); its first reading holds the camera and finds no jump. Allocates nothing per read.
 */
export function createCameraJump() {
  const world = new Float64Array(16)
  let held = false
  return {
    /** Whether `cam` jumped from the camera the last call held; `cam`'s held from then on. */
    read(cam: Pick<EngineCamera, 'world' | 'perspective'>) {
      const jumped = held && cameraJumped(world, cam.world, cam.perspective === 0)
      world.set(cam.world)
      held = true
      return jumped
    },
  }
}
