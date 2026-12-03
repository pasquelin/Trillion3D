// The HLOD cell a view shows (`world.diagnostic.hlodCell`) is told to the cut with its stand-in and
// its actor held wherever the view stands, let go once shown no more (`hlodCells.ts`, `isLoaded`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { CHAIN_ACTOR } from '../../../../sdk-core/src/manifest/worldRoots.ts'
import { resolveWorldStreaming } from '../../../../sdk-core/src/contracts/worldStreamingOptions.ts'
import { createHlodCells } from './hlodCells.ts'
import { createCellHolds } from '../partition/cellHolds.ts'
import { createLoadSlots } from '../partition/loadSlots.ts'
import { createStreamingSource } from '../partition/source.ts'
import { CELL_DRAW } from '../dag/worlds/worldLinks.ts'
import type { WorldCells } from '../dag/worlds/worldCells.ts'
import type { HlodCellView } from './hlodCellView.ts'

/** A grid of loading range `range` at HLOD level `level`. */
const grid = (range: number, level: number) => ({
  ...{ cell: 1, range, priority: 0, level, blocks: false },
  ...{ files: level < 0, main: level < 0, flat: true },
})

/** Three HLOD 0 cells along x, each its HLOD 1 built, all lying in cell 3 — a cell of HLOD 1
 *  actors none is built of, always there —; the holds asked and let go of each cell's actor. */
function chained() {
  const bounds = Float64Array.from({ length: 24 }, (_, at) => {
    const [cell, k] = [Math.floor(at / 6), at % 6]
    return k === 0 ? cell : k === 3 ? cell + 1 : k < 3 ? -1 : 1
  })
  const chain = {
    parent: Int32Array.of(3, 3, 3, -1),
    level: Uint8Array.of(0, 0, 0, 1),
    actorLevel: Uint16Array.of(1, 1, 1, 2),
    grid: Uint16Array.of(1, 1, 1, 2),
    rung: new Uint8Array(4),
    actor: Uint8Array.of(CHAIN_ACTOR.built, CHAIN_ACTOR.built, CHAIN_ACTOR.built, 0),
    bounds,
    content: bounds.slice(),
  }
  const held: number[] = [],
    released: number[] = []
  const world = {
    table: { chain } as never,
    hold: async (cell: number) => void held.push(cell),
    release: (cell: number) => void released.push(cell),
  }
  const grids = [grid(1, -1), grid(2, 0), grid(4, 1)]
  const streaming = resolveWorldStreaming()
  const source = createStreamingSource(streaming, { scheme: 'hashSet', hlod: { grids } })
  const slots = createLoadSlots(streaming, 'hashSet')
  const cells = createHlodCells(world, createCellHolds(world), grids, source, slots)
  const told: [number, number, boolean][] = []
  const cut = {
    show: () => true,
    visible: () => false,
    moved() {},
    solo: (cell: number, draw: number, over: boolean) => (told.push([cell, draw, over]), true),
  } as unknown as WorldCells
  /** A frame from far past every range, showing `view`, a cut lent or not (`lent`). */
  const frame = (view: HlodCellView | null, lent = true) => {
    cells.lend(lent ? cut : undefined)
    cells.solo(view)
    cells.follow(new Map(), [1e6, 0, 0], 0)
    cells.lend(undefined)
  }
  return { frame, held, released, told }
}

test('a cell shown has its actor held wherever the view stands, and let go once it is not', () => {
  const { frame, held, released, told } = chained()
  frame(null)
  assert.deepEqual(held, [], 'far from every cell, no actor is held')
  frame({ cell: 1 })
  assert.deepEqual(held, [1], 'shown, its actor is held, its parent never loading')
  assert.deepEqual(told.at(-1), [1, CELL_DRAW.hlod, false], 'the cut told its actor, alone')
  frame({ cell: 1, over: true })
  assert.deepEqual(held, [1], 'held once')
  assert.deepEqual(told.at(-1), [1, CELL_DRAW.hlod, true])
  // At level 0 an instanced HLOD 0 cell shows its own rows: its actor is let go.
  frame({ cell: 1, level: 0 })
  assert.deepEqual(told.at(-1), [1, CELL_DRAW.placements, false])
  assert.deepEqual(released, [1])
  frame({ cell: 2 })
  frame(null)
  assert.deepEqual(
    [held, released],
    [
      [1, 2],
      [1, 2],
    ],
    'shown no more, let go',
  )
  assert.deepEqual(told.at(-1), [-1, 0, false])
})

test('a cell the chain lacks, or a cut that draws another world, shows nothing and holds nothing', () => {
  const { frame, held, told } = chained()
  frame({ cell: 4 })
  assert.deepEqual(told.at(-1), [-1, 0, false])
  frame({ cell: 1 }, false)
  assert.deepEqual(held, [])
})
