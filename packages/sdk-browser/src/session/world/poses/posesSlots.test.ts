// The motion of an instance follows the instance, not its slot (#1598). A page that keeps a list of
// instances compact — the lit boxes of a lookout's view, written to the front of an instanced mesh
// each frame — writes another box into a slot: its previous pose is the one that box had at the
// last drawn frame, wherever it stood then; a box new to the list takes its own; one moved where it
// stands keeps its own former pose. Run as the engine runs a frame, over a fake device: the world's
// write tells the rows that took another row's instance (`poseSlots.ts`), the engine maps them to
// the placements that read them (`followWebgpuPlacements`), the kept poses copy the follows as the
// frame opens, then the frame's poses go up and the newcomers take theirs (`previousPoses.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../../sdk-core/src/world/geometry/index.ts'
import { Matrix4 } from '../../../../../sdk-core/src/world/math/matrix4.ts'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import { createPlacementRows, type PlacementRows } from '../../../placement/rows/rows.ts'
import { followWebgpuPlacements } from '../../../placement/webgpuPlacements.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { createRecordTexture } from '../../../gpu/core/recordTexture.ts'
import { recordWordAt } from '../../../gpu/core/recordTexture.fixture.ts'
import { WORLD_TABLE } from '../../../geometry/dag/worlds/worldTable.ts'
import { createPreviousPoses } from '../../../geometry/dag/previousPoses.ts'
import type { Seat } from '../batches.ts'
import { createWorldModels } from '../models/models.ts'
import { createWorldRanks } from '../ranks.ts'
import { loadedModel, meshLinks, noModels } from '../models/models.fixture.ts'
import { placementIndex } from '../models/loadedModel.ts'
import { ModelInstances } from '../models/modelInstances.ts'
import { createWorldPoses } from './poses.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { FakeTexture } from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'

/** Box `b`'s local matrix: a place of its own, and a height, on the field. */
const box = (b: number) =>
  new Matrix4()
    .makeTranslation(2 * b, (b % 3) * 0.5, -b)
    .multiply(new Matrix4().makeScale(1, 1 + b * 0.1, 1))

/** A parked slot's local: nothing drawn of it, at the field's middle. */
const PARKED = new Matrix4().makeScale(0, 0, 0)

/** One pose as numbers: sixteen single-precision words, as the worlds' table holds it. */
const asPose = (values: ArrayLike<number>) => Array.from(Float32Array.from(values))

/**
 * An instanced mesh of `capacity` slots on `field`, a group that turns when told, seated on rows
 * whose placements the cut reads in the reverse order — rank `capacity − 1 − row` —, over a fake
 * device's worlds' table and the poses the last drawn frame drew (`createPreviousPoses`):
 * - `show(locals, count)` writes the locals to the first slots and draws `count` of them, as a page
 *   writes `instanceMatrix.array` then `count`;
 * - `frame(drawn, grown)` runs a frame as the engine does, its cut grown after the write where told: the world's write, which tells the follows to
 *   the engine (`told`, then `followWebgpuPlacements`); the kept poses as the frame opens (`keep`);
 *   drawn, the frame's poses sent to the worlds' table and the newcomers posed (`posed`) — held,
 *   none of that;
 * - `poseAt(slot)` is the pose the rows hold of a slot now, `previousAt(slot)` the kept pose of its
 *   placement.
 */
