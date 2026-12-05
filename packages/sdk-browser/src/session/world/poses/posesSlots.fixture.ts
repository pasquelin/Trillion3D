// An instanced mesh whose motion is followed slot by slot (`poseSlots.ts`), run as the engine runs
// a frame over a fake device: the world's write tells the rows that took another row's instance,
// the engine maps them to the placements that read them (`followWebgpuPlacements`), the kept poses
// copy the follows as the frame opens, then the frame's poses go up and the newcomers take theirs
// (`previousPoses.ts`, `poseFollows.ts`).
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
import { loadedModel, meshLinks, noModels } from '../models/models.fixture.ts'
import { createWorldModels } from '../models/models.ts'
import { ModelInstances } from '../models/modelInstances.ts'
import { createWorldRanks } from '../ranks.ts'
import { createWorldPoses } from './poses.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { FakeTexture } from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'

/** Box `b`'s local matrix: a place of its own, and a height, on the field. */
export const box = (b: number) =>
  new Matrix4()
    .makeTranslation(2 * b, (b % 3) * 0.5, -b)
    .multiply(new Matrix4().makeScale(1, 1 + b * 0.1, 1))

/** A parked slot's local: nothing drawn of it, at the field's middle. */
export const PARKED = new Matrix4().makeScale(0, 0, 0)

/** One pose as numbers: sixteen single-precision words, as the worlds' table holds it. */
const asPose = (values: ArrayLike<number>) => Array.from(Float32Array.from(values))

/** A seat on rows of its own, `capacity` of them. */
const seatOn = (capacity: number) =>
  ({ batch: { rows: createPlacementRows(capacity) }, row: 0 }) as unknown as Seat

/** A worlds' table of `count` placements on `device`, as a cut makes it
 *  (`../../../geometry/dag/cameraFrames.ts`). */
const worldsOf = (device: GPUDevice, count: number) =>
  createRecordTexture(
    device,
    WORLD_TABLE,
    count,
    GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC,
  )

/**
 * An instanced mesh of `capacity` slots on `field`, a group that turns when told, seated on rows
 * whose placements the cut reads in the reverse order — rank `capacity − 1 − row` —, and,
 * `moving`, moving to a second seat whose rows follow it hidden — ranks `capacity + row` — till it
 * is handed over there — `stale`, their worlds as they were when their roots joined till then, as
 * under a parent the session composes, which follows them once linked alone —; over a fake
 * device's worlds' table and the poses the last drawn frame drew:
 * - `show(locals, count)` writes the locals to the first slots and draws `count` of them, as a
 *   page writes `instanceMatrix.array` then `count`;
 * - `frame(drawn, grown)` runs a frame as the engine does: the world's write, which tells the
 *   follows to the engine (`told`, then `followWebgpuPlacements`); `grown`, a cut made over the
 *   same placements replacing the running one as its adoption does (`../../../frame/prepare/cut.ts`,
 *   `adoptCut`) — the worlds it was packed at (`pack`) never trusted: it takes the running one's
 *   (`takeWorldsOf`), then the poses the last drawn frame drew (`keepPosesOf`) —; the kept poses as
 *   the frame opens (`keep`); drawn, the frame's poses sent to the worlds' table and the newcomers
 *   posed (`posed`) — held, none of that;
 * - `pack()` packs the cut a later `frame(…, true)` swaps in: the worlds as they stand now, which
 *   its adoption replaces;
 * - `handOver(lent)` seats the mesh on the rows it moved to, as the world hands a mesh over
 *   (`../contents.ts`, `handMovesOver`: its row written, `writeSeat`), the session lending the
 *   follow of the rows it left (`Handed`) — or, not `lent`, none;
 * - `poseAt(slot)` is the pose the rows it is drawn from hold of a slot now, `previousAt(slot)` the
 *   kept pose of its placement.
 */
