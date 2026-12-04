import { clamp } from '../../../../math/src/scalar/reals.ts'
import { BOX_VALUES, boxesOverlap, boxTransform } from '../../../../math/src/geometry/box.ts'
import {
  cubeCaptureCentre,
  type ResolvedCubeCapture,
} from '../../../../sdk-core/src/scene/cubeCapture/contracts.ts'

/**
 * WHAT A CHANGE OF THE SCENE REACHES: the boxes of the world it touched — an object's where it stood
 * and where it stands, a lamp's place grown by its range (`sceneSight.ts` reads them) —, or the whole
 * world, a sun or the sky light. A capture is reached where one of them meets its reach: a box
 * capture's box (the world box that holds it), a sphere capture's ball. `schedule.ts` asks the
 * captures reached again (`markReached`).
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

/** `t` touched the box `box` holds from `at`, grown by `grow` metres on each side; none touched the
 *  whole world. */
export function touch(t: Touched, box: ArrayLike<number> | undefined, at = 0, grow = 0) {
  if (!box) {
    t.all = true
    return
  }
  for (let k = 0; k < 3; k++) t.boxes.push(box[at + k] - grow)
  for (let k = 3; k < 6; k++) t.boxes.push(box[at + k] + grow)
}

/** The box of a box capture's own space, the cube of two metres its matrix carries. */
const UNIT_BOX = [-1, -1, -1, 1, 1, 1]

/** The world box a box capture reaches, scratch. */
const reach = new Float64Array(BOX_VALUES)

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

/** Whether the change `t` reaches `capture`. */
export function reaches(capture: ResolvedCubeCapture, t: Touched) {
  if (t.all) return true
  const { boxes } = t
  const box = capture.shape === 'box'
  if (box) boxTransform(reach, 0, UNIT_BOX, 0, capture.matrix)
  for (let at = 0; at < boxes.length; at += BOX_VALUES)
    if (box ? boxesOverlap(reach, 0, boxes, at) : ballMeets(capture, boxes, at)) return true
  return false
}
