import type { Primitive } from '../contracts/geometry.ts'
import type { VoxelFile, VoxelGroup } from '../contracts/voxel.ts'
import { VOXEL_BRICK_BYTES } from '../contracts/writtenFormats.ts'
import { sphereUnion } from '../../../math/src/geometry/sphere.ts'
import { length3 } from '../../../math/src/vector/vector.ts'

/**
 * THE BALLS A SKIN'S BRICKS ARE HELD IN: a brick of voxels a joint carries moves its box's corners
 * rigidly by that joint (`sdk-browser/src/modules/deformation/deformWgsl.ts`, `deformVertex`), so
 * the joint's ball (`Primitive.deformation.joints`, the compiler's, over the vertices the pages
 * decode) must hold them too, or the reach the runtime grows a deformed cluster by (`paletteReach`)
 * misses the brick. Measured where a brick becomes a page of a primitive (`voxelJoin.ts`): the one
 * place that knows which primitive draws it — a far group's bricks are its mesh's first
 * primitive's.
 *
 * Cost: eight corners a brick a joint carries, once, as the cache's voxels are joined; never per
 * frame.
 */

/** The joint a brick record names for none (`voxelJoint`, `0xFFFF`). */
const NO_JOINT = 0xffff
/** The share of a corner's magnitude its ball grows by past the corners measured: one float32 step
 *  on each axis, should the device fuse the corner's product and sum into one rounding. */
const CORNER_ROUNDING = 2 ** -22

/** A box corner's coordinate on axis `a`, `cells` voxels from `group`'s origin, as the GPU
 *  decodes it (`voxelBoxCorner`): the product by the side, then the sum with the origin, each a
 *  float32's. */
const cornerOf = (group: VoxelGroup, a: number, cells: number) =>
  Math.fround(group.origin[a] + Math.fround(cells * group.side))

/** The farthest of `corners` from `centre`. */
const farthest = (centre: ArrayLike<number>, corners: readonly number[][]) =>
  corners.reduce(
    (most, p) => Math.max(most, length3(p[0] - centre[0], p[1] - centre[1], p[2] - centre[2])),
    0,
  )

/**
 * Ball `joint` of `joints` — four numbers a joint, its centre then its radius — grown to hold the
 * box `lo`..`hi`: its union with the box's ball (`sphereUnion`), the radius measured again from
 * the new centre to the old ball's far side and to every corner; a joint past `joints` takes the
 * box's ball alone, those between moving nothing (zeros, as the compiler writes one). Then grown
 * by `CORNER_ROUNDING` of its magnitude.
 */
function holdBox(joints: number[], joint: number, lo: number[], hi: number[]) {
  const corners = Array.from({ length: 8 }, (_, k) =>
    [0, 1, 2].map((a) => ((k >> a) & 1 ? hi[a] : lo[a])),
  )
  const middle = [0, 1, 2].map((a) => (lo[a] + hi[a]) / 2)
  const box = [...middle, farthest(middle, corners)]
  const at = joint * 4
  const ball = new Float64Array(at < joints.length ? joints.slice(at, at + 4) : box)
  let radius = ball[3]
  if (at < joints.length) {
    const was = joints.slice(at, at + 4)
    sphereUnion(ball, 0, box, 0)
    const moved = length3(was[0] - ball[0], was[1] - ball[1], was[2] - ball[2])
    radius = Math.max(moved + was[3], farthest(ball, corners))
  }
  radius += CORNER_ROUNDING * (length3(ball[0], ball[1], ball[2]) + radius)
  while (joints.length < at) joints.push(0)
  joints.splice(at, 4, ball[0], ball[1], ball[2], radius)
}

/**
 * Grows the joints' balls of `primitive` to hold the box of every brick of `group` a joint carries,
 * where the GPU draws its corners: the cells `4·corner` and `4·corner + 4` of the brick's record on
 * each axis (`cornerOf`) — every corner its mask's box draws lies between them, a float32 sum
 * rising with its cell (`holdBox`). A primitive with no joint's ball is left: no skin record
 * carries its bricks (`deformedOf`).
 */
export function holdBricks(primitive: Primitive, file: VoxelFile, group: VoxelGroup) {
  const deformation = primitive.deformation
  if (!deformation?.joints.length) return
  const joints = Array.from(deformation.joints)
  const { view } = file
  for (let b = 0; b < group.bricks; b++) {
    const at = file.brickBase + (group.firstBrick + b) * VOXEL_BRICK_BYTES
    const xy = view.getUint32(at + 8, true),
      zj = view.getUint32(at + 12, true)
    if (zj >>> 16 === NO_JOINT) continue
    const corner = [xy & 0xffff, xy >>> 16, zj & 0xffff]
    const lo = corner.map((c, a) => cornerOf(group, a, c * 4)),
      hi = corner.map((c, a) => cornerOf(group, a, c * 4 + 4))
    holdBox(joints, zj >>> 16, lo, hi)
  }
  deformation.joints = joints
}
