// A cell a wished cell pulls in on a square grid takes the state of the cells that pull it
// (`plan.ts`, `coarser.ts`): activated while one of them is, only loaded while they all are.
import test from 'node:test'
import assert from 'node:assert/strict'
import type {
  PartitionGrid,
  TableCell,
} from '../../../../sdk-core/src/scene/core/tablePartition.ts'
import { createCoarserPulls } from './coarser.ts'
import { createCellPlan } from './plan.ts'
import type { StreamingSource } from './source.ts'

/** A square grid of 10 m cells, its finest level four per side around the origin, pulling in the
 *  coarser cells its wished ones overlap. */
const grid: PartitionGrid = {
  ...{ cell: 10, range: 10, priority: 0, level: 0, blocks: false },
  ...{ files: true, main: true, flat: true },
}
const pulls = createCoarserPulls({ grids: [grid], coarser: [{ x: 0, z: 0, cells: 4 }] })
/** Cell 0, of the finest level, around the origin; cell 1, of the level above, holding it; cell 2,
 *  of the finest level, west of cell 0, in cell 1 too; each in an HLOD 0 cell on the main grid, 8,
 *  7 and 6, streaming by its square, at its level and coordinates on the grid. */
const squares = [
  [-5, 0, -5, 5, 1, 5],
  [-10, 0, -10, 10, 1, 10],
  [-15, 0, -5, -5, 1, 5],
]
const coordinates = [
  [0, 2, 2],
  [1, 1, 1],
  [0, 1, 2],
]
const record = (cell: number) =>
  ({
    url: `cell-${cell}.json`,
    main: 0,
    grid: coordinates[cell],
    hlod: [8 - cell, squares[cell], 0, coordinates[cell][0]],
  }) as unknown as TableCell
/** The index of the cells `walked`, met by every walk in that order. */
const indexOf = (walked: readonly number[]) => ({
  cell: record,
  near(...[, , , , visit]: Parameters<Parameters<typeof createCellPlan>[0]['near']>) {
    for (const cell of walked) visit(cell, squares[cell], squares[cell])
    return 0
  },
})

/** What the plan wishes and activates — main cells and HLOD 0 cells —, the index walking cells
 *  `walked`, the sources meeting cells 0 and 2, splitting or not, and activating cell 0 alone when
 *  `lit`; the chain's activated cells pulling in HLOD 0 cells `chained`. */
function planned(lit: boolean, splits = true, chained: number[] = [], walked = [0, 1]) {
  const meets = (bounds: ArrayLike<number>) => bounds[0] === -5 || bounds[0] === -15
  const source = {
    ...{ splits, meets, activates: (bounds: ArrayLike<number>) => lit && bounds[0] === -5 },
    ...{ farthest: () => 10, radius: () => 10, turns: () => false, revision: 0 },
    ranked: (_: unknown, __: unknown, ___: unknown, out: unknown) => out,
  } as unknown as StreamingSource
  const chain = { pulled: () => false, lit: (cell: number) => chained.includes(cell) }
  const plan = createCellPlan(indexOf(walked) as never, source, pulls, chain)
  const out = plan.plan([0, 0, 0], [grid], new Map())
  const keys = (map: ReadonlyMap<number, unknown>) => [...map.keys()].sort()
  const leaves = [8, 7].map((leaf) => out.leaves.get(leaf)!)
  return {
    wished: keys(out.main),
    activated: keys(out.activated),
    leaves: leaves.map(({ wished, activated }) => [wished, activated]),
  }
}

test('a cell pulled in is activated while a cell that pulls it is, only loaded while none is', () => {
  const both = [
    [true, true],
    [true, true],
  ]
  assert.deepEqual(planned(true), { wished: [0, 1], activated: [0, 1], leaves: both })
  assert.deepEqual(
    planned(false),
    {
      wished: [0, 1],
      activated: [],
      leaves: [
        [true, false],
        [true, false],
      ],
    },
    'pulled by one loaded',
  )
  // The sources not splitting: every wished cell in the one state they ask.
  assert.deepEqual(planned(false, false), { wished: [0, 1], activated: [0, 1], leaves: both })
  // An HLOD 0 cell an activated cell of the chain pulls in (`../hlod/hlodPulls.ts`).
  assert.deepEqual(planned(false, true, [8]).leaves[0], [true, true])
})

test('a cell an activated cell and a loaded one both pull in is activated, the loaded one walked first', () => {
  // Cell 2, met but not activated, pulls in cell 1 as cell 0, activated, does.
  assert.deepEqual(planned(true, true, [], [2, 0, 1]), {
    wished: [0, 1, 2],
    activated: [0, 1],
    leaves: [
      [true, true],
      [true, true],
    ],
  })
})
