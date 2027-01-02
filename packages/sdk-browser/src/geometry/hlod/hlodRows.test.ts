// An actor's rows as the cook lays them (`lay_rows`) and as the cells place them (`cellRowsOf`,
// `createActorRows`): from world roots 40 a row names the core node it hangs under and whether that
// node's host mesh is its animation source — an object that moves stands in its actors where its
// cell row hangs, follows that node as its cell row does, and hands over to it as a still object's
// actor does —; a table of 39 lays its rows under the scene root, at their world.
import test from 'node:test'
import assert from 'node:assert/strict'
import { NO_INDEX } from '../../../../math/src/constants.ts'
import { SHARED_ROOTS_VERSION } from '../../../../sdk-core/src/manifest/worldRootsTable.ts'
import { hasCode } from '../../../../sdk-core/src/scene/core/tableContracts.fixture.ts'
import { Group, Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { PlacementLink } from '../../placement/compose/gpuCompose.ts'
import { waitWorldRow } from '../../frame/prepare/worldRoot.ts'
import { composeStandIn } from '../partition/composeStandIn.fixture.ts'
import type { CellFrame } from '../partition/follow.ts'
import { createCellPlacements } from '../partition/placements.ts'
import { rowCell } from '../partition/rowCells.ts'
import { placedMesh, sizeRows, type PlacedMesh, type RowLink } from '../partition/rows.ts'
import {
  CELL_DRAW,
  LINK_WORDS,
  placementDraws,
  setLink,
  type PackedWorld,
} from '../dag/worlds/worldLinks.ts'
import { cellRowsOf, createActorRows } from './hlodRows.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

type Row = { mesh: number; track?: number; parent?: number; source?: boolean; y: number }

/** `rows` laid as a table of 40 or more lays them (`words` 4: mesh, track, parent, flags) or of 39
 *  (`words` 2: mesh, track), each then its matrix: the identity moved `y` up. */
function laid(rows: readonly Row[], words: 2 | 4) {
  const bytes = 4 * words + 16 * 8
  const view = new DataView(new ArrayBuffer(bytes * rows.length))
  rows.forEach((row, k) => {
    const at = k * bytes
    const head = [row.mesh, row.track ?? NO_INDEX, row.parent ?? NO_INDEX, row.source ? 1 : 0]
    head.slice(0, words).forEach((word, i) => view.setUint32(at + 4 * i, word, true))
    for (let v = 0; v < 16; v++)
      view.setFloat64(at + 4 * words + 8 * v, v === 13 ? row.y : v % 5 === 0 ? 1 : 0, true)
  })
  return new Uint8Array(view.buffer)
}

const STILL: Row = { mesh: 2, y: 5 },
  MOVING: Row = { mesh: 7, parent: 3, source: true, y: 2 },
  SKINNED: Row = { mesh: 4, track: 6, parent: 1, y: 0 },
  /** An object that moves, hung under core node 0, 2 m above it. */
  RIDER: Row = { mesh: 7, parent: 0, y: 2 }

test('a row of a moving object hangs under the core node its row names, drawn from its host mesh where it says so', () => {
  const rows = cellRowsOf(laid([STILL, MOVING, SKINNED], 4), 3, SHARED_ROOTS_VERSION)
  assert.deepEqual([...rows.ranks], [-1, 2, 3, 7, 1, 4], 'each its parent then its mesh')
  assert.deepEqual([...rows.sources], [0, 1, 0])
  assert.deepEqual([...rows.tracks], [-1, -1, 6])
  assert.deepEqual(
    [13, 16 + 13, 32 + 13].map((at) => rows.locals[at]),
    [5, 2, 0],
    'the still one at its world, the others at their pose under their node',
  )
})

test('a table of 39 lays its rows under the scene root, at their world, drawn from no host mesh', () => {
  const rows = cellRowsOf(laid([STILL, { mesh: 4, track: 6, y: 1 }], 2), 2, 39)
  assert.deepEqual([...rows.ranks], [-1, 2, -1, 4])
  assert.deepEqual([...rows.sources], [0, 0])
  assert.deepEqual([...rows.tracks], [-1, 6])
  assert.deepEqual([rows.locals[13], rows.locals[16 + 13]], [5, 1])
})

test('rows of another length than their table lays are refused', () => {
  const refused = hasCode('INVALID_CACHE', 'rows in')
  assert.throws(() => cellRowsOf(laid([STILL], 2), 1, SHARED_ROOTS_VERSION), refused)
  assert.throws(() => cellRowsOf(laid([STILL], 4), 1, 39), refused)
})

/** HLOD cell 0's actor, of HLOD level 1, placing the `count` rows of `bytes`, of a table of
 *  `version`: its rows read through a hold that answers at once (`WorldRootsHold.bytesOf`). */
const actorOf = (version: number, count: number, bytes: Uint8Array) => ({
  table: {
    version,
    rows: { bundle: Int32Array.of(0), count: Uint32Array.of(count) },
    chain: { actorLevel: Uint16Array.of(1) },
  } as never,
  bytesOf: async () => bytes,
})

/** A core node 10 m up under the scene root, meshes 2 and 7 of one primitive and four rows each,
 *  and the cells' rows over them in a frame the session composes (`composeStandIn`): the links each
 *  slot holds, and how many each send took. */
function scene() {
  const root = new Group(),
    core = new Object3D()
  core.position.set(0, 10, 0)
  root.add(core)
  const links = new Map([2, 7].map((rank): [number, RowLink] => [rank, { meshes: rank }]))
  const meshes = new Map<number, PlacedMesh>()
  for (const [rank, link] of links) meshes.set(rank, placedMesh([link]))
  sizeRows(meshes, new Map([2, 7].map((rank): [number, number] => [rank, 4])))
  const held = new Map<object, PlacementLink[]>(),
    sent: number[] = [],
    stand = composeStandIn()
  const frame: CellFrame = {
    compose: (slot, world, given, whole) => {
      if (whole) held.delete(slot)
      held.set(slot, [...(held.get(slot) ?? []), ...given])
      sent.push(given.length)
      return stand(slot, world, given, whole)
    },
  }
  const rows = createCellPlacements(root, [core], meshes, frame, () => 0)
  frame.composed = rows.composed(frame.compose!)
  const placed = (rank: number) => links.get(rank)!.placements!
  /** The row of mesh `rank` an actor places (`actor`) or a cell does. */
  const rowOf = (rank: number, actor: boolean) =>
    placed(rank).cells!.findIndex((at) => !!at && (at.actor !== undefined) === actor)
  /** Where row `row` of mesh `rank` stands: its translation. */
  const at = (rank: number, row: number) => [
    ...placed(rank).matrices.subarray(16 * row + 12, 16 * row + 15),
  ]
  return { root, core, rows, frame, held, sent, placed, rowOf, at }
}

/** `s` with the rows of an object that moves placed: its own cell's — cell file 0 of HLOD 0 cell
 *  0, under core node 0 as its file hangs it — and HLOD cell 0's actor's, a still object's beside. */
async function moverPlaced(s: ReturnType<typeof scene>) {
  assert.ok(s.rows.place(0, cellRowsOf(laid([RIDER], 4), 1), 'cell 0', 0), 'its cell placed')
  const actors = createActorRows(actorOf(SHARED_ROOTS_VERSION, 2, laid([STILL, RIDER], 4)), s.rows)
  actors.hold(0)
  await turns(1)
  const moved: number[] = []
  actors.turn(true, (cell) => moved.push(cell))
  assert.deepEqual(moved, [0], 'its actor’s rows placed')
  return { own: s.rowOf(7, false), stand: s.rowOf(7, true), still: s.rowOf(2, true) }
}

test('a moving object’s row in an actor hangs under its node and follows it at each frame, composed in the one slot of its own cell row', async () => {
  const s = scene()
  const { own, stand, still } = await moverPlaced(s)
  const lying = rowCell(s.placed(7), stand)!
  assert.deepEqual(lying, { cell: -1, node: 1, instance: 0, hlod: 0, proxy: true, actor: 1 })
  assert.equal(s.rows.parentOf(lying, stand), s.core, 'under its core node')
  const beside = rowCell(s.placed(2), still)!
  assert.equal(s.rows.parentOf(beside, still), s.root, 'a still one under the root')
  const stood = () => [s.at(7, own), s.at(7, stand), s.at(2, still)]
  assert.deepEqual(stood(), [
    [0, 12, 0],
    [0, 12, 0],
    [0, 5, 0],
  ])
  // Both rows of the object are links of its node's one slot: the composition moves them by its
  // world, as any row under a moved parent, their previous pose its own (`gpuCompose.ts`).
  const holds = s.held.get(s.frame.composed!.slots.get(s.core)!)!
  assert.ok(
    holds.every(({ rows }) => rows === s.placed(7)),
    'the rows of its mesh',
  )
  assert.deepEqual(
    holds.map(({ index }) => index),
    [own, stand],
    'its cell row, then its stand-in',
  )
  s.sent.length = 0
  for (const y of [20, 35]) {
    s.core.position.set(y - 20, y, 0)
    s.rows.follow()
    const there = [y - 20, y + 2, 0]
    assert.deepEqual(stood(), [there, there, [0, 5, 0]], `the node at ${y} m, the still one stays`)
  }
  assert.ok(
    s.sent.every((links) => links === 0),
    'each frame its node’s world alone, no row',
  )
})

// Rows a mesh is short of are grown for before the next frame's try (`shortage`,
// `../partition/sizing.ts`): short at that try still, they wait for room the session refused
// (`roomless`) — told once, so the cell above stops waiting for that actor —, never at the frame
// they were first found short, the cut turning to follow the world included; placed, no more.
test('an actor’s rows short past the growth asked for them wait for refused room, till placed', async () => {
  let room = false
  const placer = { placeActor: () => room, leaveActor() {} }
  const actors = createActorRows(actorOf(SHARED_ROOTS_VERSION, 1, laid([STILL], 4)), placer)
  actors.hold(0)
  await turns(1)
  const moved: number[] = []
  const tell = (cell: number) => void moved.push(cell)
  actors.turn(true, tell)
  actors.place(tell)
  assert.deepEqual(
    [actors.shortage, actors.roomless(0), moved],
    [1, false, []],
    'short at its first frame: the rows grown for it before the next',
  )
  actors.place(tell)
  assert.deepEqual([actors.roomless(0), moved], [true, [0]], 'short past that growth: told')
  actors.place(tell)
  assert.deepEqual(moved, [0], 'told once')
  room = true
  actors.place(tell)
  assert.deepEqual([actors.seated(0), actors.roomless(0), moved], [true, false, [0, 0]])
})

test('rows that cannot be read are said once a session, those let go never', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {})
  const { table } = actorOf(SHARED_ROOTS_VERSION, 1, laid([STILL], 4)),
    placer = { placeActor: () => true, leaveActor() {} }
  const actors = createActorRows(
    { table, bytesOf: () => Promise.reject(new Error('gone')) },
    placer,
  )
  actors.hold(0)
  actors.release(0)
  await turns(1)
  assert.equal(warn.mock.callCount(), 0, 'let go before its read failed')
  for (let hold = 0; hold < 2; hold++) {
    actors.hold(0)
    await turns(1)
    actors.release(0)
  }
  assert.deepEqual(
    warn.mock.calls.map((call) => call.arguments),
    [['[trillion3d] the far rows of world cell 0 could not be read: Error: gone']],
  )
})

