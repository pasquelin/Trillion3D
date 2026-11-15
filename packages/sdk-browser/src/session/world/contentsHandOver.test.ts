// Two meshes painted alike share one material entry; the first write into one of them copies the
// entry, and the mesh moves to the copy's batch. Through that move, as through a switch written
// (`side`), the mesh is drawn in every frame: from the row it holds, with what it wore, until the
// session draws its new row with every page resident, then from the new row alone. The mesh it
// shared the entry with keeps it and its row. The row it moves to holds its pose from its take and
// follows it while it waits, hidden; let go before its hand-over, it is told so at once.
import test from 'node:test'
import assert from 'node:assert/strict'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import '../../wasm/sdkWasm.fixture.ts'
import type { PlacementRows } from '../../placement/rows/rows.ts'
import { createWorldNotices } from '../../diagnostic/world/worldNotices.ts'
import type { Batch, Seat } from './batches.ts'
import { createWorldContents } from './contents.ts'
import type { ModelSession } from './models/modelJoin.ts'
import { eachRun } from './poses/rowRuns.fixture.ts'

/** The scene of the editor's first level: a cube and a floor, painted alike by two materials. */
async function cubeAndFloor() {
  const scene = object.group()
  const cubePaint = material.meshStandard(),
    floorPaint = material.meshStandard()
  const cube = object.mesh(geometry.box(1, 1, 1), cubePaint),
    floor = object.mesh(geometry.box(4, 0.1, 4), floorPaint)
  scene.add(cube, floor)
  const contents = createWorldContents(scene, createWorldNotices())
  contents.changed(scene)
  await contents.resolve()
  // The session opens on them, their rows written (`runtimeParts.ts`, `closeForPlan`).
  contents.seat()
  contents.plan()
  const drawn = new Set<PlacementRows>()
  const handed: Batch[] = []
  const session: ModelSession = {
    growsInPlace: () => true,
    growPlacements() {},
    addPlacements: async (source) => void handed.push(source as Batch),
    sourceResident: (rows) => drawn.has(rows),
  }
  return { contents, scene, cube, floor, cubePaint, floorPaint, drawn, handed, session }
}

/** Whether `seat`'s row is drawn. */
const live = ({ batch, row }: Seat) => batch.rows!.live[row] === 1

/** The rows of `mesh` drawn, in its batches `among`. */
const rowsDrawn = (mesh: Mesh, among: readonly Batch[]) =>
  among.filter((batch) => batch.rows!.live[batch.owners.indexOf(mesh)] === 1).length

test('the first write into a shared entry keeps its mesh drawn until the copy draws', async () => {
  const { contents, cube, floor, cubePaint, drawn, handed, session } = await cubeAndFloor()
  const held = contents.seats.get(cube)!,
    floorSeat = contents.seats.get(floor)!
  assert.equal(held.batch.entry, floorSeat.batch.entry, 'painted alike: one entry')
  assert.ok(live(held))
  cubePaint.roughness = 0.2
  contents.stale(cube)
  await contents.resolve()
  contents.seat(session)
  const [copy] = handed
  assert.notEqual(copy.entry, held.batch.entry, 'the entry is copied for the cube')
  for (let frame = 0; frame < 4; frame++) {
    assert.equal(contents.handOver(session), true, 'its new row waits on its pages')
    assert.equal(contents.seats.get(cube), held, 'drawn from the row it holds')
    assert.equal(rowsDrawn(cube, [held.batch, copy]), 1, `frame ${frame} draws it once`)
    assert.ok(live(held))
  }
  drawn.add(copy.rows!)
  assert.equal(contents.handOver(session), false)
  const moved = contents.seats.get(cube)!
  assert.equal(moved.batch, copy, 'drawn from the copy once it draws')
  assert.ok(live(moved) && !live(held), 'the row it left parked in the same write')
  assert.equal(rowsDrawn(cube, [held.batch, copy]), 1)
  assert.equal(contents.seats.get(floor), floorSeat, 'the floor keeps the entry and its row')
  assert.ok(live(floorSeat))
  assert.equal(floorSeat.batch.entry.material.roughness, 1, 'as it was painted')
  contents.cuts.dispose()
})

test('a switch written moves its mesh without a frame that draws it nowhere', async () => {
  const { contents, cube, cubePaint, drawn, handed, session } = await cubeAndFloor()
  const held = contents.seats.get(cube)!
  cubePaint.side = 'double'
  contents.stale(cube)
  await contents.resolve()
  contents.seat(session)
  const moving = handed.find((batch) => batch.wearers.has(cube))!
  assert.ok(moving, 'a new batch is handed to the session')
  assert.equal(contents.handOver(session), true)
  assert.equal(rowsDrawn(cube, [held.batch, moving]), 1)
  assert.ok(live(held), 'drawn as it was meanwhile')
  drawn.add(moving.rows!)
  contents.handOver(session)
  assert.equal(contents.seats.get(cube)!.batch, moving)
  assert.equal(rowsDrawn(cube, [held.batch, moving]), 1)
  contents.cuts.dispose()
})

