// Each wished HLOD cell is told where it stands to the camera (`bandOf`, `hlodCells.ts`): ahead
// within the veil's reach — half its grid's reach (`veilReach`) —, ahead past it (`CELL_TOLD.far`),
// or beside or behind (`CELL_TOLD.aside`); told again once the view turns. What the session's first
// image waits for of a cell not shown (`holdsVeil`, `../dag/worlds/worldFollowState.ts`).
// A cell its sources rank critical holds the image wherever it stands, deferred never.
// Mutant: `bandOf` returning 0, red: every wished cell held the first image, wherever it stood.
import test from 'node:test'
import assert from 'node:assert/strict'
import { CHAIN_ACTOR } from '../../../../sdk-core/src/manifest/worldRoots.ts'
import { resolveWorldStreaming } from '../../../../sdk-core/src/contracts/worldStreamingOptions.ts'
import { createHlodCells } from './hlodCells.ts'
import { createCellHolds } from '../partition/cellHolds.ts'
import { createStreamingSource } from '../partition/source.ts'
import { looseGrid } from '../partition/sourceSet.fixture.ts'
import type { LeafWish } from '../partition/plan.ts'
import type { WorldCells } from '../dag/worlds/worldCells.ts'
import { CELL_TOLD } from '../dag/worlds/worldFollow.ts'
import { LOAD_PRIORITY } from '../streaming/viewBand.ts'

/** The main grid and HLOD 0, reaching 400 m: the veil's reach 200 m. */
const GRIDS = [looseGrid(64, 400, -1), looseGrid(64, 400, 0)]
/** Three HLOD 0 cells, tops, 10 m wide: 100 m ahead, 300 m ahead, 100 m behind the eye. */
const BOXES = [
  [-5, 0, -105, 5, 10, -95],
  [-5, 0, -305, 5, 10, -295],
  [-5, 0, 95, 5, 10, 105],
]

function chain() {
  const bounds = Float64Array.from(BOXES.flat())
  return {
    parent: Int32Array.from(BOXES, () => -1),
    level: new Uint8Array(BOXES.length),
    actorLevel: Uint16Array.from(BOXES, () => 1),
    grid: Uint16Array.from(BOXES, () => 1),
    rung: new Uint8Array(BOXES.length),
    actor: Uint8Array.from(BOXES, () => CHAIN_ACTOR.built),
    bounds,
    content: bounds.slice(),
  }
}

/** The bands each cell is told from the eye along `axis`, the sources that wish every cell
 *  ranking it `priority` (`LoadingCell.source`), none: the camera alone. */
function banded(priority?: number) {
  const table = { table: { chain: chain() } as never, hold: async () => {}, release() {} }
  const camera = createStreamingSource(resolveWorldStreaming({}), {
    scheme: 'hashSet',
    hlod: { grids: GRIDS },
  })
  const source = {
    ...camera,
    get revision() {
      return camera.revision
    },
    ranked: (...args: Parameters<typeof camera.ranked>) => {
      const out = camera.ranked(...args)
      if (priority !== undefined) out.source = priority
      return out
    },
  }
  const slots = { loads: () => true, priorityOf: () => 0 }
  const cells = createHlodCells(table, createCellHolds(table), GRIDS, source, slots)
  const words = new Map<number, number>()
  const cut = {
    show: (_: number, cell: number, word: number) => (words.set(cell, word), true),
    visible: () => false,
    moved() {},
  } as unknown as WorldCells
  const wish: LeafWish = { wished: true, activated: true, placed: true, lost: false }
  const leaves = new Map(BOXES.map((_, cell) => [cell, wish]))
  const frame = (axis: number[]) => {
    const eye = [0, 5, 0]
    source.set(eye, axis)
    cells.lend(cut)
    cells.follow(leaves, eye, 0)
    cells.lend(undefined)
    return BOXES.map((_, cell) => (words.get(cell) ?? 0) & (CELL_TOLD.aside | CELL_TOLD.far))
  }
  return frame
}

test('a wished cell is told ahead, far ahead or aside, and told again as the view turns', () => {
  const frame = banded()
  assert.deepEqual(frame([0, 0, -1]), [0, CELL_TOLD.far, CELL_TOLD.aside], 'looking along -z')
  assert.deepEqual(frame([0, 0, 1]), [CELL_TOLD.aside, CELL_TOLD.aside, 0], 'turned round')
})

test('a cell its sources rank critical is ahead wherever it stands; deferred, aside', () => {
  assert.deepEqual(banded(LOAD_PRIORITY.critical)([0, 0, -1]), [0, 0, 0], 'critical')
  assert.deepEqual(
    banded(LOAD_PRIORITY.deferred)([0, 0, -1]),
    [CELL_TOLD.aside, CELL_TOLD.aside, CELL_TOLD.aside],
    'deferred',
  )
  assert.deepEqual(banded(LOAD_PRIORITY.high)([0, 0, -1]), [0, CELL_TOLD.far, CELL_TOLD.aside])
})