test('rows whose bytes do not decode are said as those refused', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {})
  const { table } = actorOf(SHARED_ROOTS_VERSION, 1, laid([STILL], 4)),
    placer = { placeActor: () => true, leaveActor() {} }
  const actors = createActorRows({ table, bytesOf: async () => new Uint8Array(1) }, placer)
  actors.hold(0)
  await turns(1)
  assert.equal(warn.mock.callCount(), 1)
  assert.equal(actors.loaded.size, 0)
  actors.release(0)
})

test('a table of 39 places its actor’s rows under the scene root, at their world: a node moved moves none', async () => {
  const s = scene()
  const actors = createActorRows(actorOf(39, 2, laid([STILL, { mesh: 7, y: 12 }], 2)), s.rows)
  actors.hold(0)
  await turns(1)
  actors.turn(true, () => {})
  const [still, other] = [s.rowOf(2, true), s.rowOf(7, true)]
  assert.equal(s.rows.parentOf(rowCell(s.placed(2), still)!, still), s.root)
  assert.equal(s.rows.parentOf(rowCell(s.placed(7), other)!, other), s.root)
  s.core.position.set(0, 40, 0)
  s.rows.follow()
  assert.deepEqual(
    [s.at(2, still), s.at(7, other)],
    [
      [0, 5, 0],
      [0, 12, 0],
    ],
  )
})

