import { DEG2RAD } from '../../../math/src/constants.ts'
import { length3 } from '../../../math/src/vector/vector.ts'
import type { EngineCamera } from './engineCamera.ts'

/** The eye's move from one frame entry to the next, in metres, past which the camera is taken to
 *  have been put there, not moved: no camera travels 6 km a second. The reference's camera cut
 *  translation threshold, and the streaming's teleport (`../geometry/partition/sourceVelocity.ts`). */
export const CAMERA_JUMP_METRES = 100

/** The turn of one of the camera's three axes from one frame entry to the next, in degrees, past
 *  which the camera is taken to have been put there: the reference's large camera movement. */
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

/** @internal Whether a camera at `now` is one at `before` put elsewhere (column-major world
 *  matrices): its eye moved past `CAMERA_JUMP_METRES` (`eyeMove`), or its right, up or back axis
 *  turned past `CAMERA_JUMP_DEGREES`. A view reads it through its jump (`createCameraJump`);
 *  read by name by `cameraJump.test.ts`. */
export function cameraJumped(
  before: ArrayLike<number>,
  now: ArrayLike<number>,
  orthographic = false,
) {
  return (
    eyeMove(before, now, orthographic) > CAMERA_JUMP_METRES ||
    axisCosine(before, now, 0) < JUMP_COSINE ||
    axisCosine(before, now, 4) < JUMP_COSINE ||
    axisCosine(before, now, 8) < JUMP_COSINE
  )
}

/**
 * THE JUMP OF A VIEW'S CAMERA, read at each frame entry: whether the camera moved since the last
 * entry as no continuous motion does (`cameraJumped`). A page that puts its camera elsewhere by
 * writing its pose — a cut between two shots, a teleport — cuts the view's histories as one that
 * moves `temporalRevision` does (`../frame/view/viewCamera.ts`): the reference resets a view's
 * histories on a large camera movement whatever the host declares. Each view holds its own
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
