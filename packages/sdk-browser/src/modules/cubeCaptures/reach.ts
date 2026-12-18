import { clamp } from '../../../../math/src/scalar/reals.ts'
import { BOX_VALUES, boxesOverlap, boxTransform } from '../../../../math/src/geometry/box.ts'
import {
  cubeCaptureCentre,
  type ResolvedCubeCapture,
} from '../../../../sdk-core/src/scene/cubeCapture/contracts.ts'
import { seesBox, type Seen } from './seen.ts'

/**
 * WHAT A CHANGE OF THE SCENE REACHES: the boxes of the world it touched — an object's where it stood
 * and where it stands, a lamp's place grown by its range (`sceneSight.ts` reads them) —, or the whole
 * world, a sun or the sky light. A capture is reached where one of them may show in its cube: where it
 * sees (`seen.ts`), through an opening too; until what it saw is read back, where its reach — a box
 * capture's box, a sphere capture's ball — or the box of a box capture that reach meets holds it.
 * `schedule.ts` asks the captures reached again (`markReached`).
 */

/** The boxes a change touched, six bounds each (minima, then maxima), or the whole world. */
export interface Touched {
  readonly boxes: number[]
  all: boolean
}

/** Nothing touched yet. */
export const untouched = (): Touched => ({ boxes: [], all: false })

/** Whether `t` touched anything. */
export const touchedAny = (t: Touched) => t.all || t.boxes.length > 0

/** `t` forgets what it touched, its list kept. */
export function clearTouched(t: Touched) {
  t.boxes.length = 0
  t.all = false
}

/** `t` touched the box `box` holds from `at`, grown by `grow` metres on each side; none, or one with a
 *  bound that is no finite number, touched the whole world. */
export function touch(t: Touched, box: ArrayLike<number> | undefined, at = 0, grow = 0) {
  let finite = !!box
  for (let k = 0; finite && k < BOX_VALUES; k++) finite = Number.isFinite(box![at + k])
  if (!finite) {
    t.all = true
    return
  }
  for (let k = 0; k < 3; k++) t.boxes.push(box![at + k] - grow)
  for (let k = 3; k < 6; k++) t.boxes.push(box![at + k] + grow)
}

/** The box of a box capture's own space, the cube of two metres its matrix carries. */
const UNIT_BOX = [-1, -1, -1, 1, 1, 1]

/** The world box `capture` reaches, into `out`: a box capture's box carried by its matrix, a sphere
 *  capture's ball's box. */
function reachBox(capture: ResolvedCubeCapture, out: Float64Array) {
  if (capture.shape === 'box') return boxTransform(out, 0, UNIT_BOX, 0, capture.matrix)
  const centre = cubeCaptureCentre(capture),
    r = capture.influenceRadius
  for (let k = 0; k < 3; k++) {
    out[k] = centre[k] - r
    out[3 + k] = centre[k] + r
  }
}

/** The world boxes a capture and another reach, scratch. */
const reach = new Float64Array(BOX_VALUES),
  other = new Float64Array(BOX_VALUES)

/** Whether the ball of `capture` meets the box `boxes` holds from `at`: the box's nearest point to
 *  its centre lies within its radius. */
function ballMeets(capture: ResolvedCubeCapture, boxes: ArrayLike<number>, at: number) {
  const centre = cubeCaptureCentre(capture)
  let square = 0
  for (let k = 0; k < 3; k++) {
    const nearest = clamp(centre[k], boxes[at + k], boxes[at + 3 + k])
    square += (nearest - centre[k]) ** 2
  }
  return square <= capture.influenceRadius ** 2
}

/** Whether the box `boxes` holds from `at` meets the reach of `capture`, its world box `reach` holds. */
const ownReachMeets = (capture: ResolvedCubeCapture, boxes: ArrayLike<number>, at: number) =>
  capture.shape === 'box' ? boxesOverlap(reach, 0, boxes, at) : ballMeets(capture, boxes, at)

/** Whether the box `boxes` holds from `at` lies in the reach of `capture` (its world box `reach`
 *  holds), or in the box of a box capture of `captures` that reach meets: what the capture may see
 *  until what it saw is read back — a room seen through an opening is most often another's box. */
function grownReachMeets(
  capture: ResolvedCubeCapture,
  captures: readonly ResolvedCubeCapture[],
  boxes: ArrayLike<number>,
  at: number,
) {
  if (ownReachMeets(capture, boxes, at)) return true
  for (const touching of captures) {
    if (touching === capture || touching.shape !== 'box') continue
    reachBox(touching, other)
    if (boxesOverlap(reach, 0, other, 0) && boxesOverlap(other, 0, boxes, at)) return true
  }
  return false
}

/** Whether the change `t` may show in the cube of `capture`: in its reach — hidden from its point, an
 *  object there still shades and lights what it sees —, or in its sight `seen` where it was read back
 *  (`seesBox`), else, until then, in its reach grown to the box captures it meets, among `captures`. */
export function reaches(
  capture: ResolvedCubeCapture,
  t: Touched,
  seen?: Seen,
  captures: readonly ResolvedCubeCapture[] = [],
) {
  if (t.all) return true
  const { boxes } = t
  reachBox(capture, reach)
  for (let at = 0; at < boxes.length; at += BOX_VALUES)
    if (
      seen
        ? ownReachMeets(capture, boxes, at) || seesBox(seen, boxes, at)
        : grownReachMeets(capture, captures, boxes, at)
    )
      return true
  return false
}
