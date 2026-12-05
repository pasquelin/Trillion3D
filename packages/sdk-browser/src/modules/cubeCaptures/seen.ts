import { fromHalf } from '../../../../math/src/float/half.ts'
import { BOX_VALUES } from '../../../../math/src/geometry/box.ts'
import { length3 } from '../../../../math/src/vector/vector.ts'
import { CUBE_FACES } from '../sky/read/engine.ts'
import { cubeToScene } from '../sky/skyLight/engine.ts'

/**
 * WHAT A CAPTURE SEES, kept on the CPU: the distances of its cube (`distances.ts`), read back once a
 * capture is made (`readSeen`, `captureDraw.ts`) and folded into `SEEN_SIDE` × `SEEN_SIDE` blocks a
 * face, each the farthest distance any of its texels saw — the sky and a texel with no depth as far
 * as can be. A change of the scene reaches the capture where it may show in its cube: a box some
 * block's direction cone meets nearer than what that block saw (`seesBox`). A painting in the room
 * beyond an arch reaches the capture of the room before it, which sees it through the arch, whatever
 * its box; one behind a wall it sees reaches it not.
 */

/** The blocks of a face's side. */
export const SEEN_SIDE = 16

/** The blocks of a cube. */
const SEEN_BLOCKS = CUBE_FACES * SEEN_SIDE * SEEN_SIDE

/** How much nearer than the block's farthest distance a box must come, metres, to be held behind
 *  it: the distances' half float and a surface lying on the box's face. */
const SEEN_MARGIN = 0.05

/** A capture's sight: the point it is seen from, scene metres, and each block's farthest distance. */
export interface Seen {
  readonly eye: readonly number[]
  readonly far: Float32Array
}

/** The direction, in the cube's frame, of the point `s`, `t` (each from −1 to 1, `t` down) of face
 *  `face`: the cube's own convention, the frame the captures are read in (`sceneToCube`). */
function cubeDirection(face: number, s: number, t: number) {
  switch (face) {
    case 0:
      return [1, -t, -s]
    case 1:
      return [-1, -t, s]
    case 2:
      return [s, 1, t]
    case 3:
      return [s, -1, -t]
    case 4:
      return [s, -t, 1]
    default:
      return [-s, -t, -1]
  }
}

/** Each block's direction in the scene's axes, unit, three numbers a block. */
const DIRECTIONS = (() => {
  const out = new Float32Array(SEEN_BLOCKS * 3)
  for (let block = 0; block < SEEN_BLOCKS; block++) {
    const face = Math.floor(block / (SEEN_SIDE * SEEN_SIDE))
    const x = block % SEEN_SIDE,
      y = Math.floor(block / SEEN_SIDE) % SEEN_SIDE
    const v = cubeToScene(
      cubeDirection(face, ((x + 0.5) / SEEN_SIDE) * 2 - 1, ((y + 0.5) / SEEN_SIDE) * 2 - 1),
    )
    const length = length3(v[0], v[1], v[2])
    for (let k = 0; k < 3; k++) out[block * 3 + k] = v[k] / length
  }
  return out
})()

/** The half angle of a block's cone, radians: the half diagonal of a block where a face's blocks are
 *  widest, at its centre. */
const BLOCK_HALF_ANGLE = Math.atan(Math.SQRT2 / SEEN_SIDE)

/** The farthest distance each block of a cube of side `side` saw, from its distances as half floats,
 *  `row` halves a row and `side` rows a face (`copyTextureToBuffer`'s layout); none where no texel
 *  had a depth — a sight that says nothing. */
export function seenFrom(halves: Uint16Array, side: number, row: number) {
  const far = new Float32Array(SEEN_BLOCKS)
  const per = Math.max(1, side / SEEN_SIDE)
  let known = false
  for (let face = 0; face < CUBE_FACES; face++)
    for (let y = 0; y < side; y++)
      for (let x = 0; x < side; x++) {
        const d = fromHalf(halves[(face * side + y) * row + x])
        if (d > 0) known = true
        const block =
          (face * SEEN_SIDE + Math.min(SEEN_SIDE - 1, Math.floor(y / per))) * SEEN_SIDE +
          Math.min(SEEN_SIDE - 1, Math.floor(x / per))
        far[block] = Math.max(far[block], d > 0 && Number.isFinite(d) ? d : Infinity)
      }
  return known ? far : undefined
}

/** Whether the box `boxes` holds from `at` may show in the cube `seen` holds: the eye inside its
 *  ball, or a block whose cone meets the ball nearer than what the block saw. */
export function seesBox(seen: Seen, boxes: ArrayLike<number>, at: number) {
  const { eye, far } = seen
  let square = 0
  const v = [0, 0, 0]
  for (let k = 0; k < 3; k++) {
    v[k] = (boxes[at + k] + boxes[at + 3 + k]) / 2 - eye[k]
    square += ((boxes[at + 3 + k] - boxes[at + k]) / 2) ** 2
  }
  const radius = Math.sqrt(square)
  const length = length3(v[0], v[1], v[2])
  if (length <= radius) return true
  const near = length - radius - SEEN_MARGIN
  const cone = Math.cos(Math.min(Math.PI, BLOCK_HALF_ANGLE + Math.asin(radius / length)))
  for (let block = 0; block < SEEN_BLOCKS; block++) {
    if (near > far[block]) continue
    const d = block * 3
    const along = DIRECTIONS[d] * v[0] + DIRECTIONS[d + 1] * v[1] + DIRECTIONS[d + 2] * v[2]
    if (along >= cone * length) return true
  }
  return false
}

/** Whether one of the boxes of `boxes` may show in the cube `seen` holds (`seesBox`). */
export function seesAny(seen: Seen, boxes: ArrayLike<number>) {
  for (let at = 0; at < boxes.length; at += BOX_VALUES) if (seesBox(seen, boxes, at)) return true
  return false
}
