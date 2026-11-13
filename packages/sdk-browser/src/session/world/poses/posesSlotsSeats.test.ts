// The motion of an instance follows it through what a scene streaming in does to its rows (#1598):
// a cut packed frames before it replaces the running one, after a held frame or not; a mesh handed
// over to the rows it moved to — in the frame its list was compacted, its new rows holding poses
// no frame drew —, measured from the rows it left; a model's instances written outside a frame's
// write. Run as the engine runs a frame, over a fake device (`posesSlots.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../../sdk-core/src/world/geometry/index.ts'
import { createPlacementRows, type PlacementRows } from '../../../placement/rows/rows.ts'
import type { Seat } from '../batches.ts'
import type { RowFollowSend } from './poseState.ts'
import { createWorldModels } from '../models/models.ts'
import { createWorldRanks } from '../ranks.ts'
import { loadedModel, meshLinks } from '../models/models.fixture.ts'
import { placementIndex } from '../models/loadedModel.ts'
import { ModelInstances } from '../models/modelInstances.ts'
import { createWorldPoses } from './poses.ts'
import { box, lookout } from './posesSlots.fixture.ts'

test('a cut packed frames before it replaces the running one: each box follows the pose it was drawn at, not the one it had when the cut was packed', () => {
  const lit = lookout(8)
  lit.show([box(1), box(2), box(3), box(4)])
  lit.frame()
  // The grown cut is packed now; its composed placements keep these poses till its first pass.
  lit.pack()
  lit.show([box(2), box(3), box(4), box(5)])
  lit.frame()
  lit.show([box(3), box(4), box(5), box(6)])
  lit.frame()
  const drawn = [0, 1, 2, 3].map(lit.poseAt)
  lit.show([box(4), box(5), box(6)], 3)
  lit.frame(true, true)
  assert.deepEqual([0, 1, 2].map(lit.previousAt), [drawn[1], drawn[2], drawn[3]])
})

test('a cut replacing the running one after a held frame keeps the follows that frame copied', () => {
  const lit = lookout(8)
  lit.show([box(1), box(2), box(3), box(4)])
  lit.frame()
  const drawn = [0, 1, 2, 3].map(lit.poseAt)
  lit.show([box(2), box(3), box(4)], 3)
  // Held: the follows are copied as it opens, nothing drawn. The next frame writes nothing, and the
  // scene's grown cut replaces the running one in it.
  lit.frame(false)
  lit.frame(true, true)
  assert.deepEqual([0, 1, 2].map(lit.previousAt), [drawn[1], drawn[2], drawn[3]])
})

test('a list compacted in the frame its mesh is handed over to the rows it moved to: each box follows its own slot there', () => {
  const lit = lookout(6, true)
  lit.show([box(1), box(2), box(3)])
  lit.frame()
  const drawn = [0, 1, 2].map(lit.poseAt)
  lit.show([box(2), box(3)])
  // Its new rows draw it from this frame: the world writes them as it hands it over, and, lent no
  // follow of the rows it left, tells the moves at the frame's write (`PoseState.heldMoves`).
  lit.handOver(false)
  lit.frame()
  assert.deepEqual([lit.previousAt(0), lit.previousAt(1)], [drawn[1], drawn[2]])
})

test('a mesh handed over to the rows it moved to: each box measured from where the last frame drew it, in the rows it left, whatever its new rows held', () => {
  const lit = lookout(6, true, true)
  lit.show([box(1), box(2), box(3)])
  lit.frame()
  // Its parent turns: the rows it is drawn from follow it, those it moves to keep the poses their
  // roots joined at.
  lit.turn(0.4)
  lit.frame()
  const drawn = [0, 1, 2].map(lit.poseAt)
  // Handed over in the very write its list is compacted.
  lit.show([box(2), box(3)])
  lit.handOver()
  lit.frame()
  assert.deepEqual([lit.previousAt(0), lit.previousAt(1)], [drawn[1], drawn[2]])
})

test('a mesh of one row handed over tells its new row the row it left', () => {
  const poses = createWorldPoses()
  const mesh = object.mesh(geometry.box(1, 1, 1))
  const seatAt = (row: number) =>
    ({ batch: { rows: createPlacementRows(4) }, row }) as unknown as Seat
  const from = seatAt(2),
    to = seatAt(1)
  const told: unknown[] = []
  const follow: RowFollowSend = (rows, moves, count, left) =>
    void told.push([rows, Array.from(moves).slice(0, count * 2), left])
  poses.writeSeat(mesh, to, true, { from, follow })
  assert.deepEqual(told, [[to.batch.rows, [1, 2], from.batch.rows]])
})

test('copies of a model compacted then written outside a frame’s write are told at the next one', () => {
  const grass = new ModelInstances(loadedModel(meshLinks(1)).loaded, 4)
  for (let at = 0; at < 4; at++) grass.setMatrixAt(at, box(at))
  const scene = new Object3D()
  scene.add(grass)
  scene.updateMatrixWorld(true)
  const models = createWorldModels(createWorldRanks())
  const [{ rows }] = models.drawsOf(grass).rowed
  const poses = createWorldPoses()
  const told: [PlacementRows, number[]][] = []
  const apply = () =>
    poses.apply(
      scene,
      new Map(),
      models,
      () => {},
      undefined,
      (on, moves, count) => told.push([on, Array.from(moves).slice(0, count * 2)]),
    )
  poses.moved(grass)
  apply()
  // Copies 1 and 2 moved to the front, the model then written whole as it joins (`writeModel`).
  grass.setMatrixAt(0, box(1))
  grass.setMatrixAt(1, box(2))
  grass.count = 2
  poses.writeModel(models, grass, true)
  assert.deepEqual(told, [], 'none told outside a frame')
  apply()
  const first = placementIndex(grass)
  assert.deepEqual(told, [[rows, [first, first + 1, first + 1, first + 2]]])
})