export function lookout(capacity: number, moving = false, stale = false) {
  installGpuGlobals()
  const gpu = fakeDevice()
  const field = object.group()
  const mesh = object.instanced(geometry.box(1, 1, 1), undefined, capacity)
  field.add(mesh)
  const scene = object.group().add(field)
  scene.updateMatrixWorld()
  const first = seatOn(capacity),
    second = seatOn(capacity)
  let seat = first,
    moves = moving ? [second] : []
  const seats = new Map<Mesh, Seat>([[mesh, seat]])
  const count = moving ? 2 * capacity : capacity
  const rankOf = (on: Seat, row: number) => (on === first ? capacity - 1 - row : capacity + row)
  const roots = Array.from({ length: count }, (_, rank) => ({
    placement:
      rank < capacity
        ? { rows: first.batch.rows!, index: capacity - 1 - rank }
        : { rows: second.batch.rows!, index: rank - capacity },
  }))
  let worlds = worldsOf(gpu.device, count)
  const sent = new Float32Array(count * 16)
  const byRank = () => {
    for (const on of moving ? [first, second] : [first])
      for (let row = 0; row < capacity; row++)
        sent.set(on.batch.rows!.matrices.subarray(row * 16, row * 16 + 16), rankOf(on, row) * 16)
    return sent
  }
  /** The worlds a frame sends: every placement's, those of the rows it moves to left `stale`. */
  const send = (all = !stale || seat === second) =>
    worlds.write('Matrix', 0, all ? count : capacity, byRank().buffer, 0)
  const poses = createWorldPoses({ movesOf: (each) => (each === mesh ? moves : []) })
  poses.writeSeat(mesh, seat, true)
  if (moving) poses.writeHidden(mesh, second)
  send(true)
  let packed = Float32Array.from(sent)
  let previous = createPreviousPoses(gpu.device, worlds, count)
  const rt = {
    run: {
      gpuSelection: {
        followPoses: (pairs: Int32Array, n: number) => previous.follow(pairs, n),
      },
    },
    layout: { selectionRoots: roots },
  } as unknown as WebgpuPagesRuntime
  /** The row pairs each frame's write told, as `[to, from]`. */
  const told: number[][] = []
  const follow = (on: PlacementRows, pairs: ArrayLike<number>, n: number, from?: PlacementRows) => {
    for (let i = 0; i < n; i++) told.push([pairs[2 * i], pairs[2 * i + 1]])
    followWebgpuPlacements(rt, on, pairs, n, from)
  }
  /** A cut packed at `packed` replaces the running one: the running one's worlds, then its kept
   *  poses (`runtimeFace.ts`, `takeWorldsOf` then `keepPosesOf`). */
  const swap = () => {
    const older = previous
    worlds = worldsOf(gpu.device, count)
    worlds.write('Matrix', 0, count, packed.buffer, 0)
    previous = createPreviousPoses(gpu.device, worlds, count)
    previous.adoptWorlds(older)
    previous.adopt(older)
  }
  return {
    told,
    show(locals: Matrix4[], drawn = locals.length) {
      locals.forEach((local, slot) => mesh.setMatrixAt(slot, local))
      const was = mesh.count
      mesh.count = drawn
      // What the mesh's world hears of the write and of the count (`InstanceMatrices`).
      poses.instances(mesh, 0, Math.max(locals.length, was, drawn) - 1)
    },
    turn(radians: number) {
      field.rotation.y = radians
      poses.moved(field)
    },
    frame(drawn = true, grown = false) {
      told.length = 0
      poses.apply(scene, seats, noModels(), () => {}, undefined, follow)
      if (grown) swap()
      previous.keep()
      if (!drawn) return
      previous.drawn()
      send()
      for (let w = 0; w < count; w++) previous.moved(w)
      previous.posed()
    },
    pack() {
      packed = Float32Array.from(byRank())
    },
    handOver(lent = true) {
      const from = seat
      seat = second
      moves = []
      seats.set(mesh, seat)
      poses.writeSeat(mesh, seat, true, lent ? { from, follow } : undefined)
    },
    poseAt: (slot: number) => asPose(seat.batch.rows!.matrices.subarray(slot * 16, slot * 16 + 16)),
    previousAt: (slot: number) => {
      const texture = previous.table.texture as unknown as FakeTexture
      const at = recordWordAt(WORLD_TABLE, texture, 'Matrix', rankOf(seat, slot))
      return Array.from(new Float32Array(texture.words!.slice(at, at + 16).buffer))
    },
  }
}

/** A lookout of eight slots holding boxes 1 to 4, one frame drawn, and the poses its four slots were drawn at. */
export function litFour() {
  const lit = lookout(8)
  lit.show([box(1), box(2), box(3), box(4)])
  lit.frame()
  return { lit, drawn: [0, 1, 2, 3].map(lit.poseAt) }
}

/** A model of four copies of a mesh, one box each, in a scene the world's poses apply: its rows, its poses, and `told`, what
 *  each `apply()` tells the rows of the copies that took another's place — as (rows, pairs of the slot left and the slot taken). */
export function grassRows() {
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
  return { grass, models, rows, poses, told, apply }
}