function lookout(capacity: number) {
  installGpuGlobals()
  const gpu = fakeDevice()
  const field = object.group()
  const mesh = object.instanced(geometry.box(1, 1, 1), undefined, capacity)
  field.add(mesh)
  const scene = object.group().add(field)
  scene.updateMatrixWorld()
  const rows = createPlacementRows(capacity)
  const seat = { batch: { rows }, row: 0 } as unknown as Seat
  const seats = new Map<Mesh, Seat>([[mesh, seat]])
  const rankOf = (row: number) => capacity - 1 - row
  const roots = Array.from({ length: capacity }, (_, rank) => ({
    placement: { rows, index: rankOf(rank) },
  }))
  const worlds = createRecordTexture(
    gpu.device,
    WORLD_TABLE,
    capacity,
    GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC,
  )
  const sent = new Float32Array(capacity * 16)
  const send = () => {
    for (let row = 0; row < capacity; row++)
      sent.set(rows.matrices.subarray(row * 16, row * 16 + 16), rankOf(row) * 16)
    worlds.write('Matrix', 0, capacity, sent.buffer, 0)
  }
  const poses = createWorldPoses()
  poses.writeSeat(mesh, seat, true)
  send()
  let previous = createPreviousPoses(gpu.device, worlds, capacity)
  const rt = {
    run: {
      gpuSelection: {
        followPoses: (pairs: Int32Array, count: number) => previous.follow(pairs, count),
      },
    },
    layout: { selectionRoots: roots },
  } as unknown as WebgpuPagesRuntime
  /** The row pairs each frame's write told, as `[to, from]`. */
  const told: number[][] = []
  const follow = (on: PlacementRows, moves: ArrayLike<number>, count: number) => {
    for (let i = 0; i < count; i++) told.push([moves[2 * i], moves[2 * i + 1]])
    followWebgpuPlacements(rt, on, moves, count)
  }
  return {
    told,
    show(locals: Matrix4[], count = locals.length) {
      locals.forEach((local, slot) => mesh.setMatrixAt(slot, local))
      const was = mesh.count
      mesh.count = count
      // What the mesh's world hears of the write and of the count (`InstanceMatrices`).
      poses.instances(mesh, 0, Math.max(locals.length, was, count) - 1)
    },
    turn(radians: number) {
      field.rotation.y = radians
      poses.moved(field)
    },
    frame(drawn = true, grown = false) {
      told.length = 0
      poses.apply(scene, seats, noModels(), () => {}, undefined, follow)
      // A cut grown between the write and the frame's open: a new one over the same ranks takes
      // the old one's kept poses and follows (`runtime/runtimeFace.ts`, `keepPosesOf`).
      if (grown) {
        const older = previous
        previous = createPreviousPoses(gpu.device, worlds, capacity)
        previous.adopt(older)
      }
      previous.keep()
      if (!drawn) return
      previous.drawn()
      send()
      for (let w = 0; w < capacity; w++) previous.moved(w)
      previous.posed()
    },
    poseAt: (slot: number) => asPose(rows.matrices.subarray(slot * 16, slot * 16 + 16)),
    previousAt: (slot: number) => {
      const texture = previous.table.texture as unknown as FakeTexture
      const at = recordWordAt(WORLD_TABLE, texture, 'Matrix', rankOf(slot))
      return Array.from(new Float32Array(texture.words!.slice(at, at + 16).buffer))
    },
  }
}

test('a list kept compact: each slot’s previous pose is the one its box had, a box new to the list its own', () => {
  const lit = lookout(8)
  lit.show([box(1), box(2), box(3), box(4)])
  lit.frame()
  const drawn = [0, 1, 2, 3].map(lit.poseAt)
  // Box 1 left the view, box 5 came in: the kept ones copied to the front, unchanged.
  lit.show([box(2), box(3), box(5)])
  lit.frame()
  assert.deepEqual(lit.previousAt(0), drawn[1], 'box 2, from the slot it stood in')
  assert.deepEqual(lit.previousAt(1), drawn[2], 'box 3, from the slot it stood in')
  assert.deepEqual(lit.previousAt(2), lit.poseAt(2), 'box 5, new: its own pose')
})

test('a box shown in a slot no frame drew takes its own pose, not the hidden one the slot held', () => {
  const lit = lookout(6)
  lit.show([box(1), box(2)])
  lit.frame()
  lit.turn(0.2)
  lit.show([box(1), box(2), box(7)])
  lit.frame()
  assert.deepEqual(lit.previousAt(2), lit.poseAt(2), 'box 7, new: no motion made up')
})

test('a box moved where it stands keeps its own former pose', () => {
  const lit = lookout(6)
  lit.show([box(1), box(2), box(3)])
  lit.frame()
  const drawn = lit.poseAt(1)
  lit.show([box(1), new Matrix4().makeTranslation(0.25, 0, 0).multiply(box(2)), box(3)])
  lit.frame()
  assert.deepEqual(lit.previousAt(1), drawn, 'measured from where it stood')
  assert.notDeepEqual(lit.previousAt(1), lit.poseAt(1), 'a motion of a quarter metre')
  assert.deepEqual(lit.told, [], 'nothing told: every box kept its slot')
})

test('a list that grows at its front: each box follows its own slot, the newly drawn last one too', () => {
  const lit = lookout(8)
  lit.show([box(1), box(2), box(3)])
  lit.frame()
  const drawn = [0, 1, 2].map(lit.poseAt)
  lit.turn(0.1)
  lit.show([box(0), box(1), box(2), box(3)])
  lit.frame()
  assert.deepEqual(
    [1, 2, 3].map(lit.previousAt),
    drawn,
    'boxes 1 to 3 from the slots they stood in, under the field as it stood',
  )
  assert.deepEqual(lit.previousAt(0), lit.poseAt(0), 'box 0, new: its own pose')
})

