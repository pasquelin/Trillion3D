// Several roots on one row: a model's placement poses every HLOD actor of its world by one row
// (`eachRankOfRow`), so what moves, parks or re-seats the row does it to each of them, and a parent
// that composes it (`gpuCompose.ts`) moves each, or lets each go.
import test from 'node:test'
import assert from 'node:assert/strict'
import { NO_INDEX } from '../../../math/src/constants.ts'
import { multiplyMatrix4 } from '../../../math/src/matrix/matrix4.ts'
import { createPlacementRows, placementWorld, seatSourceColumn } from './rows/rows.ts'
import { composeRuntime } from './compose/composeRuntime.fixture.ts'
import { turn } from './compose/composeSession.fixture.ts'
import { composeWebgpuPlacements } from './compose/gpuCompose.ts'
import { worldMoved } from '../geometry/selection/rootWorld.ts'
import { MATRIX_VALUES } from '../../../math/src/batch/strides.ts'
import { slotRanks } from './compose/gpuComposeState.ts'
import { followPlacementRows, MOVE_PROMOTED } from './update.ts'
import { followWebgpuPlacements } from './webgpuPlacements.ts'

const ACTORS = 3

/** A mesh's root, then `ACTORS` actors a placement of `placements`: each placement's on one row. */
function actorSession(placements: number) {
  const rows = createPlacementRows(placements),
    mesh = createPlacementRows(1)
  const roots: {
    placement: object
    world: { elements: ArrayLike<number> }
    worldAt?: number
    hlod?: object
  }[] = [{ placement: { rows: mesh, index: 0 }, world: placementWorld(mesh, 0) }]
  for (let cell = 0; cell < ACTORS; cell++)
    for (let index = 0; index < placements; index++)
      roots.push({
        placement: { rows, index },
        world: placementWorld(rows, index),
        hlod: { cell },
      })
  const moved: number[] = [],
    told: number[][] = []
  // What the frame hears of the roots: each whose rows are written again, each kept pose handed on.
  const rt = composeRuntime(roots, {
    movedWorlds: { mark: (rank: number) => moved.push(rank) },
    gpuSelection: {
      composedPlacement() {},
      groupOf: () => -1,
      takeTraded() {},
      groupsMoved() {},
      followPoses(pairs: Int32Array, n: number) {
        for (let i = 0; i < n; i++) told.push([pairs[2 * i], pairs[2 * i + 1]])
      },
    },
  })
  const ranksOf = (index: number) =>
    Array.from({ length: ACTORS }, (_, cell) => 1 + cell * placements + index)
  return { rt, rows, roots, ranksOf, moved, told }
}

/** `world` times `local`, as a composed world reads. */
const product = (world: number[], local: number[]) =>
  Array.from(
    multiplyMatrix4(new Float64Array(16), Float64Array.from(world), Float64Array.from(local)),
  )

const scaled = (x: number, y: number, z: number) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 5, 6, 7, 1]
const MOVES = {
  moved: scaled(1, 1, 1),
  turned: turn(0.5),
  mirrored: scaled(-1, 1, 1),
  scaled: scaled(2, 3, 0.5),
}

test('every actor of a placement follows its row written, parked and seated on another model', () => {
  const { rows, roots, ranksOf } = actorSession(2)
  const heard: { rank: number; reseated: boolean; shown: boolean }[] = []
  const follow = () => {
    heard.length = 0
    followPlacementRows(
      roots as never,
      rows,
      1,
      1,
      undefined,
      () => MOVE_PROMOTED,
      (rank, _, reseated, shown) => void heard.push({ rank, reseated, shown }),
    )
    return heard
  }
  const every = (reseated: boolean, shown: boolean) =>
    ranksOf(1).map((rank) => ({ rank, reseated, shown }))
  const parked = () => ranksOf(1).map((rank) => !!(roots[rank] as { parked?: boolean }).parked)
  rows.live.fill(1)
  seatSourceColumn(rows, [{}, {}] as never[])
  assert.deepEqual(follow(), every(false, false))
  rows.live[1] = 0
  follow()
  assert.deepEqual(parked(), [true, true, true], 'the copy removed takes each actor with it')
  rows.live[1] = 1
  assert.deepEqual(follow(), every(false, true), 'shown again, each')
  seatSourceColumn(rows, [rows.sources![0], {}] as never[])
  assert.deepEqual(follow(), every(true, false), 'a row of another model: each is new there')
})

