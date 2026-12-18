import { BOX_VALUES } from '../../../../math/src/geometry/box.ts'
import { length3 } from '../../../../math/src/vector/vector.ts'
import { CUBE_FACES } from '../sky/read/engine.ts'
import { cubeToScene } from '../sky/skyLight/engine.ts'
import {
  AMBIENT_CUBEMAP_FACE_PERM,
  AMBIENT_CUBEMAP_FACE_SIGN,
} from '../../../../sdk-core/src/lighting/ambientCubemapMips.ts'

/**
 * WHAT A CAPTURE SEES, kept on the CPU: the distances of its cube (`distances.ts`), read back once a
 * capture is made (`seenRead.ts`), folded on the GPU into `SEEN_SIDE` × `SEEN_SIDE` blocks a face
 * (`seenWgsl.ts`), each the farthest distance any of its texels saw — the sky and a texel with no depth as far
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

/** The fold's word for a block with a texel that had no depth (`seenWgsl.ts`): as far as can be. */
export const SEEN_UNKNOWN = 3.0e38

/** Each block's direction in the scene's axes, unit, three numbers a block: its centre on its face,
 *  the cube's own signed permutation of the face's side space (`AMBIENT_CUBEMAP_FACE_PERM`,
 *  `faceDirection`), carried to the scene (`cubeToScene`). */
const DIRECTIONS = (() => {
  const out = new Float32Array(SEEN_BLOCKS * 3)
  for (let block = 0; block < SEEN_BLOCKS; block++) {
    const face = Math.floor(block / (SEEN_SIDE * SEEN_SIDE))
    const x = block % SEEN_SIDE,
      y = Math.floor(block / SEEN_SIDE) % SEEN_SIDE
    const side = [((x + 0.5) / SEEN_SIDE) * 2 - 1, ((y + 0.5) / SEEN_SIDE) * 2 - 1, 1]
    const perm = AMBIENT_CUBEMAP_FACE_PERM[face],
      sign = AMBIENT_CUBEMAP_FACE_SIGN[face]
    const v = cubeToScene([0, 1, 2].map((k) => sign[k] * side[perm[k]]))
    const length = length3(v[0], v[1], v[2])
    for (let k = 0; k < 3; k++) out[block * 3 + k] = v[k] / length
  }
  return out
})()

/** The direction of block `block`, unit, in the scene's axes: what a test checks the faces by.
 *  @internal */
export const blockDirection = (block: number) =>
  [DIRECTIONS[block * 3], DIRECTIONS[block * 3 + 1], DIRECTIONS[block * 3 + 2]] as const

/** The half angle of a block's cone, radians: the half diagonal of a block where a face's blocks are
 *  widest, at its centre, and a hair more, so that a point on a corner is never between two. */
const BLOCK_HALF_ANGLE = Math.atan(Math.SQRT2 / SEEN_SIDE) + 1e-4

/** The farthest distance each block saw, from the fold of the GPU (`seenWgsl.ts`, `SEEN_SIDE` ×
 *  `SEEN_SIDE` a face): a block with no depth as far as can be; none where no block had one — a
 *  sight that says nothing. */
export function seenFromFolded(folded: Float32Array) {
  const far = new Float32Array(SEEN_BLOCKS)
  let known = false
  for (let block = 0; block < SEEN_BLOCKS; block++) {
    const d = folded[block]
    // Read back as a 32-bit float, the word may round past its double: half of it tells it apart.
    const depth = d < SEEN_UNKNOWN / 2
    if (depth) known = true
    far[block] = depth ? d : Infinity
  }
  return known ? far : undefined
}

/** Whether the box `boxes` holds from `at` may show in the cube `seen` holds: a bound that is no
 *  finite number, the eye inside its ball, or a block whose cone meets the ball nearer than what the
 *  block saw. */
export function seesBox(seen: Seen, boxes: ArrayLike<number>, at: number) {
  const { eye, far } = seen
  for (let k = 0; k < BOX_VALUES; k++) if (!Number.isFinite(boxes[at + k])) return true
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