test('a moving object’s row in an actor draws while its cell draws that actor, and its own row instead once its cell shows', async () => {
  const s = scene()
  const { own, stand } = await moverPlaced(s)
  // Where each row lies as the cut is told it (`waitWorldRow`): its HLOD cell, its instance, its
  // file, and whether it is a row of that cell's actor.
  const linked = new Map<number, unknown[]>()
  const waitRow = (_: unknown, row: number, ...link: unknown[]) => void linked.set(row, link)
  const rt = { run: { gpuSelection: { world: {}, waitRow } as never } }
  for (const row of [own, stand]) waitWorldRow(rt, s.placed(7), row, -1)
  assert.deepEqual(linked.get(own), [0, 0, 0, false], 'its cell file in HLOD 0 cell 0')
  assert.deepEqual(linked.get(stand), [0, 0, -1, true], 'a row of HLOD 0 cell 0’s actor')
  // The cut's words: HLOD 0 cell 0, whose actor places rows, in HLOD 1 cell 1; cell file 0 at the
  // first file slot.
  const world = {
    ...{ instances: 1, cells: 2, layer: Uint8Array.of(0, 1), rows: Uint32Array.of(1, 0) },
    ...{ links: new Uint32Array(2 * LINK_WORDS).fill(NO_INDEX), states: new Uint32Array(2) },
    files: new Uint32Array(1),
  } as unknown as PackedWorld
  ;[own, stand].forEach((row, w) => {
    const [cell, instance, file, actor] = linked.get(row) as [number, number, number, boolean]
    setLink(world, w, cell, instance, file < 0 ? NO_INDEX : 0, actor)
  })
  const draws = () => [0, 1].map((w) => placementDraws(world, w))
  world.states[0] = CELL_DRAW.hlod
  assert.deepEqual(draws(), [false, true], 'past its cell: the stand-in alone, where the node is')
  world.states[0] = CELL_DRAW.placements
  assert.deepEqual(draws(), [true, false], 'its HLOD 0 cell shown: the object itself')
  world.files[0] = CELL_DRAW.placements
  assert.deepEqual(draws(), [true, false], 'its main cell shown: the object itself')
})