test('a frame held between two drawn ones: the previous poses are the last drawn frame’s', () => {
  const lit = lookout(8)
  lit.show([box(0), box(1), box(2), box(3)])
  lit.frame()
  const drawn = [0, 1, 2, 3].map(lit.poseAt)
  lit.turn(0.1)
  lit.show([box(1), box(2), box(3)])
  lit.frame(false)
  lit.turn(0.2)
  lit.show([box(2), box(3), box(4)])
  lit.frame()
  assert.deepEqual(lit.previousAt(0), drawn[2], 'box 2, from where the drawn frame drew it')
  assert.deepEqual(lit.previousAt(1), drawn[3], 'box 3, likewise')
  assert.deepEqual(lit.previousAt(2), lit.poseAt(2), 'box 4, new: its own pose')
})

test('two slots swapped in one write: each takes the other’s former pose', () => {
  const lit = lookout(4)
  lit.show([box(0), box(1), box(2)])
  lit.frame()
  const drawn = [0, 1, 2].map(lit.poseAt)
  lit.show([box(1), box(0), box(2)])
  lit.frame()
  assert.deepEqual([lit.previousAt(0), lit.previousAt(1)], [drawn[1], drawn[0]])
  assert.deepEqual(lit.previousAt(2), drawn[2], 'the third stays')
})

test('equal locals are one look: a slot follows the one that took its local last, and a slot leaving a local others hold takes a newcomer', () => {
  const lit = lookout(8)
  // Slots 1 and 2 parked at the one matrix of a pool; slots 3 and 5 hold box 4, slot 5 last.
  lit.show([box(1), PARKED, PARKED, box(4), box(6), box(4)])
  lit.frame()
  const drawn = [0, 1, 2, 3, 4, 5].map(lit.poseAt)
  // Slot 2 spawns box 3: its parked matrix is still held by slot 1. Slot 4 takes box 4.
  lit.show([box(1), PARKED, box(3), box(4), box(4), box(6)])
  lit.frame()
  assert.deepEqual(lit.previousAt(2), lit.poseAt(2), 'box 3, new: not grown out of the parked')
  assert.ok(
    lit.told.some(([to, from]) => to === 4 && from === 5),
    'slot 4 names slot 5, the last of the equal ones to take box 4',
  )
  assert.deepEqual(lit.previousAt(4), drawn[5], 'and takes its pose, the one look of box 4')
  assert.deepEqual(lit.previousAt(5), drawn[4], 'box 6 followed to slot 5')
})

test('the field turning while its list is compacted: a box’s previous pose is the field’s former one times its matrix', () => {
  const lit = lookout(6)
  lit.show([box(1), box(2), box(3)])
  lit.frame()
  const drawn = [0, 1, 2].map(lit.poseAt)
  lit.turn(0.3)
  lit.show([box(2), box(3)])
  lit.frame()
  assert.deepEqual([lit.previousAt(0), lit.previousAt(1)], [drawn[1], drawn[2]])
  assert.notDeepEqual(lit.previousAt(0), lit.poseAt(0), 'its motion is the field’s turn')
})

test('copies of a model compacted name, in each mesh’s rows, the copy whose instance they took', () => {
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
  assert.deepEqual(told, [], 'a first write knows no former slot')
  // Copy 0 left, copies 1 and 2 moved to the front: the count falls to two.
  grass.setMatrixAt(0, box(1))
  grass.setMatrixAt(1, box(2))
  grass.count = 2
  poses.instances(grass, 0, 3)
  apply()
  const first = placementIndex(grass)
  assert.deepEqual(told, [[rows, [first, first + 1, first + 1, first + 2]]])
})

test('a cut grown in the frame a list was compacted: each box still follows its own former pose', () => {
  const lit = lookout(8)
  lit.show([box(1), box(2), box(3), box(4)])
  lit.frame()
  const drawn = [0, 1, 2, 3].map(lit.poseAt)
  // Box 1 leaves the list: boxes 2, 3 and 4 move up a slot, in the image the scene's cut grows.
  lit.show([box(2), box(3), box(4)], 3)
  lit.frame(true, true)
  assert.deepEqual([0, 1, 2].map(lit.previousAt), [drawn[1], drawn[2], drawn[3]])
})
