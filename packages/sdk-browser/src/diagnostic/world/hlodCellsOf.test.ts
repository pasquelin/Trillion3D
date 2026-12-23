// The HLOD cells that stand for one world actor (`world.diagnostic.hlodCellsOf`), read from the
// chain as its cook wrote them (`WorldRoots.objects`, `worldActors`): the HLOD 0 cells whose
// objects the actor poured and every cell above them, each as `hlodCell` shows it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { hlodCellsOf } from './hlodCellInfo.ts'
import { CELL_CHAIN } from './hlodChain.fixture.ts'
import type { WorldRoots } from '../../../../sdk-core/src/manifest/worldRoots.ts'
import type { WorldRootsHold } from '../../geometry/hlod/worldRoots.ts'
import { pouredInTable } from '../../geometry/hlod/worldPoured.ts'
import { drawnWorldRoots } from '../../geometry/hlod/drawnChain.ts'

/** The house poured objects into cells 0 and 1, the tree into cell 1, the well into cell 2, over
 *  the cell chain of `CELL_CHAIN`. */
const table = {
  chain: CELL_CHAIN,
  objects: {
    nodeStart: Uint32Array.of(0, 1, 3, 4, 4, 4),
    nodes: Uint32Array.of(0, 1, 2, 3),
    actorStart: Uint32Array.of(0, 1, 3, 4, 4, 4),
    actors: Uint32Array.of(0, 0, 1, 2),
  },
  worldActors: ['house', 'tree', 'well'],
} as never as WorldRoots
const holdOf = (roots: WorldRoots) =>
  ({ dag: {}, table: roots, pouredBy: pouredInTable(roots) }) as never as WorldRootsHold
const hold = holdOf(table),
  LIFE = new AbortController().signal

test("an actor's cells are its HLOD 0 cells and every cell above, at the level each draws as", async () => {
  assert.deepEqual(await hlodCellsOf(hold, LIFE, 'house'), [
    { cell: 0, level: 0 },
    { cell: 0, level: 1 },
    { cell: 1, level: 0 },
    { cell: 1, level: 1 },
    { cell: 3, level: 2 },
  ])
  assert.deepEqual(await hlodCellsOf(hold, LIFE, 'well'), [
    { cell: 2, level: 0 },
    { cell: 2, level: 1 },
  ])
})

test('a level asked keeps only the cells shown at it', async () => {
  assert.deepEqual(await hlodCellsOf(hold, LIFE, 'house', 1), [
    { cell: 0, level: 1 },
    { cell: 1, level: 1 },
  ])
  assert.deepEqual(await hlodCellsOf(hold, LIFE, 'tree', 2), [{ cell: 3, level: 2 }])
  assert.deepEqual(await hlodCellsOf(hold, LIFE, 'tree', 3), [], 'the top cell has no actor built')
})

test('an actor the chain does not name, or a table cooked before version 39, has no cells', async () => {
  assert.deepEqual(await hlodCellsOf(hold, LIFE, 'barn'), [])
  const none = new Uint32Array(0)
  const old = holdOf({
    ...table,
    objects: { nodeStart: none, nodes: none, actorStart: none, actors: none },
    worldActors: [],
  })
  assert.deepEqual(await hlodCellsOf(old, LIFE, 'house'), [])
})

test('the chain a world draws is the first world roots of its session that open a DAG', () => {
  const holds = [{ table: {} }, hold, { dag: {}, table: {} }]
  const [none, drawn] = holds as never as WorldRootsHold[]
  assert.ok(drawnWorldRoots(holds as never) === drawn, 'the first that opens a DAG')
  assert.equal(drawnWorldRoots([none!]), undefined, 'roots that open no DAG')
})