test('a copy that takes another row hands each actor the pose of that very actor', () => {
  const { rt, rows, told, ranksOf } = actorSession(2)
  followWebgpuPlacements(rt, rows, [0, 1, 1, -1], 2)
  const [into, from] = [ranksOf(0), ranksOf(1)]
  assert.deepEqual(told, [
    ...into.map((rank, cell) => [rank, from[cell]]),
    ...from.map((rank) => [rank, -1]),
  ])
})

test('every actor of a placement follows the parent that moves its row', () => {
  const { rt, rows, roots, ranksOf, moved } = actorSession(2)
  // Two copies of a model: a row each, at a local of its own.
  const parent = {},
    locals = [turn(1), turn(2)]
  const links = locals.map((local, index) => ({ rows, index, local }))
  composeWebgpuPlacements(rt, parent, turn(0), links, true)
  const state = rt.compose!
  const every = [...ranksOf(0), ...ranksOf(1)].sort()
  assert.deepEqual([...slotRanks(state, 0)].sort(), every, 'each actor linked, once')
  assert.equal(state.parentOf[0], NO_INDEX, 'the mesh beside them follows nothing')
  for (const [name, world] of Object.entries(MOVES)) {
    moved.length = 0
    composeWebgpuPlacements(rt, parent, world, [], false)
    locals.forEach((local, index) => {
      for (const rank of ranksOf(index))
        assert.deepEqual(Array.from(roots[rank].world.elements), product(world, local), name)
    })
    // The winding turned on the mirror and back: every actor's bins are made again.
    const turned = name === 'mirrored' || name === 'scaled'
    assert.deepEqual(moved.sort(), turned ? every : [], name)
  }
})

test('a placement no longer linked leaves its every actor at its last world', () => {
  const { rt, rows, roots, ranksOf } = actorSession(2)
  const parent = {},
    links = [0, 1].map((index) => ({ rows, index, local: turn(index) }))
  composeWebgpuPlacements(rt, parent, turn(0), links, true)
  // One copy removed, its row out of the whole set; the parent moves after it.
  composeWebgpuPlacements(rt, parent, turn(0), [links[1]], true)
  composeWebgpuPlacements(rt, parent, MOVES.moved, [], false)
  const { parentOf } = rt.compose!
  for (const rank of ranksOf(0)) {
    assert.equal(parentOf[rank], NO_INDEX)
    assert.deepEqual(Array.from(roots[rank].world.elements), product(turn(0), turn(0)))
  }
  for (const rank of ranksOf(1)) {
    assert.equal(parentOf[rank], 0)
    assert.deepEqual(Array.from(roots[rank].world.elements), product(MOVES.moved, turn(1)))
  }
})

test('a blended copy on any actor’s own view keeps the composition of that actor', () => {
  const { rt, rows, roots, ranksOf } = actorSession(1)
  rows.blended = true
  const items = ranksOf(0).map((rank) => ({
    matrix: roots[rank].world,
    placement: roots[rank].placement,
  }))
  rt.blendState.blendGpu = items as unknown as typeof rt.blendState.blendGpu
  composeWebgpuPlacements(rt, {}, turn(0), [{ rows, index: 0, local: turn(1) }], true)
  // Each view is composed by its actor's own rank — its local there —, never by the row's reader.
  const { localMats } = rt.compose!
  for (const rank of ranksOf(0)) {
    localMats.set(MOVES.scaled, rank * MATRIX_VALUES)
    worldMoved(roots[rank], rank)
    assert.deepEqual(Array.from(roots[rank].world.elements), product(turn(0), MOVES.scaled))
  }
})