// Its new row was written hidden at its pose, but one its parent composes follows the parent only
// once linked: its motion is measured from the row the last drawn frame drew it from (#1598).
test('a mesh handed over tells the session the row it left, as the hand-over writes it', async () => {
  const { contents, cube, cubePaint, drawn, handed, session } = await cubeAndFloor()
  const held = contents.seats.get(cube)!
  const told: unknown[] = []
  session.followPlacements = (rows, moves, count, from) =>
    void told.push([rows, Array.from(moves).slice(0, count * 2), from])
  cubePaint.roughness = 0.2
  contents.stale(cube)
  await contents.resolve()
  contents.seat(session)
  contents.handOver(session)
  assert.deepEqual(told, [], 'none while its new row waits')
  drawn.add(handed[0].rows!)
  contents.handOver(session)
  const moved = contents.seats.get(cube)!
  assert.deepEqual(told, [[moved.batch.rows, [moved.row, held.row], held.batch.rows]])
  contents.cuts.dispose()
})

/** Where row `row` of `batch` stands on x. */
const xOf = ({ batch, row }: Seat) => batch.rows!.matrices[row * 16 + 12]

// Written at once, the camera's cut walks it for the pages its view asks before its hand-over, where
// a fresh row's zeros covered no pixel and asked nothing.
test('the row a mesh moves to is written at the pose it stands at as it is taken, hidden, before any hand-over', async () => {
  const { contents, cube, cubePaint, handed, session } = await cubeAndFloor()
  // Moved since the session opened, its world brought up to date by no frame.
  cube.position.set(3, 0, 0)
  cubePaint.roughness = 0.2
  contents.stale(cube)
  await contents.resolve()
  contents.seat(session)
  const [copy] = handed
  const next = { batch: copy, row: copy.owners.indexOf(cube) }
  assert.ok(next.row >= 0, 'its row taken as its batch is sized')
  const world = [...copy.rows!.matrices.subarray(next.row * 16, next.row * 16 + 16)]
  cube.updateWorldMatrix(true, false)
  assert.deepEqual(world, [...cube.matrixWorld.elements], 'its world')
  assert.deepEqual([xOf(next), live(next)], [3, false], 'where it stands now, hidden')
  assert.ok(live(contents.seats.get(cube)!), 'drawn from the row it holds meanwhile')
  contents.cuts.dispose()
})

// The camera's cut walks the row a mesh moves to where the mesh stands (`webgpuSourceAsked`), and
// the poses the last image drew follow it: its first image on it moves it a frame's way.
test('the row a mesh moves to follows it while it waits, hidden, sent at each frame it moves', async () => {
  const { contents, scene, cube, cubePaint, handed, session } = await cubeAndFloor()
  cubePaint.roughness = 0.2
  contents.stale(cube)
  await contents.resolve()
  contents.seat(session)
  const [copy] = handed
  const next = { batch: copy, row: copy.owners.indexOf(cube) }
  for (const x of [2, 4]) {
    cube.position.set(x, 0, 0)
    contents.moved(cube)
    const sent: number[] = []
    const send = eachRun((rows, from, to) => void (rows === copy.rows && sent.push(from, to)))
    contents.poses.apply(scene, contents.seats, contents.models, send)
    assert.deepEqual([xOf(next), live(next)], [x, false], `at ${x}: where it stands, hidden`)
    assert.ok(sent[0] <= next.row && next.row <= sent[1], `at ${x}: sent`)
    assert.equal(xOf(contents.seats.get(cube)!), x, `at ${x}: drawn there from the row it holds`)
    assert.equal(contents.handOver(session), true, 'its new row waits on its pages')
  }
  contents.cuts.dispose()
})

// The camera's cut walks a row a mesh waits on for the pages its view asks (`sourceAsked`): one the
// mesh lets go leaves that walk at once, told before any row is asked for — a mesh that takes it
// again is asked for anew, never on a readback cut for the one that let it go.
test('a mesh removed while its new row waits lets that row go before any row is asked for', async () => {
  const { contents, scene, cube, floor, cubePaint, floorPaint, handed, session } =
    await cubeAndFloor()
  cubePaint.side = floorPaint.side = 'double'
  for (const mesh of [cube, floor]) contents.stale(mesh)
  await contents.resolve()
  contents.seat(session)
  const rowOf = (mesh: Mesh) => {
    const batch = handed.find((each) => each.wearers.has(mesh))!
    return [batch.rows, batch.owners.indexOf(mesh)]
  }
  const [cubeRow, floorRow] = [rowOf(cube), rowOf(floor)]
  const told: unknown[][] = []
  const telling: ModelSession = {
    ...session,
    sourceAsked: (rows, row) => (told.push(['asked', rows, row]), 'waiting' as const),
    sourceLetGo: (rows, row) => void told.push(['let go', rows, row]),
  }
  assert.equal(contents.handOver(telling), true, 'both wait')
  told.length = 0
  scene.remove(cube)
  contents.changed(scene)
  contents.handOver(telling)
  assert.deepEqual(told, [
    ['let go', ...cubeRow],
    ['asked', ...floorRow],
  ])
  contents.cuts.dispose()
})
