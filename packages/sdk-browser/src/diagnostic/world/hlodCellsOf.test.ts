// The HLOD cells that stand for one world actor (`world.diagnostic.hlodCellsOf`), read from the
// chain as its cook wrote them (`WorldRoots.objects`, `worldActors`): the HLOD 0 cells whose
// objects the actor poured and every cell above them, each as `hlodCell` shows it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { CHAIN_ACTOR } from '../../../../sdk-core/src/manifest/worldRoots.ts'
import { cellsOfActor, hlodCellsOf } from './hlodCellInfo.ts'
import type { WorldRootsHold } from '../../geometry/hlod/worldRoots.ts'
import { drawnWorldRoots } from '../../geometry/hlod/drawnChain.ts'

/** HLOD 0 cells 0, 1 and 2, the first two's HLOD 1 lying in cell 3, the last's and cell 3's in
 *  cell 4, a top cell of HLOD 2 actors none is built of. The house poured objects into cells 0
 *  and 1, the tree into cell 1, the well into cell 2. */
const { built } = CHAIN_ACTOR
const roots = {
  chain: {
    parent: Int32Array.of(3, 3, 4, 4, -1),
    level: Uint8Array.of(0, 0, 0, 1, 2),
    actorLevel: Uint16Array.of(1, 1, 1, 2, 3),
    actor: Uint8Array.of(built, built, built, built, 0),
  },
  objects: {
    nodeStart: Uint32Array.of(0, 1, 3, 4, 4, 4),
    nodes: Uint32Array.of(0, 1, 2, 3),
    actorStart: Uint32Array.of(0, 1, 3, 4, 4, 4),
    actors: Uint32Array.of(0, 0, 1, 2),
  },
  worldActors: ['house', 'tree', 'well'],
} as never as Parameters<typeof cellsOfActor>[0]

test("an actor's cells are its HLOD 0 cells and every cell above, at the level each draws as", () => {
  assert.deepEqual(cellsOfActor(roots, 'house'), [
    { cell: 0, level: 0 },
    { cell: 0, level: 1 },
    { cell: 1, level: 0 },
    { cell: 1, level: 1 },
    { cell: 3, level: 2 },
  ])
  assert.deepEqual(cellsOfActor(roots, 'well'), [
    { cell: 2, level: 0 },
    { cell: 2, level: 1 },
  ])
})

test('a level asked keeps only the cells shown at it', () => {
  assert.deepEqual(cellsOfActor(roots, 'house', 1), [
    { cell: 0, level: 1 },
    { cell: 1, level: 1 },
  ])
  assert.deepEqual(cellsOfActor(roots, 'tree', 2), [{ cell: 3, level: 2 }])
  assert.deepEqual(cellsOfActor(roots, 'tree', 3), [], 'the top cell has no actor built')
})

test('an actor the chain does not name, or a table cooked before version 39, has no cells', () => {
  assert.deepEqual(cellsOfActor(roots, 'barn'), [])
  const none = new Uint32Array(0)
  const old = {
    ...(roots as object),
    objects: { nodeStart: none, nodes: none, actorStart: none, actors: none },
    worldActors: [],
  } as never as typeof roots
  assert.deepEqual(cellsOfActor(old, 'house'), [])
})

test('the chain a world draws is the first world roots of its session that open a DAG', () => {
  const holds = [{ table: {} }, { dag: {}, table: roots }, { dag: {}, table: {} }]
  const [none, drawn] = holds as never as WorldRootsHold[]
  assert.ok(drawnWorldRoots(holds as never) === drawn, 'the first that opens a DAG')
  assert.equal(drawnWorldRoots([none!]), undefined, 'roots that open no DAG')
  assert.deepEqual(hlodCellsOf(drawn, 'tree', 2), [{ cell: 3, level: 2 }], 'its actors’ cells')
  assert.deepEqual(hlodCellsOf(undefined, 'house'), [], 'a world drawing no chain')
})
