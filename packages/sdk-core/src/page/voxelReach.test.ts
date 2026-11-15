import test from 'node:test'
import assert from 'node:assert/strict'
import type { ClusterManifest, Primitive } from '../contracts/geometry.ts'
import type { VoxelFile, VoxelGroup } from '../contracts/voxel.ts'
import { VOXEL_BRICK_BYTES, VOXEL_RECORD_BYTES } from '../contracts/writtenFormats.ts'
import { joinVoxelLevels } from './voxelJoin.ts'

/** Each brick of the fixture: its occupancy bit, its corner in bricks, its joint (`0xFFFF`
 *  none). */
const BRICKS = [
  { bit: 0, corner: [3, 1, 2], joint: 0 },
  { bit: 63, corner: [0, 0, 0], joint: 5 },
  { bit: 21, corner: [1, 2, 0], joint: 0xffff },
]

/** A mesh's far group of `BRICKS`, its voxels a quarter of a unit a side from a corner on no
 *  grid. */
function file(): VoxelFile {
  const bytes = new ArrayBuffer(BRICKS.length * (VOXEL_BRICK_BYTES + VOXEL_RECORD_BYTES))
  const view = new DataView(bytes)
  BRICKS.forEach(({ bit, corner: [x, y, z], joint }, b) => {
    const at = b * VOXEL_BRICK_BYTES
    view.setUint32(at + (bit < 32 ? 0 : 4), 2 ** (bit % 32), true)
    view.setUint32(at + 8, x | (y << 16), true)
    view.setUint32(at + 12, z | (joint << 16), true)
  })
  const group: VoxelGroup = {
    ...{ primitive: null, group: 0, firstBrick: 0, bricks: BRICKS.length },
    ...{ firstVoxel: 0, voxels: BRICKS.length, error: 1, parentError: Infinity },
    side: Math.fround(0.25),
    origin: [Math.fround(-1.3), Math.fround(0.7), Math.fround(2.1)],
  }
  return { groups: [group], view, brickBase: 0, voxelBase: BRICKS.length * VOXEL_BRICK_BYTES }
}

/** A skinned primitive of mesh 0: one root page, joint 0's ball round its vertices, joint 1
 *  none. */
function primitive(): Primitive {
  const page = {
    ...{ id: 0, url: '', sha256: '', bytes: 0, count: 3, role: 'exact', level: 0, lodError: 0 },
    ...{ min: [0.4, 0.4, 0.4], max: [0.6, 0.6, 0.6], sphere: [0.5, 0.5, 0.5, 0.2] },
    ...{ parentError: null, parentSphere: null, group: null, source: null },
  }
  return {
    ...{ mesh: 0, primitive: 0, pass: 'exact-clusters', clusterStrategy: 'dag-groups' },
    pages: [page],
    structure: { version: 1, roots: [0], groups: [] },
    deformation: { joints: [0.5, 0.5, 0.5, 0.1, 0, 0, 0, 0], targets: [] },
  } as unknown as Primitive
}

/** Axis `a` of a corner `cells` voxels from `group`'s origin, as the GPU decodes it
 *  (`voxelBoxCorner`): float32 products and sums. */
const decoded = (group: VoxelGroup, a: number, cells: number) =>
  Math.fround(group.origin[a] + Math.fround(cells * group.side))

// Behaviour: a brick its joint carries draws its box's corners where that joint moves them, so the
// joint's ball holds every corner of the box the GPU decodes — joint 0's grown from the ball of its
// vertices, which it still holds; joint 5, past the balls, takes the brick's, the joints between
// moving nothing —, where the compiler's balls held the vertices alone. A brick no joint carries
// grows no ball.
test("a skin's bricks lie in the balls of the joints that carry them", () => {
  const voxels = file(),
    skinned = primitive()
  const joined = joinVoxelLevels({ primitives: [skinned] } as unknown as ClusterManifest, voxels)
  assert.equal(joined.joined, 1)
  const joints = skinned.deformation!.joints
  assert.equal(joints.length, 6 * 4)
  assert.deepEqual(joints.slice(8, 20), Array(12).fill(0))
  const group = voxels.groups[0]
  for (const { corner, joint } of BRICKS.filter((brick) => brick.joint !== 0xffff)) {
    const ball = joints.slice(joint * 4, joint * 4 + 4)
    for (let k = 0; k < 8; k++) {
      const p = corner.map((c, a) => decoded(group, a, c * 4 + ((k >> a) & 1) * 4))
      const gap = Math.hypot(p[0] - ball[0], p[1] - ball[1], p[2] - ball[2])
      assert.ok(gap <= ball[3], `joint ${joint}, corner ${k}: ${gap} past ${ball[3]}`)
    }
  }
  const moved = Math.hypot(joints[0] - 0.5, joints[1] - 0.5, joints[2] - 0.5)
  assert.ok(moved + 0.1 <= joints[3], 'joint 0 still holds its vertices')
})
